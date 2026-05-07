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
from app.services.tasks import (
    accepted_task_payload,
    find_active_session_task,
    register_task_action,
    session_task_lock,
    submit_tracked_task,
    update_task_progress,
)
from app.storage.filesystem import get_authorized_session, get_session, save_session, task_context_for_session

router = APIRouter(prefix="/api/sessions", tags=["user-marks"])

CREATE_USER_MARK_ACTION = "create_user_mark"
REVIEW_USER_MARK_CANDIDATE_ACTION = "review_user_mark_candidate"
EXPORT_USER_MARK_CANDIDATE_DRAFTS_ACTION = "export_user_mark_candidate_drafts"
REPLAY_USER_MARK_CANDIDATE_DRAFTS_ACTION = "replay_user_mark_candidate_drafts"
PREVIEW_USER_MARK_CANDIDATE_PATCHES_ACTION = "preview_user_mark_candidate_patches"
EXPORT_USER_MARK_PATCH_REVIEW_PACKAGE_ACTION = "export_user_mark_patch_review_package"
PLAN_USER_MARK_PATCH_PROMOTION_ACTION = "plan_user_mark_patch_promotion"
BUILD_USER_MARK_PATCH_MERGE_PACKAGE_ACTION = "build_user_mark_patch_merge_package"
GATE_USER_MARK_MERGE_ACCEPTANCE_ACTION = "gate_user_mark_merge_acceptance"


def _request_payload(payload: Any) -> dict[str, Any]:
    if hasattr(payload, "model_dump"):
        return payload.model_dump()
    return payload.dict()


def _phase(task_id: str, phase: str, **facts: Any) -> None:
    progress = {"phase": phase}
    progress.update({key: value for key, value in facts.items() if value is not None})
    update_task_progress(task_id, progress)


def _summary_facts(result: dict[str, Any]) -> dict[str, Any]:
    summary = result.get("summary") if isinstance(result.get("summary"), dict) else {}
    rule_candidate = result.get("rule_candidate") if isinstance(result.get("rule_candidate"), dict) else {}
    fix_candidate = result.get("fix_candidate") if isinstance(result.get("fix_candidate"), dict) else {}
    return {
        "status": result.get("status"),
        "source_mark_count": summary.get("source_mark_count"),
        "rule_candidate_count": summary.get("rule_candidate_count"),
        "fix_candidate_count": summary.get("fix_candidate_count"),
        "supplement_package_count": summary.get("supplement_package_count"),
        "rule_type": rule_candidate.get("rule_type"),
        "fix_strategy": fix_candidate.get("fix_strategy") or rule_candidate.get("fix_strategy"),
        "risk": fix_candidate.get("risk") or rule_candidate.get("risk"),
    }


def _optional_path(value: Any) -> Path | None:
    text = str(value or "").strip()
    return Path(text) if text else None


def _request_from_session(session: dict[str, Any], key: str) -> dict[str, Any]:
    value = session.get(key)
    return value if isinstance(value, dict) else {}


def _submit_session_action(
    *,
    session_id: str,
    session: dict[str, Any],
    action_name: str,
    request_key: str,
    request_payload: dict[str, Any],
    runner: Any,
    context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    with session_task_lock(session_id, f"{action_name}-submit"):
        active_task = find_active_session_task(session_id, action_name)
        if active_task:
            return {
                "session_id": session_id,
                "task_id": active_task["task_id"],
                "result": accepted_task_payload(active_task, deduplicated=True),
            }
        current = get_session(session_id)
        current[request_key] = request_payload
        save_session(current)
        submitted = submit_tracked_task(
            action_name,
            lambda task_id: runner(session_id, task_id),
            context=context or task_context_for_session(current),
            dispatch={"action": action_name, "payload": {"session_id": session_id}},
            phase=action_name,
        )
    return {"session_id": session_id, "task_id": submitted.task["task_id"], "result": submitted.accepted}


def _run_user_mark_stage(
    *,
    session_id: str,
    task_id: str,
    lock_name: str,
    request_key: str,
    result_key: str,
    failed_status: str,
    running_phase: str,
    done_phase: str,
    runner: Any,
    running_facts: dict[str, Any] | None = None,
    done_facts: Any | None = None,
) -> dict[str, Any]:
    with session_task_lock(session_id, lock_name, owner=f"task:{task_id}"):
        session = get_session(session_id)
        request = _request_from_session(session, request_key)
        try:
            _phase(task_id, running_phase, **(running_facts or {}))
            result = runner(session, request)
            facts = done_facts(result) if callable(done_facts) else {"status": result.get("status")}
            _phase(task_id, done_phase, **facts)
            session = get_session(session_id)
            session[result_key] = result
            save_session(session)
            return result
        except Exception:
            failed_session = get_session(session_id)
            failed_session["status"] = failed_status
            save_session(failed_session)
            raise


def _run_create_user_mark_for_session(session_id: str, task_id: str) -> dict[str, Any]:
    with session_task_lock(session_id, "user-mark-create-runtime", owner=f"task:{task_id}"):
        session = get_session(session_id)
        request = session.get("user_mark_create_request") if isinstance(session.get("user_mark_create_request"), dict) else {}
        try:
            _phase(
                task_id,
                "user_mark_candidate_inputs_ready",
                surface=request.get("surface"),
                issue_type=request.get("issue_type"),
            )
            _phase(task_id, "user_mark_candidate_engine_running")
            result = formatter_service.create_user_mark(
                results_dir=Path(session["artifacts_dir"]),
                surface=str(request.get("surface") or ""),
                target=request.get("target") if isinstance(request.get("target"), dict) else {},
                issue_type=str(request.get("issue_type") or ""),
                description=str(request.get("description") or ""),
                expected=request.get("expected"),
                actual=request.get("actual"),
                evidence=request.get("evidence") if isinstance(request.get("evidence"), dict) else {},
                created_by=str(request.get("created_by") or "web-user"),
            )
            _phase(task_id, "user_mark_candidate_engine_done", **_summary_facts(result))
            session = get_session(session_id)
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
        except Exception:
            failed_session = get_session(session_id)
            failed_session["status"] = "user_mark_candidate_failed"
            save_session(failed_session)
            raise


def handle_create_user_mark_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("create_user_mark dispatch requires session_id")
    return _run_create_user_mark_for_session(session_id, task_id)


def _run_review_user_mark_candidate_for_session(session_id: str, task_id: str) -> dict[str, Any]:
    with session_task_lock(session_id, "user-mark-review-runtime", owner=f"task:{task_id}"):
        session = get_session(session_id)
        request = (
            session.get("user_mark_review_request") if isinstance(session.get("user_mark_review_request"), dict) else {}
        )
        candidate_type = str(request.get("candidate_type") or "").strip()
        candidate_id = str(request.get("candidate_id") or "").strip()
        review = request.get("review") if isinstance(request.get("review"), dict) else {}
        try:
            _phase(
                task_id,
                "user_mark_candidate_review_inputs_ready",
                candidate_type=candidate_type,
                candidate_id=candidate_id,
                review_status=review.get("review_status"),
            )
            _phase(task_id, "user_mark_candidate_review_engine_running")
            try:
                result = formatter_service.review_user_mark_candidate(
                    results_dir=Path(session["artifacts_dir"]),
                    candidate_type=candidate_type,
                    candidate_id=candidate_id,
                    review_status=str(review.get("review_status") or ""),
                    reviewer=str(review.get("reviewer") or "web-user"),
                    notes=str(review.get("notes") or ""),
                )
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
            except KeyError as exc:
                raise HTTPException(status_code=404, detail=f"candidate not found: {exc}") from exc
            _phase(task_id, "user_mark_candidate_review_engine_done", **_summary_facts(result))
            session = get_session(session_id)
            session["user_mark_candidates"] = {
                "candidate_store_path": result["candidate_store_path"],
                "candidate_markdown_path": result["candidate_markdown_path"],
                "summary": result["summary"],
            }
            _phase(task_id, "user_mark_candidate_review_session_persisting")
            save_session(session)
            _phase(task_id, "user_mark_candidate_review_ready", **_summary_facts(result))
            return result
        except Exception:
            failed_session = get_session(session_id)
            failed_session["status"] = "user_mark_review_failed"
            save_session(failed_session)
            raise


def handle_review_user_mark_candidate_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("review_user_mark_candidate dispatch requires session_id")
    return _run_review_user_mark_candidate_for_session(session_id, task_id)


def _run_export_user_mark_candidate_drafts_for_session(session_id: str, task_id: str) -> dict[str, Any]:
    def runner(session: dict[str, Any], request: dict[str, Any]) -> dict[str, Any]:
        return formatter_service.export_user_mark_candidate_drafts(
            results_dir=Path(session["artifacts_dir"]),
            include_statuses=[str(item) for item in request.get("include_statuses", ["accepted"])],
        )

    return _run_user_mark_stage(
        session_id=session_id,
        task_id=task_id,
        lock_name="user-mark-draft-export-runtime",
        request_key="user_mark_draft_export_request",
        result_key="user_mark_draft_export",
        failed_status="user_mark_draft_export_failed",
        running_phase="user_mark_draft_export_running",
        done_phase="user_mark_draft_export_done",
        runner=runner,
        done_facts=lambda result: {
            "status": result.get("status"),
            "rule_draft_count": result.get("rule_draft_count"),
            "fix_draft_count": result.get("fix_draft_count"),
        },
    )


def handle_export_user_mark_candidate_drafts_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("export_user_mark_candidate_drafts dispatch requires session_id")
    return _run_export_user_mark_candidate_drafts_for_session(session_id, task_id)


def _run_replay_user_mark_candidate_drafts_for_session(session_id: str, task_id: str) -> dict[str, Any]:
    def runner(session: dict[str, Any], request: dict[str, Any]) -> dict[str, Any]:
        return formatter_service.replay_user_mark_candidate_drafts(
            results_dir=Path(session["artifacts_dir"]),
            drafts_dir=_optional_path(request.get("drafts_dir")),
        )

    return _run_user_mark_stage(
        session_id=session_id,
        task_id=task_id,
        lock_name="user-mark-draft-replay-runtime",
        request_key="user_mark_draft_replay_request",
        result_key="user_mark_draft_replay",
        failed_status="user_mark_draft_replay_failed",
        running_phase="user_mark_draft_replay_running",
        done_phase="user_mark_draft_replay_done",
        runner=runner,
    )


def handle_replay_user_mark_candidate_drafts_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("replay_user_mark_candidate_drafts dispatch requires session_id")
    return _run_replay_user_mark_candidate_drafts_for_session(session_id, task_id)


def _run_preview_user_mark_candidate_patches_for_session(session_id: str, task_id: str) -> dict[str, Any]:
    def runner(session: dict[str, Any], request: dict[str, Any]) -> dict[str, Any]:
        replay_meta = session.get("user_mark_draft_replay") if isinstance(session.get("user_mark_draft_replay"), dict) else {}
        replay_path = request.get("replay_path") or replay_meta.get("replay_path")
        return formatter_service.preview_user_mark_candidate_patches(
            results_dir=Path(session["artifacts_dir"]),
            drafts_dir=_optional_path(request.get("drafts_dir")),
            replay_path=_optional_path(replay_path),
        )

    session = get_session(session_id)
    request = _request_from_session(session, "user_mark_patch_preview_request")
    replay_meta = session.get("user_mark_draft_replay") if isinstance(session.get("user_mark_draft_replay"), dict) else {}
    return _run_user_mark_stage(
        session_id=session_id,
        task_id=task_id,
        lock_name="user-mark-patch-preview-runtime",
        request_key="user_mark_patch_preview_request",
        result_key="user_mark_patch_preview",
        failed_status="user_mark_patch_preview_failed",
        running_phase="user_mark_patch_preview_running",
        done_phase="user_mark_patch_preview_done",
        runner=runner,
        running_facts={"has_replay": bool(request.get("replay_path") or replay_meta.get("replay_path"))},
    )


def handle_preview_user_mark_candidate_patches_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("preview_user_mark_candidate_patches dispatch requires session_id")
    return _run_preview_user_mark_candidate_patches_for_session(session_id, task_id)


def _run_export_user_mark_patch_review_package_for_session(session_id: str, task_id: str) -> dict[str, Any]:
    def runner(session: dict[str, Any], request: dict[str, Any]) -> dict[str, Any]:
        replay_meta = session.get("user_mark_draft_replay") if isinstance(session.get("user_mark_draft_replay"), dict) else {}
        preview_meta = session.get("user_mark_patch_preview") if isinstance(session.get("user_mark_patch_preview"), dict) else {}
        replay_path = request.get("replay_path") or replay_meta.get("replay_path")
        preview_path = request.get("preview_path") or preview_meta.get("preview_path")
        return formatter_service.export_user_mark_patch_review_package(
            results_dir=Path(session["artifacts_dir"]),
            drafts_dir=_optional_path(request.get("drafts_dir")),
            replay_path=_optional_path(replay_path),
            preview_path=_optional_path(preview_path),
        )

    session = get_session(session_id)
    request = _request_from_session(session, "user_mark_review_package_request")
    replay_meta = session.get("user_mark_draft_replay") if isinstance(session.get("user_mark_draft_replay"), dict) else {}
    preview_meta = session.get("user_mark_patch_preview") if isinstance(session.get("user_mark_patch_preview"), dict) else {}
    return _run_user_mark_stage(
        session_id=session_id,
        task_id=task_id,
        lock_name="user-mark-review-package-runtime",
        request_key="user_mark_review_package_request",
        result_key="user_mark_review_package",
        failed_status="user_mark_review_package_failed",
        running_phase="user_mark_review_package_running",
        done_phase="user_mark_review_package_done",
        runner=runner,
        running_facts={
            "has_replay": bool(request.get("replay_path") or replay_meta.get("replay_path")),
            "has_preview": bool(request.get("preview_path") or preview_meta.get("preview_path")),
        },
    )


def handle_export_user_mark_patch_review_package_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("export_user_mark_patch_review_package dispatch requires session_id")
    return _run_export_user_mark_patch_review_package_for_session(session_id, task_id)


def _run_plan_user_mark_patch_promotion_for_session(session_id: str, task_id: str) -> dict[str, Any]:
    def runner(session: dict[str, Any], request: dict[str, Any]) -> dict[str, Any]:
        replay_meta = session.get("user_mark_draft_replay") if isinstance(session.get("user_mark_draft_replay"), dict) else {}
        preview_meta = session.get("user_mark_patch_preview") if isinstance(session.get("user_mark_patch_preview"), dict) else {}
        package_meta = session.get("user_mark_review_package") if isinstance(session.get("user_mark_review_package"), dict) else {}
        return formatter_service.plan_user_mark_patch_promotion(
            results_dir=Path(session["artifacts_dir"]),
            drafts_dir=_optional_path(request.get("drafts_dir")),
            replay_path=_optional_path(request.get("replay_path") or replay_meta.get("replay_path")),
            preview_path=_optional_path(request.get("preview_path") or preview_meta.get("preview_path")),
            package_path=_optional_path(request.get("package_path") or package_meta.get("package_path")),
        )

    session = get_session(session_id)
    request = _request_from_session(session, "user_mark_promotion_plan_request")
    replay_meta = session.get("user_mark_draft_replay") if isinstance(session.get("user_mark_draft_replay"), dict) else {}
    preview_meta = session.get("user_mark_patch_preview") if isinstance(session.get("user_mark_patch_preview"), dict) else {}
    package_meta = session.get("user_mark_review_package") if isinstance(session.get("user_mark_review_package"), dict) else {}
    return _run_user_mark_stage(
        session_id=session_id,
        task_id=task_id,
        lock_name="user-mark-promotion-plan-runtime",
        request_key="user_mark_promotion_plan_request",
        result_key="user_mark_promotion_plan",
        failed_status="user_mark_promotion_plan_failed",
        running_phase="user_mark_promotion_plan_running",
        done_phase="user_mark_promotion_plan_done",
        runner=runner,
        running_facts={
            "has_replay": bool(request.get("replay_path") or replay_meta.get("replay_path")),
            "has_preview": bool(request.get("preview_path") or preview_meta.get("preview_path")),
            "has_package": bool(request.get("package_path") or package_meta.get("package_path")),
        },
    )


def handle_plan_user_mark_patch_promotion_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("plan_user_mark_patch_promotion dispatch requires session_id")
    return _run_plan_user_mark_patch_promotion_for_session(session_id, task_id)


def _run_build_user_mark_patch_merge_package_for_session(session_id: str, task_id: str) -> dict[str, Any]:
    def runner(session: dict[str, Any], request: dict[str, Any]) -> dict[str, Any]:
        replay_meta = session.get("user_mark_draft_replay") if isinstance(session.get("user_mark_draft_replay"), dict) else {}
        preview_meta = session.get("user_mark_patch_preview") if isinstance(session.get("user_mark_patch_preview"), dict) else {}
        package_meta = session.get("user_mark_review_package") if isinstance(session.get("user_mark_review_package"), dict) else {}
        promotion_meta = session.get("user_mark_promotion_plan") if isinstance(session.get("user_mark_promotion_plan"), dict) else {}
        return formatter_service.build_user_mark_patch_merge_package(
            results_dir=Path(session["artifacts_dir"]),
            drafts_dir=_optional_path(request.get("drafts_dir")),
            replay_path=_optional_path(request.get("replay_path") or replay_meta.get("replay_path")),
            preview_path=_optional_path(request.get("preview_path") or preview_meta.get("preview_path")),
            package_path=_optional_path(request.get("package_path") or package_meta.get("package_path")),
            plan_path=_optional_path(request.get("plan_path") or promotion_meta.get("plan_path")),
        )

    session = get_session(session_id)
    request = _request_from_session(session, "user_mark_merge_package_request")
    replay_meta = session.get("user_mark_draft_replay") if isinstance(session.get("user_mark_draft_replay"), dict) else {}
    preview_meta = session.get("user_mark_patch_preview") if isinstance(session.get("user_mark_patch_preview"), dict) else {}
    package_meta = session.get("user_mark_review_package") if isinstance(session.get("user_mark_review_package"), dict) else {}
    promotion_meta = session.get("user_mark_promotion_plan") if isinstance(session.get("user_mark_promotion_plan"), dict) else {}
    return _run_user_mark_stage(
        session_id=session_id,
        task_id=task_id,
        lock_name="user-mark-merge-package-runtime",
        request_key="user_mark_merge_package_request",
        result_key="user_mark_merge_package",
        failed_status="user_mark_merge_package_failed",
        running_phase="user_mark_merge_package_running",
        done_phase="user_mark_merge_package_done",
        runner=runner,
        running_facts={
            "has_replay": bool(request.get("replay_path") or replay_meta.get("replay_path")),
            "has_preview": bool(request.get("preview_path") or preview_meta.get("preview_path")),
            "has_package": bool(request.get("package_path") or package_meta.get("package_path")),
            "has_plan": bool(request.get("plan_path") or promotion_meta.get("plan_path")),
        },
    )


def handle_build_user_mark_patch_merge_package_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("build_user_mark_patch_merge_package dispatch requires session_id")
    return _run_build_user_mark_patch_merge_package_for_session(session_id, task_id)


def _run_gate_user_mark_merge_acceptance_for_session(session_id: str, task_id: str) -> dict[str, Any]:
    def runner(session: dict[str, Any], request: dict[str, Any]) -> dict[str, Any]:
        promotion_meta = session.get("user_mark_promotion_plan") if isinstance(session.get("user_mark_promotion_plan"), dict) else {}
        merge_meta = session.get("user_mark_merge_package") if isinstance(session.get("user_mark_merge_package"), dict) else {}
        return formatter_service.gate_user_mark_merge_acceptance(
            results_dir=Path(session["artifacts_dir"]),
            drafts_dir=_optional_path(request.get("drafts_dir")),
            plan_path=_optional_path(request.get("plan_path") or promotion_meta.get("plan_path")),
            merge_package_path=_optional_path(request.get("merge_package_path") or merge_meta.get("package_path")),
        )

    session = get_session(session_id)
    request = _request_from_session(session, "user_mark_merge_acceptance_request")
    promotion_meta = session.get("user_mark_promotion_plan") if isinstance(session.get("user_mark_promotion_plan"), dict) else {}
    merge_meta = session.get("user_mark_merge_package") if isinstance(session.get("user_mark_merge_package"), dict) else {}
    return _run_user_mark_stage(
        session_id=session_id,
        task_id=task_id,
        lock_name="user-mark-merge-acceptance-runtime",
        request_key="user_mark_merge_acceptance_request",
        result_key="user_mark_merge_acceptance_gate",
        failed_status="user_mark_merge_acceptance_failed",
        running_phase="user_mark_merge_acceptance_running",
        done_phase="user_mark_merge_acceptance_done",
        runner=runner,
        running_facts={
            "has_plan": bool(request.get("plan_path") or promotion_meta.get("plan_path")),
            "has_merge_package": bool(request.get("merge_package_path") or merge_meta.get("package_path")),
        },
    )


def handle_gate_user_mark_merge_acceptance_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("gate_user_mark_merge_acceptance dispatch requires session_id")
    return _run_gate_user_mark_merge_acceptance_for_session(session_id, task_id)


register_task_action(CREATE_USER_MARK_ACTION, handle_create_user_mark_dispatch)
register_task_action(REVIEW_USER_MARK_CANDIDATE_ACTION, handle_review_user_mark_candidate_dispatch)
register_task_action(EXPORT_USER_MARK_CANDIDATE_DRAFTS_ACTION, handle_export_user_mark_candidate_drafts_dispatch)
register_task_action(REPLAY_USER_MARK_CANDIDATE_DRAFTS_ACTION, handle_replay_user_mark_candidate_drafts_dispatch)
register_task_action(PREVIEW_USER_MARK_CANDIDATE_PATCHES_ACTION, handle_preview_user_mark_candidate_patches_dispatch)
register_task_action(EXPORT_USER_MARK_PATCH_REVIEW_PACKAGE_ACTION, handle_export_user_mark_patch_review_package_dispatch)
register_task_action(PLAN_USER_MARK_PATCH_PROMOTION_ACTION, handle_plan_user_mark_patch_promotion_dispatch)
register_task_action(BUILD_USER_MARK_PATCH_MERGE_PACKAGE_ACTION, handle_build_user_mark_patch_merge_package_dispatch)
register_task_action(GATE_USER_MARK_MERGE_ACCEPTANCE_ACTION, handle_gate_user_mark_merge_acceptance_dispatch)


@router.post("/{session_id}/user-marks")
def create_user_mark(
    session_id: str,
    payload: UserMarkCreateRequest,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    with session_task_lock(session_id, "user-mark-create"):
        active_task = find_active_session_task(session_id, CREATE_USER_MARK_ACTION)
        if active_task:
            return {
                "session_id": session_id,
                "task_id": active_task["task_id"],
                "result": accepted_task_payload(active_task, deduplicated=True),
            }
        session["status"] = "user_mark_candidate_queued"
        session["user_mark_create_request"] = _request_payload(payload)
        save_session(session)
        submitted = submit_tracked_task(
            CREATE_USER_MARK_ACTION,
            lambda task_id: _run_create_user_mark_for_session(session_id, task_id),
            context=task_context_for_session(session),
            dispatch={
                "action": CREATE_USER_MARK_ACTION,
                "payload": {"session_id": session_id},
            },
            phase=CREATE_USER_MARK_ACTION,
        )
    return {"session_id": session_id, "task_id": submitted.task["task_id"], "result": submitted.accepted}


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
    with session_task_lock(session_id, "user-mark-review"):
        active_task = find_active_session_task(session_id, REVIEW_USER_MARK_CANDIDATE_ACTION)
        if active_task:
            return {
                "session_id": session_id,
                "task_id": active_task["task_id"],
                "result": accepted_task_payload(active_task, deduplicated=True),
            }
        session["user_mark_review_request"] = {
            "candidate_type": candidate_type,
            "candidate_id": candidate_id,
            "review": _request_payload(payload),
        }
        save_session(session)
        submitted = submit_tracked_task(
            REVIEW_USER_MARK_CANDIDATE_ACTION,
            lambda task_id: _run_review_user_mark_candidate_for_session(session_id, task_id),
            context=task_context_for_session(session, candidate_type=candidate_type, candidate_id=candidate_id),
            dispatch={
                "action": REVIEW_USER_MARK_CANDIDATE_ACTION,
                "payload": {"session_id": session_id},
            },
            phase=REVIEW_USER_MARK_CANDIDATE_ACTION,
        )
    return {"session_id": session_id, "task_id": submitted.task["task_id"], "result": submitted.accepted}


@router.post("/{session_id}/user-marks/export-drafts")
def export_user_mark_candidate_drafts(
    session_id: str,
    payload: UserMarkDraftExportRequest | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or UserMarkDraftExportRequest()
    return _submit_session_action(
        session_id=session_id,
        session=session,
        action_name=EXPORT_USER_MARK_CANDIDATE_DRAFTS_ACTION,
        request_key="user_mark_draft_export_request",
        request_payload=_request_payload(payload),
        runner=_run_export_user_mark_candidate_drafts_for_session,
    )


@router.post("/{session_id}/user-marks/replay-drafts")
def replay_user_mark_candidate_drafts(
    session_id: str,
    payload: UserMarkDraftReplayRequest | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or UserMarkDraftReplayRequest()
    return _submit_session_action(
        session_id=session_id,
        session=session,
        action_name=REPLAY_USER_MARK_CANDIDATE_DRAFTS_ACTION,
        request_key="user_mark_draft_replay_request",
        request_payload=_request_payload(payload),
        runner=_run_replay_user_mark_candidate_drafts_for_session,
    )


@router.post("/{session_id}/user-marks/preview-patches")
def preview_user_mark_candidate_patches(
    session_id: str,
    payload: UserMarkPatchPreviewRequest | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or UserMarkPatchPreviewRequest()
    return _submit_session_action(
        session_id=session_id,
        session=session,
        action_name=PREVIEW_USER_MARK_CANDIDATE_PATCHES_ACTION,
        request_key="user_mark_patch_preview_request",
        request_payload=_request_payload(payload),
        runner=_run_preview_user_mark_candidate_patches_for_session,
    )


@router.post("/{session_id}/user-marks/export-review-package")
def export_user_mark_patch_review_package(
    session_id: str,
    payload: UserMarkReviewPackageRequest | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or UserMarkReviewPackageRequest()
    return _submit_session_action(
        session_id=session_id,
        session=session,
        action_name=EXPORT_USER_MARK_PATCH_REVIEW_PACKAGE_ACTION,
        request_key="user_mark_review_package_request",
        request_payload=_request_payload(payload),
        runner=_run_export_user_mark_patch_review_package_for_session,
    )


@router.post("/{session_id}/user-marks/plan-promotion")
def plan_user_mark_patch_promotion(
    session_id: str,
    payload: UserMarkPromotionPlanRequest | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or UserMarkPromotionPlanRequest()
    return _submit_session_action(
        session_id=session_id,
        session=session,
        action_name=PLAN_USER_MARK_PATCH_PROMOTION_ACTION,
        request_key="user_mark_promotion_plan_request",
        request_payload=_request_payload(payload),
        runner=_run_plan_user_mark_patch_promotion_for_session,
    )


@router.post("/{session_id}/user-marks/build-merge-package")
def build_user_mark_patch_merge_package(
    session_id: str,
    payload: UserMarkMergePackageRequest | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or UserMarkMergePackageRequest()
    return _submit_session_action(
        session_id=session_id,
        session=session,
        action_name=BUILD_USER_MARK_PATCH_MERGE_PACKAGE_ACTION,
        request_key="user_mark_merge_package_request",
        request_payload=_request_payload(payload),
        runner=_run_build_user_mark_patch_merge_package_for_session,
    )


@router.post("/{session_id}/user-marks/gate-merge")
def gate_user_mark_merge_acceptance(
    session_id: str,
    payload: UserMarkMergeGateRequest | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    payload = payload or UserMarkMergeGateRequest()
    return _submit_session_action(
        session_id=session_id,
        session=session,
        action_name=GATE_USER_MARK_MERGE_ACCEPTANCE_ACTION,
        request_key="user_mark_merge_acceptance_request",
        request_payload=_request_payload(payload),
        runner=_run_gate_user_mark_merge_acceptance_for_session,
    )
