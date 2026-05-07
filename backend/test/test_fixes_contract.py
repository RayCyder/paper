import unittest
from shutil import rmtree
from uuid import uuid4


class BackendFixesContractTests(unittest.TestCase):
    def test_get_fixes_returns_empty_queue_before_artifact_exists(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"fixes-doc-{uuid4().hex[:8]}"
        session_id = f"fixes-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "fixes.docx",
                    "sha256": "a" * 64,
                    "path": str(document_dir / "fixes.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "parsed",
                    "student": "fixes",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(session_dir / "artifacts"),
                    "parse": {"content_map_path": "content-map.json", "chapter_map_path": "chapter-map.json"},
                },
            )

            client = TestClient(app)
            response = client.get(f"/api/sessions/{session_id}/fixes", params={"token": token})

            self.assertEqual(response.status_code, 200, response.text)
            queue = response.json()["queue"]
            self.assertEqual(queue["status"], "approval_queue_missing")
            self.assertEqual(queue["queue_count"], 0)
            self.assertEqual(queue["items"], [])
            self.assertIn("approved-content-fixes.json", queue["approval_queue_path"])
            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["status"], "parsed")
            self.assertNotIn("fix_queue", saved_session)
        finally:
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
