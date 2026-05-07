import copy
import json
import tempfile
import unittest
from pathlib import Path


class RuleCatalogEditorTests(unittest.TestCase):
    def test_rule_detail_endpoint_returns_full_rule(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.main import app
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        client = TestClient(app)
        response = client.get("/api/rules/catalog/abstract_zh_body.style.latin_font_template_derived")
        self.assertEqual(response.status_code, 200, response.text)

        payload = response.json()
        self.assertEqual(payload["rule_id"], "abstract_zh_body.style.latin_font_template_derived")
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
                detail = client.get("/api/rules/catalog/abstract_zh_body.style.latin_font_template_derived").json()
                updated_rule = copy.deepcopy(detail["rule"])
                updated_rule["notes"] = list(updated_rule.get("notes") or []) + ["Backend editor test note."]

                response = client.put(
                    "/api/rules/catalog/abstract_zh_body.style.latin_font_template_derived",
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
                    if item["id"] == "abstract_zh_body.style.latin_font_template_derived"
                )
                self.assertIn("Backend editor test note.", stored_rule["notes"])

                invalid_rule = copy.deepcopy(updated_rule)
                invalid_rule.pop("selector", None)
                invalid = client.put(
                    "/api/rules/catalog/abstract_zh_body.style.latin_font_template_derived",
                    json={"rule": invalid_rule},
                )
                self.assertEqual(invalid.status_code, 422, invalid.text)
                after_invalid = json.loads((docs_dir / "format-rule-definition.json").read_text(encoding="utf-8"))
                self.assertEqual(after_invalid, stored)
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
