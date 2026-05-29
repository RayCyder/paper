from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException

from app.api.sessions import _hydrate_generated_rule_comparison
from app.api.session_utils import (
    missing_parse_block_result,
    queue_counts,
    refresh_queue_counts,
    structure_ai_review_block_result,
    workflow_stage_facts,
    workflow_structure_gate_status,
)
from app.core.config import DEFAULT_TEMPLATE_DOCX
from app.schemas.requests import (
    AiEvidenceAuditRequest,
    AiPreviewRequest,
    ApplyPreviewAndRerunRequest,
    ApplyPreviewFixesRequest,
    FixApprovalRequest,
)
from app.services.ai_options import build_ai_options, default_ai_options
from app.services.formatter import GenerationOptions, formatter_service
from app.services.tasks import (
    accepted_task_payload,
    blocked_by_active_workspace_task_payload,
    find_active_session_task,
    find_active_workspace_task,
    register_task_action,
    run_tracked_task,
    SESSION_WORKSPACE_RUNTIME_LOCK,
    session_task_lock,
    submit_tracked_task,
    update_task_progress,
)
from app.storage.filesystem import (
    get_authorized_session,
    get_session,
    now_iso,
    read_json,
    save_session,
    task_context_for_session,
    write_json,
)

router = APIRouter(prefix="/api/sessions", tags=["fixes"])

APPLY_PREVIEW_AND_RERUN_ACTION = "apply_preview_fixes_and_rerun"


def _phase(task_id: str, phase: str, **facts: Any) -> None:
    progress = {"phase": phase}
    progress.update({key: value for key, value in facts.items() if value is not None})
    update_task_progress(task_id, progress)


def _summary(result: dict[str, Any]) -> dict[str, Any]:
    return result.get("summary") if isinstance(result.get("summary"), dict) else {}


def _ai_option_facts(options: Any) -> dict[str, Any]:
    return {
        "use_ai": bool(getattr(options, "use_ai", False)),
        "providers": list(getattr(options, "providers", ()) or []),
        "prompt_type": "ai_repair_suggestion",
        "timeout": getattr(options, "timeout", None),
    }


def _request_payload(payload: ApplyPreviewAndRerunRequest) -> dict[str, Any]:
    if hasattr(payload, "model_dump"):
        return payload.model_dump()
    return payload.dict()


def _fix_rerun_request_from_session(session: dict[str, Any]) -> ApplyPreviewAndRerunRequest:
    raw_request = session.get("fix_rerun_request")
    if not isinstance(raw_request, dict):
        raw_request = {}
    return ApplyPreviewAndRerunRequest(**raw_request)


def _empty_fix_queue(session: dict[str, Any], queue_path: Path) -> dict[str, Any]:
    return {
        "artifact": "approved_content_fixes",
        "status": "approval_queue_missing",
        "results_dir": str(session["artifacts_dir"]),
        "approval_queue_path": str(queue_path),
        "queue_count": 0,
        "pending_ai_suggestion_count": 0,
        "pending_human_approval_count": 0,
        "approved_count": 0,
        "items": [],
        "message": "content fix approval queue has not been generated",
    }


def _apply_preview_fixes_and_rerun_for_session(session_id: str, task_id: str) -> dict[str, Any]:
    with session_task_lock(session_id, SESSION_WORKSPACE_RUNTIME_LOCK, owner=f"task:{task_id}"):
        current_session = get_session(session_id)
        payload = _fix_rerun_request_from_session(current_session)
        preview_meta = current_session.get("fix_preview") or {}
        try:
            current_session["status"] = "applying_preview_fixes"
            save_session(current_session)
            update_task_progress(task_id, {"phase": "fix_apply_preview_running"})
            application = formatter_service.apply_fix_plan(
                results_dir=Path(current_session["artifacts_dir"]),
                preview_path=Path(preview_meta["preview_path"]) if preview_meta.get("preview_path") else None,
                approved_preview_ids=[str(item) for item in payload.approved_preview_ids],
                approve_all_preview_ready=payload.approve_all_preview_ready,
            )
            update_task_progress(
                task_id,
                {
                    "phase": "fix_apply_preview_done",
                    "status": application.get("status"),
                    "post_check_status": (application.get("post_check_plan") or {}).get("status"),
                },
            )
            current_session = get_session(session_id)
            current_session["fix_dsl_application"] = application
            current_session["fix_post_check_plan"] = application.get("post_check_plan") or {}
            stage_facts = workflow_stage_facts(current_session)
            if not stage_facts.get("parse_ready"):
                generation = missing_parse_block_result(
                    current_session,
                    status="fix_generation_blocked_by_missing_parse",
                    gate_status="blocked_by_missing_parse",
                )
                current_session["generation"] = generation
                current_session["status"] = generation["status"]
                save_session(current_session)
                update_task_progress(
                    task_id,
                    {
                        "phase": "fix_generate_blocked_by_missing_parse",
                        "missing": generation["summary"].get("missing"),
                    },
                )
                return {
                    "application": application,
                    "generation": generation,
                }
            gate_status = workflow_structure_gate_status(current_session)
            if not stage_facts.get("structure_ready"):
                generation = structure_ai_review_block_result(
                    current_session,
                    status="fix_generation_blocked_by_structure_ai_review",
                    gate_status="blocked_by_structure_ai_review",
                )
                current_session["generation"] = generation
                current_session["status"] = generation["status"]
                save_session(current_session)
                update_task_progress(
                    task_id,
                    {
                        "phase": "fix_generate_blocked_by_structure_ai_review",
                        "issue_count": gate_status["issue_count"],
                        "review_path": gate_status["review_path"],
                    },
                )
                return {
                    "application": application,
                    "generation": generation,
                }
            current_session["status"] = "generating_after_fix"
            save_session(current_session)
            update_task_progress(task_id, {"phase": "fix_generate_document_running"})
            generation = formatter_service.generate_document(
                results_dir=Path(current_session["artifacts_dir"]),
                template_docx=Path(payload.template_docx or DEFAULT_TEMPLATE_DOCX),
                generation_options=GenerationOptions(
                    strict=payload.strict,
                    strict_level=payload.strict_level,
                    table_fill_mode=payload.table_fill_mode,
                ),
            )
            update_task_progress(
                task_id,
                {
                    "phase": "fix_generate_document_done",
                    "status": generation.get("status"),
                    "generated_docx_batch_path": generation.get("generated_docx_batch_path"),
                },
            )
            current_session["generation"] = generation
            current_session["status"] = "validating_after_fix"
            save_session(current_session)
            update_task_progress(task_id, {"phase": "fix_validate_document_running"})
            validation = formatter_service.validate_document(results_dir=Path(current_session["artifacts_dir"]))
            update_task_progress(task_id, {"phase": "fix_validate_document_done", "status": validation.get("status")})
            current_session["validation"] = validation
            current_session["status"] = "comparing_generated_rules"
            save_session(current_session)
            update_task_progress(task_id, {"phase": "fix_compare_generated_rules_running"})
            comparison = formatter_service.compare_generated_rules(
                results_dir=Path(current_session["artifacts_dir"]),
                ai_options=build_ai_options(use_ai=True),
                source_format_batch_path=(current_session.get("rules") or {}).get("format_check_batch_path"),
            )
            update_task_progress(
                task_id,
                {"phase": "fix_compare_generated_rules_done", "status": comparison.get("status")},
            )
            result = {
                "application": application,
                "generation": generation,
                "validation": validation,
                "comparison": comparison,
            }
            current_session["status"] = comparison["status"]
            current_session["generated_rule_comparison"] = comparison
            save_session(current_session)
            return result
        except Exception:
            failed_session = get_session(session_id)
            failed_session["status"] = "fix_rerun_failed"
            save_session(failed_session)
            raise


def handle_apply_preview_and_rerun_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("apply_preview_fixes_and_rerun dispatch requires session_id")
    return _apply_preview_fixes_and_rerun_for_session(session_id, task_id)


register_task_action(APPLY_PREVIEW_AND_RERUN_ACTION, handle_apply_preview_and_rerun_dispatch)


@router.post("/{session_id}/fixes/propose")
def propose_fixes(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)

    def action() -> dict[str, Any]:
        tasks = formatter_service.propose_fixes(results_dir=Path(session["artifacts_dir"]))
        queue = formatter_service.build_approval_queue(
            results_dir=Path(session["artifacts_dir"]),
            tasks_path=tasks["tasks_path"],
        )
        result = {"tasks": tasks, "queue": queue}
        session["status"] = "fixes_proposed"
        session["fix_tasks"] = tasks
        session["fix_queue"] = queue
        save_session(session)
        return result

    task, result = run_tracked_task(
        "propose_fixes",
        action,
        context=task_context_for_session(session),
        phase="propose_fixes",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.get("/{session_id}/fixes")
def get_fixes(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    _hydrate_generated_rule_comparison(session)
    queue = session.get("fix_queue") or {}
    queue_path = Path(queue.get("approval_queue_path") or Path(session["artifacts_dir"]) / "approved-content-fixes.json")
    if not queue_path.exists():
        return {"session": session, "queue": _empty_fix_queue(session, queue_path)}
    return {"session": session, "queue": read_json(queue_path)}


@router.post("/{session_id}/ai/evidence-audit")
def audit_ai_evidence_packets(
    session_id: str,
    payload: AiEvidenceAuditRequest | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or AiEvidenceAuditRequest()
    tasks_meta = session.get("fix_tasks") or {}

    def action() -> dict[str, Any]:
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
        return result

    task, result = run_tracked_task(
        "audit_ai_evidence_packets",
        action,
        context=task_context_for_session(session),
        phase="audit_ai_evidence_packets",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/ai/lane-audit")
def audit_ai_lanes(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)

    def action() -> dict[str, Any]:
        result = formatter_service.audit_ai_lanes(results_dir=Path(session["artifacts_dir"]))
        session["status"] = result["status"]
        session["ai_lane_audit"] = {
            "audit_path": result["audit_path"],
            "audit_markdown_path": result["audit_markdown_path"],
            "summary": result["summary"],
        }
        save_session(session)
        return result

    task, result = run_tracked_task(
        "audit_ai_lanes",
        action,
        context=task_context_for_session(session),
        phase="audit_ai_lanes",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/fixes/preview")
def preview_fixes(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)

    def action() -> dict[str, Any]:
        result = formatter_service.preview_fix_plan(
            results_dir=Path(session["artifacts_dir"]),
        )
        session["status"] = result["status"]
        session["fix_preview"] = result
        save_session(session)
        return result

    task, result = run_tracked_task(
        "preview_fixes",
        action,
        context=task_context_for_session(session),
        phase="preview_fixes",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/fixes/ai-preview")
def preview_ai_suggestion_fixes(
    session_id: str,
    payload: AiPreviewRequest | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or AiPreviewRequest()
    tasks_meta = session.get("fix_tasks") or {}
    tasks_path = (
        Path(payload.tasks_path or tasks_meta["tasks_path"])
        if payload.tasks_path or tasks_meta.get("tasks_path")
        else None
    )

    def action(task_id: str) -> dict[str, Any]:
        _phase(task_id, "ai_repair_preview_inputs_ready", has_existing_tasks=bool(tasks_path))
        if tasks_path is None:
            _phase(task_id, "ai_repair_tasks_running")
            tasks = formatter_service.propose_fixes(results_dir=Path(session["artifacts_dir"]))
            tasks_path_for_run: Path | None = Path(tasks["tasks_path"]) if tasks.get("tasks_path") else None
            session["fix_tasks"] = tasks
            _phase(
                task_id,
                "ai_repair_tasks_done",
                status=tasks.get("status"),
                task_count=_summary(tasks).get("task_count"),
                skipped_non_ai_failure_count=_summary(tasks).get("skipped_non_ai_failure_count"),
            )
        else:
            tasks_path_for_run = tasks_path
            _phase(task_id, "ai_repair_tasks_reused", has_tasks_path=True)

        ai_options = default_ai_options()
        _phase(task_id, "ai_repair_provider_call_start", **_ai_option_facts(ai_options))
        suggestions = formatter_service.build_repair_suggestions(
            results_dir=Path(session["artifacts_dir"]),
            tasks_path=tasks_path_for_run,
            ai_options=ai_options,
        )
        _phase(
            task_id,
            "ai_repair_suggestions_done",
            status=suggestions.get("status"),
            suggestion_count=_summary(suggestions).get("suggestion_count"),
            status_counts=_summary(suggestions).get("status_counts"),
        )
        _phase(task_id, "ai_repair_preview_running")
        result = formatter_service.preview_ai_suggestions(
            results_dir=Path(session["artifacts_dir"]),
            suggestions_path=Path(suggestions["suggestions_path"]),
            tasks_path=tasks_path_for_run,
        )
        _phase(
            task_id,
            "ai_repair_preview_done",
            status=result.get("status"),
            preview_count=_summary(result).get("preview_count"),
            status_counts=_summary(result).get("status_counts"),
        )
        session["status"] = result["status"]
        session["ai_suggestions"] = suggestions
        session["fix_preview"] = result
        _phase(task_id, "ai_repair_preview_session_persisting")
        save_session(session)
        _phase(
            task_id,
            "ai_repair_preview_ready",
            status=result.get("status"),
            suggestion_count=_summary(suggestions).get("suggestion_count"),
            preview_count=_summary(result).get("preview_count"),
        )
        return result

    task, result = run_tracked_task(
        "preview_ai_suggestion_fixes",
        action,
        context=task_context_for_session(session),
        phase="preview_ai_suggestion_fixes",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/fixes/apply-preview")
def apply_preview_fixes(
    session_id: str,
    payload: ApplyPreviewFixesRequest,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    preview_meta = session.get("fix_preview") or {}

    def action() -> dict[str, Any]:
        result = formatter_service.apply_fix_plan(
            results_dir=Path(session["artifacts_dir"]),
            preview_path=Path(preview_meta["preview_path"]) if preview_meta.get("preview_path") else None,
            approved_preview_ids=[str(item) for item in payload.approved_preview_ids],
            approve_all_preview_ready=payload.approve_all_preview_ready,
        )
        session["status"] = result["status"]
        session["fix_dsl_application"] = result
        save_session(session)
        return result

    task, result = run_tracked_task(
        "apply_preview_fixes",
        action,
        context=task_context_for_session(session),
        phase="apply_preview_fixes",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/fixes/apply-preview-and-rerun")
def apply_preview_fixes_and_rerun(
    session_id: str,
    payload: ApplyPreviewAndRerunRequest,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    return submit_apply_preview_fixes_and_rerun_for_session(session_id, session, payload)


def submit_apply_preview_fixes_and_rerun_for_session(
    session_id: str,
    session: dict[str, Any],
    payload: ApplyPreviewAndRerunRequest | None = None,
) -> dict[str, Any]:
    payload = payload or _fix_rerun_request_from_session(session)
    with session_task_lock(session_id, "fix-rerun"):
        blocking_task = find_active_workspace_task(session_id, exclude_kinds={APPLY_PREVIEW_AND_RERUN_ACTION})
        if blocking_task:
            return blocked_by_active_workspace_task_payload(session_id, blocking_task)
        active_task = find_active_session_task(session_id, APPLY_PREVIEW_AND_RERUN_ACTION)
        if active_task:
            return {
                "session_id": session_id,
                "task_id": active_task["task_id"],
                "result": accepted_task_payload(active_task, deduplicated=True),
            }
        session["status"] = "fix_rerun_queued"
        session["fix_rerun_request"] = _request_payload(payload)
        save_session(session)
        submitted = submit_tracked_task(
            APPLY_PREVIEW_AND_RERUN_ACTION,
            lambda task_id: _apply_preview_fixes_and_rerun_for_session(session_id, task_id),
            context=task_context_for_session(session),
            dispatch={
                "action": APPLY_PREVIEW_AND_RERUN_ACTION,
                "payload": {"session_id": session_id},
            },
            phase=APPLY_PREVIEW_AND_RERUN_ACTION,
        )
    return {"session_id": session_id, "task_id": submitted.task["task_id"], "result": submitted.accepted}


@router.post("/{session_id}/fixes/{fix_id}/approval")
def approve_fix(
    session_id: str,
    fix_id: str,
    payload: FixApprovalRequest,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    queue_meta = session.get("fix_queue") or {}
    queue_path = Path(queue_meta.get("approval_queue_path") or Path(session["artifacts_dir"]) / "approved-content-fixes.json")

    def action() -> dict[str, Any]:
        queue = read_json(queue_path)
        matched = next((item for item in queue.get("items") or [] if str(item.get("task_id")) == fix_id), None)
        if matched is None:
            raise HTTPException(status_code=404, detail="fix item not found")

        approval_action = payload.action.lower()
        if approval_action not in {"approve", "reject"}:
            raise HTTPException(status_code=400, detail="approval action must be approve or reject")

        approved = approval_action == "approve"
        matched["approved"] = approved
        matched["approval_status"] = "approved" if approved else "rejected"
        matched["approved_by"] = payload.approved_by
        matched["approved_at"] = now_iso()
        matched["human_notes"] = payload.human_notes or matched.get("human_notes") or ""
        if payload.suggested_fix is not None:
            matched["suggested_fix"] = payload.suggested_fix

        refreshed_queue = refresh_queue_counts(queue)
        write_json(queue_path, refreshed_queue)
        session["fix_queue"]["summary"] = queue_counts(refreshed_queue)
        save_session(session)
        return {"queue": refreshed_queue, "item": matched}

    task, result = run_tracked_task(
        "approve_fix",
        action,
        context=task_context_for_session(session, fix_id=fix_id),
        phase="approve_fix",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/fixes/apply-approved")
def apply_approved_fixes(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    queue_meta = session.get("fix_queue") or {}
    queue_path = Path(queue_meta.get("approval_queue_path") or Path(session["artifacts_dir"]) / "approved-content-fixes.json")

    def action() -> dict[str, Any]:
        result = formatter_service.apply_approved_fixes(
            results_dir=Path(session["artifacts_dir"]),
            approved_fixes_path=queue_path,
        )
        session["status"] = result["status"]
        session["fix_application"] = result
        save_session(session)
        return result

    task, result = run_tracked_task(
        "apply_approved_fixes",
        action,
        context=task_context_for_session(session),
        phase="apply_approved_fixes",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}
