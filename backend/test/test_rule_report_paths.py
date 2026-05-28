import json
import tempfile
import unittest
from pathlib import Path


class RuleReportPathContractTests(unittest.TestCase):
    def test_combined_rule_batches_dedupes_canonical_batch_path(self) -> None:
        try:
            from app.api.rules import _combined_rule_batches
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        with tempfile.TemporaryDirectory() as tmp:
            artifacts_dir = Path(tmp)
            student_dir = artifacts_dir / "student-a"
            student_dir.mkdir()
            report_path = student_dir / "format-check-report.json"
            report_path.write_text(
                json.dumps(
                    {
                        "student": "student-a",
                        "summary": {"status_counts": {"passed": 1}},
                        "rule_results": [],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            batch_path = artifacts_dir / "format-check-batch.json"
            batch_path.write_text(
                json.dumps(
                    {
                        "results_dir": str(artifacts_dir),
                        "rule_scope": "non_ai",
                        "student_count": 1,
                        "parse_ready_count": 1,
                        "status_counts": {"passed": 1},
                        "structure_context_counts": {"confirmed_structure_tree": 1},
                        "results": [
                            {
                                "student": "student-a",
                                "parse_ready": True,
                                "structure_context_summary": {"basis": "confirmed_structure_tree"},
                                "summary": {"status_counts": {"passed": 1}},
                                "format_report_path": str(report_path),
                            }
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )

            batch, reports = _combined_rule_batches(
                {
                    "artifacts_dir": str(artifacts_dir),
                    "rules": {"format_check_batch_path": str(batch_path)},
                    "ai_rules": {"format_check_batch_path": str(batch_path)},
                }
            )

            self.assertEqual(batch["student_count"], 1)
            self.assertEqual(batch["results"][0]["format_report_path"], str(report_path))
            self.assertEqual(batch["structure_context_counts"], {"confirmed_structure_tree": 1})
            self.assertEqual(len(reports), 1)

    def test_combined_rule_batches_preserves_structure_context_counts_from_non_ai_and_ai(self) -> None:
        try:
            from app.api.rules import _combined_rule_batches
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        with tempfile.TemporaryDirectory() as tmp:
            artifacts_dir = Path(tmp)
            student_dir = artifacts_dir / "student-a"
            student_dir.mkdir()
            report_path = student_dir / "format-check-report.json"
            report_path.write_text(
                json.dumps(
                    {
                        "student": "student-a",
                        "summary": {"status_counts": {"passed": 1}},
                        "structure_context_summary": {"basis": "confirmed_structure_tree"},
                        "rule_results": [],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            non_ai_batch_path = artifacts_dir / "format-check-batch-non-ai.json"
            ai_batch_path = artifacts_dir / "format-check-batch-ai.json"
            for batch_path, scope, counts in (
                (non_ai_batch_path, "non_ai", {"confirmed_structure_tree": 1}),
                (ai_batch_path, "ai", {"confirmed_structure_tree": 1}),
            ):
                batch_path.write_text(
                    json.dumps(
                        {
                            "results_dir": str(artifacts_dir),
                            "rule_scope": scope,
                            "student_count": 1,
                            "parse_ready_count": 1,
                            "status_counts": {"passed": 1},
                            "ai_review_counts": {},
                            "structure_context_counts": counts,
                            "results": [
                                {
                                    "student": "student-a",
                                    "parse_ready": True,
                                    "summary": {"status_counts": {"passed": 1}},
                                    "structure_context_summary": {"basis": "confirmed_structure_tree"},
                                    "format_report_path": str(report_path),
                                }
                            ],
                        },
                        ensure_ascii=False,
                    ),
                    encoding="utf-8",
                )

            batch, reports = _combined_rule_batches(
                {
                    "artifacts_dir": str(artifacts_dir),
                    "rules": {"format_check_batch_path": str(non_ai_batch_path)},
                    "ai_rules": {"format_check_batch_path": str(ai_batch_path)},
                }
            )

            self.assertEqual(batch["rule_scope"], "combined_non_ai_ai")
            self.assertEqual(batch["structure_context_counts"], {"confirmed_structure_tree": 2})
            self.assertEqual(len(reports), 2)

    def test_rule_report_issue_view_prefers_engine_structured_expected_actual(self) -> None:
        try:
            from app.api import rules as rules_api
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        with tempfile.TemporaryDirectory() as tmp:
            artifacts_dir = Path(tmp)
            student_dir = artifacts_dir / "student-a"
            student_dir.mkdir()
            report_path = student_dir / "format-check-report.json"
            expected_text = (
                "Keywords: movie recommendation; review community platform; "
                "Spring Boot framework; MySQL database; Java language"
            )
            actual_text = (
                "Key Words: movie recommendation; review community platform; "
                "Spring Boot framework; MySQL database; Java language"
            )
            report_path.write_text(
                json.dumps(
                    {
                        "student": "student-a",
                        "summary": {"status_counts": {"failed": 1}},
                        "rule_results": [
                            {
                                "rule_id": "abstract_en.format.keyword_separator",
                                "rule_description": "英文关键词格式",
                                "status": "failed",
                                "category": "format",
                                "level": "required",
                                "checked_target_count": 1,
                                "failures": [
                                    f"block:73:english_keywords_format_invalid:expected={expected_text}"
                                ],
                                "failure_details": [
                                    {
                                        "failure": f"block:73:english_keywords_format_invalid:expected={expected_text}",
                                        "block_index": 73,
                                        "line_number": 73,
                                        "region_label": "英文摘要",
                                        "expected": expected_text,
                                        "actual": actual_text,
                                        "text": actual_text,
                                    }
                                ],
                            }
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            batch_path = artifacts_dir / "format-check-batch.json"
            batch_path.write_text(
                json.dumps(
                    {
                        "results_dir": str(artifacts_dir),
                        "rule_scope": "all",
                        "student_count": 1,
                        "parse_ready_count": 1,
                        "status_counts": {"failed": 1},
                        "results": [
                            {
                                "student": "student-a",
                                "parse_ready": True,
                                "summary": {"status_counts": {"failed": 1}},
                                "format_report_path": str(report_path),
                            }
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            session = {
                "session_id": "session-a",
                "artifacts_dir": str(artifacts_dir),
                "rules": {"format_check_batch_path": str(batch_path)},
            }

            original_get_authorized_session = rules_api.get_authorized_session
            rules_api.get_authorized_session = lambda session_id, token=None: session
            try:
                response = rules_api.get_rule_report("session-a", token="share-token")
            finally:
                rules_api.get_authorized_session = original_get_authorized_session

        issue = response["issue_view"]["issues"][0]
        self.assertEqual(issue["rule_id"], "abstract_en.format.keyword_separator")
        self.assertEqual(issue["expected"], f"应改为“{expected_text}”。")
        self.assertEqual(issue["actual"], f"当前为“{actual_text}”。")
        self.assertNotIn("期望：Keywords", issue["expected"])
        self.assertEqual(issue["failure_details"][0]["expected"], expected_text)
        self.assertEqual(issue["failure_details"][0]["actual"], actual_text)

    def test_structure_ai_review_issues_are_prepended_to_issue_view(self) -> None:
        try:
            from app.api.rules import _prepend_structure_ai_review_issues
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        issue_view = {
            "schema": "paper_formater.rule_issue_view.v1",
            "issue_count": 1,
            "workflow_counts": {"结构阻断": 0, "格式问题": 1},
            "severity_counts": {"一般": 1},
            "issues": [{"issue_id": "format:1", "workflow_group": "格式问题", "severity": "一般"}],
        }
        structure_issue = {
            "issue_id": "structure-ai-review:1",
            "workflow_group": "结构阻断",
            "severity": "严重",
            "title": "结构复核需确认：2.1 前端技术栈",
        }

        merged = _prepend_structure_ai_review_issues(
            issue_view,
            {
                "structure_ai_review_gate": {
                    "status": "structure_ai_review_blocked",
                    "gate_status": "blocked",
                    "summary": {"issue_count": 1},
                    "issues": [structure_issue],
                }
            },
        )

        self.assertEqual(merged["issue_count"], 2)
        self.assertEqual(merged["issues"][0]["issue_id"], "structure-ai-review:1")
        self.assertEqual(merged["workflow_counts"]["结构阻断"], 1)
        self.assertEqual(merged["structure_ai_review"]["gate_status"], "blocked")

    def test_generated_structure_comparison_issues_are_prepended_to_issue_view(self) -> None:
        try:
            from app.api.rules import _prepend_generated_structure_comparison_issues
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        with tempfile.TemporaryDirectory() as tmp:
            comparison_path = Path(tmp) / "generated-structure-comparison.json"
            comparison_path.write_text(
                json.dumps(
                    {
                        "summary": {"issue_count": 1},
                        "issues": [
                            {
                                "issue_type": "missing_unit",
                                "severity": "blocking",
                                "path": "chapters[3].sections[1]",
                                "source_unit": {
                                    "path": "chapters[3].sections[1]",
                                    "type": "section",
                                    "role": "section_heading",
                                    "number": "4.3",
                                    "title": "用户功能实现",
                                    "start_block": 358,
                                    "end_block": 358,
                                },
                            }
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )

            merged = _prepend_generated_structure_comparison_issues(
                {
                    "schema": "paper_formater.rule_issue_view.v1",
                    "issue_count": 0,
                    "workflow_counts": {},
                    "severity_counts": {},
                    "issues": [],
                },
                {
                    "generated_rule_comparison": {
                        "status": "generated_structure_blocked",
                        "summary": {
                            "skipped_count": 1,
                            "generated_structure_blocked_count": 1,
                            "students": [
                                {
                                    "student": "student-a",
                                    "skipped": True,
                                    "reason": "source_format_report_missing",
                                    "structure_comparison_path": str(comparison_path),
                                }
                            ],
                        },
                    }
                },
            )

        self.assertEqual(merged["issue_count"], 2)
        self.assertEqual(merged["workflow_counts"]["结构阻断"], 2)
        self.assertEqual(merged["severity_counts"]["严重"], 2)
        self.assertEqual(merged["issues"][0]["rule_id"], "generated_structure.compare_blocked")
        self.assertEqual(merged["issues"][1]["rule_id"], "generated_structure.missing_unit")
        self.assertIn("用户功能实现", merged["issues"][1]["title"])
        self.assertEqual(merged["generated_structure_comparison"]["issue_count"], 2)

    def test_generated_structure_comparison_issues_are_grouped_by_root_cause(self) -> None:
        try:
            from app.api.rules import _prepend_generated_structure_comparison_issues
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        with tempfile.TemporaryDirectory() as tmp:
            comparison_path = Path(tmp) / "generated-structure-comparison.json"
            comparison_path.write_text(
                json.dumps(
                    {
                        "summary": {"issue_count": 2},
                        "issues": [
                            {
                                "issue_type": "caption_binding_mismatch",
                                "severity": "blocking",
                                "root_cause_key": "missing_media_object:section:2.5:figure",
                                "source_binding": {
                                    "caption_text": "图1.1皮尔逊公式图",
                                    "caption_kind": "figure",
                                    "caption_block_index": 170,
                                    "object_block_index": 169,
                                    "bound": True,
                                },
                                "generated_binding": {
                                    "caption_text": "图1.1皮尔逊公式图",
                                    "caption_kind": "figure",
                                    "caption_block_index": 105,
                                    "bound": False,
                                },
                            },
                            {
                                "issue_type": "content_children_mismatch",
                                "severity": "blocking",
                                "root_cause_key": "missing_media_object:section:2.5:figure",
                                "path": "chapters[1].sections[4]",
                                "source_unit": {"path": "chapters[1].sections[4]", "type": "section", "number": "2.5", "title": "协同过滤算法"},
                                "generated_unit": {"path": "chapters[1].sections[4]", "type": "section", "number": "2.5", "title": "协同过滤算法"},
                            },
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )

            merged = _prepend_generated_structure_comparison_issues(
                {
                    "schema": "paper_formater.rule_issue_view.v1",
                    "issue_count": 0,
                    "workflow_counts": {},
                    "severity_counts": {},
                    "issues": [],
                },
                {
                    "generated_rule_comparison": {
                        "status": "generated_structure_mismatch",
                        "summary": {
                            "students": [
                                {
                                    "student": "student-a",
                                    "structure_comparison_path": str(comparison_path),
                                }
                            ],
                        },
                    }
                },
            )

        self.assertEqual(merged["issue_count"], 1)
        self.assertEqual(merged["generated_structure_comparison"]["issue_count"], 1)
        self.assertEqual(merged["issues"][0]["root_cause_key"], "missing_media_object:section:2.5:figure")
        self.assertEqual(merged["issues"][0]["related_issue_count"], 2)
        self.assertEqual(len(merged["issues"][0]["failure_details"]), 2)


if __name__ == "__main__":
    unittest.main()
