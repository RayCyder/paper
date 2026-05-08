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
                        "results": [
                            {
                                "student": "student-a",
                                "parse_ready": True,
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
            self.assertEqual(len(reports), 1)


if __name__ == "__main__":
    unittest.main()
