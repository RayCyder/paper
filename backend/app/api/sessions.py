from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter
from fastapi.responses import FileResponse

from app.api.session_utils import (
    current_content_map_overrides,
    structure_chapter_map_overrides,
    structure_content_map_overrides,
)
from app.core.config import DEFAULT_TEMPLATE_DOCX
from app.schemas.requests import GenerationRequest, StructureConfirmationRequest, StructureRevisionMarksRequest
from app.services.formatter import GenerationOptions, formatter_service
from app.services.preview import build_session_preview
from app.services.tasks import list_session_tasks, run_tracked_task
from app.storage.filesystem import get_session, latest_generated_docx, read_json, save_session

router = APIRouter(prefix="/api/sessions", tags=["sessions"])


@router.get("/{session_id}/tasks")
def get_session_tasks(
    session_id: str,
    limit: int = 50,
    include_result: bool = False,
) -> dict[str, Any]:
    get_session(session_id)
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


@router.get("/{session_id}/structure")
def get_structure(session_id: str) -> dict[str, Any]:
    session = get_session(session_id)
    parse = session.get("parse") or {}
    confirmation = formatter_service.read_structure_confirmation(results_dir=Path(session["artifacts_dir"]))
    return {
        "session": session,
        "content_map": read_json(Path(parse["content_map_path"])),
        "chapter_map": read_json(Path(parse["chapter_map_path"])),
        "structure_confirmation": confirmation,
    }


@router.post("/{session_id}/structure-confirmations")
def confirm_structure(session_id: str, payload: StructureConfirmationRequest) -> dict[str, Any]:
    session = get_session(session_id)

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
        context={"session_id": session_id},
        phase="confirm_structure",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": confirmation}


@router.get("/{session_id}/structure-confirmations")
def get_structure_confirmation(session_id: str) -> dict[str, Any]:
    session = get_session(session_id)
    result = formatter_service.read_structure_confirmation(results_dir=Path(session["artifacts_dir"]))
    return {"session": session, "result": result}


@router.post("/{session_id}/structure-confirmations/apply")
def apply_structure_confirmation(session_id: str) -> dict[str, Any]:
    session = get_session(session_id)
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
        context={"session_id": session_id},
        phase="apply_structure_confirmation",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/structure-confirmations/export-revision-marks")
def export_structure_revision_marks(
    session_id: str,
    payload: StructureRevisionMarksRequest | None = None,
) -> dict[str, Any]:
    session = get_session(session_id)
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
        context={"session_id": session_id},
        phase="export_structure_revision_marks",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/rules/run")
def run_rules(session_id: str) -> dict[str, Any]:
    session = get_session(session_id)

    def action() -> dict[str, Any]:
        result = formatter_service.run_rules(
            results_dir=Path(session["artifacts_dir"]),
            content_map_overrides=structure_content_map_overrides(session),
            chapter_map_overrides=structure_chapter_map_overrides(session),
        )
        session["status"] = result["status"]
        session["rules"] = result
        save_session(session)
        return result

    task, result = run_tracked_task(
        "run_rules",
        action,
        context={"session_id": session_id},
        phase="run_rules",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.get("/{session_id}/rule-report")
def get_rule_report(session_id: str) -> dict[str, Any]:
    session = get_session(session_id)
    rules = session.get("rules") or {}
    batch_path = Path(rules.get("format_check_batch_path") or Path(session["artifacts_dir"]) / "format-check-batch.json")
    reports = [read_json(Path(item["format_report_path"])) for item in (read_json(batch_path).get("results") or [])]
    return {"batch": read_json(batch_path), "reports": reports}


@router.post("/{session_id}/generate")
def generate_document(session_id: str, payload: GenerationRequest | None = None) -> dict[str, Any]:
    session = get_session(session_id)
    payload = payload or GenerationRequest()

    def action() -> dict[str, Any]:
        result = formatter_service.generate_document(
            results_dir=Path(session["artifacts_dir"]),
            template_docx=Path(payload.template_docx or DEFAULT_TEMPLATE_DOCX),
            generation_options=GenerationOptions(
                strict=payload.strict,
                strict_level=payload.strict_level,
                table_fill_mode=payload.table_fill_mode,
            ),
            content_map_overrides=current_content_map_overrides(session),
        )
        session["status"] = result["status"]
        session["generation"] = result
        save_session(session)
        return result

    task, result = run_tracked_task(
        "generate_document",
        action,
        context={"session_id": session_id},
        phase="generate_document",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/validate")
def validate_document(session_id: str) -> dict[str, Any]:
    session = get_session(session_id)

    def action() -> dict[str, Any]:
        result = formatter_service.validate_document(results_dir=Path(session["artifacts_dir"]))
        session["status"] = result["status"]
        session["validation"] = result
        save_session(session)
        return result

    task, result = run_tracked_task(
        "validate_document",
        action,
        context={"session_id": session_id},
        phase="validate_document",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.get("/{session_id}/preview")
def preview_document(session_id: str) -> dict[str, Any]:
    session = get_session(session_id)
    return {"session_id": session_id, "result": build_session_preview(session)}


@router.get("/{session_id}/download")
def download_generated_document(session_id: str) -> FileResponse:
    session = get_session(session_id)
    docx = latest_generated_docx(session)
    return FileResponse(
        path=docx,
        filename=docx.name,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
