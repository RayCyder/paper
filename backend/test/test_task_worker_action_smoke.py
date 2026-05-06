import importlib.util
import unittest
from pathlib import Path
from unittest.mock import patch


def _load_smoke_script():
    script_path = Path(__file__).resolve().parents[1] / "scripts" / "smoke_task_worker_action.py"
    spec = importlib.util.spec_from_file_location("paper_worker_action_smoke_under_test", script_path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class TaskWorkerActionSmokeTests(unittest.TestCase):
    def test_smoke_runs_registered_ai_rule_readiness_action(self) -> None:
        try:
            smoke_script = _load_smoke_script()
            from app.api import rules
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        result_payload = {
            "status": "ai_rule_readiness_ready",
            "audit_path": "/tmp/ai-rule-readiness-audit.json",
            "audit_markdown_path": "/tmp/ai-rule-readiness-audit.md",
            "summary": {
                "overall_status": "ready",
                "rule_count": 7,
                "engine_counts": {"deterministic": 4, "ai_primary": 3},
                "ai_usage_counts": {"none": 4, "judge": 3},
                "readiness_counts": {"ready_for_ai_primary_judgement": 3},
                "issue_counts": {},
                "warning_counts": {},
            },
            "rules": [],
        }

        with patch.object(rules.formatter_service, "audit_ai_rule_readiness", return_value=result_payload):
            result = smoke_script.run_smoke(cleanup=True, worker_id="worker:smoke-test")

        self.assertEqual(result["status"], "passed")
        self.assertEqual(result["worker_id"], "worker:smoke-test")
        self.assertEqual(result["message_status"], "completed")
        self.assertEqual(result["handler_status"], "registered")
        self.assertEqual(result["rule_count"], 7)
        self.assertTrue(result["dispatch_safe"])
        self.assertIn("task_claimed", result["progress_phases"])
        self.assertIn("ai_rule_readiness_ready", result["progress_phases"])
        self.assertEqual(result["worker_result"]["processed_count"], 1)
        self.assertEqual(result["worker_result"]["failed_count"], 0)


if __name__ == "__main__":
    unittest.main()
