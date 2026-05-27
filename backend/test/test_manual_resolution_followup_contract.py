import unittest
from shutil import rmtree
from uuid import uuid4


class ManualResolutionFollowupContractTests(unittest.TestCase):
    def _write_session(self, *, comparison: dict, source: dict) -> tuple[str, str, object, object]:
        from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
        from app.storage.filesystem import now_iso, write_json

        document_id = f"manual-followup-doc-{uuid4().hex[:8]}"
        session_id = f"manual-followup-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        write_json(
            document_dir / "document.json",
            {
                "document_id": document_id,
                "filename": "manual-followup.docx",
                "sha256": "8" * 64,
                "path": str(document_dir / "manual-followup.docx"),
                "created_at": now_iso(),
                "share_token": token,
            },
        )
        write_json(artifacts_dir / "generated-format-comparison.json", comparison)
        write_json(
            session_dir / "session.json",
            {
                "session_id": session_id,
                "document_id": document_id,
                "status": "generated_rules_compared",
                "student": "manual-followup",
                "created_at": now_iso(),
                "updated_at": now_iso(),
                "artifacts_dir": str(artifacts_dir),
                "manual_resolution_source": source,
                "generated_rule_comparison": {"status": "generated_rules_compared", "summary": {}},
            },
        )
        return session_id, token, document_dir, session_dir

    def test_session_endpoint_reports_manual_resolution_followup_clearance(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.main import app
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        source_session_id = f"manual-source-session-{uuid4().hex[:8]}"
        session_id = token = None
        document_dir = session_dir = None
        try:
            session_id, token, document_dir, session_dir = self._write_session(
                comparison={
                    "skipped_count": 0,
                    "generated_structure_issue_count": 0,
                    "new_failed_rule_count": 0,
                    "unresolved_rule_count": 0,
                    "manual_resolution_plan": {"status": "clear", "manual_action_count": 0, "groups": []},
                },
                source={
                    "schema_version": "source-docx-remediation.v1",
                    "source_session_id": source_session_id,
                    "manual_action_count": 3,
                    "groups": [
                        {
                            "resolution_type": "manual_abstract_rewrite",
                            "action_count": 1,
                            "rule_ids": ["abstract_en.content.keywords_in_abstract"],
                            "post_checks": ["rerun_same_format_rule"],
                        },
                        {
                            "resolution_type": "signature_asset_import",
                            "action_count": 2,
                            "rule_ids": ["signature.images.complete"],
                            "post_checks": ["asset_present_after_manual_fix"],
                        },
                    ],
                },
            )

            response = TestClient(app).get(f"/api/sessions/{session_id}", params={"token": token})

            self.assertEqual(response.status_code, 200, response.text)
            session = response.json()["session"]
            self.assertEqual(session["manual_resolution_source"]["groups"][0]["rule_ids"], ["abstract_en.content.keywords_in_abstract"])
            followup = session["manual_resolution_followup"]
            self.assertEqual(followup["status"], "clear")
            self.assertEqual(followup["source_session_id"], source_session_id)
            self.assertEqual(
                followup["cleared_source_rule_ids"],
                ["abstract_en.content.keywords_in_abstract", "signature.images.complete"],
            )
            self.assertEqual(followup["remaining_source_rule_ids"], [])
            self.assertEqual(followup["post_checks"], ["asset_present_after_manual_fix", "rerun_same_format_rule"])
        finally:
            if document_dir:
                rmtree(document_dir, ignore_errors=True)
            if session_dir:
                rmtree(session_dir, ignore_errors=True)

    def test_session_endpoint_reports_manual_resolution_followup_remaining_rules(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.main import app
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        session_id = token = None
        document_dir = session_dir = None
        try:
            session_id, token, document_dir, session_dir = self._write_session(
                comparison={
                    "skipped_count": 0,
                    "generated_structure_issue_count": 0,
                    "new_failed_rule_count": 0,
                    "unresolved_rule_count": 1,
                    "remaining_action_queue": [{"status": "unresolved", "rule_id": "signature.images.complete"}],
                    "manual_resolution_plan": {
                        "status": "manual_input_required",
                        "manual_action_count": 1,
                        "groups": [{"resolution_type": "signature_asset_import", "action_count": 1, "rule_ids": ["signature.images.complete"]}],
                    },
                },
                source={
                    "schema_version": "source-docx-remediation.v1",
                    "source_session_id": "source-session",
                    "manual_action_count": 2,
                    "groups": [
                        {
                            "resolution_type": "signature_asset_import",
                            "action_count": 2,
                            "rule_ids": ["signature.images.complete", "abstract_en.content.keywords_in_abstract"],
                            "post_checks": ["asset_present_after_manual_fix"],
                        }
                    ],
                },
            )

            response = TestClient(app).get(f"/api/sessions/{session_id}", params={"token": token})

            self.assertEqual(response.status_code, 200, response.text)
            followup = response.json()["session"]["manual_resolution_followup"]
            self.assertEqual(followup["status"], "manual_actions_remaining")
            self.assertEqual(followup["remaining_source_rule_ids"], ["signature.images.complete"])
            self.assertEqual(followup["cleared_source_rule_ids"], ["abstract_en.content.keywords_in_abstract"])
        finally:
            if document_dir:
                rmtree(document_dir, ignore_errors=True)
            if session_dir:
                rmtree(session_dir, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
