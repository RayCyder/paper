from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter

from app.api.session_utils import structure_chapter_map_overrides, structure_content_map_overrides
from app.core.config import DATA_ROOT, PARSE_TASK_TIMEOUT_SECONDS, RULES_TASK_TIMEOUT_SECONDS
from app.services.ai_options import default_ai_options
from app.services.formatter import formatter_service
from app.services.tasks import (
    accepted_task_payload,
    find_active_session_task,
    register_task_action,
    run_tracked_task,
    session_task_lock,
    submit_tracked_task,
    update_task_progress,
)
from app.storage.filesystem import get_authorized_session, get_session, read_json, save_session, task_context_for_session

router = APIRouter(prefix="/api", tags=["rules"])

AUDIT_AI_RULE_READINESS_ACTION = "audit_ai_rule_readiness"
RUN_RULES_ACTION = "run_rules"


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


def _run_rules_for_session(session_id: str, task_id: str) -> dict[str, Any]:
    with session_task_lock(
        session_id,
        "parse-rules-runtime",
        owner=f"task:{task_id}",
        stale_seconds=max(float(max(PARSE_TASK_TIMEOUT_SECONDS, RULES_TASK_TIMEOUT_SECONDS) + 60), 60.0),
    ):
        current_session = get_session(session_id)
        try:
            current_session["status"] = "rules_running"
            save_session(current_session)
            update_task_progress(task_id, {"phase": "rules_prepare_inputs"})
            update_task_progress(task_id, {"phase": "rules_engine_running"})
            result = formatter_service.run_rules(
                results_dir=Path(current_session["artifacts_dir"]),
                content_map_overrides=structure_content_map_overrides(current_session),
                chapter_map_overrides=structure_chapter_map_overrides(current_session),
                ai_options=default_ai_options(),
            )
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
            current_session["rules"] = result
            save_session(current_session)
            update_task_progress(task_id, {"phase": "rules_report_ready", "status": result.get("status")})
            return result
        except Exception:
            failed_session = get_session(session_id)
            failed_session["status"] = "rules_failed"
            save_session(failed_session)
            raise


def handle_run_rules_dispatch(dispatch: dict[str, Any], task_id: str) -> dict[str, Any]:
    payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
    session_id = str(payload.get("session_id") or "").strip()
    if not session_id:
        raise ValueError("run_rules dispatch requires session_id")
    return _run_rules_for_session(session_id, task_id)


@router.get("/rules/catalog")
def get_format_rule_catalog() -> dict[str, Any]:
    return formatter_service.get_format_rule_catalog()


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


@router.post("/sessions/{session_id}/rules/run")
def run_rules(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    with session_task_lock(session_id, "rules"):
        active_parse_task = find_active_session_task(session_id, "parse_document")
        if active_parse_task:
            return {
                "session_id": session_id,
                "task_id": active_parse_task["task_id"],
                "result": accepted_task_payload(active_parse_task, deduplicated=True),
                "blocked_by": "parse_document",
            }
        active_task = find_active_session_task(session_id, RUN_RULES_ACTION)
        if active_task:
            return {
                "session_id": session_id,
                "task_id": active_task["task_id"],
                "result": accepted_task_payload(active_task, deduplicated=True),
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


@router.get("/sessions/{session_id}/rule-report")
def get_rule_report(session_id: str, token: str | None = None) -> dict[str, Any]:
    session = get_authorized_session(session_id, token=token)
    rules = session.get("rules") or {}
    batch_path = Path(rules.get("format_check_batch_path") or Path(session["artifacts_dir"]) / "format-check-batch.json")
    batch = read_json(batch_path)
    reports = [read_json(Path(item["format_report_path"])) for item in (batch.get("results") or [])]
    return {
        "batch": batch,
        "reports": reports,
        "issue_view": formatter_service.build_rule_issue_view(reports),
    }
