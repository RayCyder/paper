from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any
from urllib.parse import urlencode
from uuid import uuid4

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from app.core.config import DOCUMENTS_DIR, PARSE_TASK_TIMEOUT_SECONDS, SESSIONS_DIR
from app.services.ai_options import ai_runtime_summary
from app.services.parse_tasks import PARSE_DOCUMENT_ACTION, run_parse_for_session
from app.services.tasks import submit_tracked_task
from app.storage.filesystem import (
    document_record_path,
    ensure_document_share_token,
    get_document as read_document_record,
    get_authorized_session,
    hash_file,
    list_document_sessions,
    now_iso,
    read_json,
    session_record_path,
    write_json,
)

router = APIRouter(prefix="/api/documents", tags=["documents"])


def _safe_int(value: Any) -> int:
    try:
        return max(0, int(value or 0))
    except (TypeError, ValueError):
        return 0


def _compact_text_list(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    return [str(item).strip() for item in value if str(item).strip()]


def _compact_manual_resolution_groups(plan: dict[str, Any]) -> list[dict[str, Any]]:
    groups = plan.get("groups") if isinstance(plan.get("groups"), list) else []
    result: list[dict[str, Any]] = []
    for group in groups:
        if not isinstance(group, dict):
            continue
        result.append({
            "resolution_type": str(group.get("resolution_type") or "manual_resolution").strip(),
            "action_label": str(group.get("action_label") or "人工整改").strip(),
            "next_action": str(group.get("next_action") or "").strip(),
            "action_count": _safe_int(group.get("action_count")),
            "rule_ids": _compact_text_list(group.get("rule_ids")),
            "post_checks": _compact_text_list(group.get("post_checks")),
            "allow_ai_suggestion": bool(group.get("allow_ai_suggestion")),
        })
    return result


def _generated_comparison_status(summary: dict[str, Any]) -> str:
    if _safe_int(summary.get("skipped_count")) or _safe_int(summary.get("generated_structure_blocked_count")):
        return "generated_structure_blocked"
    if _safe_int(summary.get("generated_structure_issue_count")):
        return "generated_structure_mismatch"
    if _safe_int(summary.get("new_failed_rule_count")):
        return "generated_rules_new_failures"
    if _safe_int(summary.get("unresolved_rule_count")):
        return "generated_rules_unresolved"
    return "generated_rules_compared"


def _read_generated_comparison_summary(source_session: dict[str, Any]) -> tuple[dict[str, Any], str | None]:
    artifacts_dir_value = source_session.get("artifacts_dir")
    if artifacts_dir_value:
        comparison_path = Path(str(artifacts_dir_value)) / "generated-format-comparison.json"
        if comparison_path.exists():
            return read_json(comparison_path), str(comparison_path)
    comparison = source_session.get("generated_rule_comparison")
    if isinstance(comparison, dict) and isinstance(comparison.get("summary"), dict):
        return comparison["summary"], comparison.get("comparison_path")
    return {}, None


def _manual_resolution_context(source_session_id: str | None, source_token: str | None) -> dict[str, Any] | None:
    if not source_session_id:
        return None
    source_session = get_authorized_session(source_session_id, token=source_token)
    summary, comparison_path = _read_generated_comparison_summary(source_session)
    plan = summary.get("manual_resolution_plan") if isinstance(summary.get("manual_resolution_plan"), dict) else {}
    groups = _compact_manual_resolution_groups(plan)
    manual_action_count = _safe_int(plan.get("manual_action_count")) or len(summary.get("remaining_action_queue") or [])
    if manual_action_count <= 0 and not groups:
        raise HTTPException(status_code=400, detail="source session has no manual generated remediation plan")
    return {
        "schema_version": "source-docx-remediation.v1",
        "source": "generated_comparison_manual_resolution_plan",
        "source_session_id": source_session_id,
        "source_document_id": source_session.get("document_id"),
        "source_status": source_session.get("status"),
        "generated_comparison_status": _generated_comparison_status(summary),
        "generated_comparison_path": comparison_path,
        "manual_action_count": manual_action_count,
        "resolution_type_counts": plan.get("resolution_type_counts") if isinstance(plan.get("resolution_type_counts"), dict) else {},
        "groups": groups,
        "created_at": now_iso(),
    }


def _manual_resolution_context_from_payload(payload: Any, token: str | None = None) -> dict[str, Any] | None:
    if not isinstance(payload, dict):
        return None
    source_session_id = str(payload.get("manual_resolution_source_session_id") or "").strip()
    source_token = str(payload.get("manual_resolution_source_token") or token or "").strip() or None
    return _manual_resolution_context(source_session_id, source_token)


def _api_path(path: str, params: dict[str, str | None]) -> str:
    clean_params = {key: value for key, value in params.items() if value}
    query = urlencode(clean_params)
    return f"{path}?{query}" if query else path


def _document_session_links(
    document_id: str,
    *,
    token: str | None = None,
    selected_session_id: str | None = None,
) -> dict[str, str]:
    return {
        "document": _api_path(f"/api/documents/{document_id}", {"token": token}),
        "sessions": _api_path(
            f"/api/documents/{document_id}/sessions",
            {"token": token, "selected_session_id": selected_session_id},
        ),
        "selected_session": _api_path(f"/api/sessions/{selected_session_id}", {"token": token})
        if selected_session_id
        else "",
    }


def _attach_session_links(sessions: list[dict[str, Any]], *, token: str | None = None) -> list[dict[str, Any]]:
    linked_sessions: list[dict[str, Any]] = []
    for session in sessions:
        session_id = str(session.get("session_id") or "").strip()
        item = dict(session)
        item["links"] = {"session": _api_path(f"/api/sessions/{session_id}", {"token": token})} if session_id else {}
        linked_sessions.append(item)
    return linked_sessions


def _create_check_report_session(
    document_id: str,
    document: dict[str, Any],
    *,
    manual_resolution_source: dict[str, Any] | None = None,
) -> dict[str, Any]:
    session_id = str(uuid4())
    session_dir = SESSIONS_DIR / session_id
    artifacts_dir = session_dir / "artifacts"
    session = {
        "session_id": session_id,
        "document_id": document_id,
        "status": "parse_queued",
        "created_at": now_iso(),
        "updated_at": now_iso(),
        "artifacts_dir": str(artifacts_dir),
        "student": Path(document["filename"]).stem,
        "ai_runtime": ai_runtime_summary(),
        "parse": None,
    }
    if manual_resolution_source:
        session["manual_resolution_source"] = manual_resolution_source
    write_json(session_record_path(session_id), session)

    task_context = {"document_id": document_id, "paper_id": document_id, "session_id": session_id}
    if manual_resolution_source:
        task_context.update({
            "trigger": "manual_generated_remediation_reupload",
            "source_session_id": manual_resolution_source.get("source_session_id"),
            "manual_action_count": manual_resolution_source.get("manual_action_count"),
        })
    submitted = submit_tracked_task(
        PARSE_DOCUMENT_ACTION,
        lambda task_id: run_parse_for_session(session_id, task_id),
        context=task_context,
        dispatch={
            "action": PARSE_DOCUMENT_ACTION,
            "payload": {
                "session_id": session_id,
            },
        },
        phase="parse_document",
        timeout_seconds=PARSE_TASK_TIMEOUT_SECONDS,
    )
    return {
        "session_id": session_id,
        "parse_run_id": session_id,
        "task_id": submitted.task["task_id"],
        "result": submitted.accepted,
    }


@router.post("")
def upload_document(
    file: UploadFile = File(...),
    manual_resolution_source_session_id: str | None = Form(None),
    manual_resolution_source_token: str | None = Form(None),
) -> dict[str, Any]:
    filename = file.filename or "uploaded.docx"
    if not filename.lower().endswith(".docx"):
        raise HTTPException(status_code=400, detail="only .docx uploads are supported")
    manual_resolution_source = _manual_resolution_context(
        manual_resolution_source_session_id,
        manual_resolution_source_token,
    )

    temp_id = str(uuid4())
    temp_dir = DOCUMENTS_DIR / temp_id
    temp_dir.mkdir(parents=True, exist_ok=True)
    uploaded_path = temp_dir / filename
    with uploaded_path.open("wb") as handle:
        shutil.copyfileobj(file.file, handle)

    digest = hash_file(uploaded_path)
    document_id = digest[:16]
    document_dir = DOCUMENTS_DIR / document_id
    document_dir.mkdir(parents=True, exist_ok=True)
    final_path = document_dir / filename
    existing_record = read_json(document_record_path(document_id)) if document_record_path(document_id).exists() else None
    if not final_path.exists():
        uploaded_path.replace(final_path)
    else:
        uploaded_path.unlink(missing_ok=True)
    temp_dir.rmdir()

    record = {
        "document_id": document_id,
        "filename": filename,
        "sha256": digest,
        "path": str(final_path),
        "created_at": now_iso(),
        "share_token": (existing_record or {}).get("share_token"),
    }
    ensure_document_share_token(record)
    write_json(document_record_path(document_id), record)
    auto_report = _create_check_report_session(
        document_id,
        record,
        manual_resolution_source=manual_resolution_source,
    )
    record["auto_report"] = auto_report
    record["session_id"] = auto_report["session_id"]
    record["parse_run_id"] = auto_report["parse_run_id"]
    record["task_id"] = auto_report["task_id"]
    return record


@router.get("/{document_id}")
def get_document(document_id: str, token: str | None = None) -> dict[str, Any]:
    return read_document_record(document_id, token=token)


@router.get("/{document_id}/sessions")
def get_document_sessions(
    document_id: str,
    token: str | None = None,
    selected_session_id: str | None = None,
) -> dict[str, Any]:
    document = read_document_record(document_id, token=token)
    selected = str(selected_session_id or "").strip() or None
    sessions = list_document_sessions(document_id)
    if selected and not any(item.get("session_id") == selected for item in sessions):
        raise HTTPException(status_code=404, detail="selected session not found for document")
    return {
        "document": document,
        "sessions": _attach_session_links(sessions, token=token),
        "selected_session_id": selected,
        "links": _document_session_links(document_id, token=token, selected_session_id=selected),
    }


@router.post("/{document_id}/parse")
def parse_document(document_id: str, token: str | None = None, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    document = read_document_record(document_id, token=token)
    return _create_check_report_session(
        document_id,
        document,
        manual_resolution_source=_manual_resolution_context_from_payload(payload, token),
    )
