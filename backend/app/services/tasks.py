from __future__ import annotations

from collections.abc import Callable
from typing import Any
from uuid import uuid4

from app.core.config import TASKS_DIR
from app.storage.filesystem import now_iso, read_json, task_record_path, write_json


def create_task(
    kind: str,
    *,
    context: dict[str, Any] | None = None,
    phase: str | None = None,
    execution_mode: str = "inline",
) -> dict[str, Any]:
    now = now_iso()
    task = {
        "task_id": str(uuid4()),
        "kind": kind,
        "status": "running",
        "created_at": now,
        "updated_at": now,
        "completed_at": None,
        "context": context or {},
        "execution": {"mode": execution_mode},
        "progress": {"phase": phase or kind},
        "result": None,
        "error": None,
    }
    write_json(task_record_path(task["task_id"]), task)
    return task


def complete_task(task_id: str, result: dict[str, Any]) -> dict[str, Any]:
    task = read_json(task_record_path(task_id))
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


def summarize_task(task: dict[str, Any], *, include_result: bool = False) -> dict[str, Any]:
    """Return the stable task shape used by timeline views."""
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
        result = action()
    except Exception as error:
        fail_task(task["task_id"], error)
        raise
    return complete_task(task["task_id"], result), result
