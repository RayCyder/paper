import importlib.util
import sys
import unittest
from pathlib import Path
from unittest.mock import patch


def _load_script():
    script_path = Path(__file__).resolve().parents[1] / "scripts" / "check_generated_content_consistency.py"
    spec = importlib.util.spec_from_file_location("generated_content_consistency_under_test", script_path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


class GeneratedContentConsistencyScriptTests(unittest.TestCase):
    def test_chapter_overview_text_missing_is_high_severity(self) -> None:
        script = _load_script()
        source = {
            "path": "source.docx",
            "paragraphs": ["本文严格遵循软件工程研发流程；第2章为相关技术介绍。"],
            "texts": ["本文严格遵循软件工程研发流程；第2章为相关技术介绍。"],
            "table_rows": [],
            "media_count": 1,
            "media_files": ["word/media/image1.png"],
        }
        generated = {
            "path": "generated.docx",
            "paragraphs": ["本文严格遵循软件工程研发流程"],
            "texts": ["本文严格遵循软件工程研发流程"],
            "table_rows": [],
            "media_count": 1,
            "media_files": ["word/media/image1.png"],
        }
        facts = {
            "block_units": [
                {"kind": "paragraph", "text": "目 录"},
                {"kind": "paragraph", "role": "body", "text": "本文严格遵循软件工程研发流程；第2章为相关技术介绍。"},
            ]
        }

        with patch.object(script, "normalized_facts_path", return_value=Path("normalized-facts.json")):
            with patch.object(script, "read_json", return_value=facts):
                report = script.compare_docs(source, generated, None, session_id="session")

        self.assertEqual(report["diff_summary"]["semantic_missing_sample_count"], 1)
        self.assertEqual(report["review_questions"][0]["category"], "semantic_source_text_missing")
        self.assertEqual(report["review_questions"][0]["severity"], "high")

    def test_reference_numbering_field_is_not_semantic_missing(self) -> None:
        script = _load_script()
        source = {
            "path": "source.docx",
            "paragraphs": ["[1] 杨开城。教育信息化的本质与特征 [J]."],
            "texts": ["[1] 杨开城。教育信息化的本质与特征 [J]."],
            "table_rows": [],
            "media_count": 1,
            "media_files": ["word/media/image1.png"],
        }
        generated = {
            "path": "generated.docx",
            "paragraphs": ["杨开城。教育信息化的本质与特征 [J]."],
            "texts": ["杨开城。教育信息化的本质与特征 [J]."],
            "table_rows": [],
            "media_count": 1,
            "media_files": ["word/media/image1.png"],
        }
        facts = {
            "block_units": [
                {"kind": "paragraph", "text": "目 录"},
                {"kind": "paragraph", "role": "reference_entries", "text": "[1] 杨开城。教育信息化的本质与特征 [J]."},
            ]
        }

        with patch.object(script, "normalized_facts_path", return_value=Path("normalized-facts.json")):
            with patch.object(script, "read_json", return_value=facts):
                report = script.compare_docs(source, generated, None, session_id="session")

        self.assertEqual(report["diff_summary"]["semantic_missing_sample_count"], 0)
        self.assertNotEqual(report["review_questions"][0]["category"], "semantic_source_text_missing")


if __name__ == "__main__":
    unittest.main()
