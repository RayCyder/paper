import unittest
from datetime import datetime, timedelta, timezone
from shutil import rmtree
from unittest.mock import patch
from uuid import uuid4


def _write_ready_parse_artifacts(write_json, artifacts_dir, student: str = "student") -> None:
    student_dir = artifacts_dir / student
    write_json(
        student_dir / "chaptermap.v2.json",
        {
            "schema_version": "chaptermap.v2",
            "summary": {"chapter_count": 1},
            "chapters": [{"number": "1", "title": {"text": "第1章 测试"}, "children": []}],
        },
    )
    write_json(
        student_dir / "paper-structure-tree.json",
        {
            "student": student,
            "indexes": {"node_count": 2, "content_node_count": 1},
            "root": {
                "type": "document",
                "children": [
                    {
                        "type": "body",
                        "id": "body",
                        "children": [],
                    }
                ],
            },
        },
    )


class BackendTaskTimelineContractTests(unittest.TestCase):
    def test_ai_rule_readiness_exposes_audit_stage_events(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import rules
            from app.core.config import TASKS_DIR
            from app.main import app
            from app.storage.filesystem import read_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        result_payload = {
            "status": "ai_rule_readiness_ready",
            "audit_path": "/tmp/ai-rule-readiness-audit.json",
            "audit_markdown_path": "/tmp/ai-rule-readiness-audit.md",
            "summary": {
                "overall_status": "ready_with_warnings",
                "rule_count": 4,
                "engine_counts": {"deterministic": 2, "ai_assisted": 1, "ai_primary": 1},
                "ai_usage_counts": {"none": 2, "review": 1, "judge": 1},
                "readiness_counts": {"ready_for_deterministic_check": 2, "ready_for_ai_primary_judgement": 1},
                "issue_counts": {},
                "warning_counts": {"ai_rule_missing_post_checks": 1},
            },
            "rules": [],
            "report": {"overall_status": "ready_with_warnings"},
        }

        client = TestClient(app)
        try:
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(rules.formatter_service, "audit_ai_rule_readiness", return_value=result_payload),
            ):
                response = client.get("/api/rules/ai-readiness")
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(response.json()["result"]["summary"]["rule_count"], 4)

            task_id = response.json()["task_id"]
            task_response = client.get(f"/api/tasks/{task_id}")
            self.assertEqual(task_response.status_code, 200, task_response.text)
            task = task_response.json()
            phases = [event["phase"] for event in task["progress_events"]]
            self.assertIn("ai_rule_readiness_inputs_ready", phases)
            self.assertIn("ai_rule_readiness_engine_running", phases)
            self.assertIn("ai_rule_readiness_engine_done", phases)
            self.assertIn("ai_rule_readiness_audit_persisted", phases)
            self.assertIn("ai_rule_readiness_ready", phases)
            ready_event = task["progress_events"][-1]
            self.assertEqual(ready_event["rule_count"], 4)
            self.assertEqual(ready_event["engine_counts"]["ai_primary"], 1)
            self.assertEqual(ready_event["warning_counts"]["ai_rule_missing_post_checks"], 1)
            persisted_event = next(
                event for event in task["progress_events"] if event["phase"] == "ai_rule_readiness_audit_persisted"
            )
            self.assertTrue(persisted_event["has_audit"])
            self.assertNotIn("audit_path", persisted_event)
            self.assertNotIn("deepseek_api_key", ready_event)
            self.assertEqual(task["result"]["summary"]["overall_status"], "ready_with_warnings")
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("artifact") == "format-rule-definition":
                    task_path.unlink(missing_ok=True)

    def test_ai_rule_readiness_worker_action_is_registered_and_replayable(self) -> None:
        try:
            from app.api import rules
            from app.core.config import TASKS_DIR
            from app.services.tasks import create_task, registered_task_actions, run_task_worker_once
            from app.storage.filesystem import read_json, task_message_path
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        result_payload = {
            "status": "ai_rule_readiness_ready",
            "audit_path": "/tmp/ai-rule-readiness-audit.json",
            "audit_markdown_path": "/tmp/ai-rule-readiness-audit.md",
            "summary": {
                "overall_status": "ready",
                "rule_count": 5,
                "engine_counts": {"deterministic": 3, "ai_primary": 2},
                "ai_usage_counts": {"none": 3, "judge": 2},
                "readiness_counts": {"ready_for_ai_primary_judgement": 2},
                "issue_counts": {},
                "warning_counts": {},
            },
            "rules": [],
        }
        task = create_task(
            "audit_ai_rule_readiness",
            context={"scope": "global", "artifact": "format-rule-definition"},
            dispatch={
                "action": rules.AUDIT_AI_RULE_READINESS_ACTION,
                "payload": {
                    "scope": "global",
                    "artifact": "format-rule-definition",
                    "prompt": "private prompt",
                    "audit_path": "/tmp/private-audit.json",
                },
            },
            phase="audit_ai_rule_readiness",
            execution_mode="broker",
            status="queued",
        )
        task_id = task["task_id"]

        try:
            self.assertIn(rules.AUDIT_AI_RULE_READINESS_ACTION, registered_task_actions())
            message = read_json(task_message_path(task_id))
            self.assertEqual(message["handler_status"], "registered")
            self.assertNotIn("private prompt", str(message))
            self.assertNotIn("/tmp/private-audit.json", str(message))

            with patch.object(rules.formatter_service, "audit_ai_rule_readiness", return_value=result_payload):
                worker_result = run_task_worker_once(worker_id="worker:ai-readiness-test", limit=10)

            processed_ids = {item["task_id"] for item in worker_result["processed"]}
            self.assertIn(task_id, processed_ids)
            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task_payload["status"], "completed")
            self.assertEqual(task_payload["dispatch"]["handler_status"], "registered")
            self.assertEqual(task_payload["execution"]["worker_id"], "worker:ai-readiness-test")
            self.assertEqual(task_payload["result"]["summary"]["rule_count"], 5)
            phases = [event["phase"] for event in task_payload["progress_events"]]
            self.assertIn("task_claimed", phases)
            self.assertIn("ai_rule_readiness_inputs_ready", phases)
            self.assertIn("ai_rule_readiness_engine_running", phases)
            self.assertIn("ai_rule_readiness_engine_done", phases)
            self.assertIn("ai_rule_readiness_audit_persisted", phases)
            self.assertIn("ai_rule_readiness_ready", phases)
            ready_event = task_payload["progress_events"][-1]
            self.assertEqual(ready_event["rule_count"], 5)
            self.assertNotIn("audit_path", ready_event)
            self.assertNotIn("prompt", str(task_payload["dispatch"]))

            completed_message = read_json(task_message_path(task_id))
            self.assertEqual(completed_message["status"], "completed")
            self.assertEqual(completed_message["handler_status"], "registered")
        finally:
            (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
            task_message_path(task_id).unlink(missing_ok=True)

    def test_file_task_backend_queues_dispatch_for_worker_replay(self) -> None:
        try:
            from app.core.config import TASKS_DIR
            from app.services.tasks import (
                register_task_action,
                run_task_worker_once,
                submit_tracked_task,
                unregister_task_action,
            )
            from app.storage.filesystem import read_json, task_message_path
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        action_name = f"file_backend_contract_{uuid4().hex[:8]}"

        def handler(dispatch: dict[str, object], task_id: str) -> dict[str, object]:
            payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
            return {
                "status": "file_backend_replayed",
                "task_id": task_id,
                "session_id": payload.get("session_id"),
            }

        register_task_action(action_name, handler)
        submitted = None
        try:
            with patch("app.services.tasks.TASK_BACKEND", "file"):
                submitted = submit_tracked_task(
                    action_name,
                    lambda: {"status": "should_not_run_inline"},
                    context={
                        "session_id": "file-backend-session",
                        "share_token": "private-token",
                    },
                    dispatch={
                        "action": action_name,
                        "payload": {
                            "session_id": "file-backend-session",
                            "share_token": "private-token",
                            "artifact_path": "/tmp/private-file-backend.json",
                            "prompt": "private prompt",
                        },
                    },
                    phase=action_name,
                )

            task_id = submitted.accepted["task_id"]
            self.assertEqual(submitted.accepted["status"], "queued")
            self.assertEqual(submitted.accepted["execution"]["mode"], "file")
            self.assertIsNone(read_json(TASKS_DIR / f"{task_id}.json").get("result"))
            queued_message = read_json(task_message_path(task_id))
            self.assertEqual(queued_message["status"], "queued")
            self.assertEqual(queued_message["handler_status"], "registered")
            self.assertNotIn("private-token", str(queued_message))
            self.assertNotIn("/tmp/private-file-backend.json", str(queued_message))
            self.assertNotIn("private prompt", str(queued_message))

            worker_result = run_task_worker_once(worker_id="worker:file-backend-test", limit=5)
            processed_ids = {item["task_id"] for item in worker_result["processed"]}
            self.assertIn(task_id, processed_ids)
            completed = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(completed["status"], "completed")
            self.assertEqual(completed["result"]["status"], "file_backend_replayed")
            self.assertEqual(completed["result"]["session_id"], "file-backend-session")
            self.assertEqual(completed["execution"]["worker_id"], "worker:file-backend-test")
            self.assertEqual(read_json(task_message_path(task_id))["status"], "completed")
        finally:
            unregister_task_action(action_name)
            if submitted is not None:
                task_id = submitted.accepted["task_id"]
                (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
                task_message_path(task_id).unlink(missing_ok=True)

    def test_run_rules_worker_action_writes_session_and_sanitizes_dispatch(self) -> None:
        try:
            from app.api import rules
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services.tasks import create_task, registered_task_actions, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"rules-worker-doc-{uuid4().hex[:8]}"
        session_id = f"rules-worker-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        result_payload = {
            "status": "rules_ready",
            "format_check_batch_path": str(artifacts_dir / "format-check-batch.json"),
            "summary": {"issue_count": 2},
        }

        try:
            _write_ready_parse_artifacts(write_json, artifacts_dir, "rules-worker")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "rules-worker.docx",
                    "sha256": "3" * 64,
                    "path": str(document_dir / "rules-worker.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "parse_done",
                    "student": "rules-worker",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"paper_structure_tree_path": str(artifacts_dir / "rules-worker" / "paper-structure-tree.json")},
                },
            )
            task = create_task(
                rules.RUN_RULES_ACTION,
                context={"session_id": session_id, "document_id": document_id, "share_token": token},
                dispatch={
                    "action": rules.RUN_RULES_ACTION,
                    "payload": {
                        "session_id": session_id,
                        "share_token": token,
                        "artifact_path": str(artifacts_dir / "private.json"),
                        "prompt": "private prompt",
                    },
                },
                phase=rules.RUN_RULES_ACTION,
                execution_mode="broker",
                status="queued",
            )
            task_id = task["task_id"]

            self.assertIn(rules.RUN_RULES_ACTION, registered_task_actions())
            queued_message = read_json(task_message_path(task_id))
            self.assertEqual(queued_message["handler_status"], "registered")
            self.assertEqual(queued_message["payload"]["session_id"], session_id)
            self.assertNotIn("share_token", str(queued_message))
            self.assertNotIn("private prompt", str(queued_message))
            self.assertNotIn(str(artifacts_dir), str(queued_message))

            with (
                patch.object(rules.formatter_service, "run_rules", return_value=result_payload) as run_rules,
                patch.object(rules, "workflow_stage_facts", return_value={"parse_ready": True, "structure_ready": True}),
            ):
                worker_result = run_task_worker_once(worker_id="worker:run-rules-test", limit=10)

            processed_ids = {item["task_id"] for item in worker_result["processed"]}
            self.assertIn(task_id, processed_ids)
            run_rules.assert_called_once()
            self.assertEqual(run_rules.call_args.kwargs["results_dir"], artifacts_dir)
            self.assertEqual(run_rules.call_args.kwargs["rule_scope"], "all")
            self.assertTrue(run_rules.call_args.kwargs["ai_options"].use_ai)
            self.assertNotIn("content_map_overrides", run_rules.call_args.kwargs)
            self.assertNotIn("chapter_map_overrides", run_rules.call_args.kwargs)

            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task_payload["status"], "completed")
            self.assertEqual(task_payload["execution"]["worker_id"], "worker:run-rules-test")
            self.assertEqual(task_payload["result"]["status"], "rules_ready")
            phases = [event["phase"] for event in task_payload["progress_events"]]
            self.assertIn("task_claimed", phases)
            self.assertIn("rules_prepare_inputs", phases)
            self.assertIn("rules_engine_running", phases)
            self.assertIn("rules_report_persisting", phases)
            self.assertIn("rules_report_ready", phases)

            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["status"], "rules_ready")
            self.assertEqual(saved_session["rules"]["summary"]["issue_count"], 2)
            completed_message = read_json(task_message_path(task_id))
            self.assertEqual(completed_message["status"], "completed")
            self.assertNotIn("share_token", str(completed_message))
        finally:
            if "task_id" in locals():
                (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
                task_message_path(task_id).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_run_rules_blocks_when_parse_artifacts_are_missing(self) -> None:
        try:
            from app.api import rules
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services.tasks import create_task, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"rules-missing-parse-doc-{uuid4().hex[:8]}"
        session_id = f"rules-missing-parse-session-{uuid4().hex[:8]}"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "rules-missing-parse.docx",
                    "sha256": "8" * 64,
                    "path": str(document_dir / "rules-missing-parse.docx"),
                    "created_at": now_iso(),
                    "share_token": uuid4().hex,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "parse_done",
                    "student": "rules-missing-parse",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {},
                },
            )
            task = create_task(
                rules.RUN_RULES_ACTION,
                context={"session_id": session_id, "document_id": document_id},
                dispatch={"action": rules.RUN_RULES_ACTION, "payload": {"session_id": session_id}},
                phase=rules.RUN_RULES_ACTION,
                execution_mode="broker",
                status="queued",
            )
            task_id = task["task_id"]

            with patch.object(rules.formatter_service, "run_rules") as run_rules:
                worker_result = run_task_worker_once(worker_id="worker:rules-missing-parse-test", limit=10)

            self.assertIn(task_id, {item["task_id"] for item in worker_result["processed"]})
            run_rules.assert_not_called()
            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task_payload["result"]["status"], "rules_blocked_by_missing_parse")
            self.assertEqual(task_payload["result"]["gate_status"], "blocked_by_missing_parse")
            self.assertEqual(task_payload["result"]["summary"]["reason"], "parse_artifacts_missing")
            self.assertIn("rules_blocked_by_missing_parse", [event["phase"] for event in task_payload["progress_events"]])
            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["status"], "rules_blocked_by_missing_parse")
        finally:
            if "task_id" in locals():
                (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
                task_message_path(task_id).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_auto_run_rules_submits_generate_task_after_rules_ready(self) -> None:
        try:
            from app.api import rules
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services.tasks import create_task, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"rules-auto-generate-doc-{uuid4().hex[:8]}"
        session_id = f"rules-auto-generate-session-{uuid4().hex[:8]}"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        result_payload = {
            "status": "rules_ready",
            "format_check_batch_path": str(artifacts_dir / "format-check-batch.json"),
            "summary": {"issue_count": 0},
        }
        auto_generate_payload = {
            "status": "completed",
            "task_id": f"generate-task-{uuid4().hex[:8]}",
            "poll_required": False,
        }

        try:
            _write_ready_parse_artifacts(write_json, artifacts_dir, "rules-auto-generate")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "rules-auto-generate.docx",
                    "sha256": "a" * 64,
                    "path": str(document_dir / "rules-auto-generate.docx"),
                    "created_at": now_iso(),
                    "share_token": uuid4().hex,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_ai_review_passed",
                    "student": "rules-auto-generate",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {
                        "paper_structure_tree_path": str(
                            artifacts_dir / "rules-auto-generate" / "paper-structure-tree.json"
                        )
                    },
                    "structure_ai_review_gate": {"gate_status": "ready", "status": "structure_ai_review_passed"},
                },
            )
            task = create_task(
                rules.RUN_RULES_ACTION,
                context={"session_id": session_id, "document_id": document_id},
                dispatch={
                    "action": rules.RUN_RULES_ACTION,
                    "payload": {
                        "session_id": session_id,
                        "trigger": "auto_after_structure_ai_review_passed",
                    },
                },
                phase=rules.RUN_RULES_ACTION,
                execution_mode="broker",
                status="queued",
            )

            with (
                patch.object(rules.formatter_service, "run_rules", return_value=result_payload),
                patch.object(rules, "workflow_stage_facts", return_value={"parse_ready": True, "structure_ready": True}),
                patch.object(rules, "_submit_auto_generate_task", return_value=auto_generate_payload) as submit_generate,
            ):
                worker_result = run_task_worker_once(
                    worker_id="worker:auto-generate-test",
                    limit=1,
                    task_ids=[task["task_id"]],
                )

            self.assertIn(task["task_id"], {item["task_id"] for item in worker_result["processed"]})
            submit_generate.assert_called_once_with(session_id, trigger="auto_after_rules_ready")
            task_payload = read_json(TASKS_DIR / f"{task['task_id']}.json")
            self.assertEqual(task_payload["result"]["status"], "rules_ready")
            self.assertEqual(task_payload["result"]["auto_generate_task_id"], auto_generate_payload["task_id"])
            phases = [event["phase"] for event in task_payload["progress_events"]]
            self.assertIn("rules_auto_generate_submitting", phases)
            self.assertIn("rules_auto_generate_submitted", phases)
        finally:
            if "task" in locals():
                (TASKS_DIR / f"{task['task_id']}.json").unlink(missing_ok=True)
                task_message_path(task["task_id"]).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_run_rules_worker_action_marks_session_failed_on_error(self) -> None:
        try:
            from app.api import rules
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services.tasks import create_task, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"rules-worker-fail-doc-{uuid4().hex[:8]}"
        session_id = f"rules-worker-fail-session-{uuid4().hex[:8]}"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"

        try:
            _write_ready_parse_artifacts(write_json, artifacts_dir, "rules-worker-fail")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "rules-worker-fail.docx",
                    "sha256": "4" * 64,
                    "path": str(document_dir / "rules-worker-fail.docx"),
                    "created_at": now_iso(),
                    "share_token": uuid4().hex,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "parse_done",
                    "student": "rules-worker-fail",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"paper_structure_tree_path": str(artifacts_dir / "rules-worker-fail" / "paper-structure-tree.json")},
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_passed",
                        "gate_status": "ready",
                        "summary": {"issue_count": 0},
                        "issues": [],
                    },
                },
            )
            task = create_task(
                rules.RUN_RULES_ACTION,
                context={"session_id": session_id, "document_id": document_id},
                dispatch={"action": rules.RUN_RULES_ACTION, "payload": {"session_id": session_id}},
                phase=rules.RUN_RULES_ACTION,
                execution_mode="broker",
                status="queued",
            )
            task_id = task["task_id"]

            with patch.object(rules.formatter_service, "run_rules", side_effect=RuntimeError("rules boom")):
                worker_result = run_task_worker_once(
                    worker_id="worker:run-rules-fail-test",
                    limit=10,
                    task_ids=[task_id],
                )

            failed_ids = {item["task_id"] for item in worker_result["failed"]}
            self.assertIn(task_id, failed_ids)
            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task_payload["status"], "failed")
            self.assertEqual(task_payload["error"]["type"], "RuntimeError")
            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["status"], "rules_failed")
        finally:
            if "task_id" in locals():
                (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
                task_message_path(task_id).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_fix_rerun_worker_action_writes_session_and_sanitizes_dispatch(self) -> None:
        try:
            from app.api import fixes
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services.tasks import create_task, registered_task_actions, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"fix-rerun-worker-doc-{uuid4().hex[:8]}"
        session_id = f"fix-rerun-worker-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        preview_path = artifacts_dir / "fix-plan-preview.json"
        post_check_plan = {"status": "ready", "rule_checks": ["table_caption.sequence"], "audit_checks": []}
        application_payload = {
            "status": "fix_plan_applied",
            "post_check_plan": post_check_plan,
        }
        generation_payload = {"status": "generated", "generated_docx_batch_path": "generated-batch.json"}
        validation_payload = {"status": "validated"}
        comparison_payload = {"status": "generated_rules_ready"}

        try:
            _write_ready_parse_artifacts(write_json, artifacts_dir, "fix-rerun-worker")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "fix-rerun-worker.docx",
                    "sha256": "5" * 64,
                    "path": str(document_dir / "fix-rerun-worker.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "fix_rerun_queued",
                    "student": "fix-rerun-worker",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"paper_structure_tree_path": str(artifacts_dir / "fix-rerun-worker" / "paper-structure-tree.json")},
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_passed",
                        "gate_status": "ready",
                        "summary": {"issue_count": 0},
                        "issues": [],
                    },
                    "rules": {"format_check_batch_path": str(artifacts_dir / "format-check-batch.json")},
                    "fix_preview": {"preview_path": str(preview_path)},
                    "fix_rerun_request": {
                        "approved_preview_ids": ["fix-1"],
                        "approve_all_preview_ready": False,
                        "strict": True,
                        "strict_level": "normal",
                        "table_fill_mode": "structured-cells",
                        "template_docx": None,
                    },
                },
            )
            task = create_task(
                fixes.APPLY_PREVIEW_AND_RERUN_ACTION,
                context={"session_id": session_id, "document_id": document_id, "share_token": token},
                dispatch={
                    "action": fixes.APPLY_PREVIEW_AND_RERUN_ACTION,
                    "payload": {
                        "session_id": session_id,
                        "share_token": token,
                        "artifact_path": str(artifacts_dir / "private.json"),
                        "prompt": "private prompt",
                    },
                },
                phase=fixes.APPLY_PREVIEW_AND_RERUN_ACTION,
                execution_mode="broker",
                status="queued",
            )
            task_id = task["task_id"]

            self.assertIn(fixes.APPLY_PREVIEW_AND_RERUN_ACTION, registered_task_actions())
            queued_message = read_json(task_message_path(task_id))
            self.assertEqual(queued_message["handler_status"], "registered")
            self.assertEqual(queued_message["payload"]["session_id"], session_id)
            self.assertNotIn("share_token", str(queued_message))
            self.assertNotIn("private prompt", str(queued_message))
            self.assertNotIn(str(artifacts_dir), str(queued_message))

            with (
                patch.object(fixes.formatter_service, "apply_fix_plan", return_value=application_payload) as apply_plan,
                patch.object(fixes.formatter_service, "generate_document", return_value=generation_payload) as generate,
                patch.object(fixes.formatter_service, "validate_document", return_value=validation_payload) as validate,
                patch.object(fixes.formatter_service, "compare_generated_rules", return_value=comparison_payload) as compare,
            ):
                worker_result = run_task_worker_once(worker_id="worker:fix-rerun-test", limit=10)

            processed_ids = {item["task_id"] for item in worker_result["processed"]}
            self.assertIn(task_id, processed_ids)
            apply_plan.assert_called_once()
            self.assertEqual(apply_plan.call_args.kwargs["results_dir"], artifacts_dir)
            self.assertEqual(apply_plan.call_args.kwargs["preview_path"], preview_path)
            self.assertEqual(apply_plan.call_args.kwargs["approved_preview_ids"], ["fix-1"])
            generate.assert_called_once()
            self.assertTrue(generate.call_args.kwargs["generation_options"].strict)
            self.assertNotIn("content_map_overrides", generate.call_args.kwargs)
            validate.assert_called_once()
            compare.assert_called_once()
            self.assertTrue(compare.call_args.kwargs["ai_options"].use_ai)
            self.assertEqual(
                compare.call_args.kwargs["source_format_batch_path"],
                str(artifacts_dir / "format-check-batch.json"),
            )

            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task_payload["status"], "completed")
            self.assertEqual(task_payload["execution"]["worker_id"], "worker:fix-rerun-test")
            self.assertEqual(task_payload["result"]["application"]["post_check_plan"], post_check_plan)
            phases = [event["phase"] for event in task_payload["progress_events"]]
            self.assertIn("task_claimed", phases)
            self.assertIn("fix_apply_preview_running", phases)
            self.assertIn("fix_generate_document_running", phases)
            self.assertIn("fix_validate_document_running", phases)
            self.assertIn("fix_compare_generated_rules_running", phases)

            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["status"], "generated_rules_ready")
            self.assertEqual(saved_session["fix_post_check_plan"], post_check_plan)
            self.assertEqual(saved_session["generation"]["status"], "generated")
            self.assertEqual(saved_session["generated_rule_comparison"]["status"], "generated_rules_ready")
            completed_message = read_json(task_message_path(task_id))
            self.assertEqual(completed_message["status"], "completed")
            self.assertNotIn("share_token", str(completed_message))
        finally:
            if "task_id" in locals():
                (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
                task_message_path(task_id).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_fix_rerun_blocks_generation_when_parse_artifacts_are_missing(self) -> None:
        try:
            from app.api import fixes
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services.tasks import create_task, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"fix-rerun-missing-parse-doc-{uuid4().hex[:8]}"
        session_id = f"fix-rerun-missing-parse-session-{uuid4().hex[:8]}"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        application_payload = {"status": "fix_plan_applied", "post_check_plan": {}}

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "fix-rerun-missing-parse.docx",
                    "sha256": "0" * 64,
                    "path": str(document_dir / "fix-rerun-missing-parse.docx"),
                    "created_at": now_iso(),
                    "share_token": uuid4().hex,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "fix_rerun_queued",
                    "student": "fix-rerun-missing-parse",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {},
                    "fix_preview": {"preview_path": str(artifacts_dir / "preview.json")},
                    "fix_rerun_request": {"approved_preview_ids": ["fix-1"]},
                },
            )
            task = create_task(
                fixes.APPLY_PREVIEW_AND_RERUN_ACTION,
                context={"session_id": session_id, "document_id": document_id},
                dispatch={"action": fixes.APPLY_PREVIEW_AND_RERUN_ACTION, "payload": {"session_id": session_id}},
                phase=fixes.APPLY_PREVIEW_AND_RERUN_ACTION,
                execution_mode="broker",
                status="queued",
            )
            task_id = task["task_id"]

            with (
                patch.object(fixes.formatter_service, "apply_fix_plan", return_value=application_payload),
                patch.object(fixes.formatter_service, "generate_document") as generate,
                patch.object(fixes.formatter_service, "validate_document") as validate,
                patch.object(fixes.formatter_service, "compare_generated_rules") as compare,
            ):
                worker_result = run_task_worker_once(worker_id="worker:fix-rerun-missing-parse-test", limit=10)

            self.assertIn(task_id, {item["task_id"] for item in worker_result["processed"]})
            generate.assert_not_called()
            validate.assert_not_called()
            compare.assert_not_called()
            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task_payload["result"]["generation"]["status"], "fix_generation_blocked_by_missing_parse")
            phases = [event["phase"] for event in task_payload["progress_events"]]
            self.assertIn("fix_generate_blocked_by_missing_parse", phases)
            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["status"], "fix_generation_blocked_by_missing_parse")
        finally:
            if "task_id" in locals():
                (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
                task_message_path(task_id).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_fix_rerun_blocks_generation_when_structure_ai_review_is_blocked(self) -> None:
        try:
            from app.api import fixes
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services.tasks import create_task, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"fix-rerun-structure-block-doc-{uuid4().hex[:8]}"
        session_id = f"fix-rerun-structure-block-session-{uuid4().hex[:8]}"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        application_payload = {"status": "fix_plan_applied", "post_check_plan": {}}

        try:
            _write_ready_parse_artifacts(write_json, artifacts_dir, "fix-rerun-structure-block")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "fix-rerun-structure-block.docx",
                    "sha256": "1" * 64,
                    "path": str(document_dir / "fix-rerun-structure-block.docx"),
                    "created_at": now_iso(),
                    "share_token": uuid4().hex,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "fix_rerun_queued",
                    "student": "fix-rerun-structure-block",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"paper_structure_tree_path": str(artifacts_dir / "fix-rerun-structure-block" / "paper-structure-tree.json")},
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_blocked",
                        "gate_status": "blocked",
                        "summary": {"issue_count": 2},
                        "issues": [{"issue_id": "structure-ai-review:one"}],
                    },
                    "fix_preview": {"preview_path": str(artifacts_dir / "preview.json")},
                    "fix_rerun_request": {"approved_preview_ids": ["fix-1"]},
                },
            )
            task = create_task(
                fixes.APPLY_PREVIEW_AND_RERUN_ACTION,
                context={"session_id": session_id, "document_id": document_id},
                dispatch={"action": fixes.APPLY_PREVIEW_AND_RERUN_ACTION, "payload": {"session_id": session_id}},
                phase=fixes.APPLY_PREVIEW_AND_RERUN_ACTION,
                execution_mode="broker",
                status="queued",
            )
            task_id = task["task_id"]

            with (
                patch.object(fixes.formatter_service, "apply_fix_plan", return_value=application_payload),
                patch.object(fixes.formatter_service, "generate_document") as generate,
                patch.object(fixes.formatter_service, "validate_document") as validate,
                patch.object(fixes.formatter_service, "compare_generated_rules") as compare,
            ):
                worker_result = run_task_worker_once(worker_id="worker:fix-rerun-structure-block-test", limit=10)

            self.assertIn(task_id, {item["task_id"] for item in worker_result["processed"]})
            generate.assert_not_called()
            validate.assert_not_called()
            compare.assert_not_called()
            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            generation = task_payload["result"]["generation"]
            self.assertEqual(generation["status"], "fix_generation_blocked_by_structure_ai_review")
            self.assertEqual(generation["summary"]["blocking_structure_issue_count"], 2)
            phases = [event["phase"] for event in task_payload["progress_events"]]
            self.assertIn("fix_generate_blocked_by_structure_ai_review", phases)
            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["status"], "fix_generation_blocked_by_structure_ai_review")
        finally:
            if "task_id" in locals():
                (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
                task_message_path(task_id).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_fix_rerun_worker_action_marks_session_failed_on_error(self) -> None:
        try:
            from app.api import fixes
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services.tasks import create_task, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"fix-rerun-fail-doc-{uuid4().hex[:8]}"
        session_id = f"fix-rerun-fail-session-{uuid4().hex[:8]}"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "fix-rerun-fail.docx",
                    "sha256": "6" * 64,
                    "path": str(document_dir / "fix-rerun-fail.docx"),
                    "created_at": now_iso(),
                    "share_token": uuid4().hex,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "fix_rerun_queued",
                    "student": "fix-rerun-fail",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {},
                    "fix_preview": {},
                    "fix_rerun_request": {"approved_preview_ids": ["fix-1"]},
                },
            )
            task = create_task(
                fixes.APPLY_PREVIEW_AND_RERUN_ACTION,
                context={"session_id": session_id, "document_id": document_id},
                dispatch={"action": fixes.APPLY_PREVIEW_AND_RERUN_ACTION, "payload": {"session_id": session_id}},
                phase=fixes.APPLY_PREVIEW_AND_RERUN_ACTION,
                execution_mode="broker",
                status="queued",
            )
            task_id = task["task_id"]

            with patch.object(fixes.formatter_service, "apply_fix_plan", side_effect=RuntimeError("fix boom")):
                worker_result = run_task_worker_once(worker_id="worker:fix-rerun-fail-test", limit=10)

            failed_ids = {item["task_id"] for item in worker_result["failed"]}
            self.assertIn(task_id, failed_ids)
            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task_payload["status"], "failed")
            self.assertEqual(task_payload["error"]["type"], "RuntimeError")
            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["status"], "fix_rerun_failed")
        finally:
            if "task_id" in locals():
                (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
                task_message_path(task_id).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_session_task_timeline_requires_token_and_hides_result_by_default(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.services.tasks import complete_task, create_task, heartbeat_task, update_task_progress
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"timeline-doc-{uuid4().hex[:8]}"
        session_id = f"timeline-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "timeline.docx",
                    "sha256": "2" * 64,
                    "path": str(document_dir / "timeline.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "rules_ready",
                    "student": "timeline",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(session_dir / "artifacts"),
                    "parse": {},
                },
            )
            task = create_task(
                "run_rules",
                context={"document_id": document_id, "paper_id": document_id, "session_id": session_id},
                phase="run_rules",
            )
            update_task_progress(task["task_id"], {"phase": "rules_loading", "rule_count": 12})
            heartbeat_task(task["task_id"], worker_id="test-worker:timeline")
            update_task_progress(task["task_id"], {"phase": "rules_done", "violation_count": 3})
            complete_task(
                task["task_id"],
                {
                    "status": "rules_ready",
                    "format_check_batch_path": "batch.json",
                    "provider_result": {
                        "provider": "mock",
                        "token_usage": {
                            "provider": "mock",
                            "prompt_type": "rule_check",
                            "source": "provider_usage",
                            "provider_usage_available": True,
                            "provider_prompt_tokens": 11,
                            "provider_completion_tokens": 7,
                            "provider_total_tokens": 18,
                            "estimated_prompt_tokens": 10,
                            "estimated_completion_tokens": 6,
                            "estimated_total_tokens": 16,
                            "prompt_chars": 40,
                            "completion_chars": 24,
                            "total_chars": 64,
                            "elapsed_seconds": 1.25,
                        },
                    },
                },
            )

            client = TestClient(app)
            denied_timeline = client.get(f"/api/sessions/{session_id}/tasks")
            self.assertEqual(denied_timeline.status_code, 403, denied_timeline.text)

            timeline = client.get(f"/api/sessions/{session_id}/tasks", params={"token": token})
            self.assertEqual(timeline.status_code, 200, timeline.text)
            timeline_payload = timeline.json()
            self.assertEqual(timeline_payload["session_id"], session_id)
            self.assertEqual(len(timeline_payload["tasks"]), 1)
            task_summary = timeline_payload["tasks"][0]
            self.assertEqual(task_summary["task_id"], task["task_id"])
            self.assertEqual(task_summary["status"], "completed")
            self.assertTrue(task_summary["has_result"])
            self.assertNotIn("result", task_summary)
            self.assertEqual(task_summary["execution"]["worker_id"], "test-worker:timeline")
            self.assertEqual(task_summary["token_usage_summary"]["record_count"], 1)
            self.assertEqual(task_summary["token_usage_summary"]["provider_total_tokens"], 18)
            self.assertEqual(task_summary["token_usage_summary"]["estimated_total_tokens"], 16)
            self.assertIsInstance(task_summary["execution"]["heartbeat_at"], str)
            self.assertIsInstance(task_summary["execution"]["lease_seconds"], int)
            self.assertIsInstance(task_summary["execution"]["lease_expires_at"], str)
            self.assertEqual(
                [event["phase"] for event in task_summary["progress_events"]],
                ["run_rules", "rules_loading", "rules_done"],
            )
            self.assertEqual(task_summary["progress_events"][1]["rule_count"], 12)

            timeline_with_result = client.get(
                f"/api/sessions/{session_id}/tasks",
                params={"token": token, "include_result": "true"},
            )
            self.assertEqual(timeline_with_result.status_code, 200, timeline_with_result.text)
            self.assertEqual(
                timeline_with_result.json()["tasks"][0]["result"]["format_check_batch_path"],
                "batch.json",
            )
            self.assertEqual(
                timeline_with_result.json()["tasks"][0]["token_usage_summary"]["providers"],
                {"mock": 1},
            )
            self.assertEqual(timeline_with_result.json()["tasks"][0]["progress_events"][2]["violation_count"], 3)

            denied_task = client.get(f"/api/tasks/{task['task_id']}")
            self.assertEqual(denied_task.status_code, 403, denied_task.text)
            task_response = client.get(f"/api/tasks/{task['task_id']}", params={"token": token})
            self.assertEqual(task_response.status_code, 200, task_response.text)
            self.assertEqual(task_response.json()["result"]["status"], "rules_ready")
            self.assertEqual(task_response.json()["token_usage_summary"]["prompt_types"], {"rule_check": 1})
            self.assertEqual(task_response.json()["execution"]["worker_id"], "test-worker:timeline")
            self.assertEqual(task_response.json()["progress_events"][2]["phase"], "rules_done")
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_session_summary_aggregates_token_usage_across_session_tasks(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.services.tasks import complete_task, create_task
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"session-token-doc-{uuid4().hex[:8]}"
        session_id = f"session-token-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "session-token.docx",
                    "sha256": "3" * 64,
                    "path": str(document_dir / "session-token.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "rules_ready",
                    "student": "session-token",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(session_dir / "artifacts"),
                    "parse": {},
                },
            )
            first = create_task(
                "run_structure_ai_review_batch",
                context={"document_id": document_id, "paper_id": document_id, "session_id": session_id},
                phase="structure_ai_review",
            )
            complete_task(
                first["task_id"],
                {
                    "status": "structure_ready",
                    "provider_result": {
                        "token_usage": {
                            "provider": "deepseek-api",
                            "prompt_type": "single_structure_review:subsection",
                            "provider_usage_available": True,
                            "provider_prompt_tokens": 100,
                            "provider_completion_tokens": 20,
                            "provider_total_tokens": 120,
                            "estimated_total_tokens": 110,
                            "elapsed_seconds": 2.5,
                        },
                    },
                },
            )
            second = create_task(
                "review_generated_document",
                context={"document_id": document_id, "paper_id": document_id, "session_id": session_id},
                phase="generated_review",
            )
            complete_task(
                second["task_id"],
                {
                    "status": "generated_rules_compared",
                    "provider_result": {
                        "token_usage": {
                            "provider": "deepseek-api",
                            "prompt_type": "generated_format_review",
                            "provider_usage_available": True,
                            "provider_prompt_tokens": 30,
                            "provider_completion_tokens": 5,
                            "provider_total_tokens": 35,
                            "estimated_total_tokens": 40,
                            "elapsed_seconds": 1.25,
                        },
                    },
                },
            )

            client = TestClient(app)
            denied = client.get(f"/api/sessions/{session_id}")
            self.assertEqual(denied.status_code, 403, denied.text)
            response = client.get(f"/api/sessions/{session_id}", params={"token": token})
            self.assertEqual(response.status_code, 200, response.text)
            usage = response.json()["session"]["token_usage_summary"]
            self.assertEqual(usage["task_count"], 2)
            self.assertEqual(usage["token_task_count"], 2)
            self.assertEqual(usage["record_count"], 2)
            self.assertEqual(usage["provider_total_tokens"], 155)
            self.assertEqual(usage["estimated_total_tokens"], 150)
            self.assertEqual(usage["elapsed_seconds"], 3.75)
            self.assertEqual(usage["providers"], {"deepseek-api": 2})
            self.assertEqual(
                usage["prompt_types"],
                {
                    "generated_format_review": 1,
                    "single_structure_review:subsection": 1,
                },
            )
            self.assertNotIn("result", response.json()["session"])
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_task_lease_claim_interrupt_and_reclaim_are_recoverable(self) -> None:
        try:
            from app.core.config import TASKS_DIR
            from app.services.tasks import claim_task_lease, create_task, interrupt_expired_task_leases
            from app.storage.filesystem import read_json, task_message_path, task_record_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        task = create_task(
            "lease_recovery",
            context={"session_id": f"lease-session-{uuid4().hex[:8]}"},
            dispatch={"action": "lease_recovery", "payload": {"session_id": "lease-session", "share_token": "secret"}},
            phase="lease_recovery",
            execution_mode="thread",
            status="queued",
        )
        task_id = task["task_id"]

        try:
            claimed = claim_task_lease(task_id, worker_id="worker-a")
            self.assertIsNotNone(claimed)
            self.assertEqual(claimed["status"], "running")
            self.assertEqual(claimed["execution"]["worker_id"], "worker-a")
            self.assertEqual(claimed["progress_events"][-1]["phase"], "task_claimed")

            blocked_claim = claim_task_lease(task_id, worker_id="worker-b")
            self.assertIsNone(blocked_claim)

            stale_task = read_json(task_record_path(task_id))
            stale_task["execution"]["lease_expires_at"] = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
            write_json(task_record_path(task_id), stale_task)

            interrupted = interrupt_expired_task_leases()
            interrupted_ids = {item["task_id"] for item in interrupted}
            self.assertIn(task_id, interrupted_ids)

            interrupted_task = read_json(task_record_path(task_id))
            self.assertEqual(interrupted_task["status"], "interrupted")
            self.assertEqual(interrupted_task["dispatch"]["status"], "interrupted")
            self.assertEqual(interrupted_task["error"]["type"], "TaskLeaseExpiredError")
            self.assertEqual(interrupted_task["progress_events"][-1]["phase"], "task_lease_expired")
            self.assertEqual(interrupted_task["progress_events"][-1]["lease_enforced_by"], "worker_lease")
            self.assertEqual(read_json(task_message_path(task_id))["status"], "interrupted")
            self.assertNotIn("share_token", read_json(task_message_path(task_id))["payload"])

            reclaimed = claim_task_lease(task_id, worker_id="worker-b")
            self.assertIsNotNone(reclaimed)
            self.assertEqual(reclaimed["status"], "running")
            self.assertEqual(reclaimed["execution"]["worker_id"], "worker-b")
            self.assertEqual(reclaimed["dispatch"]["status"], "claimed")
            self.assertEqual(reclaimed["error"], None)
            self.assertEqual(reclaimed["progress_events"][-1]["phase"], "task_claimed")
        finally:
            (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
            task_message_path(task_id).unlink(missing_ok=True)

    def test_dead_pid_worker_task_is_recoverable_without_waiting_for_lease_timeout(self) -> None:
        try:
            from app.core.config import TASKS_DIR
            from app.services.tasks import claim_task_lease, create_task, recover_task_execution_state
            from app.storage.filesystem import read_json, task_message_path, task_record_path
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        task = create_task(
            "dead_worker_recovery",
            context={"session_id": f"dead-worker-session-{uuid4().hex[:8]}"},
            dispatch={"action": "dead_worker_recovery", "payload": {"session_id": "dead-worker-session"}},
            phase="dead_worker_recovery",
            execution_mode="thread",
            status="queued",
        )
        task_id = task["task_id"]

        try:
            claimed = claim_task_lease(task_id, worker_id="pid:999999999")
            self.assertIsNotNone(claimed)
            self.assertEqual(claimed["status"], "running")

            recovered = recover_task_execution_state(read_json(task_record_path(task_id)))
            self.assertEqual(recovered["status"], "interrupted")
            self.assertEqual(recovered["error"]["type"], "TaskLeaseExpiredError")
            self.assertEqual(recovered["progress_events"][-1]["phase"], "task_lease_expired")

            reclaimed = claim_task_lease(task_id, worker_id="worker:reclaimed")
            self.assertIsNotNone(reclaimed)
            self.assertEqual(reclaimed["status"], "running")
            self.assertEqual(reclaimed["execution"]["worker_id"], "worker:reclaimed")
        finally:
            (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
            task_message_path(task_id).unlink(missing_ok=True)

    def test_interrupted_workspace_task_does_not_block_new_workspace_action(self) -> None:
        try:
            from app.core.config import TASKS_DIR
            from app.services.tasks import (
                claim_task_lease,
                create_task,
                find_active_session_task,
                find_active_workspace_task,
            )
            from app.storage.filesystem import read_json, task_message_path, task_record_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        session_id = f"interrupted-workspace-{uuid4().hex[:8]}"
        task = create_task(
            "review_generated_document",
            context={"session_id": session_id},
            dispatch={"action": "review_generated_document", "payload": {"session_id": session_id}},
            phase="review_generated_document",
            execution_mode="thread",
            status="queued",
        )
        task_id = task["task_id"]

        try:
            claimed = claim_task_lease(task_id, worker_id="worker-a")
            self.assertIsNotNone(claimed)

            stale_task = read_json(task_record_path(task_id))
            stale_task["execution"]["lease_expires_at"] = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
            write_json(task_record_path(task_id), stale_task)

            self.assertIsNotNone(find_active_session_task(session_id, "review_generated_document"))
            self.assertIsNone(find_active_workspace_task(session_id, exclude_kinds={"generate_document"}))
        finally:
            (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
            task_message_path(task_id).unlink(missing_ok=True)

    def test_dead_pid_session_lock_is_recoverable_without_waiting_for_stale_age(self) -> None:
        try:
            from app.core.config import SESSIONS_DIR
            from app.services.tasks import session_task_lock
            from app.storage.filesystem import now_iso
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        session_id = f"dead-lock-session-{uuid4().hex[:8]}"
        lock_path = SESSIONS_DIR / session_id / ".session-workspace-runtime.lock"
        try:
            lock_path.parent.mkdir(parents=True, exist_ok=True)
            lock_path.write_text(f"pid:999999999\n999999999\n{now_iso()}\n", encoding="utf-8")

            with session_task_lock(session_id, "session-workspace-runtime", wait_seconds=0.1, stale_seconds=3600):
                self.assertTrue(lock_path.exists())
                self.assertNotEqual(lock_path.read_text(encoding="utf-8").splitlines()[0], "pid:999999999")

            self.assertFalse(lock_path.exists())
        finally:
            if lock_path.exists():
                lock_path.unlink(missing_ok=True)
            rmtree(lock_path.parent, ignore_errors=True)

    def test_task_lease_covers_worker_timeout_for_long_rule_runs(self) -> None:
        try:
            from app.core.config import TASKS_DIR
            from app.services import tasks
            from app.storage.filesystem import task_message_path
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        with (
            patch.object(tasks, "TASK_TIMEOUT_SECONDS", 600),
            patch.object(tasks, "TASK_HEARTBEAT_LEASE_SECONDS", 120),
        ):
            task = tasks.create_task(
                "run_rules",
                context={"session_id": f"rules-session-{uuid4().hex[:8]}"},
                dispatch={"action": "run_rules", "payload": {"session_id": "rules-session"}},
                phase="run_rules",
                execution_mode="file",
                status="queued",
            )
            task_id = task["task_id"]
            try:
                claimed = tasks.claim_task_lease(task_id, worker_id="worker:long-rules")
                self.assertIsNotNone(claimed)
                execution = claimed["execution"]
                self.assertEqual(execution["timeout_seconds"], 600)
                self.assertGreaterEqual(execution["lease_seconds"], execution["timeout_seconds"])
            finally:
                (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
                task_message_path(task_id).unlink(missing_ok=True)

    def test_run_rules_returns_active_parse_task_instead_of_parallel_execution(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.services.tasks import create_task
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"rules-blocked-doc-{uuid4().hex[:8]}"
        session_id = f"rules-blocked-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "blocked.docx",
                    "sha256": "9" * 64,
                    "path": str(document_dir / "blocked.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "parse_running",
                    "student": "blocked",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(session_dir / "artifacts"),
                    "parse": None,
                },
            )
            parse_task = create_task(
                "parse_document",
                context={"document_id": document_id, "paper_id": document_id, "session_id": session_id},
                phase="parse_document",
                status="queued",
            )

            client = TestClient(app)
            response = client.post(f"/api/sessions/{session_id}/rules/run", params={"token": token})
            self.assertEqual(response.status_code, 200, response.text)
            payload = response.json()
            self.assertEqual(payload["task_id"], parse_task["task_id"])
            self.assertEqual(payload["blocked_by"], "parse_document")
            self.assertTrue(payload["result"]["deduplicated"])
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
            from shutil import rmtree

            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_run_rules_reruns_structure_ai_review_when_structure_gate_is_blocked(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"rules-structure-doc-{uuid4().hex[:8]}"
        session_id = f"rules-structure-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        try:
            _write_ready_parse_artifacts(write_json, artifacts_dir, "structure-blocked")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "blocked-structure.docx",
                    "sha256": "8" * 64,
                    "path": str(document_dir / "blocked-structure.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_ai_review_blocked",
                    "student": "structure-blocked",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {
                        "status": "parsed",
                        "summary": {"needs_review_count": 0},
                        "paper_structure_tree_path": str(artifacts_dir / "structure-blocked" / "paper-structure-tree.json"),
                    },
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_blocked",
                        "gate_status": "blocked",
                        "summary": {"issue_count": 2},
                        "issues": [{"issue_id": "structure-ai-review:demo"}],
                    },
                },
            )

            client = TestClient(app)
            response = client.post(f"/api/sessions/{session_id}/rules/run", params={"token": token})
            self.assertEqual(response.status_code, 200, response.text)
            payload = response.json()
            self.assertEqual(payload["result"]["rerouted_from"], "run_rules")
            self.assertEqual(payload["result"]["rerouted_to"], "run_structure_ai_review_batch")
            self.assertEqual(payload["result"]["reason"], "structure_ai_review_blocked")

            task = read_json(TASKS_DIR / f"{payload['task_id']}.json")
            self.assertEqual(task["kind"], "run_structure_ai_review_batch")
            self.assertEqual(task["context"]["trigger"], "manual_rules_rerun_structure_ai_review")
            self.assertEqual(task["dispatch"]["payload"]["trigger"], "manual_rules_rerun_structure_ai_review")
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
            from shutil import rmtree

            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_structure_ai_review_retry_submits_batch_task(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"structure-retry-doc-{uuid4().hex[:8]}"
        session_id = f"structure-retry-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        try:
            _write_ready_parse_artifacts(write_json, artifacts_dir, "structure-retry")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "structure-retry.docx",
                    "sha256": "d" * 64,
                    "path": str(document_dir / "structure-retry.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_ai_review_blocked",
                    "student": "structure-retry",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {
                        "status": "parsed",
                        "summary": {"needs_review_count": 0},
                        "paper_structure_tree_path": str(artifacts_dir / "structure-retry" / "paper-structure-tree.json"),
                    },
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_blocked",
                        "gate_status": "blocked",
                        "summary": {"issue_count": 1},
                        "issues": [{"issue_id": "structure-ai-review:demo"}],
                    },
                },
            )

            client = TestClient(app)
            response = client.post(f"/api/sessions/{session_id}/structure/ai-review/retry", params={"token": token})
            self.assertEqual(response.status_code, 200, response.text)
            payload = response.json()
            self.assertEqual(payload["result"]["retry_of"], "run_structure_ai_review_batch")
            self.assertEqual(payload["result"]["reason"], "manual_retry")

            task = read_json(TASKS_DIR / f"{payload['task_id']}.json")
            self.assertEqual(task["kind"], "run_structure_ai_review_batch")
            self.assertEqual(task["context"]["trigger"], "manual_structure_ai_review_retry")
            self.assertEqual(task["dispatch"]["payload"]["trigger"], "manual_structure_ai_review_retry")
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_workflow_recover_resumes_failed_parse_from_unified_endpoint(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.services.tasks import create_task
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"recover-parse-doc-{uuid4().hex[:8]}"
        session_id = f"recover-parse-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "recover-parse.docx",
                    "sha256": "e" * 64,
                    "path": str(document_dir / "recover-parse.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "parse_failed",
                    "student": "recover-parse",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"status": "parse_failed"},
                },
            )
            create_task(
                "parse_document",
                context={"session_id": session_id, "document_id": document_id},
                dispatch={"action": "parse_document", "payload": {"session_id": session_id}},
                phase="parse_document",
                execution_mode="broker",
                status="failed",
            )

            client = TestClient(app)
            with patch("app.services.tasks.TASK_BACKEND", "file"):
                response = client.post(f"/api/sessions/{session_id}/recover", params={"token": token})
            self.assertEqual(response.status_code, 200, response.text)
            payload = response.json()
            self.assertEqual(payload["action"]["id"], "resume_parse")
            self.assertEqual(payload["result"]["recovery_action"]["id"], "resume_parse")

            task = read_json(TASKS_DIR / f"{payload['task_id']}.json")
            self.assertEqual(task["kind"], "parse_document")
            self.assertEqual(task["context"]["resumed"], True)
            self.assertEqual(task["dispatch"]["payload"]["resume"], True)
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
                    task_message_path(payload["task_id"]).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_workflow_recover_reroutes_failed_rules_to_structure_when_gate_not_ready(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import rules
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.services.tasks import create_task
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"recover-rules-doc-{uuid4().hex[:8]}"
        session_id = f"recover-rules-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        try:
            _write_ready_parse_artifacts(write_json, artifacts_dir, "recover-rules")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "recover-rules.docx",
                    "sha256": "f" * 64,
                    "path": str(document_dir / "recover-rules.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "rules_failed",
                    "student": "recover-rules",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {
                        "status": "parsed",
                        "paper_structure_tree_path": str(artifacts_dir / "recover-rules" / "paper-structure-tree.json"),
                    },
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_blocked",
                        "gate_status": "blocked",
                        "summary": {"issue_count": 1},
                        "issues": [{"issue_id": "structure-blocker"}],
                    },
                },
            )
            create_task(
                rules.RUN_RULES_ACTION,
                context={"session_id": session_id, "document_id": document_id},
                dispatch={"action": rules.RUN_RULES_ACTION, "payload": {"session_id": session_id}},
                phase=rules.RUN_RULES_ACTION,
                execution_mode="broker",
                status="failed",
            )

            client = TestClient(app)
            with patch("app.services.tasks.TASK_BACKEND", "file"):
                response = client.post(f"/api/sessions/{session_id}/recover", params={"token": token})
            self.assertEqual(response.status_code, 200, response.text)
            payload = response.json()
            self.assertEqual(payload["action"]["id"], "retry_structure_ai_review")
            self.assertEqual(payload["result"]["recovery_action"]["id"], "retry_structure_ai_review")

            task = read_json(TASKS_DIR / f"{payload['task_id']}.json")
            self.assertEqual(task["kind"], "run_structure_ai_review_batch")
            self.assertEqual(task["dispatch"]["payload"]["trigger"], "manual_structure_ai_review_retry")
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
                    task_message_path(payload["task_id"]).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_workflow_recover_retries_failed_rules_before_later_generated_tasks(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import rules
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.services.tasks import create_task
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"recover-rules-priority-doc-{uuid4().hex[:8]}"
        session_id = f"recover-rules-priority-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        try:
            _write_ready_parse_artifacts(write_json, artifacts_dir, "recover-rules-priority")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "recover-rules-priority.docx",
                    "sha256": "9" * 64,
                    "path": str(document_dir / "recover-rules-priority.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "generated_rules_unresolved",
                    "student": "recover-rules-priority",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {
                        "status": "parsed",
                        "paper_structure_tree_path": str(
                            artifacts_dir / "recover-rules-priority" / "paper-structure-tree.json"
                        ),
                    },
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_passed",
                        "gate_status": "ready",
                        "summary": {"issue_count": 0},
                        "issues": [],
                    },
                    "rules": {"status": "rules_ready"},
                    "generation": {"status": "generated"},
                    "generated_comparison": {"status": "generated_rules_unresolved"},
                },
            )
            failed_rules_task = create_task(
                rules.RUN_RULES_ACTION,
                context={"session_id": session_id, "document_id": document_id},
                dispatch={"action": rules.RUN_RULES_ACTION, "payload": {"session_id": session_id}},
                phase="task_timeout",
                execution_mode="broker",
                status="failed",
            )
            create_task(
                "generate_document",
                context={"session_id": session_id, "document_id": document_id},
                dispatch={"action": "generate_document", "payload": {"session_id": session_id}},
                phase="generate_document_done",
                execution_mode="broker",
                status="completed",
            )
            create_task(
                "review_generated_document",
                context={"session_id": session_id, "document_id": document_id},
                dispatch={"action": "review_generated_document", "payload": {"session_id": session_id}},
                phase="generated_compare_rules_done",
                execution_mode="broker",
                status="completed",
            )

            client = TestClient(app)
            with patch("app.services.tasks.TASK_BACKEND", "file"):
                response = client.post(f"/api/sessions/{session_id}/recover", params={"token": token})
            self.assertEqual(response.status_code, 200, response.text)
            payload = response.json()
            self.assertEqual(payload["action"]["id"], "run_rules")
            self.assertEqual(payload["action"]["source_task_id"], failed_rules_task["task_id"])
            self.assertEqual(payload["result"]["recovery_action"]["id"], "run_rules")

            task = read_json(TASKS_DIR / f"{payload['task_id']}.json")
            self.assertEqual(task["kind"], rules.RUN_RULES_ACTION)
            self.assertEqual(task["dispatch"]["payload"]["session_id"], session_id)
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
                    task_message_path(payload["task_id"]).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_workflow_recover_tracks_active_task_instead_of_retrying_failed_rules(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import rules
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.services.tasks import create_task
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"recover-active-doc-{uuid4().hex[:8]}"
        session_id = f"recover-active-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        try:
            _write_ready_parse_artifacts(write_json, artifacts_dir, "recover-active")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "recover-active.docx",
                    "sha256": "8" * 64,
                    "path": str(document_dir / "recover-active.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "rules_failed",
                    "student": "recover-active",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"status": "parsed"},
                },
            )
            failed_rules_task = create_task(
                rules.RUN_RULES_ACTION,
                context={"session_id": session_id, "document_id": document_id},
                dispatch={"action": rules.RUN_RULES_ACTION, "payload": {"session_id": session_id}},
                phase="task_timeout",
                execution_mode="broker",
                status="failed",
            )
            active_rules_task = create_task(
                rules.RUN_RULES_ACTION,
                context={"session_id": session_id, "document_id": document_id},
                dispatch={"action": rules.RUN_RULES_ACTION, "payload": {"session_id": session_id}},
                phase=rules.RUN_RULES_ACTION,
                execution_mode="broker",
                status="running",
            )

            client = TestClient(app)
            response = client.post(f"/api/sessions/{session_id}/recover", params={"token": token})
            self.assertEqual(response.status_code, 200, response.text)
            payload = response.json()
            self.assertEqual(payload["action"]["id"], "track_active_task")
            self.assertEqual(payload["action"]["source_task_id"], active_rules_task["task_id"])
            self.assertEqual(payload["blocked_by"], rules.RUN_RULES_ACTION)
            self.assertNotEqual(payload.get("task_id"), failed_rules_task["task_id"])
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
                    task_message_path(payload["task_id"]).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_workflow_recover_retries_failed_structure_ai_review_from_unified_endpoint(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.services.tasks import create_task
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"recover-structure-doc-{uuid4().hex[:8]}"
        session_id = f"recover-structure-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        try:
            _write_ready_parse_artifacts(write_json, artifacts_dir, "recover-structure")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "recover-structure.docx",
                    "sha256": "a" * 64,
                    "path": str(document_dir / "recover-structure.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_ai_review_failed",
                    "student": "recover-structure",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {
                        "status": "parsed",
                        "paper_structure_tree_path": str(artifacts_dir / "recover-structure" / "paper-structure-tree.json"),
                    },
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_failed",
                        "gate_status": "blocked",
                        "summary": {"reason": "structure_ai_review_timeout", "issue_count": 1},
                        "issues": [{"rule_id": "structure.ai.review_timeout"}],
                    },
                },
            )
            failed_task = create_task(
                "run_structure_ai_review_batch",
                context={"session_id": session_id, "document_id": document_id, "trigger": "auto_after_parse"},
                dispatch={"action": "run_structure_ai_review_batch", "payload": {"session_id": session_id}},
                phase="run_structure_ai_review_batch",
                execution_mode="broker",
                status="failed",
            )

            client = TestClient(app)
            with patch("app.services.tasks.TASK_BACKEND", "file"):
                response = client.post(f"/api/sessions/{session_id}/recover", params={"token": token})
            self.assertEqual(response.status_code, 200, response.text)
            payload = response.json()
            self.assertEqual(payload["action"]["id"], "retry_structure_ai_review")
            self.assertEqual(payload["action"]["source_task_id"], failed_task["task_id"])
            self.assertEqual(payload["result"]["recovery_action"]["id"], "retry_structure_ai_review")

            task = read_json(TASKS_DIR / f"{payload['task_id']}.json")
            self.assertEqual(task["kind"], "run_structure_ai_review_batch")
            self.assertEqual(task["context"]["trigger"], "manual_structure_ai_review_retry")
            self.assertEqual(task["dispatch"]["payload"]["trigger"], "manual_structure_ai_review_retry")
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
                    task_message_path(payload["task_id"]).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_workspace_tasks_block_fix_and_generate_while_rules_active(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.services.tasks import create_task
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"workspace-block-doc-{uuid4().hex[:8]}"
        session_id = f"workspace-block-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "workspace.docx",
                    "sha256": "a" * 64,
                    "path": str(document_dir / "workspace.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "rules_running",
                    "student": "workspace",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(session_dir / "artifacts"),
                    "parse": {"paper_structure_tree_path": "paper-structure-tree.json"},
                    "fix_preview": {"preview_path": "fix-preview.json"},
                },
            )
            rules_task = create_task(
                "run_rules",
                context={"document_id": document_id, "paper_id": document_id, "session_id": session_id},
                phase="run_rules",
                status="queued",
            )

            client = TestClient(app)
            generate_response = client.post(f"/api/sessions/{session_id}/generate", params={"token": token}, json={})
            self.assertEqual(generate_response.status_code, 200, generate_response.text)
            self.assertEqual(generate_response.json()["task_id"], rules_task["task_id"])
            self.assertEqual(generate_response.json()["blocked_by"], "run_rules")

            fix_response = client.post(
                f"/api/sessions/{session_id}/fixes/apply-preview-and-rerun",
                params={"token": token},
                json={"approved_preview_ids": [], "approve_all_preview_ready": False},
            )
            self.assertEqual(fix_response.status_code, 200, fix_response.text)
            self.assertEqual(fix_response.json()["task_id"], rules_task["task_id"])
            self.assertEqual(fix_response.json()["blocked_by"], "run_rules")
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
            from shutil import rmtree

            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_submitted_task_writes_sanitized_dispatch_message(self) -> None:
        try:
            from app.core.config import TASKS_DIR
            from app.services.tasks import list_session_tasks, submit_tracked_task
            from app.storage.filesystem import read_json, task_message_path
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        session_id = f"dispatch-session-{uuid4().hex[:8]}"

        def action() -> dict[str, object]:
            return {"status": "ok"}

        with patch("app.services.tasks.TASK_BACKEND", "inline"):
            submitted = submit_tracked_task(
                "dispatch_ready",
                action,
                context={
                    "session_id": session_id,
                    "document_id": "dispatch-doc",
                    "share_token": "secret-token",
                    "artifact_path": "/tmp/private.json",
                },
                dispatch={
                    "action": "parse_document",
                    "payload": {
                        "session_id": session_id,
                        "document_id": "dispatch-doc",
                        "share_token": "secret-token",
                        "prompt": "full prompt text",
                        "artifact_path": "/tmp/private.json",
                        "retry": 1,
                    },
                },
                phase="dispatch_ready",
            )
        task_id = submitted.task["task_id"]

        try:
            self.assertEqual(submitted.accepted["dispatch"]["schema"], "paper_web_task_dispatch.v1")
            self.assertEqual(submitted.accepted["dispatch"]["status"], "completed")
            self.assertEqual(submitted.accepted["dispatch"]["action"], "parse_document")
            self.assertEqual(submitted.accepted["dispatch"]["payload"]["retry"], 1)
            self.assertNotIn("share_token", submitted.accepted["dispatch"]["payload"])
            self.assertNotIn("prompt", submitted.accepted["dispatch"]["payload"])
            self.assertNotIn("artifact_path", submitted.accepted["dispatch"]["payload"])
            self.assertNotIn("share_token", submitted.accepted["dispatch"]["context"])
            self.assertNotIn("artifact_path", submitted.accepted["dispatch"]["context"])

            message = read_json(task_message_path(task_id))
            self.assertEqual(message["message_id"], task_id)
            self.assertEqual(message["status"], "completed")
            self.assertEqual(message["action"], "parse_document")
            self.assertNotIn("secret-token", str(message))
            self.assertNotIn("/tmp/private.json", str(message))

            timeline = list_session_tasks(session_id, include_result=True)
            self.assertEqual(timeline[0]["dispatch"]["status"], "completed")
            self.assertEqual(timeline[0]["result"]["status"], "ok")
        finally:
            (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
            task_message_path(task_id).unlink(missing_ok=True)

    def test_task_dispatch_action_registry_resolves_registered_handlers(self) -> None:
        try:
            from app.core.config import TASKS_DIR
            from app.services.tasks import (
                TaskActionNotRegisteredError,
                execute_task_dispatch,
                registered_task_actions,
                register_task_action,
                resolve_task_dispatch_handler,
                submit_tracked_task,
                unregister_task_action,
            )
            from app.storage.filesystem import read_json, task_message_path
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        session_id = f"registry-session-{uuid4().hex[:8]}"
        action_name = f"registry_action_{uuid4().hex[:8]}"

        def registry_handler(dispatch: dict[str, object], task_id: str) -> dict[str, object]:
            return {
                "status": "handled",
                "task_id": task_id,
                "session_id": ((dispatch.get("payload") or {}) if isinstance(dispatch.get("payload"), dict) else {}).get(
                    "session_id"
                ),
            }

        def action() -> dict[str, object]:
            return {"status": "ok"}

        register_task_action(action_name, registry_handler)
        submitted = submit_tracked_task(
            "registry_dispatch",
            action,
            context={"session_id": session_id, "share_token": "secret-token"},
            dispatch={
                "action": action_name,
                "payload": {
                    "session_id": session_id,
                    "share_token": "secret-token",
                    "prompt": "private prompt",
                },
            },
            phase="registry_dispatch",
        )
        task_id = submitted.task["task_id"]

        try:
            self.assertIn(action_name, registered_task_actions())
            self.assertEqual(submitted.accepted["dispatch"]["handler_status"], "registered")
            message = read_json(task_message_path(task_id))
            self.assertEqual(message["handler_status"], "registered")
            self.assertIs(resolve_task_dispatch_handler(message), registry_handler)
            self.assertNotIn("secret-token", str(message))
            self.assertNotIn("private prompt", str(message))
            handled = execute_task_dispatch(task_id)
            self.assertEqual(handled["status"], "handled")
            self.assertEqual(handled["task_id"], task_id)
            self.assertEqual(handled["session_id"], session_id)

            unregister_task_action(action_name)
            with self.assertRaises(TaskActionNotRegisteredError):
                resolve_task_dispatch_handler(message)
        finally:
            unregister_task_action(action_name)
            (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
            task_message_path(task_id).unlink(missing_ok=True)

    def test_file_worker_tick_claims_and_executes_registered_dispatch(self) -> None:
        try:
            from app.core.config import TASKS_DIR
            from app.services.tasks import (
                create_task,
                register_task_action,
                run_task_worker_once,
                unregister_task_action,
            )
            from app.storage.filesystem import read_json, task_message_path
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        session_id = f"worker-session-{uuid4().hex[:8]}"
        action_name = f"worker_action_{uuid4().hex[:8]}"

        def worker_handler(dispatch: dict[str, object], task_id: str) -> dict[str, object]:
            payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
            return {
                "status": "worker_handled",
                "task_id": task_id,
                "session_id": payload.get("session_id"),
            }

        register_task_action(action_name, worker_handler)
        task = create_task(
            "worker_dispatch",
            context={"session_id": session_id, "share_token": "secret-token"},
            dispatch={
                "action": action_name,
                "payload": {
                    "session_id": session_id,
                    "share_token": "secret-token",
                    "retry": 2,
                },
            },
            phase="worker_dispatch",
            execution_mode="broker",
            status="queued",
        )
        task_id = task["task_id"]

        try:
            worker_result = run_task_worker_once(worker_id="worker:test", limit=5)
            self.assertEqual(worker_result["status"], "processed")
            self.assertEqual(worker_result["processed"][0]["task_id"], task_id)
            self.assertEqual(worker_result["failed"], [])

            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task_payload["status"], "completed")
            self.assertEqual(task_payload["execution"]["worker_id"], "worker:test")
            self.assertEqual(task_payload["result"]["status"], "worker_handled")
            self.assertEqual(task_payload["result"]["session_id"], session_id)
            self.assertEqual(task_payload["progress_events"][-1]["phase"], "task_claimed")

            message = read_json(task_message_path(task_id))
            self.assertEqual(message["status"], "completed")
            self.assertEqual(message["handler_status"], "registered")
            self.assertNotIn("secret-token", str(message))
        finally:
            unregister_task_action(action_name)
            (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
            task_message_path(task_id).unlink(missing_ok=True)

    def test_file_worker_tick_fails_unregistered_dispatch_explicitly(self) -> None:
        try:
            from app.core.config import TASKS_DIR
            from app.services.tasks import create_task, run_task_worker_once
            from app.storage.filesystem import read_json, task_message_path
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        session_id = f"worker-unregistered-session-{uuid4().hex[:8]}"
        action_name = f"missing_worker_action_{uuid4().hex[:8]}"
        task = create_task(
            "worker_missing_dispatch",
            context={"session_id": session_id},
            dispatch={
                "action": action_name,
                "payload": {
                    "session_id": session_id,
                    "prompt": "private prompt",
                },
            },
            phase="worker_missing_dispatch",
            execution_mode="broker",
            status="queued",
        )
        task_id = task["task_id"]

        try:
            worker_result = run_task_worker_once(worker_id="worker:test", limit=5)
            failed_ids = {item["task_id"] for item in worker_result["failed"]}
            self.assertIn(task_id, failed_ids)

            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task_payload["status"], "failed")
            self.assertEqual(task_payload["error"]["type"], "TaskActionNotRegisteredError")
            self.assertEqual(task_payload["dispatch"]["status"], "failed")
            self.assertEqual(task_payload["dispatch"]["handler_status"], "unregistered")

            message = read_json(task_message_path(task_id))
            self.assertEqual(message["status"], "failed")
            self.assertEqual(message["handler_status"], "unregistered")
            self.assertNotIn("private prompt", str(message))
        finally:
            (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
            task_message_path(task_id).unlink(missing_ok=True)

    def test_file_worker_loop_runs_multiple_ticks_and_summarizes_counts(self) -> None:
        try:
            from app.core.config import TASKS_DIR
            from app.services.tasks import (
                create_task,
                register_task_action,
                run_task_worker_loop,
                unregister_task_action,
            )
            from app.storage.filesystem import read_json, task_message_path
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        session_id = f"worker-loop-session-{uuid4().hex[:8]}"
        action_name = f"worker_loop_action_{uuid4().hex[:8]}"
        task_ids: list[str] = []

        def worker_handler(dispatch: dict[str, object], task_id: str) -> dict[str, object]:
            payload = dispatch.get("payload") if isinstance(dispatch.get("payload"), dict) else {}
            return {
                "status": "loop_handled",
                "task_id": task_id,
                "sequence": payload.get("sequence"),
            }

        register_task_action(action_name, worker_handler)
        try:
            for sequence in (1, 2):
                task = create_task(
                    "worker_loop_dispatch",
                    context={"session_id": session_id},
                    dispatch={
                        "action": action_name,
                        "payload": {"session_id": session_id, "sequence": sequence},
                    },
                    phase="worker_loop_dispatch",
                    execution_mode="broker",
                    status="queued",
                )
                task_ids.append(task["task_id"])

            loop_result = run_task_worker_loop(
                worker_id="worker:loop-test",
                limit_per_tick=1,
                idle_sleep_seconds=0,
                max_ticks=3,
            )
            self.assertEqual(loop_result["status"], "stopped")
            self.assertEqual(loop_result["stop_reason"], "max_ticks")
            self.assertEqual(loop_result["tick_count"], 3)
            self.assertGreaterEqual(loop_result["idle_ticks"], 1)
            self.assertEqual(loop_result["processed_count"], 2)
            self.assertEqual(loop_result["failed_count"], 0)
            self.assertEqual(loop_result["worker_id"], "worker:loop-test")
            self.assertLessEqual(len(loop_result["last_ticks"]), 3)

            for task_id in task_ids:
                task_payload = read_json(TASKS_DIR / f"{task_id}.json")
                self.assertEqual(task_payload["status"], "completed")
                self.assertEqual(task_payload["execution"]["worker_id"], "worker:loop-test")
                self.assertEqual(task_payload["result"]["status"], "loop_handled")
                self.assertEqual(read_json(task_message_path(task_id))["status"], "completed")
        finally:
            unregister_task_action(action_name)
            for task_id in task_ids:
                (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
                task_message_path(task_id).unlink(missing_ok=True)

    def test_active_task_times_out_and_updates_session_status(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.services.tasks import complete_task, create_task
            from app.storage.filesystem import now_iso, read_json, task_record_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"timeout-doc-{uuid4().hex[:8]}"
        session_id = f"timeout-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        stale_time = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "timeout.docx",
                    "sha256": "5" * 64,
                    "path": str(document_dir / "timeout.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "parse_running",
                    "student": "timeout",
                    "created_at": now_iso(),
                    "updated_at": stale_time,
                    "artifacts_dir": str(session_dir / "artifacts"),
                    "parse": None,
                },
            )
            task = create_task(
                "parse_document",
                context={"document_id": document_id, "paper_id": document_id, "session_id": session_id},
                phase="parse_document",
            )
            task.update(
                {
                    "status": "running",
                    "created_at": stale_time,
                    "updated_at": stale_time,
                    "execution": {"mode": "thread", "timeout_seconds": 1},
                }
            )
            write_json(task_record_path(task["task_id"]), task)

            client = TestClient(app)
            task_response = client.get(f"/api/tasks/{task['task_id']}", params={"token": token})
            self.assertEqual(task_response.status_code, 200, task_response.text)
            timed_out_task = task_response.json()
            self.assertEqual(timed_out_task["status"], "failed")
            self.assertEqual(timed_out_task["error"]["type"], "TaskTimeoutError")
            self.assertEqual(timed_out_task["progress"]["phase"], "task_timeout")
            self.assertEqual(timed_out_task["progress_events"][-1]["phase"], "task_timeout")

            session = read_json(session_dir / "session.json")
            self.assertEqual(session["status"], "parse_timeout")

            completion_attempt = complete_task(task["task_id"], {"status": "parsed"})
            self.assertEqual(completion_attempt["status"], "failed")
            self.assertIsNone(completion_attempt.get("result"))

            timeline = client.get(f"/api/sessions/{session_id}/tasks", params={"token": token})
            self.assertEqual(timeline.status_code, 200, timeline.text)
            self.assertEqual(timeline.json()["tasks"][0]["error"]["type"], "TaskTimeoutError")
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_run_rules_does_not_commit_late_result_after_task_timeout(self) -> None:
        try:
            from app.api import rules
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services.tasks import TaskTimeoutError, create_task, fail_task, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"rules-late-timeout-doc-{uuid4().hex[:8]}"
        session_id = f"rules-late-timeout-session-{uuid4().hex[:8]}"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        task_id = ""

        result_payload = {
            "status": "rules_ready",
            "format_check_batch_path": str(artifacts_dir / "format-check-batch.json"),
            "summary": {"issue_count": 0},
        }

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "rules-late-timeout.docx",
                    "sha256": "9" * 64,
                    "path": str(document_dir / "rules-late-timeout.docx"),
                    "created_at": now_iso(),
                    "share_token": uuid4().hex,
                },
            )
            _write_ready_parse_artifacts(write_json, artifacts_dir, student="rules-late-timeout")
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_ai_review_passed",
                    "student": "rules-late-timeout",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"paper_structure_tree_path": str(artifacts_dir / "rules-late-timeout" / "paper-structure-tree.json")},
                    "structure_ai_review_gate": {"gate_status": "ready", "summary": {"issue_count": 0}},
                },
            )
            task = create_task(
                rules.RUN_RULES_ACTION,
                context={"session_id": session_id, "document_id": document_id},
                dispatch={"action": rules.RUN_RULES_ACTION, "payload": {"session_id": session_id}},
                phase=rules.RUN_RULES_ACTION,
                execution_mode="broker",
                status="queued",
            )
            task_id = task["task_id"]

            def slow_rule_engine_returns_after_timeout(**kwargs):
                fail_task(task_id, TaskTimeoutError("task timed out after 600 seconds without completion"))
                return result_payload

            with (
                patch.object(rules.formatter_service, "run_rules", side_effect=slow_rule_engine_returns_after_timeout),
                patch.object(rules, "workflow_stage_facts", return_value={"parse_ready": True, "structure_ready": True}),
                patch.object(rules, "_submit_auto_generate_task") as auto_generate,
            ):
                worker_result = run_task_worker_once(worker_id="worker:rules-late-timeout-test", limit=10)

            self.assertIn(task_id, {item["task_id"] for item in worker_result["failed"]})
            auto_generate.assert_not_called()
            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task_payload["status"], "failed")
            self.assertEqual(task_payload["error"]["type"], "TaskTimeoutError")
            saved_session = read_json(session_dir / "session.json")
            self.assertNotEqual(saved_session.get("status"), "rules_ready")
            self.assertNotIn("rules", saved_session)
        finally:
            if task_id:
                (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
                task_message_path(task_id).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_structure_ai_review_progress_timeout_updates_session_gate(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.services.tasks import complete_task, create_task
            from app.storage.filesystem import now_iso, read_json, task_record_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"structure-timeout-doc-{uuid4().hex[:8]}"
        session_id = f"structure-timeout-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        stale_time = (datetime.now(timezone.utc) - timedelta(seconds=30)).isoformat()
        future_deadline = (datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat()

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "structure-timeout.docx",
                    "sha256": "6" * 64,
                    "path": str(document_dir / "structure-timeout.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_ai_review_running",
                    "student": "structure-timeout",
                    "created_at": now_iso(),
                    "updated_at": stale_time,
                    "artifacts_dir": str(session_dir / "artifacts"),
                    "parse": {"status": "parsed"},
                },
            )
            task = create_task(
                "run_structure_ai_review_batch",
                context={"document_id": document_id, "paper_id": document_id, "session_id": session_id},
                phase="run_structure_ai_review_batch",
            )
            task.update(
                {
                    "status": "running",
                    "created_at": stale_time,
                    "updated_at": stale_time,
                    "execution": {
                        "mode": "thread",
                        "timeout_seconds": 600,
                        "deadline_at": future_deadline,
                        "heartbeat_at": stale_time,
                        "lease_expires_at": future_deadline,
                    },
                    "progress": {
                        "phase": "structure_ai_review_running",
                        "use_ai": True,
                        "providers": ["deepseek-api"],
                        "timeout": 1,
                    },
                }
            )
            write_json(task_record_path(task["task_id"]), task)

            client = TestClient(app)
            task_response = client.get(f"/api/tasks/{task['task_id']}", params={"token": token})
            self.assertEqual(task_response.status_code, 200, task_response.text)
            timed_out_task = task_response.json()
            self.assertEqual(timed_out_task["status"], "failed")
            self.assertEqual(timed_out_task["error"]["type"], "TaskTimeoutError")
            self.assertIn("after 1 seconds", timed_out_task["error"]["message"])
            self.assertEqual(timed_out_task["progress"]["phase"], "task_timeout")
            self.assertEqual(timed_out_task["progress"]["timed_out_after_seconds"], 1)
            self.assertEqual(timed_out_task["progress"]["timeout_enforced_by"], "provider_progress_timeout")

            session = read_json(session_dir / "session.json")
            self.assertEqual(session["status"], "structure_ai_review_failed")
            gate = session["structure_ai_review_gate"]
            self.assertEqual(gate["gate_status"], "blocked")
            self.assertEqual(gate["summary"]["reason"], "structure_ai_review_timeout")
            self.assertEqual(gate["summary"]["timed_out_after_seconds"], 1)
            self.assertEqual(gate["summary"]["timeout_enforced_by"], "provider_progress_timeout")
            self.assertEqual(gate["issues"][0]["rule_id"], "structure.ai.review_timeout")

            completion_attempt = complete_task(task["task_id"], {"status": "structure_ai_review_passed"})
            self.assertEqual(completion_attempt["status"], "failed")
            self.assertIsNone(completion_attempt.get("result"))

            timeline = client.get(f"/api/sessions/{session_id}/tasks", params={"token": token})
            self.assertEqual(timeline.status_code, 200, timeline.text)
            self.assertEqual(timeline.json()["tasks"][0]["progress"]["timeout_enforced_by"], "provider_progress_timeout")
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_interrupted_structure_ai_review_timeout_recovers_session_gate(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.services.tasks import create_task
            from app.storage.filesystem import now_iso, read_json, task_record_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"interrupted-structure-timeout-doc-{uuid4().hex[:8]}"
        session_id = f"interrupted-structure-timeout-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        stale_time = (datetime.now(timezone.utc) - timedelta(minutes=20)).isoformat()
        stale_deadline = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "interrupted-structure-timeout.docx",
                    "sha256": "7" * 64,
                    "path": str(document_dir / "interrupted-structure-timeout.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_ai_review_running",
                    "student": "interrupted-structure-timeout",
                    "created_at": now_iso(),
                    "updated_at": stale_time,
                    "artifacts_dir": str(session_dir / "artifacts"),
                    "parse": {"status": "parsed"},
                },
            )
            task = create_task(
                "run_structure_ai_review_batch",
                context={"document_id": document_id, "paper_id": document_id, "session_id": session_id},
                phase="run_structure_ai_review_batch",
            )
            task.update(
                {
                    "status": "interrupted",
                    "created_at": stale_time,
                    "updated_at": stale_time,
                    "execution": {
                        "mode": "thread",
                        "timeout_seconds": 600,
                        "deadline_at": stale_deadline,
                        "heartbeat_at": stale_time,
                        "worker_id": "pid:999999",
                        "lease_expires_at": stale_deadline,
                    },
                    "progress": {
                        "phase": "task_lease_expired",
                        "use_ai": True,
                        "providers": ["deepseek-api"],
                        "timeout": 300,
                        "lease_expired_at": stale_deadline,
                        "lease_enforced_by": "worker_lease",
                    },
                }
            )
            write_json(task_record_path(task["task_id"]), task)

            client = TestClient(app)
            task_response = client.get(f"/api/tasks/{task['task_id']}", params={"token": token})
            self.assertEqual(task_response.status_code, 200, task_response.text)
            recovered_task = task_response.json()
            self.assertEqual(recovered_task["status"], "failed")
            self.assertEqual(recovered_task["error"]["type"], "TaskTimeoutError")
            self.assertEqual(recovered_task["progress"]["phase"], "task_timeout")
            self.assertEqual(recovered_task["progress"]["timed_out_after_seconds"], 300)
            self.assertEqual(recovered_task["progress"]["timeout_enforced_by"], "provider_progress_timeout")

            session = read_json(session_dir / "session.json")
            self.assertEqual(session["status"], "structure_ai_review_failed")
            gate = session["structure_ai_review_gate"]
            self.assertEqual(gate["gate_status"], "blocked")
            self.assertEqual(gate["summary"]["reason"], "structure_ai_review_timeout")
            self.assertEqual(gate["issues"][0]["rule_id"], "structure.ai.review_timeout")
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_stale_structure_timeout_does_not_regress_generated_session(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.services.tasks import create_task
            from app.storage.filesystem import now_iso, read_json, task_record_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"stale-structure-timeout-doc-{uuid4().hex[:8]}"
        session_id = f"stale-structure-timeout-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        stale_time = (datetime.now(timezone.utc) - timedelta(minutes=20)).isoformat()
        future_deadline = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "stale-structure-timeout.docx",
                    "sha256": "8" * 64,
                    "path": str(document_dir / "stale-structure-timeout.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "generated_rules_compared",
                    "student": "stale-structure-timeout",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(session_dir / "artifacts"),
                    "parse": {"status": "parsed"},
                    "rules": {"status": "rules_ready"},
                    "generation": {"status": "generated"},
                    "validation": {"status": "validated"},
                    "generated_rule_comparison": {"status": "generated_rules_compared"},
                },
            )
            task = create_task(
                "run_structure_ai_review_batch",
                context={"document_id": document_id, "paper_id": document_id, "session_id": session_id},
                phase="run_structure_ai_review_batch",
            )
            task.update(
                {
                    "status": "running",
                    "created_at": stale_time,
                    "updated_at": stale_time,
                    "execution": {
                        "mode": "thread",
                        "timeout_seconds": 600,
                        "deadline_at": future_deadline,
                        "heartbeat_at": stale_time,
                        "lease_expires_at": future_deadline,
                    },
                    "progress": {
                        "phase": "structure_ai_review_running",
                        "use_ai": True,
                        "providers": ["deepseek-api"],
                        "timeout": 300,
                    },
                }
            )
            write_json(task_record_path(task["task_id"]), task)

            client = TestClient(app)
            task_response = client.get(f"/api/tasks/{task['task_id']}", params={"token": token})
            self.assertEqual(task_response.status_code, 200, task_response.text)
            timed_out_task = task_response.json()
            self.assertEqual(timed_out_task["status"], "failed")
            self.assertEqual(timed_out_task["error"]["type"], "TaskTimeoutError")
            self.assertEqual(timed_out_task["progress"]["timeout_enforced_by"], "provider_progress_timeout")

            session = read_json(session_dir / "session.json")
            self.assertEqual(session["status"], "generated_rules_compared")
            self.assertNotIn("structure_ai_review_gate", session)
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_task_polling_falls_back_to_document_token_when_session_missing(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, TASKS_DIR
            from app.main import app
            from app.services.tasks import complete_task, create_task
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"missing-session-task-doc-{uuid4().hex[:8]}"
        session_id = f"missing-session-task-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "missing-session-task.docx",
                    "sha256": "9" * 64,
                    "path": str(document_dir / "missing-session-task.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            task = create_task(
                "parse_document",
                context={"document_id": document_id, "paper_id": document_id, "session_id": session_id},
                phase="parse_document",
            )
            complete_task(task["task_id"], {"status": "parse_timeout"})

            client = TestClient(app)
            denied = client.get(f"/api/tasks/{task['task_id']}")
            self.assertEqual(denied.status_code, 403, denied.text)

            response = client.get(f"/api/tasks/{task['task_id']}", params={"token": token})
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()["task_id"], task["task_id"])
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("document_id") == document_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)

    def test_inline_task_timeout_stops_action_at_progress_boundary(self) -> None:
        try:
            from app.core.config import TASKS_DIR
            from app.services import tasks
            from app.storage.filesystem import read_json, task_record_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        reached_after_timeout = False
        task_id_holder = ""

        def action(task_id: str) -> dict:
            nonlocal reached_after_timeout, task_id_holder
            task_id_holder = task_id
            task = read_json(task_record_path(task_id))
            task["execution"]["deadline_at"] = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
            write_json(task_record_path(task_id), task)
            tasks.update_task_progress(task_id, {"phase": "after_deadline"})
            reached_after_timeout = True
            return {"status": "should_not_complete"}

        try:
            with patch.object(tasks, "TASK_TIMEOUT_SECONDS", 1):
                with self.assertRaises(tasks.TaskTimeoutError):
                    tasks.run_tracked_task("timeout_boundary", action, phase="timeout_boundary")

            task = read_json(TASKS_DIR / f"{task_id_holder}.json")
            self.assertFalse(reached_after_timeout)
            self.assertEqual(task["status"], "failed")
            self.assertEqual(task["error"]["type"], "TaskTimeoutError")
            self.assertEqual(task["progress"]["phase"], "task_timeout")
            self.assertEqual(task["progress"]["timeout_enforced_by"], "worker_deadline")
        finally:
            if task_id_holder:
                (TASKS_DIR / f"{task_id_holder}.json").unlink(missing_ok=True)

    def test_fix_rerun_timeline_can_restore_post_check_plan_with_result(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.services.tasks import complete_task, create_task
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"timeline-fix-doc-{uuid4().hex[:8]}"
        session_id = f"timeline-fix-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        post_check_plan = {
            "status": "ready",
            "students": ["timeline-student"],
            "rule_checks": ["table_caption.sequence"],
            "audit_checks": ["generated-format-comparison"],
        }

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "timeline-fix.docx",
                    "sha256": "4" * 64,
                    "path": str(document_dir / "timeline-fix.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "generated_rules_ready",
                    "student": "timeline-student",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(session_dir / "artifacts"),
                    "parse": {},
                    "fix_post_check_plan": post_check_plan,
                },
            )
            task = create_task(
                "apply_preview_fixes_and_rerun",
                context={"document_id": document_id, "paper_id": document_id, "session_id": session_id},
                phase="apply_preview_fixes_and_rerun",
            )
            complete_task(
                task["task_id"],
                {
                    "application": {
                        "status": "fix_plan_applied",
                        "post_check_plan": post_check_plan,
                    },
                    "generation": {"status": "generated"},
                    "validation": {"status": "validated"},
                    "comparison": {"status": "generated_rules_ready"},
                },
            )

            client = TestClient(app)
            timeline = client.get(f"/api/sessions/{session_id}/tasks", params={"token": token})
            self.assertEqual(timeline.status_code, 200, timeline.text)
            task_summary = timeline.json()["tasks"][0]
            self.assertEqual(task_summary["kind"], "apply_preview_fixes_and_rerun")
            self.assertTrue(task_summary["has_result"])
            self.assertNotIn("result", task_summary)

            timeline_with_result = client.get(
                f"/api/sessions/{session_id}/tasks",
                params={"token": token, "include_result": "true"},
            )
            self.assertEqual(timeline_with_result.status_code, 200, timeline_with_result.text)
            restored_task = timeline_with_result.json()["tasks"][0]
            self.assertEqual(
                restored_task["result"]["application"]["post_check_plan"],
                post_check_plan,
            )

            restored_session = client.get(f"/api/sessions/{session_id}", params={"token": token})
            self.assertEqual(restored_session.status_code, 200, restored_session.text)
            self.assertEqual(restored_session.json()["session"]["fix_post_check_plan"], post_check_plan)
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_generate_and_review_tasks_expose_stage_events(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api.sessions import formatter_service
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"timeline-generate-doc-{uuid4().hex[:8]}"
        session_id = f"timeline-generate-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"

        try:
            _write_ready_parse_artifacts(write_json, artifacts_dir, "timeline-student")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "timeline-generate.docx",
                    "sha256": "5" * 64,
                    "path": str(document_dir / "timeline-generate.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_applied",
                    "student": "timeline-student",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"paper_structure_tree_path": str(artifacts_dir / "timeline-student" / "paper-structure-tree.json")},
                    "structure_application": {"status": "structure_applied", "gate_status": "ready"},
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_passed",
                        "gate_status": "ready",
                        "summary": {"issue_count": 0},
                        "issues": [],
                    },
                    "rules": {"format_check_batch_path": str(artifacts_dir / "format-check-batch.json")},
                },
            )

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(
                    formatter_service,
                    "generate_document",
                    return_value={"status": "generated", "generated_docx_batch_path": "generated-batch.json"},
                ),
                patch.object(formatter_service, "validate_document", return_value={"status": "validated"}),
                patch.object(
                    formatter_service,
                    "compare_generated_rules",
                    return_value={"status": "generated_rules_ready"},
                ) as compare,
            ):
                response = client.post(f"/api/sessions/{session_id}/generate", params={"token": token}, json={})
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(response.json()["result"]["status"], "completed")
                self.assertEqual(
                    compare.call_args.kwargs["source_format_batch_path"],
                    str(artifacts_dir / "format-check-batch.json"),
                )
                self.assertTrue(compare.call_args.kwargs["ai_options"].use_ai)

            timeline = client.get(
                f"/api/sessions/{session_id}/tasks",
                params={"token": token, "include_result": "true"},
            )
            self.assertEqual(timeline.status_code, 200, timeline.text)
            tasks_by_kind = {item["kind"]: item for item in timeline.json()["tasks"]}

            generate_phases = [item["phase"] for item in tasks_by_kind["generate_document"]["progress_events"]]
            self.assertIn("generate_document_running", generate_phases)
            self.assertIn("generate_document_done", generate_phases)
            self.assertIn("generate_review_task_submitted", generate_phases)

            review_phases = [item["phase"] for item in tasks_by_kind["review_generated_document"]["progress_events"]]
            self.assertIn("generated_validate_document_running", review_phases)
            self.assertIn("generated_compare_rules_running", review_phases)
            self.assertEqual(tasks_by_kind["review_generated_document"]["result"]["comparison"]["status"], "generated_rules_ready")
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_generate_document_worker_action_writes_session_and_sanitizes_dispatch(self) -> None:
        try:
            from app.api import sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services.tasks import create_task, registered_task_actions, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"generate-worker-doc-{uuid4().hex[:8]}"
        session_id = f"generate-worker-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"

        try:
            _write_ready_parse_artifacts(write_json, artifacts_dir, "generate-worker")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "generate-worker.docx",
                    "sha256": "7" * 64,
                    "path": str(document_dir / "generate-worker.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_applied",
                    "student": "generate-worker",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"paper_structure_tree_path": str(artifacts_dir / "generate-worker" / "paper-structure-tree.json")},
                    "structure_application": {"status": "structure_applied", "gate_status": "ready"},
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_passed",
                        "gate_status": "ready",
                        "summary": {"issue_count": 0},
                        "issues": [],
                    },
                    "generation_request": {
                        "strict": True,
                        "strict_level": "standard",
                        "table_fill_mode": "preserve",
                        "template_docx": "/tmp/private-template.docx",
                    },
                },
            )
            task = create_task(
                sessions.GENERATE_DOCUMENT_ACTION,
                context={"session_id": session_id, "document_id": document_id, "share_token": token},
                dispatch={
                    "action": sessions.GENERATE_DOCUMENT_ACTION,
                    "payload": {
                        "session_id": session_id,
                        "share_token": token,
                        "template_docx_path": "/tmp/private-template.docx",
                        "prompt": "private prompt",
                    },
                },
                phase=sessions.GENERATE_DOCUMENT_ACTION,
                execution_mode="broker",
                status="queued",
            )
            task_id = task["task_id"]

            self.assertIn(sessions.GENERATE_DOCUMENT_ACTION, registered_task_actions())
            self.assertIn(sessions.REVIEW_GENERATED_DOCUMENT_ACTION, registered_task_actions())
            queued_message = read_json(task_message_path(task_id))
            self.assertEqual(queued_message["handler_status"], "registered")
            self.assertNotIn(token, str(queued_message))
            self.assertNotIn("/tmp/private-template.docx", str(queued_message))
            self.assertNotIn("private prompt", str(queued_message))

            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(
                    sessions.formatter_service,
                    "generate_document",
                    return_value={"status": "generated", "generated_docx_batch_path": "generated-batch.json"},
                ),
                patch.object(sessions.formatter_service, "validate_document", return_value={"status": "validated"}),
                patch.object(
                    sessions.formatter_service,
                    "compare_generated_rules",
                    return_value={"status": "generated_rules_ready"},
                ),
            ):
                worker_result = run_task_worker_once(worker_id="worker:generate-test", limit=10)

            self.assertIn(task_id, {item["task_id"] for item in worker_result["processed"]})
            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task_payload["status"], "completed")
            self.assertEqual(task_payload["execution"]["worker_id"], "worker:generate-test")
            self.assertEqual(task_payload["dispatch"]["handler_status"], "registered")
            self.assertNotIn(token, str(task_payload["dispatch"]))
            self.assertNotIn("/tmp/private-template.docx", str(task_payload["dispatch"]))
            phases = [event["phase"] for event in task_payload["progress_events"]]
            self.assertIn("task_claimed", phases)
            self.assertIn("generate_document_running", phases)
            self.assertIn("generate_document_done", phases)
            self.assertIn("generate_review_task_submitted", phases)

            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["generation"]["status"], "generated")
            self.assertEqual(saved_session["validation"]["status"], "validated")
            self.assertEqual(saved_session["generated_rule_comparison"]["status"], "generated_rules_ready")

            review_tasks = []
            for task_path in TASKS_DIR.glob("*.json"):
                payload = read_json(task_path)
                if (payload.get("context") or {}).get("session_id") == session_id and payload.get("kind") == sessions.REVIEW_GENERATED_DOCUMENT_ACTION:
                    review_tasks.append(payload)
            self.assertEqual(len(review_tasks), 1)
            review_task = review_tasks[0]
            self.assertEqual(review_task["status"], "completed")
            self.assertEqual(review_task["dispatch"]["handler_status"], "registered")
            review_phases = [event["phase"] for event in review_task["progress_events"]]
            self.assertIn("generated_validate_document_running", review_phases)
            self.assertIn("generated_compare_rules_done", review_phases)
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
            task_message_path(task_id).unlink(missing_ok=True) if "task_id" in locals() else None
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_generate_document_blocks_when_parse_artifacts_are_missing(self) -> None:
        try:
            from app.api import sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services.tasks import create_task, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"generate-missing-parse-doc-{uuid4().hex[:8]}"
        session_id = f"generate-missing-parse-session-{uuid4().hex[:8]}"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "generate-missing-parse.docx",
                    "sha256": "9" * 64,
                    "path": str(document_dir / "generate-missing-parse.docx"),
                    "created_at": now_iso(),
                    "share_token": uuid4().hex,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_applied",
                    "student": "generate-missing-parse",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {},
                },
            )
            task = create_task(
                sessions.GENERATE_DOCUMENT_ACTION,
                context={"session_id": session_id, "document_id": document_id},
                dispatch={"action": sessions.GENERATE_DOCUMENT_ACTION, "payload": {"session_id": session_id}},
                phase=sessions.GENERATE_DOCUMENT_ACTION,
                execution_mode="broker",
                status="queued",
            )
            task_id = task["task_id"]

            with patch.object(sessions.formatter_service, "generate_document") as generate:
                worker_result = run_task_worker_once(
                    worker_id="worker:generate-missing-parse-test",
                    limit=10,
                    task_ids=[task_id],
                )

            self.assertIn(task_id, {item["task_id"] for item in worker_result["processed"]})
            generate.assert_not_called()
            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task_payload["result"]["status"], "generation_blocked_by_missing_parse")
            self.assertEqual(task_payload["result"]["generation"]["summary"]["reason"], "parse_artifacts_missing")
            phases = [event["phase"] for event in task_payload["progress_events"]]
            self.assertIn("generate_blocked_by_missing_parse", phases)
            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["status"], "generation_blocked_by_missing_parse")
        finally:
            if "task_id" in locals():
                (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
                task_message_path(task_id).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_generate_document_blocks_when_structure_ai_review_is_blocked(self) -> None:
        try:
            from app.api import sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services.tasks import create_task, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"generate-structure-block-doc-{uuid4().hex[:8]}"
        session_id = f"generate-structure-block-session-{uuid4().hex[:8]}"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"

        try:
            _write_ready_parse_artifacts(write_json, artifacts_dir, "generate-structure-block")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "generate-structure-block.docx",
                    "sha256": "a" * 64,
                    "path": str(document_dir / "generate-structure-block.docx"),
                    "created_at": now_iso(),
                    "share_token": uuid4().hex,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_ai_review_blocked",
                    "student": "generate-structure-block",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"paper_structure_tree_path": str(artifacts_dir / "generate-structure-block" / "paper-structure-tree.json")},
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_blocked",
                        "gate_status": "blocked",
                        "summary": {"issue_count": 1},
                        "issues": [{"issue_id": "structure-ai-review:one"}],
                    },
                },
            )
            task = create_task(
                sessions.GENERATE_DOCUMENT_ACTION,
                context={"session_id": session_id, "document_id": document_id},
                dispatch={"action": sessions.GENERATE_DOCUMENT_ACTION, "payload": {"session_id": session_id}},
                phase=sessions.GENERATE_DOCUMENT_ACTION,
                execution_mode="broker",
                status="queued",
            )
            task_id = task["task_id"]

            with patch.object(sessions.formatter_service, "generate_document") as generate:
                worker_result = run_task_worker_once(worker_id="worker:generate-structure-block-test", limit=10)

            self.assertIn(task_id, {item["task_id"] for item in worker_result["processed"]})
            generate.assert_not_called()
            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            generation = task_payload["result"]["generation"]
            self.assertEqual(generation["status"], "generation_blocked_by_structure_ai_review")
            self.assertEqual(generation["summary"]["blocking_structure_issue_count"], 1)
            phases = [event["phase"] for event in task_payload["progress_events"]]
            self.assertIn("generate_blocked_by_structure_ai_review", phases)
            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["status"], "generation_blocked_by_structure_ai_review")
        finally:
            if "task_id" in locals():
                (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
                task_message_path(task_id).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_review_generated_document_worker_action_marks_session_failed_on_error(self) -> None:
        try:
            from app.api import sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services.tasks import create_task, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"review-worker-fail-doc-{uuid4().hex[:8]}"
        session_id = f"review-worker-fail-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "review-worker-fail.docx",
                    "sha256": "8" * 64,
                    "path": str(document_dir / "review-worker-fail.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "generated",
                    "student": "review-worker-fail",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {},
                    "generation": {"status": "generated"},
                },
            )
            task = create_task(
                sessions.REVIEW_GENERATED_DOCUMENT_ACTION,
                context={"session_id": session_id, "document_id": document_id, "share_token": token},
                dispatch={
                    "action": sessions.REVIEW_GENERATED_DOCUMENT_ACTION,
                    "payload": {
                        "session_id": session_id,
                        "share_token": token,
                        "artifact_path": str(artifacts_dir / "private.json"),
                    },
                },
                phase=sessions.REVIEW_GENERATED_DOCUMENT_ACTION,
                execution_mode="broker",
                status="queued",
            )
            task_id = task["task_id"]
            self.assertNotIn(token, str(read_json(task_message_path(task_id))))
            self.assertNotIn(str(artifacts_dir), str(read_json(task_message_path(task_id))))

            with patch.object(sessions.formatter_service, "validate_document", side_effect=RuntimeError("boom")):
                worker_result = run_task_worker_once(worker_id="worker:review-fail-test", limit=10)

            self.assertIn(task_id, {item["task_id"] for item in worker_result["failed"]})
            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task_payload["status"], "failed")
            self.assertEqual(task_payload["dispatch"]["handler_status"], "registered")
            self.assertEqual(read_json(session_dir / "session.json")["status"], "generated_review_failed")
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
            task_message_path(task_id).unlink(missing_ok=True) if "task_id" in locals() else None
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_validate_document_worker_action_writes_session_and_sanitizes_dispatch(self) -> None:
        try:
            from app.api import sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services.tasks import create_task, registered_task_actions, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"validate-worker-doc-{uuid4().hex[:8]}"
        session_id = f"validate-worker-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "validate-worker.docx",
                    "sha256": "9" * 64,
                    "path": str(document_dir / "validate-worker.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "generated",
                    "student": "validate-worker",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {},
                    "generation": {"status": "generated"},
                },
            )
            task = create_task(
                sessions.VALIDATE_DOCUMENT_ACTION,
                context={"session_id": session_id, "document_id": document_id, "share_token": token},
                dispatch={
                    "action": sessions.VALIDATE_DOCUMENT_ACTION,
                    "payload": {
                        "session_id": session_id,
                        "share_token": token,
                        "artifact_path": str(artifacts_dir / "private.json"),
                    },
                },
                phase=sessions.VALIDATE_DOCUMENT_ACTION,
                execution_mode="broker",
                status="queued",
            )
            task_id = task["task_id"]

            self.assertIn(sessions.VALIDATE_DOCUMENT_ACTION, registered_task_actions())
            queued_message = read_json(task_message_path(task_id))
            self.assertEqual(queued_message["handler_status"], "registered")
            self.assertNotIn(token, str(queued_message))
            self.assertNotIn(str(artifacts_dir), str(queued_message))

            with patch.object(
                sessions.formatter_service,
                "validate_document",
                return_value={"status": "validated", "summary": {"valid_count": 1}},
            ) as validate_document:
                worker_result = run_task_worker_once(worker_id="worker:validate-test", limit=10)

            self.assertIn(task_id, {item["task_id"] for item in worker_result["processed"]})
            validate_document.assert_called_once()
            self.assertEqual(validate_document.call_args.kwargs["results_dir"], artifacts_dir)
            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task_payload["status"], "completed")
            self.assertEqual(task_payload["execution"]["worker_id"], "worker:validate-test")
            self.assertEqual(task_payload["dispatch"]["handler_status"], "registered")
            phases = [event["phase"] for event in task_payload["progress_events"]]
            self.assertIn("task_claimed", phases)
            self.assertIn("validate_document_running", phases)
            self.assertIn("validate_document_done", phases)
            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["validation"]["status"], "validated")
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
            task_message_path(task_id).unlink(missing_ok=True) if "task_id" in locals() else None
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_ai_repair_preview_exposes_provider_stage_events(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from paper_formater import AiOptions

            from app.api import fixes
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"timeline-ai-fix-doc-{uuid4().hex[:8]}"
        session_id = f"timeline-ai-fix-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "timeline-ai-fix.docx",
                    "sha256": "6" * 64,
                    "path": str(document_dir / "timeline-ai-fix.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "rules_ready",
                    "student": "timeline-student",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {},
                },
            )

            task_payload = {
                "status": "fix_tasks_ready",
                "tasks_path": str(artifacts_dir / "ai-repair-tasks.json"),
                "summary": {"task_count": 2, "skipped_non_ai_failure_count": 1},
            }
            suggestions_payload = {
                "status": "repair_suggestions_ready",
                "suggestions_path": str(artifacts_dir / "ai-repair-suggestions.json"),
                "summary": {"suggestion_count": 2, "status_counts": {"suggested": 1, "ai_unavailable": 1}},
            }
            preview_payload = {
                "status": "ai_suggestion_preview_ready",
                "preview_path": str(artifacts_dir / "fix-plan-ai-preview.json"),
                "summary": {"preview_count": 2, "status_counts": {"blocked": 1, "preview_ready": 1}},
            }

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(fixes, "default_ai_options", return_value=AiOptions(use_ai=True, providers=("codex-cli",), timeout=20)),
                patch.object(fixes.formatter_service, "propose_fixes", return_value=task_payload),
                patch.object(fixes.formatter_service, "build_repair_suggestions", return_value=suggestions_payload),
                patch.object(fixes.formatter_service, "preview_ai_suggestions", return_value=preview_payload),
            ):
                response = client.post(f"/api/sessions/{session_id}/fixes/ai-preview", params={"token": token}, json={})
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(response.json()["result"]["status"], "ai_suggestion_preview_ready")

            timeline = client.get(
                f"/api/sessions/{session_id}/tasks",
                params={"token": token, "include_result": "true"},
            )
            self.assertEqual(timeline.status_code, 200, timeline.text)
            task = next(item for item in timeline.json()["tasks"] if item["kind"] == "preview_ai_suggestion_fixes")
            phases = [event["phase"] for event in task["progress_events"]]
            self.assertIn("ai_repair_tasks_running", phases)
            self.assertIn("ai_repair_provider_call_start", phases)
            self.assertIn("ai_repair_suggestions_done", phases)
            self.assertIn("ai_repair_preview_ready", phases)
            provider_event = next(event for event in task["progress_events"] if event["phase"] == "ai_repair_provider_call_start")
            self.assertEqual(provider_event["providers"], ["codex-cli"])
            self.assertEqual(provider_event["prompt_type"], "ai_repair_suggestion")
            self.assertEqual(provider_event["timeout"], 20)
            self.assertNotIn("deepseek_api_key", provider_event)
            ready_event = task["progress_events"][-1]
            self.assertEqual(ready_event["suggestion_count"], 2)
            self.assertEqual(ready_event["preview_count"], 2)
            self.assertEqual(task["result"]["summary"]["preview_count"], 2)
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
