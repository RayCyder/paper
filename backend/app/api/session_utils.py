from __future__ import annotations

from pathlib import Path
from typing import Any

from app.services.formatter import formatter_service
from paper_formater.workflow_state import WORKFLOW_STATE_DEFINITION_ID, WORKFLOW_STATE_VERSION


def current_structure_tree_path(session: dict[str, Any]) -> tuple[str, str] | None:
    structure_application = session.get("structure_application") if isinstance(session.get("structure_application"), dict) else {}
    applied_tree_path = str(structure_application.get("paper_structure_tree_path") or "").strip()
    if applied_tree_path and Path(applied_tree_path).exists():
        return applied_tree_path, "structure_application"
    parse_meta = session.get("parse") if isinstance(session.get("parse"), dict) else {}
    parse_tree_path = str(parse_meta.get("paper_structure_tree_path") or "").strip()
    if parse_tree_path and Path(parse_tree_path).exists():
        return parse_tree_path, "parse_artifact"
    return None


def parse_artifacts_status(session: dict[str, Any]) -> dict[str, Any]:
    selected_tree = current_structure_tree_path(session)
    structure_tree_path = selected_tree[0] if selected_tree else ""
    paths = {"structure_tree_path": structure_tree_path}
    exists = {"structure_tree_path": bool(structure_tree_path and Path(structure_tree_path).exists())}
    if exists["structure_tree_path"]:
        return {
            "ready": True,
            "source": selected_tree[1] if selected_tree else "parse_artifact",
            "paths": paths,
            "missing": [],
        }

    missing = [key for key, found in exists.items() if not found]
    return {
        "ready": False,
        "source": "missing",
        "paths": paths,
        "missing": missing,
        "reason": "parse artifacts missing; run document parsing before rules or generation",
    }


def missing_parse_block_result(session: dict[str, Any], *, status: str, gate_status: str) -> dict[str, Any]:
    parse_status = workflow_parse_status(session)
    return {
        "status": status,
        "gate_status": gate_status,
        "results_dir": str(session.get("artifacts_dir") or ""),
        "summary": {
            "reason": "parse_artifacts_missing",
            "missing": parse_status.get("missing") or [],
            "parse_status": (session.get("parse") or {}).get("status") if isinstance(session.get("parse"), dict) else None,
        },
        "parse_artifacts": parse_status,
    }


def structure_ai_review_gate_status(session: dict[str, Any]) -> dict[str, Any]:
    gate = session.get("structure_ai_review_gate") if isinstance(session.get("structure_ai_review_gate"), dict) else {}
    summary = gate.get("summary") if isinstance(gate.get("summary"), dict) else {}
    gate_present = bool(gate)
    issue_count = int(summary.get("issue_count") or 0) if gate_present else 0
    gate_status = str(gate.get("gate_status") or "").strip() if gate_present else ""
    target_count = int(summary.get("target_count") or 0) if gate_present else 0
    review_count = int(summary.get("reviewed_count") or summary.get("review_count") or 0) if gate_present else 0
    incomplete_review = bool(target_count and review_count < target_count)
    ready = gate_status == "ready" and issue_count == 0 and not incomplete_review
    pending = not gate_present or gate_status in {"", "pending", "queued", "running"}
    return {
        "ready": ready,
        "pending": pending,
        "gate": gate,
        "issue_count": issue_count,
        "gate_status": "incomplete" if incomplete_review else gate_status or ("pending" if pending else None),
        "review_path": gate.get("review_path"),
    }


def workflow_parse_status(session: dict[str, Any]) -> dict[str, Any]:
    state = workflow_stage_state(session)
    facts = state.get("facts") if isinstance(state.get("facts"), dict) else {}
    gates = state.get("gates") if isinstance(state.get("gates"), dict) else {}
    parse_gate = gates.get("parse") if isinstance(gates.get("parse"), dict) else {}
    local_parse = parse_artifacts_status(session)
    parse_gate_present = bool(parse_gate)
    parse_ready_fact = facts.get("parse_ready")
    parse_ready_from_fact = parse_ready_fact if isinstance(parse_ready_fact, bool) else None

    if parse_gate_present or parse_ready_from_fact is not None:
        ready = bool(parse_gate.get("ready")) if parse_gate_present else bool(parse_ready_from_fact)
        gate_status = str(
            parse_gate.get("status")
            or ("ready" if ready else "blocked")
        ).strip()
        source = str(parse_gate.get("source") or "workflow_state").strip()
    else:
        ready = bool(local_parse.get("ready"))
        gate_status = "ready" if ready else "blocked"
        source = str(local_parse.get("source") or ("workflow_state" if ready else "missing")).strip()

    blockers = [str(item) for item in (parse_gate.get("blockers") or []) if isinstance(item, str)]
    missing = local_parse.get("missing") if isinstance(local_parse.get("missing"), list) else []
    paths = local_parse.get("paths") if isinstance(local_parse.get("paths"), dict) else {}

    summary = parse_gate.get("summary") if isinstance(parse_gate.get("summary"), dict) else {}
    result = {
        "ready": ready,
        "gate_status": gate_status,
        "source": source,
        "paths": paths,
        "missing": missing,
        "blockers": blockers,
    }
    if summary:
        result["summary"] = summary
    if not ready:
        result["reason"] = local_parse.get("reason") or "parse artifacts missing; run document parsing before rules or generation"
    return result


def workflow_structure_gate_status(session: dict[str, Any]) -> dict[str, Any]:
    state = workflow_stage_state(session)
    facts = state.get("facts") if isinstance(state.get("facts"), dict) else {}
    gates = state.get("gates") if isinstance(state.get("gates"), dict) else {}
    structure_gate = gates.get("structure") if isinstance(gates.get("structure"), dict) else {}
    local_gate_status = structure_ai_review_gate_status(session)
    local_gate = local_gate_status.get("gate") if isinstance(local_gate_status.get("gate"), dict) else {}
    local_gate_present = bool(local_gate)
    local_summary = local_gate.get("summary") if isinstance(local_gate.get("summary"), dict) else {}
    engine_summary = structure_gate.get("summary") if isinstance(structure_gate.get("summary"), dict) else {}

    review_path = str(
        local_gate_status.get("review_path")
        or local_gate.get("review_path")
        or structure_gate.get("review_path")
        or ""
    ).strip()
    issue_count = int(
        (local_gate_status.get("issue_count") if local_gate_present else 0)
        or local_summary.get("issue_count")
        or engine_summary.get("issue_count")
        or engine_summary.get("chapter_review_issue_count")
        or facts.get("chapter_review_issue_count")
        or 0
    )
    structure_ready_fact = facts.get("structure_ready")
    structure_ready_from_fact = structure_ready_fact if isinstance(structure_ready_fact, bool) else None
    structure_gate_present = bool(structure_gate)
    if structure_gate_present:
        ready = bool(structure_gate.get("ready"))
        gate_status = str(
            structure_gate.get("status")
            or ("ready" if ready else "blocked")
        ).strip()
    elif structure_ready_from_fact is not None:
        ready = bool(local_gate_status.get("ready")) or bool(structure_ready_from_fact)
        gate_status = str(
            (local_gate_status.get("gate_status") if local_gate_present else None)
            or ("ready" if ready else "blocked")
        ).strip()
    else:
        gate_status = str(
            (local_gate_status.get("gate_status") if local_gate_present else None)
            or (local_gate.get("gate_status") if local_gate_present else None)
            or "blocked"
        ).strip()
        ready = bool(local_gate_status.get("ready") if local_gate_present else False)
    pending = gate_status in {"", "pending", "queued", "running"}

    merged_summary = dict(engine_summary)
    merged_summary.update(local_summary)
    if "issue_count" not in merged_summary and issue_count:
        merged_summary["issue_count"] = issue_count

    merged_gate = dict(structure_gate)
    merged_gate.update(local_gate)
    merged_gate["status"] = gate_status or ("pending" if pending else None)
    merged_gate["gate_status"] = gate_status or ("pending" if pending else None)
    merged_gate["summary"] = merged_summary
    if review_path:
        merged_gate["review_path"] = review_path

    return {
        "ready": ready,
        "pending": pending,
        "gate": merged_gate,
        "issue_count": issue_count,
        "gate_status": gate_status or ("pending" if pending else None),
        "review_path": review_path or None,
    }


def structure_ai_review_block_result(session: dict[str, Any], *, status: str, gate_status: str) -> dict[str, Any]:
    gate_status_payload = workflow_structure_gate_status(session)
    return {
        "status": status,
        "gate_status": gate_status,
        "results_dir": str(session.get("artifacts_dir") or ""),
        "summary": {
            "reason": "structure_ai_review_blocked",
            "blocking_structure_issue_count": gate_status_payload["issue_count"],
        },
        "structure_ai_review_gate": gate_status_payload["gate"],
    }


def queue_counts(queue: dict[str, Any]) -> dict[str, int]:
    items = queue.get("items") or []
    return {
        "queue_count": len(items),
        "pending_ai_suggestion_count": sum(1 for item in items if item.get("approval_status") == "pending_ai_suggestion"),
        "pending_human_approval_count": sum(
            1 for item in items if item.get("approval_status") == "pending_human_approval"
        ),
        "approved_count": sum(1 for item in items if item.get("approved") is True),
        "rejected_count": sum(1 for item in items if item.get("approval_status") == "rejected"),
    }


def refresh_queue_counts(queue: dict[str, Any]) -> dict[str, Any]:
    queue.update(queue_counts(queue))
    return queue


def _has_structure_confirmation_ready(session: dict[str, Any]) -> bool:
    confirmation = session.get("structure_confirmation") if isinstance(session.get("structure_confirmation"), dict) else {}
    gate_status = str(confirmation.get("gate_status") or "").strip()
    return gate_status == "ready"


def _has_structure_application_ready(session: dict[str, Any]) -> bool:
    application = session.get("structure_application") if isinstance(session.get("structure_application"), dict) else {}
    gate_status = str(application.get("gate_status") or "").strip()
    return gate_status in {"ready", "applied"}


def _has_structure_confirmation_or_application(session: dict[str, Any]) -> bool:
    return _has_structure_application_ready(session) or _has_structure_confirmation_ready(session)


def _structure_parse_needs_review_count(session: dict[str, Any]) -> int:
    parse = session.get("parse") if isinstance(session.get("parse"), dict) else {}
    summary = parse.get("summary") if isinstance(parse.get("summary"), dict) else {}
    content_summary = summary.get("content") if isinstance(summary.get("content"), dict) else {}
    chapter_summary = summary.get("chapter") if isinstance(summary.get("chapter"), dict) else {}
    if "needs_review_count" in parse:
        return _safe_int(parse.get("needs_review_count"))
    if "needs_review_count" in summary:
        return _safe_int(summary.get("needs_review_count"))
    return _safe_int(content_summary.get("needs_review_count")) + _safe_int(chapter_summary.get("needs_review_count"))


def _structure_confirmation_required(session: dict[str, Any]) -> bool:
    parse = session.get("parse") if isinstance(session.get("parse"), dict) else {}
    parse_status = str(parse.get("status") or "").strip()
    if parse_status == "structure_confirming":
        return not _has_structure_confirmation_or_application(session)
    return _structure_parse_needs_review_count(session) > 0 and not _has_structure_confirmation_or_application(session)


def _structure_pending_blocker(session: dict[str, Any]) -> str:
    return "structure_confirmation_pending" if _structure_confirmation_required(session) else "structure_review_pending"


def _has_usable_rule_report(session: dict[str, Any]) -> bool:
    rules = session.get("rules") if isinstance(session.get("rules"), dict) else {}
    status = str(rules.get("status") or "").strip()
    if status in {
        "missing_format_check_batch",
        "rules_blocked_by_structure_ai_review",
        "rules_blocked_by_missing_parse",
    }:
        return False
    batch_path = str(rules.get("format_check_batch_path") or "").strip()
    if batch_path and Path(batch_path).exists():
        return True
    issue_view = rules.get("issue_view") if isinstance(rules.get("issue_view"), dict) else {}
    if int(issue_view.get("issue_count") or 0) > 0:
        return True
    if isinstance(issue_view.get("workflow_counts"), dict) and issue_view.get("workflow_counts"):
        return True
    summary = rules.get("summary") if isinstance(rules.get("summary"), dict) else {}
    return bool(summary)


def _has_fixes_workspace(session: dict[str, Any]) -> bool:
    return any(
        isinstance(session.get(key), dict) and bool(session.get(key))
        for key in ("fix_queue", "fix_preview", "generation", "validation", "generated_rule_comparison")
    )


def _is_fixes_or_later_status(status: str) -> bool:
    if status.startswith("generated_rules_") or status.startswith("generated_structure_"):
        return True
    return status in {
        "fixes_proposed",
        "applying_preview_fixes",
        "generating",
        "generate_queued",
        "validating",
        "generated",
        "validated",
        "generation_failed",
        "validate_failed",
        "generated_review_queued",
        "generated_review_failed",
        "generating_after_fix",
        "validating_after_fix",
        "comparing_generated_rules",
        "fix_rerun_queued",
        "fix_rerun_failed",
    }


def _engine_workflow_stage_state(session: dict[str, Any]) -> dict[str, Any] | None:
    results_dir = str(session.get("artifacts_dir") or "").strip()
    if not results_dir:
        return None
    candidate = Path(results_dir)
    if not candidate.exists():
        return None
    try:
        payload = formatter_service.get_workflow_state(results_dir=candidate)
    except Exception:
        return None
    if not isinstance(payload, dict):
        return None
    facts = payload.get("facts") if isinstance(payload.get("facts"), dict) else {}
    merged_facts = dict(facts)
    merged_facts.setdefault("status", str(session.get("status") or "").strip())
    local_structure_gate = structure_ai_review_gate_status(session)
    confirmation_required = _structure_confirmation_required(session)
    structure_blocker = _structure_pending_blocker(session)
    if (
        bool(merged_facts.get("parse_ready"))
        and local_structure_gate.get("gate")
        and not local_structure_gate.get("ready")
        and _should_local_structure_gate_override_engine(session, local_structure_gate, payload)
    ):
        merged_facts["structure_ready"] = False
        gates = payload.get("gates") if isinstance(payload.get("gates"), dict) else {}
        merged_gates = dict(gates)
        structure_gate = merged_gates.get("structure") if isinstance(merged_gates.get("structure"), dict) else {}
        merged_structure_gate = dict(structure_gate)
        local_gate = local_structure_gate.get("gate") if isinstance(local_structure_gate.get("gate"), dict) else {}
        local_summary = local_gate.get("summary") if isinstance(local_gate.get("summary"), dict) else {}
        merged_structure_gate.update(
            {
                "status": local_structure_gate.get("gate_status") or "blocked",
                "ready": False,
                "blockers": [structure_blocker],
            }
        )
        if local_summary:
            merged_summary = merged_structure_gate.get("summary") if isinstance(merged_structure_gate.get("summary"), dict) else {}
            merged_summary = dict(merged_summary)
            merged_summary.update(local_summary)
            merged_structure_gate["summary"] = merged_summary
        merged_gates["structure"] = merged_structure_gate
        payload["gates"] = merged_gates
        blockers = payload.get("blockers") if isinstance(payload.get("blockers"), dict) else {}
        merged_blockers = dict(blockers)
        merged_blockers["rules"] = sorted({*merged_blockers.get("rules", []), structure_blocker})
        merged_blockers["fixes"] = sorted({*merged_blockers.get("fixes", []), structure_blocker})
        payload["blockers"] = merged_blockers
        allowed_stages = [item for item in (payload.get("allowed_stages") or ["structure"]) if item == "structure"]
        payload["allowed_stages"] = allowed_stages or ["structure"]
        payload["current_stage"] = "structure"
        payload["recommended_stage"] = "structure"
    if confirmation_required and bool(merged_facts.get("parse_ready")):
        _force_structure_confirmation_pending(payload, merged_facts, session)
    elif (
        local_structure_gate.get("ready")
        and bool(merged_facts.get("parse_ready"))
        and _can_local_ready_structure_gate_promote_engine(payload)
    ):
        merged_facts["structure_ready"] = True
        merged_facts["chapter_review_issue_count"] = 0
        merged_facts["chapter_content_review_issue_count"] = 0
        gates = payload.get("gates") if isinstance(payload.get("gates"), dict) else {}
        merged_gates = dict(gates)
        structure_gate = merged_gates.get("structure") if isinstance(merged_gates.get("structure"), dict) else {}
        merged_structure_gate = dict(structure_gate)
        merged_structure_gate.update(
            {
                "status": "ready",
                "ready": True,
                "blockers": [],
            }
        )
        local_gate = local_structure_gate.get("gate") if isinstance(local_structure_gate.get("gate"), dict) else {}
        local_summary = local_gate.get("summary") if isinstance(local_gate.get("summary"), dict) else {}
        if local_summary:
            merged_summary = merged_structure_gate.get("summary") if isinstance(merged_structure_gate.get("summary"), dict) else {}
            merged_summary = dict(merged_summary)
            merged_summary.update(local_summary)
            merged_structure_gate["summary"] = merged_summary
        _mark_resolved_structure_gate_ready(merged_structure_gate)
        if local_structure_gate.get("review_path"):
            merged_structure_gate["review_path"] = local_structure_gate.get("review_path")
        merged_gates["structure"] = merged_structure_gate
        payload["gates"] = merged_gates
        blockers = payload.get("blockers") if isinstance(payload.get("blockers"), dict) else {}
        merged_blockers = dict(blockers)
        merged_blockers["rules"] = [item for item in (merged_blockers.get("rules") or []) if item != "structure_review_pending"]
        merged_blockers["fixes"] = [item for item in (merged_blockers.get("fixes") or []) if item != "structure_review_pending"]
        payload["blockers"] = merged_blockers
        allowed_stages = [str(item) for item in (payload.get("allowed_stages") or []) if isinstance(item, str)]
        if "rules" not in allowed_stages:
            payload["allowed_stages"] = [*allowed_stages, "rules"]
        status = str(session.get("status") or "").strip()
        if status in {"rules_queued", "rules_running", "ai_rules_running"}:
            payload["current_stage"] = "rules"
        if payload.get("recommended_stage") == "structure":
            payload["recommended_stage"] = "rules"
    status = str(session.get("status") or "").strip()
    if _is_fixes_or_later_status(status) and _has_fixes_workspace(session) and bool(merged_facts.get("structure_ready")):
        _overlay_local_fixes_workspace_state(payload, session, merged_facts)
    payload["facts"] = merged_facts
    _sanitize_ready_structure_gate_summary(payload)
    return payload


def _can_local_ready_structure_gate_promote_engine(payload: dict[str, Any]) -> bool:
    gates = payload.get("gates") if isinstance(payload.get("gates"), dict) else {}
    structure_gate = gates.get("structure") if isinstance(gates.get("structure"), dict) else {}
    if not structure_gate:
        return True
    if bool(structure_gate.get("ready")):
        return True
    status = str(structure_gate.get("status") or structure_gate.get("gate_status") or "").strip()
    return status not in {"blocked", "incomplete"}


def _force_structure_confirmation_pending(
    payload: dict[str, Any],
    merged_facts: dict[str, Any],
    session: dict[str, Any],
) -> None:
    merged_facts["structure_ready"] = False
    merged_facts["rules_ready"] = False
    merged_facts["fixes_ready"] = False
    merged_facts["structure_parse_needs_review_count"] = _structure_parse_needs_review_count(session)

    gates = payload.get("gates") if isinstance(payload.get("gates"), dict) else {}
    merged_gates = dict(gates)
    structure_gate = merged_gates.get("structure") if isinstance(merged_gates.get("structure"), dict) else {}
    merged_structure_gate = dict(structure_gate)
    blockers = [
        item
        for item in (merged_structure_gate.get("blockers") or [])
        if item not in {"structure_review_pending", "structure_confirmation_pending"}
    ]
    blockers.append("structure_confirmation_pending")
    summary = merged_structure_gate.get("summary") if isinstance(merged_structure_gate.get("summary"), dict) else {}
    merged_summary = dict(summary)
    merged_summary["structure_parse_needs_review_count"] = _structure_parse_needs_review_count(session)
    merged_structure_gate.update(
        {
            "status": "pending",
            "ready": False,
            "blockers": blockers,
            "summary": merged_summary,
        }
    )
    merged_gates["structure"] = merged_structure_gate

    for gate_name, blocker in (("rules", "structure_confirmation_pending"), ("fixes", "structure_confirmation_pending")):
        gate = merged_gates.get(gate_name) if isinstance(merged_gates.get(gate_name), dict) else {}
        merged_gate = dict(gate)
        merged_gate["status"] = "pending"
        merged_gate["ready"] = False
        merged_gate["blockers"] = sorted(
            {
                *[str(item) for item in (merged_gate.get("blockers") or []) if isinstance(item, str)],
                blocker,
            }
        )
        merged_gates[gate_name] = merged_gate
    payload["gates"] = merged_gates

    merged_blockers = dict(payload.get("blockers") if isinstance(payload.get("blockers"), dict) else {})
    merged_blockers.setdefault("structure", [])
    merged_blockers["rules"] = sorted(
        {
            *[str(item) for item in (merged_blockers.get("rules") or []) if isinstance(item, str)],
            "structure_confirmation_pending",
        }
    )
    merged_blockers["fixes"] = sorted(
        {
            *[str(item) for item in (merged_blockers.get("fixes") or []) if isinstance(item, str)],
            "structure_confirmation_pending",
        }
    )
    payload["blockers"] = merged_blockers
    allowed_stages = [item for item in (payload.get("allowed_stages") or ["structure"]) if item == "structure"]
    payload["allowed_stages"] = allowed_stages or ["structure"]
    payload["current_stage"] = "structure"
    payload["recommended_stage"] = "structure"


def _overlay_local_fixes_workspace_state(
    payload: dict[str, Any],
    session: dict[str, Any],
    merged_facts: dict[str, Any],
) -> None:
    merged_facts["rules_ready"] = True
    merged_facts["fixes_ready"] = True
    generated_rule_comparison = (
        session.get("generated_rule_comparison") if isinstance(session.get("generated_rule_comparison"), dict) else {}
    )
    generated_comparison_status = str(generated_rule_comparison.get("status") or "").strip()
    if generated_comparison_status:
        merged_facts["generated_comparison_status"] = generated_comparison_status

    allowed_stages = [str(item) for item in (payload.get("allowed_stages") or []) if isinstance(item, str)]
    merged_allowed = []
    for stage in [*allowed_stages, "structure", "rules", "fixes"]:
        if stage not in merged_allowed:
            merged_allowed.append(stage)
    payload["allowed_stages"] = merged_allowed
    payload["current_stage"] = "fixes"
    payload["recommended_stage"] = "fixes"

    blockers = payload.get("blockers") if isinstance(payload.get("blockers"), dict) else {}
    merged_blockers = dict(blockers)
    merged_blockers["rules"] = [
        item for item in (merged_blockers.get("rules") or []) if item not in {"rule_report_pending", "structure_review_pending"}
    ]
    merged_blockers["fixes"] = [
        item for item in (merged_blockers.get("fixes") or []) if item not in {"rule_report_pending", "structure_review_pending"}
    ]
    merged_blockers.setdefault("structure", [])
    payload["blockers"] = merged_blockers

    gates = payload.get("gates") if isinstance(payload.get("gates"), dict) else {}
    merged_gates = dict(gates)
    rules_gate = merged_gates.get("rules") if isinstance(merged_gates.get("rules"), dict) else {}
    merged_rules_gate = dict(rules_gate)
    merged_rules_gate.update({"status": "ready", "ready": True, "blockers": []})
    merged_gates["rules"] = merged_rules_gate

    fixes_gate = merged_gates.get("fixes") if isinstance(merged_gates.get("fixes"), dict) else {}
    merged_fixes_gate = dict(fixes_gate)
    merged_fixes_gate.update({"status": "ready", "ready": True, "workspace_present": True, "blockers": []})
    summary = merged_fixes_gate.get("summary") if isinstance(merged_fixes_gate.get("summary"), dict) else {}
    merged_summary = dict(summary)
    comparison_summary = generated_rule_comparison.get("summary") if isinstance(generated_rule_comparison.get("summary"), dict) else {}
    if generated_comparison_status:
        merged_summary["generated_comparison_status"] = generated_comparison_status
    for key in (
        "generated_structure_issue_count",
        "unresolved_rule_count",
        "new_failed_rule_count",
        "generated_failed_rule_count",
        "resolved_rule_count",
    ):
        if key in comparison_summary:
            merged_summary[key] = comparison_summary.get(key)
    if merged_summary:
        merged_fixes_gate["summary"] = merged_summary
    merged_gates["fixes"] = merged_fixes_gate
    payload["gates"] = merged_gates


def _mark_resolved_structure_gate_ready(structure_gate: dict[str, Any]) -> None:
    source = structure_gate.get("source") if isinstance(structure_gate.get("source"), dict) else {}
    merged_source = dict(source)
    for key in ("chapter_review_gate_status", "chapter_content_review_gate_status"):
        if key in merged_source:
            merged_source[key] = "ready"
    if merged_source:
        structure_gate["source"] = merged_source

    summary = structure_gate.get("summary") if isinstance(structure_gate.get("summary"), dict) else {}
    merged_summary = dict(summary)
    for key in ("issue_count", "chapter_review_issue_count", "chapter_content_review_issue_count"):
        if key in merged_summary:
            merged_summary[key] = 0
    for key in ("chapter_issue_count", "content_issue_count"):
        if key in merged_summary:
            merged_summary[key] = 0
    merged_summary.pop("chapter_review", None)
    merged_summary.pop("content_review", None)
    structure_gate["summary"] = merged_summary


def _should_local_structure_gate_override_engine(
    session: dict[str, Any],
    local_structure_gate: dict[str, Any],
    engine_state: dict[str, Any],
) -> bool:
    status = str(session.get("status") or "").strip()
    if status == "structure_ai_review_failed":
        if _engine_fixes_gate_ready(engine_state):
            return False
        return True

    gates = engine_state.get("gates") if isinstance(engine_state.get("gates"), dict) else {}
    structure_gate = gates.get("structure") if isinstance(gates.get("structure"), dict) else {}
    if not structure_gate:
        return True
    if not structure_gate.get("ready"):
        return True
    if not _engine_structure_reviews_are_ready(structure_gate, engine_state):
        return True
    if status in {"structure_ai_review_running", "structure_ai_review_queued"}:
        return _has_active_structure_review_task(session)

    local_gate = local_structure_gate.get("gate") if isinstance(local_structure_gate.get("gate"), dict) else {}
    local_gate_status = str(local_gate.get("gate_status") or local_structure_gate.get("gate_status") or "").strip()
    return local_gate_status not in {"blocked", "incomplete"}


def _engine_fixes_gate_ready(engine_state: dict[str, Any]) -> bool:
    facts = engine_state.get("facts") if isinstance(engine_state.get("facts"), dict) else {}
    if bool(facts.get("fixes_ready")):
        return True
    gates = engine_state.get("gates") if isinstance(engine_state.get("gates"), dict) else {}
    fixes_gate = gates.get("fixes") if isinstance(gates.get("fixes"), dict) else {}
    if bool(fixes_gate.get("ready")):
        return True
    return str(engine_state.get("recommended_stage") or "").strip() == "fixes"


def _has_active_structure_review_task(session: dict[str, Any]) -> bool:
    session_id = str(session.get("session_id") or "").strip()
    if not session_id:
        return False
    try:
        from app.services.tasks import find_active_session_task_in
    except Exception:
        return False
    try:
        return bool(
            find_active_session_task_in(
                session_id,
                ("run_structure_ai_review_batch", "run_structure_ai_review"),
                statuses=("queued", "running"),
            )
        )
    except Exception:
        return False


def _engine_structure_reviews_are_ready(structure_gate: dict[str, Any], engine_state: dict[str, Any]) -> bool:
    facts = engine_state.get("facts") if isinstance(engine_state.get("facts"), dict) else {}
    summary = structure_gate.get("summary") if isinstance(structure_gate.get("summary"), dict) else {}
    source = structure_gate.get("source") if isinstance(structure_gate.get("source"), dict) else {}

    chapter_status = str(source.get("chapter_review_gate_status") or "").strip()
    content_status = str(source.get("chapter_content_review_gate_status") or "").strip()
    if chapter_status and chapter_status != "ready":
        return False
    if content_status and content_status != "ready":
        return False

    chapter_issues = _safe_int(
        summary.get("chapter_review_issue_count")
        if "chapter_review_issue_count" in summary
        else facts.get("chapter_review_issue_count")
    )
    content_issues = _safe_int(
        summary.get("chapter_content_review_issue_count")
        if "chapter_content_review_issue_count" in summary
        else facts.get("chapter_content_review_issue_count")
    )
    return chapter_issues == 0 and content_issues == 0


def _sanitize_ready_structure_gate_summary(state: dict[str, Any]) -> None:
    gates = state.get("gates") if isinstance(state.get("gates"), dict) else {}
    structure_gate = gates.get("structure") if isinstance(gates.get("structure"), dict) else {}
    if not structure_gate.get("ready"):
        return
    if not _engine_structure_reviews_are_ready(structure_gate, state):
        return

    facts = state.get("facts") if isinstance(state.get("facts"), dict) else {}
    summary = structure_gate.get("summary") if isinstance(structure_gate.get("summary"), dict) else {}
    if not summary:
        return

    chapter_issues = _safe_int(
        summary.get("chapter_review_issue_count")
        if "chapter_review_issue_count" in summary
        else facts.get("chapter_review_issue_count")
    )
    content_issues = _safe_int(
        summary.get("chapter_content_review_issue_count")
        if "chapter_content_review_issue_count" in summary
        else facts.get("chapter_content_review_issue_count")
    )
    merged_summary = dict(summary)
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
    if chapter_issues == 0 and content_issues == 0 and "issue_count" in merged_summary:
        merged_summary["issue_count"] = 0

    merged_gate = dict(structure_gate)
    merged_gate["summary"] = merged_summary
    merged_gates = dict(gates)
    merged_gates["structure"] = merged_gate
    state["gates"] = merged_gates


def _safe_int(value: Any) -> int:
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        return 0


def workflow_stage_state(session: dict[str, Any]) -> dict[str, Any]:
    engine_state = _engine_workflow_stage_state(session)
    if engine_state is not None:
        return engine_state

    status = str(session.get("status") or "").strip()
    parse_status = parse_artifacts_status(session)
    parse_ready = bool(parse_status.get("ready"))
    structure_gate = structure_ai_review_gate_status(session)
    confirmation_required = _structure_confirmation_required(session)
    has_confirmed_structure = _has_structure_confirmation_or_application(session)
    structure_ready = bool(
        parse_ready
        and (
            has_confirmed_structure
            or (structure_gate.get("ready") and not confirmation_required)
        )
    )
    rules_ready = bool(structure_ready and _has_usable_rule_report(session))
    fixes_ready = bool(rules_ready and _has_fixes_workspace(session))
    generated_rule_comparison = (
        session.get("generated_rule_comparison") if isinstance(session.get("generated_rule_comparison"), dict) else {}
    )
    generated_comparison_status = str(generated_rule_comparison.get("status") or "").strip()
    blockers: dict[str, list[str]] = {
        "structure": [],
        "rules": [],
        "fixes": [],
    }
    if not parse_ready:
        blockers["rules"].append("parse_artifacts_missing")
        blockers["fixes"].append("parse_artifacts_missing")
    if not structure_ready:
        structure_blocker = _structure_pending_blocker(session)
        blockers["rules"].append(structure_blocker)
        blockers["fixes"].append(structure_blocker)
    if structure_ready and not rules_ready:
        blockers["fixes"].append("rule_report_pending")

    allowed_stages = ["structure"]
    if structure_ready:
        allowed_stages.append("rules")
    if rules_ready:
        allowed_stages.append("fixes")

    if fixes_ready:
        recommended_stage = "fixes"
    elif rules_ready:
        recommended_stage = "rules"
    else:
        recommended_stage = "structure"

    current_stage = recommended_stage
    if status in {"parse_running", "structure_ai_review_running", "structure_ai_review_queued", "structure_ai_review_blocked"}:
        current_stage = "structure"
    elif rules_ready and status in {"rules_queued", "rules_running", "ai_rules_running"}:
        current_stage = "rules"
    elif rules_ready and status in {"fixes_proposed", "applying_preview_fixes"}:
        current_stage = "fixes"
    elif fixes_ready and _is_fixes_or_later_status(status):
        current_stage = "fixes"

    aliases = {
        "generate": "fixes",
        "download": "fixes",
    }
    selected_tree = current_structure_tree_path(session)
    structure_tree_path = selected_tree[0] if selected_tree else ""
    structure_tree_source = selected_tree[1] if selected_tree else ""
    rules = session.get("rules") if isinstance(session.get("rules"), dict) else {}
    structure_confirmation = (
        session.get("structure_confirmation") if isinstance(session.get("structure_confirmation"), dict) else {}
    )
    structure_application = (
        session.get("structure_application") if isinstance(session.get("structure_application"), dict) else {}
    )
    generation = session.get("generation") if isinstance(session.get("generation"), dict) else {}
    validation = session.get("validation") if isinstance(session.get("validation"), dict) else {}
    fixes_preview = session.get("fix_preview") if isinstance(session.get("fix_preview"), dict) else {}

    parse_gate = {
        "status": "ready" if parse_ready else "blocked",
        "ready": parse_ready,
        "blockers": list(blockers["structure"]),
        "summary": {},
    }
    structure_gate_payload = {
        "status": "ready" if structure_ready else ("pending" if confirmation_required else (structure_gate.get("gate_status") or "blocked")),
        "ready": structure_ready,
        "blockers": ["structure_confirmation_pending"] if confirmation_required and not structure_ready else list(blockers["structure"]),
        "summary": {
            "chapter_review_issue_count": int(structure_gate.get("issue_count") or 0),
            "structure_parse_needs_review_count": _structure_parse_needs_review_count(session),
        },
    }
    if structure_gate.get("review_path"):
        structure_gate_payload["review_path"] = structure_gate.get("review_path")
    rules_gate = {
        "status": "ready" if rules_ready else "pending",
        "ready": rules_ready,
        "blockers": list(blockers["rules"]),
        "summary": {},
    }
    fixes_gate = {
        "status": "ready" if fixes_ready else "pending",
        "ready": fixes_ready,
        "workspace_present": _has_fixes_workspace(session),
        "blockers": list(blockers["fixes"]),
        "summary": {},
    }

    return {
        "artifact": WORKFLOW_STATE_DEFINITION_ID,
        "version": WORKFLOW_STATE_VERSION,
        "current_stage": current_stage,
        "recommended_stage": recommended_stage,
        "allowed_stages": allowed_stages,
        "aliases": aliases,
        "gates": {
            "parse": parse_gate,
            "structure": structure_gate_payload,
            "rules": rules_gate,
            "fixes": fixes_gate,
        },
        "blockers": blockers,
        "facts": {
            "status": status,
            "parse_ready": parse_ready,
            "structure_ready": structure_ready,
            "rules_ready": rules_ready,
            "fixes_ready": fixes_ready,
            "generated_comparison_status": generated_comparison_status,
            "chapter_review_issue_count": int(structure_gate.get("issue_count") or 0),
            "structure_parse_needs_review_count": _structure_parse_needs_review_count(session),
        },
        "artifacts": {
            "results_dir": str(session.get("artifacts_dir") or ""),
            "active_paper_structure_tree_path": structure_tree_path,
            "active_paper_structure_tree_source": structure_tree_source,
            "structure_confirmation_path": str(structure_confirmation.get("confirmation_path") or ""),
            "structure_application_path": str(structure_application.get("application_path") or ""),
            "format_check_batch_path": str(rules.get("format_check_batch_path") or ""),
            "fix_plan_preview_path": str(fixes_preview.get("preview_path") or ""),
            "generated_docx_batch_path": str(generation.get("generated_docx_batch_path") or ""),
            "docx_validation_batch_path": str(validation.get("validation_batch_path") or ""),
            "generated_format_comparison_path": str(generated_rule_comparison.get("comparison_path") or ""),
        },
        "source": {
            "kind": "backend_fallback",
            "parse_source": parse_status.get("source"),
            "structure_gate_status": structure_gate.get("gate_status"),
        },
    }


def workflow_stage_facts(session: dict[str, Any]) -> dict[str, Any]:
    state = workflow_stage_state(session)
    facts = state.get("facts") if isinstance(state.get("facts"), dict) else {}
    return {
        "state": state,
        "facts": facts,
        "parse_ready": bool(facts.get("parse_ready")),
        "structure_ready": bool(facts.get("structure_ready")),
        "rules_ready": bool(facts.get("rules_ready")),
        "fixes_ready": bool(facts.get("fixes_ready")),
    }
