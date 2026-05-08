from __future__ import annotations

from pathlib import Path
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


def parse_artifacts_status(session: dict[str, Any]) -> dict[str, Any]:
    parse_meta = session.get("parse") if isinstance(session.get("parse"), dict) else {}
    content_map_path = str(parse_meta.get("content_map_path") or "").strip()
    chapter_map_path = str(parse_meta.get("chapter_map_path") or "").strip()
    paths = {
        "content_map_path": content_map_path,
        "chapter_map_path": chapter_map_path,
    }
    exists = {key: bool(value and Path(value).exists()) for key, value in paths.items()}
    if all(exists.values()):
        return {
            "ready": True,
            "source": "session_parse",
            "paths": paths,
            "missing": [],
        }

    artifact_pairs: list[dict[str, str]] = []
    artifacts_dir_value = str(session.get("artifacts_dir") or "").strip()
    artifacts_dir = Path(artifacts_dir_value) if artifacts_dir_value else None
    if artifacts_dir and artifacts_dir.exists():
        for content_path in artifacts_dir.glob("*/content-map.json"):
            chapter_path = content_path.parent / "chapter-map.json"
            if chapter_path.exists():
                artifact_pairs.append(
                    {
                        "student": content_path.parent.name,
                        "content_map_path": str(content_path),
                        "chapter_map_path": str(chapter_path),
                    }
                )
    if artifact_pairs:
        return {
            "ready": True,
            "source": "artifact_scan",
            "paths": artifact_pairs[0],
            "student_count": len(artifact_pairs),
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
    parse_status = parse_artifacts_status(session)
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
    issue_count = int(summary.get("issue_count") or 0)
    ready = issue_count <= 0 or gate.get("gate_status") == "ready"
    return {
        "ready": ready,
        "gate": gate,
        "issue_count": issue_count,
        "gate_status": gate.get("gate_status"),
        "review_path": gate.get("review_path"),
    }


def structure_ai_review_block_result(session: dict[str, Any], *, status: str, gate_status: str) -> dict[str, Any]:
    gate_status_payload = structure_ai_review_gate_status(session)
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
