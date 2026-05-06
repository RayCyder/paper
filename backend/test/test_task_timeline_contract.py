import unittest
from shutil import rmtree
from uuid import uuid4


class BackendTaskTimelineContractTests(unittest.TestCase):
    def test_session_task_timeline_requires_token_and_hides_result_by_default(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.services.tasks import complete_task, create_task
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
            complete_task(task["task_id"], {"status": "rules_ready", "format_check_batch_path": "batch.json"})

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

            timeline_with_result = client.get(
                f"/api/sessions/{session_id}/tasks",
                params={"token": token, "include_result": "true"},
            )
            self.assertEqual(timeline_with_result.status_code, 200, timeline_with_result.text)
            self.assertEqual(
                timeline_with_result.json()["tasks"][0]["result"]["format_check_batch_path"],
                "batch.json",
            )

            denied_task = client.get(f"/api/tasks/{task['task_id']}")
            self.assertEqual(denied_task.status_code, 403, denied_task.text)
            task_response = client.get(f"/api/tasks/{task['task_id']}", params={"token": token})
            self.assertEqual(task_response.status_code, 200, task_response.text)
            self.assertEqual(task_response.json()["result"]["status"], "rules_ready")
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
