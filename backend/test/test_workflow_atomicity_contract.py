from __future__ import annotations

import inspect
import json
import unittest
from pathlib import Path
from shutil import rmtree
from unittest.mock import patch
from uuid import uuid4

FIXTURE_DIR = Path(__file__).resolve().parent / "fixtures"


def _read_generated_structure_mismatch_summary() -> dict:
    return json.loads((FIXTURE_DIR / "generated_structure_mismatch_summary.json").read_text(encoding="utf-8"))


class WorkflowAtomicityContractTests(unittest.TestCase):
    def test_ready_engine_structure_state_refreshes_stale_public_status(self) -> None:
        try:
            from app.api import sessions
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        session = {
            "session_id": f"ready-structure-{uuid4().hex[:8]}",
            "status": "structure_ai_review_blocked",
        }
        stage_state = {
            "facts": {"structure_ready": True},
            "gates": {"structure": {"ready": True, "status": "ready", "blockers": []}},
        }

        with patch("app.api.sessions.save_session") as save_session:
            refreshed = sessions._refresh_ready_structure_session_status(session, stage_state)

        self.assertTrue(refreshed)
        self.assertEqual(session["status"], "structure_ready")
        save_session.assert_called_once_with(session)

    def test_ready_engine_structure_state_keeps_active_review_running_status(self) -> None:
        try:
            from app.api import sessions
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        session = {
            "session_id": f"active-structure-{uuid4().hex[:8]}",
            "status": "structure_ai_review_running",
        }
        stage_state = {
            "facts": {"structure_ready": True},
            "gates": {"structure": {"ready": True, "status": "ready", "blockers": []}},
        }

        with (
            patch("app.api.sessions.find_active_session_task_in", return_value={"task_id": "active-review"}),
            patch("app.api.sessions.save_session") as save_session,
        ):
            refreshed = sessions._refresh_ready_structure_session_status(session, stage_state)

        self.assertFalse(refreshed)
        self.assertEqual(session["status"], "structure_ai_review_running")
        save_session.assert_not_called()

    def test_ready_engine_structure_state_ignores_interrupted_review_task(self) -> None:
        try:
            from app.api import sessions
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        session = {
            "session_id": f"interrupted-structure-{uuid4().hex[:8]}",
            "status": "structure_ai_review_running",
        }
        stage_state = {
            "facts": {"structure_ready": True},
            "gates": {"structure": {"ready": True, "status": "ready", "blockers": []}},
        }

        with (
            patch("app.api.sessions.find_active_session_task_in", return_value=None),
            patch("app.api.sessions.save_session") as save_session,
        ):
            refreshed = sessions._refresh_ready_structure_session_status(session, stage_state)

        self.assertTrue(refreshed)
        self.assertEqual(session["status"], "structure_ready")
        save_session.assert_called_once_with(session)

    def test_workspace_task_registry_covers_main_long_running_tasks(self) -> None:
        try:
            from app.services.tasks import SESSION_WORKSPACE_TASK_KINDS
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        self.assertTrue(
            {
                "parse_document",
                "run_structure_ai_review_batch",
                "run_structure_ai_review",
                "run_rules",
                "run_ai_rules",
                "apply_preview_fixes_and_rerun",
                "generate_document",
                "review_generated_document",
                "validate_document",
            }.issubset(SESSION_WORKSPACE_TASK_KINDS)
        )

    def test_main_task_submitters_block_on_active_workspace_tasks(self) -> None:
        try:
            from app.api import fixes, rules, sessions
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        submitters = [
            sessions.resume_parse_document,
            rules.run_rules,
            rules.run_ai_rules,
            sessions.apply_structure_confirmation,
            sessions.generate_document,
            sessions.review_generated_document,
            sessions.validate_document,
            fixes.apply_preview_fixes_and_rerun,
        ]
        for submitter in submitters:
            with self.subTest(submitter=submitter.__name__):
                source = inspect.getsource(submitter)
                self.assertIn("session_task_lock", source)
                self.assertIn("find_active_workspace_task", source)
                self.assertIn("blocked_by_active_workspace_task_payload", source)

    def test_main_workspace_actions_take_runtime_lock_before_session_mutation(self) -> None:
        try:
            from app.api import fixes, rules, sessions
            from app.services import parse_tasks
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        actions = [
            parse_tasks.run_parse_for_session,
            rules._run_rules_for_session,
            sessions._generate_document_for_session,
            sessions._review_generated_document_action,
            sessions._validate_document_for_session,
            sessions.apply_structure_confirmation,
            fixes._apply_preview_fixes_and_rerun_for_session,
        ]
        for action in actions:
            with self.subTest(action=action.__name__):
                source = inspect.getsource(action)
                self.assertIn("session_task_lock", source)
                self.assertIn("SESSION_WORKSPACE_RUNTIME_LOCK", source)

    def test_main_stage_actions_consult_workflow_stage_facts_before_running(self) -> None:
        try:
            from app.api import fixes, rules, sessions
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        actions = [
            rules._run_rules_for_session,
            fixes._apply_preview_fixes_and_rerun_for_session,
            sessions._generate_document_for_session,
        ]
        for action in actions:
            with self.subTest(action=action.__name__):
                source = inspect.getsource(action)
                self.assertIn("workflow_stage_facts", source)

    def test_stage_reroute_and_post_apply_hooks_consult_workflow_stage_facts(self) -> None:
        try:
            from app.api import rules, sessions
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        for action in (rules.run_rules, sessions.apply_structure_confirmation, sessions._chapter_structure_phase):
            with self.subTest(action=action.__name__):
                source = inspect.getsource(action)
                self.assertIn("workflow_stage_facts", source)

    def test_structure_block_paths_consult_workflow_structure_gate_status(self) -> None:
        try:
            from app.api import fixes, rules, sessions
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        actions = [
            rules._run_rules_for_session,
            fixes._apply_preview_fixes_and_rerun_for_session,
            sessions._generate_document_for_session,
            sessions._chapter_structure_phase,
        ]
        for action in actions:
            with self.subTest(action=action.__name__):
                source = inspect.getsource(action)
                self.assertIn("workflow_structure_gate_status", source)

    def test_chapter_structure_phase_enters_detailed_review_when_only_content_is_blocked(self) -> None:
        try:
            from app.api import sessions
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        with (
            patch.object(sessions, "workflow_stage_facts", return_value={"structure_ready": False}),
            patch.object(
                sessions,
                "workflow_structure_gate_status",
                return_value={
                    "gate_status": "blocked",
                    "gate": {
                        "summary": {
                            "issue_count": 2,
                            "chapter_issue_count": 0,
                            "content_issue_count": 2,
                        }
                    },
                },
            ),
        ):
            phase = sessions._chapter_structure_phase({})

        self.assertTrue(phase["ready"])
        self.assertEqual(phase["stage"], "detailed_structure_review")
        self.assertEqual(phase["chapter_issue_count"], 0)
        self.assertEqual(phase["content_issue_count"], 2)

    def test_chapter_structure_phase_stays_in_chapter_review_when_chapter_is_blocked(self) -> None:
        try:
            from app.api import sessions
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        with (
            patch.object(sessions, "workflow_stage_facts", return_value={"structure_ready": False}),
            patch.object(
                sessions,
                "workflow_structure_gate_status",
                return_value={
                    "gate_status": "blocked",
                    "gate": {
                        "summary": {
                            "issue_count": 1,
                            "chapter_issue_count": 1,
                            "content_issue_count": 0,
                        }
                    },
                },
            ),
        ):
            phase = sessions._chapter_structure_phase({})

        self.assertFalse(phase["ready"])
        self.assertEqual(phase["stage"], "chaptermap_review")

    def test_structure_ai_review_lookup_accepts_content_prefixed_storage(self) -> None:
        try:
            from app.api import sessions
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        stored_key = "content:paper_structure_tree:chapters[4].sections[1].subsections[1]"
        lookup_key = "paper_structure_tree:chapters[4].sections[1].subsections[1]"
        review = {"suggestion": {"verdict": "suggest_change"}}

        resolved_key, resolved_review = sessions._get_structure_ai_review({stored_key: review}, lookup_key)

        self.assertEqual(resolved_key, stored_key)
        self.assertIs(resolved_review, review)

    def test_missing_structure_gate_is_pending_not_ready(self) -> None:
        try:
            from app.api.session_utils import structure_ai_review_gate_status
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        status = structure_ai_review_gate_status({})
        self.assertFalse(status["ready"])
        self.assertTrue(status["pending"])
        self.assertEqual(status["gate_status"], "pending")

    def test_incomplete_structure_gate_is_not_ready(self) -> None:
        try:
            from app.api.session_utils import structure_ai_review_gate_status
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        status = structure_ai_review_gate_status(
            {
                "structure_ai_review_gate": {
                    "gate_status": "ready",
                    "summary": {"issue_count": 0, "target_count": 1, "review_count": 0},
                }
            }
        )

        self.assertFalse(status["ready"])
        self.assertEqual(status["gate_status"], "incomplete")

    def test_accepted_task_payload_exposes_stable_submission_fields(self) -> None:
        try:
            from app.services.tasks import accepted_task_payload
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        queued = accepted_task_payload(
            {
                "task_id": "task-queued",
                "status": "queued",
                "execution": {"mode": "file"},
                "dispatch": {"action": "run_rules"},
                "progress": {"phase": "run_rules"},
                "progress_events": [],
            }
        )
        self.assertEqual(queued["submission_status"], "accepted")
        self.assertEqual(queued["execution_mode"], "file")
        self.assertTrue(queued["poll_required"])

        completed = accepted_task_payload(
            {
                "task_id": "task-completed",
                "status": "completed",
                "execution": {"mode": "inline"},
                "dispatch": {"action": "run_rules"},
                "progress": {"phase": "run_rules"},
                "progress_events": [],
            }
        )
        self.assertEqual(completed["submission_status"], "accepted")
        self.assertEqual(completed["execution_mode"], "inline")
        self.assertFalse(completed["poll_required"])

    def test_session_restore_hydrates_generated_comparison_from_latest_artifact(self) -> None:
        try:
            from app.api import sessions
            from app.core.config import SESSIONS_DIR
            from app.storage.filesystem import read_json, session_record_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        session_id = f"atomicity-{uuid4().hex[:8]}"
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        artifacts_dir.mkdir(parents=True, exist_ok=True)
        comparison_path = artifacts_dir / "generated-format-comparison.json"
        batch = {
            "skipped_count": 0,
            "new_failed_rule_count": 0,
            "source_unchecked_failed_rule_count": 3,
            "unresolved_rule_count": 8,
            "students": [
                {
                    "new_failed_rule_count": 0,
                    "source_unchecked_failed_rule_count": 3,
                    "source_unchecked_failed_rule_ids": ["abstract_zh.content.keywords_in_abstract"],
                }
            ],
        }
        write_json(comparison_path, batch)
        session = {
            "session_id": session_id,
            "document_id": "doc",
            "status": "generated_rules_new_failures",
            "artifacts_dir": str(artifacts_dir),
            "generated_rule_comparison": {
                "status": "generated_rules_new_failures",
                "summary": {
                    "new_failed_rule_count": 7,
                    "students": [{"new_failed_rule_count": 7}],
                },
            },
        }
        write_json(session_record_path(session_id), session)

        try:
            sessions._hydrate_generated_rule_comparison(session)

            hydrated = read_json(session_record_path(session_id))
            self.assertEqual(hydrated["status"], "generated_rules_unresolved")
            summary = hydrated["generated_rule_comparison"]["summary"]
            self.assertEqual(summary["new_failed_rule_count"], 0)
            self.assertEqual(summary["source_unchecked_failed_rule_count"], 3)
            self.assertEqual(summary["students"][0]["source_unchecked_failed_rule_ids"], ["abstract_zh.content.keywords_in_abstract"])
        finally:
            rmtree(session_dir, ignore_errors=True)

    def test_generated_comparison_endpoint_persists_latest_artifact_summary(self) -> None:
        try:
            from app.api import sessions
            from app.core.config import SESSIONS_DIR
            from app.storage.filesystem import read_json, session_record_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        session_id = f"generated-comparison-{uuid4().hex[:8]}"
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        artifacts_dir.mkdir(parents=True, exist_ok=True)
        comparison_path = artifacts_dir / "generated-format-comparison.json"
        current_queue = [
            {"status": "unresolved", "rule_id": f"manual.gate.{index}", "requires_human_approval": True}
            for index in range(5)
        ]
        stale_queue = [
            {"status": "unresolved", "rule_id": f"stale.gate.{index}"}
            for index in range(8)
        ]
        write_json(
            comparison_path,
            {
                "skipped_count": 0,
                "generated_structure_issue_count": 0,
                "new_failed_rule_count": 0,
                "source_unchecked_failed_rule_count": 0,
                "unresolved_rule_count": 5,
                "remaining_action_queue": current_queue,
            },
        )
        write_json(
            session_record_path(session_id),
            {
                "session_id": session_id,
                "status": "generated_rules_new_failures",
                "artifacts_dir": str(artifacts_dir),
                "generated_rule_comparison": {
                    "status": "generated_rules_new_failures",
                    "summary": {
                        "new_failed_rule_count": 1,
                        "unresolved_rule_count": 6,
                        "remaining_action_queue": stale_queue,
                    },
                },
            },
        )

        try:
            response = sessions.get_generated_comparison(session_id)

            summary = response["comparison"]["summary"]
            self.assertEqual(summary["unresolved_rule_count"], 5)
            self.assertEqual(len(summary["remaining_action_queue"]), 5)
            hydrated = read_json(session_record_path(session_id))
            self.assertEqual(hydrated["status"], "generated_rules_unresolved")
            hydrated_summary = hydrated["generated_rule_comparison"]["summary"]
            self.assertEqual(hydrated_summary["new_failed_rule_count"], 0)
            self.assertEqual(hydrated_summary["unresolved_rule_count"], 5)
            self.assertEqual(len(hydrated_summary["remaining_action_queue"]), 5)
        finally:
            rmtree(session_dir, ignore_errors=True)

    def test_session_restore_prioritizes_generated_structure_mismatch(self) -> None:
        try:
            from app.api import sessions
            from app.core.config import SESSIONS_DIR
            from app.storage.filesystem import read_json, session_record_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        session_id = f"structure-mismatch-{uuid4().hex[:8]}"
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        artifacts_dir.mkdir(parents=True, exist_ok=True)
        comparison_path = artifacts_dir / "generated-format-comparison.json"
        batch = _read_generated_structure_mismatch_summary()
        batch["skipped_count"] = 0
        write_json(comparison_path, batch)
        session = {
            "session_id": session_id,
            "document_id": "doc",
            "status": "generated_rules_compared",
            "artifacts_dir": str(artifacts_dir),
            "generated_rule_comparison": {
                "status": "generated_rules_compared",
                "summary": {},
            },
        }
        write_json(session_record_path(session_id), session)

        try:
            sessions._hydrate_generated_rule_comparison(session)

            hydrated = read_json(session_record_path(session_id))
            self.assertEqual(hydrated["status"], "generated_structure_mismatch")
            comparison = hydrated["generated_rule_comparison"]
            self.assertEqual(comparison["status"], "generated_structure_mismatch")
            self.assertEqual(comparison["summary"]["generated_structure_issue_count"], 2)
            student = comparison["summary"]["results"][0]
            issues = student["structure_comparison"]["issues"]
            self.assertEqual([item["issue_type"] for item in issues], ["content_children_mismatch", "caption_binding_mismatch"])
            references_issue = issues[0]
            self.assertEqual(references_issue["source_path"], "back_matter[0]")
            self.assertEqual(references_issue["source_child_count"], 10)
            self.assertEqual(references_issue["generated_child_count"], 20)
            caption_issue = issues[1]
            self.assertEqual(caption_issue["source_path"], "chapters[0].sections[0]")
            self.assertEqual(caption_issue["source_binding"]["bound"], True)
            self.assertEqual(caption_issue["generated_binding"]["bound"], False)
        finally:
            rmtree(session_dir, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
