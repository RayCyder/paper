import unittest
from shutil import rmtree
from uuid import uuid4


class PreviewRecoveryContractTests(unittest.TestCase):
    def test_preview_recovers_confirmed_tree_range_nodes_without_source_refs(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"preview-range-doc-{uuid4().hex[:8]}"
        session_id = f"preview-range-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        confirmed_tree_path = artifacts_dir / "confirmed-paper-structure-tree.json"

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "preview-range.docx",
                    "sha256": "4" * 64,
                    "path": str(document_dir / "preview-range.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                confirmed_tree_path,
                {
                    "student": "preview-range",
                    "root": {
                        "type": "document",
                        "children": [
                            {
                                "id": "body",
                                "type": "body",
                                "children": [
                                    {
                                        "id": "heading-1",
                                        "type": "chapter_heading",
                                        "role": "chapter_heading",
                                        "text": "第1章 引言",
                                        "range": {"start_block": 7, "end_block": 7},
                                        "children": [],
                                    },
                                    {
                                        "id": "paragraph-1",
                                        "type": "paragraph",
                                        "role": "body",
                                        "text": "这是确认后结构树中的正文。",
                                        "range": {"start_block": 8, "end_block": 8},
                                        "children": [],
                                    },
                                ],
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
                    "status": "structure_ready",
                    "student": "preview-range",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "structure_application": {
                        "status": "applied",
                        "paper_structure_tree_path": str(confirmed_tree_path),
                    },
                },
            )

            client = TestClient(app)
            preview = client.get(f"/api/sessions/{session_id}/preview", params={"token": token})
            self.assertEqual(preview.status_code, 200, preview.text)
            result = preview.json()["result"]
            summary = result["summary"]
            self.assertEqual(summary["item_count"], 2)
            self.assertEqual(summary["preview_item_count"], 2)
            self.assertFalse(summary["download_ready"])
            self.assertEqual(summary["download_block_reason"], "generated_docx_missing")
            self.assertIn("#7", result["html"])
            self.assertIn("第1章 引言", result["html"])
            self.assertIn("#8", result["html"])
            self.assertIn("这是确认后结构树中的正文。", result["html"])
        finally:
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
