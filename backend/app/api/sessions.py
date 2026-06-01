from __future__ import annotations

from pathlib import Path
import re
from typing import Any

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from app.api.session_utils import (
    current_structure_tree_path,
    missing_parse_block_result,
    parse_artifacts_status,
    structure_ai_review_gate_status,
    structure_ai_review_block_result,
    workflow_stage_facts,
    workflow_stage_state,
    workflow_structure_gate_status,
)
from app.core.config import DEFAULT_TEMPLATE_DOCX, PARSE_TASK_TIMEOUT_SECONDS
from app.schemas.requests import (
    GenerationRequest,
    StructureAiReviewApplyRequest,
    StructureAiReviewRequest,
    StructureConfirmationRequest,
    StructureRevisionMarksRequest,
)
from app.services.ai_options import build_ai_options, default_ai_options
from app.services.formatter import GenerationOptions, formatter_service
from app.services.generated_delivery import generated_delivery_status
from app.services.parse_tasks import (
    LEGACY_RUN_STRUCTURE_AI_REVIEW_ACTION,
    PARSE_DOCUMENT_ACTION,
    RUN_STRUCTURE_AI_REVIEW_BATCH_ACTION,
    _submit_auto_rules_task,
    _submit_structure_content_ai_review_task,
    _submit_structure_ai_review_task,
    run_parse_for_session,
    structure_content_ai_review_completed,
)
from app.services.preview import build_session_preview
from app.services.tasks import (
    accepted_task_payload,
    blocked_by_active_workspace_task_payload,
    find_active_session_task,
    find_active_workspace_task,
    list_session_tasks,
    register_task_action,
    run_tracked_task,
    SESSION_WORKSPACE_RUNTIME_LOCK,
    session_task_lock,
    session_token_usage_summary,
    submit_tracked_task,
    update_task_progress,
    find_active_session_task_in,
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

GENERATE_DOCUMENT_ACTION = "generate_document"
REVIEW_GENERATED_DOCUMENT_ACTION = "review_generated_document"
VALIDATE_DOCUMENT_ACTION = "validate_document"
STALE_STRUCTURE_REVIEW_STATUSES = {
    "structure_ai_review_blocked",
    "structure_ai_review_running",
    "structure_ai_review_queued",
}
RECOVERABLE_TASK_STATUSES = {"failed", "interrupted", "timed_out"}
RECOVERY_ACTION_LABELS = {
    "track_active_task": "跟踪当前任务",
    "resume_parse": "继续解析",
    "retry_structure_ai_review": "重新执行结构 AI 复核",
    "run_rules": "重新运行规则检查",
    "generate_document": "重新生成论文",
    "review_generated_document": "重新复核生成稿",
    "validate_document": "重新验收生成稿",
    "apply_preview_fixes_and_rerun": "重新应用修复并复跑",
}


def _structure_application_succeeded(result: dict[str, Any], *, expected_status: str) -> bool:
    blockers = result.get("blockers")
    has_blockers = bool(blockers) if isinstance(blockers, list) else False
    status = str(result.get("status") or "").strip()
    summary = result.get("summary") if isinstance(result.get("summary"), dict) else {}
    application_count = _safe_int(summary.get("application_count"))
    return status == expected_status and not has_blockers and application_count > 0


def _structure_apply_readiness(session: dict[str, Any], result: dict[str, Any], *, expected_status: str) -> tuple[bool, dict[str, Any]]:
    stage_facts = workflow_stage_facts(session)
    gate_status = workflow_structure_gate_status(session)
    local_gate_status = structure_ai_review_gate_status(session)
    local_gate_ready = bool(local_gate_status.get("ready"))
    if local_gate_ready:
        gate_status = {
            **gate_status,
            "ready": True,
            "issue_count": 0,
            "gate_status": "ready",
            "gate": local_gate_status.get("gate") or gate_status.get("gate"),
        }
    remaining_issue_count = int(gate_status.get("issue_count") or 0)
    gate_state = str(gate_status.get("gate_status") or "").strip()
    no_remaining_reviews = remaining_issue_count == 0 and gate_state not in {"blocked", "incomplete", "pending", "queued", "running"}
    result_succeeded = _structure_application_succeeded(result, expected_status=expected_status)
    structure_ready = bool(
        stage_facts.get("parse_ready")
        and no_remaining_reviews
        and result_succeeded
        and (local_gate_ready or gate_status.get("ready") or stage_facts.get("structure_ready"))
    )
    return structure_ready, gate_status


def _submit_next_after_structure_ready(session_id: str, session: dict[str, Any], result: dict[str, Any], *, trigger: str) -> None:
    if structure_content_ai_review_completed(session):
        auto_rules_task = _submit_auto_rules_task(session_id, trigger=trigger)
        if auto_rules_task:
            result["auto_rules_task"] = auto_rules_task
            result["auto_rules_task_id"] = auto_rules_task.get("task_id")
        return
    content_task = _submit_structure_content_ai_review_task(session_id, trigger=trigger)
    if content_task:
        result["auto_content_review_task"] = content_task
        result["auto_content_review_task_id"] = content_task.get("task_id")


def _request_payload(payload: GenerationRequest) -> dict[str, Any]:
    if hasattr(payload, "model_dump"):
        return payload.model_dump()
    return payload.dict()


def _generation_request_from_session(session: dict[str, Any]) -> GenerationRequest:
    raw_request = session.get("generation_request")
    if not isinstance(raw_request, dict):
        raw_request = {}
    return GenerationRequest(**raw_request)


def _extract_block_indexes(value: Any) -> list[int]:
    if isinstance(value, bool) or value is None:
        return []
    if isinstance(value, int):
        return [value] if value >= 0 else []
    if isinstance(value, str):
        values = [int(item) for item in re.findall(r"-?\d+", value)]
        return [item for item in values if item >= 0]
    if isinstance(value, list):
        indexes: list[int] = []
        for item in value:
            indexes.extend(_extract_block_indexes(item))
        return indexes
    if isinstance(value, dict):
        indexes: list[int] = []
        for key in ("block", "block_start", "block_end", "start", "end"):
            if key in value:
                indexes.extend(_extract_block_indexes(value[key]))
        if "blocks" in value:
            indexes.extend(_extract_block_indexes(value["blocks"]))
        return indexes
    return []


def _derive_structure_review_adjustment(review_id: str, suggestion: dict[str, Any], target: dict[str, Any] | None) -> dict[str, Any]:
    compare = suggestion.get("structure_tree_compare") if isinstance(suggestion.get("structure_tree_compare"), dict) else {}
    summary = compare.get("summary") if isinstance(compare.get("summary"), dict) else {}
    diffs = compare.get("diffs") if isinstance(compare.get("diffs"), list) else []
    raw_compare_status = str(compare.get("status") or "unknown")
    verdict = str(suggestion.get("verdict") or suggestion.get("result") or "").strip()
    compare_status = (
        "same"
        if verdict in {"keep_current", "no_change"} or raw_compare_status == "auto_format_only"
        else raw_compare_status
    )

    changed_blocks = sorted({
        block
        for diff in diffs
        if isinstance(diff, dict)
        for block in _extract_block_indexes({
            **{key: diff.get(key) for key in ("blocks", "block", "block_start", "block_end", "left_blocks", "right_blocks") if key in diff},
            **{"local": diff.get("local"), "ai": diff.get("ai")},
        })
    })

    return {
        "review_id": review_id,
        "compare_status": compare_status,
        "raw_compare_status": raw_compare_status,
        "compare_mode": compare.get("compare_mode") or "unknown",
        "risk": compare.get("risk") or "unknown",
        "local_segment_count": int(summary.get("local_segment_count") or 0),
        "ai_segment_count": int(summary.get("ai_segment_count") or 0),
        "same_segment_count": int(summary.get("same") or 0),
        "changed_segment_count": int(summary.get("changed") or 0),
        "diff_count": len(diffs),
        "changed_blocks": changed_blocks,
        "compare_change_profile": {
            "diff_type_counts": _count_compare_change_types(diffs),
            "changed_field_counts": _count_changed_fields(diffs),
            "dominant_field": _derive_dominant_changed_field(diffs),
        },
        "adjustment_scope": (
            "no_structural_change" if compare_status == "same" else "structural_change"
        ),
        "target": {
            "source": target.get("source") if isinstance(target, dict) else None,
            "path": target.get("path") if isinstance(target, dict) else None,
            "target_type": target.get("target_type") if isinstance(target, dict) else None,
        },
        "updated_at": now_iso(),
    }


def _count_compare_change_types(diffs: list[Any]) -> dict[str, int]:
    if not isinstance(diffs, list):
        return {}
    counts: dict[str, int] = {}
    for diff in diffs:
        if not isinstance(diff, dict):
            continue
        diff_type = str(diff.get("type") or "unknown")
        counts[diff_type] = int(counts.get(diff_type, 0)) + 1
    return counts


def _count_changed_fields(diffs: list[Any]) -> dict[str, int]:
    if not isinstance(diffs, list):
        return {}
    counts: dict[str, int] = {}
    for diff in diffs:
        if not isinstance(diff, dict):
            continue
        changed_fields = diff.get("changed_fields") if isinstance(diff.get("changed_fields"), list) else []
        for field in changed_fields:
            if not isinstance(field, str):
                continue
            counts[field] = int(counts.get(field, 0)) + 1
    return counts


def _derive_dominant_changed_field(diffs: list[Any]) -> str | None:
    counts = _count_changed_fields(diffs)
    if not counts:
        return None
    return sorted(counts.items(), key=lambda item: item[1], reverse=True)[0][0]


def _read_structure_tree(base_path: str) -> tuple[dict[str, Any], dict[str, Any]]:
    return read_json(Path(base_path)), {
        "path": base_path,
        "source": "parse_artifact",
        "base_path": base_path,
    }


def _list_count(value: Any) -> int:
    return len(value) if isinstance(value, list) else 0


def _safe_int(value: Any) -> int:
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        return 0


def _index_sources(*indexes: Any) -> list[str]:
    sources: set[str] = set()
    for index in indexes:
        if not isinstance(index, list):
            continue
        for item in index:
            if not isinstance(item, dict):
                continue
            source = str(item.get("source") or "").strip()
            if source:
                sources.add(source)
    return sorted(sources)


def _structure_artifact_metadata(session: dict[str, Any]) -> dict[str, Any] | None:
    selected_tree = current_structure_tree_path(session)
    if not selected_tree:
        return None
    tree_path, tree_source = selected_tree
    tree = read_json(Path(tree_path))
    source_artifacts = [
        str(item)
        for item in (tree.get("source_artifacts") if isinstance(tree.get("source_artifacts"), list) else [])
        if isinstance(item, str)
    ]
    indexes = tree.get("indexes") if isinstance(tree.get("indexes"), dict) else {}
    media_split_candidates = indexes.get("media_split_candidates")
    media_bindings = indexes.get("media_bindings")
    figure_groups = indexes.get("figure_groups")
    table_groups = indexes.get("table_groups")
    formula_groups = indexes.get("formula_groups")
    paragraph_units = {
        "artifact_present": "paragraph-units.json" in source_artifacts,
        "source_artifact": "paragraph-units.json" if "paragraph-units.json" in source_artifacts else None,
        "media_split_candidate_count": _list_count(media_split_candidates),
        "media_binding_count": _list_count(media_bindings),
        "figure_group_count": _list_count(figure_groups),
        "table_group_count": _list_count(table_groups),
        "formula_group_count": _list_count(formula_groups),
        "index_sources": _index_sources(
            media_split_candidates,
            media_bindings,
            figure_groups,
            table_groups,
            formula_groups,
        ),
    }
    paragraph_units = {key: value for key, value in paragraph_units.items() if value not in (None, "", [], {})}
    metadata = {
        "active_paper_structure_tree": {
            "path": tree_path,
            "source": tree_source,
            "artifact": tree.get("artifact"),
            "schema_version": tree.get("schema_version"),
            "source_artifacts": source_artifacts,
            "paragraph_units": paragraph_units,
        }
    }
    return metadata


def _chapter_structure_phase(session: dict[str, Any]) -> dict[str, Any]:
    stage_facts = workflow_stage_facts(session)
    gate_status = workflow_structure_gate_status(session)
    gate = gate_status.get("gate") if isinstance(gate_status.get("gate"), dict) else {}
    summary = gate.get("summary") if isinstance(gate.get("summary"), dict) else {}
    chapter_issue_count = int(summary.get("chapter_issue_count") or 0)
    content_issue_count = int(summary.get("content_issue_count") or 0)
    issue_count = int(summary.get("issue_count") or 0)
    has_split_review_summary = "chapter_issue_count" in summary or "content_issue_count" in summary
    ready = bool(stage_facts.get("structure_ready")) or (
        has_split_review_summary
        and chapter_issue_count == 0
        and content_issue_count > 0
    )
    return {
        "stage": "detailed_structure_review" if ready else "chaptermap_review",
        "gate_status": gate_status.get("gate_status") or ("ready" if ready else "blocked"),
        "ready": ready,
        "issue_count": issue_count,
        "chapter_issue_count": chapter_issue_count,
        "content_issue_count": content_issue_count,
        "gate": gate,
    }


def _scalar_summary(value: Any, *, max_depth: int = 2) -> Any:
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    if isinstance(value, list):
        return {"count": len(value)}
    if not isinstance(value, dict) or max_depth <= 0:
        return None
    result: dict[str, Any] = {}
    for key, child in value.items():
        if isinstance(child, (str, int, float, bool)) or child is None:
            result[key] = child
        elif isinstance(child, list):
            if key in {"post_checks", "rule_ids"}:
                result[key] = [str(item) for item in child if item not in (None, "")]
            else:
                result[key] = {"count": len(child)}
        elif isinstance(child, dict):
            nested = _scalar_summary(child, max_depth=max_depth - 1)
            if isinstance(nested, dict) and nested:
                result[key] = nested
    return result


def _structure_review_issue_summary(issue: Any) -> dict[str, Any]:
    if not isinstance(issue, dict):
        return {}
    raw = issue.get("raw") if isinstance(issue.get("raw"), dict) else {}
    target = raw.get("target") if isinstance(raw.get("target"), dict) else {}
    return {
        key: value
        for key, value in {
            "issue_id": issue.get("issue_id") or raw.get("review_id"),
            "review_id": target.get("review_id") or issue.get("review_id") or issue.get("issue_id"),
            "path": target.get("path") or issue.get("path"),
            "title": issue.get("title") or target.get("title"),
            "message": issue.get("message") or raw.get("message") or raw.get("reason"),
            "status": issue.get("status") or raw.get("status"),
            "risk": issue.get("risk") or raw.get("risk"),
            "block_indexes": issue.get("block_indexes"),
        }.items()
        if value not in (None, "", [])
    }


def _summarize_structure_gate(gate: Any, *, issue_limit: int = 50) -> dict[str, Any]:
    if not isinstance(gate, dict) or not gate:
        return {}
    summary = gate.get("summary") if isinstance(gate.get("summary"), dict) else {}
    issues = gate.get("issues") if isinstance(gate.get("issues"), list) else []
    result = {
        "status": gate.get("status"),
        "gate_status": gate.get("gate_status"),
        "review_path": gate.get("review_path"),
        "summary": _scalar_summary(summary),
        "issue_count": len(issues),
        "issues": [_structure_review_issue_summary(issue) for issue in issues[:issue_limit]],
    }
    return {key: value for key, value in result.items() if value not in (None, "", [], {})}


def _session_structure_gate_summary(session: dict[str, Any], stage_state: dict[str, Any]) -> dict[str, Any]:
    result = _summarize_structure_gate(session.get("structure_ai_review_gate"))
    if not result:
        return result

    gates = stage_state.get("gates") if isinstance(stage_state.get("gates"), dict) else {}
    structure_gate = gates.get("structure") if isinstance(gates.get("structure"), dict) else {}
    if not structure_gate.get("ready"):
        return result

    workflow_summary = structure_gate.get("summary") if isinstance(structure_gate.get("summary"), dict) else {}
    summary = result.get("summary") if isinstance(result.get("summary"), dict) else {}
    if not summary or not workflow_summary:
        return result

    merged_summary = dict(summary)
    chapter_issues = int(workflow_summary.get("chapter_review_issue_count") or 0)
    content_issues = int(workflow_summary.get("chapter_content_review_issue_count") or 0)
    if chapter_issues == 0:
        merged_summary["chapter_review_issue_count"] = 0
        if "chapter_issue_count" in merged_summary:
            merged_summary["chapter_issue_count"] = 0
        merged_summary.pop("chapter_review", None)
    if content_issues == 0:
        merged_summary["chapter_content_review_issue_count"] = 0
        if "content_issue_count" in merged_summary:
            merged_summary["content_issue_count"] = 0
        merged_summary.pop("content_review", None)
    if chapter_issues == 0 and content_issues == 0:
        if "issue_count" in merged_summary:
            merged_summary["issue_count"] = 0
        if "resolved_issue_count" in workflow_summary:
            merged_summary["resolved_issue_count"] = workflow_summary["resolved_issue_count"]
    return {**result, "summary": merged_summary}


STRUCTURE_REVIEW_PREVIEW_LIMIT = 50


def _structure_gate_review_previews(session: dict[str, Any], chapter_phase: dict[str, Any]) -> dict[str, Any]:
    reviews = session.get("structure_ai_reviews") if isinstance(session.get("structure_ai_reviews"), dict) else {}
    gate = chapter_phase.get("gate") if isinstance(chapter_phase.get("gate"), dict) else {}
    issues = gate.get("issues") if isinstance(gate.get("issues"), list) else []
    previews: dict[str, Any] = {}
    for issue in issues[:12]:
        if not isinstance(issue, dict):
            continue
        review_id = str(issue.get("review_id") or _structure_issue_review_id(issue) or "").strip()
        if not review_id:
            continue
        stored_review_id, review = _get_structure_ai_review(reviews, review_id)
        if review is None:
            continue
        previews[stored_review_id] = _compact_structure_review_preview(review)
    if len(previews) >= STRUCTURE_REVIEW_PREVIEW_LIMIT:
        return previews
    for stored_review_id, review in reviews.items():
        if len(previews) >= STRUCTURE_REVIEW_PREVIEW_LIMIT:
            break
        if stored_review_id in previews or not isinstance(review, dict):
            continue
        preview = _compact_structure_review_preview(review)
        if preview:
            previews[str(stored_review_id)] = preview
    return previews


def _compact_structure_review_preview(review: dict[str, Any]) -> dict[str, Any]:
    suggestion = review.get("suggestion") if isinstance(review.get("suggestion"), dict) else {}
    task = review.get("task") if isinstance(review.get("task"), dict) else {}
    preview: dict[str, Any] = {
        "source": review.get("source"),
        "status": review.get("status"),
        "target": review.get("target") if isinstance(review.get("target"), dict) else task.get("target"),
        "structure_review_adjustment": review.get("structure_review_adjustment"),
    }
    if suggestion:
        preview["suggestion"] = {
            key: suggestion[key]
            for key in (
                "review_id",
                "target",
                "status",
                "verdict",
                "confidence",
                "reason",
                "requires_user_confirmation",
                "review_kind",
                "structure_tree",
                "structure_tree_compare",
                "local_structure_consensus",
                "non_adopted_ai_structure_reasons",
            )
            if key in suggestion
        }
    task_preview = {
        key: task[key]
        for key in (
            "artifact",
            "review_id",
            "target",
            "source_paragraphs",
            "evidence_packet",
        )
        if key in task
    }
    if task_preview:
        preview["task"] = task_preview
    return {key: value for key, value in preview.items() if value is not None}


GENERATED_COMPARISON_DISPLAY_LIMIT = 50


def _limited_records(value: Any, *, limit: int = GENERATED_COMPARISON_DISPLAY_LIMIT) -> list[dict[str, Any]]:
    if not isinstance(value, list):
        return []
    records = [item for item in value if isinstance(item, dict)]
    return records[:limit]


def _generated_comparison_display_item(item: Any) -> dict[str, Any]:
    if not isinstance(item, dict):
        return {}
    result: dict[str, Any] = {}
    for key, child in item.items():
        if isinstance(child, (str, int, float, bool)) or child is None:
            result[key] = child
        elif isinstance(child, list):
            if key in {"failures", "failure_details"}:
                result[key] = _limited_records(child) if key == "failure_details" else child[:GENERATED_COMPARISON_DISPLAY_LIMIT]
            elif key in {"post_checks", "rule_ids"}:
                result[key] = [str(item) for item in child if item not in (None, "")]
            else:
                result[key] = {"count": len(child)}
        elif isinstance(child, dict):
            if key in {"source", "generated"}:
                result[key] = _generated_comparison_display_item(child)
            elif key in {"fix_gate", "source_unit", "generated_unit", "source_binding", "generated_binding"}:
                result[key] = _scalar_summary(child)
            else:
                nested = _scalar_summary(child)
                if isinstance(nested, dict) and nested:
                    result[key] = nested
    return {key: child for key, child in result.items() if child not in (None, "", {}, [])}


def _generated_comparison_result_summary(result: Any) -> dict[str, Any]:
    if not isinstance(result, dict):
        return {}
    output: dict[str, Any] = {
        key: result.get(key)
        for key in ("student", "skipped", "reason", "source_report_path")
        if result.get(key) not in (None, "", [], {})
    }
    structure = result.get("structure_comparison") if isinstance(result.get("structure_comparison"), dict) else {}
    if structure:
        output["structure_comparison"] = {
            key: child
            for key, child in {
                "aligned": structure.get("aligned"),
                "summary": _scalar_summary(structure.get("summary")),
                "issues": [_generated_comparison_display_item(item) for item in _limited_records(structure.get("issues"))],
            }.items()
            if child not in (None, "", {}, [])
        }
    comparison = result.get("comparison") if isinstance(result.get("comparison"), dict) else {}
    if comparison:
        output["comparison"] = {
            key: [_generated_comparison_display_item(item) for item in _limited_records(comparison.get(key))]
            for key in ("resolved_rules", "unresolved_rules", "new_failed_rules", "source_unchecked_failed_rules")
            if _limited_records(comparison.get(key))
        }
    return output


def _generated_rule_comparison_restore_summary(summary: dict[str, Any]) -> dict[str, Any]:
    result = _scalar_summary(summary)
    if not isinstance(result, dict):
        result = {}
    queue = _limited_records(summary.get("remaining_action_queue"))
    if queue:
        result["remaining_action_queue"] = [_generated_comparison_display_item(item) for item in queue]
    plan = summary.get("manual_resolution_plan") if isinstance(summary.get("manual_resolution_plan"), dict) else {}
    if plan:
        plan_summary = _scalar_summary(plan)
        result["manual_resolution_plan"] = {
            **(plan_summary if isinstance(plan_summary, dict) else {}),
            "groups": [_generated_comparison_display_item(item) for item in _limited_records(plan.get("groups"))],
        }
    results = _limited_records(summary.get("results"))
    if results:
        result["results"] = [_generated_comparison_result_summary(item) for item in results]
    return result


def _manual_resolution_source_restore_summary(source: Any) -> dict[str, Any] | None:
    if not isinstance(source, dict) or not source:
        return None
    result = _scalar_summary(source)
    if not isinstance(result, dict):
        result = {}
    groups = _limited_records(source.get("groups"))
    if groups:
        result["groups"] = [_generated_comparison_display_item(item) for item in groups]
    return {key: value for key, value in result.items() if value not in (None, "", {}, [])}


def _text_set(values: Any) -> set[str]:
    if not isinstance(values, list):
        return set()
    return {str(item).strip() for item in values if str(item).strip()}


def _manual_resolution_source_rules(source: dict[str, Any]) -> tuple[set[str], set[str]]:
    rule_ids: set[str] = set()
    post_checks: set[str] = set()
    for group in _limited_records(source.get("groups"), limit=200):
        rule_ids.update(_text_set(group.get("rule_ids")))
        post_checks.update(_text_set(group.get("post_checks")))
    return rule_ids, post_checks


def _generated_remaining_rule_ids(summary: dict[str, Any]) -> set[str]:
    rule_ids: set[str] = set()
    for item in _limited_records(summary.get("remaining_action_queue"), limit=500):
        rule_id = str(item.get("rule_id") or "").strip()
        if rule_id:
            rule_ids.add(rule_id)
    plan = summary.get("manual_resolution_plan") if isinstance(summary.get("manual_resolution_plan"), dict) else {}
    for group in _limited_records(plan.get("groups"), limit=200):
        rule_ids.update(_text_set(group.get("rule_ids")))
    return rule_ids


def _manual_resolution_followup_summary(
    source: Any,
    generated_comparison: Any,
) -> dict[str, Any] | None:
    if not isinstance(source, dict) or not source:
        return None
    source_rule_ids, post_checks = _manual_resolution_source_rules(source)
    result: dict[str, Any] = {
        "schema_version": "source-docx-remediation-followup.v1",
        "source_session_id": source.get("source_session_id"),
        "source_manual_action_count": source.get("manual_action_count"),
        "source_rule_ids": sorted(source_rule_ids),
        "post_checks": sorted(post_checks),
    }
    if not isinstance(generated_comparison, dict) or not isinstance(generated_comparison.get("summary"), dict):
        return {**result, "status": "pending_generated_comparison"}

    summary = generated_comparison["summary"]
    remaining_rule_ids = _generated_remaining_rule_ids(summary)
    generated_status = generated_comparison.get("status") or _generated_comparison_status(summary)
    generated_new_failed_count = int(summary.get("new_failed_rule_count") or 0)
    generated_structure_issue_count = int(summary.get("generated_structure_issue_count") or 0)
    remaining_source_rule_ids = sorted(source_rule_ids & remaining_rule_ids)
    cleared_source_rule_ids = sorted(source_rule_ids - remaining_rule_ids)
    status = "clear"
    if generated_structure_issue_count:
        status = "generated_structure_mismatch"
    elif generated_new_failed_count:
        status = "generated_rules_new_failures"
    elif remaining_source_rule_ids:
        status = "manual_actions_remaining"

    return {
        **result,
        "status": status,
        "generated_comparison_status": generated_status,
        "generated_unresolved_rule_count": int(summary.get("unresolved_rule_count") or 0),
        "generated_new_failed_rule_count": generated_new_failed_count,
        "generated_structure_issue_count": generated_structure_issue_count,
        "cleared_source_rule_ids": cleared_source_rule_ids,
        "remaining_source_rule_ids": remaining_source_rule_ids,
    }


def _summarize_generated_rule_comparison(value: Any) -> dict[str, Any] | None:
    if not isinstance(value, dict) or not value:
        return None
    summary = value.get("summary") if isinstance(value.get("summary"), dict) else {}
    result = {
        "status": value.get("status"),
        "comparison_path": value.get("comparison_path"),
        "comparison_markdown_path": value.get("comparison_markdown_path"),
        "repair_report_path": value.get("repair_report_path"),
        "repair_report_markdown_path": value.get("repair_report_markdown_path"),
        "summary": _generated_rule_comparison_restore_summary(summary),
    }
    return {key: child for key, child in result.items() if child not in (None, "", {}, [])}


def _summarize_status_artifact(value: Any, *, path_keys: tuple[str, ...] = ()) -> dict[str, Any] | None:
    if not isinstance(value, dict) or not value:
        return None
    result: dict[str, Any] = {}
    for key in ("status", *path_keys):
        if value.get(key) not in (None, ""):
            result[key] = value.get(key)
    summary = value.get("summary") if isinstance(value.get("summary"), dict) else {}
    if summary:
        result["summary"] = _scalar_summary(summary)
    return result or None


def _session_structure_confirmation_summary(session: dict[str, Any]) -> dict[str, Any] | None:
    confirmation = session.get("structure_confirmation")
    if not isinstance(confirmation, dict) or not confirmation:
        return None
    return _reconcile_structure_confirmation_with_resolved_ai_gate(session, confirmation)


def _session_restore_summary(session: dict[str, Any], stage_state: dict[str, Any]) -> dict[str, Any]:
    session_id = str(session.get("session_id") or "")
    result: dict[str, Any] = {
        "session_id": session_id,
        "status": session.get("status"),
        "document_id": session.get("document_id"),
        "student": session.get("student"),
        "created_at": session.get("created_at"),
        "updated_at": session.get("updated_at"),
        "workflow_stage_state": stage_state,
        "ai_runtime": session.get("ai_runtime"),
        "parse": session.get("parse") if isinstance(session.get("parse"), dict) else None,
        "rules": session.get("rules") if isinstance(session.get("rules"), dict) else None,
        "generation": _summarize_status_artifact(
            session.get("generation"),
            path_keys=("generated_docx_batch_path", "generated_markdown_batch_path"),
        ),
        "validation": _summarize_status_artifact(
            session.get("validation"),
            path_keys=("validation_batch_path", "validation_markdown_path"),
        ),
        "structure_confirmation": _session_structure_confirmation_summary(session),
        "structure_application": session.get("structure_application")
        if isinstance(session.get("structure_application"), dict)
        else None,
        "structure_ai_review_regex_summary": session.get("structure_ai_review_regex_summary")
        if isinstance(session.get("structure_ai_review_regex_summary"), dict)
        else None,
        "structure_ai_review_gate": _session_structure_gate_summary(session, stage_state),
        "structure_ai_reviews": _structure_gate_review_previews(session, {"gate": session.get("structure_ai_review_gate")}),
        "fix_post_check_plan": session.get("fix_post_check_plan")
        if isinstance(session.get("fix_post_check_plan"), dict)
        else None,
    }
    if session_id:
        result["token_usage_summary"] = session_token_usage_summary(session_id)
    generated = _summarize_generated_rule_comparison(session.get("generated_rule_comparison"))
    if generated:
        result["generated_rule_comparison"] = generated
    structure_metadata = _structure_artifact_metadata(session)
    if structure_metadata:
        result["structure_artifact_metadata"] = structure_metadata
    manual_source = _manual_resolution_source_restore_summary(session.get("manual_resolution_source"))
    if manual_source:
        result["manual_resolution_source"] = manual_source
        followup = _manual_resolution_followup_summary(
            session.get("manual_resolution_source"),
            session.get("generated_rule_comparison"),
        )
        if followup:
            result["manual_resolution_followup"] = followup
    return {key: value for key, value in result.items() if value not in (None, "", {}, [])}


def _chapter_structure_phase_summary(session: dict[str, Any]) -> dict[str, Any]:
    phase = _chapter_structure_phase(session)
    gate = _summarize_structure_gate(phase.get("gate"))
    return {
        key: value
        for key, value in {**phase, "gate": gate}.items()
        if value not in (None, "", {}, [])
    }


def _structure_confirmation_payload(session: dict[str, Any]) -> dict[str, Any]:
    confirmation = session.get("structure_confirmation")
    artifacts_dir = Path(str(session.get("artifacts_dir") or ""))
    confirmation_path = (
        Path(str(confirmation.get("confirmation_path")))
        if isinstance(confirmation, dict) and confirmation.get("confirmation_path")
        else artifacts_dir / "structure-confirmation.json"
    )
    if confirmation_path.exists():
        payload = read_json(confirmation_path)
        if isinstance(payload, dict):
            if isinstance(confirmation, dict) and confirmation:
                return _reconcile_structure_confirmation_with_resolved_ai_gate(session, {**payload, **confirmation})
            return _reconcile_structure_confirmation_with_resolved_ai_gate(session, payload)
    if isinstance(confirmation, dict) and confirmation:
        return _reconcile_structure_confirmation_with_resolved_ai_gate(session, confirmation)
    return {}


def _generated_comparison_status(batch: dict[str, Any]) -> str:
    if int(batch.get("skipped_count") or 0) or int(batch.get("generated_structure_blocked_count") or 0):
        return "generated_structure_blocked"
    if int(batch.get("generated_structure_issue_count") or 0):
        return "generated_structure_mismatch"
    if int(batch.get("new_failed_rule_count") or 0):
        return "generated_rules_new_failures"
    if int(batch.get("unresolved_rule_count") or 0):
        return "generated_rules_unresolved"
    return "generated_rules_compared"


def _generated_rule_comparison_from_artifact(session: dict[str, Any]) -> dict[str, Any] | None:
    artifacts_dir_value = session.get("artifacts_dir")
    if not artifacts_dir_value:
        return None
    artifacts_dir = Path(str(artifacts_dir_value))
    comparison_path = artifacts_dir / "generated-format-comparison.json"
    if not comparison_path.exists():
        return None
    batch = read_json(comparison_path)
    current = session.get("generated_rule_comparison") if isinstance(session.get("generated_rule_comparison"), dict) else {}
    return {
        **current,
        "status": _generated_comparison_status(batch),
        "comparison_path": str(comparison_path),
        "comparison_markdown_path": str(artifacts_dir / "generated-format-comparison.md"),
        "repair_report_path": str(artifacts_dir / "format-repair-report.json"),
        "repair_report_markdown_path": str(artifacts_dir / "format-repair-report.md"),
        "summary": batch,
    }


def _hydrate_generated_rule_comparison(session: dict[str, Any]) -> None:
    artifact_comparison = _generated_rule_comparison_from_artifact(session)
    if not artifact_comparison:
        return
    current = session.get("generated_rule_comparison") if isinstance(session.get("generated_rule_comparison"), dict) else {}
    current_summary = current.get("summary") if isinstance(current.get("summary"), dict) else {}
    artifact_summary = artifact_comparison.get("summary") if isinstance(artifact_comparison.get("summary"), dict) else {}
    recovery_keys = [
        "status",
        "comparison_path",
        "comparison_markdown_path",
        "repair_report_path",
        "repair_report_markdown_path",
    ]
    if current_summary == artifact_summary and all(current.get(key) == artifact_comparison.get(key) for key in recovery_keys):
        return
    session["generated_rule_comparison"] = artifact_comparison
    session["status"] = artifact_comparison.get("status") or session.get("status")
    save_session(session)


def _refresh_ready_structure_session_status(session: dict[str, Any], stage_state: dict[str, Any]) -> bool:
    status = str(session.get("status") or "").strip()
    if status not in STALE_STRUCTURE_REVIEW_STATUSES:
        return False
    facts = stage_state.get("facts") if isinstance(stage_state.get("facts"), dict) else {}
    gates = stage_state.get("gates") if isinstance(stage_state.get("gates"), dict) else {}
    structure_gate = gates.get("structure") if isinstance(gates.get("structure"), dict) else {}
    if not facts.get("structure_ready") or not structure_gate.get("ready"):
        return False
    if status in {"structure_ai_review_running", "structure_ai_review_queued"}:
        session_id = str(session.get("session_id") or "").strip()
        if session_id and find_active_session_task_in(
            session_id,
            (RUN_STRUCTURE_AI_REVIEW_BATCH_ACTION, LEGACY_RUN_STRUCTURE_AI_REVIEW_ACTION),
            statuses=("queued", "running"),
        ):
            return False
    session["status"] = "structure_ready"
    save_session(session)
    return True


@router.get("/{session_id}")
def get_session_summary(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    _hydrate_structure_ai_review_tasks(session)
    _refresh_structure_ai_review_regex_summary(session)
    _hydrate_generated_rule_comparison(session)
    stage_state = workflow_stage_state(session)
    if _refresh_ready_structure_session_status(session, stage_state):
        stage_state = workflow_stage_state(session)
    public_session = _session_restore_summary(session, stage_state)
    return {
        "session": public_session,
        "summary": summarize_session(session),
        "workflow_stage_state": stage_state,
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
    _hydrate_structure_ai_review_tasks(session)
    parse_artifacts = parse_artifacts_status(session)
    selected_tree = current_structure_tree_path(session)
    tree_path = selected_tree[0] if selected_tree else ""
    tree_source = selected_tree[1] if selected_tree else ""
    if not tree_path and parse_artifacts.get("ready") is not True:
        raise HTTPException(status_code=409, detail="parse task has not completed")
    if tree_path:
        structure_tree, structure_source = _read_structure_tree(tree_path)
        structure_source["source"] = tree_source
    else:
        raise HTTPException(status_code=409, detail="paper structure tree is not available")
    stage_state = workflow_stage_state(session)
    structure_confirmation = _structure_confirmation_payload(session)
    public_session = _session_restore_summary(session, stage_state)
    chapter_phase = _chapter_structure_phase_summary(session)
    review_previews = _structure_gate_review_previews(session, chapter_phase)
    return {
        "session": public_session,
        "structure_tree": structure_tree if tree_path else None,
        "chapter_structure_phase": chapter_phase,
        **({"structure_ai_review_previews": review_previews} if review_previews else {}),
        **({"structure_confirmation": structure_confirmation} if structure_confirmation else {}),
        "structure_sources": {
            "structure_tree": structure_source,
            "parse_source": "paper_structure_tree",
            "review_overlay_source": "paper_structure_tree.review_overlay",
        },
        "workflow_stage_state": stage_state,
    }


@router.post("/{session_id}/parse/resume")
def resume_parse_document(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    return submit_resume_parse_for_session(session_id, session, token=token)


def submit_resume_parse_for_session(session_id: str, session: dict[str, Any], token: str | None = None) -> dict[str, Any]:
    parse = session.get("parse") or {}
    tree_path = str(parse.get("paper_structure_tree_path") or "").strip()
    if tree_path:
        raise HTTPException(status_code=409, detail="parse task has already completed")
    get_document(str(session["document_id"]), token=token)

    with session_task_lock(session_id, "parse"):
        blocking_task = find_active_workspace_task(session_id, exclude_kinds={PARSE_DOCUMENT_ACTION})
        if blocking_task:
            return blocked_by_active_workspace_task_payload(session_id, blocking_task)
        active_task = find_active_session_task(session_id, "parse_document")
        if active_task:
            return {
                "session_id": session_id,
                "parse_run_id": session_id,
                "task_id": active_task["task_id"],
                "result": accepted_task_payload(active_task, deduplicated=True),
            }
        submitted = submit_tracked_task(
            PARSE_DOCUMENT_ACTION,
            lambda task_id: run_parse_for_session(session_id, task_id, resume=True),
            context=task_context_for_session(session, resumed=True),
            dispatch={
                "action": PARSE_DOCUMENT_ACTION,
                "payload": {
                    "session_id": session_id,
                    "resume": True,
                },
            },
            phase="parse_document",
            timeout_seconds=PARSE_TASK_TIMEOUT_SECONDS,
        )
    return {"session_id": session_id, "parse_run_id": session_id, "task_id": submitted.task["task_id"], "result": submitted.accepted}


@router.post("/{session_id}/structure-confirmations")
def confirm_structure(session_id: str, payload: StructureConfirmationRequest, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)

    def action() -> dict[str, Any]:
        current_session = get_session(session_id)
        confirmation = formatter_service.confirm_structure(
            results_dir=Path(current_session["artifacts_dir"]),
            decisions=payload.decisions,
            notes=payload.notes,
            created_by=payload.confirmed_by,
        )
        for decision in payload.decisions:
            if str(decision.get("review_status") or "") != "accepted":
                continue
            target = decision.get("target") if isinstance(decision.get("target"), dict) else {}
            review_id = str(target.get("review_id") or "").strip()
            if review_id:
                _mark_structure_ai_review_gate_resolved(current_session, review_id)
        confirmation = _reconcile_structure_confirmation_with_resolved_ai_gate(current_session, confirmation)
        current_session["status"] = confirmation["status"]
        current_session["structure_confirmation"] = {
            "gate_status": confirmation["gate_status"],
            "confirmation_path": confirmation["confirmation_path"],
            "confirmation_markdown_path": confirmation["confirmation_markdown_path"],
            "summary": confirmation["summary"],
            "blockers": confirmation["blockers"],
        }
        save_session(current_session)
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


def _validate_structure_ai_review_target(target: dict[str, Any]) -> None:
    if not target:
        raise HTTPException(status_code=400, detail="structure ai review requires target")
    source = str(target.get("source") or "").strip()
    path = str(target.get("path") or "").strip()
    if source not in {"paper_structure_tree", "chapter_navigation_tree", "chaptermap_v2"}:
        raise HTTPException(status_code=400, detail="target.source must be paper_structure_tree or chapter_navigation_tree or chaptermap_v2")
    if not path:
        raise HTTPException(status_code=400, detail="target.path is required")


def _hydrate_structure_ai_review_tasks(session: dict[str, Any]) -> None:
    reviews = session.get("structure_ai_reviews")
    if not isinstance(reviews, dict):
        return
    for review in reviews.values():
        if not isinstance(review, dict) or review.get("task"):
            continue
        task_path = review.get("task_path")
        if not task_path:
            continue
        try:
            task = read_json(Path(str(task_path)))
        except Exception:
            continue
        if isinstance(task, dict):
            review["task"] = task


def _structure_ai_review_regex_summary(session: dict[str, Any]) -> dict[str, Any]:
    reviews = session.get("structure_ai_reviews") if isinstance(session.get("structure_ai_reviews"), dict) else {}
    hint_counts: dict[str, int] = {}
    role_counts: dict[str, int] = {}
    matched_block_count = 0
    review_count = 0
    for review in reviews.values():
        if not isinstance(review, dict):
            continue
        suggestion = review.get("suggestion") if isinstance(review.get("suggestion"), dict) else {}
        regex_summary = suggestion.get("regex_summary") if isinstance(suggestion.get("regex_summary"), dict) else {}
        if not regex_summary:
            continue
        review_count += 1
        matched_block_count += int(regex_summary.get("matched_block_count") or 0)
        for hint, count in (regex_summary.get("hint_counts") or {}).items():
            hint_counts[str(hint)] = hint_counts.get(str(hint), 0) + int(count or 0)
        for role, count in (regex_summary.get("suggested_role_counts") or {}).items():
            role_counts[str(role)] = role_counts.get(str(role), 0) + int(count or 0)
    return {
        "review_count": review_count,
        "matched_block_count": matched_block_count,
        "hint_counts": hint_counts,
        "suggested_role_counts": role_counts,
    }


def _refresh_structure_ai_review_regex_summary(session: dict[str, Any]) -> None:
    session["structure_ai_review_regex_summary"] = _structure_ai_review_regex_summary(session)


@router.get("/{session_id}/structure/ai-review")
def get_structure_ai_review_usage(session_id: str, token: str | None = None) -> dict[str, Any]:
    get_authorized_session(session_id, token=token)
    return {
        "status": "method_requires_post",
        "message": "structure ai review requires POST with a target payload",
        "required_body": {
            "target": {
                "source": "paper_structure_tree",
                "path": "chapters[0].sections[0]",
                "review_id": "paper_structure_tree:chapters[0].sections[0]",
                "target_type": "section",
            }
        },
        "supported_target_types": ["chapter", "section", "subsection", "back_matter", "references", "acknowledgements", "table", "figure", "image", "abstract_zh"],
    }


@router.get("/{session_id}/structure/reviews/{review_id:path}")
def get_structure_review_detail(session_id: str, review_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    reviews = session.get("structure_ai_reviews") if isinstance(session.get("structure_ai_reviews"), dict) else {}
    stored_review_id, review = _get_structure_ai_review(reviews, review_id)
    if review is None:
        raise HTTPException(status_code=404, detail="structure ai review result not found")
    return {
        "session_id": session_id,
        "review_id": stored_review_id,
        "review": review,
    }


@router.post("/{session_id}/structure/ai-review")
def review_structure_item(
    session_id: str,
    payload: StructureAiReviewRequest,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    _validate_structure_ai_review_target(payload.target)

    def action(task_id: str) -> dict[str, Any]:
        update_task_progress(
            task_id,
            {
                "phase": "structure_ai_review_target_ready",
                "source": payload.target.get("source"),
                "path": payload.target.get("path"),
                "target_type": payload.target.get("target_type"),
            },
        )
        ai_options = default_ai_options()
        update_task_progress(
            task_id,
            {
                "phase": "structure_ai_review_provider_running",
                "use_ai": ai_options.use_ai,
                "providers": list(ai_options.providers),
                "timeout": ai_options.timeout,
            },
        )
        result = formatter_service.review_structure_item(
            results_dir=Path(session["artifacts_dir"]),
            target=payload.target,
            ai_options=ai_options,
        )
        update_task_progress(
            task_id,
            {
                "phase": "structure_ai_review_done",
                "status": result.get("status"),
                "suggestion_path": result.get("suggestion_path"),
            },
        )
        review_id = str(payload.target.get("review_id") or result.get("suggestion", {}).get("review_id") or "")
        reviews = session.get("structure_ai_reviews") if isinstance(session.get("structure_ai_reviews"), dict) else {}
        if review_id:
            reviews[review_id] = {
                "status": result.get("status"),
                "suggestion_path": result.get("suggestion_path"),
                "task_path": result.get("task_path"),
                "task": result.get("task") or {},
                "target": result.get("suggestion", {}).get("target") or payload.target,
                "suggestion": result.get("suggestion") or {},
                "updated_at": now_iso(),
            }
            session["structure_ai_reviews"] = reviews
            _refresh_structure_ai_review_regex_summary(session)
            suggestion = result.get("suggestion") if isinstance(result.get("suggestion"), dict) else {}
            requires_confirmation = bool(result.get("requires_user_confirmation") or suggestion.get("requires_user_confirmation"))
            if not requires_confirmation:
                _mark_structure_ai_review_gate_resolved(session, review_id)
        session["status"] = "structure_ai_reviewed"
        save_session(session)
        return result

    try:
        task, result = run_tracked_task(
            "review_structure_item",
            action,
            context=task_context_for_session(session),
            phase="review_structure_item",
        )
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/structure/ai-review/retry")
def retry_structure_ai_review_batch(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    return submit_structure_ai_review_retry_for_session(session_id, session)


def submit_structure_ai_review_retry_for_session(session_id: str, session: dict[str, Any]) -> dict[str, Any]:
    with session_task_lock(session_id, "structure-ai-review-retry"):
        active_task = find_active_session_task(session_id, RUN_STRUCTURE_AI_REVIEW_BATCH_ACTION) or find_active_session_task(
            session_id, LEGACY_RUN_STRUCTURE_AI_REVIEW_ACTION
        )
        if active_task:
            return {
                "session_id": session_id,
                "task_id": active_task["task_id"],
                "result": accepted_task_payload(active_task, deduplicated=True),
            }
        blocking_task = find_active_workspace_task(
            session_id,
            exclude_kinds={RUN_STRUCTURE_AI_REVIEW_BATCH_ACTION, LEGACY_RUN_STRUCTURE_AI_REVIEW_ACTION},
        )
        if blocking_task:
            return blocked_by_active_workspace_task_payload(session_id, blocking_task)
        submitted = _submit_structure_ai_review_task(session_id, trigger="manual_structure_ai_review_retry")
        if not submitted:
            raise HTTPException(status_code=409, detail="structure ai review retry requires completed parse artifacts")
        submitted["retry_of"] = RUN_STRUCTURE_AI_REVIEW_BATCH_ACTION
        submitted["reason"] = "manual_retry"
        return {
            "session_id": session_id,
            "task_id": submitted["task_id"],
            "result": submitted,
        }


def _merge_structure_application(existing: Any, result: dict[str, Any]) -> dict[str, Any]:
    previous = existing if isinstance(existing, dict) else {}
    return {**previous, **result}


def _mark_structure_ai_review_gate_resolved(session: dict[str, Any], review_id: str) -> None:
    gate = session.get("structure_ai_review_gate")
    if not isinstance(gate, dict):
        return
    issues = [item for item in (gate.get("issues") or []) if isinstance(item, dict)]
    normalized_review_id = review_id.removeprefix("content:")
    remaining = [
        item
        for item in issues
        if not str(item.get("issue_id") or "").endswith(review_id)
        and not str(item.get("issue_id") or "").endswith(normalized_review_id)
    ]
    if len(remaining) == len(issues):
        remaining = [
            item
            for item in issues
            if _structure_issue_review_id(item) not in {review_id, normalized_review_id}
        ]
    gate["issues"] = remaining
    summary = gate.get("summary") if isinstance(gate.get("summary"), dict) else {}
    summary["issue_count"] = len(remaining)
    summary["resolved_issue_count"] = int(summary.get("resolved_issue_count") or 0) + max(len(issues) - len(remaining), 0)
    gate["summary"] = summary
    if not remaining:
        gate["status"] = "structure_ai_review_passed"
        gate["gate_status"] = "ready"
    session["structure_ai_review_gate"] = gate


def _reconcile_structure_confirmation_with_resolved_ai_gate(
    session: dict[str, Any],
    confirmation: dict[str, Any],
) -> dict[str, Any]:
    gate_status = structure_ai_review_gate_status(session)
    if not gate_status.get("ready"):
        return confirmation

    blockers = [str(item) for item in (confirmation.get("blockers") or []) if isinstance(item, str)]
    stale_blocker = "structure review items remain unconfirmed"
    if any(item != stale_blocker for item in blockers):
        return confirmation

    summary = confirmation.get("summary") if isinstance(confirmation.get("summary"), dict) else {}
    uncovered_count = _safe_int(summary.get("uncovered_review_item_count"))
    if confirmation.get("gate_status") != "blocked" and stale_blocker not in blockers and uncovered_count <= 0:
        return confirmation

    reconciled = dict(confirmation)
    reconciled["status"] = "structure_confirmed"
    reconciled["gate_status"] = "ready"
    reconciled["blockers"] = [item for item in blockers if item != stale_blocker]
    reconciled_summary = dict(summary)
    if uncovered_count > 0:
        reconciled_summary["resolved_review_item_count"] = _safe_int(reconciled_summary.get("resolved_review_item_count")) + uncovered_count
    reconciled_summary["uncovered_review_item_count"] = 0
    review_count = _safe_int(reconciled_summary.get("review_item_count"))
    if review_count:
        reconciled_summary["covered_review_item_count"] = max(
            _safe_int(reconciled_summary.get("covered_review_item_count")),
            review_count,
        )
    reconciled["summary"] = reconciled_summary
    return reconciled


def _structure_issue_review_id(issue: dict[str, Any]) -> str:
    raw = issue.get("raw") if isinstance(issue.get("raw"), dict) else {}
    target = raw.get("target") if isinstance(raw.get("target"), dict) else {}
    return str(target.get("review_id") or "")


def _structure_ai_review_lookup_keys(review_id: str) -> list[str]:
    normalized_review_id = review_id.removeprefix("content:")
    return list(dict.fromkeys([review_id, normalized_review_id, f"content:{normalized_review_id}"]))


def _get_structure_ai_review(reviews: Any, review_id: str) -> tuple[str, dict[str, Any] | None]:
    if not isinstance(reviews, dict):
        return review_id, None
    for key in _structure_ai_review_lookup_keys(review_id):
        review = reviews.get(key)
        if isinstance(review, dict):
            return key, review
    return review_id, None


@router.post("/{session_id}/structure/ai-review/apply")
def apply_structure_ai_review(
    session_id: str,
    payload: StructureAiReviewApplyRequest,
    token: str | None = None,
) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    review_id = str(payload.review_id or payload.target.get("review_id") or "").strip()
    if not review_id:
        raise HTTPException(status_code=400, detail="review_id is required")

    def action(task_id: str) -> dict[str, Any]:
        with session_task_lock(session_id, SESSION_WORKSPACE_RUNTIME_LOCK, owner=f"task:{task_id}"):
            current_session = get_session(session_id)
            reviews = current_session.get("structure_ai_reviews") if isinstance(current_session.get("structure_ai_reviews"), dict) else {}
            stored_review_id, review = _get_structure_ai_review(reviews, review_id)
            if not isinstance(review, dict):
                raise HTTPException(status_code=404, detail="structure ai review result not found")
            suggestion = review.get("suggestion")
            if not isinstance(suggestion, dict) or not suggestion:
                raise HTTPException(status_code=400, detail="structure ai review has no suggestion to apply")
            target = payload.target or review.get("target") or suggestion.get("target") or {}
            review_adjustment = _derive_structure_review_adjustment(stored_review_id, suggestion, target if isinstance(target, dict) else None)
            result = formatter_service.apply_structure_ai_review(
                results_dir=Path(current_session["artifacts_dir"]),
                review_id=stored_review_id,
                suggestion=suggestion,
                target=target if isinstance(target, dict) else {},
            )
            review["application_attempted_at"] = now_iso()
            review["application_path"] = result.get("application_path")
            review["application_markdown_path"] = result.get("application_markdown_path")
            review["application_status"] = result.get("status")
            review["structure_review_adjustment"] = review_adjustment
            if _structure_application_succeeded(result, expected_status="structure_ai_review_applied"):
                review["applied_at"] = now_iso()
            reviews[stored_review_id] = review
            existing_adjustments = current_session.get("structure_review_adjustments")
            if not isinstance(existing_adjustments, dict):
                existing_adjustments = {}
            existing_adjustments[stored_review_id] = review_adjustment
            current_session["structure_review_adjustments"] = existing_adjustments
            current_session["structure_review_last_adjustment"] = review_adjustment
            current_session["structure_ai_reviews"] = reviews
            current_session["structure_application"] = _merge_structure_application(current_session.get("structure_application"), result)
            if _structure_application_succeeded(result, expected_status="structure_ai_review_applied"):
                _mark_structure_ai_review_gate_resolved(current_session, stored_review_id)
            current_session["status"] = result["status"]
            save_session(current_session)
            return result

    with session_task_lock(session_id, "structure-ai-review-apply"):
        blocking_task = find_active_workspace_task(session_id)
        if blocking_task:
            return blocked_by_active_workspace_task_payload(session_id, blocking_task)
        task, result = run_tracked_task(
            "apply_structure_ai_review",
            action,
            context=task_context_for_session(session),
            phase="apply_structure_ai_review",
        )
    refreshed = get_session(session_id)
    structure_ready, gate_status = _structure_apply_readiness(
        refreshed,
        result,
        expected_status="structure_ai_review_applied",
    )
    result["gate_status"] = "ready" if structure_ready else gate_status.get("gate_status") or result.get("gate_status") or "blocked"
    if structure_ready:
        structure_application = (
            refreshed.get("structure_application") if isinstance(refreshed.get("structure_application"), dict) else {}
        )
        if structure_application.get("gate_status") != "ready":
            structure_application["gate_status"] = "ready"
            refreshed["structure_application"] = structure_application
            save_session(refreshed)
        auto_rules_task = _submit_auto_rules_task(session_id, trigger="auto_after_structure_ai_review_apply")
        if auto_rules_task:
            result["auto_rules_task"] = auto_rules_task
            result["auto_rules_task_id"] = auto_rules_task.get("task_id")
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.post("/{session_id}/structure-confirmations/apply")
def apply_structure_confirmation(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    confirmation_meta = session.get("structure_confirmation") or {}

    def action(task_id: str) -> dict[str, Any]:
        with session_task_lock(session_id, SESSION_WORKSPACE_RUNTIME_LOCK, owner=f"task:{task_id}"):
            current_session = get_session(session_id)
            result = formatter_service.apply_structure_confirmation(
                results_dir=Path(current_session["artifacts_dir"]),
                confirmation_path=Path(confirmation_meta["confirmation_path"])
                if confirmation_meta.get("confirmation_path")
                else None,
            )
            if _structure_application_succeeded(result, expected_status="structure_confirmation_applied"):
                result = dict(result)
                result["gate_status"] = "ready"
            current_session["status"] = result["status"]
            current_session["structure_application"] = result
            save_session(current_session)
            return result

    with session_task_lock(session_id, "structure-apply"):
        blocking_task = find_active_workspace_task(session_id)
        if blocking_task:
            return blocked_by_active_workspace_task_payload(session_id, blocking_task)
        task, result = run_tracked_task(
            "apply_structure_confirmation",
            action,
            context=task_context_for_session(session),
            phase="apply_structure_confirmation",
        )
    refreshed = get_session(session_id)
    structure_ready, gate_status = _structure_apply_readiness(
        refreshed,
        result,
        expected_status="structure_confirmation_applied",
    )
    result["gate_status"] = "ready" if structure_ready else gate_status.get("gate_status") or "blocked"
    if structure_ready:
        structure_application = (
            refreshed.get("structure_application") if isinstance(refreshed.get("structure_application"), dict) else {}
        )
        if structure_application.get("gate_status") != "ready":
            structure_application["gate_status"] = "ready"
            refreshed["structure_application"] = structure_application
            save_session(refreshed)
        _submit_next_after_structure_ready(
            session_id,
            refreshed,
            result,
            trigger="auto_after_structure_confirmation_apply",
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
    with session_task_lock(session_id, SESSION_WORKSPACE_RUNTIME_LOCK, owner=f"task:{task_id or 'inline'}"):
        try:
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
                ai_options=build_ai_options(use_ai=True),
                source_format_batch_path=(current_session.get("rules") or {}).get("format_check_batch_path"),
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
        except Exception:
            failed_session = get_session(session_id)
            failed_session["status"] = "generated_review_failed"
            save_session(failed_session)
            raise


def handle_review_generated_document_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("review_generated_document dispatch requires session_id")
    return _review_generated_document_action(session_id, task_id=task_id)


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
        REVIEW_GENERATED_DOCUMENT_ACTION,
        guarded_action,
        context=task_context_for_session(session),
        dispatch={
            "action": REVIEW_GENERATED_DOCUMENT_ACTION,
            "payload": {"session_id": session_id},
        },
        phase=REVIEW_GENERATED_DOCUMENT_ACTION,
    )
    return {
        "review_task_id": submitted.task["task_id"],
        "review_task": submitted.accepted,
    }


def _generate_document_for_session(session_id: str, task_id: str) -> dict[str, Any]:
    should_submit_review = False
    response: dict[str, Any] = {}
    with session_task_lock(session_id, SESSION_WORKSPACE_RUNTIME_LOCK, owner=f"task:{task_id}"):
        try:
            current_session = get_session(session_id)
            payload = _generation_request_from_session(current_session)
            stage_facts = workflow_stage_facts(current_session)
            if not stage_facts.get("parse_ready"):
                result = missing_parse_block_result(
                    current_session,
                    status="generation_blocked_by_missing_parse",
                    gate_status="blocked_by_missing_parse",
                )
                current_session["status"] = result["status"]
                current_session["generation"] = result
                save_session(current_session)
                update_task_progress(
                    task_id,
                    {
                        "phase": "generate_blocked_by_missing_parse",
                        "missing": result["summary"].get("missing"),
                    },
                )
                return {"status": result["status"], "generation": result}
            gate_status = workflow_structure_gate_status(current_session)
            if not stage_facts.get("structure_ready"):
                result = structure_ai_review_block_result(
                    current_session,
                    status="generation_blocked_by_structure_ai_review",
                    gate_status="blocked_by_structure_ai_review",
                )
                current_session["status"] = result["status"]
                current_session["generation"] = result
                save_session(current_session)
                update_task_progress(
                    task_id,
                    {
                        "phase": "generate_blocked_by_structure_ai_review",
                        "issue_count": gate_status["issue_count"],
                        "review_path": gate_status["review_path"],
                    },
                )
                return {"status": result["status"], "generation": result}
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
                should_submit_review = True
        except Exception:
            failed_session = get_session(session_id)
            failed_session["status"] = "generate_failed"
            save_session(failed_session)
            raise
    if should_submit_review:
        update_task_progress(task_id, {"phase": "generate_review_task_submitting"})
        response.update(_submit_generated_review_task(session_id, get_session(session_id)))
        update_task_progress(task_id, {"phase": "generate_review_task_submitted"})
    return response


def handle_generate_document_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("generate_document dispatch requires session_id")
    return _generate_document_for_session(session_id, task_id)


@router.post("/{session_id}/generate")
def generate_document(session_id: str, payload: GenerationRequest | None = None, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    return submit_generate_document_for_session(session_id, session, payload)


def submit_generate_document_for_session(
    session_id: str,
    session: dict[str, Any],
    payload: GenerationRequest | None = None,
) -> dict[str, Any]:
    payload = payload or GenerationRequest()
    with session_task_lock(session_id, "generate"):
        blocking_task = find_active_workspace_task(session_id, exclude_kinds={GENERATE_DOCUMENT_ACTION})
        if blocking_task:
            return blocked_by_active_workspace_task_payload(session_id, blocking_task)
        active_task = find_active_session_task(session_id, GENERATE_DOCUMENT_ACTION)
        if active_task:
            return {
                "session_id": session_id,
                "task_id": active_task["task_id"],
                "result": accepted_task_payload(active_task, deduplicated=True),
            }
        session["status"] = "generate_queued"
        session["generation_request"] = _request_payload(payload)
        save_session(session)

        submitted = submit_tracked_task(
            GENERATE_DOCUMENT_ACTION,
            lambda task_id: _generate_document_for_session(session_id, task_id),
            context=task_context_for_session(session),
            dispatch={
                "action": GENERATE_DOCUMENT_ACTION,
                "payload": {"session_id": session_id},
            },
            phase=GENERATE_DOCUMENT_ACTION,
        )
    return {"session_id": session_id, "task_id": submitted.task["task_id"], "result": submitted.accepted}


@router.post("/{session_id}/generated-review")
def review_generated_document(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    return submit_generated_review_for_session(session_id, session)


def submit_generated_review_for_session(session_id: str, session: dict[str, Any]) -> dict[str, Any]:
    with session_task_lock(session_id, "generated-review"):
        blocking_task = find_active_workspace_task(session_id, exclude_kinds={REVIEW_GENERATED_DOCUMENT_ACTION})
        if blocking_task:
            return blocked_by_active_workspace_task_payload(session_id, blocking_task)
        active_task = find_active_session_task(session_id, REVIEW_GENERATED_DOCUMENT_ACTION)
        if active_task:
            return {
                "session_id": session_id,
                "task_id": active_task["task_id"],
                "result": accepted_task_payload(active_task, deduplicated=True),
            }
        submitted = _submit_generated_review_task(session_id, session)
    return {
        "session_id": session_id,
        "task_id": submitted["review_task_id"],
        "result": submitted["review_task"],
    }


register_task_action(GENERATE_DOCUMENT_ACTION, handle_generate_document_dispatch)
register_task_action(REVIEW_GENERATED_DOCUMENT_ACTION, handle_review_generated_document_dispatch)


def _validate_document_for_session(session_id: str, task_id: str) -> dict[str, Any]:
    with session_task_lock(session_id, SESSION_WORKSPACE_RUNTIME_LOCK, owner=f"task:{task_id}"):
        try:
            current_session = get_session(session_id)
            current_session["status"] = "validating"
            save_session(current_session)
            update_task_progress(task_id, {"phase": "validate_document_running"})
            result = formatter_service.validate_document(results_dir=Path(current_session["artifacts_dir"]))
            update_task_progress(
                task_id,
                {
                    "phase": "validate_document_done",
                    "status": result.get("status"),
                },
            )
            current_session["status"] = result["status"]
            current_session["validation"] = result
            save_session(current_session)
            return result
        except Exception:
            failed_session = get_session(session_id)
            failed_session["status"] = "validate_failed"
            save_session(failed_session)
            raise


def handle_validate_document_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("validate_document dispatch requires session_id")
    return _validate_document_for_session(session_id, task_id)


register_task_action(VALIDATE_DOCUMENT_ACTION, handle_validate_document_dispatch)


@router.post("/{session_id}/validate")
def validate_document(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    return submit_validate_document_for_session(session_id, session)


def submit_validate_document_for_session(session_id: str, session: dict[str, Any]) -> dict[str, Any]:
    with session_task_lock(session_id, "validate"):
        blocking_task = find_active_workspace_task(session_id, exclude_kinds={VALIDATE_DOCUMENT_ACTION})
        if blocking_task:
            return blocked_by_active_workspace_task_payload(session_id, blocking_task)
        active_task = find_active_session_task(session_id, VALIDATE_DOCUMENT_ACTION)
        if active_task:
            return {
                "session_id": session_id,
                "task_id": active_task["task_id"],
                "result": accepted_task_payload(active_task, deduplicated=True),
            }
        session["status"] = "validate_queued"
        save_session(session)

        submitted = submit_tracked_task(
            VALIDATE_DOCUMENT_ACTION,
            lambda task_id: _validate_document_for_session(session_id, task_id),
            context=task_context_for_session(session),
            dispatch={
                "action": VALIDATE_DOCUMENT_ACTION,
                "payload": {"session_id": session_id},
            },
            phase=VALIDATE_DOCUMENT_ACTION,
        )
    return {"session_id": session_id, "task_id": submitted.task["task_id"], "result": submitted.accepted}


@router.post("/{session_id}/recover")
def recover_workflow_from_failure(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    active_task = find_active_workspace_task(session_id)
    if active_task:
        return _recovery_response(
            session_id,
            _recovery_action("track_active_task", "已有任务正在执行，继续跟踪该任务。", active_task),
            blocked_by_active_workspace_task_payload(session_id, active_task),
        )

    tasks = list_session_tasks(session_id, limit=20, include_result=True)
    source_task = _latest_recovery_source_task(tasks)
    action_id = _workflow_recovery_action_id(session, source_task)
    if not action_id:
        raise HTTPException(status_code=409, detail="no recoverable failed workflow step")

    action = _recovery_action(action_id, _workflow_recovery_reason(session, source_task, action_id), source_task)
    response = _submit_workflow_recovery_action(session_id, session, action_id, token=token)
    return _recovery_response(session_id, action, response)


def _latest_recovery_source_task(tasks: list[dict[str, Any]]) -> dict[str, Any] | None:
    for task in tasks:
        if str(task.get("status") or "") in RECOVERABLE_TASK_STATUSES:
            return task
    for task in tasks:
        if _task_blocked_by_missing_parse(task) or _task_blocked_by_structure(task):
            return task
    return None


def _workflow_recovery_action_id(session: dict[str, Any], task: dict[str, Any] | None) -> str:
    if task:
        if _task_blocked_by_missing_parse(task):
            return "resume_parse"
        if _task_blocked_by_structure(task):
            return "retry_structure_ai_review"
        kind = str(task.get("kind") or "")
        if kind == PARSE_DOCUMENT_ACTION:
            return "resume_parse" if not current_structure_tree_path(session) else "retry_structure_ai_review"
        if kind in {RUN_STRUCTURE_AI_REVIEW_BATCH_ACTION, LEGACY_RUN_STRUCTURE_AI_REVIEW_ACTION}:
            return "retry_structure_ai_review"
        if kind == "run_rules":
            stage_facts = workflow_stage_facts(session)
            if not stage_facts.get("parse_ready") and not current_structure_tree_path(session):
                return "resume_parse"
            gate_status = workflow_structure_gate_status(session)
            local_gate_status = structure_ai_review_gate_status(session)
            structure_ready = bool(
                stage_facts.get("structure_ready")
                or gate_status.get("ready")
                or local_gate_status.get("ready")
            )
            if not structure_ready:
                return "retry_structure_ai_review"
            return "run_rules"
        if kind == GENERATE_DOCUMENT_ACTION:
            return "generate_document"
        if kind == REVIEW_GENERATED_DOCUMENT_ACTION:
            return "review_generated_document"
        if kind == VALIDATE_DOCUMENT_ACTION:
            return "validate_document"
        if kind == "apply_preview_fixes_and_rerun":
            return "apply_preview_fixes_and_rerun"

    status = str(session.get("status") or "")
    if status in {"parse_failed", "parse_timeout"}:
        return "resume_parse"
    if status in {"structure_ai_review_failed", "structure_ai_review_blocked"}:
        return "retry_structure_ai_review"
    if status in {"rules_failed", "rules_blocked_by_structure_ai_review"}:
        return "retry_structure_ai_review" if status.endswith("structure_ai_review") else "run_rules"
    if status in {"generate_failed", "generation_failed"}:
        return "generate_document"
    if status == "generated_review_failed":
        return "review_generated_document"
    if status == "validate_failed":
        return "validate_document"
    if status == "fix_rerun_failed":
        return "apply_preview_fixes_and_rerun"

    stage_facts = workflow_stage_facts(session)
    if not stage_facts.get("parse_ready") and not current_structure_tree_path(session):
        return "resume_parse"
    if stage_facts.get("parse_ready") and not stage_facts.get("structure_ready"):
        return "retry_structure_ai_review"
    if stage_facts.get("structure_ready") and not stage_facts.get("rules_ready"):
        return "run_rules"
    if stage_facts.get("rules_ready") and not stage_facts.get("fixes_ready"):
        return "generate_document"
    return ""


def _task_result_status(task: dict[str, Any] | None) -> str:
    result = task.get("result") if isinstance(task, dict) and isinstance(task.get("result"), dict) else {}
    status = str(result.get("status") or "").strip()
    if status:
        return status
    generation = result.get("generation") if isinstance(result.get("generation"), dict) else {}
    return str(generation.get("status") or "").strip()


def _task_result_gate_status(task: dict[str, Any] | None) -> str:
    result = task.get("result") if isinstance(task, dict) and isinstance(task.get("result"), dict) else {}
    return str(result.get("gate_status") or "").strip()


def _task_blocked_by_missing_parse(task: dict[str, Any] | None) -> bool:
    status = _task_result_status(task)
    gate_status = _task_result_gate_status(task)
    return "blocked_by_missing_parse" in {status, gate_status} or status.endswith("_blocked_by_missing_parse")


def _task_blocked_by_structure(task: dict[str, Any] | None) -> bool:
    status = _task_result_status(task)
    gate_status = _task_result_gate_status(task)
    return (
        "blocked_by_structure_ai_review" in {status, gate_status}
        or status.endswith("_blocked_by_structure_ai_review")
        or gate_status == "blocked"
    )


def _workflow_recovery_reason(session: dict[str, Any], task: dict[str, Any] | None, action_id: str) -> str:
    if task:
        kind = str(task.get("kind") or "workflow task")
        status = str(task.get("status") or _task_result_status(task) or "unknown")
        return f"从最近的 {kind} 任务状态 {status} 继续。"
    return f"根据 session 状态 {session.get('status') or 'unknown'} 继续。"


def _recovery_action(action_id: str, reason: str, task: dict[str, Any] | None = None) -> dict[str, Any]:
    action = {
        "id": action_id,
        "label": RECOVERY_ACTION_LABELS.get(action_id, action_id),
        "reason": reason,
    }
    if task:
        action.update(
            {
                "source_task_id": task.get("task_id"),
                "source_task_kind": task.get("kind"),
                "source_task_status": task.get("status"),
            }
        )
    return {key: value for key, value in action.items() if value not in (None, "", {}, [])}


def _recovery_response(session_id: str, action: dict[str, Any], response: dict[str, Any]) -> dict[str, Any]:
    result = response.get("result") if isinstance(response.get("result"), dict) else {}
    result = {**result, "recovery_action": action}
    return {
        **response,
        "session_id": session_id,
        "action": action,
        "result": result,
    }


def _submit_workflow_recovery_action(
    session_id: str,
    session: dict[str, Any],
    action_id: str,
    token: str | None = None,
) -> dict[str, Any]:
    if action_id == "resume_parse":
        return submit_resume_parse_for_session(session_id, session, token=token)
    if action_id == "retry_structure_ai_review":
        return submit_structure_ai_review_retry_for_session(session_id, session)
    if action_id == "run_rules":
        from app.api.rules import submit_run_rules_for_session

        return submit_run_rules_for_session(session_id, session)
    if action_id == "generate_document":
        return submit_generate_document_for_session(session_id, session, GenerationRequest())
    if action_id == "review_generated_document":
        return submit_generated_review_for_session(session_id, session)
    if action_id == "validate_document":
        return submit_validate_document_for_session(session_id, session)
    if action_id == "apply_preview_fixes_and_rerun":
        from app.api.fixes import submit_apply_preview_fixes_and_rerun_for_session

        return submit_apply_preview_fixes_and_rerun_for_session(session_id, session)
    raise HTTPException(status_code=409, detail=f"unsupported recovery action: {action_id}")


@router.get("/{session_id}/preview")
def preview_document(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    _hydrate_generated_rule_comparison(session)
    return {"session_id": session_id, "result": build_session_preview(session)}


@router.get("/{session_id}/generated-comparison")
def get_generated_comparison(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    _hydrate_generated_rule_comparison(session)
    comparison = session.get("generated_rule_comparison") if isinstance(session.get("generated_rule_comparison"), dict) else None
    if not comparison:
        raise HTTPException(status_code=404, detail="generated comparison not found")
    return {"session_id": session_id, "comparison": comparison}


def _raise_generated_delivery_not_ready(delivery: dict[str, Any]) -> None:
    reason = str(delivery.get("reason") or "").strip()
    code = reason if reason in {"generated_docx_missing", "generated_comparison_missing"} else "generated_comparison_not_clear"
    raise HTTPException(
        status_code=409,
        detail={
            "code": code,
            "message": "generated document is not ready for download",
            "reason": reason,
            "comparison_status": delivery.get("comparison_status"),
            "blocking_count": delivery.get("blocking_count"),
        },
    )


@router.get("/{session_id}/download")
def download_generated_document(session_id: str, token: str | None = None) -> FileResponse:
    session = get_authorized_session(session_id, token=token)
    _hydrate_generated_rule_comparison(session)
    try:
        docx = latest_generated_docx(session)
    except HTTPException:
        delivery = generated_delivery_status(session, has_generated_docx=False)
        _raise_generated_delivery_not_ready(delivery)
    delivery = generated_delivery_status(session, has_generated_docx=True)
    if not delivery.get("ready"):
        _raise_generated_delivery_not_ready(delivery)
    return FileResponse(
        path=docx,
        filename=docx.name,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
