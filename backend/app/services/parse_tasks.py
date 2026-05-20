from __future__ import annotations

from pathlib import Path
from typing import Any

from app.core.config import PARSE_TASK_TIMEOUT_SECONDS, RULES_TASK_TIMEOUT_SECONDS, STRUCTURE_AI_REVIEW_ENABLED
from app.services.ai_options import ai_runtime_summary, default_ai_options, default_parse_ai_options
from app.services.formatter import formatter_service
from app.services.tasks import (
    TaskTimeoutError,
    find_active_session_task,
    register_task_action,
    SESSION_WORKSPACE_RUNTIME_LOCK,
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
RUN_STRUCTURE_AI_REVIEW_BATCH_ACTION = "run_structure_ai_review_batch"
RUN_STRUCTURE_AI_REVIEW_ACTION = RUN_STRUCTURE_AI_REVIEW_BATCH_ACTION
LEGACY_RUN_STRUCTURE_AI_REVIEW_ACTION = "run_structure_ai_review"


def _parse_result_ready_for_rules(result: dict[str, Any]) -> bool:
    structure_tree_path = str(result.get("paper_structure_tree_path") or "").strip()
    return bool(structure_tree_path and Path(structure_tree_path).exists())


def _summarize_structure_compare(compare: dict[str, Any]) -> dict[str, Any]:
    diffs = compare.get("diffs") if isinstance(compare.get("diffs"), list) else []
    summary: dict[str, Any] = {
        "diff_type_counts": {},
        "changed_field_counts": {},
        "dominant_field": None,
    }
    if not isinstance(diffs, list):
        return summary

    diff_type_counts: dict[str, int] = {}
    changed_field_counts: dict[str, int] = {}
    for diff in diffs:
        if not isinstance(diff, dict):
            continue
        diff_type = str(diff.get("type") or "unknown")
        diff_type_counts[diff_type] = int(diff_type_counts.get(diff_type, 0)) + 1
        changed_fields = diff.get("changed_fields") if isinstance(diff.get("changed_fields"), list) else []
        for field in changed_fields:
            if not isinstance(field, str):
                continue
            changed_field_counts[field] = int(changed_field_counts.get(field, 0)) + 1

    summary["diff_type_counts"] = diff_type_counts
    summary["changed_field_counts"] = changed_field_counts
    if changed_field_counts:
        summary["dominant_field"] = sorted(changed_field_counts.items(), key=lambda item: item[1], reverse=True)[0][0]
    return summary


def _submit_auto_rules_task(session_id: str, *, trigger: str = "auto_after_parse") -> dict[str, Any] | None:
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
        lambda task_id: _run_rules_for_session(session_id, task_id, trigger=trigger),
        context={
            "document_id": current_session.get("document_id"),
            "paper_id": current_session.get("document_id"),
            "session_id": session_id,
            "trigger": trigger,
        },
        dispatch={
            "action": RUN_RULES_ACTION,
            "payload": {
                "session_id": session_id,
                "trigger": trigger,
            },
        },
        phase=RUN_RULES_ACTION,
        timeout_seconds=RULES_TASK_TIMEOUT_SECONDS,
    )
    return submitted.accepted


def _structure_ai_review_has_open_issues(session: dict[str, Any]) -> bool:
    gate = session.get("structure_ai_review_gate") if isinstance(session.get("structure_ai_review_gate"), dict) else {}
    summary = gate.get("summary") if isinstance(gate.get("summary"), dict) else {}
    target_count = int(summary.get("target_count") or 0)
    review_count = int(summary.get("reviewed_count") or summary.get("review_count") or 0)
    incomplete_review = bool(target_count and review_count < target_count)
    return bool(
        incomplete_review
        or int(summary.get("issue_count") or 0) > 0
        or gate.get("gate_status") in {"blocked", "blocked_by_structure_ai_review"}
    )


def _persist_structure_ai_reviews(session: dict[str, Any], result: dict[str, Any]) -> None:
    reviews = session.get("structure_ai_reviews") if isinstance(session.get("structure_ai_reviews"), dict) else {}
    for review in result.get("reviews") or []:
        if not isinstance(review, dict):
            continue
        suggestion = review.get("suggestion") if isinstance(review.get("suggestion"), dict) else {}
        target = review.get("target") if isinstance(review.get("target"), dict) else {}
        task = review.get("task") if isinstance(review.get("task"), dict) else {}
        review_id = str(target.get("review_id") or suggestion.get("review_id") or task.get("review_id") or "").strip()
        if not review_id:
            continue
        compare = suggestion.get("structure_tree_compare") if isinstance(suggestion.get("structure_tree_compare"), dict) else {}
        compare_summary = compare.get("summary") if isinstance(compare.get("summary"), dict) else {}
        changed_segment_count = int(compare_summary.get("changed") or 0)
        reviews[review_id] = {
            "status": suggestion.get("status") or result.get("status"),
            "target": target.get("target") or suggestion.get("target") or task.get("target") or {},
            "task": task,
            "suggestion": suggestion,
            "updated_at": now_iso(),
            "source": "chapter_structure_ai_review_batch",
            "structure_review_adjustment": {
                "review_id": review_id,
                "compare_status": str(compare.get("status") or "unknown"),
                "compare_mode": compare.get("compare_mode") or "unknown",
                "risk": compare.get("risk") or "unknown",
                "same_segment_count": int(compare_summary.get("same") or 0),
                "changed_segment_count": changed_segment_count,
                "local_segment_count": int(compare_summary.get("local_segment_count") or 0),
                "ai_segment_count": int(compare_summary.get("ai_segment_count") or 0),
                "diff_count": len(compare.get("diffs") if isinstance(compare.get("diffs"), list) else []),
                "compare_change_profile": _summarize_structure_compare(compare),
                "adjustment_scope": "no_structural_change" if str(compare.get("status") or "") == "same" and changed_segment_count == 0 else "structural_change",
                "target": {
                    "source": target.get("source") if isinstance(target, dict) else None,
                    "path": target.get("path") if isinstance(target, dict) else None,
                    "target_type": target.get("target_type") if isinstance(target, dict) else None,
                },
                "updated_at": now_iso(),
            },
        }
    if reviews:
        session["structure_ai_reviews"] = reviews
        session["structure_review_adjustments"] = {
            key: value.get("structure_review_adjustment") for key, value in reviews.items() if isinstance(value, dict) and value.get("structure_review_adjustment")
        }


def _submit_structure_ai_review_task(session_id: str, *, trigger: str = "auto_after_parse") -> dict[str, Any] | None:
    if find_active_session_task(session_id, RUN_STRUCTURE_AI_REVIEW_BATCH_ACTION) or find_active_session_task(
        session_id, LEGACY_RUN_STRUCTURE_AI_REVIEW_ACTION
    ):
        return None
    current_session = get_session(session_id)
    parse = current_session.get("parse") if isinstance(current_session.get("parse"), dict) else {}
    if not _parse_result_ready_for_rules(parse):
        return None
    current_session["status"] = "structure_ai_review_queued"
    current_session["updated_at"] = now_iso()
    save_session(current_session)
    submitted = submit_tracked_task(
        RUN_STRUCTURE_AI_REVIEW_ACTION,
        lambda task_id: run_structure_ai_review_for_session(session_id, task_id),
        context={
            "document_id": current_session.get("document_id"),
            "paper_id": current_session.get("document_id"),
            "session_id": session_id,
            "trigger": trigger,
        },
        dispatch={
            "action": RUN_STRUCTURE_AI_REVIEW_BATCH_ACTION,
            "payload": {
                "session_id": session_id,
                "trigger": trigger,
            },
        },
        phase=RUN_STRUCTURE_AI_REVIEW_ACTION,
        timeout_seconds=RULES_TASK_TIMEOUT_SECONDS,
    )
    return submitted.accepted


def run_structure_ai_review_for_session(session_id: str, task_id: str) -> dict[str, Any]:
    should_submit_rules = False
    with session_task_lock(
        session_id,
        SESSION_WORKSPACE_RUNTIME_LOCK,
        owner=f"task:{task_id}",
        stale_seconds=max(float(max(PARSE_TASK_TIMEOUT_SECONDS, RULES_TASK_TIMEOUT_SECONDS) + 60), 60.0),
    ):
        current_session = get_session(session_id)
        current_session["status"] = "structure_ai_review_running"
        current_session["updated_at"] = now_iso()
        save_session(current_session)
        ai_options = default_ai_options()
        update_task_progress(
            task_id,
            {
                "phase": "structure_ai_review_running",
                "use_ai": ai_options.use_ai,
                "providers": list(ai_options.providers),
                "timeout": ai_options.timeout,
            },
        )
        result = formatter_service.review_chapter_structure_batch(
            results_dir=Path(current_session["artifacts_dir"]),
            ai_options=ai_options,
        )
        update_task_progress(
            task_id,
            {
                "phase": "structure_ai_review_done",
                "status": result.get("status"),
                "issue_count": (result.get("summary") or {}).get("issue_count"),
                "review_path": result.get("review_path"),
            },
        )
        current_session = get_session(session_id)
        current_session["structure_ai_review_gate"] = result
        _persist_structure_ai_reviews(current_session, result)
        current_session["status"] = "structure_ai_review_blocked" if _structure_ai_review_has_open_issues(current_session) else "structure_ai_review_passed"
        should_submit_rules = current_session["status"] == "structure_ai_review_passed"
        current_session["updated_at"] = now_iso()
        save_session(current_session)
    if should_submit_rules:
        auto_rules_task = _submit_auto_rules_task(session_id, trigger="auto_after_structure_ai_review_passed")
        if auto_rules_task:
            result = dict(result)
            result["auto_rules_task"] = auto_rules_task
            result["auto_rules_task_id"] = auto_rules_task.get("task_id")
    return result


def run_parse_for_session(session_id: str, task_id: str, *, resume: bool = False) -> dict[str, Any]:
    with session_task_lock(
        session_id,
        SESSION_WORKSPACE_RUNTIME_LOCK,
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
    if STRUCTURE_AI_REVIEW_ENABLED:
        structure_task = _submit_structure_ai_review_task(session_id)
        if structure_task:
            parse_result["auto_structure_ai_review_task"] = structure_task
            parse_result["auto_structure_ai_review_task_id"] = structure_task.get("task_id")
    return parse_result


def handle_parse_document_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("parse_document dispatch requires session_id")
    return run_parse_for_session(session_id, task_id, resume=bool(payload.get("resume")))


def handle_structure_ai_review_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("run_structure_ai_review_batch dispatch requires session_id")
    return run_structure_ai_review_for_session(session_id, task_id)


register_task_action(PARSE_DOCUMENT_ACTION, handle_parse_document_dispatch)
register_task_action(RUN_STRUCTURE_AI_REVIEW_BATCH_ACTION, handle_structure_ai_review_dispatch)
register_task_action(LEGACY_RUN_STRUCTURE_AI_REVIEW_ACTION, handle_structure_ai_review_dispatch)
