import unittest
import json
from pathlib import Path
from shutil import rmtree
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

FIXTURE_DIR = Path(__file__).resolve().parent / "fixtures"


def _read_generated_structure_mismatch_summary() -> dict:
    return json.loads((FIXTURE_DIR / "generated_structure_mismatch_summary.json").read_text(encoding="utf-8"))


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

    def test_local_structure_review_failure_overrides_engine_ready_state(self) -> None:
        from app.api.session_utils import workflow_stage_state

        with TemporaryDirectory() as temp_dir:
            tree_path = Path(temp_dir) / "paper-structure-tree.json"
            tree_path.write_text("{}", encoding="utf-8")
            session = {
                "session_id": "s-local-structure-failed",
                "status": "structure_ai_review_failed",
                "artifacts_dir": str(temp_dir),
                "parse": {"paper_structure_tree_path": str(tree_path)},
                "structure_ai_review_gate": {
                    "gate_status": "blocked",
                    "summary": {"issue_count": 1},
                    "issues": [{"rule_id": "structure.ai.review_failed"}],
                },
            }
            with patch("app.api.session_utils.formatter_service.get_workflow_state") as get_workflow_state:
                get_workflow_state.return_value = {
                    "artifact": "paper-workflow-state",
                    "version": "v1",
                    "current_stage": "rules",
                    "recommended_stage": "rules",
                    "allowed_stages": ["structure", "rules"],
                    "gates": {
                        "structure": {"status": "ready", "ready": True, "blockers": [], "summary": {}},
                        "rules": {"status": "pending", "ready": False, "blockers": []},
                        "fixes": {"status": "pending", "ready": False, "blockers": []},
                    },
                    "blockers": {"structure": [], "rules": [], "fixes": []},
                    "facts": {"parse_ready": True, "structure_ready": True, "rules_ready": False, "fixes_ready": False},
                }

                state = workflow_stage_state(session)

        self.assertEqual(state["current_stage"], "structure")
        self.assertEqual(state["recommended_stage"], "structure")
        self.assertEqual(state["allowed_stages"], ["structure"])
        self.assertFalse(state["facts"]["structure_ready"])
        self.assertFalse(state["gates"]["structure"]["ready"])
        self.assertIn("structure_review_pending", state["blockers"]["rules"])

    def test_parse_needs_review_keeps_engine_ready_session_on_structure_stage(self) -> None:
        from app.api.session_utils import workflow_stage_state

        with TemporaryDirectory() as temp_dir:
            tree_path = Path(temp_dir) / "paper-structure-tree.json"
            tree_path.write_text("{}", encoding="utf-8")
            session = {
                "session_id": "s-confirmation-pending-after-generation",
                "status": "generated_rules_unresolved",
                "artifacts_dir": str(temp_dir),
                "parse": {
                    "status": "structure_confirming",
                    "paper_structure_tree_path": str(tree_path),
                    "summary": {"content": {"needs_review_count": 7}, "needs_review_count": 7},
                },
                "structure_ai_review_gate": {
                    "gate_status": "ready",
                    "summary": {"issue_count": 0, "target_count": 38, "review_count": 38},
                    "review_path": "/tmp/chapter-structure-ai-review.json",
                },
                "rules": {"status": "rules_ready", "summary": {"issue_count": 3}},
                "generation": {"status": "generated"},
                "generated_rule_comparison": {"status": "generated_rules_unresolved"},
            }
            with patch("app.api.session_utils.formatter_service.get_workflow_state") as get_workflow_state:
                get_workflow_state.return_value = {
                    "artifact": "paper-workflow-state",
                    "version": "v1",
                    "current_stage": "fixes",
                    "recommended_stage": "fixes",
                    "allowed_stages": ["structure", "rules", "fixes"],
                    "gates": {
                        "structure": {"status": "ready", "ready": True, "blockers": [], "summary": {}},
                        "rules": {"status": "ready", "ready": True, "blockers": []},
                        "fixes": {"status": "ready", "ready": True, "blockers": []},
                    },
                    "blockers": {"structure": [], "rules": [], "fixes": []},
                    "facts": {"parse_ready": True, "structure_ready": True, "rules_ready": True, "fixes_ready": True},
                }

                state = workflow_stage_state(session)

        self.assertEqual(state["current_stage"], "structure")
        self.assertEqual(state["recommended_stage"], "structure")
        self.assertEqual(state["allowed_stages"], ["structure"])
        self.assertFalse(state["facts"]["structure_ready"])
        self.assertFalse(state["facts"]["rules_ready"])
        self.assertFalse(state["facts"]["fixes_ready"])
        self.assertEqual(state["facts"]["structure_parse_needs_review_count"], 7)
        self.assertEqual(state["gates"]["structure"]["status"], "pending")
        self.assertIn("structure_confirmation_pending", state["gates"]["structure"]["blockers"])
        self.assertIn("structure_confirmation_pending", state["blockers"]["rules"])

    def test_fallback_local_ready_review_does_not_unlock_unconfirmed_structure(self) -> None:
        from app.api.session_utils import workflow_stage_state

        with TemporaryDirectory() as temp_dir:
            tree_path = Path(temp_dir) / "paper-structure-tree.json"
            batch_path = Path(temp_dir) / "format-check-batch.json"
            tree_path.write_text("{}", encoding="utf-8")
            batch_path.write_text("{}", encoding="utf-8")
            session = {
                "session_id": "s-fallback-confirmation-pending",
                "status": "generated_rules_unresolved",
                "parse": {
                    "status": "structure_confirming",
                    "paper_structure_tree_path": str(tree_path),
                    "summary": {"content": {"needs_review_count": 7}, "needs_review_count": 7},
                },
                "structure_ai_review_gate": {
                    "gate_status": "ready",
                    "summary": {"issue_count": 0, "target_count": 38, "review_count": 38},
                },
                "rules": {"status": "rules_ready", "format_check_batch_path": str(batch_path)},
                "generation": {"status": "generated"},
            }
            state = workflow_stage_state(session)

        self.assertEqual(state["recommended_stage"], "structure")
        self.assertEqual(state["allowed_stages"], ["structure"])
        self.assertFalse(state["facts"]["structure_ready"])
        self.assertFalse(state["facts"]["rules_ready"])
        self.assertFalse(state["facts"]["fixes_ready"])
        self.assertEqual(state["gates"]["structure"]["status"], "pending")
        self.assertEqual(state["gates"]["structure"]["summary"]["structure_parse_needs_review_count"], 7)
        self.assertIn("structure_confirmation_pending", state["gates"]["structure"]["blockers"])
        self.assertIn("structure_confirmation_pending", state["blockers"]["rules"])

    def test_stale_structure_timeout_does_not_override_engine_fixes_ready_state(self) -> None:
        from app.api.session_utils import workflow_stage_state

        with TemporaryDirectory() as temp_dir:
            tree_path = Path(temp_dir) / "paper-structure-tree.json"
            tree_path.write_text("{}", encoding="utf-8")
            session = {
                "session_id": "s-stale-structure-timeout-after-fixes",
                "status": "structure_ai_review_failed",
                "artifacts_dir": str(temp_dir),
                "parse": {"paper_structure_tree_path": str(tree_path)},
                "structure_ai_review_gate": {
                    "gate_status": "blocked",
                    "summary": {"reason": "structure_ai_review_timeout", "issue_count": 1},
                    "issues": [{"rule_id": "structure.ai.review_timeout"}],
                },
                "rules": {"status": "rules_ready", "summary": {"issue_count": 1}},
                "generation": {"status": "generated"},
                "generated_rule_comparison": {"status": "generated_rules_compared"},
            }
            with patch("app.api.session_utils.formatter_service.get_workflow_state") as get_workflow_state:
                get_workflow_state.return_value = {
                    "artifact": "paper-workflow-state",
                    "version": "v1",
                    "current_stage": "fixes",
                    "recommended_stage": "fixes",
                    "allowed_stages": ["structure", "rules", "fixes"],
                    "gates": {
                        "structure": {
                            "status": "ready",
                            "ready": True,
                            "blockers": [],
                            "source": {
                                "chapter_review_gate_status": "ready",
                                "chapter_content_review_gate_status": "ready",
                            },
                            "summary": {
                                "chapter_review_issue_count": 0,
                                "chapter_content_review_issue_count": 0,
                                "issue_count": 0,
                            },
                        },
                        "rules": {"status": "ready", "ready": True, "blockers": []},
                        "fixes": {"status": "ready", "ready": True, "blockers": []},
                    },
                    "blockers": {"structure": [], "rules": [], "fixes": []},
                    "facts": {
                        "parse_ready": True,
                        "structure_ready": True,
                        "rules_ready": True,
                        "fixes_ready": True,
                    },
                }

                state = workflow_stage_state(session)

        self.assertEqual(state["current_stage"], "fixes")
        self.assertEqual(state["recommended_stage"], "fixes")
        self.assertTrue(state["facts"]["structure_ready"])
        self.assertTrue(state["gates"]["structure"]["ready"])
        self.assertNotIn("structure_review_pending", state["blockers"]["rules"])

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

    def test_generated_structure_mismatch_stays_in_backend_fixes_workspace(self) -> None:
        from app.api.session_utils import workflow_stage_state

        with TemporaryDirectory() as temp_dir:
            tree_path = Path(temp_dir) / "paper-structure-tree.json"
            batch_path = Path(temp_dir) / "format-check-batch.json"
            tree_path.write_text("{}", encoding="utf-8")
            batch_path.write_text("{}", encoding="utf-8")
            session = {
                "session_id": "s-structure-mismatch",
                "status": "generated_structure_mismatch",
                "parse": {"paper_structure_tree_path": str(tree_path)},
                "structure_ai_review_gate": {
                    "gate_status": "ready",
                    "summary": {"issue_count": 0},
                },
                "structure_application": {"gate_status": "applied"},
                "rules": {"status": "rules_ready", "format_check_batch_path": str(batch_path)},
                "generation": {"status": "generated"},
                "generated_rule_comparison": {"status": "generated_structure_mismatch", "summary": {"generated_structure_issue_count": 2}},
            }
            state = workflow_stage_state(session)

        self.assertEqual(state["recommended_stage"], "fixes")
        self.assertEqual(state["current_stage"], "fixes")
        self.assertEqual(state["facts"]["generated_comparison_status"], "generated_structure_mismatch")

    def test_local_generated_structure_mismatch_overrides_stale_engine_rules_stage(self) -> None:
        from app.api.session_utils import workflow_stage_state

        with TemporaryDirectory() as temp_dir:
            tree_path = Path(temp_dir) / "paper-structure-tree.json"
            batch_path = Path(temp_dir) / "format-check-batch.json"
            tree_path.write_text("{}", encoding="utf-8")
            batch_path.write_text("{}", encoding="utf-8")
            session = {
                "session_id": "s-generated-mismatch-stale-engine-rules",
                "status": "generated_structure_mismatch",
                "artifacts_dir": temp_dir,
                "parse": {"paper_structure_tree_path": str(tree_path)},
                "structure_ai_review_gate": {
                    "gate_status": "ready",
                    "summary": {"issue_count": 0},
                },
                "structure_application": {"gate_status": "applied"},
                "rules": {"status": "rules_ready", "format_check_batch_path": str(batch_path)},
                "generation": {"status": "generated"},
                "validation": {"status": "validated"},
                "generated_rule_comparison": {
                    "status": "generated_structure_mismatch",
                    "summary": {"generated_structure_issue_count": 1},
                },
            }
            engine_state = {
                "artifact": "paper-workflow-state",
                "version": "v1",
                "current_stage": "structure",
                "recommended_stage": "rules",
                "allowed_stages": ["structure", "rules"],
                "aliases": {"generate": "fixes", "download": "fixes"},
                "blockers": {"structure": [], "rules": [], "fixes": ["rule_report_pending"]},
                "facts": {"parse_ready": True, "structure_ready": True, "rules_ready": False, "fixes_ready": False},
                "gates": {
                    "structure": {"status": "ready", "ready": True, "blockers": [], "summary": {}},
                    "rules": {"status": "pending", "ready": False, "blockers": []},
                    "fixes": {"status": "pending", "ready": False, "blockers": ["rule_report_pending"]},
                },
                "artifacts": {"results_dir": temp_dir},
            }
            with patch("app.api.session_utils.formatter_service.get_workflow_state", return_value=engine_state):
                state = workflow_stage_state(session)

        self.assertEqual(state["current_stage"], "fixes")
        self.assertEqual(state["recommended_stage"], "fixes")
        self.assertEqual(state["allowed_stages"], ["structure", "rules", "fixes"])
        self.assertTrue(state["facts"]["rules_ready"])
        self.assertTrue(state["facts"]["fixes_ready"])
        self.assertEqual(state["facts"]["generated_comparison_status"], "generated_structure_mismatch")
        self.assertEqual(state["gates"]["fixes"]["status"], "ready")
        self.assertNotIn("rule_report_pending", state["blockers"]["fixes"])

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

    def test_workflow_structure_gate_status_does_not_upgrade_engine_blocked_with_local_ready_gate(self) -> None:
        from app.api.session_utils import workflow_structure_gate_status

        with TemporaryDirectory() as temp_dir:
            session = {
                "session_id": "s-5-local-ready",
                "status": "structure_ai_review_blocked",
                "artifacts_dir": temp_dir,
                "structure_ai_review_gate": {
                    "gate_status": "ready",
                    "summary": {"issue_count": 0},
                    "review_path": "/tmp/local-review.json",
                },
            }
            engine_state = {
                "artifact": "paper-workflow-state",
                "version": "v1",
                "current_stage": "structure",
                "recommended_stage": "structure",
                "allowed_stages": ["structure"],
                "aliases": {"generate": "fixes", "download": "fixes"},
                "blockers": {"structure": [], "rules": ["structure_review_pending"], "fixes": ["structure_review_pending"]},
                "facts": {"parse_ready": True, "structure_ready": False, "rules_ready": False, "fixes_ready": False, "chapter_review_issue_count": 2},
                "gates": {
                    "structure": {
                        "status": "blocked",
                        "ready": False,
                        "blockers": ["chapter_structure_review_pending"],
                        "summary": {"chapter_review_issue_count": 2},
                    }
                },
                "artifacts": {"results_dir": temp_dir},
            }
            with patch("app.api.session_utils.formatter_service.get_workflow_state", return_value=engine_state):
                gate = workflow_structure_gate_status(session)

        self.assertFalse(gate["ready"])
        self.assertEqual(gate["gate_status"], "blocked")
        self.assertEqual(gate["review_path"], "/tmp/local-review.json")

    def test_engine_ready_structure_state_ignores_stale_local_blocked_review_summary(self) -> None:
        from app.api.session_utils import workflow_stage_state

        with TemporaryDirectory() as temp_dir:
            session = {
                "session_id": "s-stale-local-blocked",
                "status": "structure_ai_review_blocked",
                "artifacts_dir": temp_dir,
                "structure_ai_review_gate": {
                    "gate_status": "blocked",
                    "summary": {
                        "issue_count": 2,
                        "content_issue_count": 2,
                        "content_review": {"issue_count": 2},
                    },
                    "review_path": "/tmp/stale-chapter-structure-ai-review.json",
                },
            }
            engine_state = {
                "artifact": "paper-workflow-state",
                "version": "v1",
                "current_stage": "structure",
                "recommended_stage": "structure",
                "allowed_stages": ["structure", "rules"],
                "aliases": {"generate": "fixes", "download": "fixes"},
                "blockers": {"structure": [], "rules": ["rule_report_pending"], "fixes": ["rule_report_pending"]},
                "facts": {
                    "parse_ready": True,
                    "structure_ready": True,
                    "rules_ready": False,
                    "fixes_ready": False,
                    "chapter_review_issue_count": 0,
                    "chapter_content_review_issue_count": 0,
                },
                "gates": {
                    "structure": {
                        "status": "ready",
                        "ready": True,
                        "blockers": [],
                        "source": {
                            "chapter_review_gate_status": "ready",
                            "chapter_content_review_gate_status": "ready",
                        },
                        "summary": {
                            "chapter_review_issue_count": 0,
                            "chapter_content_review_issue_count": 0,
                            "chapter_content_review_target_count": 67,
                            "chapter_content_review_reviewed_count": 67,
                        },
                    }
                },
                "artifacts": {"results_dir": temp_dir},
            }
            with patch("app.api.session_utils.formatter_service.get_workflow_state", return_value=engine_state):
                state = workflow_stage_state(session)

        structure_gate = state["gates"]["structure"]
        self.assertTrue(state["facts"]["structure_ready"])
        self.assertTrue(structure_gate["ready"])
        self.assertEqual(structure_gate["status"], "ready")
        self.assertEqual(structure_gate["summary"]["chapter_content_review_issue_count"], 0)
        self.assertNotIn("content_review", structure_gate["summary"])
        self.assertIn("rules", state["allowed_stages"])

    def test_engine_ready_structure_state_ignores_stale_running_session_without_active_task(self) -> None:
        from app.api.session_utils import workflow_stage_state

        with TemporaryDirectory() as temp_dir:
            session = {
                "session_id": "s-stale-running-local-blocked",
                "status": "structure_ai_review_running",
                "artifacts_dir": temp_dir,
                "structure_ai_review_gate": {
                    "gate_status": "blocked",
                    "summary": {
                        "issue_count": 1,
                        "content_issue_count": 1,
                        "content_review": {"issue_count": 1},
                    },
                    "review_path": "/tmp/stale-running-chapter-structure-ai-review.json",
                },
            }
            engine_state = {
                "artifact": "paper-workflow-state",
                "version": "v1",
                "current_stage": "structure",
                "recommended_stage": "structure",
                "allowed_stages": ["structure", "rules"],
                "aliases": {"generate": "fixes", "download": "fixes"},
                "blockers": {"structure": [], "rules": ["rule_report_pending"], "fixes": ["rule_report_pending"]},
                "facts": {
                    "parse_ready": True,
                    "structure_ready": True,
                    "rules_ready": False,
                    "fixes_ready": False,
                    "chapter_review_issue_count": 0,
                    "chapter_content_review_issue_count": 0,
                },
                "gates": {
                    "structure": {
                        "status": "ready",
                        "ready": True,
                        "blockers": [],
                        "source": {
                            "chapter_review_gate_status": "ready",
                            "chapter_content_review_gate_status": "ready",
                        },
                        "summary": {
                            "chapter_review_issue_count": 0,
                            "chapter_content_review_issue_count": 0,
                            "chapter_content_review_target_count": 44,
                            "chapter_content_review_reviewed_count": 44,
                        },
                    }
                },
                "artifacts": {"results_dir": temp_dir},
            }
            with (
                patch("app.api.session_utils.formatter_service.get_workflow_state", return_value=engine_state),
                patch("app.api.session_utils._has_active_structure_review_task", return_value=False),
            ):
                state = workflow_stage_state(session)

        structure_gate = state["gates"]["structure"]
        self.assertTrue(state["facts"]["structure_ready"])
        self.assertTrue(structure_gate["ready"])
        self.assertEqual(structure_gate["status"], "ready")
        self.assertEqual(structure_gate["summary"]["chapter_content_review_issue_count"], 0)
        self.assertNotIn("content_review", structure_gate["summary"])
        self.assertIn("rules", state["allowed_stages"])

    def test_engine_ready_structure_state_ignores_interrupted_review_task_record(self) -> None:
        from app.api.session_utils import workflow_stage_state
        from app.services.tasks import create_task
        from app.storage.filesystem import task_message_path, task_record_path

        session_id = f"s-interrupted-review-{uuid4().hex[:8]}"
        task = create_task(
            "run_structure_ai_review_batch",
            context={"session_id": session_id},
            phase="task_lease_expired",
            status="interrupted",
        )
        try:
            with TemporaryDirectory() as temp_dir:
                session = {
                    "session_id": session_id,
                    "status": "structure_ai_review_running",
                    "artifacts_dir": temp_dir,
                    "structure_ai_review_gate": {
                        "gate_status": "blocked",
                        "summary": {
                            "issue_count": 1,
                            "content_issue_count": 1,
                            "content_review": {"issue_count": 1},
                        },
                        "review_path": "/tmp/interrupted-chapter-structure-ai-review.json",
                    },
                }
                engine_state = {
                    "artifact": "paper-workflow-state",
                    "version": "v1",
                    "current_stage": "structure",
                    "recommended_stage": "structure",
                    "allowed_stages": ["structure", "rules"],
                    "aliases": {"generate": "fixes", "download": "fixes"},
                    "blockers": {"structure": [], "rules": ["rule_report_pending"], "fixes": ["rule_report_pending"]},
                    "facts": {
                        "parse_ready": True,
                        "structure_ready": True,
                        "rules_ready": False,
                        "fixes_ready": False,
                        "chapter_review_issue_count": 0,
                        "chapter_content_review_issue_count": 0,
                    },
                    "gates": {
                        "structure": {
                            "status": "ready",
                            "ready": True,
                            "blockers": [],
                            "source": {
                                "chapter_review_gate_status": "ready",
                                "chapter_content_review_gate_status": "ready",
                            },
                            "summary": {
                                "chapter_review_issue_count": 0,
                                "chapter_content_review_issue_count": 0,
                                "chapter_content_review_target_count": 44,
                                "chapter_content_review_reviewed_count": 44,
                            },
                        }
                    },
                    "artifacts": {"results_dir": temp_dir},
                }
                with patch("app.api.session_utils.formatter_service.get_workflow_state", return_value=engine_state):
                    state = workflow_stage_state(session)
        finally:
            task_record_path(task["task_id"]).unlink(missing_ok=True)
            task_message_path(task["task_id"]).unlink(missing_ok=True)

        structure_gate = state["gates"]["structure"]
        self.assertTrue(state["facts"]["structure_ready"])
        self.assertTrue(structure_gate["ready"])
        self.assertEqual(structure_gate["status"], "ready")
        self.assertEqual(structure_gate["summary"]["chapter_content_review_issue_count"], 0)
        self.assertNotIn("content_review", structure_gate["summary"])
        self.assertIn("rules", state["allowed_stages"])

    def test_engine_ready_structure_state_removes_stale_nested_review_issues(self) -> None:
        from app.api.session_utils import workflow_stage_state

        with TemporaryDirectory() as temp_dir:
            session = {
                "session_id": "s-ready-with-resolved-content-issue",
                "status": "generated_rules_compared",
                "artifacts_dir": temp_dir,
            }
            engine_state = {
                "artifact": "paper-workflow-state",
                "version": "v1",
                "current_stage": "fixes",
                "recommended_stage": "fixes",
                "allowed_stages": ["structure", "rules", "fixes"],
                "aliases": {"generate": "fixes", "download": "fixes"},
                "blockers": {"structure": [], "rules": [], "fixes": []},
                "facts": {
                    "parse_ready": True,
                    "structure_ready": True,
                    "rules_ready": True,
                    "fixes_ready": True,
                    "chapter_review_issue_count": 0,
                    "chapter_content_review_issue_count": 0,
                },
                "gates": {
                    "structure": {
                        "status": "ready",
                        "ready": True,
                        "blockers": [],
                        "source": {
                            "chapter_review_gate_status": "ready",
                            "chapter_content_review_gate_status": "ready",
                        },
                        "summary": {
                            "chapter_review_issue_count": 0,
                            "chapter_content_review_issue_count": 0,
                            "content_issue_count": 1,
                            "resolved_issue_count": 1,
                            "content_review": {
                                "target_count": 42,
                                "review_count": 42,
                                "issue_count": 1,
                                "verdict_counts": {"keep_current": 41, "suggest_change": 1},
                            },
                        },
                    }
                },
                "artifacts": {"results_dir": temp_dir},
            }
            with patch("app.api.session_utils.formatter_service.get_workflow_state", return_value=engine_state):
                state = workflow_stage_state(session)

        structure_gate = state["gates"]["structure"]
        self.assertTrue(structure_gate["ready"])
        self.assertEqual(structure_gate["summary"]["chapter_content_review_issue_count"], 0)
        self.assertEqual(structure_gate["summary"]["content_issue_count"], 0)
        self.assertEqual(structure_gate["summary"]["resolved_issue_count"], 1)
        self.assertNotIn("content_review", structure_gate["summary"])

    def test_structure_confirmation_clears_stale_engine_chapter_issue_summary(self) -> None:
        from app.api.session_utils import workflow_stage_state

        with TemporaryDirectory() as temp_dir:
            session = {
                "session_id": "s-confirmed-stale-chapter-issue",
                "status": "generated_rules_compared",
                "artifacts_dir": temp_dir,
                "structure_ai_review_gate": {
                    "status": "structure_ai_review_passed",
                    "gate_status": "ready",
                    "summary": {
                        "target_count": 1,
                        "review_count": 1,
                        "issue_count": 0,
                        "resolved_issue_count": 1,
                    },
                    "issues": [],
                    "review_path": "/tmp/chapter-structure-ai-review.json",
                },
                "structure_confirmation": {
                    "gate_status": "ready",
                    "summary": {
                        "decision_count": 1,
                        "covered_review_item_count": 1,
                        "uncovered_review_item_count": 0,
                    },
                },
                "structure_application": {
                    "gate_status": "ready",
                    "summary": {
                        "application_count": 1,
                        "blocked_decision_count": 0,
                    },
                },
            }
            engine_state = {
                "artifact": "paper-workflow-state",
                "version": "v1",
                "current_stage": "fixes",
                "recommended_stage": "fixes",
                "allowed_stages": ["structure", "rules", "fixes"],
                "aliases": {"generate": "fixes", "download": "fixes"},
                "blockers": {"structure": [], "rules": [], "fixes": []},
                "facts": {
                    "parse_ready": True,
                    "structure_ready": True,
                    "rules_ready": True,
                    "fixes_ready": True,
                    "chapter_review_issue_count": 1,
                    "chapter_content_review_issue_count": 0,
                },
                "gates": {
                    "structure": {
                        "status": "ready",
                        "ready": True,
                        "blockers": [],
                        "source": {
                            "chapter_review_gate_status": "blocked",
                            "chapter_content_review_gate_status": "ready",
                            "structure_confirmation_gate_status": "ready",
                            "structure_application_gate_status": "ready",
                        },
                        "summary": {
                            "chapter_review_issue_count": 1,
                            "chapter_content_review_issue_count": 0,
                            "target_count": 1,
                            "review_count": 1,
                            "issue_count": 1,
                        },
                    }
                },
                "artifacts": {"results_dir": temp_dir},
            }
            with patch("app.api.session_utils.formatter_service.get_workflow_state", return_value=engine_state):
                state = workflow_stage_state(session)

        structure_gate = state["gates"]["structure"]
        self.assertTrue(state["facts"]["structure_ready"])
        self.assertEqual(state["facts"]["chapter_review_issue_count"], 0)
        self.assertEqual(structure_gate["source"]["chapter_review_gate_status"], "ready")
        self.assertEqual(structure_gate["summary"]["chapter_review_issue_count"], 0)
        self.assertEqual(structure_gate["summary"]["issue_count"], 0)
        self.assertEqual(structure_gate["summary"]["resolved_issue_count"], 1)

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

    def test_workflow_parse_status_does_not_upgrade_engine_blocked_with_local_artifacts(self) -> None:
        from app.api.session_utils import workflow_parse_status

        with TemporaryDirectory() as temp_dir:
            tree_path = Path(temp_dir) / "paper-structure-tree.json"
            tree_path.write_text("{}", encoding="utf-8")
            session = {
                "session_id": "s-6-local-tree",
                "status": "parse_failed",
                "artifacts_dir": temp_dir,
                "parse": {"paper_structure_tree_path": str(tree_path)},
            }
            engine_state = {
                "artifact": "paper-workflow-state",
                "version": "v1",
                "current_stage": "structure",
                "recommended_stage": "structure",
                "allowed_stages": ["structure"],
                "aliases": {"generate": "fixes", "download": "fixes"},
                "blockers": {"structure": ["parse_artifacts_missing"], "rules": ["parse_artifacts_missing"], "fixes": ["parse_artifacts_missing"]},
                "facts": {"parse_ready": False, "structure_ready": False, "rules_ready": False, "fixes_ready": False},
                "gates": {
                    "parse": {
                        "status": "blocked",
                        "ready": False,
                        "blockers": ["parse_artifacts_missing"],
                        "summary": {"chapter_count": 0},
                    }
                },
                "artifacts": {"results_dir": temp_dir},
            }
            with patch("app.api.session_utils.formatter_service.get_workflow_state", return_value=engine_state):
                parse_status = workflow_parse_status(session)

        self.assertFalse(parse_status["ready"])
        self.assertEqual(parse_status["gate_status"], "blocked")
        self.assertEqual(parse_status["source"], "workflow_state")
        self.assertEqual(parse_status["paths"]["structure_tree_path"], str(tree_path))

    def test_session_and_structure_endpoints_include_workflow_stage_state(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"workflow-state-doc-{uuid4().hex[:8]}"
        session_id = f"workflow-state-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        tree_path = artifacts_dir / "student-a" / "paper-structure-tree.json"
        rule_batch_path = artifacts_dir / "format-check-batch.json"

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "workflow-state.docx",
                    "sha256": "7" * 64,
                    "path": str(document_dir / "workflow-state.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                tree_path,
                {
                    "student": "student-a",
                    "root": {
                        "type": "document",
                        "children": [{"type": "body", "id": "body", "children": []}],
                    },
                },
            )
            write_json(rule_batch_path, {"status": "rules_ready"},)
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "generated_rules_new_failures",
                    "student": "student-a",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"paper_structure_tree_path": str(tree_path)},
                    "structure_ai_review_gate": {"gate_status": "ready", "summary": {"issue_count": 0}},
                    "structure_application": {"gate_status": "applied"},
                    "rules": {"status": "rules_ready", "format_check_batch_path": str(rule_batch_path)},
                    "generation": {"status": "generated"},
                    "validation": {"status": "validated"},
                    "generated_rule_comparison": {"status": "generated_rules_new_failures", "summary": {"new_issue_count": 1}},
                },
            )

            client = TestClient(app)
            session_response = client.get(f"/api/sessions/{session_id}", params={"token": token})
            self.assertEqual(session_response.status_code, 200, session_response.text)
            session_payload = session_response.json()
            self.assertIn("workflow_stage_state", session_payload)
            self.assertIn("workflow_stage_state", session_payload["session"])
            self.assertEqual(
                session_payload["session"]["workflow_stage_state"],
                session_payload["workflow_stage_state"],
            )
            self.assertIn(
                session_payload["workflow_stage_state"]["recommended_stage"],
                {"structure", "rules", "fixes"},
            )

            structure_response = client.get(f"/api/sessions/{session_id}/structure", params={"token": token})
            self.assertEqual(structure_response.status_code, 200, structure_response.text)
            structure_payload = structure_response.json()
            self.assertIn("workflow_stage_state", structure_payload)
            self.assertIn("workflow_stage_state", structure_payload["session"])
            self.assertEqual(
                structure_payload["session"]["workflow_stage_state"],
                structure_payload["workflow_stage_state"],
            )
            self.assertIn(
                structure_payload["workflow_stage_state"]["recommended_stage"],
                {"structure", "rules", "fixes"},
            )
        finally:
            if document_dir.exists():
                rmtree(document_dir)
            if session_dir.exists():
                rmtree(session_dir)

    def test_session_reload_clears_stale_nested_review_summary(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"stale-review-doc-{uuid4().hex[:8]}"
        session_id = f"stale-review-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        tree_path = artifacts_dir / "student-a" / "paper-structure-tree.json"

        engine_state = {
            "artifact": "paper-workflow-state",
            "version": "v1",
            "current_stage": "fixes",
            "recommended_stage": "fixes",
            "allowed_stages": ["structure", "rules", "fixes"],
            "aliases": {"generate": "fixes", "download": "fixes"},
            "blockers": {"structure": [], "rules": [], "fixes": []},
            "facts": {
                "parse_ready": True,
                "structure_ready": True,
                "rules_ready": True,
                "fixes_ready": True,
                "chapter_review_issue_count": 0,
                "chapter_content_review_issue_count": 0,
            },
            "gates": {
                "structure": {
                    "status": "ready",
                    "ready": True,
                    "blockers": [],
                    "source": {
                        "chapter_review_gate_status": "ready",
                        "chapter_content_review_gate_status": "ready",
                    },
                    "summary": {
                        "chapter_review_issue_count": 0,
                        "chapter_content_review_issue_count": 0,
                        "content_issue_count": 1,
                        "resolved_issue_count": 1,
                        "content_review": {
                            "target_count": 42,
                            "review_count": 42,
                            "issue_count": 1,
                        },
                    },
                }
            },
            "artifacts": {"results_dir": str(artifacts_dir)},
        }

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "stale-review.docx",
                    "sha256": "a" * 64,
                    "path": str(document_dir / "stale-review.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(tree_path, {"student": "student-a", "root": {"type": "document", "children": []}})
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "generated_rules_compared",
                    "student": "student-a",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"paper_structure_tree_path": str(tree_path)},
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_passed",
                        "gate_status": "ready",
                        "summary": {
                            "target_count": 43,
                            "review_count": 43,
                            "issue_count": 0,
                            "chapter_issue_count": 0,
                            "content_issue_count": 1,
                            "resolved_issue_count": 1,
                            "content_review": {
                                "target_count": 42,
                                "review_count": 42,
                                "issue_count": 1,
                            },
                        },
                    },
                    "rules": {"status": "rules_ready"},
                    "generation": {"status": "generated"},
                    "validation": {"status": "validated"},
                },
            )

            with patch("app.api.session_utils.formatter_service.get_workflow_state", return_value=engine_state):
                response = TestClient(app).get(f"/api/sessions/{session_id}", params={"token": token})

            self.assertEqual(response.status_code, 200, response.text)
            payload = response.json()
            workflow_summary = payload["workflow_stage_state"]["gates"]["structure"]["summary"]
            session_summary = payload["session"]["structure_ai_review_gate"]["summary"]
            self.assertEqual(workflow_summary["chapter_content_review_issue_count"], 0)
            self.assertNotIn("content_review", workflow_summary)
            self.assertEqual(session_summary["content_issue_count"], 0)
            self.assertEqual(session_summary["chapter_content_review_issue_count"], 0)
            self.assertEqual(session_summary["resolved_issue_count"], 1)
            self.assertNotIn("content_review", session_summary)
        finally:
            if document_dir.exists():
                rmtree(document_dir)
            if session_dir.exists():
                rmtree(session_dir)

    def test_session_endpoint_preserves_generated_structure_issue_details(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"generated-structure-doc-{uuid4().hex[:8]}"
        session_id = f"generated-structure-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        comparison_path = artifacts_dir / "generated-format-comparison.json"

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "generated-structure.docx",
                    "sha256": "8" * 64,
                    "path": str(document_dir / "generated-structure.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                comparison_path,
                _read_generated_structure_mismatch_summary(),
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "generated_rules_compared",
                    "student": "教学材料在线协作与质量管控系统11",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "generated_rule_comparison": {"status": "generated_rules_compared", "summary": {}},
                },
            )

            client = TestClient(app)
            session_response = client.get(f"/api/sessions/{session_id}", params={"token": token})
            self.assertEqual(session_response.status_code, 200, session_response.text)
            session_payload = session_response.json()["session"]
            self.assertEqual(session_payload["status"], "generated_structure_mismatch")
            comparison = session_payload["generated_rule_comparison"]
            self.assertEqual(comparison["status"], "generated_structure_mismatch")
            issues = comparison["summary"]["results"][0]["structure_comparison"]["issues"]
            self.assertEqual([item["issue_type"] for item in issues], ["content_children_mismatch", "caption_binding_mismatch"])
            self.assertEqual(issues[0]["generated_child_count"], 20)
            self.assertEqual(issues[1]["generated_binding"]["bound"], False)
        finally:
            if document_dir.exists():
                rmtree(document_dir)
            if session_dir.exists():
                rmtree(session_dir)

    def test_session_endpoint_preserves_manual_resolution_rules_and_post_checks(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"manual-resolution-doc-{uuid4().hex[:8]}"
        session_id = f"manual-resolution-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        comparison_path = artifacts_dir / "generated-format-comparison.json"

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "manual-resolution.docx",
                    "sha256": "9" * 64,
                    "path": str(document_dir / "manual-resolution.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                comparison_path,
                {
                    "skipped_count": 0,
                    "generated_structure_issue_count": 0,
                    "new_failed_rule_count": 0,
                    "unresolved_rule_count": 1,
                    "remaining_action_queue": [
                        {
                            "status": "unresolved",
                            "rule_id": "reference_entries.content.cited_in_body",
                            "requires_human_approval": True,
                            "manual_resolution": {
                                "resolution_type": "manual_reference_citation_update",
                                "action_label": "人工补齐正文引用",
                                "post_checks": [
                                    "body_citation_present_after_manual_fix",
                                    "rerun_same_format_rule",
                                ],
                            },
                        }
                    ],
                    "manual_resolution_plan": {
                        "schema_version": "generated-manual-resolution-plan.v1",
                        "status": "manual_input_required",
                        "manual_action_count": 1,
                        "groups": [
                            {
                                "resolution_type": "manual_reference_citation_update",
                                "action_label": "人工补齐正文引用",
                                "next_action": "人工补正文引用后重新解析源 DOCX。",
                                "action_count": 1,
                                "rule_ids": ["reference_entries.content.cited_in_body"],
                                "post_checks": [
                                    "body_citation_present_after_manual_fix",
                                    "rerun_same_format_rule",
                                    "compare_generated_format_new_failed_zero",
                                ],
                                "allow_ai_suggestion": True,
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
                    "status": "generated_rules_unresolved",
                    "student": "manual-resolution",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "generated_rule_comparison": {
                        "status": "generated_rules_compared",
                        "summary": {},
                    },
                },
            )

            client = TestClient(app)
            response = client.get(f"/api/sessions/{session_id}", params={"token": token})

            self.assertEqual(response.status_code, 200, response.text)
            summary = response.json()["session"]["generated_rule_comparison"]["summary"]
            group = summary["manual_resolution_plan"]["groups"][0]
            self.assertEqual(group["rule_ids"], ["reference_entries.content.cited_in_body"])
            self.assertEqual(
                group["post_checks"],
                [
                    "body_citation_present_after_manual_fix",
                    "rerun_same_format_rule",
                    "compare_generated_format_new_failed_zero",
                ],
            )
            queue_item = summary["remaining_action_queue"][0]
            self.assertEqual(
                queue_item["manual_resolution"]["post_checks"],
                [
                    "body_citation_present_after_manual_fix",
                    "rerun_same_format_rule",
                ],
            )
        finally:
            if document_dir.exists():
                rmtree(document_dir)
            if session_dir.exists():
                rmtree(session_dir)


if __name__ == "__main__":
    unittest.main()
