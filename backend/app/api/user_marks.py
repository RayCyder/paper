from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException

from app.schemas.requests import (
    UserMarkCreateRequest,
    UserMarkDraftExportRequest,
    UserMarkDraftReplayRequest,
    UserMarkMergeGateRequest,
    UserMarkMergePackageRequest,
    UserMarkPatchPreviewRequest,
    UserMarkPromotionPlanRequest,
    UserMarkReviewPackageRequest,
    UserMarkReviewRequest,
)
from app.services.formatter import formatter_service
from app.services.tasks import run_tracked_task, update_task_progress
from app.storage.filesystem import get_authorized_session, save_session, task_context_for_session

router = APIRouter(prefix="/api/sessions", tags=["user-marks"])


def _phase(task_id: str, phase: str, **facts: Any) -> None:
    progress = {"phase": phase}
    progress.update({key: value for key, value in facts.items() if value is not None})
    update_task_progress(task_id, progress)


def _summary_facts(result: dict[str, Any]) -> dict[str, Any]:
    summary = result.get("summary") if isinstance(result.get("summary"), dict) else {}
    return {
        "status": result.get("status"),
        "source_mark_count": summary.get("source_mark_count"),
        "rule_candidate_count": summary.get("rule_candidate_count"),
        "fix_candidate_count": summary.get("fix_candidate_count"),
    }


@router.post("/{session_id}/user-marks")
def create_user_mark(
    session_id: str,
    payload: UserMarkCreateRequest,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)

    def action(task_id: str) -> dict[str, Any]:
        _phase(task_id, "user_mark_candidate_inputs_ready", surface=payload.surface, issue_type=payload.issue_type)
        _phase(task_id, "user_mark_candidate_engine_running")
        result = formatter_service.create_user_mark(
            results_dir=Path(session["artifacts_dir"]),
            surface=payload.surface,
            target=payload.target,
            issue_type=payload.issue_type,
            description=payload.description,
            expected=payload.expected,
            actual=payload.actual,
            evidence=payload.evidence,
            created_by=payload.created_by,
        )
        _phase(task_id, "user_mark_candidate_engine_done", **_summary_facts(result))
        session["status"] = "user_mark_candidates_ready"
        session["user_mark_candidates"] = {
            "candidate_store_path": result["candidate_store_path"],
            "candidate_markdown_path": result["candidate_markdown_path"],
            "summary": result["summary"],
        }
        _phase(task_id, "user_mark_candidate_session_persisting")
        save_session(session)
        _phase(task_id, "user_mark_candidates_ready", **_summary_facts(result))
        return result

    task, result = run_tracked_task(
        "create_user_mark",
        action,
        context=task_context_for_session(session),
        phase="create_user_mark",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.get("/{session_id}/user-marks")
def get_user_mark_candidates(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    result = formatter_service.list_user_mark_candidates(results_dir=Path(session["artifacts_dir"]))
    return {"session": session, "candidates": result}


@router.post("/{session_id}/user-marks/{candidate_type}/{candidate_id}/review")
def review_user_mark_candidate(
    session_id: str,
    candidate_type: str,
    candidate_id: str,
    payload: UserMarkReviewRequest,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)

    def action(task_id: str) -> dict[str, Any]:
        _phase(
            task_id,
            "user_mark_candidate_review_inputs_ready",
            candidate_type=candidate_type,
            candidate_id=candidate_id,
            review_status=payload.review_status,
        )
        _phase(task_id, "user_mark_candidate_review_engine_running")
        try:
            result = formatter_service.review_user_mark_candidate(
                results_dir=Path(session["artifacts_dir"]),
                candidate_type=candidate_type,
                candidate_id=candidate_id,
                review_status=payload.review_status,
                reviewer=payload.reviewer,
                notes=payload.notes,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=f"candidate not found: {exc}") from exc
        _phase(task_id, "user_mark_candidate_review_engine_done", **_summary_facts(result))
        session["user_mark_candidates"] = {
            "candidate_store_path": result["candidate_store_path"],
            "candidate_markdown_path": result["candidate_markdown_path"],
            "summary": result["summary"],
        }
        _phase(task_id, "user_mark_candidate_review_session_persisting")
        save_session(session)
        _phase(task_id, "user_mark_candidate_review_ready", **_summary_facts(result))
        return result

    task, result = run_tracked_task(
        "review_user_mark_candidate",
        action,
        context=task_context_for_session(session, candidate_type=candidate_type, candidate_id=candidate_id),
        phase="review_user_mark_candidate",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/user-marks/export-drafts")
def export_user_mark_candidate_drafts(
    session_id: str,
    payload: UserMarkDraftExportRequest | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or UserMarkDraftExportRequest()

    def action(task_id: str) -> dict[str, Any]:
        _phase(task_id, "user_mark_draft_export_running")
        result = formatter_service.export_user_mark_candidate_drafts(
            results_dir=Path(session["artifacts_dir"]),
            include_statuses=[str(item) for item in payload.include_statuses],
        )
        _phase(
            task_id,
            "user_mark_draft_export_done",
            status=result.get("status"),
            rule_draft_count=result.get("rule_draft_count"),
            fix_draft_count=result.get("fix_draft_count"),
        )
        session["user_mark_draft_export"] = result
        save_session(session)
        return result

    task, result = run_tracked_task(
        "export_user_mark_candidate_drafts",
        action,
        context=task_context_for_session(session),
        phase="export_user_mark_candidate_drafts",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/user-marks/replay-drafts")
def replay_user_mark_candidate_drafts(
    session_id: str,
    payload: UserMarkDraftReplayRequest | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or UserMarkDraftReplayRequest()

    def action(task_id: str) -> dict[str, Any]:
        _phase(task_id, "user_mark_draft_replay_running")
        result = formatter_service.replay_user_mark_candidate_drafts(
            results_dir=Path(session["artifacts_dir"]),
            drafts_dir=Path(payload.drafts_dir) if payload.drafts_dir else None,
        )
        _phase(task_id, "user_mark_draft_replay_done", status=result.get("status"))
        session["user_mark_draft_replay"] = result
        save_session(session)
        return result

    task, result = run_tracked_task(
        "replay_user_mark_candidate_drafts",
        action,
        context=task_context_for_session(session),
        phase="replay_user_mark_candidate_drafts",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/user-marks/preview-patches")
def preview_user_mark_candidate_patches(
    session_id: str,
    payload: UserMarkPatchPreviewRequest | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or UserMarkPatchPreviewRequest()
    replay_meta = session.get("user_mark_draft_replay") or {}

    def action(task_id: str) -> dict[str, Any]:
        _phase(task_id, "user_mark_patch_preview_running", has_replay=bool(payload.replay_path or replay_meta.get("replay_path")))
        result = formatter_service.preview_user_mark_candidate_patches(
            results_dir=Path(session["artifacts_dir"]),
            drafts_dir=Path(payload.drafts_dir) if payload.drafts_dir else None,
            replay_path=Path(payload.replay_path or replay_meta["replay_path"])
            if payload.replay_path or replay_meta.get("replay_path")
            else None,
        )
        _phase(task_id, "user_mark_patch_preview_done", status=result.get("status"))
        session["user_mark_patch_preview"] = result
        save_session(session)
        return result

    task, result = run_tracked_task(
        "preview_user_mark_candidate_patches",
        action,
        context=task_context_for_session(session),
        phase="preview_user_mark_candidate_patches",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/user-marks/export-review-package")
def export_user_mark_patch_review_package(
    session_id: str,
    payload: UserMarkReviewPackageRequest | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or UserMarkReviewPackageRequest()
    replay_meta = session.get("user_mark_draft_replay") or {}
    preview_meta = session.get("user_mark_patch_preview") or {}

    def action(task_id: str) -> dict[str, Any]:
        _phase(
            task_id,
            "user_mark_review_package_running",
            has_replay=bool(payload.replay_path or replay_meta.get("replay_path")),
            has_preview=bool(payload.preview_path or preview_meta.get("preview_path")),
        )
        result = formatter_service.export_user_mark_patch_review_package(
            results_dir=Path(session["artifacts_dir"]),
            drafts_dir=Path(payload.drafts_dir) if payload.drafts_dir else None,
            replay_path=Path(payload.replay_path or replay_meta["replay_path"])
            if payload.replay_path or replay_meta.get("replay_path")
            else None,
            preview_path=Path(payload.preview_path or preview_meta["preview_path"])
            if payload.preview_path or preview_meta.get("preview_path")
            else None,
        )
        _phase(task_id, "user_mark_review_package_done", status=result.get("status"))
        session["user_mark_review_package"] = result
        save_session(session)
        return result

    task, result = run_tracked_task(
        "export_user_mark_patch_review_package",
        action,
        context=task_context_for_session(session),
        phase="export_user_mark_patch_review_package",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/user-marks/plan-promotion")
def plan_user_mark_patch_promotion(
    session_id: str,
    payload: UserMarkPromotionPlanRequest | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or UserMarkPromotionPlanRequest()
    replay_meta = session.get("user_mark_draft_replay") or {}
    preview_meta = session.get("user_mark_patch_preview") or {}
    package_meta = session.get("user_mark_review_package") or {}

    def action(task_id: str) -> dict[str, Any]:
        _phase(
            task_id,
            "user_mark_promotion_plan_running",
            has_replay=bool(payload.replay_path or replay_meta.get("replay_path")),
            has_preview=bool(payload.preview_path or preview_meta.get("preview_path")),
            has_package=bool(payload.package_path or package_meta.get("package_path")),
        )
        result = formatter_service.plan_user_mark_patch_promotion(
            results_dir=Path(session["artifacts_dir"]),
            drafts_dir=Path(payload.drafts_dir) if payload.drafts_dir else None,
            replay_path=Path(payload.replay_path or replay_meta["replay_path"])
            if payload.replay_path or replay_meta.get("replay_path")
            else None,
            preview_path=Path(payload.preview_path or preview_meta["preview_path"])
            if payload.preview_path or preview_meta.get("preview_path")
            else None,
            package_path=Path(payload.package_path or package_meta["package_path"])
            if payload.package_path or package_meta.get("package_path")
            else None,
        )
        _phase(task_id, "user_mark_promotion_plan_done", status=result.get("status"))
        session["user_mark_promotion_plan"] = result
        save_session(session)
        return result

    task, result = run_tracked_task(
        "plan_user_mark_patch_promotion",
        action,
        context=task_context_for_session(session),
        phase="plan_user_mark_patch_promotion",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/user-marks/build-merge-package")
def build_user_mark_patch_merge_package(
    session_id: str,
    payload: UserMarkMergePackageRequest | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or UserMarkMergePackageRequest()
    replay_meta = session.get("user_mark_draft_replay") or {}
    preview_meta = session.get("user_mark_patch_preview") or {}
    package_meta = session.get("user_mark_review_package") or {}
    promotion_meta = session.get("user_mark_promotion_plan") or {}

    def action(task_id: str) -> dict[str, Any]:
        _phase(
            task_id,
            "user_mark_merge_package_running",
            has_replay=bool(payload.replay_path or replay_meta.get("replay_path")),
            has_preview=bool(payload.preview_path or preview_meta.get("preview_path")),
            has_package=bool(payload.package_path or package_meta.get("package_path")),
            has_plan=bool(payload.plan_path or promotion_meta.get("plan_path")),
        )
        result = formatter_service.build_user_mark_patch_merge_package(
            results_dir=Path(session["artifacts_dir"]),
            drafts_dir=Path(payload.drafts_dir) if payload.drafts_dir else None,
            replay_path=Path(payload.replay_path or replay_meta["replay_path"])
            if payload.replay_path or replay_meta.get("replay_path")
            else None,
            preview_path=Path(payload.preview_path or preview_meta["preview_path"])
            if payload.preview_path or preview_meta.get("preview_path")
            else None,
            package_path=Path(payload.package_path or package_meta["package_path"])
            if payload.package_path or package_meta.get("package_path")
            else None,
            plan_path=Path(payload.plan_path or promotion_meta["plan_path"])
            if payload.plan_path or promotion_meta.get("plan_path")
            else None,
        )
        _phase(task_id, "user_mark_merge_package_done", status=result.get("status"))
        session["user_mark_merge_package"] = result
        save_session(session)
        return result

    task, result = run_tracked_task(
        "build_user_mark_patch_merge_package",
        action,
        context=task_context_for_session(session),
        phase="build_user_mark_patch_merge_package",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/user-marks/gate-merge")
def gate_user_mark_merge_acceptance(
    session_id: str,
    payload: UserMarkMergeGateRequest | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or UserMarkMergeGateRequest()
    promotion_meta = session.get("user_mark_promotion_plan") or {}
    merge_meta = session.get("user_mark_merge_package") or {}

    def action(task_id: str) -> dict[str, Any]:
        _phase(
            task_id,
            "user_mark_merge_acceptance_running",
            has_plan=bool(payload.plan_path or promotion_meta.get("plan_path")),
            has_merge_package=bool(payload.merge_package_path or merge_meta.get("package_path")),
        )
        result = formatter_service.gate_user_mark_merge_acceptance(
            results_dir=Path(session["artifacts_dir"]),
            drafts_dir=Path(payload.drafts_dir) if payload.drafts_dir else None,
            plan_path=Path(payload.plan_path or promotion_meta["plan_path"])
            if payload.plan_path or promotion_meta.get("plan_path")
            else None,
            merge_package_path=Path(payload.merge_package_path or merge_meta["package_path"])
            if payload.merge_package_path or merge_meta.get("package_path")
            else None,
        )
        _phase(task_id, "user_mark_merge_acceptance_done", status=result.get("status"))
        session["user_mark_merge_acceptance_gate"] = result
        save_session(session)
        return result

    task, result = run_tracked_task(
        "gate_user_mark_merge_acceptance",
        action,
        context=task_context_for_session(session),
        phase="gate_user_mark_merge_acceptance",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}
