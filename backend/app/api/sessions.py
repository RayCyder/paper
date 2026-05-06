from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from app.api.session_utils import (
    current_content_map_overrides,
)
from app.core.config import DEFAULT_TEMPLATE_DOCX, TASK_TIMEOUT_SECONDS
from app.schemas.requests import GenerationRequest, StructureAiReviewRequest, StructureConfirmationRequest, StructureRevisionMarksRequest
from app.services.ai_options import ai_runtime_summary, default_ai_options, default_parse_ai_options
from app.services.formatter import GenerationOptions, formatter_service
from app.services.preview import build_session_preview
from app.services.tasks import (
    TaskTimeoutError,
    accepted_task_payload,
    find_active_session_task,
    list_session_tasks,
    run_tracked_task,
    session_task_lock,
    submit_tracked_task,
    update_task_progress,
)
from app.storage.filesystem import (
    get_document,
    get_authorized_session,
    get_session,
    latest_generated_docx,
    now_iso,
    read_json,
    save_session,
    summarize_session,
    task_context_for_session,
)

router = APIRouter(prefix="/api/sessions", tags=["sessions"])


@router.get("/{session_id}")
def get_session_summary(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    return {
        "session": session,
        "summary": summarize_session(session),
    }


@router.get("/{session_id}/tasks")
def get_session_tasks(
    session_id: str,
    limit: int = 50,
    include_result: bool = False,
    token: str | None = None,
) -> dict[str, Any]:
    get_authorized_session(session_id, token=token)
    bounded_limit = max(1, min(limit, 200))
    return {
        "session_id": session_id,
        "limit": bounded_limit,
        "include_result": include_result,
        "tasks": list_session_tasks(
            session_id,
            limit=bounded_limit,
            include_result=include_result,
        ),
    }


def _read_optional_audit(meta: dict[str, Any], *, include_lanes: bool = False) -> dict[str, Any] | None:
    audit_path = meta.get("audit_path")
    if not audit_path:
        return None
    report = read_json(Path(audit_path))
    payload: dict[str, Any] = {
        "status": report.get("overall_status"),
        "audit_path": audit_path,
        "audit_markdown_path": meta.get("audit_markdown_path"),
        "summary": meta.get("summary") or {},
        "report": report,
    }
    if include_lanes:
        payload["lanes"] = report.get("lanes") or []
    return payload


@router.get("/{session_id}/ai-audits")
def get_session_ai_audits(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    return {
        "session": session,
        "ai_evidence_audit": _read_optional_audit(session.get("ai_evidence_audit") or {}),
        "ai_lane_audit": _read_optional_audit(session.get("ai_lane_audit") or {}, include_lanes=True),
    }


@router.get("/{session_id}/structure")
def get_structure(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    parse = session.get("parse") or {}
    if not parse.get("content_map_path") or not parse.get("chapter_map_path"):
        raise HTTPException(status_code=409, detail="parse task has not completed")
    confirmation = formatter_service.read_structure_confirmation(results_dir=Path(session["artifacts_dir"]))
    return {
        "session": session,
        "content_map": read_json(Path(parse["content_map_path"])),
        "chapter_map": read_json(Path(parse["chapter_map_path"])),
        "structure_confirmation": confirmation,
    }


@router.post("/{session_id}/parse/resume")
def resume_parse_document(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    parse = session.get("parse") or {}
    if parse.get("content_map_path") and parse.get("chapter_map_path"):
        raise HTTPException(status_code=409, detail="parse task has already completed")
    document = get_document(str(session["document_id"]), token=token)
    artifacts_dir = Path(session["artifacts_dir"])

    def action(task_id: str) -> dict[str, Any]:
        def on_progress(progress: dict[str, Any]) -> None:
            update_task_progress(task_id, progress)

        with session_task_lock(
            session_id,
            "parse-runtime",
            owner=f"task:{task_id}",
            stale_seconds=max(float(TASK_TIMEOUT_SECONDS + 60), 60.0),
        ):
            current_session = get_session(session_id)
            current_session["status"] = "parse_running"
            current_session["ai_runtime"] = ai_runtime_summary()
            current_session["updated_at"] = now_iso()
            save_session(current_session)
            on_progress({"phase": "parse_running", "resume": True})
            try:
                result = formatter_service.parse_document(
                    docx_path=Path(document["path"]),
                    results_dir=artifacts_dir,
                    student=current_session.get("student") or Path(document["filename"]).stem,
                    ai_options=default_parse_ai_options(),
                    progress_callback=on_progress,
                )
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
                return result
            except Exception as error:
                failed_session = get_session(session_id)
                failed_session["status"] = "parse_timeout" if isinstance(error, TaskTimeoutError) else "parse_failed"
                failed_session["updated_at"] = now_iso()
                save_session(failed_session)
                raise

    with session_task_lock(session_id, "parse"):
        active_task = find_active_session_task(session_id, "parse_document")
        if active_task:
            return {
                "session_id": session_id,
                "parse_run_id": session_id,
                "task_id": active_task["task_id"],
                "result": accepted_task_payload(active_task, deduplicated=True),
            }
        submitted = submit_tracked_task(
            "parse_document",
            action,
            context=task_context_for_session(session, resumed=True),
            phase="parse_document",
        )
    return {"session_id": session_id, "parse_run_id": session_id, "task_id": submitted.task["task_id"], "result": submitted.accepted}


@router.post("/{session_id}/structure-confirmations")
def confirm_structure(session_id: str, payload: StructureConfirmationRequest, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)

    def action() -> dict[str, Any]:
        confirmation = formatter_service.confirm_structure(
            results_dir=Path(session["artifacts_dir"]),
            decisions=payload.decisions,
            notes=payload.notes,
            created_by=payload.confirmed_by,
        )
        session["structure_confirmation"] = {
            "gate_status": confirmation["gate_status"],
            "confirmation_path": confirmation["confirmation_path"],
            "confirmation_markdown_path": confirmation["confirmation_markdown_path"],
            "summary": confirmation["summary"],
            "blockers": confirmation["blockers"],
        }
        session["status"] = confirmation["status"]
        save_session(session)
        return confirmation

    task, confirmation = run_tracked_task(
        "confirm_structure",
        action,
        context=task_context_for_session(session),
        phase="confirm_structure",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": confirmation}


@router.get("/{session_id}/structure-confirmations")
def get_structure_confirmation(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    result = formatter_service.read_structure_confirmation(results_dir=Path(session["artifacts_dir"]))
    return {"session": session, "result": result}


@router.post("/{session_id}/structure/ai-review")
def review_structure_item(
    session_id: str,
    payload: StructureAiReviewRequest,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)

    def action() -> dict[str, Any]:
        result = formatter_service.review_structure_item(
            results_dir=Path(session["artifacts_dir"]),
            target=payload.target,
            ai_options=default_ai_options(),
        )
        review_id = str(payload.target.get("review_id") or result.get("suggestion", {}).get("review_id") or "")
        reviews = session.get("structure_ai_reviews") if isinstance(session.get("structure_ai_reviews"), dict) else {}
        if review_id:
            reviews[review_id] = {
                "status": result.get("status"),
                "suggestion_path": result.get("suggestion_path"),
                "task_path": result.get("task_path"),
                "target": result.get("suggestion", {}).get("target") or payload.target,
                "suggestion": result.get("suggestion") or {},
                "updated_at": now_iso(),
            }
            session["structure_ai_reviews"] = reviews
        session["status"] = "structure_ai_reviewed"
        save_session(session)
        return result

    task, result = run_tracked_task(
        "review_structure_item",
        action,
        context=task_context_for_session(session),
        phase="review_structure_item",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/structure-confirmations/apply")
def apply_structure_confirmation(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    confirmation_meta = session.get("structure_confirmation") or {}

    def action() -> dict[str, Any]:
        result = formatter_service.apply_structure_confirmation(
            results_dir=Path(session["artifacts_dir"]),
            confirmation_path=Path(confirmation_meta["confirmation_path"])
            if confirmation_meta.get("confirmation_path")
            else None,
        )
        session["status"] = result["status"]
        session["structure_application"] = result
        save_session(session)
        return result

    task, result = run_tracked_task(
        "apply_structure_confirmation",
        action,
        context=task_context_for_session(session),
        phase="apply_structure_confirmation",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/structure-confirmations/export-revision-marks")
def export_structure_revision_marks(
    session_id: str,
    payload: StructureRevisionMarksRequest | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or StructureRevisionMarksRequest()
    confirmation_meta = session.get("structure_confirmation") or {}

    def action() -> dict[str, Any]:
        result = formatter_service.export_structure_revision_marks(
            results_dir=Path(session["artifacts_dir"]),
            confirmation_path=Path(payload.confirmation_path or confirmation_meta["confirmation_path"])
            if payload.confirmation_path or confirmation_meta.get("confirmation_path")
            else None,
            created_by=payload.created_by,
        )
        session["status"] = result["status"]
        session["structure_revision_marks"] = result
        session["user_mark_candidates"] = {
            "candidate_store_path": str(Path(session["artifacts_dir"]) / "user-mark-candidates.json"),
            "candidate_markdown_path": str(Path(session["artifacts_dir"]) / "user-mark-candidates.md"),
            "summary": result.get("summary") or {},
        }
        save_session(session)
        return result

    task, result = run_tracked_task(
        "export_structure_revision_marks",
        action,
        context=task_context_for_session(session),
        phase="export_structure_revision_marks",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


def _review_generated_document_action(session_id: str, task_id: str | None = None) -> dict[str, Any]:
    current_session = get_session(session_id)
    current_session["status"] = "validating_after_generation"
    save_session(current_session)
    if task_id:
        update_task_progress(task_id, {"phase": "generated_validate_document_running"})
    validation = formatter_service.validate_document(results_dir=Path(current_session["artifacts_dir"]))
    if task_id:
        update_task_progress(task_id, {"phase": "generated_validate_document_done", "status": validation.get("status")})
    current_session["validation"] = validation
    current_session["status"] = "comparing_generated_rules"
    save_session(current_session)
    if task_id:
        update_task_progress(task_id, {"phase": "generated_compare_rules_running"})
    comparison = formatter_service.compare_generated_rules(
        results_dir=Path(current_session["artifacts_dir"]),
        ai_options=default_ai_options(),
    )
    if task_id:
        update_task_progress(task_id, {"phase": "generated_compare_rules_done", "status": comparison.get("status")})
    current_session["generated_rule_comparison"] = comparison
    current_session["status"] = comparison["status"]
    save_session(current_session)
    return {
        "status": comparison["status"],
        "validation": validation,
        "comparison": comparison,
    }


def _submit_generated_review_task(session_id: str, session: dict[str, Any]) -> dict[str, Any]:
    session["status"] = "generated_review_queued"
    save_session(session)

    def guarded_action(task_id: str) -> dict[str, Any]:
        try:
            return _review_generated_document_action(session_id, task_id=task_id)
        except Exception:
            failed_session = get_session(session_id)
            failed_session["status"] = "generated_review_failed"
            save_session(failed_session)
            raise

    submitted = submit_tracked_task(
        "review_generated_document",
        guarded_action,
        context=task_context_for_session(session),
        phase="review_generated_document",
    )
    return {
        "review_task_id": submitted.task["task_id"],
        "review_task": submitted.accepted,
    }


@router.post("/{session_id}/generate")
def generate_document(session_id: str, payload: GenerationRequest | None = None, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or GenerationRequest()
    session["status"] = "generate_queued"
    save_session(session)

    def action(task_id: str) -> dict[str, Any]:
        current_session = get_session(session_id)
        current_session["status"] = "generating"
        save_session(current_session)
        update_task_progress(task_id, {"phase": "generate_document_running"})
        result = formatter_service.generate_document(
            results_dir=Path(current_session["artifacts_dir"]),
            template_docx=Path(payload.template_docx or DEFAULT_TEMPLATE_DOCX),
            generation_options=GenerationOptions(
                strict=payload.strict,
                strict_level=payload.strict_level,
                table_fill_mode=payload.table_fill_mode,
            ),
            content_map_overrides=current_content_map_overrides(current_session),
        )
        update_task_progress(
            task_id,
            {
                "phase": "generate_document_done",
                "status": result.get("status"),
                "generated_docx_batch_path": result.get("generated_docx_batch_path"),
            },
        )
        current_session["status"] = result["status"]
        current_session["generation"] = result
        save_session(current_session)
        response = {
            "status": result["status"],
            "generation": result,
        }
        if result["status"] == "generated":
            update_task_progress(task_id, {"phase": "generate_review_task_submitting"})
            response.update(_submit_generated_review_task(session_id, current_session))
            update_task_progress(task_id, {"phase": "generate_review_task_submitted"})
        return response

    def guarded_action(task_id: str) -> dict[str, Any]:
        try:
            return action(task_id)
        except Exception:
            failed_session = get_session(session_id)
            failed_session["status"] = "generate_failed"
            save_session(failed_session)
            raise

    submitted = submit_tracked_task(
        "generate_document",
        guarded_action,
        context=task_context_for_session(session),
        phase="generate_document",
    )
    return {"session_id": session_id, "task_id": submitted.task["task_id"], "result": submitted.accepted}


@router.post("/{session_id}/generated-review")
def review_generated_document(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    submitted = _submit_generated_review_task(session_id, session)
    return {
        "session_id": session_id,
        "task_id": submitted["review_task_id"],
        "result": submitted["review_task"],
    }


@router.post("/{session_id}/validate")
def validate_document(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    session["status"] = "validate_queued"
    save_session(session)

    def action() -> dict[str, Any]:
        current_session = get_session(session_id)
        current_session["status"] = "validating"
        save_session(current_session)
        result = formatter_service.validate_document(results_dir=Path(current_session["artifacts_dir"]))
        current_session["status"] = result["status"]
        current_session["validation"] = result
        save_session(current_session)
        return result

    def guarded_action() -> dict[str, Any]:
        try:
            return action()
        except Exception:
            failed_session = get_session(session_id)
            failed_session["status"] = "validate_failed"
            save_session(failed_session)
            raise

    submitted = submit_tracked_task(
        "validate_document",
        guarded_action,
        context=task_context_for_session(session),
        phase="validate_document",
    )
    return {"session_id": session_id, "task_id": submitted.task["task_id"], "result": submitted.accepted}


@router.get("/{session_id}/preview")
def preview_document(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    return {"session_id": session_id, "result": build_session_preview(session)}


@router.get("/{session_id}/download")
def download_generated_document(session_id: str, token: str | None = None) -> FileResponse:
    session = get_authorized_session(session_id, token=token)
    docx = latest_generated_docx(session)
    return FileResponse(
        path=docx,
        filename=docx.name,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
