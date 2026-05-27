import unittest
from shutil import rmtree
from uuid import uuid4


class BackendFixesContractTests(unittest.TestCase):
    def test_get_fixes_returns_empty_queue_before_artifact_exists(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"fixes-doc-{uuid4().hex[:8]}"
        session_id = f"fixes-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "fixes.docx",
                    "sha256": "a" * 64,
                    "path": str(document_dir / "fixes.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "parsed",
                    "student": "fixes",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(session_dir / "artifacts"),
                    "parse": {"paper_structure_tree_path": "paper-structure-tree.json"},
                },
            )

            client = TestClient(app)
            response = client.get(f"/api/sessions/{session_id}/fixes", params={"token": token})

            self.assertEqual(response.status_code, 200, response.text)
            queue = response.json()["queue"]
            self.assertEqual(queue["status"], "approval_queue_missing")
            self.assertEqual(queue["queue_count"], 0)
            self.assertEqual(queue["items"], [])
            self.assertIn("approved-content-fixes.json", queue["approval_queue_path"])
            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["status"], "parsed")
            self.assertNotIn("fix_queue", saved_session)
        finally:
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_get_fixes_hydrates_latest_generated_comparison(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"fixes-doc-{uuid4().hex[:8]}"
        session_id = f"fixes-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            artifacts_dir.mkdir(parents=True, exist_ok=True)
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "fixes.docx",
                    "sha256": "b" * 64,
                    "path": str(document_dir / "fixes.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                artifacts_dir / "generated-format-comparison.json",
                {
                    "skipped_count": 0,
                    "generated_structure_issue_count": 0,
                    "new_failed_rule_count": 1,
                    "unresolved_rule_count": 0,
                    "remaining_action_queue": [{"rule_id": "reference_entries.content.cited_in_body"}],
                    "manual_resolution_plan": {
                        "schema_version": "generated-manual-resolution-plan.v1",
                        "status": "clear",
                        "manual_action_count": 0,
                        "groups": [],
                    },
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "generated_rules_unresolved",
                    "student": "fixes",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "generated_rule_comparison": {
                        "status": "generated_rules_unresolved",
                        "summary": {
                            "manual_resolution_plan": {
                                "schema_version": "generated-manual-resolution-plan.v1",
                                "status": "manual_input_required",
                                "manual_action_count": 4,
                            },
                            "remaining_action_queue": [
                                {"rule_id": "originality_commitment_signatures.images.complete"}
                            ],
                        },
                    },
                },
            )

            client = TestClient(app)
            response = client.get(f"/api/sessions/{session_id}/fixes", params={"token": token})

            self.assertEqual(response.status_code, 200, response.text)
            summary = response.json()["session"]["generated_rule_comparison"]["summary"]
            self.assertEqual(summary["manual_resolution_plan"]["status"], "clear")
            self.assertEqual(summary["manual_resolution_plan"]["manual_action_count"], 0)
            self.assertEqual(
                [item["rule_id"] for item in summary["remaining_action_queue"]],
                ["reference_entries.content.cited_in_body"],
            )
            saved_session = read_json(session_dir / "session.json")
            saved_summary = saved_session["generated_rule_comparison"]["summary"]
            self.assertEqual(saved_summary["manual_resolution_plan"]["status"], "clear")
        finally:
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
