#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import sys
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from typing import Any

STRUCTURED_DETAIL_REQUIRED_RULE_IDS = {
    "abstract_en.format.keyword_separator",
}
RULE_ISSUE_VIEW_STRUCTURED_FIELDS_DEFINITION_ID = "rule-issue-view-structured-fields-contract"
RULE_ISSUE_VIEW_STRUCTURED_FIELDS_SCHEMA_VERSION = "rule-issue-view-structured-fields.v1"


@dataclass(frozen=True)
class RealSessionLink:
    document_id: str
    token: str
    session_id: str
    stage: str
    url: str


def _paper_repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def default_real_txt_path() -> Path:
    return _paper_repo_root().parent / "paper_all" / "real.txt"


def parse_real_links(real_txt: Path) -> list[RealSessionLink]:
    links: list[RealSessionLink] = []
    for line_number, raw_line in enumerate(real_txt.read_text(encoding="utf-8").splitlines(), start=1):
        line = raw_line.strip()
        if not line:
            continue
        query = parse_qs(urlparse(line).query)
        values = {key: (query.get(key) or [""])[0].strip() for key in ("document_id", "token", "session_id", "stage")}
        missing = [key for key, value in values.items() if key != "stage" and not value]
        if missing:
            raise ValueError(f"{real_txt}:{line_number} missing required query fields: {', '.join(missing)}")
        links.append(
            RealSessionLink(
                document_id=values["document_id"],
                token=values["token"],
                session_id=values["session_id"],
                stage=values["stage"],
                url=line,
            )
        )
    if not links:
        raise ValueError(f"{real_txt} does not contain any real session links")
    return links


def _comparison_payload_summary(payload: dict[str, Any]) -> tuple[str | None, dict[str, Any]]:
    comparison = payload.get("comparison") if isinstance(payload.get("comparison"), dict) else None
    result = payload.get("result") if isinstance(payload.get("result"), dict) else None
    candidate = comparison or result or payload
    summary = candidate.get("summary") if isinstance(candidate.get("summary"), dict) else candidate
    status = candidate.get("status") if isinstance(candidate.get("status"), str) else summary.get("status")
    return status, summary


def _json_or_detail(response: Any) -> Any:
    try:
        payload = response.json()
    except Exception:
        return response.text[:200]
    if isinstance(payload, dict):
        return payload.get("detail", payload)
    return payload


def _manual_resolution_group_summaries(plan: dict[str, Any]) -> list[dict[str, Any]]:
    groups = plan.get("groups") if isinstance(plan.get("groups"), list) else []
    summaries: list[dict[str, Any]] = []
    for group in groups:
        if not isinstance(group, dict):
            continue
        summaries.append(
            {
                "resolution_type": group.get("resolution_type"),
                "action_count": group.get("action_count"),
                "rule_ids": [str(item) for item in group.get("rule_ids") or [] if item],
                "post_checks": [str(item) for item in group.get("post_checks") or [] if item],
                "allow_ai_suggestion": group.get("allow_ai_suggestion"),
            }
        )
    return summaries


def _task_timeline_summary(tasks: list[Any]) -> dict[str, Any]:
    task_items = [task for task in tasks if isinstance(task, dict)]
    active_statuses = {"queued", "running"}
    latest = task_items[0] if task_items else {}
    latest_events = latest.get("progress_events") if isinstance(latest.get("progress_events"), list) else []
    latest_event = latest_events[-1] if latest_events and isinstance(latest_events[-1], dict) else {}
    return {
        "task_count": len(task_items),
        "active_task_count": sum(1 for task in task_items if task.get("status") in active_statuses),
        "interrupted_task_count": sum(1 for task in task_items if task.get("status") == "interrupted"),
        "latest_task_kind": latest.get("kind"),
        "latest_task_status": latest.get("status"),
        "latest_task_phase": latest_event.get("phase"),
    }


def _rule_issue_view_summary(issue_view: dict[str, Any]) -> dict[str, Any]:
    issues = [issue for issue in issue_view.get("issues") or [] if isinstance(issue, dict)]
    rule_ids = sorted({str(issue.get("rule_id")) for issue in issues if issue.get("rule_id")})
    fallback_failure_detail_count = 0
    fallback_structured_detail_count = 0
    fallback_structured_expected_actual_count = 0
    selected_structured_rule_count = 0
    selected_structured_detail_count = 0
    selected_structured_missing_rules: list[str] = []
    for issue in issues:
        rule_id = str(issue.get("rule_id") or "")
        details = [detail for detail in issue.get("failure_details") or [] if isinstance(detail, dict)]
        fallback_failure_detail_count += len(details)
        fallback_structured_detail_count += sum(1 for detail in details if detail)
        has_expected_actual_detail = any(detail.get("expected") or detail.get("actual") for detail in details)
        if has_expected_actual_detail:
            fallback_structured_expected_actual_count += 1
        if rule_id in STRUCTURED_DETAIL_REQUIRED_RULE_IDS:
            has_checked_target = int(issue.get("checked_target_count") or 0) > 0
            if has_checked_target or details:
                selected_structured_rule_count += 1
                if has_expected_actual_detail:
                    selected_structured_detail_count += 1
                else:
                    selected_structured_missing_rules.append(rule_id)
    return {
        "rule_issue_count": _summary_int(issue_view, "issue_count", len(issues)),
        "rule_issue_rule_count": _summary_int(issue_view, "rule_count", len(rule_ids)),
        "rule_issue_failure_detail_count": _summary_int(
            issue_view,
            "failure_detail_count",
            fallback_failure_detail_count,
        ),
        "rule_issue_structured_detail_count": _summary_int(
            issue_view,
            "structured_detail_count",
            fallback_structured_detail_count,
        ),
        "rule_issue_structured_expected_actual_count": _summary_int(
            issue_view,
            "structured_expected_actual_count",
            fallback_structured_expected_actual_count,
        ),
        "rule_issue_selected_structured_rule_count": selected_structured_rule_count,
        "rule_issue_selected_structured_detail_count": selected_structured_detail_count,
        "rule_issue_selected_structured_missing_rules": selected_structured_missing_rules,
    }


def _summary_int(payload: dict[str, Any], key: str, fallback: int) -> int:
    if key not in payload:
        return fallback
    try:
        return int(payload.get(key) or 0)
    except (TypeError, ValueError):
        return fallback


def _rule_issue_view_structured_fields_contract_summary(payload: dict[str, Any]) -> dict[str, Any]:
    format_rules = payload.get("format_rules") if isinstance(payload.get("format_rules"), dict) else {}
    contract = (
        format_rules.get("rule_issue_view_structured_fields")
        if isinstance(format_rules.get("rule_issue_view_structured_fields"), dict)
        else {}
    )
    return {
        "rule_issue_view_contract_definition_id": contract.get("definition_id"),
        "rule_issue_view_contract_schema_version": contract.get("schema_version"),
        "rule_issue_view_contract_source": contract.get("source"),
        "rule_issue_view_contract_issue_view_schema": contract.get("issue_view_schema"),
        "rule_issue_view_contract_structured_field_count": contract.get("structured_field_count"),
        "rule_issue_view_contract_required_display_field_count": contract.get("required_display_field_count"),
        "rule_issue_view_contract_detail_priority_count": contract.get("detail_priority_count"),
        "rule_issue_view_contract_seed_rule_id_count": contract.get("seed_rule_id_count"),
        "rule_issue_view_contract_string_parsing_allowed": contract.get("string_parsing_allowed"),
        "rule_issue_view_contract_hash": contract.get("contract_hash"),
        "rule_issue_view_contract_checksum_algorithm": contract.get("checksum_algorithm"),
    }


def replay_real_sessions(real_txt: Path) -> list[dict[str, Any]]:
    sys.path.insert(0, str(_paper_repo_root() / "backend"))

    from fastapi.testclient import TestClient

    from app.main import app

    rows: list[dict[str, Any]] = []
    with TestClient(app) as client:
        engine_contract_response = client.get("/api/engine-contract")
        engine_contract_summary: dict[str, Any] = {"engine_contract_http": engine_contract_response.status_code}
        if engine_contract_response.status_code == 200:
            engine_contract_summary.update(
                _rule_issue_view_structured_fields_contract_summary(engine_contract_response.json())
            )
        else:
            engine_contract_summary["engine_contract_detail"] = _json_or_detail(engine_contract_response)

        for link in parse_real_links(real_txt):
            params = {"token": link.token}
            row: dict[str, Any] = {
                "session_id": link.session_id,
                "session_short": link.session_id[:8],
                "document_id": link.document_id,
                "stage": link.stage,
            }
            row.update(engine_contract_summary)

            session_response = client.get(f"/api/sessions/{link.session_id}", params=params)
            row["session_http"] = session_response.status_code
            if session_response.status_code == 200:
                session_payload = session_response.json().get("session", session_response.json())
                workflow = session_payload.get("workflow_stage_state") or {}
                row["current_stage"] = workflow.get("current_stage")
                row["recommended_stage"] = workflow.get("recommended_stage")

            preview_response = client.get(f"/api/sessions/{link.session_id}/preview", params=params)
            row["preview_http"] = preview_response.status_code
            if preview_response.status_code == 200:
                preview_summary = (preview_response.json().get("result") or {}).get("summary") or {}
                row["download_ready"] = preview_summary.get("download_ready")
                row["download_reason"] = preview_summary.get("download_block_reason")
                row["preview_items"] = preview_summary.get("preview_item_count")
                row["warning_count"] = preview_summary.get("generated_comparison_warning_count")
                row["blocking_count"] = preview_summary.get("generated_comparison_blocking_count")
            else:
                row["preview_detail"] = _json_or_detail(preview_response)

            rule_report_response = client.get(f"/api/sessions/{link.session_id}/rule-report", params=params)
            row["rule_report_http"] = rule_report_response.status_code
            if rule_report_response.status_code == 200:
                rule_report_payload = rule_report_response.json()
                issue_view = rule_report_payload.get("issue_view")
                if isinstance(issue_view, dict):
                    row.update(_rule_issue_view_summary(issue_view))
            else:
                row["rule_report_detail"] = _json_or_detail(rule_report_response)

            comparison_response = client.get(f"/api/sessions/{link.session_id}/generated-comparison", params=params)
            row["comparison_http"] = comparison_response.status_code
            if comparison_response.status_code == 200:
                comparison_status, comparison_summary = _comparison_payload_summary(comparison_response.json())
                row["comparison_status"] = comparison_status
                row["comparison_unresolved"] = comparison_summary.get("unresolved_rule_count")
                row["comparison_new_failed"] = comparison_summary.get("new_failed_rule_count")
                manual_plan = comparison_summary.get("manual_resolution_plan") or {}
                if isinstance(manual_plan, dict):
                    row["manual_status"] = manual_plan.get("status")
                    row["manual_actions"] = manual_plan.get("manual_action_count")
                    group_summaries = _manual_resolution_group_summaries(manual_plan)
                    row["manual_resolution_types"] = [
                        group["resolution_type"] for group in group_summaries if group.get("resolution_type")
                    ]
                    row["manual_groups"] = group_summaries
            else:
                row["comparison_detail"] = _json_or_detail(comparison_response)

            download_response = client.get(f"/api/sessions/{link.session_id}/download", params=params)
            row["download_http"] = download_response.status_code
            if download_response.status_code == 200:
                row["download_bytes"] = len(download_response.content)
            else:
                row["download_detail"] = _json_or_detail(download_response)

            history_response = client.get(
                f"/api/documents/{link.document_id}/sessions",
                params={"token": link.token, "selected_session_id": link.session_id},
            )
            row["history_http"] = history_response.status_code
            if history_response.status_code == 200:
                history_payload = history_response.json()
                row["history_selected"] = history_payload.get("selected_session_id") == link.session_id
                row["history_sessions"] = len(history_payload.get("sessions") or [])
            else:
                row["history_detail"] = _json_or_detail(history_response)

            tasks_response = client.get(
                f"/api/sessions/{link.session_id}/tasks",
                params={"token": link.token, "limit": 10},
            )
            row["tasks_http"] = tasks_response.status_code
            if tasks_response.status_code == 200:
                timeline = _task_timeline_summary(tasks_response.json().get("tasks") or [])
                row.update(timeline)
            else:
                row["tasks_detail"] = _json_or_detail(tasks_response)

            rows.append(row)
    return rows


def replay_failures(rows: list[dict[str, Any]]) -> list[str]:
    failures: list[str] = []
    required_http_fields = [
        "session_http",
        "preview_http",
        "history_http",
        "tasks_http",
    ]
    for row in rows:
        label = str(row.get("session_id") or row.get("session_short") or "<unknown>")
        for field in required_http_fields:
            value = row.get(field)
            if value != 200:
                failures.append(f"{label}: {field}={value}")
        if row.get("history_selected") is not True:
            failures.append(f"{label}: history_selected=false")
        if int(row.get("active_task_count") or 0) > 0:
            failures.append(f"{label}: active_task_count={row.get('active_task_count')}")
        if not _is_structure_review_stage(row):
            for field in ("rule_report_http", "comparison_http", "download_http"):
                value = row.get(field)
                if value is not None and value != 200:
                    failures.append(f"{label}: {field}={value}")
        missing_structured_rules = [
            str(rule_id) for rule_id in row.get("rule_issue_selected_structured_missing_rules") or [] if rule_id
        ]
        if missing_structured_rules:
            failures.append(
                f"{label}: selected_rule_structured_details_missing={','.join(missing_structured_rules)}"
            )
        if _requires_rule_issue_view_structured_fields_contract(row) and not _has_rule_issue_view_structured_fields_contract(row):
            failures.append(f"{label}: rule_issue_view_structured_fields_contract_missing")
    return failures


def _is_warning_only_row(row: dict[str, Any]) -> bool:
    return row.get("download_reason") == "ready_with_warnings" or int(row.get("warning_count") or 0) > 0


def _requires_rule_issue_view_structured_fields_contract(row: dict[str, Any]) -> bool:
    return _is_warning_only_row(row) or int(row.get("rule_issue_structured_expected_actual_count") or 0) > 0


def _has_rule_issue_view_structured_fields_contract(row: dict[str, Any]) -> bool:
    contract_hash = str(row.get("rule_issue_view_contract_hash") or "")
    return bool(
        row.get("engine_contract_http") == 200
        and row.get("rule_issue_view_contract_definition_id") == RULE_ISSUE_VIEW_STRUCTURED_FIELDS_DEFINITION_ID
        and row.get("rule_issue_view_contract_schema_version") == RULE_ISSUE_VIEW_STRUCTURED_FIELDS_SCHEMA_VERSION
        and row.get("rule_issue_view_contract_source") == "format-check-report.rule_results[].failure_details"
        and row.get("rule_issue_view_contract_issue_view_schema") == "paper_formater.rule_issue_view.v1"
        and int(row.get("rule_issue_view_contract_structured_field_count") or 0) > 0
        and row.get("rule_issue_view_contract_string_parsing_allowed") is False
        and contract_hash.startswith("sha256:")
        and row.get("rule_issue_view_contract_checksum_algorithm") == "sha256-canonical-json"
    )


def _is_structure_review_stage(row: dict[str, Any]) -> bool:
    return (
        str(row.get("current_stage") or row.get("stage") or "") == "structure"
        and str(row.get("recommended_stage") or row.get("stage") or "") == "structure"
    )


def _summary(rows: list[dict[str, Any]], failures: list[str], real_txt: Path) -> dict[str, Any]:
    warning_sessions = [
        {
            "session_id": row.get("session_id"),
            "download_reason": row.get("download_reason"),
            "warning_count": row.get("warning_count"),
            "manual_status": row.get("manual_status"),
            "manual_actions": row.get("manual_actions"),
            "manual_resolution_types": row.get("manual_resolution_types"),
            "manual_groups": row.get("manual_groups"),
        }
        for row in rows
        if row.get("download_reason") == "ready_with_warnings" or int(row.get("warning_count") or 0) > 0
    ]
    stage_mismatch_sessions = [
        {
            "session_id": row.get("session_id"),
            "link_stage": row.get("stage"),
            "current_stage": row.get("current_stage"),
            "recommended_stage": row.get("recommended_stage"),
        }
        for row in rows
        if row.get("stage")
        and row.get("current_stage")
        and str(row.get("stage")) != str(row.get("current_stage"))
    ]
    return {
        "real_txt": str(real_txt),
        "session_count": len(rows),
        "failure_count": len(failures),
        "failures": failures,
        "warning_sessions": warning_sessions,
        "stage_mismatch_sessions": stage_mismatch_sessions,
        "sessions": rows,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Replay paper_all real.txt links through session, preview, generated-comparison, download, and history endpoints."
    )
    parser.add_argument("--real-txt", type=Path, default=default_real_txt_path())
    args = parser.parse_args(argv)

    rows = replay_real_sessions(args.real_txt)
    failures = replay_failures(rows)
    print(json.dumps(_summary(rows, failures, args.real_txt), ensure_ascii=False, indent=2))
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
