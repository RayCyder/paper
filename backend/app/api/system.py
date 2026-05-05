from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from app.core.config import DEFAULT_TEMPLATE_DOCX
from app.services.ai_options import ai_runtime_summary
from app.services.formatter import formatter_service

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "engine": "paper-formater",
        "template_exists": DEFAULT_TEMPLATE_DOCX.exists(),
        "ai": ai_runtime_summary(),
    }


@router.get("/fix-definition/validation")
def get_fix_definition_validation() -> dict[str, Any]:
    return formatter_service.validate_fix_definition()


@router.get("/fix-definition/catalog")
def get_fix_definition_catalog() -> dict[str, Any]:
    return formatter_service.get_fix_definition_catalog()


@router.get("/fix-definition/execution-audit")
def get_fix_definition_execution_audit() -> dict[str, Any]:
    return formatter_service.audit_fix_execution()
