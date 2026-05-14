import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch


class WorkflowStageStateContractTests(unittest.TestCase):
    def test_blocks_rules_until_structure_ready(self) -> None:
        from app.api.session_utils import workflow_stage_state

        session = {
            "session_id": "s-1",
            "status": "structure_ai_review_blocked",
            "structure_ai_review_gate": {
                "gate_status": "blocked",
                "summary": {"issue_count": 2},
            },
            "parse": {},
        }

        with TemporaryDirectory() as temp_dir:
            tree_path = Path(temp_dir) / "paper-structure-tree.json"
            tree_path.write_text("{}", encoding="utf-8")
            session["parse"] = {"paper_structure_tree_path": str(tree_path)}
            state = workflow_stage_state(session)

        self.assertEqual(state["recommended_stage"], "structure")
        self.assertEqual(state["allowed_stages"], ["structure"])
        self.assertIn("structure_review_pending", state["blockers"]["rules"])
        self.assertEqual(state["artifact"], "paper-workflow-state")
        self.assertEqual(state["version"], "v1")
        self.assertIn("gates", state)
        self.assertIn("artifacts", state)
        self.assertEqual(state["source"]["kind"], "backend_fallback")

    def test_allows_rules_after_structure_application_ready(self) -> None:
        from app.api.session_utils import workflow_stage_state

        with TemporaryDirectory() as temp_dir:
            tree_path = Path(temp_dir) / "paper-structure-tree.json"
            batch_path = Path(temp_dir) / "format-check-batch.json"
            tree_path.write_text("{}", encoding="utf-8")
            batch_path.write_text("{}", encoding="utf-8")
            session = {
                "session_id": "s-2",
                "status": "rules_ready",
                "parse": {"paper_structure_tree_path": str(tree_path)},
                "structure_ai_review_gate": {
                    "gate_status": "ready",
                    "summary": {"issue_count": 0},
                },
                "structure_application": {"gate_status": "applied"},
                "rules": {"status": "rules_ready", "format_check_batch_path": str(batch_path)},
            }
            state = workflow_stage_state(session)

        self.assertEqual(state["recommended_stage"], "rules")
        self.assertEqual(state["allowed_stages"], ["structure", "rules", "fixes"])
        self.assertEqual(state["gates"]["rules"]["status"], "ready")
        self.assertEqual(state["artifacts"]["format_check_batch_path"], str(batch_path))

    def test_recommends_fixes_once_generation_workspace_exists(self) -> None:
        from app.api.session_utils import workflow_stage_state

        with TemporaryDirectory() as temp_dir:
            tree_path = Path(temp_dir) / "paper-structure-tree.json"
            batch_path = Path(temp_dir) / "format-check-batch.json"
            tree_path.write_text("{}", encoding="utf-8")
            batch_path.write_text("{}", encoding="utf-8")
            session = {
                "session_id": "s-3",
                "status": "generating",
                "parse": {"paper_structure_tree_path": str(tree_path)},
                "structure_ai_review_gate": {
                    "gate_status": "ready",
                    "summary": {"issue_count": 0},
                },
                "structure_application": {"gate_status": "applied"},
                "rules": {"status": "rules_ready", "format_check_batch_path": str(batch_path)},
                "generation": {"status": "generating"},
            }
            state = workflow_stage_state(session)

        self.assertEqual(state["current_stage"], "fixes")
        self.assertEqual(state["recommended_stage"], "fixes")
        self.assertEqual(state["allowed_stages"], ["structure", "rules", "fixes"])

    def test_fallback_state_does_not_unlock_fixes_from_stale_rule_report_when_structure_is_blocked(self) -> None:
        from app.api.session_utils import workflow_stage_state

        with TemporaryDirectory() as temp_dir:
            tree_path = Path(temp_dir) / "paper-structure-tree.json"
            batch_path = Path(temp_dir) / "format-check-batch.json"
            tree_path.write_text("{}", encoding="utf-8")
            batch_path.write_text("{}", encoding="utf-8")
            session = {
                "session_id": "s-stale",
                "status": "rules_ready",
                "parse": {"paper_structure_tree_path": str(tree_path)},
                "structure_ai_review_gate": {
                    "gate_status": "blocked",
                    "summary": {"issue_count": 2},
                },
                "rules": {"status": "rules_ready", "format_check_batch_path": str(batch_path)},
                "generation": {"status": "generating"},
            }
            state = workflow_stage_state(session)

        self.assertEqual(state["recommended_stage"], "structure")
        self.assertEqual(state["allowed_stages"], ["structure"])
        self.assertFalse(state["facts"]["rules_ready"])
        self.assertFalse(state["facts"]["fixes_ready"])

    def test_fallback_state_does_not_infer_structure_ready_from_rules_status_alone(self) -> None:
        from app.api.session_utils import workflow_stage_state

        with TemporaryDirectory() as temp_dir:
            tree_path = Path(temp_dir) / "paper-structure-tree.json"
            tree_path.write_text("{}", encoding="utf-8")
            session = {
                "session_id": "s-status-only",
                "status": "rules_running",
                "parse": {"paper_structure_tree_path": str(tree_path)},
                "structure_ai_review_gate": {
                    "gate_status": "pending",
                    "summary": {"issue_count": 0},
                },
            }
            state = workflow_stage_state(session)

        self.assertFalse(state["facts"]["structure_ready"])
        self.assertEqual(state["recommended_stage"], "structure")
        self.assertEqual(state["allowed_stages"], ["structure"])

    def test_prefers_engine_workflow_state_when_artifacts_dir_is_available(self) -> None:
        from app.api.session_utils import workflow_stage_state

        with TemporaryDirectory() as temp_dir:
            session = {
                "session_id": "s-4",
                "status": "rules_ready",
                "artifacts_dir": temp_dir,
            }
            engine_state = {
                "artifact": "paper-workflow-state",
                "version": "v1",
                "current_stage": "rules",
                "recommended_stage": "rules",
                "allowed_stages": ["structure", "rules"],
                "aliases": {"generate": "fixes", "download": "fixes"},
                "blockers": {"structure": [], "rules": [], "fixes": ["rule_report_pending"]},
                "facts": {"parse_ready": True, "structure_ready": True, "rules_ready": True, "fixes_ready": False},
                "gates": {},
                "artifacts": {"results_dir": temp_dir},
            }
            with patch("app.api.session_utils.formatter_service.get_workflow_state", return_value=engine_state) as mocked:
                state = workflow_stage_state(session)

        mocked.assert_called_once()
        self.assertEqual(state["artifact"], "paper-workflow-state")
        self.assertEqual(state["recommended_stage"], "rules")
        self.assertEqual(state["facts"]["status"], "rules_ready")

    def test_workflow_structure_gate_status_can_be_synthesized_from_engine_state(self) -> None:
        from app.api.session_utils import workflow_structure_gate_status

        with TemporaryDirectory() as temp_dir:
            session = {
                "session_id": "s-5",
                "status": "structure_ai_review_blocked",
                "artifacts_dir": temp_dir,
            }
            engine_state = {
                "artifact": "paper-workflow-state",
                "version": "v1",
                "current_stage": "structure",
                "recommended_stage": "structure",
                "allowed_stages": ["structure"],
                "aliases": {"generate": "fixes", "download": "fixes"},
                "blockers": {"structure": [], "rules": ["structure_review_pending"], "fixes": ["structure_review_pending"]},
                "facts": {"parse_ready": True, "structure_ready": False, "rules_ready": False, "fixes_ready": False, "chapter_review_issue_count": 3},
                "gates": {
                    "structure": {
                        "status": "blocked",
                        "ready": False,
                        "blockers": ["chapter_structure_review_pending"],
                        "summary": {"chapter_review_issue_count": 3, "chapter_review_target_count": 5},
                    }
                },
                "artifacts": {"results_dir": temp_dir},
            }
            with patch("app.api.session_utils.formatter_service.get_workflow_state", return_value=engine_state):
                gate = workflow_structure_gate_status(session)

        self.assertFalse(gate["ready"])
        self.assertEqual(gate["gate_status"], "blocked")
        self.assertEqual(gate["issue_count"], 3)
        self.assertEqual(gate["gate"]["summary"]["chapter_review_target_count"], 5)

    def test_workflow_parse_status_can_be_synthesized_from_engine_state(self) -> None:
        from app.api.session_utils import workflow_parse_status

        with TemporaryDirectory() as temp_dir:
            session = {
                "session_id": "s-6",
                "status": "parse_failed",
                "artifacts_dir": temp_dir,
            }
            engine_state = {
                "artifact": "paper-workflow-state",
                "version": "v1",
                "current_stage": "structure",
                "recommended_stage": "structure",
                "allowed_stages": ["structure"],
                "aliases": {"generate": "fixes", "download": "fixes"},
                "blockers": {"structure": ["structure_readiness_blocked"], "rules": ["parse_artifacts_missing"], "fixes": ["parse_artifacts_missing"]},
                "facts": {"parse_ready": False, "structure_ready": False, "rules_ready": False, "fixes_ready": False},
                "gates": {
                    "parse": {
                        "status": "blocked",
                        "ready": False,
                        "blockers": ["structure_readiness_blocked"],
                        "summary": {"chapter_count": 0, "paper_structure_node_count": 0},
                    }
                },
                "artifacts": {"results_dir": temp_dir},
            }
            with patch("app.api.session_utils.formatter_service.get_workflow_state", return_value=engine_state):
                parse_status = workflow_parse_status(session)

        self.assertFalse(parse_status["ready"])
        self.assertEqual(parse_status["gate_status"], "blocked")
        self.assertIn("structure_readiness_blocked", parse_status["blockers"])


if __name__ == "__main__":
    unittest.main()
