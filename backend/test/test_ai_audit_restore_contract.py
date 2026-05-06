import unittest
from shutil import rmtree
from uuid import uuid4


class BackendAiAuditRestoreContractTests(unittest.TestCase):
    def test_session_ai_audits_require_token_and_restore_engine_artifacts(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"ai-audit-doc-{uuid4().hex[:8]}"
        session_id = f"ai-audit-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        evidence_path = artifacts_dir / "ai-evidence-audit.json"
        evidence_md_path = artifacts_dir / "ai-evidence-audit.md"
        lane_path = artifacts_dir / "ai-lane-audit.json"
        lane_md_path = artifacts_dir / "ai-lane-audit.md"

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "ai-audit.docx",
                    "sha256": "3" * 64,
                    "path": str(document_dir / "ai-audit.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                evidence_path,
                {
                    "overall_status": "ready",
                    "summary": {"task_count": 2, "blocked_count": 0},
                    "tasks": [{"task_id": "semantic-001"}],
                },
            )
            evidence_md_path.write_text("# AI Evidence Packet 质量审计\n", encoding="utf-8")
            write_json(
                lane_path,
                {
                    "overall_status": "ai_governed",
                    "summary": {"lane_count": 3, "blocked_count": 0},
                    "lanes": [
                        {"lane": "structure_review", "state": "deterministic"},
                        {"lane": "format_rule_judgement", "state": "ai_governed"},
                    ],
                },
            )
            lane_md_path.write_text("# AI 能力分层审计\n", encoding="utf-8")
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "ai_lane_audit_ready",
                    "student": "ai-audit",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {},
                    "ai_evidence_audit": {
                        "audit_path": str(evidence_path),
                        "audit_markdown_path": str(evidence_md_path),
                        "summary": {"task_count": 2, "blocked_count": 0},
                    },
                    "ai_lane_audit": {
                        "audit_path": str(lane_path),
                        "audit_markdown_path": str(lane_md_path),
                        "summary": {"lane_count": 3, "blocked_count": 0},
                    },
                },
            )

            client = TestClient(app)
            denied = client.get(f"/api/sessions/{session_id}/ai-audits")
            self.assertEqual(denied.status_code, 403, denied.text)

            response = client.get(f"/api/sessions/{session_id}/ai-audits", params={"token": token})
            self.assertEqual(response.status_code, 200, response.text)
            payload = response.json()
            self.assertEqual(payload["session"]["session_id"], session_id)

            evidence = payload["ai_evidence_audit"]
            self.assertEqual(evidence["status"], "ready")
            self.assertEqual(evidence["summary"]["task_count"], 2)
            self.assertEqual(evidence["report"]["tasks"][0]["task_id"], "semantic-001")
            self.assertEqual(evidence["audit_markdown_path"], str(evidence_md_path))

            lane = payload["ai_lane_audit"]
            self.assertEqual(lane["status"], "ai_governed")
            self.assertEqual(lane["summary"]["lane_count"], 3)
            self.assertEqual(len(lane["lanes"]), 2)
            self.assertEqual(lane["report"]["lanes"][1]["state"], "ai_governed")
            self.assertEqual(lane["audit_markdown_path"], str(lane_md_path))
        finally:
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
