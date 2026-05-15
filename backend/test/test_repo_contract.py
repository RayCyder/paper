import unittest
import importlib
from pathlib import Path
from shutil import rmtree
from unittest.mock import patch
from uuid import uuid4


class BackendRepositoryContractTests(unittest.TestCase):
    def test_backend_repo_keeps_expected_boundaries(self) -> None:
        backend_root = Path(__file__).resolve().parents[1]

        required_paths = [
            backend_root / "app" / "api",
            backend_root / "app" / "services",
            backend_root / "app" / "storage",
            backend_root / "scripts",
            backend_root / "test",
            backend_root / "README.md",
            backend_root / "app" / "services" / "formatter.py",
        ]
        for path in required_paths:
            self.assertTrue(path.exists(), msg=str(path))

    def test_formatter_adapter_remains_single_backend_entrypoint(self) -> None:
        backend_root = Path(__file__).resolve().parents[1]
        formatter_adapter = (backend_root / "app" / "services" / "formatter.py").read_text(encoding="utf-8")

        self.assertIn("PaperFormatterService", formatter_adapter)
        self.assertIn("formatter_service = PaperFormatterService", formatter_adapter)
        self.assertIn("__all__ = [\"GenerationOptions\", \"formatter_service\"]", formatter_adapter)

    def test_backend_uses_absolute_paper_formater_paths_and_allows_env_override(self) -> None:
        from app.core import config

        self.assertTrue(config.PAPER_FORMATER_ROOT.is_absolute())
        self.assertTrue(config.PAPER_FORMATER_DOCS_DIR.is_absolute())
        self.assertTrue((config.PAPER_FORMATER_DOCS_DIR / "thesis-structure-definition.json").exists())

        custom_root = Path("/tmp/custom-paper-formater-root").resolve()
        custom_docs = Path("/tmp/custom-paper-formater-docs").resolve()
        with patch.dict(
            "os.environ",
            {
                "PAPER_WEB_PAPER_FORMATER_ROOT": str(custom_root),
                "PAPER_WEB_PAPER_FORMATER_DOCS_DIR": str(custom_docs),
            },
        ):
            reloaded = importlib.reload(config)
            self.assertEqual(reloaded.PAPER_FORMATER_ROOT, custom_root)
            self.assertEqual(reloaded.PAPER_FORMATER_DOCS_DIR, custom_docs)
        importlib.reload(config)

    def test_apply_preview_rerun_persists_engine_post_check_plan_on_session(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api.fixes import formatter_service
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"contract-doc-{uuid4().hex[:8]}"
        session_id = f"contract-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        preview_path = artifacts_dir / "fix-plan-preview.json"
        tree_path = artifacts_dir / "contract-student" / "paper-structure-tree.json"
        post_check_plan = {
            "status": "ready",
            "students": ["contract-student"],
            "rule_checks": ["figure_caption.numbering.figure_prefix"],
            "audit_checks": ["generated-format-comparison"],
        }

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "contract.docx",
                    "sha256": "1" * 64,
                    "path": str(document_dir / "contract.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(preview_path, {"status": "fix_plan_preview_ready"})
            write_json(
                tree_path,
                {
                    "root": {
                        "type": "document",
                        "children": [{"type": "body", "id": "body", "children": []}],
                    }
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "fix_plan_preview_ready",
                    "student": "contract-student",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {"paper_structure_tree_path": str(tree_path)},
                    "fix_preview": {"preview_path": str(preview_path)},
                },
            )

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(
                    formatter_service,
                    "apply_fix_plan",
                    return_value={
                        "status": "fix_plan_applied",
                        "post_check_plan": post_check_plan,
                    },
                ) as apply_fix_plan,
                patch.object(
                    formatter_service,
                    "generate_document",
                    return_value={"status": "generated", "generated_docx_batch_path": ""},
                ),
                patch.object(formatter_service, "validate_document", return_value={"status": "validated"}),
                patch.object(
                    formatter_service,
                    "compare_generated_rules",
                    return_value={"status": "generated_rules_ready"},
                ),
            ):
                denied = client.post(
                    f"/api/sessions/{session_id}/fixes/apply-preview-and-rerun",
                    json={"approve_all_preview_ready": True},
                )
                self.assertEqual(denied.status_code, 403, denied.text)

                response = client.post(
                    f"/api/sessions/{session_id}/fixes/apply-preview-and-rerun",
                    params={"token": token},
                    json={"approve_all_preview_ready": True},
                )
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(response.json()["result"]["status"], "completed")
                phases = [item["phase"] for item in response.json()["result"]["progress_events"]]
                self.assertIn("fix_apply_preview_running", phases)
                self.assertIn("fix_generate_document_running", phases)
                self.assertIn("fix_validate_document_running", phases)
                self.assertIn("fix_compare_generated_rules_running", phases)
                apply_fix_plan.assert_called_once()

            restored = client.get(f"/api/sessions/{session_id}", params={"token": token})
            self.assertEqual(restored.status_code, 200, restored.text)
            session = restored.json()["session"]
            self.assertEqual(session["fix_post_check_plan"], post_check_plan)
            self.assertEqual(session["status"], "generated_rules_ready")
            self.assertEqual(
                (session.get("fix_dsl_application") or {}).get("post_check_plan"),
                post_check_plan,
            )
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    task = read_json(task_path)
                except Exception:
                    continue
                if (task.get("context") or {}).get("session_id") == session_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
