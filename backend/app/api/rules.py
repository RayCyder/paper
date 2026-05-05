from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter

from app.api.session_utils import structure_chapter_map_overrides, structure_content_map_overrides
from app.core.config import DATA_ROOT
from app.services.formatter import formatter_service
from app.services.tasks import run_tracked_task
from app.storage.filesystem import get_session, read_json, save_session

router = APIRouter(prefix="/api", tags=["rules"])


@router.get("/rules/catalog")
def get_format_rule_catalog() -> dict[str, Any]:
    return formatter_service.get_format_rule_catalog()


@router.get("/rules/ai-readiness")
def get_ai_rule_readiness() -> dict[str, Any]:
    task, result = run_tracked_task(
        "audit_ai_rule_readiness",
        lambda: formatter_service.audit_ai_rule_readiness(output_dir=DATA_ROOT / "rule-audits"),
        context={"scope": "global", "artifact": "format-rule-definition"},
        phase="audit_ai_rule_readiness",
    )
    return {"task_id": task["task_id"], "result": result}


@router.post("/sessions/{session_id}/rules/run")
def run_rules(session_id: str) -> dict[str, Any]:
    session = get_session(session_id)

    def action() -> dict[str, Any]:
        result = formatter_service.run_rules(
            results_dir=Path(session["artifacts_dir"]),
            content_map_overrides=structure_content_map_overrides(session),
            chapter_map_overrides=structure_chapter_map_overrides(session),
        )
        session["status"] = result["status"]
        session["rules"] = result
        save_session(session)
        return result

    task, result = run_tracked_task(
        "run_rules",
        action,
        context={"session_id": session_id},
        phase="run_rules",
    )
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@router.get("/sessions/{session_id}/rule-report")
def get_rule_report(session_id: str) -> dict[str, Any]:
    session = get_session(session_id)
    rules = session.get("rules") or {}
    batch_path = Path(rules.get("format_check_batch_path") or Path(session["artifacts_dir"]) / "format-check-batch.json")
    batch = read_json(batch_path)
    reports = [read_json(Path(item["format_report_path"])) for item in (batch.get("results") or [])]
    return {"batch": batch, "reports": reports}
