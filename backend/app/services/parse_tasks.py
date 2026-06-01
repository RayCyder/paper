from __future__ import annotations

import math
import threading
from pathlib import Path
from typing import Any

from app.core.config import PARSE_TASK_TIMEOUT_SECONDS, RULES_TASK_TIMEOUT_SECONDS, STRUCTURE_AI_REVIEW_ENABLED
from app.services.ai_options import ai_runtime_summary, default_ai_options, default_parse_ai_options
from app.services.formatter import formatter_service
from app.services.tasks import (
    TaskTimeoutError,
    ensure_task_accepts_result,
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
RUN_STRUCTURE_CONTENT_AI_REVIEW_BATCH_ACTION = "run_structure_content_ai_review_batch"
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


def _structure_review_task_timeout_seconds(
    session: dict[str, Any],
    *,
    include_chapter_review: bool,
) -> int:
    ai_options = default_ai_options()
    base_timeout = max(int(RULES_TASK_TIMEOUT_SECONDS or 0), int(ai_options.timeout or 0))
    target_count = 0
    review_concurrency = 5
    try:
        workload = formatter_service.structure_content_review_workload(results_dir=Path(session["artifacts_dir"]))
        summary = workload.get("summary") if isinstance(workload.get("summary"), dict) else {}
        target_count = int(summary.get("target_count") or 0)
        review_concurrency = max(1, int(summary.get("review_concurrency") or review_concurrency))
    except Exception:
        target_count = 0
    content_waves = math.ceil(target_count / review_concurrency) if target_count else 1
    provider_call_waves = content_waves + (1 if include_chapter_review else 0)
    provider_timeout = int(ai_options.timeout or 0)
    if provider_timeout <= 0:
        return base_timeout
    return max(base_timeout, provider_timeout * provider_call_waves + 120)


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


def _review_result_has_open_issues(result: dict[str, Any]) -> bool:
    summary = result.get("summary") if isinstance(result.get("summary"), dict) else {}
    target_count = int(summary.get("target_count") or 0)
    review_count = int(summary.get("reviewed_count") or summary.get("review_count") or 0)
    incomplete_review = bool(target_count and review_count < target_count)
    return bool(
        incomplete_review
        or int(summary.get("issue_count") or 0) > 0
        or result.get("gate_status") in {"blocked", "blocked_by_structure_ai_review"}
    )


def structure_content_ai_review_completed(session: dict[str, Any]) -> bool:
    gate = session.get("structure_ai_review_gate") if isinstance(session.get("structure_ai_review_gate"), dict) else {}
    summary = gate.get("summary") if isinstance(gate.get("summary"), dict) else {}
    return bool(
        isinstance(summary.get("content_review"), dict)
        or gate.get("content_review_path")
        or "content_issue_count" in summary
        or "chapter_content_review_issue_count" in summary
    )


def _content_review_issue(review: dict[str, Any], index: int) -> dict[str, Any]:
    suggestion = review.get("suggestion") if isinstance(review.get("suggestion"), dict) else {}
    target = review.get("target") if isinstance(review.get("target"), dict) else {}
    task = review.get("task") if isinstance(review.get("task"), dict) else {}
    task_target = task.get("target") if isinstance(task.get("target"), dict) else {}
    review_id = str(review.get("review_id") or target.get("review_id") or suggestion.get("review_id") or task.get("review_id") or index).strip()
    block_range = task_target.get("block_range") if isinstance(task_target.get("block_range"), list) else []
    block_indexes = [int(item) for item in block_range if isinstance(item, int)]
    compare = suggestion.get("structure_tree_compare") if isinstance(suggestion.get("structure_tree_compare"), dict) else {}
    regex_compare = suggestion.get("regex_structure_tree_compare") if isinstance(suggestion.get("regex_structure_tree_compare"), dict) else {}
    reason = str(suggestion.get("reason") or "章节内容结构复核认为当前局部内容结构需要用户确认。")
    return {
        "issue_id": f"structure-content-ai-review:{review_id}",
        "student": task.get("student"),
        "rule_id": "structure.ai.content_review",
        "rule_description": "章节内容结构 AI 复核",
        "status": "blocked_by_structure_ai_review",
        "category": "structure",
        "level": "blocking",
        "node_id": target.get("path") or task_target.get("path"),
        "checked_target_count": 1,
        "severity": "严重",
        "severity_rank": 0,
        "workflow_group": "结构阻断",
        "workflow_rank": 0,
        "title": f"章节内容复核需确认：{target.get('title') or task_target.get('title') or review_id}",
        "location": f"{target.get('target_type') or task_target.get('target_type') or 'content'} / {target.get('path') or task_target.get('path') or ''}",
        "block_indexes": block_indexes,
        "original_excerpt": str(target.get("title") or task_target.get("title") or review_id),
        "expected": "当前局部内容结构树应与规则局部结构树和正文语义一致。",
        "actual": f"AI 复核结论：{suggestion.get('verdict') or review.get('status')}; {reason}",
        "evidence": "内容复核输入包含当前局部结构树、规则局部结构树、正文内容和 AI 返回结构树。",
        "fixability": "先处理结构",
        "locator_quality": "范围定位" if block_indexes else "全局问题",
        "reason": reason,
        "suggested_action": "在结构识别页查看当前结构、规则结构与 AI 结构的局部 diff 后确认采用哪一版。",
        "raw_failure": str(suggestion.get("verdict") or review.get("status") or "needs_human_review"),
        "failure_details": [],
        "raw": {
            "target": task_target or target,
            "suggestion": suggestion,
            "structure_tree_compare": compare,
            "regex_structure_tree_compare": regex_compare,
        },
    }


def _content_review_issues(content_result: dict[str, Any]) -> list[dict[str, Any]]:
    existing_issues = [item for item in (content_result.get("issues") or []) if isinstance(item, dict)]
    if existing_issues:
        return [item for item in existing_issues if not _content_review_issue_is_inconclusive(item)]
    issues: list[dict[str, Any]] = []
    for index, review in enumerate(content_result.get("reviews") or [], start=1):
        if not isinstance(review, dict):
            continue
        if _content_review_is_inconclusive(review):
            continue
        suggestion = review.get("suggestion") if isinstance(review.get("suggestion"), dict) else {}
        verdict = str(suggestion.get("verdict") or "")
        if not bool(suggestion.get("requires_user_confirmation", True)):
            continue
        if verdict not in {"suggest_change", "needs_human_review"}:
            continue
        issues.append(_content_review_issue(review, index))
    if issues:
        return issues
    if _content_reviews_are_all_inconclusive(content_result):
        return []
    if _review_result_has_open_issues(content_result):
        summary = content_result.get("summary") if isinstance(content_result.get("summary"), dict) else {}
        reason = "章节内容复核未完成或被阻断，但没有返回可直接确认的局部 review 项。"
        issues.append(
            {
                "issue_id": "structure-content-ai-review:batch",
                "student": None,
                "rule_id": "structure.ai.content_review",
                "rule_description": "章节内容结构 AI 复核",
                "status": "blocked_by_structure_ai_review",
                "category": "structure",
                "level": "blocking",
                "node_id": "chapter-content-ai-review",
                "checked_target_count": int(summary.get("target_count") or 0),
                "severity": "严重",
                "severity_rank": 0,
                "workflow_group": "结构阻断",
                "workflow_rank": 0,
                "title": "章节内容复核未完成",
                "location": "chapter-content-ai-review",
                "block_indexes": [],
                "original_excerpt": "chapter-content-ai-review",
                "expected": "章节内容局部结构复核必须完成，或返回可人工确认的局部结构差异项。",
                "actual": f"内容复核 gate_status={content_result.get('gate_status')}; summary={summary}",
                "evidence": str(content_result.get("report_path") or content_result.get("report_markdown_path") or ""),
                "fixability": "先处理结构",
                "locator_quality": "全局问题",
                "reason": reason,
                "suggested_action": "重新运行章节内容复核；如仍无局部 review 项，检查 chapter-content-ai-review.json。",
                "raw_failure": "content_review_incomplete_without_review_items",
                "failure_details": [],
                "raw": {"summary": summary, "content_review": content_result},
            }
        )
    return issues


def _content_review_issue_is_inconclusive(issue: dict[str, Any]) -> bool:
    raw = issue.get("raw") if isinstance(issue.get("raw"), dict) else {}
    suggestion = raw.get("suggestion") if isinstance(raw.get("suggestion"), dict) else {}
    return _content_review_suggestion_is_ai_unavailable(suggestion)


def _content_review_is_inconclusive(review: dict[str, Any]) -> bool:
    suggestion = review.get("suggestion") if isinstance(review.get("suggestion"), dict) else {}
    return _content_review_suggestion_is_ai_unavailable(suggestion) or str(review.get("status") or "") == "ai_unavailable"


def _content_review_suggestion_is_ai_unavailable(suggestion: dict[str, Any]) -> bool:
    return str(suggestion.get("status") or "") == "ai_unavailable"


def _content_reviews_are_all_inconclusive(content_result: dict[str, Any]) -> bool:
    reviews = [item for item in (content_result.get("reviews") or []) if isinstance(item, dict)]
    return bool(reviews) and all(_content_review_is_inconclusive(item) for item in reviews)


def _merge_structure_review_results(chapter_result: dict[str, Any], content_result: dict[str, Any] | None) -> dict[str, Any]:
    if not content_result:
        return chapter_result
    chapter_summary = chapter_result.get("summary") if isinstance(chapter_result.get("summary"), dict) else {}
    content_summary = content_result.get("summary") if isinstance(content_result.get("summary"), dict) else {}
    content_issues = _content_review_issues(content_result)
    chapter_issues = [item for item in (chapter_result.get("issues") or []) if isinstance(item, dict)]
    chapter_issue_count = int(chapter_summary.get("issue_count") or 0)
    content_issue_count = len(content_issues)
    combined_summary = {
        **chapter_summary,
        "chapter_review": chapter_summary,
        "content_review": content_summary,
        "target_count": int(chapter_summary.get("target_count") or 0) + int(content_summary.get("target_count") or 0),
        "review_count": int(chapter_summary.get("reviewed_count") or chapter_summary.get("review_count") or 0)
        + int(content_summary.get("reviewed_count") or content_summary.get("review_count") or 0),
        "issue_count": chapter_issue_count + content_issue_count,
        "chapter_issue_count": chapter_issue_count,
        "content_issue_count": content_issue_count,
    }
    has_open_issues = bool(
        chapter_issues
        or content_issues
        or _review_result_has_open_issues(chapter_result)
    )
    return {
        **chapter_result,
        "status": "structure_ai_review_blocked" if has_open_issues else "structure_ai_review_passed",
        "gate_status": "blocked" if has_open_issues else "ready",
        "summary": combined_summary,
        "issues": [*chapter_issues, *content_issues],
        "reviews": [
            *[review for review in (chapter_result.get("reviews") or []) if isinstance(review, dict)],
            *[
                {**review, "review_source": "chapter_content_ai_review_batch"}
                for review in (content_result.get("reviews") or [])
                if isinstance(review, dict)
            ],
        ],
        "chapter_review": chapter_result,
        "content_review": content_result,
        "content_review_path": content_result.get("report_path"),
        "content_review_markdown_path": content_result.get("report_markdown_path"),
    }


def _structure_ai_review_failure_gate(error: Exception, *, phase: str) -> dict[str, Any]:
    message = str(error) or error.__class__.__name__
    return {
        "status": "structure_ai_review_failed",
        "gate_status": "blocked",
        "summary": {
            "issue_count": 1,
            "chapter_issue_count": 0,
            "content_issue_count": 1 if "content" in phase else 0,
            "failure_count": 1,
        },
        "issues": [
            {
                "issue_id": f"structure-ai-review-failed:{phase}",
                "student": None,
                "rule_id": "structure.ai.review_failed",
                "rule_description": "结构 AI 复核任务失败",
                "status": "blocked_by_structure_ai_review",
                "category": "structure",
                "level": "blocking",
                "node_id": phase,
                "severity": "严重",
                "severity_rank": 0,
                "workflow_group": "结构阻断",
                "workflow_rank": 0,
                "title": "结构 AI 复核执行失败",
                "location": phase,
                "block_indexes": [],
                "original_excerpt": phase,
                "expected": "结构 AI 复核任务应完成，或返回可人工处理的复核问题。",
                "actual": message,
                "evidence": phase,
                "fixability": "需重新运行",
                "locator_quality": "全局问题",
                "reason": message,
                "suggested_action": "修复后重新运行结构 AI 复核。",
                "raw_failure": error.__class__.__name__,
                "failure_details": [],
                "raw": {"phase": phase, "error_type": error.__class__.__name__, "message": message},
            }
        ],
        "reviews": [],
        "error": {"type": error.__class__.__name__, "message": message, "phase": phase},
    }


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
        source = str(review.get("review_source") or "").strip()
        if not source:
            source = "chapter_content_ai_review_batch" if str(suggestion.get("review_kind") or "").startswith("chapter_content") else "chapter_structure_ai_review_batch"
        storage_id = f"content:{review_id}" if source == "chapter_content_ai_review_batch" else review_id
        compare = suggestion.get("structure_tree_compare") if isinstance(suggestion.get("structure_tree_compare"), dict) else {}
        compare_summary = compare.get("summary") if isinstance(compare.get("summary"), dict) else {}
        raw_compare_status = str(compare.get("status") or "unknown")
        verdict = str(suggestion.get("verdict") or suggestion.get("result") or "").strip()
        compare_status = (
            "same"
            if verdict in {"keep_current", "no_change"} or raw_compare_status == "auto_format_only"
            else raw_compare_status
        )
        changed_segment_count = int(compare_summary.get("changed") or 0)
        reviews[storage_id] = {
            "status": suggestion.get("status") or result.get("status"),
            "target": target.get("target") or suggestion.get("target") or task.get("target") or {},
            "task": task,
            "suggestion": suggestion,
            "updated_at": now_iso(),
            "source": source,
            "structure_review_adjustment": {
                "review_id": storage_id,
                "original_review_id": review_id,
                "compare_status": compare_status,
                "raw_compare_status": raw_compare_status,
                "compare_mode": compare.get("compare_mode") or "unknown",
                "risk": compare.get("risk") or "unknown",
                "same_segment_count": int(compare_summary.get("same") or 0),
                "changed_segment_count": changed_segment_count,
                "local_segment_count": int(compare_summary.get("local_segment_count") or 0),
                "ai_segment_count": int(compare_summary.get("ai_segment_count") or 0),
                "diff_count": len(compare.get("diffs") if isinstance(compare.get("diffs"), list) else []),
                "compare_change_profile": _summarize_structure_compare(compare),
                "adjustment_scope": "no_structural_change" if compare_status == "same" else "structural_change",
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
        timeout_seconds=_structure_review_task_timeout_seconds(current_session, include_chapter_review=True),
    )
    return submitted.accepted


def _submit_structure_content_ai_review_task(session_id: str, *, trigger: str = "auto_after_structure_resolved") -> dict[str, Any] | None:
    if find_active_session_task(session_id, RUN_STRUCTURE_CONTENT_AI_REVIEW_BATCH_ACTION):
        return None
    current_session = get_session(session_id)
    parse = current_session.get("parse") if isinstance(current_session.get("parse"), dict) else {}
    if not _parse_result_ready_for_rules(parse):
        return None
    current_session["status"] = "structure_content_ai_review_queued"
    current_session["updated_at"] = now_iso()
    save_session(current_session)
    submitted = submit_tracked_task(
        RUN_STRUCTURE_CONTENT_AI_REVIEW_BATCH_ACTION,
        lambda task_id: run_structure_content_ai_review_for_session(session_id, task_id),
        context={
            "document_id": current_session.get("document_id"),
            "paper_id": current_session.get("document_id"),
            "session_id": session_id,
            "trigger": trigger,
        },
        dispatch={
            "action": RUN_STRUCTURE_CONTENT_AI_REVIEW_BATCH_ACTION,
            "payload": {
                "session_id": session_id,
                "trigger": trigger,
            },
        },
        phase=RUN_STRUCTURE_CONTENT_AI_REVIEW_BATCH_ACTION,
        timeout_seconds=_structure_review_task_timeout_seconds(current_session, include_chapter_review=False),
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

        chapter_progress_lock = threading.Lock()

        def chapter_progress(progress: dict[str, Any]) -> None:
            with chapter_progress_lock:
                update_task_progress(task_id, progress)

        update_task_progress(
            task_id,
            {
                "phase": "structure_ai_review_running",
                "use_ai": ai_options.use_ai,
                "providers": list(ai_options.providers),
                "timeout": ai_options.timeout,
            },
        )
        try:
            result = formatter_service.review_chapter_structure_batch(
                results_dir=Path(current_session["artifacts_dir"]),
                ai_options=ai_options,
                progress_callback=chapter_progress,
            )
            ensure_task_accepts_result(task_id)
        except Exception as error:
            failed_session = get_session(session_id)
            failed_session["structure_ai_review_gate"] = _structure_ai_review_failure_gate(
                error,
                phase="structure_ai_review",
            )
            failed_session["status"] = "structure_ai_review_failed"
            failed_session["updated_at"] = now_iso()
            save_session(failed_session)
            raise
        chapter_result = result
        if not _review_result_has_open_issues(chapter_result):
            content_progress_lock = threading.Lock()

            def content_progress(progress: dict[str, Any]) -> None:
                with content_progress_lock:
                    update_task_progress(task_id, progress)

            update_task_progress(
                task_id,
                {
                    "phase": "structure_content_ai_review_running",
                    "use_ai": ai_options.use_ai,
                    "providers": list(ai_options.providers),
                    "timeout": ai_options.timeout,
                },
            )
            try:
                content_result = formatter_service.review_structure_content_batch(
                    results_dir=Path(current_session["artifacts_dir"]),
                    ai_options=ai_options,
                    progress_callback=content_progress,
                )
                ensure_task_accepts_result(task_id)
            except Exception as error:
                failed_session = get_session(session_id)
                failed_result = _merge_structure_review_results(
                    chapter_result,
                    _structure_ai_review_failure_gate(error, phase="structure_content_ai_review"),
                )
                failed_session["structure_ai_review_gate"] = failed_result
                failed_session["status"] = "structure_ai_review_failed"
                failed_session["updated_at"] = now_iso()
                save_session(failed_session)
                raise
            result = _merge_structure_review_results(chapter_result, content_result)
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


def run_structure_content_ai_review_for_session(session_id: str, task_id: str) -> dict[str, Any]:
    should_submit_rules = False
    with session_task_lock(
        session_id,
        SESSION_WORKSPACE_RUNTIME_LOCK,
        owner=f"task:{task_id}",
        stale_seconds=max(float(max(PARSE_TASK_TIMEOUT_SECONDS, RULES_TASK_TIMEOUT_SECONDS) + 60), 60.0),
    ):
        current_session = get_session(session_id)
        current_session["status"] = "structure_content_ai_review_running"
        current_session["updated_at"] = now_iso()
        save_session(current_session)
        ai_options = default_ai_options()
        update_task_progress(
            task_id,
            {
                "phase": "structure_content_ai_review_running",
                "use_ai": ai_options.use_ai,
                "providers": list(ai_options.providers),
                "timeout": ai_options.timeout,
            },
        )

        progress_lock = threading.Lock()

        def content_progress(progress: dict[str, Any]) -> None:
            with progress_lock:
                update_task_progress(task_id, progress)

        chapter_result = (
            current_session.get("structure_ai_review_gate")
            if isinstance(current_session.get("structure_ai_review_gate"), dict)
            else {
                "status": "structure_ai_review_passed",
                "gate_status": "ready",
                "summary": {"issue_count": 0, "target_count": 0, "review_count": 0},
                "issues": [],
                "reviews": [],
            }
        )
        try:
            content_result = formatter_service.review_structure_content_batch(
                results_dir=Path(current_session["artifacts_dir"]),
                ai_options=ai_options,
                progress_callback=content_progress,
            )
            ensure_task_accepts_result(task_id)
        except Exception as error:
            failed_session = get_session(session_id)
            failed_result = _merge_structure_review_results(
                chapter_result,
                _structure_ai_review_failure_gate(error, phase="structure_content_ai_review"),
            )
            failed_session["structure_ai_review_gate"] = failed_result
            failed_session["status"] = "structure_ai_review_failed"
            failed_session["updated_at"] = now_iso()
            save_session(failed_session)
            raise

        result = _merge_structure_review_results(chapter_result, content_result)
        update_task_progress(
            task_id,
            {
                "phase": "structure_ai_review_done",
                "status": result.get("status"),
                "issue_count": (result.get("summary") or {}).get("issue_count"),
                "review_path": result.get("content_review_path"),
            },
        )
        current_session = get_session(session_id)
        current_session["structure_ai_review_gate"] = result
        _persist_structure_ai_reviews(current_session, result)
        current_session["status"] = (
            "structure_ai_review_blocked" if _structure_ai_review_has_open_issues(current_session) else "structure_ai_review_passed"
        )
        should_submit_rules = current_session["status"] == "structure_ai_review_passed"
        current_session["updated_at"] = now_iso()
        save_session(current_session)
    if should_submit_rules:
        auto_rules_task = _submit_auto_rules_task(session_id, trigger="auto_after_structure_content_ai_review_passed")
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
        try:
            structure_task = _submit_structure_ai_review_task(session_id)
        except Exception as error:
            current_session = get_session(session_id)
            current_session["status"] = parse_result.get("status") or current_session.get("status") or "parsed"
            current_session["auto_structure_ai_review_error"] = {
                "type": error.__class__.__name__,
                "message": str(getattr(error, "detail", error)),
                "status_code": getattr(error, "status_code", None),
            }
            current_session["updated_at"] = now_iso()
            save_session(current_session)
            parse_result["auto_structure_ai_review_error"] = current_session["auto_structure_ai_review_error"]
        else:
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


def handle_structure_content_ai_review_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("run_structure_content_ai_review_batch dispatch requires session_id")
    return run_structure_content_ai_review_for_session(session_id, task_id)


register_task_action(PARSE_DOCUMENT_ACTION, handle_parse_document_dispatch)
register_task_action(RUN_STRUCTURE_AI_REVIEW_BATCH_ACTION, handle_structure_ai_review_dispatch)
register_task_action(LEGACY_RUN_STRUCTURE_AI_REVIEW_ACTION, handle_structure_ai_review_dispatch)
register_task_action(RUN_STRUCTURE_CONTENT_AI_REVIEW_BATCH_ACTION, handle_structure_content_ai_review_dispatch)
