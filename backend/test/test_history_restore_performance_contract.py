import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch


class HistoryRestorePerformanceContractTests(unittest.TestCase):
    def test_document_sessions_returns_tokenized_links_for_selected_session(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = "history-links-doc"
        session_id = "history-links-session"
        other_document_id = "history-links-other-doc"
        other_session_id = "history-links-other-session"
        token = "history-links-token"
        document_dir = DOCUMENTS_DIR / document_id
        other_document_dir = DOCUMENTS_DIR / other_document_id
        session_dir = SESSIONS_DIR / session_id
        other_session_dir = SESSIONS_DIR / other_session_id
        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "history.docx",
                    "sha256": "b" * 64,
                    "share_token": token,
                },
            )
            write_json(
                other_document_dir / "document.json",
                {
                    "document_id": other_document_id,
                    "filename": "other.docx",
                    "sha256": "c" * 64,
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "generated_rules_unresolved",
                    "student": "history",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "parse": {},
                },
            )
            write_json(
                other_session_dir / "session.json",
                {
                    "session_id": other_session_id,
                    "document_id": other_document_id,
                    "status": "structure_ready",
                    "student": "other",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "parse": {},
                },
            )

            client = TestClient(app)
            response = client.get(
                f"/api/documents/{document_id}/sessions",
                params={"token": token, "selected_session_id": session_id},
            )
            self.assertEqual(response.status_code, 200, response.text)
            payload = response.json()
            self.assertEqual(payload["selected_session_id"], session_id)
            self.assertEqual(payload["links"]["document"], f"/api/documents/{document_id}?token={token}")
            self.assertEqual(
                payload["links"]["sessions"],
                f"/api/documents/{document_id}/sessions?token={token}&selected_session_id={session_id}",
            )
            self.assertEqual(payload["links"]["selected_session"], f"/api/sessions/{session_id}?token={token}")
            self.assertEqual(payload["sessions"][0]["links"]["session"], f"/api/sessions/{session_id}?token={token}")

            mismatch = client.get(
                f"/api/documents/{document_id}/sessions",
                params={"token": token, "selected_session_id": other_session_id},
            )
            self.assertEqual(mismatch.status_code, 404)
            self.assertEqual(mismatch.json()["detail"], "selected session not found for document")
        finally:
            if document_dir.exists():
                import shutil

                shutil.rmtree(document_dir)
            if other_document_dir.exists():
                import shutil

                shutil.rmtree(other_document_dir)
            if session_dir.exists():
                import shutil

                shutil.rmtree(session_dir)
            if other_session_dir.exists():
                import shutil

                shutil.rmtree(other_session_dir)

    def test_restore_and_structure_payloads_return_lightweight_session(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = "light-restore-doc"
        session_id = "light-restore-session"
        token = "light-restore-token"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        tree_path = artifacts_dir / "paper-structure-tree.json"
        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "restore.docx",
                    "sha256": "a" * 64,
                    "share_token": token,
                },
            )
            write_json(
                tree_path,
                {
                    "schema_version": "paper-structure-tree.v2",
                    "root": {"id": "document", "type": "document", "children": []},
                    "indexes": {},
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "generated_rules_new_failures",
                    "student": "restore",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"paper_structure_tree_path": str(tree_path)},
                    "structure_ai_review_gate": {
                        "gate_status": "blocked",
                        "summary": {"issue_count": 1, "chapter_issue_count": 1},
                        "issues": [
                            {
                                "issue_id": "issue-1",
                                "raw": {
                                    "target": {
                                        "review_id": "paper_structure_tree:chapters[0]",
                                        "path": "chapters[0]",
                                        "title": "第1章 测试",
                                    },
                                    "suggestion": {"large": "x" * 100_000},
                                },
                            }
                        ],
                    },
                    "structure_ai_reviews": {
                        "paper_structure_tree:chapters[0]": {
                            "review_id": "paper_structure_tree:chapters[0]",
                            "suggestion": {"large": "y" * 100_000},
                        }
                    },
                    "generated_rule_comparison": {
                        "status": "generated_rules_new_failures",
                        "comparison_path": str(artifacts_dir / "generated-format-comparison.json"),
                        "summary": {
                            "new_failed_rule_count": 2,
                            "issues": [{"large": "z" * 100_000}],
                            "remaining_action_queue": [
                                {
                                    "status": "unresolved",
                                    "rule_id": "formula_caption.numbering.chapter_sequence",
                                    "rule_description": "公式标题编号应连续。",
                                    "failure_count": 1,
                                    "failures": ["block:108:formula_caption_number_format_invalid"],
                                    "failure_details": [
                                        {
                                            "block_index": 108,
                                            "caption_text": "公式2.1皮尔逊公式",
                                            "role": "formula_caption",
                                        }
                                    ],
                                    "fix_gate": {"auto_apply": True, "fix_strategy": "rewrite_caption_prefix"},
                                    "auto_apply_fix": True,
                                }
                            ],
                        },
                    },
                    "generation": {
                        "status": "generated",
                        "generated_docx_batch_path": str(artifacts_dir / "generated-docx-batch.json"),
                        "summary": {
                            "generated_count": 1,
                            "students": [{"large": "g" * 100_000}],
                        },
                    },
                },
            )

            client = TestClient(app)
            restored = client.get(f"/api/sessions/{session_id}", params={"token": token})
            self.assertEqual(restored.status_code, 200, restored.text)
            session_payload = restored.json()["session"]
            self.assertNotIn("structure_ai_reviews", session_payload)
            self.assertNotIn("structure_review_adjustments", session_payload)
            self.assertEqual(session_payload["structure_ai_review_gate"]["summary"]["issue_count"], 1)
            self.assertNotIn("raw", session_payload["structure_ai_review_gate"]["issues"][0])
            self.assertEqual(session_payload["generated_rule_comparison"]["summary"]["new_failed_rule_count"], 2)
            self.assertEqual(session_payload["generated_rule_comparison"]["summary"]["issues"], {"count": 1})
            queue = session_payload["generated_rule_comparison"]["summary"]["remaining_action_queue"]
            self.assertEqual(queue[0]["rule_id"], "formula_caption.numbering.chapter_sequence")
            self.assertEqual(queue[0]["failure_details"][0]["block_index"], 108)
            self.assertEqual(queue[0]["fix_gate"]["auto_apply"], True)
            self.assertEqual(session_payload["generation"]["summary"]["generated_count"], 1)
            self.assertEqual(session_payload["generation"]["summary"]["students"], {"count": 1})

            structure = client.get(f"/api/sessions/{session_id}/structure", params={"token": token})
            self.assertEqual(structure.status_code, 200, structure.text)
            structure_payload = structure.json()
            self.assertNotIn("structure_ai_reviews", structure_payload["session"])
            self.assertNotIn("raw", structure_payload["chapter_structure_phase"]["gate"]["issues"][0])
            preview = structure_payload["structure_ai_review_previews"]["paper_structure_tree:chapters[0]"]
            self.assertIn("suggestion", preview)
            self.assertNotIn("large", preview["suggestion"])

            detail = client.get(
                f"/api/sessions/{session_id}/structure/reviews/paper_structure_tree:chapters[0]",
                params={"token": token},
            )
            self.assertEqual(detail.status_code, 200, detail.text)
            self.assertIn("suggestion", detail.json()["review"])

            generated_comparison = client.get(
                f"/api/sessions/{session_id}/generated-comparison",
                params={"token": token},
            )
            self.assertEqual(generated_comparison.status_code, 200, generated_comparison.text)
            self.assertEqual(
                generated_comparison.json()["comparison"]["summary"]["issues"][0]["large"],
                "z" * 100_000,
            )
        finally:
            if document_dir.exists():
                import shutil

                shutil.rmtree(document_dir)
            if session_dir.exists():
                import shutil

                shutil.rmtree(session_dir)

    def test_structure_restore_previews_stored_reviews_when_gate_issues_are_empty(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = "resolved-review-history-doc"
        session_id = "resolved-review-history-session"
        token = "resolved-review-history-token"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        tree_path = artifacts_dir / "paper-structure-tree.json"
        review_id = "content:paper_structure_tree:chapters[3].sections[0].subsections[0]"
        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "resolved-review.docx",
                    "sha256": "d" * 64,
                    "share_token": token,
                },
            )
            write_json(
                tree_path,
                {
                    "schema_version": "paper-structure-tree.v2",
                    "root": {"id": "document", "type": "document", "children": []},
                    "indexes": {},
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_ready",
                    "student": "resolved-review",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"paper_structure_tree_path": str(tree_path)},
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_passed",
                        "gate_status": "ready",
                        "summary": {"issue_count": 0, "resolved_issue_count": 1},
                        "issues": [],
                    },
                    "structure_ai_reviews": {
                        review_id: {
                            "status": "suggested",
                            "suggestion": {
                                "review_id": review_id,
                                "review_kind": "content_structure",
                                "status": "needs_confirmation",
                                "verdict": "suggest_change",
                                "reason": "三级标题下缺少正文，需要人工确认。",
                                "requires_user_confirmation": True,
                                "structure_tree_compare": {
                                    "status": "changed",
                                    "compare_mode": "semantic_structure_unit_diff",
                                    "shared_source_content": {"source_markdown": "4.1.1 管理员功能实现"},
                                    "before": {
                                        "structure_tree": {
                                            "unit": {"type": "subsection", "title": "4.1.1 管理员功能实现"}
                                        }
                                    },
                                    "after": {
                                        "structure_tree": {
                                            "unit": {"type": "subsection", "title": "4.1.1 管理员功能实现"}
                                        }
                                    },
                                },
                                "large": "x" * 100_000,
                            },
                        }
                    },
                },
            )

            client = TestClient(app)
            restored = client.get(f"/api/sessions/{session_id}", params={"token": token})
            self.assertEqual(restored.status_code, 200, restored.text)
            self.assertNotIn("structure_ai_reviews", restored.json()["session"])

            structure = client.get(f"/api/sessions/{session_id}/structure", params={"token": token})
            self.assertEqual(structure.status_code, 200, structure.text)
            payload = structure.json()
            self.assertNotIn("structure_ai_reviews", payload["session"])
            previews = payload["structure_ai_review_previews"]
            self.assertIn(review_id, previews)
            preview = previews[review_id]
            self.assertEqual(preview["suggestion"]["review_id"], review_id)
            self.assertEqual(preview["suggestion"]["structure_tree_compare"]["status"], "changed")
            self.assertNotIn("large", preview["suggestion"])
        finally:
            if document_dir.exists():
                import shutil

                shutil.rmtree(document_dir)
            if session_dir.exists():
                import shutil

                shutil.rmtree(session_dir)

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
