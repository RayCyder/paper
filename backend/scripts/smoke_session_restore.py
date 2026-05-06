#!/usr/bin/env python3
from __future__ import annotations

import json
import sys
from pathlib import Path
from shutil import rmtree
from uuid import uuid4


REQUIRED_MODULES = {
    "fastapi": "fastapi",
    "starlette": "starlette",
}


def _backend_root() -> Path:
    return Path(__file__).resolve().parents[1]


def _check_dependencies() -> None:
    missing: list[str] = []
    for module_name, package_name in REQUIRED_MODULES.items():
        try:
            __import__(module_name)
        except Exception as exc:
            missing.append(f"{package_name} ({module_name}: {exc.__class__.__name__}: {exc})")
    if missing:
        print("Missing dependencies required for FastAPI session restore smoke:", file=sys.stderr)
        for item in missing:
            print(f"- {item}", file=sys.stderr)
        raise SystemExit(2)


def _json_response(response, *, label: str) -> dict:
    if response.status_code >= 400:
        raise RuntimeError(f"{label} failed: HTTP {response.status_code}: {response.text}")
    payload = response.json()
    if not isinstance(payload, dict):
        raise RuntimeError(f"{label} returned non-object JSON: {payload!r}")
    return payload


def _expect_forbidden(response, *, label: str) -> None:
    if response.status_code != 403:
        raise RuntimeError(f"{label} should be 403, got {response.status_code}: {response.text}")


def run_smoke() -> dict:
    _check_dependencies()
    sys.path.insert(0, str(_backend_root()))

    from fastapi.testclient import TestClient

    from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
    from app.main import app
    from app.services.tasks import complete_task, create_task
    from app.storage.filesystem import now_iso, read_json, write_json

    document_id = f"restore-doc-{uuid4().hex[:8]}"
    session_id = f"restore-session-{uuid4().hex[:8]}"
    token = uuid4().hex
    document_dir = DOCUMENTS_DIR / document_id
    session_dir = SESSIONS_DIR / session_id
    artifacts_dir = session_dir / "artifacts"
    evidence_path = artifacts_dir / "ai-evidence-audit.json"
    lane_path = artifacts_dir / "ai-lane-audit.json"
    evidence_md_path = artifacts_dir / "ai-evidence-audit.md"
    lane_md_path = artifacts_dir / "ai-lane-audit.md"
    post_check_plan = {
        "status": "ready",
        "student_count": 1,
        "rule_checks": ["table_caption.sequence"],
        "audit_checks": ["generated-format-comparison", "ai-repair-rerun-audit"],
        "students": [
            {
                "student": "restore-student",
                "preview_ids": ["preview-001"],
                "format_rule_ids": ["table_caption.sequence"],
                "post_checks": ["table_caption.sequence", "generated-format-comparison"],
            }
        ],
    }

    try:
        write_json(
            document_dir / "document.json",
            {
                "document_id": document_id,
                "filename": "restore.docx",
                "sha256": "5" * 64,
                "path": str(document_dir / "restore.docx"),
                "created_at": now_iso(),
                "share_token": token,
            },
        )
        write_json(
            evidence_path,
            {
                "overall_status": "ready",
                "summary": {"task_count": 1, "blocked_count": 0},
                "tasks": [{"task_id": "semantic-001", "readiness": "ready"}],
            },
        )
        evidence_md_path.write_text("# AI Evidence Audit\n", encoding="utf-8")
        write_json(
            lane_path,
            {
                "overall_status": "ai_governed",
                "summary": {"lane_count": 2, "blocked_count": 0},
                "lanes": [
                    {"lane": "format_rule_judgement", "state": "ai_governed"},
                    {"lane": "template_content_repair", "state": "requires_user_approval"},
                ],
            },
        )
        lane_md_path.write_text("# AI Lane Audit\n", encoding="utf-8")
        write_json(
            session_dir / "session.json",
            {
                "session_id": session_id,
                "document_id": document_id,
                "status": "generated_rules_ready",
                "student": "restore-student",
                "created_at": now_iso(),
                "updated_at": now_iso(),
                "artifacts_dir": str(artifacts_dir),
                "parse": {},
                "fix_post_check_plan": post_check_plan,
                "ai_evidence_audit": {
                    "audit_path": str(evidence_path),
                    "audit_markdown_path": str(evidence_md_path),
                    "summary": {"task_count": 1, "blocked_count": 0},
                },
                "ai_lane_audit": {
                    "audit_path": str(lane_path),
                    "audit_markdown_path": str(lane_md_path),
                    "summary": {"lane_count": 2, "blocked_count": 0},
                },
            },
        )
        task = create_task(
            "apply_preview_fixes_and_rerun",
            context={"document_id": document_id, "paper_id": document_id, "session_id": session_id},
            phase="apply_preview_fixes_and_rerun",
        )
        complete_task(
            task["task_id"],
            {
                "application": {
                    "status": "fix_plan_applied",
                    "post_check_plan": post_check_plan,
                },
                "generation": {"status": "generated"},
                "validation": {"status": "validated"},
                "comparison": {"status": "generated_rules_ready"},
            },
        )

        client = TestClient(app)
        _expect_forbidden(client.get(f"/api/sessions/{session_id}"), label="session without token")
        _expect_forbidden(client.get(f"/api/sessions/{session_id}/tasks"), label="timeline without token")
        _expect_forbidden(client.get(f"/api/sessions/{session_id}/ai-audits"), label="AI audits without token")

        session_payload = _json_response(
            client.get(f"/api/sessions/{session_id}", params={"token": token}),
            label="restore session",
        )
        restored_session = session_payload.get("session") or {}
        if restored_session.get("fix_post_check_plan") != post_check_plan:
            raise RuntimeError("restored session missing fix_post_check_plan")

        timeline = _json_response(
            client.get(f"/api/sessions/{session_id}/tasks", params={"token": token}),
            label="restore task timeline",
        )
        task_summary = (timeline.get("tasks") or [{}])[0]
        if task_summary.get("has_result") is not True or "result" in task_summary:
            raise RuntimeError(f"timeline summary should hide result but expose has_result: {task_summary}")

        timeline_with_result = _json_response(
            client.get(
                f"/api/sessions/{session_id}/tasks",
                params={"token": token, "include_result": "true"},
            ),
            label="restore task timeline with result",
        )
        restored_task = (timeline_with_result.get("tasks") or [{}])[0]
        restored_plan = ((restored_task.get("result") or {}).get("application") or {}).get("post_check_plan")
        if restored_plan != post_check_plan:
            raise RuntimeError("task timeline did not restore application.post_check_plan")

        audits = _json_response(
            client.get(f"/api/sessions/{session_id}/ai-audits", params={"token": token}),
            label="restore AI audits",
        )
        evidence = audits.get("ai_evidence_audit") or {}
        lane = audits.get("ai_lane_audit") or {}
        if evidence.get("status") != "ready":
            raise RuntimeError(f"unexpected AI evidence status: {evidence}")
        if lane.get("status") != "ai_governed" or len(lane.get("lanes") or []) != 2:
            raise RuntimeError(f"unexpected AI lane audit payload: {lane}")

        return {
            "document_id": document_id,
            "session_id": session_id,
            "share_token_required": True,
            "task_id": task["task_id"],
            "session_status": restored_session.get("status"),
            "post_check_plan_status": post_check_plan["status"],
            "task_timeline": {
                "task_count": len(timeline.get("tasks") or []),
                "default_hides_result": "result" not in task_summary,
                "include_result_restores_post_check_plan": restored_plan == post_check_plan,
            },
            "ai_audits": {
                "evidence_status": evidence.get("status"),
                "lane_status": lane.get("status"),
                "lane_count": len(lane.get("lanes") or []),
            },
        }
    finally:
        for task_path in TASKS_DIR.glob("*.json"):
            try:
                payload = read_json(task_path)
            except Exception:
                continue
            if (payload.get("context") or {}).get("session_id") == session_id:
                task_path.unlink(missing_ok=True)
        rmtree(document_dir, ignore_errors=True)
        rmtree(session_dir, ignore_errors=True)


def main() -> int:
    print(json.dumps(run_smoke(), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
