import unittest
from shutil import rmtree
from time import monotonic, sleep
from unittest.mock import patch
from uuid import uuid4


class BackendUserMarkGovernanceContractTests(unittest.TestCase):
    def test_user_mark_governance_persists_stage_results_and_task_timeline(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import user_marks
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
            from app.services.tasks import run_task_worker_once
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"mark-doc-{uuid4().hex[:8]}"
        session_id = f"mark-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        candidate_store_path = artifacts_dir / "user-mark-candidates.json"
        candidate_markdown_path = artifacts_dir / "user-mark-candidates.md"

        def candidate_result(status: str) -> dict:
            return {
                "status": status,
                "candidate_store_path": str(candidate_store_path),
                "candidate_markdown_path": str(candidate_markdown_path),
                "rule_candidate": {
                    "candidate_id": "rule-candidate-1",
                    "rule_type": "format_rule",
                    "fix_strategy": "dsl_rule_fix",
                    "risk": "low",
                },
                "fix_candidate": {
                    "candidate_id": "fix-candidate-1",
                    "fix_strategy": "dsl_rule_fix",
                    "risk": "low",
                },
                "summary": {
                    "source_mark_count": 1,
                    "rule_candidate_count": 1,
                    "fix_candidate_count": 1,
                    "supplement_package_count": 1,
                    "rule_type_counts": {"format_rule": 1},
                    "fix_strategy_counts": {"dsl_rule_fix": 1},
                    "risk_counts": {"low": 1},
                },
            }

        stage_payloads = {
            "export": {
                "status": "candidate_drafts_exported",
                "drafts_dir": str(artifacts_dir / "candidate-drafts"),
                "rule_draft_count": 1,
                "fix_draft_count": 1,
            },
            "replay": {
                "status": "candidate_drafts_replayed",
                "replay_path": str(artifacts_dir / "candidate-drafts" / "candidate-draft-replay.json"),
            },
            "preview": {
                "status": "candidate_patch_preview_ready",
                "preview_path": str(artifacts_dir / "candidate-drafts" / "candidate-patch-preview.json"),
            },
            "package": {
                "status": "candidate_review_package_ready",
                "package_path": str(artifacts_dir / "candidate-drafts" / "review-package.json"),
            },
            "plan": {
                "status": "candidate_promotion_plan_ready",
                "plan_path": str(artifacts_dir / "candidate-drafts" / "promotion-plan.json"),
            },
            "merge": {
                "status": "candidate_merge_package_ready",
                "package_path": str(artifacts_dir / "candidate-drafts" / "merge-package.json"),
            },
            "gate": {
                "status": "candidate_merge_acceptance_ready",
                "gate_path": str(artifacts_dir / "candidate-drafts" / "acceptance-gate.json"),
            },
        }

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "mark.docx",
                    "sha256": "7" * 64,
                    "path": str(document_dir / "mark.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_confirmed",
                    "student": "mark-student",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {},
                },
            )

            client = TestClient(app)
            mark_payload = {
                "surface": "rule_report",
                "target": {"rule_id": "table_caption.sequence", "block_index": 12},
                "issue_type": "表题编号异常",
                "description": "用户发现表题编号与学校模板不一致。",
                "expected": "表 1-1",
                "actual": "表1",
                "evidence": {"source": "manual_mark"},
                "created_by": "contract-test",
            }

            with (
                patch.object(user_marks.formatter_service, "create_user_mark", return_value=candidate_result("created")),
                patch.object(user_marks.formatter_service, "list_user_mark_candidates", return_value={"summary": {"source_mark_count": 1}}),
                patch.object(
                    user_marks.formatter_service,
                    "review_user_mark_candidate",
                    return_value=candidate_result("reviewed"),
                ),
                patch.object(
                    user_marks.formatter_service,
                    "export_user_mark_candidate_drafts",
                    return_value=stage_payloads["export"],
                ),
                patch.object(
                    user_marks.formatter_service,
                    "replay_user_mark_candidate_drafts",
                    return_value=stage_payloads["replay"],
                ),
                patch.object(
                    user_marks.formatter_service,
                    "preview_user_mark_candidate_patches",
                    return_value=stage_payloads["preview"],
                ),
                patch.object(
                    user_marks.formatter_service,
                    "export_user_mark_patch_review_package",
                    return_value=stage_payloads["package"],
                ),
                patch.object(
                    user_marks.formatter_service,
                    "plan_user_mark_patch_promotion",
                    return_value=stage_payloads["plan"],
                ),
                patch.object(
                    user_marks.formatter_service,
                    "build_user_mark_patch_merge_package",
                    return_value=stage_payloads["merge"],
                ),
                patch.object(
                    user_marks.formatter_service,
                    "gate_user_mark_merge_acceptance",
                    return_value=stage_payloads["gate"],
                ),
            ):
                def run_submitted_task(task_id: str) -> None:
                    deadline = monotonic() + 3.0
                    while monotonic() < deadline:
                        task_payload = read_json(TASKS_DIR / f"{task_id}.json")
                        if task_payload.get("status") == "completed":
                            return
                        sleep(0.05)
                    worker_result = run_task_worker_once(worker_id="contract-user-mark-worker", limit=1)
                    self.assertEqual(len(worker_result["processed"]), 1, worker_result)
                    self.assertEqual(worker_result["processed"][0]["task_id"], task_id, worker_result)

                denied = client.post(f"/api/sessions/{session_id}/user-marks", json=mark_payload)
                self.assertEqual(denied.status_code, 403, denied.text)

                created = client.post(
                    f"/api/sessions/{session_id}/user-marks",
                    params={"token": token},
                    json=mark_payload,
                )
                self.assertEqual(created.status_code, 200, created.text)
                self.assertEqual(created.json()["result"]["status"], "queued")
                self.assertEqual(created.json()["result"]["dispatch"]["handler_status"], "registered")
                run_submitted_task(created.json()["task_id"])

                listed = client.get(f"/api/sessions/{session_id}/user-marks", params={"token": token})
                self.assertEqual(listed.status_code, 200, listed.text)
                self.assertEqual(listed.json()["candidates"]["summary"]["source_mark_count"], 1)

                reviewed = client.post(
                    f"/api/sessions/{session_id}/user-marks/rule/rule-candidate-1/review",
                    params={"token": token},
                    json={"review_status": "accepted", "reviewer": "contract-test"},
                )
                self.assertEqual(reviewed.status_code, 200, reviewed.text)
                self.assertEqual(reviewed.json()["result"]["status"], "queued")
                run_submitted_task(reviewed.json()["task_id"])

                stage_calls = [
                    ("export-drafts", {}, "user_mark_draft_export", "candidate_drafts_exported"),
                    ("replay-drafts", {}, "user_mark_draft_replay", "candidate_drafts_replayed"),
                    ("preview-patches", {}, "user_mark_patch_preview", "candidate_patch_preview_ready"),
                    ("export-review-package", {}, "user_mark_review_package", "candidate_review_package_ready"),
                    ("plan-promotion", {}, "user_mark_promotion_plan", "candidate_promotion_plan_ready"),
                    ("build-merge-package", {}, "user_mark_merge_package", "candidate_merge_package_ready"),
                    ("gate-merge", {}, "user_mark_merge_acceptance_gate", "candidate_merge_acceptance_ready"),
                ]
                for endpoint, payload, _session_key, expected_status in stage_calls:
                    response = client.post(
                        f"/api/sessions/{session_id}/user-marks/{endpoint}",
                        params={"token": token},
                        json=payload,
                    )
                    self.assertEqual(response.status_code, 200, response.text)
                    self.assertEqual(response.json()["result"]["status"], "queued")
                    self.assertEqual(response.json()["result"]["dispatch"]["handler_status"], "registered")
                    run_submitted_task(response.json()["task_id"])

            restored = client.get(f"/api/sessions/{session_id}", params={"token": token})
            self.assertEqual(restored.status_code, 200, restored.text)
            session = restored.json()["session"]
            self.assertEqual(session["user_mark_candidates"]["summary"]["rule_candidate_count"], 1)
            self.assertEqual(session["user_mark_draft_export"]["status"], "candidate_drafts_exported")
            self.assertEqual(session["user_mark_draft_replay"]["status"], "candidate_drafts_replayed")
            self.assertEqual(session["user_mark_patch_preview"]["status"], "candidate_patch_preview_ready")
            self.assertEqual(session["user_mark_review_package"]["status"], "candidate_review_package_ready")
            self.assertEqual(session["user_mark_promotion_plan"]["status"], "candidate_promotion_plan_ready")
            self.assertEqual(session["user_mark_merge_package"]["status"], "candidate_merge_package_ready")
            self.assertEqual(session["user_mark_merge_acceptance_gate"]["status"], "candidate_merge_acceptance_ready")

            timeline = client.get(f"/api/sessions/{session_id}/tasks", params={"token": token, "limit": 20})
            self.assertEqual(timeline.status_code, 200, timeline.text)
            self.assertTrue(timeline.json()["tasks"])
            self.assertTrue(all("result" not in task for task in timeline.json()["tasks"]))
            self.assertTrue(any(task["kind"] == "gate_user_mark_merge_acceptance" for task in timeline.json()["tasks"]))

            timeline_with_result = client.get(
                f"/api/sessions/{session_id}/tasks",
                params={"token": token, "include_result": "true", "limit": 20},
            )
            self.assertEqual(timeline_with_result.status_code, 200, timeline_with_result.text)
            tasks_by_kind = {task["kind"]: task for task in timeline_with_result.json()["tasks"]}
            create_phases = [event["phase"] for event in tasks_by_kind["create_user_mark"]["progress_events"]]
            self.assertIn("user_mark_candidate_inputs_ready", create_phases)
            self.assertIn("user_mark_candidate_engine_running", create_phases)
            self.assertIn("user_mark_candidates_ready", create_phases)
            create_ready = tasks_by_kind["create_user_mark"]["progress_events"][-1]
            self.assertEqual(create_ready["rule_type"], "format_rule")
            self.assertEqual(create_ready["fix_strategy"], "dsl_rule_fix")
            self.assertEqual(create_ready["supplement_package_count"], 1)

            export_phases = [
                event["phase"]
                for event in tasks_by_kind["export_user_mark_candidate_drafts"]["progress_events"]
            ]
            self.assertIn("user_mark_draft_export_running", export_phases)
            self.assertIn("user_mark_draft_export_done", export_phases)
            export_done = tasks_by_kind["export_user_mark_candidate_drafts"]["progress_events"][-1]
            self.assertEqual(export_done["rule_draft_count"], 1)

            gate_tasks = [
                task
                for task in timeline_with_result.json()["tasks"]
                if task["kind"] == "gate_user_mark_merge_acceptance"
            ]
            self.assertEqual(gate_tasks[0]["result"]["status"], "candidate_merge_acceptance_ready")
            gate_phases = [event["phase"] for event in gate_tasks[0]["progress_events"]]
            self.assertIn("user_mark_merge_acceptance_running", gate_phases)
            self.assertIn("user_mark_merge_acceptance_done", gate_phases)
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

    def test_user_mark_create_and_review_worker_actions_write_session_and_sanitize_dispatch(self) -> None:
        try:
            from app.api import user_marks
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services.tasks import create_task, registered_task_actions, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"mark-worker-doc-{uuid4().hex[:8]}"
        session_id = f"mark-worker-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        candidate_store_path = artifacts_dir / "user-mark-candidates.json"
        candidate_markdown_path = artifacts_dir / "user-mark-candidates.md"

        def candidate_result(status: str) -> dict:
            return {
                "status": status,
                "candidate_store_path": str(candidate_store_path),
                "candidate_markdown_path": str(candidate_markdown_path),
                "rule_candidate": {
                    "candidate_id": "rule-candidate-1",
                    "rule_type": "format_rule",
                    "fix_strategy": "dsl_rule_fix",
                    "risk": "low",
                },
                "fix_candidate": {
                    "candidate_id": "fix-candidate-1",
                    "fix_strategy": "dsl_rule_fix",
                    "risk": "low",
                },
                "summary": {
                    "source_mark_count": 1,
                    "rule_candidate_count": 1,
                    "fix_candidate_count": 1,
                    "supplement_package_count": 1,
                    "rule_type_counts": {"format_rule": 1},
                    "fix_strategy_counts": {"dsl_rule_fix": 1},
                    "risk_counts": {"low": 1},
                },
            }

        created_task_id = ""
        reviewed_task_id = ""
        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "mark-worker.docx",
                    "sha256": "8" * 64,
                    "path": str(document_dir / "mark-worker.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_confirmed",
                    "student": "mark-worker",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {},
                    "user_mark_create_request": {
                        "surface": "rule_report",
                        "target": {"rule_id": "table_caption.sequence"},
                        "issue_type": "表题编号异常",
                        "description": "用户发现表题编号异常",
                        "expected": "表 1-1",
                        "actual": "表1",
                        "evidence": {"source": "manual_mark"},
                        "created_by": "contract-test",
                    },
                    "user_mark_review_request": {
                        "candidate_type": "rule",
                        "candidate_id": "rule-candidate-1",
                        "review": {
                            "review_status": "accepted",
                            "reviewer": "contract-test",
                            "notes": "",
                        },
                    },
                },
            )

            created_task = create_task(
                user_marks.CREATE_USER_MARK_ACTION,
                context={"session_id": session_id, "document_id": document_id, "share_token": token},
                dispatch={
                    "action": user_marks.CREATE_USER_MARK_ACTION,
                    "payload": {
                        "session_id": session_id,
                        "share_token": token,
                        "artifact_path": str(artifacts_dir / "private.json"),
                        "prompt": "private prompt",
                    },
                },
                phase=user_marks.CREATE_USER_MARK_ACTION,
                execution_mode="broker",
                status="queued",
            )
            created_task_id = created_task["task_id"]

            self.assertIn(user_marks.CREATE_USER_MARK_ACTION, registered_task_actions())
            queued_message = read_json(task_message_path(created_task_id))
            self.assertEqual(queued_message["handler_status"], "registered")
            self.assertEqual(queued_message["payload"]["session_id"], session_id)
            self.assertNotIn(token, str(queued_message))
            self.assertNotIn("private prompt", str(queued_message))
            self.assertNotIn(str(artifacts_dir), str(queued_message))

            with patch.object(user_marks.formatter_service, "create_user_mark", return_value=candidate_result("created")):
                worker_result = run_task_worker_once(worker_id="worker:user-mark-create-test", limit=10)

            self.assertIn(created_task_id, {item["task_id"] for item in worker_result["processed"]})
            created_payload = read_json(TASKS_DIR / f"{created_task_id}.json")
            self.assertEqual(created_payload["status"], "completed")
            self.assertEqual(created_payload["execution"]["worker_id"], "worker:user-mark-create-test")
            self.assertEqual(created_payload["result"]["summary"]["rule_candidate_count"], 1)
            self.assertEqual(created_payload["result"]["rule_candidate"]["rule_type"], "format_rule")
            self.assertEqual(created_payload["result"]["summary"]["supplement_package_count"], 1)
            created_phases = [event["phase"] for event in created_payload["progress_events"]]
            self.assertIn("task_claimed", created_phases)
            self.assertIn("user_mark_candidate_engine_running", created_phases)
            self.assertIn("user_mark_candidates_ready", created_phases)
            self.assertEqual(created_payload["progress_events"][-1]["fix_strategy"], "dsl_rule_fix")
            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["status"], "user_mark_candidates_ready")
            self.assertEqual(saved_session["user_mark_candidates"]["summary"]["rule_candidate_count"], 1)
            self.assertEqual(saved_session["user_mark_candidates"]["summary"]["supplement_package_count"], 1)

            reviewed_task = create_task(
                user_marks.REVIEW_USER_MARK_CANDIDATE_ACTION,
                context={"session_id": session_id, "document_id": document_id, "candidate_id": "rule-candidate-1"},
                dispatch={
                    "action": user_marks.REVIEW_USER_MARK_CANDIDATE_ACTION,
                    "payload": {"session_id": session_id, "candidate_store_path": str(candidate_store_path)},
                },
                phase=user_marks.REVIEW_USER_MARK_CANDIDATE_ACTION,
                execution_mode="broker",
                status="queued",
            )
            reviewed_task_id = reviewed_task["task_id"]
            review_message = read_json(task_message_path(reviewed_task_id))
            self.assertEqual(review_message["handler_status"], "registered")
            self.assertNotIn(str(candidate_store_path), str(review_message))

            with patch.object(
                user_marks.formatter_service,
                "review_user_mark_candidate",
                return_value=candidate_result("reviewed"),
            ):
                review_worker_result = run_task_worker_once(worker_id="worker:user-mark-review-test", limit=10)

            self.assertIn(reviewed_task_id, {item["task_id"] for item in review_worker_result["processed"]})
            reviewed_payload = read_json(TASKS_DIR / f"{reviewed_task_id}.json")
            self.assertEqual(reviewed_payload["status"], "completed")
            self.assertEqual(reviewed_payload["result"]["status"], "reviewed")
            review_phases = [event["phase"] for event in reviewed_payload["progress_events"]]
            self.assertIn("user_mark_candidate_review_engine_running", review_phases)
            self.assertIn("user_mark_candidate_review_ready", review_phases)
            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["user_mark_candidates"]["summary"]["fix_candidate_count"], 1)
        finally:
            for task_id in [created_task_id, reviewed_task_id]:
                if task_id:
                    (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
                    task_message_path(task_id).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_user_mark_create_worker_action_marks_session_failed_on_error(self) -> None:
        try:
            from app.api import user_marks
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services.tasks import create_task, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"mark-worker-fail-doc-{uuid4().hex[:8]}"
        session_id = f"mark-worker-fail-session-{uuid4().hex[:8]}"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        task_id = ""
        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "mark-worker-fail.docx",
                    "sha256": "9" * 64,
                    "path": str(document_dir / "mark-worker-fail.docx"),
                    "created_at": now_iso(),
                    "share_token": uuid4().hex,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_confirmed",
                    "student": "mark-worker-fail",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {},
                    "user_mark_create_request": {
                        "surface": "rule_report",
                        "target": {"rule_id": "table_caption.sequence"},
                        "issue_type": "表题编号异常",
                        "description": "用户发现表题编号异常",
                    },
                },
            )
            task = create_task(
                user_marks.CREATE_USER_MARK_ACTION,
                context={"session_id": session_id, "document_id": document_id},
                dispatch={"action": user_marks.CREATE_USER_MARK_ACTION, "payload": {"session_id": session_id}},
                phase=user_marks.CREATE_USER_MARK_ACTION,
                execution_mode="broker",
                status="queued",
            )
            task_id = task["task_id"]

            with patch.object(user_marks.formatter_service, "create_user_mark", side_effect=RuntimeError("mark boom")):
                worker_result = run_task_worker_once(worker_id="worker:user-mark-create-fail-test", limit=10)

            self.assertIn(task_id, {item["task_id"] for item in worker_result["failed"]})
            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task_payload["status"], "failed")
            self.assertEqual(task_payload["error"]["type"], "RuntimeError")
            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["status"], "user_mark_candidate_failed")
        finally:
            if task_id:
                (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
                task_message_path(task_id).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_user_mark_governance_stage_worker_actions_write_session_and_sanitize_dispatch(self) -> None:
        try:
            from app.api import user_marks
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services.tasks import create_task, registered_task_actions, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"mark-stage-worker-doc-{uuid4().hex[:8]}"
        session_id = f"mark-stage-worker-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        private_path = str(artifacts_dir / "private-candidate-path.json")
        task_ids: list[str] = []

        stage_payloads = {
            "export": {
                "status": "candidate_drafts_exported",
                "drafts_dir": str(artifacts_dir / "candidate-drafts"),
                "rule_draft_count": 1,
                "fix_draft_count": 1,
            },
            "replay": {
                "status": "candidate_drafts_replayed",
                "replay_path": str(artifacts_dir / "candidate-drafts" / "candidate-draft-replay.json"),
            },
            "preview": {
                "status": "candidate_patch_preview_ready",
                "preview_path": str(artifacts_dir / "candidate-drafts" / "candidate-patch-preview.json"),
            },
            "package": {
                "status": "candidate_review_package_ready",
                "package_path": str(artifacts_dir / "candidate-drafts" / "review-package.json"),
            },
            "plan": {
                "status": "candidate_promotion_plan_ready",
                "plan_path": str(artifacts_dir / "candidate-drafts" / "promotion-plan.json"),
            },
            "merge": {
                "status": "candidate_merge_package_ready",
                "package_path": str(artifacts_dir / "candidate-drafts" / "merge-package.json"),
            },
            "gate": {
                "status": "candidate_merge_acceptance_ready",
                "gate_path": str(artifacts_dir / "candidate-drafts" / "acceptance-gate.json"),
            },
        }
        action_cases = [
            (
                user_marks.EXPORT_USER_MARK_CANDIDATE_DRAFTS_ACTION,
                "user_mark_draft_export",
                "user_mark_draft_export_done",
                "user_mark_draft_export_request",
                {"include_statuses": ["accepted"], "drafts_dir": private_path},
                "export_user_mark_candidate_drafts",
                stage_payloads["export"],
            ),
            (
                user_marks.REPLAY_USER_MARK_CANDIDATE_DRAFTS_ACTION,
                "user_mark_draft_replay",
                "user_mark_draft_replay_done",
                "user_mark_draft_replay_request",
                {"drafts_dir": private_path},
                "replay_user_mark_candidate_drafts",
                stage_payloads["replay"],
            ),
            (
                user_marks.PREVIEW_USER_MARK_CANDIDATE_PATCHES_ACTION,
                "user_mark_patch_preview",
                "user_mark_patch_preview_done",
                "user_mark_patch_preview_request",
                {"drafts_dir": private_path, "replay_path": private_path},
                "preview_user_mark_candidate_patches",
                stage_payloads["preview"],
            ),
            (
                user_marks.EXPORT_USER_MARK_PATCH_REVIEW_PACKAGE_ACTION,
                "user_mark_review_package",
                "user_mark_review_package_done",
                "user_mark_review_package_request",
                {"drafts_dir": private_path, "replay_path": private_path, "preview_path": private_path},
                "export_user_mark_patch_review_package",
                stage_payloads["package"],
            ),
            (
                user_marks.PLAN_USER_MARK_PATCH_PROMOTION_ACTION,
                "user_mark_promotion_plan",
                "user_mark_promotion_plan_done",
                "user_mark_promotion_plan_request",
                {
                    "drafts_dir": private_path,
                    "replay_path": private_path,
                    "preview_path": private_path,
                    "package_path": private_path,
                },
                "plan_user_mark_patch_promotion",
                stage_payloads["plan"],
            ),
            (
                user_marks.BUILD_USER_MARK_PATCH_MERGE_PACKAGE_ACTION,
                "user_mark_merge_package",
                "user_mark_merge_package_done",
                "user_mark_merge_package_request",
                {
                    "drafts_dir": private_path,
                    "replay_path": private_path,
                    "preview_path": private_path,
                    "package_path": private_path,
                    "plan_path": private_path,
                },
                "build_user_mark_patch_merge_package",
                stage_payloads["merge"],
            ),
            (
                user_marks.GATE_USER_MARK_MERGE_ACCEPTANCE_ACTION,
                "user_mark_merge_acceptance_gate",
                "user_mark_merge_acceptance_done",
                "user_mark_merge_acceptance_request",
                {"drafts_dir": private_path, "plan_path": private_path, "merge_package_path": private_path},
                "gate_user_mark_merge_acceptance",
                stage_payloads["gate"],
            ),
        ]

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "mark-stage-worker.docx",
                    "sha256": "a" * 64,
                    "path": str(document_dir / "mark-stage-worker.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            session_payload = {
                "session_id": session_id,
                "document_id": document_id,
                "status": "user_mark_candidates_ready",
                "student": "mark-stage-worker",
                "created_at": now_iso(),
                "updated_at": now_iso(),
                "artifacts_dir": str(artifacts_dir),
                "parse": {},
                "user_mark_draft_replay": {"replay_path": private_path},
                "user_mark_patch_preview": {"preview_path": private_path},
                "user_mark_review_package": {"package_path": private_path},
                "user_mark_promotion_plan": {"plan_path": private_path},
                "user_mark_merge_package": {"package_path": private_path},
            }
            for _action, _result_key, _done_phase, request_key, request_payload, _method_name, _result in action_cases:
                session_payload[request_key] = request_payload
            write_json(session_dir / "session.json", session_payload)

            registered = registered_task_actions()
            for action_name, *_rest in action_cases:
                self.assertIn(action_name, registered)
                task = create_task(
                    action_name,
                    context={"session_id": session_id, "document_id": document_id, "share_token": token},
                    dispatch={
                        "action": action_name,
                        "payload": {
                            "session_id": session_id,
                            "share_token": token,
                            "candidate_store_path": private_path,
                            "prompt": "private prompt",
                        },
                    },
                    phase=action_name,
                    execution_mode="broker",
                    status="queued",
                )
                task_ids.append(task["task_id"])
                queued_message = read_json(task_message_path(task["task_id"]))
                self.assertEqual(queued_message["handler_status"], "registered")
                self.assertNotIn(token, str(queued_message))
                self.assertNotIn("private prompt", str(queued_message))
                self.assertNotIn(str(artifacts_dir), str(queued_message))

            patchers = [
                patch.object(user_marks.formatter_service, method_name, return_value=result)
                for *_prefix, method_name, result in action_cases
            ]
            for patcher in patchers:
                patcher.start()
            try:
                worker_result = run_task_worker_once(worker_id="worker:user-mark-stage-test", limit=20)
            finally:
                for patcher in reversed(patchers):
                    patcher.stop()

            self.assertEqual(len(worker_result["processed"]), len(action_cases))
            saved_session = read_json(session_dir / "session.json")
            for task_id, (_action, result_key, done_phase, *_rest) in zip(task_ids, action_cases):
                task_payload = read_json(TASKS_DIR / f"{task_id}.json")
                self.assertEqual(task_payload["status"], "completed")
                self.assertEqual(task_payload["execution"]["worker_id"], "worker:user-mark-stage-test")
                phases = [event["phase"] for event in task_payload["progress_events"]]
                self.assertIn("task_claimed", phases)
                self.assertIn(done_phase, phases)
                self.assertEqual(saved_session[result_key]["status"], task_payload["result"]["status"])

        finally:
            for task_id in task_ids:
                (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
                task_message_path(task_id).unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
