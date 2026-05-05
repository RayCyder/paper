from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from app.core.config import DATA_ROOT, DEFAULT_TEMPLATE_DOCX
from app.services.formatter import formatter_service
from app.services.tasks import run_tracked_task

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "engine": "paper-formater",
        "template_exists": DEFAULT_TEMPLATE_DOCX.exists(),
    }


@router.get("/fix-definition/validation")
def get_fix_definition_validation() -> dict[str, Any]:
    return formatter_service.validate_fix_definition()


@router.get("/fix-definition/catalog")
def get_fix_definition_catalog() -> dict[str, Any]:
    return formatter_service.get_fix_definition_catalog()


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
