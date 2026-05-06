from __future__ import annotations

from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timezone
from inspect import signature
from typing import Any
from uuid import uuid4

from app.core.config import TASK_BACKEND, TASK_THREAD_WORKERS, TASKS_DIR, TASK_TIMEOUT_SECONDS
from app.storage.filesystem import now_iso, read_json, session_record_path, task_record_path, write_json


class TaskTimeoutError(RuntimeError):
    pass


def create_task(
    kind: str,
    *,
    context: dict[str, Any] | None = None,
    phase: str | None = None,
    execution_mode: str = "inline",
    status: str = "running",
) -> dict[str, Any]:
    now = now_iso()
    task = {
        "task_id": str(uuid4()),
        "kind": kind,
        "status": status,
        "created_at": now,
        "updated_at": now,
        "completed_at": None,
        "context": context or {},
        "execution": {"mode": execution_mode, "timeout_seconds": TASK_TIMEOUT_SECONDS},
        "progress": {"phase": phase or kind},
        "result": None,
        "error": None,
    }
    write_json(task_record_path(task["task_id"]), task)
    return task


def start_task(task_id: str) -> dict[str, Any]:
    task = read_json(task_record_path(task_id))
    now = now_iso()
    task.update(
        {
            "status": "running",
            "updated_at": now,
            "error": None,
        }
    )
    write_json(task_record_path(task_id), task)
    return task


def complete_task(task_id: str, result: dict[str, Any]) -> dict[str, Any]:
    task = read_json(task_record_path(task_id))
    if _is_timeout_failure(task):
        return task
    now = now_iso()
    task.update(
        {
            "status": "completed",
            "updated_at": now,
            "completed_at": now,
            "result": result,
            "error": None,
        }
    )
    write_json(task_record_path(task_id), task)
    return task


def fail_task(task_id: str, error: BaseException) -> dict[str, Any]:
    task = read_json(task_record_path(task_id))
    now = now_iso()
    task.update(
        {
            "status": "failed",
            "updated_at": now,
            "completed_at": now,
            "error": {
                "type": error.__class__.__name__,
                "message": str(getattr(error, "detail", error)),
                "status_code": getattr(error, "status_code", None),
            },
        }
    )
    write_json(task_record_path(task_id), task)
    return task


def update_task_progress(task_id: str, progress: dict[str, Any]) -> dict[str, Any]:
    task = expire_task_if_timed_out(read_json(task_record_path(task_id)))
    if task.get("status") not in {"queued", "running"}:
        return task
    current = task.get("progress") if isinstance(task.get("progress"), dict) else {}
    current.update(progress)
    task["progress"] = current
    task["updated_at"] = now_iso()
    write_json(task_record_path(task_id), task)
    return task


def expire_task_if_timed_out(task: dict[str, Any]) -> dict[str, Any]:
    if task.get("status") not in {"queued", "running"}:
        return task
    age_seconds = _active_task_age_seconds(task)
    timeout_seconds = int(((task.get("execution") or {}).get("timeout_seconds")) or TASK_TIMEOUT_SECONDS)
    if timeout_seconds <= 0 or age_seconds <= timeout_seconds:
        return task

    task_id = str(task.get("task_id") or "")
    now = now_iso()
    task.update(
        {
            "status": "failed",
            "updated_at": now,
            "completed_at": now,
            "error": {
                "type": "TaskTimeoutError",
                "message": (
                    f"task timed out after {timeout_seconds} seconds without completion; "
                    "restart the task or create a new session"
                ),
                "status_code": None,
            },
        }
    )
    progress = task.get("progress") if isinstance(task.get("progress"), dict) else {}
    progress["phase"] = "task_timeout"
    progress["timed_out_after_seconds"] = timeout_seconds
    task["progress"] = progress
    write_json(task_record_path(task_id), task)
    _mark_session_timeout(task)
    return task


def summarize_task(task: dict[str, Any], *, include_result: bool = False) -> dict[str, Any]:
    """Return the stable task shape used by timeline views."""
    task = expire_task_if_timed_out(task)
    if include_result:
        return task

    summary = {
        key: task.get(key)
        for key in (
            "task_id",
            "kind",
            "status",
            "created_at",
            "updated_at",
            "completed_at",
            "context",
            "execution",
            "progress",
            "error",
        )
    }
    summary["has_result"] = task.get("result") is not None
    return summary


def list_session_tasks(
    session_id: str,
    *,
    limit: int = 50,
    include_result: bool = False,
) -> list[dict[str, Any]]:
    tasks: list[dict[str, Any]] = []
    for path in sorted(TASKS_DIR.glob("*.json")):
        task = read_json(path)
        task = expire_task_if_timed_out(task)
        context = task.get("context") or {}
        if context.get("session_id") == session_id:
            tasks.append(task)
    tasks.sort(key=lambda item: str(item.get("updated_at") or item.get("created_at") or ""), reverse=True)
    return [summarize_task(task, include_result=include_result) for task in tasks[:limit]]


def run_tracked_task(
    kind: str,
    action: Callable[[], dict[str, Any]],
    *,
    context: dict[str, Any] | None = None,
    phase: str | None = None,
    execution_mode: str = "inline",
) -> tuple[dict[str, Any], dict[str, Any]]:
    task = create_task(kind, context=context, phase=phase, execution_mode=execution_mode)
    try:
        result = _call_task_action(action, task["task_id"])
    except Exception as error:
        fail_task(task["task_id"], error)
        raise
    return complete_task(task["task_id"], result), result


@dataclass(frozen=True)
class SubmittedTask:
    task: dict[str, Any]
    accepted: dict[str, Any]


class TaskExecutionBackend:
    """Execution boundary that can be replaced by a broker-backed implementation."""

    name = "inline"

    def submit(self, task_id: str, action: Callable[[], dict[str, Any]]) -> None:
        start_task(task_id)
        try:
            complete_task(task_id, _call_task_action(action, task_id))
        except Exception as error:
            fail_task(task_id, error)


class ThreadTaskExecutionBackend(TaskExecutionBackend):
    name = "thread"

    def __init__(self, *, max_workers: int) -> None:
        self._executor = ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix="paper-web-task")

    def submit(self, task_id: str, action: Callable[[], dict[str, Any]]) -> None:
        self._executor.submit(self._run, task_id, action)

    @staticmethod
    def _run(task_id: str, action: Callable[[], dict[str, Any]]) -> None:
        start_task(task_id)
        try:
            complete_task(task_id, _call_task_action(action, task_id))
        except Exception as error:
            fail_task(task_id, error)


class BrokerTaskExecutionBackend(TaskExecutionBackend):
    name = "broker"

    def submit(self, task_id: str, action: Callable[[], dict[str, Any]]) -> None:
        raise NotImplementedError("broker task backend is reserved for RabbitMQ or another message queue")


def _task_backend() -> TaskExecutionBackend:
    if TASK_BACKEND == "thread":
        return _THREAD_BACKEND
    if TASK_BACKEND == "inline":
        return TaskExecutionBackend()
    if TASK_BACKEND in {"rabbitmq", "broker"}:
        return BrokerTaskExecutionBackend()
    raise ValueError(f"unsupported task backend: {TASK_BACKEND}")


def _call_task_action(action: Callable[..., dict[str, Any]], task_id: str) -> dict[str, Any]:
    if len(signature(action).parameters) == 0:
        return action()
    return action(task_id)


_THREAD_BACKEND = ThreadTaskExecutionBackend(max_workers=TASK_THREAD_WORKERS)


def submit_tracked_task(
    kind: str,
    action: Callable[[], dict[str, Any]],
    *,
    context: dict[str, Any] | None = None,
    phase: str | None = None,
) -> SubmittedTask:
    backend = _task_backend()
    task = create_task(
        kind,
        context=context,
        phase=phase,
        execution_mode=backend.name,
        status="queued",
    )
    try:
        backend.submit(task["task_id"], action)
    except Exception as error:
        fail_task(task["task_id"], error)
        raise
    current = read_json(task_record_path(task["task_id"]))
    current = expire_task_if_timed_out(current)
    return SubmittedTask(
        task=current,
        accepted={
            "status": current.get("status"),
            "task_id": current["task_id"],
            "execution": current.get("execution"),
            "progress": current.get("progress"),
        },
    )


def _active_task_age_seconds(task: dict[str, Any]) -> int:
    value = str(task.get("updated_at") or task.get("created_at") or "")
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return 0
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return max(0, int((datetime.now(timezone.utc) - parsed).total_seconds()))


def _is_timeout_failure(task: dict[str, Any]) -> bool:
    error = task.get("error") or {}
    return task.get("status") == "failed" and error.get("type") == "TaskTimeoutError"


def _mark_session_timeout(task: dict[str, Any]) -> None:
    context = task.get("context") or {}
    session_id = context.get("session_id")
    if not session_id:
        return
    session_path = session_record_path(str(session_id))
    try:
        session = read_json(session_path)
    except Exception:
        return
    kind = str(task.get("kind") or "task")
    session["status"] = "parse_timeout" if kind == "parse_document" else f"{kind}_timeout"
    session["updated_at"] = now_iso()
    write_json(session_path, session)
