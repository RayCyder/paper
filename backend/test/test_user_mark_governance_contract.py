import unittest
from shutil import rmtree
from unittest.mock import patch
from uuid import uuid4


class BackendUserMarkGovernanceContractTests(unittest.TestCase):
    def test_user_mark_governance_persists_stage_results_and_task_timeline(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import user_marks
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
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
                "summary": {"source_mark_count": 1, "rule_candidate_count": 1, "fix_candidate_count": 1},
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
                denied = client.post(f"/api/sessions/{session_id}/user-marks", json=mark_payload)
                self.assertEqual(denied.status_code, 403, denied.text)

                created = client.post(
                    f"/api/sessions/{session_id}/user-marks",
                    params={"token": token},
                    json=mark_payload,
                )
                self.assertEqual(created.status_code, 200, created.text)
                self.assertEqual(created.json()["result"]["summary"]["rule_candidate_count"], 1)

                listed = client.get(f"/api/sessions/{session_id}/user-marks", params={"token": token})
                self.assertEqual(listed.status_code, 200, listed.text)
                self.assertEqual(listed.json()["candidates"]["summary"]["source_mark_count"], 1)

                reviewed = client.post(
                    f"/api/sessions/{session_id}/user-marks/rule/rule-candidate-1/review",
                    params={"token": token},
                    json={"review_status": "accepted", "reviewer": "contract-test"},
                )
                self.assertEqual(reviewed.status_code, 200, reviewed.text)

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
                    self.assertEqual(response.json()["result"]["status"], expected_status)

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


if __name__ == "__main__":
    unittest.main()
