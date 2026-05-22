import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch


class HistoryRestorePerformanceContractTests(unittest.TestCase):
    def test_document_session_listing_skips_unrelated_large_session_json(self) -> None:
        from app.storage import filesystem
        from app.storage.filesystem import list_document_sessions, write_json

        with TemporaryDirectory() as tmpdir:
            sessions_dir = Path(tmpdir) / "sessions"
            matching_dir = sessions_dir / "session-a"
            unrelated_dir = sessions_dir / "session-b"
            write_json(
                matching_dir / "session.json",
                {
                    "session_id": "session-a",
                    "document_id": "doc-a",
                    "status": "rules_ready",
                    "created_at": "2026-05-22T01:00:00+00:00",
                    "updated_at": "2026-05-22T01:00:00+00:00",
                    "parse": {},
                },
            )
            unrelated_dir.mkdir(parents=True)
            (unrelated_dir / "session.json").write_text(
                '{"session_id": "session-b", "document_id": "doc-b", "payload": "' + ("x" * 200_000),
                encoding="utf-8",
            )

            with patch.object(filesystem, "SESSIONS_DIR", sessions_dir):
                sessions = list_document_sessions("doc-a")

        self.assertEqual([item["session_id"] for item in sessions], ["session-a"])

    def test_session_task_listing_skips_unrelated_large_task_json(self) -> None:
        from app.services import tasks
        from app.services.tasks import list_session_tasks
        from app.storage.filesystem import write_json

        with TemporaryDirectory() as tmpdir:
            tasks_dir = Path(tmpdir) / "tasks"
            tasks_dir.mkdir(parents=True)
            write_json(
                tasks_dir / "task-a.json",
                {
                    "task_id": "task-a",
                    "kind": "run_rules",
                    "status": "completed",
                    "created_at": "2026-05-22T01:00:00+00:00",
                    "updated_at": "2026-05-22T01:00:00+00:00",
                    "context": {"session_id": "session-a", "document_id": "doc-a"},
                    "progress_events": [],
                },
            )
            (tasks_dir / "task-b.json").write_text(
                '{"task_id": "task-b", "context": {"session_id": "session-b"}, "payload": "' + ("x" * 200_000),
                encoding="utf-8",
            )

            with patch.object(tasks, "TASKS_DIR", tasks_dir):
                timeline = list_session_tasks("session-a")

        self.assertEqual([item["task_id"] for item in timeline], ["task-a"])
        self.assertNotIn("result", timeline[0])


if __name__ == "__main__":
    unittest.main()
