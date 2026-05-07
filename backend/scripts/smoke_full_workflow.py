#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path
from typing import Any


REQUIRED_MODULES = {
    "fastapi": "fastapi",
    "starlette": "starlette",
    "multipart": "python-multipart",
}


def _check_dependencies() -> None:
    missing: list[str] = []
    for module_name, package_name in REQUIRED_MODULES.items():
        try:
            __import__(module_name)
        except Exception as exc:
            missing.append(f"{package_name} ({module_name}: {exc.__class__.__name__}: {exc})")
    if missing:
        print("Missing dependencies required for FastAPI full workflow smoke:", file=sys.stderr)
        for item in missing:
            print(f"- {item}", file=sys.stderr)
        raise SystemExit(2)


def _backend_root() -> Path:
    return Path(__file__).resolve().parents[1]


def _default_docx() -> Path:
    workspace = _backend_root().parents[1]
    candidates = sorted((workspace / "out").glob("*/*.docx"))
    thesis_candidates = [
        path
        for path in candidates
        if not path.name.startswith("任务书") and not path.name.startswith("开题报告")
    ]
    if thesis_candidates:
        return thesis_candidates[0]
    if candidates:
        return candidates[0]
    formatter_root = workspace / "paper-formater"
    fallback_candidates = [
        formatter_root / "广州科技职业技术大学.docx",
        formatter_root / "人大学院毕业设计（创作）说明书通用模板202602(4).docx",
        formatter_root / "人大学院毕业设计（创作）说明书通用模板.docx",
    ]
    for candidate in fallback_candidates:
        if candidate.exists():
            return candidate
    raise SystemExit(
        "No .docx sample found under workspace out/*/*.docx or paper-formater template fallbacks"
    )


def _json_response(response: Any, *, label: str) -> dict[str, Any]:
    if response.status_code >= 400:
        raise RuntimeError(f"{label} failed: HTTP {response.status_code}: {response.text}")
    payload = response.json()
    if not isinstance(payload, dict):
        raise RuntimeError(f"{label} returned non-object JSON: {payload!r}")
    return payload


def _token_params(token: str | None) -> dict[str, str]:
    return {"token": token} if token else {}


def _wait_task(
    client: Any,
    task_id: str,
    *,
    token: str | None,
    timeout_seconds: float,
    poll_seconds: float,
    task_backend: str,
    worker_id: str,
) -> dict[str, Any]:
    deadline = time.monotonic() + timeout_seconds
    last_task: dict[str, Any] | None = None
    worker_tick_count = 0
    while time.monotonic() < deadline:
        task = _json_response(client.get(f"/api/tasks/{task_id}", params=_token_params(token)), label=f"task {task_id}")
        last_task = task
        status = task.get("status")
        if status == "completed":
            if task_backend == "file":
                execution = task.get("execution") if isinstance(task.get("execution"), dict) else {}
                if execution.get("worker_id") != worker_id:
                    raise RuntimeError(f"task {task_id} completed without expected worker id {worker_id}: {execution}")
            return task
        if status == "failed":
            raise RuntimeError(f"task {task_id} failed: {json.dumps(task.get('error'), ensure_ascii=False)}")
        if task_backend == "file":
            from app.services.tasks import run_task_worker_once

            run_task_worker_once(worker_id=worker_id, limit=1)
            worker_tick_count += 1
        time.sleep(poll_seconds)
    raise TimeoutError(
        f"task {task_id} did not complete in {timeout_seconds}s after {worker_tick_count} worker ticks: {last_task}"
    )


def _require_task_id(payload: dict[str, Any], *, label: str) -> str:
    task_id = payload.get("task_id")
    if not task_id:
        raise RuntimeError(f"{label} response missing task_id: {payload}")
    return str(task_id)


def _task_result(task: dict[str, Any], *, label: str) -> dict[str, Any]:
    result = task.get("result")
    if not isinstance(result, dict):
        raise RuntimeError(f"{label} task result missing object payload: {task}")
    return result


def _generation_summary(result: dict[str, Any]) -> dict[str, Any]:
    if "generation" in result and isinstance(result.get("generation"), dict):
        result = result["generation"]
    summary = result.get("summary") or {}
    generated_paths = [
        item.get("generated_docx_path")
        for item in summary.get("results") or []
        if isinstance(item, dict) and item.get("generated_docx_path")
    ]
    return {
        "status": result.get("status"),
        "student_count": summary.get("student_count"),
        "generated_count": summary.get("generated_count"),
        "blocked_count": summary.get("blocked_count"),
        "generated_docx_count": len(generated_paths),
        "strict": summary.get("strict"),
        "strict_level": summary.get("strict_level"),
        "table_fill_mode": summary.get("table_fill_mode"),
    }


def _validation_summary(result: dict[str, Any]) -> dict[str, Any]:
    summary = result.get("summary") or {}
    totals = summary.get("totals") or {}
    return {
        "status": result.get("status"),
        "student_count": summary.get("student_count"),
        "valid_count": summary.get("valid_count"),
        "invalid_count": summary.get("invalid_count"),
        "drawing_count": totals.get("drawing_count"),
        "table_count": totals.get("table_count"),
        "caption_count": totals.get("caption_count"),
        "caption_bound_count": totals.get("caption_bound_count"),
        "missing_media_relationship_count": totals.get("missing_media_relationship_count"),
    }


def _application_summary(result: dict[str, Any]) -> dict[str, Any]:
    report = result.get("summary") or result.get("report") or result
    return {
        "status": result.get("status"),
        "application_count": report.get("application_count"),
        "approved_preview_count": report.get("approved_preview_count"),
        "status_counts": report.get("status_counts") or {},
        "content_map_override_count": len(result.get("content_map_overrides") or {}),
    }


def _post_check_plan_summary(plan: dict[str, Any]) -> dict[str, Any]:
    return {
        "status": plan.get("status"),
        "student_count": len(plan.get("students") or []),
        "rule_check_count": len(plan.get("rule_checks") or []),
        "audit_check_count": len(plan.get("audit_checks") or []),
        "skipped_source_count": len(plan.get("skipped_sources") or []),
    }


def _comparison_summary(result: dict[str, Any]) -> dict[str, Any]:
    summary = result.get("summary") or {}
    return {
        "status": result.get("status"),
        "student_count": summary.get("student_count"),
        "skipped_count": summary.get("skipped_count"),
        "source_failed_rule_count": summary.get("source_failed_rule_count"),
        "generated_failed_rule_count": summary.get("generated_failed_rule_count"),
        "resolved_rule_count": summary.get("resolved_rule_count"),
        "unresolved_rule_count": summary.get("unresolved_rule_count"),
        "new_failed_rule_count": summary.get("new_failed_rule_count"),
        "all_source_failures_resolved": summary.get("all_source_failures_resolved"),
    }


def _ai_lane_summary(audit: dict[str, Any]) -> dict[str, Any]:
    summary = audit.get("summary") or {}
    lanes = audit.get("lanes") or []
    return {
        "status": audit.get("status"),
        "lane_count": len(lanes),
        "summary_lane_count": summary.get("lane_count"),
        "lane_status_counts": summary.get("lane_status_counts") or {},
        "lane_risk_counts": summary.get("lane_risk_counts") or {},
        "lanes": [
            {
                "lane": lane.get("lane"),
                "status": lane.get("status"),
                "risk": lane.get("risk"),
                "gate": lane.get("gate"),
            }
            for lane in lanes
            if isinstance(lane, dict)
        ],
    }


def _run_ai_lane_audit(
    client: Any,
    session_id: str,
    *,
    token: str,
    timeout_seconds: float,
    poll_seconds: float,
    label: str,
    task_backend: str,
    worker_id: str,
) -> tuple[dict[str, Any], dict[str, Any]]:
    accepted = _json_response(
        client.post(f"/api/sessions/{session_id}/ai/lane-audit", params=_token_params(token)),
        label=label,
    )
    task = _wait_task(
        client,
        _require_task_id(accepted, label=label),
        token=token,
        timeout_seconds=timeout_seconds,
        poll_seconds=poll_seconds,
        task_backend=task_backend,
        worker_id=worker_id,
    )
    result = _task_result(task, label=label)
    if not result.get("lanes"):
        raise RuntimeError(f"{label} task returned no lanes: {result}")
    restored_audits = _json_response(
        client.get(f"/api/sessions/{session_id}/ai-audits", params=_token_params(token)),
        label=f"restore {label}",
    )
    audit = restored_audits.get("ai_lane_audit")
    if not isinstance(audit, dict) or not audit.get("lanes"):
        raise RuntimeError(f"restored AI audits missing ai_lane_audit.lanes after {label}: {restored_audits}")
    if len(audit.get("lanes") or []) != len(result.get("lanes") or []):
        raise RuntimeError(f"restored AI lane audit lane count does not match {label} task result")
    return task, audit


def run_smoke(
    docx_path: Path,
    *,
    timeout_seconds: float,
    poll_seconds: float,
    apply_preview_ready: bool = False,
    audit_ai_lanes: bool = False,
    rerun_ai_lanes_after_repair: bool = False,
    task_backend: str = "inline",
    worker_id: str = "paper-worker:full-workflow-smoke",
) -> dict[str, Any]:
    _check_dependencies()
    if rerun_ai_lanes_after_repair and not audit_ai_lanes:
        raise RuntimeError("--rerun-ai-lanes-after-repair requires --audit-ai-lanes")
    if rerun_ai_lanes_after_repair and not apply_preview_ready:
        raise RuntimeError("--rerun-ai-lanes-after-repair requires --apply-preview-ready")

    backend_root = _backend_root()
    sys.path.insert(0, str(backend_root))
    os.environ["PAPER_WEB_TASK_BACKEND"] = task_backend
    os.environ.setdefault("PAPER_WEB_AI_ENABLED", "0")

    from fastapi.testclient import TestClient

    from app.main import app

    docx_path = docx_path.resolve()
    if not docx_path.exists() or docx_path.suffix.lower() != ".docx":
        raise SystemExit(f"Sample DOCX does not exist or is not .docx: {docx_path}")

    with TestClient(app) as client:
        with docx_path.open("rb") as handle:
            upload = _json_response(
                client.post(
                    "/api/documents",
                    files={
                        "file": (
                            docx_path.name,
                            handle,
                            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                        )
                    },
                ),
                label="upload document",
            )
        document_id = upload.get("document_id")
        if not document_id:
            raise RuntimeError(f"upload response missing document_id: {upload}")
        share_token = upload.get("share_token")
        if not share_token:
            raise RuntimeError(f"upload response missing share_token: {upload}")

        parse_accepted = _json_response(
            client.post(f"/api/documents/{document_id}/parse", params=_token_params(str(share_token))),
            label="parse document",
        )
        session_id = parse_accepted.get("session_id")
        if not session_id:
            raise RuntimeError(f"parse response missing session_id: {parse_accepted}")
        parse_task = _wait_task(
            client,
            _require_task_id(parse_accepted, label="parse document"),
            token=str(share_token),
            timeout_seconds=timeout_seconds,
            poll_seconds=poll_seconds,
            task_backend=task_backend,
            worker_id=worker_id,
        )

        structure = _json_response(
            client.get(f"/api/sessions/{session_id}/structure", params=_token_params(str(share_token))),
            label="get structure",
        )
        content_map = structure.get("content_map") or {}
        chapter_map = structure.get("chapter_map") or {}
        if not isinstance(content_map, dict) or not isinstance(chapter_map, dict):
            raise RuntimeError("structure response missing content_map or chapter_map objects")

        rules_accepted = _json_response(
            client.post(f"/api/sessions/{session_id}/rules/run", params=_token_params(str(share_token))),
            label="run rules",
        )
        rules_task = _wait_task(
            client,
            _require_task_id(rules_accepted, label="run rules"),
            token=str(share_token),
            timeout_seconds=timeout_seconds,
            poll_seconds=poll_seconds,
            task_backend=task_backend,
            worker_id=worker_id,
        )

        report = _json_response(
            client.get(f"/api/sessions/{session_id}/rule-report", params=_token_params(str(share_token))),
            label="get rule report",
        )
        reports = report.get("reports")
        issue_view = report.get("issue_view")
        if not isinstance(reports, list):
            raise RuntimeError("rule report response missing reports list")
        if not isinstance(issue_view, dict):
            raise RuntimeError("rule report response missing issue_view object")

        ai_lane_task: dict[str, Any] | None = None
        ai_lane_audit: dict[str, Any] | None = None
        if audit_ai_lanes:
            ai_lane_task, ai_lane_audit = _run_ai_lane_audit(
                client,
                session_id,
                token=str(share_token),
                timeout_seconds=timeout_seconds,
                poll_seconds=poll_seconds,
                label="audit AI lanes",
                task_backend=task_backend,
                worker_id=worker_id,
            )

        preview_accepted = _json_response(
            client.post(f"/api/sessions/{session_id}/fixes/preview", params=_token_params(str(share_token))),
            label="preview fixes",
        )
        preview_result = preview_accepted.get("result")
        if not isinstance(preview_result, dict):
            raise RuntimeError(f"fix preview response missing result object: {preview_accepted}")

        fix_rerun_task: dict[str, Any] | None = None
        fix_rerun_result: dict[str, Any] | None = None
        restored_post_check_plan: dict[str, Any] | None = None
        if apply_preview_ready:
            preview_summary = preview_result.get("summary") or {}
            preview_ready_count = int((preview_summary.get("status_counts") or {}).get("preview_ready") or 0)
            if preview_ready_count <= 0:
                raise RuntimeError(f"--apply-preview-ready requires at least one preview_ready fix: {preview_summary}")
            rerun_accepted = _json_response(
                client.post(
                    f"/api/sessions/{session_id}/fixes/apply-preview-and-rerun",
                    params=_token_params(str(share_token)),
                    json={"approve_all_preview_ready": True},
                ),
                label="apply preview fixes and rerun",
            )
            fix_rerun_task = _wait_task(
                client,
                _require_task_id(rerun_accepted, label="apply preview fixes and rerun"),
                token=str(share_token),
                timeout_seconds=timeout_seconds,
                poll_seconds=poll_seconds,
                task_backend=task_backend,
                worker_id=worker_id,
            )
            fix_rerun_result = _task_result(fix_rerun_task, label="apply preview fixes and rerun")
            application_summary = _application_summary(fix_rerun_result.get("application") or {})
            if int(application_summary.get("application_count") or 0) <= 0:
                raise RuntimeError(f"repair rerun did not apply any fixes: {application_summary}")
            application_plan = (fix_rerun_result.get("application") or {}).get("post_check_plan")
            if not isinstance(application_plan, dict) or not application_plan.get("status"):
                raise RuntimeError(f"repair rerun result missing application.post_check_plan: {fix_rerun_result}")
            restored_session = _json_response(
                client.get(f"/api/sessions/{session_id}", params=_token_params(str(share_token))),
                label="restore session after repair rerun",
            )
            session_plan = ((restored_session.get("session") or {}).get("fix_post_check_plan") or {})
            if session_plan != application_plan:
                raise RuntimeError(
                    "session.fix_post_check_plan does not match application.post_check_plan after repair rerun"
                )
            timeline = _json_response(
                client.get(
                    f"/api/sessions/{session_id}/tasks",
                    params={**_token_params(str(share_token)), "include_result": "true"},
                ),
                label="restore repair rerun task result",
            )
            rerun_task_id = (fix_rerun_task or {}).get("task_id")
            restored_task = next(
                (item for item in timeline.get("tasks") or [] if item.get("task_id") == rerun_task_id),
                None,
            )
            if not isinstance(restored_task, dict):
                raise RuntimeError(f"task timeline did not include repair rerun task {rerun_task_id}: {timeline}")
            restored_plan = ((restored_task.get("result") or {}).get("application") or {}).get("post_check_plan")
            if restored_plan != application_plan:
                raise RuntimeError("task timeline did not restore application.post_check_plan after repair rerun")
            restored_post_check_plan = application_plan
            generation_task = {"status": "completed"}
            validation_task = {"status": "completed"}
            generation_result = fix_rerun_result.get("generation") or {}
            validation_result = fix_rerun_result.get("validation") or {}
        else:
            generation_accepted = _json_response(
                client.post(f"/api/sessions/{session_id}/generate", params=_token_params(str(share_token)), json={}),
                label="generate document",
            )
            generation_task = _wait_task(
                client,
                _require_task_id(generation_accepted, label="generate document"),
                token=str(share_token),
                timeout_seconds=timeout_seconds,
                poll_seconds=poll_seconds,
                task_backend=task_backend,
                worker_id=worker_id,
            )
            generation_result = _task_result(generation_task, label="generate document")

            validation_accepted = _json_response(
                client.post(f"/api/sessions/{session_id}/validate", params=_token_params(str(share_token))),
                label="validate document",
            )
            validation_task = _wait_task(
                client,
                _require_task_id(validation_accepted, label="validate document"),
                token=str(share_token),
                timeout_seconds=timeout_seconds,
                poll_seconds=poll_seconds,
                task_backend=task_backend,
                worker_id=worker_id,
            )
            validation_result = _task_result(validation_task, label="validate document")

        preview = _json_response(
            client.get(f"/api/sessions/{session_id}/preview", params=_token_params(str(share_token))),
            label="get preview",
        )
        preview_payload = preview.get("result")
        if not isinstance(preview_payload, dict) or not preview_payload.get("html"):
            raise RuntimeError(f"preview response missing html payload: {preview}")
        preview_summary = preview_payload.get("summary") or {}
        if not preview_summary.get("download_ready"):
            raise RuntimeError(f"preview summary does not mark download ready: {preview_summary}")

        download = client.get(f"/api/sessions/{session_id}/download", params=_token_params(str(share_token)))
        if download.status_code >= 400:
            raise RuntimeError(f"download failed: HTTP {download.status_code}: {download.text}")
        content_type = download.headers.get("content-type", "")
        if "wordprocessingml.document" not in content_type:
            raise RuntimeError(f"download returned unexpected content-type: {content_type}")
        if not download.content:
            raise RuntimeError("download returned empty body")

        final_ai_lane_audit: dict[str, Any] | None = None
        rerun_ai_lane_task: dict[str, Any] | None = None
        rerun_ai_lane_audit: dict[str, Any] | None = None
        if ai_lane_audit is not None:
            final_restored_audits = _json_response(
                client.get(f"/api/sessions/{session_id}/ai-audits", params=_token_params(str(share_token))),
                label="restore AI audits after full workflow",
            )
            final_ai_lane_audit = final_restored_audits.get("ai_lane_audit")
            if not isinstance(final_ai_lane_audit, dict) or not final_ai_lane_audit.get("lanes"):
                raise RuntimeError(
                    f"final restored AI audits missing ai_lane_audit.lanes: {final_restored_audits}"
                )
            if len(final_ai_lane_audit.get("lanes") or []) != len(ai_lane_audit.get("lanes") or []):
                raise RuntimeError("final restored AI lane audit lane count changed after full workflow")

        if rerun_ai_lanes_after_repair:
            rerun_ai_lane_task, rerun_ai_lane_audit = _run_ai_lane_audit(
                client,
                session_id,
                token=str(share_token),
                timeout_seconds=timeout_seconds,
                poll_seconds=poll_seconds,
                label="rerun AI lanes after repair",
                task_backend=task_backend,
                worker_id=worker_id,
            )
            expected_lanes = (final_ai_lane_audit or ai_lane_audit or {}).get("lanes") or []
            if len(rerun_ai_lane_audit.get("lanes") or []) != len(expected_lanes):
                raise RuntimeError("rerun AI lane audit lane count changed after explicit post-repair rerun")

        summary = {
            "sample": str(docx_path),
            "task_backend": task_backend,
            "worker_id": worker_id if task_backend == "file" else None,
            "document_id": document_id,
            "session_id": session_id,
            "parse_task_status": parse_task.get("status"),
            "rules_task_status": rules_task.get("status"),
            "generate_task_status": generation_task.get("status"),
            "validate_task_status": validation_task.get("status"),
            "structure": {
                "content_item_count": len(content_map.get("items") or []),
                "chapter_count": len(chapter_map.get("chapters") or []),
            },
            "rule_report": {
                "report_count": len(reports),
                "issue_count": issue_view.get("issue_count"),
                "workflow_counts": issue_view.get("workflow_counts"),
            },
            "fix_preview": {
                "status": preview_result.get("status"),
                "summary": preview_result.get("summary") or {},
            },
            "generation": _generation_summary(generation_result),
            "validation": _validation_summary(validation_result),
            "preview": preview_summary,
            "download": {
                "content_type": content_type,
                "byte_count": len(download.content),
            },
        }
        if ai_lane_audit is not None:
            summary["ai_lane_task_status"] = (ai_lane_task or {}).get("status")
            summary["ai_lane_audit"] = _ai_lane_summary(ai_lane_audit)
            summary["ai_lane_final_audit"] = _ai_lane_summary(final_ai_lane_audit or {})
        if rerun_ai_lane_audit is not None:
            summary["ai_lane_rerun_task_status"] = (rerun_ai_lane_task or {}).get("status")
            summary["ai_lane_rerun_audit"] = _ai_lane_summary(rerun_ai_lane_audit)
        if fix_rerun_result is not None:
            summary["fix_rerun_task_status"] = (fix_rerun_task or {}).get("status")
            summary["fix_rerun"] = {
                "application": _application_summary(fix_rerun_result.get("application") or {}),
                "post_check_plan": _post_check_plan_summary(restored_post_check_plan or {}),
                "generation": _generation_summary(fix_rerun_result.get("generation") or {}),
                "validation": _validation_summary(fix_rerun_result.get("validation") or {}),
                "comparison": _comparison_summary(fix_rerun_result.get("comparison") or {}),
            }
        return summary


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Smoke test upload -> parse -> rules -> fix preview -> generate -> validate -> preview -> download."
    )
    parser.add_argument("--docx", type=Path, default=None, help="Sample .docx path. Defaults to first thesis under out/*/*.docx.")
    parser.add_argument("--timeout", type=float, default=240.0, help="Per-task timeout in seconds.")
    parser.add_argument("--poll", type=float, default=0.5, help="Task polling interval in seconds.")
    parser.add_argument(
        "--task-backend",
        choices=("inline", "thread", "file"),
        default=os.getenv("PAPER_WEB_TASK_BACKEND", "inline"),
        help="Task backend used by the TestClient app. Use file to exercise task_messages worker replay.",
    )
    parser.add_argument("--worker-id", default="paper-worker:full-workflow-smoke", help="Worker id used in file backend mode.")
    parser.add_argument(
        "--apply-preview-ready",
        action="store_true",
        help="Approve all DSL preview_ready fixes, then run apply -> generate -> validate -> generated-format compare.",
    )
    parser.add_argument(
        "--audit-ai-lanes",
        action="store_true",
        help="Run the session AI lane audit after rules and verify token-based audit restoration.",
    )
    parser.add_argument(
        "--rerun-ai-lanes-after-repair",
        action="store_true",
        help=(
            "Explicitly rerun AI lane audit after approved repair rerun and download. "
            "Requires --audit-ai-lanes and --apply-preview-ready."
        ),
    )
    args = parser.parse_args()
    if args.rerun_ai_lanes_after_repair and not args.audit_ai_lanes:
        parser.error("--rerun-ai-lanes-after-repair requires --audit-ai-lanes")
    if args.rerun_ai_lanes_after_repair and not args.apply_preview_ready:
        parser.error("--rerun-ai-lanes-after-repair requires --apply-preview-ready")

    summary = run_smoke(
        args.docx or _default_docx(),
        timeout_seconds=args.timeout,
        poll_seconds=args.poll,
        apply_preview_ready=args.apply_preview_ready,
        audit_ai_lanes=args.audit_ai_lanes,
        rerun_ai_lanes_after_repair=args.rerun_ai_lanes_after_repair,
        task_backend=args.task_backend,
        worker_id=args.worker_id,
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
