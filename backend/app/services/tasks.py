from __future__ import annotations

import os
import json
import time
from collections.abc import Callable, Iterable
from contextlib import contextmanager
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from inspect import signature
from typing import Any
from uuid import uuid4

from fastapi import HTTPException

from app.core.config import (
    SESSIONS_DIR,
    TASK_BACKEND,
    TASK_HEARTBEAT_LEASE_SECONDS,
    TASK_MESSAGES_DIR,
    TASK_THREAD_WORKERS,
    TASKS_DIR,
    TASK_TIMEOUT_SECONDS,
)
from app.storage.filesystem import json_prefix_contains, now_iso, read_json, session_record_path, task_message_path, task_record_path, write_json


TASK_DISPATCH_SCHEMA = "paper_web_task_dispatch.v1"
SESSION_WORKSPACE_RUNTIME_LOCK = "session-workspace-runtime"
SESSION_WORKSPACE_TASK_KINDS = {
    "parse_document",
    "run_structure_ai_review_batch",
    "run_structure_ai_review",
    "run_structure_content_ai_review_batch",
    "run_rules",
    "run_ai_rules",
    "apply_preview_fixes_and_rerun",
    "generate_document",
    "review_generated_document",
    "validate_document",
}


class TaskTimeoutError(RuntimeError):
    pass


class TaskLockTimeoutError(RuntimeError):
    pass


class TaskLeaseClaimError(RuntimeError):
    pass


class TaskActionNotRegisteredError(RuntimeError):
    pass


_TASK_ACTION_HANDLERS: dict[str, Callable[..., dict[str, Any]]] = {}


def register_task_action(action: str, handler: Callable[..., dict[str, Any]]) -> None:
    action_name = _normalize_task_action(action)
    _TASK_ACTION_HANDLERS[action_name] = handler


def unregister_task_action(action: str) -> None:
    _TASK_ACTION_HANDLERS.pop(_normalize_task_action(action), None)


def registered_task_actions() -> list[str]:
    return sorted(_TASK_ACTION_HANDLERS)


def resolve_task_dispatch_handler(dispatch: dict[str, Any]) -> Callable[..., dict[str, Any]]:
    payload = dispatch.get("dispatch") if isinstance(dispatch.get("dispatch"), dict) else dispatch
    action = _normalize_task_action(str(payload.get("action") or payload.get("kind") or ""))
    handler = _TASK_ACTION_HANDLERS.get(action)
    if handler is None:
        raise TaskActionNotRegisteredError(f"task action is not registered: {action}")
    return handler


def execute_task_dispatch(task_id: str, dispatch: dict[str, Any] | None = None) -> dict[str, Any]:
    payload = dispatch or read_json(task_message_path(task_id))
    handler = resolve_task_dispatch_handler(payload)
    return _call_task_dispatch_handler(handler, payload, task_id)


def run_task_worker_once(
    *,
    worker_id: str | None = None,
    limit: int = 1,
    task_ids: Iterable[str] | None = None,
) -> dict[str, Any]:
    """Run one bounded file-message worker scan."""
    worker = worker_id or _default_worker_id()
    target_task_ids = {str(task_id) for task_id in task_ids or []}
    interrupted = interrupt_expired_task_leases()
    processed: list[dict[str, Any]] = []
    failed: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []

    for message_path in sorted(TASK_MESSAGES_DIR.glob("*.json")):
        if len(processed) + len(failed) >= limit:
            break
        try:
            message = read_json(message_path)
        except Exception as error:
            skipped.append({"message": message_path.name, "reason": error.__class__.__name__})
            continue
        if message.get("status") not in {"queued", "interrupted"}:
            continue
        task_id = str(message.get("task_id") or message.get("message_id") or message_path.stem)
        if target_task_ids and task_id not in target_task_ids:
            continue
        claimed = claim_task_lease(task_id, worker_id=worker)
        if claimed is None:
            skipped.append({"task_id": task_id, "reason": "claim_unavailable"})
            continue
        try:
            result = execute_task_dispatch(task_id)
        except Exception as error:
            failed_task = fail_task(task_id, error)
            failed.append(
                {
                    "task_id": task_id,
                    "status": failed_task.get("status"),
                    "error": failed_task.get("error"),
                }
            )
            continue
        completed = complete_task(task_id, result)
        processed.append(
            {
                "task_id": task_id,
                "status": completed.get("status"),
                "result_status": result.get("status"),
            }
        )

    return {
        "status": "processed" if processed or failed else "idle",
        "worker_id": worker,
        "interrupted_count": len(interrupted),
        "processed": processed,
        "failed": failed,
        "skipped": skipped,
    }


def run_task_worker_loop(
    *,
    worker_id: str | None = None,
    limit_per_tick: int = 1,
    idle_sleep_seconds: float = 1.0,
    max_ticks: int | None = None,
    stop_event: Any | None = None,
    keep_last_ticks: int = 20,
) -> dict[str, Any]:
    """Run a stoppable file-message worker loop."""
    if max_ticks is None and stop_event is None:
        raise ValueError("run_task_worker_loop requires max_ticks or stop_event")
    if limit_per_tick < 1:
        raise ValueError("limit_per_tick must be at least 1")
    if keep_last_ticks < 1:
        raise ValueError("keep_last_ticks must be at least 1")

    worker = worker_id or _default_worker_id()
    started_at = now_iso()
    tick_count = 0
    idle_ticks = 0
    processed_count = 0
    failed_count = 0
    skipped_count = 0
    interrupted_count = 0
    last_ticks: list[dict[str, Any]] = []
    stop_reason = "max_ticks" if max_ticks == 0 else None

    while stop_reason is None:
        if stop_event is not None and stop_event.is_set():
            stop_reason = "stop_event"
            break
        if max_ticks is not None and tick_count >= max_ticks:
            stop_reason = "max_ticks"
            break

        tick = run_task_worker_once(worker_id=worker, limit=limit_per_tick)
        tick_count += 1
        processed = len(tick.get("processed") or [])
        failed = len(tick.get("failed") or [])
        skipped = len(tick.get("skipped") or [])
        interrupted = int(tick.get("interrupted_count") or 0)
        processed_count += processed
        failed_count += failed
        skipped_count += skipped
        interrupted_count += interrupted
        if processed == 0 and failed == 0:
            idle_ticks += 1

        last_ticks.append(tick)
        if len(last_ticks) > keep_last_ticks:
            last_ticks = last_ticks[-keep_last_ticks:]

        should_continue = max_ticks is None or tick_count < max_ticks
        if should_continue and processed == 0 and failed == 0 and idle_sleep_seconds > 0:
            time.sleep(idle_sleep_seconds)

    return {
        "status": "stopped",
        "worker_id": worker,
        "started_at": started_at,
        "stopped_at": now_iso(),
        "stop_reason": stop_reason or "completed",
        "tick_count": tick_count,
        "idle_ticks": idle_ticks,
        "processed_count": processed_count,
        "failed_count": failed_count,
        "skipped_count": skipped_count,
        "interrupted_count": interrupted_count,
        "last_ticks": last_ticks,
    }


def create_task(
    kind: str,
    *,
    context: dict[str, Any] | None = None,
    dispatch: dict[str, Any] | None = None,
    phase: str | None = None,
    execution_mode: str = "inline",
    status: str = "running",
    timeout_seconds: int | None = None,
) -> dict[str, Any]:
    now = now_iso()
    timeout_seconds = int(timeout_seconds or TASK_TIMEOUT_SECONDS)
    initial_progress = {"phase": phase or kind}
    execution = {
        "mode": execution_mode,
        "timeout_seconds": timeout_seconds,
        "deadline_at": _deadline_at(timeout_seconds) if status == "running" else None,
        "timeout_enforced_by": "worker_deadline",
        "worker_id": None,
        "heartbeat_at": None,
        "lease_seconds": _task_lease_seconds({"timeout_seconds": timeout_seconds}),
        "lease_expires_at": None,
    }
    if status == "running":
        _touch_execution_heartbeat(execution, at=now)
    task = {
        "task_id": str(uuid4()),
        "kind": kind,
        "status": status,
        "created_at": now,
        "updated_at": now,
        "completed_at": None,
        "context": context or {},
        "dispatch": None,
        "execution": execution,
        "progress": initial_progress,
        "progress_events": [_progress_event(initial_progress, at=now)],
        "result": None,
        "error": None,
    }
    if dispatch is not None:
        task["dispatch"] = _build_task_dispatch(
            task_id=task["task_id"],
            kind=kind,
            context=task["context"],
            dispatch=dispatch,
            at=now,
        )
    write_json(task_record_path(task["task_id"]), task)
    if task.get("dispatch"):
        _write_task_dispatch_message(task)
    return task


def start_task(task_id: str) -> dict[str, Any]:
    task = read_json(task_record_path(task_id))
    now = now_iso()
    execution = task.get("execution") if isinstance(task.get("execution"), dict) else {}
    timeout_seconds = int(execution.get("timeout_seconds") or TASK_TIMEOUT_SECONDS)
    execution.update(
        {
            "timeout_seconds": timeout_seconds,
            "deadline_at": _deadline_at(timeout_seconds),
            "timeout_enforced_by": "worker_deadline",
        }
    )
    _touch_execution_heartbeat(execution, at=now)
    task.update(
        {
            "status": "running",
            "updated_at": now,
            "execution": execution,
            "error": None,
        }
    )
    _set_task_dispatch_state(task, "running", at=now, worker_id=execution.get("worker_id"))
    write_json(task_record_path(task_id), task)
    return task


def claim_task_lease(task_id: str, *, worker_id: str | None = None) -> dict[str, Any] | None:
    task = expire_task_if_timed_out(read_json(task_record_path(task_id)))
    if task.get("status") == "running":
        if not _lease_exceeded(task):
            return None
        task = _mark_task_lease_expired(task)
    if task.get("status") not in {"queued", "interrupted"}:
        return None

    now = now_iso()
    execution = task.get("execution") if isinstance(task.get("execution"), dict) else {}
    timeout_seconds = int(execution.get("timeout_seconds") or TASK_TIMEOUT_SECONDS)
    execution.update(
        {
            "timeout_seconds": timeout_seconds,
            "deadline_at": _deadline_at(timeout_seconds),
            "timeout_enforced_by": "worker_deadline",
        }
    )
    _touch_execution_heartbeat(execution, at=now, worker_id=worker_id)
    task.update(
        {
            "status": "running",
            "updated_at": now,
            "completed_at": None,
            "execution": execution,
            "error": None,
        }
    )
    _set_task_dispatch_state(task, "claimed", at=now, worker_id=execution.get("worker_id"))
    progress = task.get("progress") if isinstance(task.get("progress"), dict) else {}
    progress.update(
        {
            "phase": "task_claimed",
            "claimed_by": execution.get("worker_id"),
        }
    )
    task["progress"] = progress
    _append_progress_event(task, progress, at=now)
    write_json(task_record_path(task_id), task)
    return task


def complete_task(task_id: str, result: dict[str, Any]) -> dict[str, Any]:
    task = read_json(task_record_path(task_id))
    if _is_timeout_failure(task):
        return task
    progress_timeout = _progress_timeout(task)
    if _deadline_exceeded(task) or progress_timeout is not None:
        return _mark_task_timeout(
            task,
            timeout_seconds=progress_timeout["timeout_seconds"] if progress_timeout else None,
            enforced_by=progress_timeout["enforced_by"] if progress_timeout else "worker_deadline",
        )
    now = now_iso()
    task.update(
        {
            "status": "completed",
            "updated_at": now,
            "completed_at": now,
            "result": result,
            "token_usage_summary": _task_token_usage_summary(
                result=result,
                progress_events=task.get("progress_events") if isinstance(task.get("progress_events"), list) else [],
            ),
            "error": None,
        }
    )
    _set_task_dispatch_state(task, "completed", at=now)
    write_json(task_record_path(task_id), task)
    return task


def fail_task(task_id: str, error: BaseException) -> dict[str, Any]:
    if isinstance(error, TaskTimeoutError):
        return _mark_task_timeout(read_json(task_record_path(task_id)))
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
    _set_task_dispatch_state(task, "failed", at=now)
    write_json(task_record_path(task_id), task)
    return task


def _iter_token_usage_records(value: Any) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []

    def walk(node: Any) -> None:
        if isinstance(node, dict):
            usage = node.get("token_usage")
            if isinstance(usage, dict):
                records.append(usage)
            for child in node.values():
                walk(child)
        elif isinstance(node, list):
            for child in node:
                walk(child)

    walk(value)
    return records


def _int_usage(value: Any) -> int:
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        return 0


def _task_token_usage_summary(
    *,
    result: Any,
    progress_events: list[Any] | None = None,
) -> dict[str, Any]:
    records = _iter_token_usage_records(result)
    records.extend(_iter_token_usage_records(progress_events or []))
    provider_usage_count = sum(
        1
        for usage in records
        if usage.get("provider_usage_available") or usage.get("provider_usage") or usage.get("provider_total_tokens")
    )
    summary = {
        "record_count": len(records),
        "provider_usage_count": provider_usage_count,
        "provider_prompt_tokens": 0,
        "provider_completion_tokens": 0,
        "provider_total_tokens": 0,
        "estimated_prompt_tokens": 0,
        "estimated_completion_tokens": 0,
        "estimated_total_tokens": 0,
        "prompt_chars": 0,
        "completion_chars": 0,
        "total_chars": 0,
        "elapsed_seconds": 0.0,
    }
    providers: dict[str, int] = {}
    prompt_types: dict[str, int] = {}
    for usage in records:
        provider = str(usage.get("provider") or "unknown")
        prompt_type = str(usage.get("prompt_type") or "unknown")
        providers[provider] = providers.get(provider, 0) + 1
        prompt_types[prompt_type] = prompt_types.get(prompt_type, 0) + 1
        summary["provider_prompt_tokens"] += _int_usage(
            usage.get("provider_prompt_tokens")
            if usage.get("provider_prompt_tokens") is not None
            else usage.get("prompt_tokens")
        )
        summary["provider_completion_tokens"] += _int_usage(
            usage.get("provider_completion_tokens")
            if usage.get("provider_completion_tokens") is not None
            else usage.get("completion_tokens")
        )
        summary["provider_total_tokens"] += _int_usage(
            usage.get("provider_total_tokens")
            if usage.get("provider_total_tokens") is not None
            else usage.get("total_tokens")
        )
        for key in (
            "estimated_prompt_tokens",
            "estimated_completion_tokens",
            "estimated_total_tokens",
            "prompt_chars",
            "completion_chars",
            "total_chars",
        ):
            summary[key] += _int_usage(usage.get(key))
        try:
            summary["elapsed_seconds"] += float(usage.get("elapsed_seconds") or 0)
        except (TypeError, ValueError):
            pass
    summary["elapsed_seconds"] = round(summary["elapsed_seconds"], 3)
    summary["providers"] = dict(sorted(providers.items()))
    summary["prompt_types"] = dict(sorted(prompt_types.items()))
    return summary


def _task_with_token_usage_summary(task: dict[str, Any]) -> dict[str, Any]:
    if isinstance(task.get("token_usage_summary"), dict):
        return task
    enriched = dict(task)
    enriched["token_usage_summary"] = _task_token_usage_summary(
        result=enriched.get("result"),
        progress_events=enriched.get("progress_events") if isinstance(enriched.get("progress_events"), list) else [],
    )
    return enriched


TOKEN_USAGE_NUMERIC_FIELDS = (
    "record_count",
    "provider_usage_count",
    "provider_prompt_tokens",
    "provider_completion_tokens",
    "provider_total_tokens",
    "estimated_prompt_tokens",
    "estimated_completion_tokens",
    "estimated_total_tokens",
    "prompt_chars",
    "completion_chars",
    "total_chars",
)


def _merge_count_map(target: dict[str, int], value: Any) -> None:
    if not isinstance(value, dict):
        return
    for key, count in value.items():
        label = str(key or "unknown")
        target[label] = target.get(label, 0) + _int_usage(count)


def aggregate_token_usage_summaries(summaries: list[Any]) -> dict[str, Any]:
    result: dict[str, Any] = {key: 0 for key in TOKEN_USAGE_NUMERIC_FIELDS}
    result["elapsed_seconds"] = 0.0
    result["task_count"] = 0
    result["token_task_count"] = 0
    providers: dict[str, int] = {}
    prompt_types: dict[str, int] = {}
    for summary in summaries:
        if not isinstance(summary, dict):
            continue
        result["task_count"] += 1
        if _int_usage(summary.get("record_count")) > 0:
            result["token_task_count"] += 1
        for key in TOKEN_USAGE_NUMERIC_FIELDS:
            result[key] += _int_usage(summary.get(key))
        try:
            result["elapsed_seconds"] += float(summary.get("elapsed_seconds") or 0)
        except (TypeError, ValueError):
            pass
        _merge_count_map(providers, summary.get("providers"))
        _merge_count_map(prompt_types, summary.get("prompt_types"))
    result["elapsed_seconds"] = round(result["elapsed_seconds"], 3)
    result["providers"] = dict(sorted(providers.items()))
    result["prompt_types"] = dict(sorted(prompt_types.items()))
    return result


def update_task_progress(task_id: str, progress: dict[str, Any]) -> dict[str, Any]:
    task = read_json(task_record_path(task_id))
    ensure_task_not_timed_out(task_id, task)
    if task.get("status") not in {"queued", "running"}:
        return task
    current = task.get("progress") if isinstance(task.get("progress"), dict) else {}
    current.update(progress)
    task["progress"] = current
    task["updated_at"] = now_iso()
    execution = task.get("execution") if isinstance(task.get("execution"), dict) else {}
    _touch_execution_heartbeat(execution, at=task["updated_at"])
    task["execution"] = execution
    _append_progress_event(task, current, at=task["updated_at"])
    write_json(task_record_path(task_id), task)
    return task


def heartbeat_task(task_id: str, *, worker_id: str | None = None) -> dict[str, Any]:
    task = read_json(task_record_path(task_id))
    ensure_task_not_timed_out(task_id, task)
    if task.get("status") not in {"queued", "running"}:
        return task
    now = now_iso()
    execution = task.get("execution") if isinstance(task.get("execution"), dict) else {}
    _touch_execution_heartbeat(execution, at=now, worker_id=worker_id)
    task["execution"] = execution
    task["updated_at"] = now
    write_json(task_record_path(task_id), task)
    return task


def ensure_task_not_timed_out(task_id: str, task: dict[str, Any] | None = None) -> None:
    task = task or read_json(task_record_path(task_id))
    if task.get("status") not in {"queued", "running"}:
        return
    progress_timeout = _progress_timeout(task)
    if _deadline_exceeded(task) or progress_timeout is not None:
        timed_out = _mark_task_timeout(
            task,
            timeout_seconds=progress_timeout["timeout_seconds"] if progress_timeout else None,
            enforced_by=progress_timeout["enforced_by"] if progress_timeout else "worker_deadline",
        )
        raise TaskTimeoutError((timed_out.get("error") or {}).get("message") or "task timed out")


def ensure_task_accepts_result(task_id: str) -> dict[str, Any]:
    task = expire_task_if_timed_out(read_json(task_record_path(task_id)))
    if _is_timeout_failure(task):
        message = (task.get("error") or {}).get("message") or "task timed out"
        raise TaskTimeoutError(str(message))
    if task.get("status") not in {"queued", "running"}:
        raise TaskLeaseClaimError(f"task is no longer active: {task_id}")
    return task


def expire_task_if_timed_out(task: dict[str, Any]) -> dict[str, Any]:
    if task.get("status") == "interrupted":
        progress_timeout = _progress_timeout(task)
        if progress_timeout is None:
            return task
        return _mark_task_timeout(
            task,
            timeout_seconds=progress_timeout["timeout_seconds"],
            enforced_by=progress_timeout["enforced_by"],
        )
    if task.get("status") not in {"queued", "running"}:
        return task
    progress_timeout = _progress_timeout(task)
    if not _deadline_exceeded(task) and progress_timeout is None:
        return task

    return _mark_task_timeout(
        task,
        timeout_seconds=progress_timeout["timeout_seconds"] if progress_timeout else None,
        enforced_by=progress_timeout["enforced_by"] if progress_timeout else "worker_deadline",
    )


def recover_task_execution_state(task: dict[str, Any]) -> dict[str, Any]:
    task = expire_task_if_timed_out(task)
    if task.get("status") == "running" and (_lease_exceeded(task) or _worker_process_gone(task)):
        return _mark_task_lease_expired(task)
    return task


def _worker_process_gone(task: dict[str, Any]) -> bool:
    execution = task.get("execution") if isinstance(task.get("execution"), dict) else {}
    return _worker_id_process_gone(str(execution.get("worker_id") or ""))


def _worker_id_process_gone(worker_id: str) -> bool:
    if not worker_id.startswith("pid:"):
        return False
    try:
        pid = int(worker_id.split(":", 1)[1])
    except ValueError:
        return False
    if pid <= 0 or pid == os.getpid():
        return False
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return True
    except PermissionError:
        return False
    return False


def _read_scanned_task_record(path: Any) -> dict[str, Any] | None:
    """Read a task found by directory scan, tolerating concurrent cleanup."""
    try:
        return read_json(path)
    except HTTPException as error:
        if error.status_code == 404:
            return None
        raise
    except FileNotFoundError:
        return None


def interrupt_expired_task_leases(*, limit: int | None = None) -> list[dict[str, Any]]:
    interrupted: list[dict[str, Any]] = []
    for path in sorted(TASKS_DIR.glob("*.json")):
        task = _read_scanned_task_record(path)
        if task is None:
            continue
        task = recover_task_execution_state(task)
        if task.get("status") == "interrupted" and task.get("progress", {}).get("phase") == "task_lease_expired":
            interrupted.append(summarize_task(task, include_result=True))
            if limit is not None and len(interrupted) >= limit:
                break
    return interrupted


def _mark_task_timeout(
    task: dict[str, Any],
    *,
    timeout_seconds: int | None = None,
    enforced_by: str = "worker_deadline",
) -> dict[str, Any]:
    task_id = str(task.get("task_id") or "")
    if _is_timeout_failure(task):
        return task
    execution = task.get("execution") if isinstance(task.get("execution"), dict) else {}
    timeout_seconds = int(timeout_seconds or execution.get("timeout_seconds") or TASK_TIMEOUT_SECONDS)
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
    _set_task_dispatch_state(task, "failed", at=now)
    progress = task.get("progress") if isinstance(task.get("progress"), dict) else {}
    progress["phase"] = "task_timeout"
    progress["timed_out_after_seconds"] = timeout_seconds
    progress["timeout_enforced_by"] = enforced_by
    task["progress"] = progress
    _append_progress_event(task, progress, at=now)
    write_json(task_record_path(task_id), task)
    _mark_session_timeout(task)
    return task


def _mark_task_lease_expired(task: dict[str, Any]) -> dict[str, Any]:
    task_id = str(task.get("task_id") or "")
    if task.get("status") != "running":
        return task
    if _deadline_exceeded(task):
        return _mark_task_timeout(task)
    now = now_iso()
    task.update(
        {
            "status": "interrupted",
            "updated_at": now,
            "completed_at": None,
            "result": None,
            "error": {
                "type": "TaskLeaseExpiredError",
                "message": "task worker lease expired before completion; another worker may claim it",
                "status_code": None,
            },
        }
    )
    _set_task_dispatch_state(task, "interrupted", at=now)
    progress = task.get("progress") if isinstance(task.get("progress"), dict) else {}
    progress.update(
        {
            "phase": "task_lease_expired",
            "lease_expired_at": (task.get("execution") or {}).get("lease_expires_at"),
            "lease_enforced_by": "worker_lease",
        }
    )
    task["progress"] = progress
    _append_progress_event(task, progress, at=now)
    write_json(task_record_path(task_id), task)
    return task


def summarize_task(task: dict[str, Any], *, include_result: bool = False) -> dict[str, Any]:
    """Return the stable task shape used by timeline views."""
    task = _task_with_token_usage_summary(recover_task_execution_state(task))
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
            "dispatch",
            "execution",
            "progress",
            "progress_events",
            "token_usage_summary",
            "error",
        )
    }
    summary["has_result"] = task.get("result") is not None
    return summary


def _session_tasks(session_id: str) -> list[dict[str, Any]]:
    tasks: list[dict[str, Any]] = []
    for path in sorted(TASKS_DIR.glob("*.json")):
        if not json_prefix_contains(path, "session_id", session_id):
            continue
        task = _read_scanned_task_record(path)
        if task is None:
            continue
        task = recover_task_execution_state(task)
        context = task.get("context") or {}
        if context.get("session_id") == session_id:
            tasks.append(task)
    tasks.sort(key=lambda item: str(item.get("updated_at") or item.get("created_at") or ""), reverse=True)
    return tasks


def session_token_usage_summary(session_id: str) -> dict[str, Any]:
    summaries = [
        summarize_task(task).get("token_usage_summary")
        for task in _session_tasks(session_id)
    ]
    return aggregate_token_usage_summaries(summaries)


def list_session_tasks(
    session_id: str,
    *,
    limit: int = 50,
    include_result: bool = False,
) -> list[dict[str, Any]]:
    tasks = _session_tasks(session_id)
    return [summarize_task(task, include_result=include_result) for task in tasks[:limit]]


def find_active_session_task(session_id: str, kind: str) -> dict[str, Any] | None:
    for path in sorted(TASKS_DIR.glob("*.json")):
        if not json_prefix_contains(path, "session_id", session_id):
            continue
        task = _read_scanned_task_record(path)
        if task is None:
            continue
        task = recover_task_execution_state(task)
        context = task.get("context") or {}
        if context.get("session_id") == session_id and task.get("kind") == kind and task.get("status") in {"queued", "running", "interrupted"}:
            return summarize_task(task, include_result=True)
    return None


def find_active_session_task_in(
    session_id: str,
    kinds: set[str] | tuple[str, ...] | list[str],
    *,
    exclude_kinds: set[str] | tuple[str, ...] | list[str] = (),
    statuses: set[str] | tuple[str, ...] | list[str] = ("queued", "running", "interrupted"),
) -> dict[str, Any] | None:
    wanted = {str(kind) for kind in kinds}
    excluded = {str(kind) for kind in exclude_kinds}
    active_statuses = {str(status) for status in statuses}
    for path in sorted(TASKS_DIR.glob("*.json")):
        if not json_prefix_contains(path, "session_id", session_id):
            continue
        task = _read_scanned_task_record(path)
        if task is None:
            continue
        task = recover_task_execution_state(task)
        context = task.get("context") or {}
        kind = str(task.get("kind") or "")
        if (
            context.get("session_id") == session_id
            and kind in wanted
            and kind not in excluded
            and task.get("status") in active_statuses
        ):
            return summarize_task(task, include_result=True)
    return None


def find_active_workspace_task(
    session_id: str,
    *,
    exclude_kinds: set[str] | tuple[str, ...] | list[str] = (),
) -> dict[str, Any] | None:
    return find_active_session_task_in(
        session_id,
        SESSION_WORKSPACE_TASK_KINDS,
        exclude_kinds=exclude_kinds,
        statuses=("queued", "running"),
    )


def blocked_by_active_workspace_task_payload(
    session_id: str,
    active_task: dict[str, Any],
) -> dict[str, Any]:
    return {
        "session_id": session_id,
        "task_id": active_task["task_id"],
        "result": accepted_task_payload(active_task, deduplicated=True),
        "blocked_by": active_task.get("kind"),
    }


@contextmanager
def session_task_lock(
    session_id: str,
    name: str,
    *,
    owner: str | None = None,
    wait_seconds: float = 5.0,
    stale_seconds: float = 60.0,
):
    lock_path = SESSIONS_DIR / session_id / f".{name}.lock"
    lock_owner = owner or f"pid:{os.getpid()}"
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    deadline = time.monotonic() + wait_seconds
    acquired = False
    while not acquired:
        try:
            fd = os.open(str(lock_path), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                handle.write(f"{lock_owner}\n{os.getpid()}\n{now_iso()}\n")
            acquired = True
        except FileExistsError:
            if _is_stale_lock(lock_path, stale_seconds=stale_seconds) or _lock_owner_process_gone(lock_path):
                try:
                    lock_path.unlink()
                except FileNotFoundError:
                    pass
                continue
            if time.monotonic() >= deadline:
                raise TaskLockTimeoutError(f"could not acquire {name} task lock for session {session_id}")
            time.sleep(0.05)
    try:
        yield
    finally:
        try:
            if _lock_owner(lock_path) == lock_owner:
                lock_path.unlink()
        except FileNotFoundError:
            pass


def run_tracked_task(
    kind: str,
    action: Callable[[], dict[str, Any]],
    *,
    context: dict[str, Any] | None = None,
    dispatch: dict[str, Any] | None = None,
    phase: str | None = None,
    execution_mode: str = "inline",
) -> tuple[dict[str, Any], dict[str, Any]]:
    task = create_task(kind, context=context, dispatch=dispatch, phase=phase, execution_mode=execution_mode)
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
        if claim_task_lease(task_id, worker_id=_default_worker_id()) is None:
            raise TaskLeaseClaimError(f"could not claim task lease for {task_id}")
        try:
            ensure_task_not_timed_out(task_id)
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
        if claim_task_lease(task_id, worker_id=_default_worker_id()) is None:
            fail_task(task_id, TaskLeaseClaimError(f"could not claim task lease for {task_id}"))
            return
        try:
            ensure_task_not_timed_out(task_id)
            complete_task(task_id, _call_task_action(action, task_id))
        except Exception as error:
            fail_task(task_id, error)


class BrokerTaskExecutionBackend(TaskExecutionBackend):
    name = "broker"

    def submit(self, task_id: str, action: Callable[[], dict[str, Any]]) -> None:
        raise NotImplementedError("broker task backend is reserved for RabbitMQ or another message queue")


class FileTaskExecutionBackend(TaskExecutionBackend):
    name = "file"

    def submit(self, task_id: str, action: Callable[[], dict[str, Any]]) -> None:
        # The queued task and dispatch message are already persisted by create_task().
        return None


def _task_backend() -> TaskExecutionBackend:
    if TASK_BACKEND == "thread":
        return _THREAD_BACKEND
    if TASK_BACKEND == "inline":
        return TaskExecutionBackend()
    if TASK_BACKEND == "file":
        return FileTaskExecutionBackend()
    if TASK_BACKEND in {"rabbitmq", "broker"}:
        return BrokerTaskExecutionBackend()
    raise ValueError(f"unsupported task backend: {TASK_BACKEND}")


def _call_task_action(action: Callable[..., dict[str, Any]], task_id: str) -> dict[str, Any]:
    if len(signature(action).parameters) == 0:
        return action()
    return action(task_id)


def _call_task_dispatch_handler(
    handler: Callable[..., dict[str, Any]],
    dispatch: dict[str, Any],
    task_id: str,
) -> dict[str, Any]:
    parameter_count = len(signature(handler).parameters)
    if parameter_count == 0:
        return handler()
    if parameter_count == 1:
        return handler(dispatch)
    return handler(dispatch, task_id)


_THREAD_BACKEND = ThreadTaskExecutionBackend(max_workers=TASK_THREAD_WORKERS)


def submit_tracked_task(
    kind: str,
    action: Callable[[], dict[str, Any]],
    *,
    context: dict[str, Any] | None = None,
    dispatch: dict[str, Any] | None = None,
    phase: str | None = None,
    timeout_seconds: int | None = None,
) -> SubmittedTask:
    backend = _task_backend()
    task = create_task(
        kind,
        context=context,
        dispatch=dispatch or _default_dispatch(kind, context=context),
        phase=phase,
        execution_mode=backend.name,
        status="queued",
        timeout_seconds=timeout_seconds,
    )
    try:
        backend.submit(task["task_id"], action)
    except Exception as error:
        fail_task(task["task_id"], error)
        raise
    current = read_json(task_record_path(task["task_id"]))
    current = recover_task_execution_state(current)
    return SubmittedTask(
        task=current,
        accepted={
            "status": current.get("status"),
            "task_id": current["task_id"],
            "execution": current.get("execution"),
            "dispatch": current.get("dispatch"),
            "progress": current.get("progress"),
            "progress_events": current.get("progress_events") or [],
        },
    )


def accepted_task_payload(task: dict[str, Any], *, deduplicated: bool = False) -> dict[str, Any]:
    status = str(task.get("status") or "")
    return {
        "submission_status": "accepted",
        "status": task.get("status"),
        "task_id": task["task_id"],
        "poll_required": status not in {"completed", "failed", "interrupted", "timed_out"},
        "execution_mode": ((task.get("execution") or {}).get("mode") if isinstance(task.get("execution"), dict) else None),
        "execution": task.get("execution"),
        "dispatch": task.get("dispatch"),
        "progress": task.get("progress"),
        "progress_events": task.get("progress_events") or [],
        "deduplicated": deduplicated,
    }


def _progress_event(progress: dict[str, Any], *, at: str) -> dict[str, Any]:
    event = dict(progress)
    event["at"] = at
    return event


def _default_dispatch(kind: str, *, context: dict[str, Any] | None = None) -> dict[str, Any]:
    return {
        "action": kind,
        "payload": _safe_dispatch_payload(context or {}),
    }


def _build_task_dispatch(
    *,
    task_id: str,
    kind: str,
    context: dict[str, Any],
    dispatch: dict[str, Any],
    at: str,
) -> dict[str, Any]:
    action = _normalize_task_action(str(dispatch.get("action") or kind))
    payload = _safe_dispatch_payload(dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {})
    message = {
        "schema": TASK_DISPATCH_SCHEMA,
        "message_id": task_id,
        "task_id": task_id,
        "kind": kind,
        "action": action,
        "handler_status": _task_action_handler_status(action),
        "status": "queued",
        "context": _safe_dispatch_payload(context),
        "payload": payload,
        "created_at": at,
        "updated_at": at,
    }
    _assert_json_serializable(message)
    return message


def _safe_dispatch_payload(payload: dict[str, Any]) -> dict[str, Any]:
    blocked = {"token", "share_token", "api_key", "deepseek_api_key", "prompt", "response", "path", "artifacts_dir"}
    safe: dict[str, Any] = {}
    for key, value in payload.items():
        normalized = str(key).lower()
        if normalized in blocked or normalized.endswith("_path") or normalized.endswith("_token") or normalized.endswith("_key"):
            continue
        if isinstance(value, dict):
            safe[key] = _safe_dispatch_payload(value)
        elif isinstance(value, list):
            safe[key] = [_safe_dispatch_payload(item) if isinstance(item, dict) else item for item in value]
        else:
            safe[key] = value
    _assert_json_serializable(safe)
    return safe


def _normalize_task_action(action: str) -> str:
    action_name = str(action or "").strip()
    if not action_name:
        raise ValueError("task action must be a non-empty string")
    return action_name


def _task_action_handler_status(action: str) -> str:
    return "registered" if action in _TASK_ACTION_HANDLERS else "unregistered"


def _assert_json_serializable(payload: dict[str, Any]) -> None:
    json.dumps(payload, ensure_ascii=False)


def _set_task_dispatch_state(
    task: dict[str, Any],
    state: str,
    *,
    at: str,
    worker_id: str | None = None,
) -> None:
    dispatch = task.get("dispatch")
    if not isinstance(dispatch, dict):
        return
    dispatch["status"] = state
    if dispatch.get("action"):
        dispatch["handler_status"] = _task_action_handler_status(str(dispatch.get("action")))
    dispatch["updated_at"] = at
    if worker_id:
        dispatch["worker_id"] = worker_id
    task["dispatch"] = dispatch
    _write_task_dispatch_message(task)


def _write_task_dispatch_message(task: dict[str, Any]) -> None:
    dispatch = task.get("dispatch")
    if not isinstance(dispatch, dict):
        return
    task_id = str(task.get("task_id") or dispatch.get("task_id") or "")
    if not task_id:
        return
    TASK_MESSAGES_DIR.mkdir(parents=True, exist_ok=True)
    write_json(task_message_path(task_id), dispatch)


def _append_progress_event(task: dict[str, Any], progress: dict[str, Any], *, at: str) -> None:
    events = task.get("progress_events")
    if not isinstance(events, list):
        events = []
    event = _progress_event(progress, at=at)
    if events and isinstance(events[-1], dict):
        previous = dict(events[-1])
        previous.pop("at", None)
        comparable = dict(event)
        comparable.pop("at", None)
        if previous == comparable:
            task["progress_events"] = events
            return
    events.append(event)
    task["progress_events"] = events


def _deadline_at(timeout_seconds: int) -> str | None:
    if timeout_seconds <= 0:
        return None
    return (datetime.now(timezone.utc) + timedelta(seconds=timeout_seconds)).isoformat()


def _touch_execution_heartbeat(
    execution: dict[str, Any],
    *,
    at: str,
    worker_id: str | None = None,
) -> None:
    lease_seconds = _task_lease_seconds(execution)
    execution["worker_id"] = worker_id or str(execution.get("worker_id") or _default_worker_id())
    execution["heartbeat_at"] = at
    execution["lease_seconds"] = lease_seconds
    execution["lease_expires_at"] = _iso_after(at, lease_seconds) if lease_seconds > 0 else None


def _task_lease_seconds(execution: dict[str, Any]) -> int:
    timeout_seconds = int(execution.get("timeout_seconds") or TASK_TIMEOUT_SECONDS)
    requested_lease_seconds = int(execution.get("lease_seconds") or TASK_HEARTBEAT_LEASE_SECONDS)
    if timeout_seconds <= 0:
        return requested_lease_seconds
    return max(requested_lease_seconds, TASK_HEARTBEAT_LEASE_SECONDS, timeout_seconds)


def _default_worker_id() -> str:
    return f"pid:{os.getpid()}"


def _iso_after(value: str, seconds: int) -> str | None:
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return (parsed + timedelta(seconds=seconds)).isoformat()


def _deadline_exceeded(task: dict[str, Any]) -> bool:
    execution = task.get("execution") if isinstance(task.get("execution"), dict) else {}
    timeout_seconds = int(execution.get("timeout_seconds") or TASK_TIMEOUT_SECONDS)
    if timeout_seconds <= 0:
        return False
    deadline = str(execution.get("deadline_at") or "")
    if not deadline:
        value = str(task.get("created_at") or "")
        try:
            parsed = datetime.fromisoformat(value)
        except ValueError:
            return False
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return datetime.now(timezone.utc) > parsed + timedelta(seconds=timeout_seconds)
    try:
        parsed_deadline = datetime.fromisoformat(deadline)
    except ValueError:
        return False
    if parsed_deadline.tzinfo is None:
        parsed_deadline = parsed_deadline.replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc) > parsed_deadline


def _progress_timeout(task: dict[str, Any]) -> dict[str, Any] | None:
    if task.get("status") not in {"running", "interrupted"}:
        return None
    progress = task.get("progress") if isinstance(task.get("progress"), dict) else {}
    phase = str(progress.get("phase") or "")
    if "ai" not in phase and "provider" not in phase and not bool(progress.get("use_ai")):
        return None
    try:
        timeout_seconds = int(progress.get("timeout") or 0)
    except (TypeError, ValueError):
        return None
    if timeout_seconds <= 0:
        return None
    execution = task.get("execution") if isinstance(task.get("execution"), dict) else {}
    heartbeat = str(execution.get("heartbeat_at") or task.get("updated_at") or task.get("created_at") or "")
    try:
        parsed = datetime.fromisoformat(heartbeat)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    if datetime.now(timezone.utc) <= parsed + timedelta(seconds=timeout_seconds):
        return None
    return {
        "timeout_seconds": timeout_seconds,
        "enforced_by": "provider_progress_timeout",
    }


def _lease_exceeded(task: dict[str, Any]) -> bool:
    if task.get("status") != "running":
        return False
    execution = task.get("execution") if isinstance(task.get("execution"), dict) else {}
    lease_expires_at = str(execution.get("lease_expires_at") or "")
    if not lease_expires_at:
        return False
    try:
        parsed = datetime.fromisoformat(lease_expires_at)
    except ValueError:
        return False
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc) > parsed


def _is_stale_lock(lock_path: Any, *, stale_seconds: float) -> bool:
    try:
        age = time.time() - lock_path.stat().st_mtime
    except FileNotFoundError:
        return False
    return age > stale_seconds


def _lock_owner(lock_path: Any) -> str | None:
    try:
        first_line = lock_path.read_text(encoding="utf-8").splitlines()[0]
    except (FileNotFoundError, IndexError, OSError):
        return None
    return first_line.strip() or None


def _lock_owner_process_gone(lock_path: Any) -> bool:
    owner = _lock_owner(lock_path)
    return _worker_id_process_gone(owner or "")


def _is_timeout_failure(task: dict[str, Any]) -> bool:
    error = task.get("error") or {}
    return task.get("status") == "failed" and error.get("type") == "TaskTimeoutError"


def _session_has_downstream_delivery(session: dict[str, Any]) -> bool:
    generated_rule_comparison = (
        session.get("generated_rule_comparison") if isinstance(session.get("generated_rule_comparison"), dict) else {}
    )
    comparison_status = str(generated_rule_comparison.get("status") or "").strip()
    if comparison_status.startswith("generated_rules_") or comparison_status.startswith("generated_structure_"):
        return True

    generation = session.get("generation") if isinstance(session.get("generation"), dict) else {}
    generation_status = str(generation.get("status") or "").strip()
    if generation_status in {"generated", "validated", "generation_failed", "validate_failed"}:
        return True

    validation = session.get("validation") if isinstance(session.get("validation"), dict) else {}
    validation_status = str(validation.get("status") or "").strip()
    return validation_status in {"validated", "validate_failed"}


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
    if kind == "parse_document":
        session["status"] = "parse_timeout"
    elif kind in {"run_structure_ai_review_batch", "run_structure_ai_review", "run_structure_content_ai_review_batch"}:
        if _session_has_downstream_delivery(session):
            return
        session["status"] = "structure_ai_review_failed"
        session["structure_ai_review_gate"] = _structure_ai_review_timeout_gate(task)
    else:
        session["status"] = f"{kind}_timeout"
    session["updated_at"] = now_iso()
    write_json(session_path, session)


def _structure_ai_review_timeout_gate(task: dict[str, Any]) -> dict[str, Any]:
    progress = task.get("progress") if isinstance(task.get("progress"), dict) else {}
    timeout_seconds = int(progress.get("timed_out_after_seconds") or 0)
    enforced_by = str(progress.get("timeout_enforced_by") or "worker_deadline")
    message = (
        f"结构 AI 复核任务超过 {timeout_seconds} 秒未返回；"
        "请重新运行结构复核，或检查 AI provider 网络/限流状态。"
    )
    return {
        "status": "structure_ai_review_failed",
        "gate_status": "blocked",
        "summary": {
            "reason": "structure_ai_review_timeout",
            "issue_count": 1,
            "chapter_issue_count": 1,
            "content_issue_count": 0,
            "failure_count": 1,
            "timed_out_after_seconds": timeout_seconds,
            "timeout_enforced_by": enforced_by,
        },
        "issues": [
            {
                "issue_id": "structure-ai-review-timeout",
                "student": None,
                "rule_id": "structure.ai.review_timeout",
                "rule_description": "结构 AI 复核任务超时",
                "status": "blocked_by_structure_ai_review",
                "category": "structure",
                "level": "blocking",
                "node_id": "structure_ai_review",
                "severity": "严重",
                "severity_rank": 0,
                "workflow_group": "结构阻断",
                "workflow_rank": 0,
                "title": "结构 AI 复核执行超时",
                "location": "structure_ai_review",
                "block_indexes": [],
                "original_excerpt": "structure_ai_review",
                "expected": "结构 AI 复核任务应在 provider 超时时间内完成或返回可处理错误。",
                "actual": message,
                "evidence": "structure_ai_review",
                "fixability": "需重新运行",
                "locator_quality": "全局问题",
                "reason": message,
                "suggested_action": "重新运行结构 AI 复核；若仍超时，检查 AI provider 网络、限流或超时配置。",
                "raw_failure": "TaskTimeoutError",
                "failure_details": [],
                "raw": {
                    "task_id": task.get("task_id"),
                    "kind": task.get("kind"),
                    "timeout_seconds": timeout_seconds,
                    "timeout_enforced_by": enforced_by,
                },
            }
        ],
        "reviews": [],
        "error": {
            "type": "TaskTimeoutError",
            "message": message,
            "phase": "structure_ai_review",
            "timeout_enforced_by": enforced_by,
        },
    }
