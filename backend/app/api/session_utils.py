from __future__ import annotations

from typing import Any


def structure_content_map_overrides(session: dict[str, Any]) -> dict[str, str]:
    return (session.get("structure_application") or {}).get("content_map_overrides") or {}


def structure_chapter_map_overrides(session: dict[str, Any]) -> dict[str, str]:
    return (session.get("structure_application") or {}).get("chapter_map_overrides") or {}


def current_content_map_overrides(session: dict[str, Any]) -> dict[str, str] | None:
    structure_overrides = structure_content_map_overrides(session)
    fix_overrides = (
        (session.get("fix_dsl_application") or {}).get("content_map_overrides")
        or (session.get("fix_application") or {}).get("content_map_overrides")
        or {}
    )
    combined = {**structure_overrides, **fix_overrides}
    return combined or None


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
