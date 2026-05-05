from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException

from app.services.formatter import formatter_service
from app.services.tasks import save_task
from app.storage.filesystem import get_session, save_session

router = APIRouter(prefix="/api/sessions", tags=["user-marks"])


@router.post("/{session_id}/user-marks")
def create_user_mark(session_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    session = get_session(session_id)
    required = ["surface", "target", "issue_type", "description"]
    missing = [key for key in required if not payload.get(key)]
    if missing:
        raise HTTPException(status_code=400, detail=f"missing fields: {', '.join(missing)}")
    result = formatter_service.create_user_mark(
        results_dir=Path(session["artifacts_dir"]),
        surface=str(payload["surface"]),
        target=dict(payload["target"]),
        issue_type=str(payload["issue_type"]),
        description=str(payload["description"]),
        expected=payload.get("expected"),
        actual=payload.get("actual"),
        evidence=payload.get("evidence") or {},
        created_by=payload.get("created_by") or "web-user",
    )
    session["status"] = "user_mark_candidates_ready"
    session["user_mark_candidates"] = {
        "candidate_store_path": result["candidate_store_path"],
        "candidate_markdown_path": result["candidate_markdown_path"],
        "summary": result["summary"],
    }
    save_session(session)
    task = save_task("create_user_mark", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.get("/{session_id}/user-marks")
def get_user_mark_candidates(session_id: str) -> dict[str, Any]:
    session = get_session(session_id)
    result = formatter_service.list_user_mark_candidates(results_dir=Path(session["artifacts_dir"]))
    return {"session": session, "candidates": result}


@router.post("/{session_id}/user-marks/{candidate_type}/{candidate_id}/review")
def review_user_mark_candidate(
    session_id: str,
    candidate_type: str,
    candidate_id: str,
    payload: dict[str, Any],
) -> dict[str, Any]:
    session = get_session(session_id)
    try:
        result = formatter_service.review_user_mark_candidate(
            results_dir=Path(session["artifacts_dir"]),
            candidate_type=candidate_type,
            candidate_id=candidate_id,
            review_status=str(payload.get("review_status") or ""),
            reviewer=payload.get("reviewer") or "web-user",
            notes=payload.get("notes") or "",
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"candidate not found: {exc}") from exc
    session["user_mark_candidates"] = {
        "candidate_store_path": result["candidate_store_path"],
        "candidate_markdown_path": result["candidate_markdown_path"],
        "summary": result["summary"],
    }
    save_session(session)
    task = save_task("review_user_mark_candidate", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/user-marks/export-drafts")
def export_user_mark_candidate_drafts(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = get_session(session_id)
    payload = payload or {}
    result = formatter_service.export_user_mark_candidate_drafts(
        results_dir=Path(session["artifacts_dir"]),
        include_statuses=[str(item) for item in payload.get("include_statuses") or ["accepted"]],
    )
    session["user_mark_draft_export"] = result
    save_session(session)
    task = save_task("export_user_mark_candidate_drafts", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/user-marks/replay-drafts")
def replay_user_mark_candidate_drafts(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = get_session(session_id)
    payload = payload or {}
    result = formatter_service.replay_user_mark_candidate_drafts(
        results_dir=Path(session["artifacts_dir"]),
        drafts_dir=Path(payload["drafts_dir"]) if payload.get("drafts_dir") else None,
    )
    session["user_mark_draft_replay"] = result
    save_session(session)
    task = save_task("replay_user_mark_candidate_drafts", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/user-marks/preview-patches")
def preview_user_mark_candidate_patches(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = get_session(session_id)
    payload = payload or {}
    replay_meta = session.get("user_mark_draft_replay") or {}
    result = formatter_service.preview_user_mark_candidate_patches(
        results_dir=Path(session["artifacts_dir"]),
        drafts_dir=Path(payload["drafts_dir"]) if payload.get("drafts_dir") else None,
        replay_path=Path(payload.get("replay_path") or replay_meta["replay_path"])
        if payload.get("replay_path") or replay_meta.get("replay_path")
        else None,
    )
    session["user_mark_patch_preview"] = result
    save_session(session)
    task = save_task("preview_user_mark_candidate_patches", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/user-marks/export-review-package")
def export_user_mark_patch_review_package(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = get_session(session_id)
    payload = payload or {}
    replay_meta = session.get("user_mark_draft_replay") or {}
    preview_meta = session.get("user_mark_patch_preview") or {}
    result = formatter_service.export_user_mark_patch_review_package(
        results_dir=Path(session["artifacts_dir"]),
        drafts_dir=Path(payload["drafts_dir"]) if payload.get("drafts_dir") else None,
        replay_path=Path(payload.get("replay_path") or replay_meta["replay_path"])
        if payload.get("replay_path") or replay_meta.get("replay_path")
        else None,
        preview_path=Path(payload.get("preview_path") or preview_meta["preview_path"])
        if payload.get("preview_path") or preview_meta.get("preview_path")
        else None,
    )
    session["user_mark_review_package"] = result
    save_session(session)
    task = save_task("export_user_mark_patch_review_package", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/user-marks/plan-promotion")
def plan_user_mark_patch_promotion(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = get_session(session_id)
    payload = payload or {}
    replay_meta = session.get("user_mark_draft_replay") or {}
    preview_meta = session.get("user_mark_patch_preview") or {}
    package_meta = session.get("user_mark_review_package") or {}
    result = formatter_service.plan_user_mark_patch_promotion(
        results_dir=Path(session["artifacts_dir"]),
        drafts_dir=Path(payload["drafts_dir"]) if payload.get("drafts_dir") else None,
        replay_path=Path(payload.get("replay_path") or replay_meta["replay_path"])
        if payload.get("replay_path") or replay_meta.get("replay_path")
        else None,
        preview_path=Path(payload.get("preview_path") or preview_meta["preview_path"])
        if payload.get("preview_path") or preview_meta.get("preview_path")
        else None,
        package_path=Path(payload.get("package_path") or package_meta["package_path"])
        if payload.get("package_path") or package_meta.get("package_path")
        else None,
    )
    session["user_mark_promotion_plan"] = result
    save_session(session)
    task = save_task("plan_user_mark_patch_promotion", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/user-marks/build-merge-package")
def build_user_mark_patch_merge_package(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = get_session(session_id)
    payload = payload or {}
    replay_meta = session.get("user_mark_draft_replay") or {}
    preview_meta = session.get("user_mark_patch_preview") or {}
    package_meta = session.get("user_mark_review_package") or {}
    promotion_meta = session.get("user_mark_promotion_plan") or {}
    result = formatter_service.build_user_mark_patch_merge_package(
        results_dir=Path(session["artifacts_dir"]),
        drafts_dir=Path(payload["drafts_dir"]) if payload.get("drafts_dir") else None,
        replay_path=Path(payload.get("replay_path") or replay_meta["replay_path"])
        if payload.get("replay_path") or replay_meta.get("replay_path")
        else None,
        preview_path=Path(payload.get("preview_path") or preview_meta["preview_path"])
        if payload.get("preview_path") or preview_meta.get("preview_path")
        else None,
        package_path=Path(payload.get("package_path") or package_meta["package_path"])
        if payload.get("package_path") or package_meta.get("package_path")
        else None,
        plan_path=Path(payload.get("plan_path") or promotion_meta["plan_path"])
        if payload.get("plan_path") or promotion_meta.get("plan_path")
        else None,
    )
    session["user_mark_merge_package"] = result
    save_session(session)
    task = save_task("build_user_mark_patch_merge_package", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/user-marks/gate-merge")
def gate_user_mark_merge_acceptance(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = get_session(session_id)
    payload = payload or {}
    promotion_meta = session.get("user_mark_promotion_plan") or {}
    merge_meta = session.get("user_mark_merge_package") or {}
    result = formatter_service.gate_user_mark_merge_acceptance(
        results_dir=Path(session["artifacts_dir"]),
        drafts_dir=Path(payload["drafts_dir"]) if payload.get("drafts_dir") else None,
        plan_path=Path(payload.get("plan_path") or promotion_meta["plan_path"])
        if payload.get("plan_path") or promotion_meta.get("plan_path")
        else None,
        merge_package_path=Path(payload.get("merge_package_path") or merge_meta["package_path"])
        if payload.get("merge_package_path") or merge_meta.get("package_path")
        else None,
    )
    session["user_mark_merge_acceptance_gate"] = result
    save_session(session)
    task = save_task("gate_user_mark_merge_acceptance", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}
