from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, Body, HTTPException

from app.api.session_utils import (
    current_structure_tree_path,
    missing_parse_block_result,
    structure_ai_review_gate_status,
    structure_ai_review_block_result,
    workflow_parse_status,
    workflow_stage_facts,
    workflow_structure_gate_status,
)
from app.core.config import DATA_ROOT, PARSE_TASK_TIMEOUT_SECONDS, RULES_TASK_TIMEOUT_SECONDS
from app.services.ai_options import build_ai_options, default_ai_options
from app.services.formatter import formatter_service
from app.services.tasks import (
    TaskTimeoutError,
    accepted_task_payload,
    blocked_by_active_workspace_task_payload,
    ensure_task_accepts_result,
    find_active_session_task,
    find_active_workspace_task,
    register_task_action,
    SESSION_WORKSPACE_RUNTIME_LOCK,
    run_tracked_task,
    session_task_lock,
    submit_tracked_task,
    update_task_progress,
)
from app.storage.filesystem import get_authorized_session, get_session, read_json, save_session, task_context_for_session
from paper_formater.structure_tree_queries import (
    project_chapter_map_from_structure_tree,
    project_content_map_from_structure_tree,
)

router = APIRouter(prefix="/api", tags=["rules"])

AUDIT_AI_RULE_READINESS_ACTION = "audit_ai_rule_readiness"
RUN_RULES_ACTION = "run_rules"
RUN_AI_RULES_ACTION = "run_ai_rules"
AUTO_RULE_TRIGGERS = {
    "auto_after_parse",
    "auto_after_structure_ai_review_passed",
    "auto_after_structure_confirmation_apply",
}


def _phase(task_id: str, phase: str, **facts: Any) -> None:
    progress = {"phase": phase}
    progress.update({key: value for key, value in facts.items() if value is not None})
    update_task_progress(task_id, progress)


def _ai_rule_readiness_facts(result: dict[str, Any]) -> dict[str, Any]:
    summary = result.get("summary") if isinstance(result.get("summary"), dict) else {}
    return {
        "status": result.get("status"),
        "rule_count": summary.get("rule_count"),
        "engine_counts": summary.get("engine_counts"),
        "ai_usage_counts": summary.get("ai_usage_counts"),
        "readiness_counts": summary.get("readiness_counts"),
        "issue_counts": summary.get("issue_counts"),
        "warning_counts": summary.get("warning_counts"),
    }


def _run_ai_rule_readiness_audit(task_id: str) -> dict[str, Any]:
    _phase(task_id, "ai_rule_readiness_inputs_ready", artifact="format-rule-definition")
    _phase(task_id, "ai_rule_readiness_engine_running")
    result = formatter_service.audit_ai_rule_readiness(output_dir=DATA_ROOT / "rule-audits")
    _phase(task_id, "ai_rule_readiness_engine_done", **_ai_rule_readiness_facts(result))
    _phase(
        task_id,
        "ai_rule_readiness_audit_persisted",
        has_audit=bool(result.get("audit_path")),
        has_markdown=bool(result.get("audit_markdown_path")),
    )
    _phase(task_id, "ai_rule_readiness_ready", **_ai_rule_readiness_facts(result))
    return result


def handle_ai_rule_readiness_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    return _run_ai_rule_readiness_audit(task_id)


def _submit_auto_generate_task(session_id: str, *, trigger: str = "auto_after_rules_ready") -> dict[str, Any] | None:
    from app.api.sessions import GENERATE_DOCUMENT_ACTION, _generate_document_for_session

    if find_active_session_task(session_id, GENERATE_DOCUMENT_ACTION):
        return None
    current_session = get_session(session_id)
    rules_result = current_session.get("rules") if isinstance(current_session.get("rules"), dict) else {}
    if rules_result.get("status") != "rules_ready":
        return None
    current_session["status"] = "generate_queued"
    save_session(current_session)
    submitted = submit_tracked_task(
        GENERATE_DOCUMENT_ACTION,
        lambda task_id: _generate_document_for_session(session_id, task_id),
        context={
            "document_id": current_session.get("document_id"),
            "paper_id": current_session.get("document_id"),
            "session_id": session_id,
            "trigger": trigger,
        },
        dispatch={
            "action": GENERATE_DOCUMENT_ACTION,
            "payload": {
                "session_id": session_id,
                "trigger": trigger,
            },
        },
        phase=GENERATE_DOCUMENT_ACTION,
    )
    return submitted.accepted


def _run_rules_for_session(
    session_id: str,
    task_id: str,
    *,
    rule_scope: str = "all",
    use_ai: bool = True,
    session_field: str = "rules",
    trigger: str = "manual",
) -> dict[str, Any]:
    should_submit_generate = False
    result: dict[str, Any] = {}
    with session_task_lock(
        session_id,
        SESSION_WORKSPACE_RUNTIME_LOCK,
        owner=f"task:{task_id}",
        stale_seconds=max(float(max(PARSE_TASK_TIMEOUT_SECONDS, RULES_TASK_TIMEOUT_SECONDS) + 60), 60.0),
    ):
        current_session = get_session(session_id)
        stage_facts = workflow_stage_facts(current_session)
        parse_status = workflow_parse_status(current_session)
        parse_ready = bool(stage_facts.get("parse_ready") or parse_status.get("ready"))
        if not parse_ready:
            result = missing_parse_block_result(
                current_session,
                status="rules_blocked_by_missing_parse",
                gate_status="blocked_by_missing_parse",
            )
            current_session["status"] = result["status"]
            current_session[session_field] = result
            save_session(current_session)
            update_task_progress(
                task_id,
                {
                    "phase": "rules_blocked_by_missing_parse",
                    "missing": result["summary"].get("missing"),
                },
            )
            return result
        gate_status = workflow_structure_gate_status(current_session)
        structure_ready = bool(stage_facts.get("structure_ready") or gate_status.get("ready"))
        if not structure_ready:
            result = structure_ai_review_block_result(
                current_session,
                status="rules_blocked_by_structure_ai_review",
                gate_status="blocked_by_structure_ai_review",
            )
            current_session["status"] = result["status"]
            current_session[session_field] = result
            save_session(current_session)
            update_task_progress(
                task_id,
                {
                    "phase": "rules_blocked_by_structure_ai_review",
                    "issue_count": gate_status["issue_count"],
                    "review_path": gate_status["review_path"],
                },
            )
            return result
        try:
            current_session["status"] = "ai_rules_running" if rule_scope == "ai" else "rules_running"
            save_session(current_session)
            update_task_progress(task_id, {"phase": "rules_prepare_inputs"})
            update_task_progress(task_id, {"phase": "ai_rules_engine_running" if rule_scope == "ai" else "rules_engine_running", "rule_scope": rule_scope})
            result = formatter_service.run_rules(
                results_dir=Path(current_session["artifacts_dir"]),
                ai_options=build_ai_options(use_ai=use_ai),
                rule_scope=rule_scope,
            )
            ensure_task_accepts_result(task_id)
            update_task_progress(
                task_id,
                {
                    "phase": "rules_report_persisting",
                    "status": result.get("status"),
                    "format_check_batch_path": result.get("format_check_batch_path"),
                },
            )
            current_session = get_session(session_id)
            current_session["status"] = result["status"]
            current_session[session_field] = result
            save_session(current_session)
            update_task_progress(task_id, {"phase": "rules_report_ready", "status": result.get("status")})
            should_submit_generate = (
                session_field == "rules"
                and rule_scope == "all"
                and result.get("status") == "rules_ready"
                and trigger in AUTO_RULE_TRIGGERS
            )
        except TaskTimeoutError:
            raise
        except Exception:
            failed_session = get_session(session_id)
            failed_session["status"] = "rules_failed"
            save_session(failed_session)
            raise
    if should_submit_generate:
        update_task_progress(task_id, {"phase": "rules_auto_generate_submitting"})
        auto_generate_task = _submit_auto_generate_task(session_id, trigger="auto_after_rules_ready")
        if auto_generate_task:
            result = dict(result)
            result["auto_generate_task"] = auto_generate_task
            result["auto_generate_task_id"] = auto_generate_task.get("task_id")
        update_task_progress(task_id, {"phase": "rules_auto_generate_submitted"})
    return result


def handle_run_rules_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("run_rules dispatch requires session_id")
    return _run_rules_for_session(session_id, task_id, trigger=str(payload.get("trigger") or "worker_dispatch"))


def handle_run_ai_rules_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("run_ai_rules dispatch requires session_id")
    return _run_rules_for_session(session_id, task_id, rule_scope="ai", use_ai=True, session_field="ai_rules")


@router.get("/rules/catalog")
def get_format_rule_catalog() -> dict[str, Any]:
    return formatter_service.get_format_rule_catalog()


@router.get("/rules/test-datasets")
def get_format_rule_test_datasets() -> dict[str, Any]:
    return formatter_service.list_format_rule_test_datasets()


@router.post("/rules/draft")
def draft_format_rule(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    description = str(payload.get("description") or "").strip()
    if not description:
        raise HTTPException(status_code=422, detail="description is required")
    return formatter_service.draft_format_rule_from_description(
        description,
        node_id=str(payload.get("node_id") or "section_body"),
        category=str(payload.get("category") or "content"),
        level=str(payload.get("level") or "required"),
    )


@router.post("/rules/catalog")
def create_format_rule(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    rule = payload.get("rule") if isinstance(payload.get("rule"), dict) else payload
    try:
        result = formatter_service.create_format_rule(rule)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if not result.get("created"):
        raise HTTPException(
            status_code=422,
            detail={
                "message": "format rule contract validation failed; definition was not written",
                "validation": result.get("validation"),
                "rule_validation_issues": result.get("rule_validation_issues"),
            },
        )
    return result


@router.post("/rules/test")
def test_format_rule_with_dataset(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    rule = payload.get("rule") if isinstance(payload.get("rule"), dict) else None
    dataset_id = str(payload.get("dataset_id") or "").strip()
    if not isinstance(rule, dict):
        raise HTTPException(status_code=422, detail="rule is required")
    if not dataset_id:
        raise HTTPException(status_code=422, detail="dataset_id is required")
    try:
        return formatter_service.test_format_rule_dataset(
            rule,
            dataset_id=dataset_id,
            ai_options=build_ai_options(use_ai=False).rule_kwargs(),
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/rules/catalog/{rule_id}")
def get_format_rule_detail(rule_id: str) -> dict[str, Any]:
    try:
        return formatter_service.get_format_rule_detail(rule_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.put("/rules/catalog/{rule_id}")
def update_format_rule_detail(rule_id: str, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    rule = payload.get("rule") if isinstance(payload.get("rule"), dict) else payload
    try:
        result = formatter_service.update_format_rule(rule_id, rule)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if not result.get("updated"):
        raise HTTPException(
            status_code=422,
            detail={
                "message": "format rule contract validation failed; definition was not written",
                "validation": result.get("validation"),
                "rule_validation_issues": result.get("rule_validation_issues"),
            },
        )
    return result


@router.post("/sessions/{session_id}/rules/test")
def test_format_rule(session_id: str, payload: dict[str, Any] = Body(...), token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    rule = payload.get("rule") if isinstance(payload.get("rule"), dict) else payload
    selected_tree = current_structure_tree_path(session)
    if not selected_tree:
        raise HTTPException(status_code=409, detail="parse task has not completed")
    paper_structure_tree = read_json(Path(selected_tree[0]))
    content_map = project_content_map_from_structure_tree(paper_structure_tree)
    chapter_map = project_chapter_map_from_structure_tree(paper_structure_tree)
    if not isinstance(content_map, dict) or not isinstance(chapter_map, dict):
        raise HTTPException(
            status_code=422,
            detail="rule test requires parse context that can be projected to content/chapter maps",
        )
    try:
        return formatter_service.test_format_rule(
            rule,
            content_map=content_map,
            chapter_map=chapter_map,
            ai_options=build_ai_options(use_ai=False).rule_kwargs(),
        )
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/rules/ai-readiness")
def get_ai_rule_readiness() -> dict[str, Any]:
    task, result = run_tracked_task(
        AUDIT_AI_RULE_READINESS_ACTION,
        _run_ai_rule_readiness_audit,
        context={"scope": "global", "artifact": "format-rule-definition"},
        dispatch={
            "action": AUDIT_AI_RULE_READINESS_ACTION,
            "payload": {"scope": "global", "artifact": "format-rule-definition"},
        },
        phase="audit_ai_rule_readiness",
    )
    return {"task_id": task["task_id"], "result": result}


register_task_action(AUDIT_AI_RULE_READINESS_ACTION, handle_ai_rule_readiness_dispatch)
register_task_action(RUN_RULES_ACTION, handle_run_rules_dispatch)
register_task_action(RUN_AI_RULES_ACTION, handle_run_ai_rules_dispatch)


@router.post("/sessions/{session_id}/rules/run")
def run_rules(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    return submit_run_rules_for_session(session_id, session)


def submit_run_rules_for_session(session_id: str, session: dict[str, Any]) -> dict[str, Any]:
    with session_task_lock(session_id, "rules"):
        blocking_task = find_active_workspace_task(session_id, exclude_kinds={RUN_RULES_ACTION})
        if blocking_task:
            return blocked_by_active_workspace_task_payload(session_id, blocking_task)
        active_task = find_active_session_task(session_id, RUN_RULES_ACTION)
        if active_task:
            return {
                "session_id": session_id,
                "task_id": active_task["task_id"],
                "result": accepted_task_payload(active_task, deduplicated=True),
            }
        stage_facts = workflow_stage_facts(session)
        gate_status = workflow_structure_gate_status(session)
        local_gate_status = structure_ai_review_gate_status(session)
        structure_ready = bool(
            stage_facts.get("structure_ready")
            or gate_status.get("ready")
            or local_gate_status.get("ready")
        )
        if not structure_ready:
            from app.services.parse_tasks import RUN_STRUCTURE_AI_REVIEW_BATCH_ACTION, _submit_structure_ai_review_task

            structure_task = _submit_structure_ai_review_task(session_id, trigger="manual_rules_rerun_structure_ai_review")
            if structure_task:
                structure_task["rerouted_from"] = RUN_RULES_ACTION
                structure_task["rerouted_to"] = RUN_STRUCTURE_AI_REVIEW_BATCH_ACTION
                structure_task["reason"] = "structure_ai_review_blocked"
                return {
                    "session_id": session_id,
                    "task_id": structure_task["task_id"],
                    "result": structure_task,
                }
        session["status"] = "rules_running"
        save_session(session)
        submitted = submit_tracked_task(
            RUN_RULES_ACTION,
            lambda task_id: _run_rules_for_session(session_id, task_id),
            context=task_context_for_session(session),
            dispatch={
                "action": RUN_RULES_ACTION,
                "payload": {
                    "session_id": session_id,
                },
            },
            phase=RUN_RULES_ACTION,
            timeout_seconds=RULES_TASK_TIMEOUT_SECONDS,
        )
    return {"session_id": session_id, "task_id": submitted.task["task_id"], "result": submitted.accepted}


@router.post("/sessions/{session_id}/rules/run-ai")
def run_ai_rules(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    with session_task_lock(session_id, "ai-rules"):
        blocking_task = find_active_workspace_task(session_id, exclude_kinds={RUN_AI_RULES_ACTION})
        if blocking_task:
            return blocked_by_active_workspace_task_payload(session_id, blocking_task)
        active_task = find_active_session_task(session_id, RUN_AI_RULES_ACTION)
        if active_task:
            return {
                "session_id": session_id,
                "task_id": active_task["task_id"],
                "result": accepted_task_payload(active_task, deduplicated=True),
            }
        session["status"] = "ai_rules_running"
        save_session(session)
        submitted = submit_tracked_task(
            RUN_AI_RULES_ACTION,
            lambda task_id: _run_rules_for_session(session_id, task_id, rule_scope="ai", use_ai=True, session_field="ai_rules"),
            context=task_context_for_session(session),
            dispatch={
                "action": RUN_AI_RULES_ACTION,
                "payload": {
                    "session_id": session_id,
                },
            },
            phase=RUN_AI_RULES_ACTION,
            timeout_seconds=RULES_TASK_TIMEOUT_SECONDS,
        )
    return {"session_id": session_id, "task_id": submitted.task["task_id"], "result": submitted.accepted}


@router.get("/sessions/{session_id}/rule-report")
def get_rule_report(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    batch, reports = _combined_rule_batches(session)
    issue_view = formatter_service.build_rule_issue_view(reports)
    issue_view = _prepend_structure_ai_review_issues(issue_view, session)
    issue_view = _prepend_generated_structure_comparison_issues(issue_view, session)
    return {
        "batch": batch,
        "reports": reports,
        "issue_view": issue_view,
    }


def _prepend_generated_structure_comparison_issues(issue_view: dict[str, Any], session: dict[str, Any]) -> dict[str, Any]:
    generated_comparison = session.get("generated_rule_comparison")
    if not isinstance(generated_comparison, dict):
        return issue_view
    status = str(generated_comparison.get("status") or "")
    if not status.startswith("generated_structure_"):
        return issue_view
    summary = generated_comparison.get("summary") if isinstance(generated_comparison.get("summary"), dict) else {}
    generated_issues: list[dict[str, Any]] = []
    for student in summary.get("students") or []:
        if not isinstance(student, dict):
            continue
        if student.get("skipped") and student.get("reason"):
            generated_issues.append(_generated_skip_issue(student))
        comparison_path = str(student.get("structure_comparison_path") or "").strip()
        if not comparison_path:
            continue
        path = Path(comparison_path)
        if not path.exists():
            continue
        comparison = read_json(path)
        for index, issue in enumerate(comparison.get("issues") or []):
            if not isinstance(issue, dict):
                continue
            generated_issues.append(_generated_structure_issue(issue, student, index, comparison_path))
    generated_issues = _group_generated_structure_root_causes(generated_issues)
    if not generated_issues:
        return {
            **issue_view,
            "generated_structure_comparison": {
                "status": status,
                "summary": _generated_structure_summary(summary),
            },
        }

    existing = [item for item in (issue_view.get("issues") or []) if isinstance(item, dict)]
    issues = [*generated_issues, *existing]
    workflow_counts = dict(issue_view.get("workflow_counts") or {})
    severity_counts = dict(issue_view.get("severity_counts") or {})
    for issue in generated_issues:
        workflow = str(issue.get("workflow_group") or "结构阻断")
        severity = str(issue.get("severity") or "严重")
        workflow_counts[workflow] = int(workflow_counts.get(workflow) or 0) + 1
        severity_counts[severity] = int(severity_counts.get(severity) or 0) + 1
    return {
        **issue_view,
        "issue_count": len(issues),
        "workflow_counts": workflow_counts,
        "severity_counts": severity_counts,
        "issues": issues,
        "generated_structure_comparison": {
            "status": status,
            "summary": _generated_structure_summary(summary),
            "issue_count": len(generated_issues),
        },
    }


def _generated_structure_summary(summary: dict[str, Any]) -> dict[str, Any]:
    return {
        "skipped_count": summary.get("skipped_count"),
        "generated_structure_blocked_count": summary.get("generated_structure_blocked_count"),
        "generated_structure_issue_count": summary.get("generated_structure_issue_count"),
        "generated_structure_aligned_count": summary.get("generated_structure_aligned_count"),
    }


def _generated_skip_issue(student: dict[str, Any]) -> dict[str, Any]:
    reason = str(student.get("reason") or "generated_structure_blocked")
    return {
        "issue_id": f"generated-structure:skip:{student.get('student') or 'student'}:{reason}",
        "student": student.get("student"),
        "rule_id": "generated_structure.compare_blocked",
        "rule_description": "生成后结构对比阻断",
        "status": "generated_structure_blocked",
        "severity": "严重",
        "severity_rank": 1,
        "workflow_group": "结构阻断",
        "workflow_rank": 1,
        "title": "生成后结构对比被阻断",
        "location": str(student.get("student") or "生成稿"),
        "block_indexes": [],
        "original_excerpt": "",
        "expected": "生成稿应能与源稿结构和源规则报告完成对比。",
        "actual": _generated_skip_reason_label(reason),
        "evidence": str(student.get("structure_comparison_path") or student.get("source_report_path") or ""),
        "fixability": "先处理结构",
        "locator_quality": "全局问题",
        "reason": reason,
        "suggested_action": "先查看生成后结构对比详情；如源规则报告缺失，先重新执行源稿规则检查，再重新生成后复核。",
        "raw_failure": reason,
        "failure_details": [],
        "raw": student,
    }


def _generated_structure_issue(issue: dict[str, Any], student: dict[str, Any], index: int, comparison_path: str) -> dict[str, Any]:
    issue_type = str(issue.get("issue_type") or "structure_mismatch")
    source_unit = issue.get("source_unit") if isinstance(issue.get("source_unit"), dict) else {}
    generated_unit = issue.get("generated_unit") if isinstance(issue.get("generated_unit"), dict) else {}
    source_binding = issue.get("source_binding") if isinstance(issue.get("source_binding"), dict) else {}
    generated_binding = issue.get("generated_binding") if isinstance(issue.get("generated_binding"), dict) else {}
    block_indexes = _generated_structure_block_indexes(source_unit, generated_unit, source_binding, generated_binding)
    title = _generated_structure_issue_title(issue_type, source_unit, generated_unit, source_binding, generated_binding)
    return {
        "issue_id": f"generated-structure:{student.get('student') or 'student'}:{index}:{issue_type}",
        "student": student.get("student"),
        "rule_id": f"generated_structure.{issue_type}",
        "root_cause_key": str(issue.get("root_cause_key") or ""),
        "rule_description": "生成稿结构与源稿结构对比",
        "status": "generated_structure_blocked",
        "severity": "严重" if str(issue.get("severity") or "") == "blocking" else "较重",
        "severity_rank": 1 if str(issue.get("severity") or "") == "blocking" else 2,
        "workflow_group": "结构阻断",
        "workflow_rank": 1,
        "title": title,
        "location": str(issue.get("path") or source_unit.get("path") or generated_unit.get("path") or "生成后结构对比"),
        "block_indexes": block_indexes,
        "original_excerpt": _generated_structure_excerpt(issue, source_unit, source_binding),
        "expected": _generated_structure_expected(issue_type, source_unit, source_binding),
        "actual": _generated_structure_actual(issue_type, generated_unit, generated_binding),
        "evidence": comparison_path,
        "fixability": "先处理结构",
        "locator_quality": "精确定位" if block_indexes else "范围定位",
        "reason": issue_type,
        "suggested_action": "先修正生成稿结构边界、标题层级或图表绑定，再重新执行生成后复核。",
        "raw_failure": issue_type,
        "failure_details": [issue],
        "raw": issue,
    }


def _group_generated_structure_root_causes(issues: list[dict[str, Any]]) -> list[dict[str, Any]]:
    grouped: list[dict[str, Any]] = []
    by_key: dict[str, dict[str, Any]] = {}
    for issue in issues:
        key = str(issue.get("root_cause_key") or "")
        if not key:
            grouped.append(issue)
            continue
        existing = by_key.get(key)
        if existing is None:
            clone = dict(issue)
            clone["issue_id"] = f"generated-structure:root-cause:{key}"
            clone["related_issue_count"] = 1
            clone["failure_details"] = list(issue.get("failure_details") or [])
            clone["related_rule_ids"] = [issue.get("rule_id")]
            by_key[key] = clone
            grouped.append(clone)
            continue
        existing["related_issue_count"] = int(existing.get("related_issue_count") or 1) + 1
        existing["failure_details"] = [*(existing.get("failure_details") or []), *(issue.get("failure_details") or [])]
        related_rule_ids = [str(item) for item in (existing.get("related_rule_ids") or []) if item]
        rule_id = str(issue.get("rule_id") or "")
        if rule_id and rule_id not in related_rule_ids:
            related_rule_ids.append(rule_id)
        existing["related_rule_ids"] = related_rule_ids
        existing["title"] = f"{existing.get('title') or '生成稿结构不一致'}（同一根因 {existing['related_issue_count']} 项）"
        existing["actual"] = f"{existing.get('actual') or '生成稿存在结构差异。'} 同一根因还影响 {existing['related_issue_count']} 个结构检查项。"
    return grouped


def _generated_structure_block_indexes(*records: dict[str, Any]) -> list[int]:
    values: list[int] = []
    for record in records:
        for key in ("start_block", "end_block", "caption_block_index", "object_block_index"):
            try:
                value = int(record.get(key))
            except (TypeError, ValueError):
                continue
            values.append(value)
    return sorted(set(values))


def _generated_structure_issue_title(
    issue_type: str,
    source_unit: dict[str, Any],
    generated_unit: dict[str, Any],
    source_binding: dict[str, Any],
    generated_binding: dict[str, Any],
) -> str:
    if issue_type == "missing_unit":
        return f"生成稿缺少结构节点：{source_unit.get('number') or ''} {source_unit.get('title') or source_unit.get('role') or ''}".strip()
    if issue_type == "unexpected_unit":
        return f"生成稿多出结构节点：{generated_unit.get('number') or ''} {generated_unit.get('title') or generated_unit.get('role') or ''}".strip()
    if issue_type == "caption_binding_mismatch":
        caption = source_binding.get("caption_text") or generated_binding.get("caption_text") or "图表题注"
        return f"生成稿图表绑定不一致：{caption}"
    if issue_type == "content_children_mismatch":
        return f"生成稿章节内容结构不一致：{source_unit.get('number') or generated_unit.get('number') or ''} {source_unit.get('title') or generated_unit.get('title') or ''}".strip()
    return f"生成稿结构不一致：{issue_type}"


def _generated_structure_excerpt(issue: dict[str, Any], source_unit: dict[str, Any], source_binding: dict[str, Any]) -> str:
    previews = issue.get("source_child_preview") if isinstance(issue.get("source_child_preview"), list) else []
    if previews:
        return " / ".join(str(item) for item in previews[:3])
    return str(source_unit.get("title") or source_binding.get("caption_text") or "")


def _generated_structure_expected(issue_type: str, source_unit: dict[str, Any], source_binding: dict[str, Any]) -> str:
    if issue_type == "caption_binding_mismatch":
        return f"源稿题注应绑定到对应图片或表格：{source_binding.get('caption_text') or ''}".strip()
    return f"保留源稿结构：{source_unit.get('number') or ''} {source_unit.get('title') or source_unit.get('role') or ''}".strip()


def _generated_structure_actual(issue_type: str, generated_unit: dict[str, Any], generated_binding: dict[str, Any]) -> str:
    if issue_type == "missing_unit":
        return "生成稿缺少该结构节点。"
    if issue_type == "caption_binding_mismatch":
        if generated_binding:
            return f"生成稿绑定为：{generated_binding.get('caption_text') or generated_binding.get('caption_block_index') or ''}".strip()
        return "生成稿缺少对应图表绑定。"
    if generated_unit:
        return f"生成稿结构：{generated_unit.get('number') or ''} {generated_unit.get('title') or generated_unit.get('role') or ''}".strip()
    return "生成稿存在结构差异。"


def _generated_skip_reason_label(reason: str) -> str:
    labels = {
        "source_format_report_missing": "源稿规则报告缺失，无法继续做生成前后规则差异对比。",
        "generated_format_report_missing": "生成稿规则报告缺失，无法继续做生成后规则差异对比。",
    }
    return labels.get(reason, reason)


def _prepend_structure_ai_review_issues(issue_view: dict[str, Any], session: dict[str, Any]) -> dict[str, Any]:
    gate = session.get("structure_ai_review_gate") if isinstance(session.get("structure_ai_review_gate"), dict) else {}
    adjustments = session.get("structure_review_adjustments") if isinstance(session.get("structure_review_adjustments"), dict) else {}
    gate_issues = [item for item in (gate.get("issues") or []) if isinstance(item, dict)]
    if not gate_issues:
        return {
            **issue_view,
            "structure_ai_review": {
                "status": gate.get("status"),
                "gate_status": gate.get("gate_status"),
                "summary": gate.get("summary") or {},
                "review_path": gate.get("review_path"),
                "structure_review_adjustments": adjustments,
            },
            "structure_ai_review_adjustments": adjustments,
        }
    existing = [item for item in (issue_view.get("issues") or []) if isinstance(item, dict)]
    adjustment_totals: dict[str, int] = {"same": 0, "changed": 0}

    for issue in gate_issues:
        review_id = _extract_structure_review_issue_id(issue)
        adjustment = adjustments.get(review_id) if isinstance(review_id, str) and isinstance(adjustments.get(review_id), dict) else None
        if adjustment:
            issue["structure_review_adjustment"] = adjustment
            issue["structure_review_hint"] = _structure_review_hint_from_adjustment(adjustment)
            adjustment_totals["changed" if str(adjustment.get("adjustment_scope") or "") == "structural_change" else "same"] += 1
    issues = [*gate_issues, *existing]
    workflow_counts = dict(issue_view.get("workflow_counts") or {})
    severity_counts = dict(issue_view.get("severity_counts") or {})
    for issue in gate_issues:
        workflow = str(issue.get("workflow_group") or "结构阻断")
        severity = str(issue.get("severity") or "严重")
        workflow_counts[workflow] = int(workflow_counts.get(workflow) or 0) + 1
        severity_counts[severity] = int(severity_counts.get(severity) or 0) + 1
    return {
        **issue_view,
        "issue_count": len(issues),
        "workflow_counts": workflow_counts,
        "severity_counts": severity_counts,
        "issues": issues,
        "structure_ai_review": {
            "status": gate.get("status"),
            "gate_status": gate.get("gate_status"),
            "summary": gate.get("summary") or {},
            "review_path": gate.get("review_path"),
            "structure_review_adjustments": adjustments,
            "adjustment_totals": adjustment_totals,
        },
        "structure_ai_review_adjustments": adjustments,
    }


def _extract_structure_review_issue_id(issue: dict[str, Any]) -> str | None:
    candidates = (
        issue.get("issue_id"),
        str(issue.get("raw", {}).get("target", {}).get("review_id") if isinstance(issue.get("raw"), dict) else ""),
        issue.get("review_id"),
        issue.get("raw", {}).get("issue_id") if isinstance(issue.get("raw"), dict) else "",
    )
    for candidate in candidates:
        if isinstance(candidate, str) and candidate:
            if candidate.startswith("structure-ai-review:"):
                return candidate.replace("structure-ai-review:", "")
            if candidate.endswith(":"):
                continue
            return candidate
    return None


def _structure_review_hint_from_adjustment(adjustment: dict[str, Any]) -> str:
    status = str(adjustment.get("compare_status") or "unknown")
    scope = str(adjustment.get("adjustment_scope") or "")
    changed = int(adjustment.get("changed_segment_count") or 0)
    change_profile = adjustment.get("compare_change_profile") if isinstance(adjustment.get("compare_change_profile"), dict) else {}
    diff_counts = change_profile.get("diff_type_counts") if isinstance(change_profile.get("diff_type_counts"), dict) else {}
    changed_field_counts = change_profile.get("changed_field_counts") if isinstance(change_profile.get("changed_field_counts"), dict) else {}
    top_diff = [
        f"{name}({count})"
        for name, count in sorted(diff_counts.items(), key=lambda item: int(item[1]), reverse=True)[:2]
    ]
    top_field = [
        f"{name}({count})"
        for name, count in sorted(changed_field_counts.items(), key=lambda item: int(item[1]), reverse=True)[:2]
    ]
    profile_hint = ""
    if top_diff or top_field:
        pieces = []
        if top_diff:
            pieces.append(f"主要差异：{', '.join(top_diff)}")
        if top_field:
            pieces.append(f"主要字段：{', '.join(top_field)}")
        profile_hint = f"{'；'.join(pieces)}，"
    if status == "same" and scope == "no_structural_change":
        return f"{profile_hint}结构树未发生边界变化，可将规则回查结果复用于该节点。"
    if scope == "structural_change" or changed > 0:
        return f"{profile_hint}结构对比存在变化，建议先完成该节点复核并重跑规则后再复查。"
    return f"{profile_hint}结构树已更新，建议确认该节点后再继续规则链路。"


def _combined_rule_batches(session: dict[str, Any]) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    batches: list[dict[str, Any]] = []
    reports: list[dict[str, Any]] = []
    seen_batch_paths: set[Path] = set()
    for field in ("rules", "ai_rules"):
        payload = session.get(field) if isinstance(session.get(field), dict) else {}
        batch_path_value = payload.get("format_check_batch_path")
        batch_path = Path(batch_path_value) if batch_path_value else Path(session["artifacts_dir"]) / "format-check-batch.json"
        if not batch_path.exists():
            continue
        resolved_batch_path = batch_path.resolve()
        if resolved_batch_path in seen_batch_paths:
            continue
        seen_batch_paths.add(resolved_batch_path)
        batch = read_json(batch_path)
        batches.append(batch)
        reports.extend(read_json(Path(item["format_report_path"])) for item in (batch.get("results") or []))
    if not batches:
        batch_path = Path(session["artifacts_dir"]) / "format-check-batch.json"
        if not batch_path.exists():
            return {"status": "missing_format_check_batch", "results": [], "status_counts": {}}, []
        batch = read_json(batch_path)
        reports = [read_json(Path(item["format_report_path"])) for item in (batch.get("results") or [])]
        return batch, reports
    status_counts: dict[str, int] = {}
    ai_review_counts: dict[str, int] = {}
    structure_context_counts: dict[str, int] = {}
    results: list[dict[str, Any]] = []
    for batch in batches:
        for status, count in (batch.get("status_counts") or {}).items():
            status_counts[status] = status_counts.get(status, 0) + int(count or 0)
        for status, count in (batch.get("ai_review_counts") or {}).items():
            ai_review_counts[status] = ai_review_counts.get(status, 0) + int(count or 0)
        for basis, count in (batch.get("structure_context_counts") or {}).items():
            structure_context_counts[basis] = structure_context_counts.get(basis, 0) + int(count or 0)
        results.extend(batch.get("results") or [])
    combined = {
        "results_dir": session["artifacts_dir"],
        "rule_scope": "combined_non_ai_ai",
        "student_count": max((int(batch.get("student_count") or 0) for batch in batches), default=0),
        "parse_ready_count": max((int(batch.get("parse_ready_count") or 0) for batch in batches), default=0),
        "status_counts": dict(sorted(status_counts.items())),
        "ai_review_counts": dict(sorted(ai_review_counts.items())),
        "structure_context_counts": dict(sorted(structure_context_counts.items())),
        "results": results,
    }
    return combined, reports
