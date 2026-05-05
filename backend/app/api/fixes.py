from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException

from app.api.session_utils import (
    queue_counts,
    refresh_queue_counts,
    structure_content_map_overrides,
    structure_chapter_map_overrides,
)
from app.core.config import DEFAULT_TEMPLATE_DOCX
from app.schemas.requests import (
    AiEvidenceAuditRequest,
    AiPreviewRequest,
    ApplyPreviewAndRerunRequest,
    ApplyPreviewFixesRequest,
    FixApprovalRequest,
)
from app.services.formatter import GenerationOptions, formatter_service
from app.services.tasks import save_task
from app.storage.filesystem import get_session, read_json, save_session, write_json

router = APIRouter(prefix="/api/sessions", tags=["fixes"])


@router.post("/{session_id}/fixes/propose")
def propose_fixes(session_id: str) -> dict[str, Any]:
    session = get_session(session_id)
    tasks = formatter_service.propose_fixes(results_dir=Path(session["artifacts_dir"]))
    queue = formatter_service.build_approval_queue(results_dir=Path(session["artifacts_dir"]), tasks_path=tasks["tasks_path"])
    result = {"tasks": tasks, "queue": queue}
    session["status"] = "fixes_proposed"
    session["fix_tasks"] = tasks
    session["fix_queue"] = queue
    save_session(session)
    task = save_task("propose_fixes", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.get("/{session_id}/fixes")
def get_fixes(session_id: str) -> dict[str, Any]:
    session = get_session(session_id)
    queue = session.get("fix_queue") or {}
    queue_path = Path(queue.get("approval_queue_path") or Path(session["artifacts_dir"]) / "approved-content-fixes.json")
    return {"session": session, "queue": read_json(queue_path)}


@router.post("/{session_id}/ai/evidence-audit")
def audit_ai_evidence_packets(session_id: str, payload: AiEvidenceAuditRequest | None = None) -> dict[str, Any]:
    session = get_session(session_id)
    payload = payload or AiEvidenceAuditRequest()
    tasks_meta = session.get("fix_tasks") or {}
    result = formatter_service.audit_ai_evidence_packets(
        results_dir=Path(session["artifacts_dir"]),
        tasks_path=Path(payload.tasks_path or tasks_meta["tasks_path"])
        if payload.tasks_path or tasks_meta.get("tasks_path")
        else None,
    )
    session["status"] = result["status"]
    session["ai_evidence_audit"] = {
        "audit_path": result["audit_path"],
        "audit_markdown_path": result["audit_markdown_path"],
        "summary": result["summary"],
    }
    save_session(session)
    task = save_task("audit_ai_evidence_packets", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/fixes/preview")
def preview_fixes(session_id: str) -> dict[str, Any]:
    session = get_session(session_id)
    result = formatter_service.preview_fix_plan(
        results_dir=Path(session["artifacts_dir"]),
        content_map_overrides=structure_content_map_overrides(session),
    )
    session["status"] = result["status"]
    session["fix_preview"] = result
    save_session(session)
    task = save_task("preview_fixes", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/fixes/ai-preview")
def preview_ai_suggestion_fixes(session_id: str, payload: AiPreviewRequest | None = None) -> dict[str, Any]:
    session = get_session(session_id)
    payload = payload or AiPreviewRequest()
    tasks_meta = session.get("fix_tasks") or {}
    tasks_path = (
        Path(payload.tasks_path or tasks_meta["tasks_path"])
        if payload.tasks_path or tasks_meta.get("tasks_path")
        else None
    )
    suggestions = formatter_service.build_repair_suggestions(results_dir=Path(session["artifacts_dir"]), tasks_path=tasks_path)
    result = formatter_service.preview_ai_suggestions(
        results_dir=Path(session["artifacts_dir"]),
        suggestions_path=Path(suggestions["suggestions_path"]),
        tasks_path=tasks_path,
    )
    session["status"] = result["status"]
    session["ai_suggestions"] = suggestions
    session["fix_preview"] = result
    save_session(session)
    task = save_task("preview_ai_suggestion_fixes", {"suggestions": suggestions, "preview": result})
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/fixes/apply-preview")
def apply_preview_fixes(session_id: str, payload: ApplyPreviewFixesRequest) -> dict[str, Any]:
    session = get_session(session_id)
    preview_meta = session.get("fix_preview") or {}
    result = formatter_service.apply_fix_plan(
        results_dir=Path(session["artifacts_dir"]),
        preview_path=Path(preview_meta["preview_path"]) if preview_meta.get("preview_path") else None,
        approved_preview_ids=[str(item) for item in payload.approved_preview_ids],
        approve_all_preview_ready=payload.approve_all_preview_ready,
    )
    session["status"] = result["status"]
    session["fix_dsl_application"] = result
    save_session(session)
    task = save_task("apply_preview_fixes", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/fixes/apply-preview-and-rerun")
def apply_preview_fixes_and_rerun(session_id: str, payload: ApplyPreviewAndRerunRequest) -> dict[str, Any]:
    session = get_session(session_id)
    preview_meta = session.get("fix_preview") or {}
    application = formatter_service.apply_fix_plan(
        results_dir=Path(session["artifacts_dir"]),
        preview_path=Path(preview_meta["preview_path"]) if preview_meta.get("preview_path") else None,
        approved_preview_ids=[str(item) for item in payload.approved_preview_ids],
        approve_all_preview_ready=payload.approve_all_preview_ready,
    )
    generation = formatter_service.generate_document(
        results_dir=Path(session["artifacts_dir"]),
        template_docx=Path(payload.template_docx or DEFAULT_TEMPLATE_DOCX),
        generation_options=GenerationOptions(
            strict=payload.strict,
            strict_level=payload.strict_level,
            table_fill_mode=payload.table_fill_mode,
        ),
        content_map_overrides={
            **structure_content_map_overrides(session),
            **(application.get("content_map_overrides") or {}),
        }
        or None,
    )
    validation = formatter_service.validate_document(results_dir=Path(session["artifacts_dir"]))
    comparison = formatter_service.compare_generated_rules(results_dir=Path(session["artifacts_dir"]))
    result = {
        "application": application,
        "generation": generation,
        "validation": validation,
        "comparison": comparison,
    }
    session["status"] = comparison["status"]
    session["fix_dsl_application"] = application
    session["generation"] = generation
    session["validation"] = validation
    session["generated_rule_comparison"] = comparison
    save_session(session)
    task = save_task("apply_preview_fixes_and_rerun", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/fixes/{fix_id}/approval")
def approve_fix(session_id: str, fix_id: str, payload: FixApprovalRequest) -> dict[str, Any]:
    session = get_session(session_id)
    queue_meta = session.get("fix_queue") or {}
    queue_path = Path(queue_meta.get("approval_queue_path") or Path(session["artifacts_dir"]) / "approved-content-fixes.json")
    queue = read_json(queue_path)
    matched = next((item for item in queue.get("items") or [] if str(item.get("task_id")) == fix_id), None)
    if matched is None:
        raise HTTPException(status_code=404, detail="fix item not found")

    action = payload.action.lower()
    if action not in {"approve", "reject"}:
        raise HTTPException(status_code=400, detail="approval action must be approve or reject")

    approved = action == "approve"
    matched["approved"] = approved
    matched["approval_status"] = "approved" if approved else "rejected"
    matched["approved_by"] = payload.approved_by
    from app.storage.filesystem import now_iso

    matched["approved_at"] = now_iso()
    matched["human_notes"] = payload.human_notes or matched.get("human_notes") or ""
    if payload.suggested_fix is not None:
        matched["suggested_fix"] = payload.suggested_fix

    queue = refresh_queue_counts(queue)
    write_json(queue_path, queue)
    session["fix_queue"]["summary"] = queue_counts(queue)
    save_session(session)
    task = save_task("approve_fix", {"fix_id": fix_id, "approved": approved})
    return {"session_id": session_id, "task_id": task["task_id"], "result": {"queue": queue, "item": matched}}


@router.post("/{session_id}/fixes/apply-approved")
def apply_approved_fixes(session_id: str) -> dict[str, Any]:
    session = get_session(session_id)
    queue_meta = session.get("fix_queue") or {}
    queue_path = Path(queue_meta.get("approval_queue_path") or Path(session["artifacts_dir"]) / "approved-content-fixes.json")
    result = formatter_service.apply_approved_fixes(results_dir=Path(session["artifacts_dir"]), approved_fixes_path=queue_path)
    session["status"] = result["status"]
    session["fix_application"] = result
    save_session(session)
    task = save_task("apply_approved_fixes", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}
