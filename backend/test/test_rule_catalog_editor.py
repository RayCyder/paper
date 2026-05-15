import copy
import json
import tempfile
import unittest
from pathlib import Path
from uuid import uuid4


class RuleCatalogEditorTests(unittest.TestCase):
    def test_rule_detail_endpoint_returns_full_rule(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.main import app
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        client = TestClient(app)
        response = client.get("/api/rules/catalog/abstract_zh_body.style.latin_font_times_new_roman")
        self.assertEqual(response.status_code, 200, response.text)

        payload = response.json()
        self.assertEqual(payload["rule_id"], "abstract_zh_body.style.latin_font_times_new_roman")
        self.assertEqual(payload["rule"]["node_id"], "abstract_zh_body")
        self.assertEqual(payload["rule"]["check_method"]["type"], "latin_run_font")
        self.assertEqual(payload["rule_validation_issues"], [])

    def test_update_rule_endpoint_writes_only_valid_contract(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import rules
            from app.main import app
            from paper_formater import PaperFormatterService
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        with tempfile.TemporaryDirectory() as tmp:
            docs_dir = self._copy_rule_docs(Path(tmp))
            original_service = rules.formatter_service
            rules.formatter_service = PaperFormatterService(docs_dir=docs_dir)
            try:
                client = TestClient(app)
                detail = client.get("/api/rules/catalog/abstract_zh_body.style.latin_font_times_new_roman").json()
                updated_rule = copy.deepcopy(detail["rule"])
                updated_rule["notes"] = list(updated_rule.get("notes") or []) + ["Backend editor test note."]

                response = client.put(
                    "/api/rules/catalog/abstract_zh_body.style.latin_font_times_new_roman",
                    json={"rule": updated_rule},
                )
                self.assertEqual(response.status_code, 200, response.text)
                payload = response.json()
                self.assertTrue(payload["updated"])
                self.assertTrue(payload["validation"]["valid"])

                stored = json.loads((docs_dir / "format-rule-definition.json").read_text(encoding="utf-8"))
                stored_rule = next(
                    item
                    for item in stored["minimal_rule_set_seed"]
                    if item["id"] == "abstract_zh_body.style.latin_font_times_new_roman"
                )
                self.assertIn("Backend editor test note.", stored_rule["notes"])

                invalid_rule = copy.deepcopy(updated_rule)
                invalid_rule.pop("selector", None)
                invalid = client.put(
                    "/api/rules/catalog/abstract_zh_body.style.latin_font_times_new_roman",
                    json={"rule": invalid_rule},
                )
                self.assertEqual(invalid.status_code, 422, invalid.text)
                after_invalid = json.loads((docs_dir / "format-rule-definition.json").read_text(encoding="utf-8"))
                self.assertEqual(after_invalid, stored)
            finally:
                rules.formatter_service = original_service

    def test_draft_create_and_session_rule_test_endpoints(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import rules
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
            from paper_formater import PaperFormatterService
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        with tempfile.TemporaryDirectory() as tmp:
            docs_dir = self._copy_rule_docs(Path(tmp))
            original_service = rules.formatter_service
            rules.formatter_service = PaperFormatterService(docs_dir=docs_dir)
            document_id = f"rule-editor-doc-{uuid4().hex[:8]}"
            session_id = f"rule-editor-session-{uuid4().hex[:8]}"
            token = uuid4().hex
            document_dir = DOCUMENTS_DIR / document_id
            session_dir = SESSIONS_DIR / session_id
            artifacts_dir = session_dir / "artifacts"
            tree_path = artifacts_dir / "paper-structure-tree.json"
            try:
                write_json(
                    document_dir / "document.json",
                    {
                        "document_id": document_id,
                        "filename": "rule-editor.docx",
                        "sha256": "4" * 64,
                        "path": str(document_dir / "rule-editor.docx"),
                        "created_at": now_iso(),
                        "share_token": token,
                    },
                )
                write_json(
                    tree_path,
                    {
                        "schema_version": "paper-structure-tree.v1",
                        "student": "rule-editor",
                        "root": {
                            "type": "document",
                            "id": "doc-root",
                            "children": [
                                {
                                    "type": "body",
                                    "id": "body",
                                    "children": [
                                        {
                                            "type": "chapter",
                                            "id": "ch-1",
                                            "number": "1",
                                            "text": "正文",
                                            "children": [
                                                {
                                                    "type": "section",
                                                    "id": "sec-1",
                                                    "number": "1",
                                                    "text": "绪论",
                                                    "children": [
                                                        {
                                                            "type": "paragraph",
                                                            "id": "p-1",
                                                            "range": {"start_block": 1, "end_block": 1},
                                                            "source_refs": [
                                                                {
                                                                    "type": "paragraph_unit",
                                                                    "text": "规则测试正文。",
                                                                    "block_index": 1,
                                                                    "role": "section_body",
                                                                    "owner": "section:sec-1",
                                                                }
                                                            ],
                                                        }
                                                    ],
                                                }
                                            ],
                                        }
                                    ],
                                }
                            ],
                        },
                    },
                )
                write_json(
                    session_dir / "session.json",
                    {
                        "session_id": session_id,
                        "document_id": document_id,
                        "status": "parse_done",
                        "student": "rule-editor",
                        "created_at": now_iso(),
                        "updated_at": now_iso(),
                        "artifacts_dir": str(artifacts_dir),
                        "parse": {
                            "paper_structure_tree_path": str(tree_path),
                        },
                    },
                )

                client = TestClient(app)
                draft_response = client.post("/api/rules/draft", json={"description": "正文段落不能为空"})
                self.assertEqual(draft_response.status_code, 200, draft_response.text)
                draft = draft_response.json()
                self.assertTrue(draft["validation"]["valid"])

                dataset_response = client.get("/api/rules/test-datasets")
                self.assertEqual(dataset_response.status_code, 200, dataset_response.text)
                datasets = dataset_response.json()
                self.assertGreaterEqual(datasets["dataset_count"], 1)

                dataset_test_response = client.post(
                    "/api/rules/test",
                    json={"rule": draft["rule"], "dataset_id": "section_body_non_empty_pass"},
                )
                self.assertEqual(dataset_test_response.status_code, 200, dataset_test_response.text)
                dataset_test = dataset_test_response.json()
                self.assertEqual(dataset_test["status"], "tested")
                self.assertEqual(dataset_test["dataset"]["dataset_id"], "section_body_non_empty_pass")

                test_response = client.post(
                    f"/api/sessions/{session_id}/rules/test",
                    params={"token": token},
                    json={"rule": draft["rule"]},
                )
                self.assertEqual(test_response.status_code, 200, test_response.text)
                tested = test_response.json()
                self.assertEqual(tested["status"], "tested")
                self.assertEqual(tested["summary"]["rule_count"], 1)

                create_response = client.post("/api/rules/catalog", json={"rule": draft["rule"]})
                self.assertEqual(create_response.status_code, 200, create_response.text)
                self.assertTrue(create_response.json()["created"])
            finally:
                rules.formatter_service = original_service

    def test_session_rule_test_can_use_structure_tree_without_content_chapter_maps(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import rules
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
            from paper_formater import PaperFormatterService
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        with tempfile.TemporaryDirectory() as tmp:
            docs_dir = self._copy_rule_docs(Path(tmp))
            original_service = rules.formatter_service
            rules.formatter_service = PaperFormatterService(docs_dir=docs_dir)
            document_id = f"tree-rule-editor-doc-{uuid4().hex[:8]}"
            session_id = f"tree-rule-editor-session-{uuid4().hex[:8]}"
            token = uuid4().hex
            document_dir = DOCUMENTS_DIR / document_id
            session_dir = SESSIONS_DIR / session_id
            artifacts_dir = session_dir / "artifacts"
            tree_path = artifacts_dir / "paper-structure-tree.json"
            try:
                write_json(
                    document_dir / "document.json",
                    {
                        "document_id": document_id,
                        "filename": "rule-editor.docx",
                        "sha256": "4" * 64,
                        "path": str(document_dir / "rule-editor.docx"),
                        "created_at": now_iso(),
                        "share_token": token,
                    },
                )
                write_json(
                    tree_path,
                    {
                        "schema_version": "paper-structure-tree.v1",
                        "student": "rule-editor-tree",
                        "thesis_file": "rule-editor.docx",
                        "root": {
                            "type": "document",
                            "id": "doc-root",
                            "children": [
                                {
                                    "type": "body",
                                    "id": "body",
                                    "children": [
                                        {
                                            "type": "chapter",
                                            "id": "ch-1",
                                            "number": "1",
                                            "text": "正文",
                                            "children": [
                                                {
                                                    "type": "section",
                                                    "id": "sec-1",
                                                    "number": "1",
                                                    "text": "绪论",
                                                    "children": [
                                                        {
                                                            "type": "paragraph",
                                                            "id": "p-1",
                                                            "range": {"start_block": 1, "end_block": 1},
                                                            "source_refs": [
                                                                {
                                                                    "type": "paragraph_unit",
                                                                    "text": "规则验证段落。",
                                                                    "block_index": 1,
                                                                    "role": "section_body",
                                                                    "owner": "section:sec-1",
                                                                }
                                                            ],
                                                        }
                                                    ],
                                                }
                                            ],
                                        }
                                    ],
                                }
                            ],
                        },
                    },
                )
                write_json(
                    session_dir / "session.json",
                    {
                        "session_id": session_id,
                        "document_id": document_id,
                        "status": "parse_done",
                        "student": "rule-editor-tree",
                        "created_at": now_iso(),
                        "updated_at": now_iso(),
                        "artifacts_dir": str(artifacts_dir),
                        "parse": {
                            "paper_structure_tree_path": str(tree_path),
                        },
                    },
                )

                client = TestClient(app)
                draft_response = client.post("/api/rules/draft", json={"description": "正文段落不能为空"})
                self.assertEqual(draft_response.status_code, 200, draft_response.text)
                draft = draft_response.json()
                self.assertTrue(draft["validation"]["valid"])

                test_response = client.post(
                    f"/api/sessions/{session_id}/rules/test",
                    params={"token": token},
                    json={"rule": draft["rule"]},
                )
                self.assertEqual(test_response.status_code, 200, test_response.text)
                tested = test_response.json()
                self.assertEqual(tested["status"], "tested")
                self.assertGreaterEqual(tested["summary"]["rule_count"], 1)
            finally:
                rules.formatter_service = original_service

    def _copy_rule_docs(self, tmp_path: Path) -> Path:
        docs_dir = tmp_path / "docs"
        docs_dir.mkdir()
        source_docs = Path(__file__).resolve().parents[2].parent / "paper-formater" / "docs"
        for name in ("format-rule-definition.json", "format-rule-descriptions.json"):
            (docs_dir / name).write_text((source_docs / name).read_text(encoding="utf-8"), encoding="utf-8")
        return docs_dir


if __name__ == "__main__":
    unittest.main()
