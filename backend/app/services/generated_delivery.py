from __future__ import annotations

from typing import Any


DELIVERABLE_GENERATED_RULE_STATUSES = {
    "generated_rules_compared",
    "generated_rules_passed",
    "generated_rules_ready",
}

BLOCKING_GENERATED_RULE_COUNT_KEYS = (
    "skipped_count",
    "generated_structure_blocked_count",
    "generated_structure_issue_count",
    "new_failed_rule_count",
    "unresolved_rule_count",
    "source_unchecked_failed_rule_count",
)


def generated_delivery_status(session: dict[str, Any], *, has_generated_docx: bool) -> dict[str, Any]:
    comparison = session.get("generated_rule_comparison")
    if not has_generated_docx:
        return {
            "ready": False,
            "reason": "generated_docx_missing",
            "comparison_status": "",
            "blocking_count": 0,
        }
    if not isinstance(comparison, dict) or not comparison:
        return {
            "ready": False,
            "reason": "generated_comparison_missing",
            "comparison_status": "",
            "blocking_count": 0,
        }
    summary = comparison.get("summary") if isinstance(comparison.get("summary"), dict) else {}
    blocking_count = _generated_comparison_blocking_count(summary)
    comparison_status = str(comparison.get("status") or session.get("status") or "").strip()
    if comparison_status in DELIVERABLE_GENERATED_RULE_STATUSES and blocking_count == 0:
        return {
            "ready": True,
            "reason": "ready",
            "comparison_status": comparison_status,
            "blocking_count": 0,
        }
    return {
        "ready": False,
        "reason": "generated_comparison_blocking",
        "comparison_status": comparison_status,
        "blocking_count": blocking_count,
    }


def _generated_comparison_blocking_count(summary: dict[str, Any]) -> int:
    total = 0
    for key in BLOCKING_GENERATED_RULE_COUNT_KEYS:
        total += _safe_int(summary.get(key))
    if total:
        return total
    queue = summary.get("remaining_action_queue")
    return len(queue) if isinstance(queue, list) else 0


def _safe_int(value: Any) -> int:
    try:
        return max(0, int(value or 0))
    except (TypeError, ValueError):
        return 0
