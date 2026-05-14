import unittest
from pathlib import Path
from tempfile import TemporaryDirectory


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


if __name__ == "__main__":
    unittest.main()
