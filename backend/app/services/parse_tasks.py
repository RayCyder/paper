from __future__ import annotations

from pathlib import Path
from typing import Any

from app.core.config import PARSE_TASK_TIMEOUT_SECONDS, RULES_TASK_TIMEOUT_SECONDS
from app.services.ai_options import ai_runtime_summary, default_parse_ai_options
from app.services.formatter import formatter_service
from app.services.tasks import (
    TaskTimeoutError,
    find_active_session_task,
    register_task_action,
    session_task_lock,
    submit_tracked_task,
    update_task_progress,
)
from app.storage.filesystem import (
    document_record_path,
    get_session,
    now_iso,
    read_json,
    save_session,
)

PARSE_DOCUMENT_ACTION = "parse_document"
RUN_RULES_ACTION = "run_rules"
ANALYSIS_RUNTIME_LOCK = "parse-rules-runtime"


def _parse_result_ready_for_rules(result: dict[str, Any]) -> bool:
    paths = [str(result.get(key) or "").strip() for key in ("content_map_path", "chapter_map_path")]
    return all(path and Path(path).exists() for path in paths)


def _submit_auto_rules_task(session_id: str) -> dict[str, Any] | None:
    if find_active_session_task(session_id, RUN_RULES_ACTION):
        return None
    current_session = get_session(session_id)
    parse = current_session.get("parse") if isinstance(current_session.get("parse"), dict) else {}
    if not _parse_result_ready_for_rules(parse):
        return None
    from app.api.rules import _run_rules_for_session

    current_session["status"] = "rules_queued"
    current_session["updated_at"] = now_iso()
    save_session(current_session)
    submitted = submit_tracked_task(
        RUN_RULES_ACTION,
        lambda task_id: _run_rules_for_session(session_id, task_id),
        context={
            "document_id": current_session.get("document_id"),
            "paper_id": current_session.get("document_id"),
            "session_id": session_id,
            "trigger": "auto_after_parse",
        },
        dispatch={
            "action": RUN_RULES_ACTION,
            "payload": {
                "session_id": session_id,
                "trigger": "auto_after_parse",
            },
        },
        phase=RUN_RULES_ACTION,
        timeout_seconds=RULES_TASK_TIMEOUT_SECONDS,
    )
    return submitted.accepted


def run_parse_for_session(session_id: str, task_id: str, *, resume: bool = False) -> dict[str, Any]:
    with session_task_lock(
        session_id,
        ANALYSIS_RUNTIME_LOCK,
        owner=f"task:{task_id}",
        stale_seconds=max(float(max(PARSE_TASK_TIMEOUT_SECONDS, RULES_TASK_TIMEOUT_SECONDS) + 60), 60.0),
    ):
        current_session = get_session(session_id)
        document = read_json(document_record_path(str(current_session["document_id"])))
        artifacts_dir = Path(current_session["artifacts_dir"])
        student = current_session.get("student") or Path(document["filename"]).stem

        current_session["status"] = "parse_running"
        current_session["ai_runtime"] = ai_runtime_summary()
        current_session["updated_at"] = now_iso()
        save_session(current_session)
        progress: dict[str, Any] = {"phase": "parse_running"}
        if resume:
            progress["resume"] = True
        update_task_progress(task_id, progress)
        try:
            result = formatter_service.parse_document(
                docx_path=Path(document["path"]),
                results_dir=artifacts_dir,
                student=student,
                ai_options=default_parse_ai_options(),
                progress_callback=lambda event: update_task_progress(task_id, event),
            )
            current_session = get_session(session_id)
            current_session.update(
                {
                    "status": result["status"],
                    "artifacts_dir": result["results_dir"],
                    "student": result["student"],
                    "parse": result,
                    "updated_at": now_iso(),
                }
            )
            save_session(current_session)
            parse_result = dict(result)
        except Exception as error:
            failed_session = get_session(session_id)
            failed_session["status"] = "parse_timeout" if isinstance(error, TaskTimeoutError) else "parse_failed"
            failed_session["updated_at"] = now_iso()
            save_session(failed_session)
            raise
    auto_rules_task = _submit_auto_rules_task(session_id)
    if auto_rules_task:
        parse_result["auto_rules_task"] = auto_rules_task
        parse_result["auto_rules_task_id"] = auto_rules_task.get("task_id")
    return parse_result


def handle_parse_document_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("parse_document dispatch requires session_id")
    return run_parse_for_session(session_id, task_id, resume=bool(payload.get("resume")))


register_task_action(PARSE_DOCUMENT_ACTION, handle_parse_document_dispatch)
