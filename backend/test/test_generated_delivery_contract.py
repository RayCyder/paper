import unittest
from shutil import rmtree
from uuid import uuid4


class GeneratedDeliveryContractTests(unittest.TestCase):
    def test_generated_delivery_warns_for_all_comparison_risks(self) -> None:
        try:
            from app.services.generated_delivery import generated_delivery_status
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        manual_warning_session = {
            "status": "generated_rules_unresolved",
            "generated_rule_comparison": {
                "status": "generated_rules_unresolved",
                "summary": {
                    "generated_structure_issue_count": 0,
                    "new_failed_rule_count": 0,
                    "unresolved_rule_count": 1,
                    "manual_resolution_plan": {
                        "status": "manual_input_required",
                        "manual_action_count": 1,
                    },
                },
            },
        }
        new_failure_session = {
            "status": "generated_rules_new_failures",
            "generated_rule_comparison": {
                "status": "generated_rules_new_failures",
                "summary": {
                    "generated_structure_issue_count": 0,
                    "new_failed_rule_count": 1,
                    "unresolved_rule_count": 0,
                    "manual_resolution_plan": {"status": "clear", "manual_action_count": 0},
                },
            },
        }

        warning_status = generated_delivery_status(manual_warning_session, has_generated_docx=True)
        self.assertTrue(warning_status["ready"])
        self.assertEqual(warning_status["reason"], "ready_with_warnings")
        self.assertEqual(warning_status["blocking_count"], 0)
        self.assertEqual(warning_status["warning_count"], 1)

        blocking_status = generated_delivery_status(new_failure_session, has_generated_docx=True)
        self.assertTrue(blocking_status["ready"])
        self.assertEqual(blocking_status["reason"], "ready_with_warnings")
        self.assertEqual(blocking_status["blocking_count"], 0)
        self.assertEqual(blocking_status["warning_count"], 1)

        missing_comparison_status = generated_delivery_status({"status": "generated"}, has_generated_docx=True)
        self.assertTrue(missing_comparison_status["ready"])
        self.assertEqual(missing_comparison_status["reason"], "ready_with_warnings")
        self.assertEqual(missing_comparison_status["blocking_count"], 0)
        self.assertEqual(missing_comparison_status["warning_count"], 1)

    def test_preview_and_download_warn_when_comparison_has_manual_actions(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"delivery-risk-doc-{uuid4().hex[:8]}"
        session_id = f"delivery-risk-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        student_dir = artifacts_dir / "student"
        tree_path = artifacts_dir / "paper-structure-tree.json"
        generated_docx = student_dir / "generated-template.docx"
        generated_batch = artifacts_dir / "generated-docx-batch.json"
        comparison_path = artifacts_dir / "generated-format-comparison.json"

        try:
            generated_docx.parent.mkdir(parents=True, exist_ok=True)
            generated_docx.write_bytes(b"fake generated docx bytes")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "delivery-risk.docx",
                    "sha256": "1" * 64,
                    "path": str(document_dir / "delivery-risk.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                tree_path,
                {
                    "student": "delivery-risk",
                    "root": {
                        "type": "document",
                        "children": [
                            {
                                "id": "body",
                                "type": "body",
                                "children": [
                                    {
                                        "id": "p1",
                                        "type": "paragraph",
                                        "role": "body",
                                        "text": "预览内容",
                                        "range": {"start_block": 1, "end_block": 1},
                                        "children": [],
                                    }
                                ],
                            }
                        ],
                    },
                },
            )
            write_json(
                generated_batch,
                {
                    "status": "generated",
                    "results": [{"student": "delivery-risk", "generated_docx_path": str(generated_docx)}],
                },
            )
            write_json(
                comparison_path,
                {
                    "generated_structure_issue_count": 0,
                    "new_failed_rule_count": 0,
                    "unresolved_rule_count": 1,
                    "remaining_action_queue": [
                        {
                            "status": "unresolved",
                            "rule_id": "originality_commitment_signatures.complete",
                        }
                    ],
                    "results": [],
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "generated_rules_unresolved",
                    "student": "delivery-risk",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"paper_structure_tree_path": str(tree_path)},
                    "generation": {"status": "generated", "generated_docx_batch_path": str(generated_batch)},
                    "generated_rule_comparison": {
                        "status": "generated_rules_compared",
                        "summary": {},
                    },
                },
            )

            client = TestClient(app)
            preview = client.get(f"/api/sessions/{session_id}/preview", params={"token": token})
            self.assertEqual(preview.status_code, 200, preview.text)
            summary = preview.json()["result"]["summary"]
            self.assertEqual(summary["item_count"], 1)
            self.assertEqual(summary["preview_item_count"], 1)
            self.assertTrue(summary["download_ready"])
            self.assertEqual(summary["download_block_reason"], "ready_with_warnings")
            self.assertEqual(summary["generated_comparison_status"], "generated_rules_unresolved")
            self.assertEqual(summary["generated_comparison_blocking_count"], 0)
            self.assertEqual(summary["generated_comparison_warning_count"], 1)
            saved_session = read_json(session_dir / "session.json")
            saved_comparison = saved_session["generated_rule_comparison"]
            self.assertEqual(saved_session["status"], "generated_rules_unresolved")
            self.assertEqual(saved_comparison["status"], "generated_rules_unresolved")
            self.assertEqual(saved_comparison["comparison_path"], str(comparison_path))
            self.assertEqual(saved_comparison["summary"]["unresolved_rule_count"], 1)

            download = client.get(f"/api/sessions/{session_id}/download", params={"token": token})
            self.assertEqual(download.status_code, 200, download.text)
            self.assertEqual(download.content, b"fake generated docx bytes")
        finally:
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_preview_and_download_warn_when_structure_comparison_fails(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"delivery-block-doc-{uuid4().hex[:8]}"
        session_id = f"delivery-block-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        student_dir = artifacts_dir / "student"
        tree_path = artifacts_dir / "paper-structure-tree.json"
        generated_docx = student_dir / "generated-template.docx"
        generated_batch = artifacts_dir / "generated-docx-batch.json"
        comparison_path = artifacts_dir / "generated-format-comparison.json"

        try:
            generated_docx.parent.mkdir(parents=True, exist_ok=True)
            generated_docx.write_bytes(b"fake generated docx bytes")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "delivery-block.docx",
                    "sha256": "2" * 64,
                    "path": str(document_dir / "delivery-block.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(tree_path, {"student": "delivery-block", "root": {"type": "document", "children": []}})
            write_json(
                generated_batch,
                {
                    "status": "generated",
                    "results": [{"student": "delivery-block", "generated_docx_path": str(generated_docx)}],
                },
            )
            write_json(
                comparison_path,
                {
                    "generated_structure_issue_count": 1,
                    "new_failed_rule_count": 0,
                    "unresolved_rule_count": 0,
                    "remaining_action_queue": [],
                    "results": [],
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "generated_structure_mismatch",
                    "student": "delivery-block",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"paper_structure_tree_path": str(tree_path)},
                    "generation": {"status": "generated", "generated_docx_batch_path": str(generated_batch)},
                    "generated_rule_comparison": {
                        "status": "generated_rules_compared",
                        "summary": {},
                    },
                },
            )

            client = TestClient(app)
            preview = client.get(f"/api/sessions/{session_id}/preview", params={"token": token})
            self.assertEqual(preview.status_code, 200, preview.text)
            summary = preview.json()["result"]["summary"]
            self.assertTrue(summary["download_ready"])
            self.assertEqual(summary["download_block_reason"], "ready_with_warnings")
            self.assertEqual(summary["generated_comparison_blocking_count"], 0)
            self.assertEqual(summary["generated_comparison_warning_count"], 1)

            download = client.get(f"/api/sessions/{session_id}/download", params={"token": token})
            self.assertEqual(download.status_code, 200, download.text)
            self.assertEqual(download.content, b"fake generated docx bytes")
        finally:
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_download_blocks_when_comparison_is_clear_but_generated_docx_is_missing(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"delivery-missing-doc-{uuid4().hex[:8]}"
        session_id = f"delivery-missing-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        student_dir = artifacts_dir / "student"
        tree_path = artifacts_dir / "paper-structure-tree.json"
        missing_docx = student_dir / "generated-template.docx"
        generated_batch = artifacts_dir / "generated-docx-batch.json"

        try:
            student_dir.mkdir(parents=True, exist_ok=True)
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "delivery-missing.docx",
                    "sha256": "3" * 64,
                    "path": str(document_dir / "delivery-missing.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                tree_path,
                {
                    "student": "delivery-missing",
                    "root": {
                        "type": "document",
                        "children": [
                            {
                                "id": "p1",
                                "type": "paragraph",
                                "role": "body",
                                "text": "预览内容",
                                "range": {"start_block": 1, "end_block": 1},
                                "children": [],
                            }
                        ],
                    },
                },
            )
            write_json(
                generated_batch,
                {
                    "status": "generated",
                    "results": [{"student": "delivery-missing", "generated_docx_path": str(missing_docx)}],
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "generated_rules_compared",
                    "student": "delivery-missing",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"paper_structure_tree_path": str(tree_path)},
                    "generation": {"status": "generated", "generated_docx_batch_path": str(generated_batch)},
                    "generated_rule_comparison": {
                        "status": "generated_rules_compared",
                        "summary": {
                            "generated_structure_issue_count": 0,
                            "new_failed_rule_count": 0,
                            "unresolved_rule_count": 0,
                        },
                    },
                },
            )

            client = TestClient(app)
            preview = client.get(f"/api/sessions/{session_id}/preview", params={"token": token})
            self.assertEqual(preview.status_code, 200, preview.text)
            summary = preview.json()["result"]["summary"]
            self.assertFalse(summary["download_ready"])
            self.assertEqual(summary["download_block_reason"], "generated_docx_missing")

            download = client.get(f"/api/sessions/{session_id}/download", params={"token": token})
            self.assertEqual(download.status_code, 409, download.text)
            detail = download.json()["detail"]
            self.assertEqual(detail["code"], "generated_docx_missing")
            self.assertEqual(detail["reason"], "generated_docx_missing")
        finally:
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_preview_and_download_stale_document_link_hides_storage_filenames(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"delivery-stale-doc-{uuid4().hex[:8]}"
        session_id = f"delivery-stale-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"

        try:
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "generated_rules_compared",
                    "student": "delivery-stale",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {},
                    "generation": {},
                    "generated_rule_comparison": {
                        "status": "generated_rules_compared",
                        "summary": {
                            "generated_structure_issue_count": 0,
                            "new_failed_rule_count": 0,
                            "unresolved_rule_count": 0,
                        },
                    },
                },
            )

            client = TestClient(app)
            for endpoint in ("preview", "download"):
                response = client.get(f"/api/sessions/{session_id}/{endpoint}", params={"token": token})
                self.assertEqual(response.status_code, 404, response.text)
                detail = response.json()["detail"]
                self.assertEqual(detail, "session not found or expired")
                self.assertNotIn("artifact not found", detail)
                self.assertNotIn("document.json", detail)
        finally:
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
