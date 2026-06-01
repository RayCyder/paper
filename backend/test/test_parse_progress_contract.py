import unittest
from shutil import rmtree
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4


def _write_ready_structure_tree(write_json, output_dir, student: str, *, title: str = "解析树") -> str:
    tree_path = output_dir / student / "paper-structure-tree.json"
    chapter_id = f"{student}-chapter"
    write_json(
        tree_path,
        {
            "student": student,
            "root": {
                "type": "document",
                "children": [
                    {
                        "id": chapter_id,
                        "type": "chapter",
                        "number": "1",
                        "title": title,
                        "range": {"start_block": 1, "end_block": 1},
                        "children": [],
                    }
                ],
            },
            "indexes": {
                "node_count": 2,
                "content_node_count": 0,
            },
        },
    )
    write_json(
        output_dir / student / "chaptermap.v2.json",
        {
            "student": student,
            "chapters": [
                {
                    "id": chapter_id,
                    "number": "1",
                    "title": title,
                    "range": {"start_block": 1, "end_block": 1},
                }
            ],
            "summary": {"chapter_count": 1},
        },
    )
    return str(tree_path)


def _passed_structure_review_result(review_path: str) -> dict:
    review_id = "paper_structure_tree:chapters[0].sections[0]"
    return {
        "status": "structure_ai_review_passed",
        "gate_status": "ready",
        "review_path": review_path,
        "summary": {"issue_count": 0, "target_count": 1, "review_count": 1},
        "issues": [],
        "reviews": [
            {
                "target": {
                    "review_id": review_id,
                    "target": {"source": "paper_structure_tree", "path": "chapters[0].sections[0]", "target_type": "section"},
                },
                "task": {"review_id": review_id, "artifact": "single_structure_review_task"},
                "suggestion": {"review_id": review_id, "verdict": "keep_current"},
            }
        ],
    }


class BackendParseProgressContractTests(unittest.TestCase):
    def test_keep_current_structure_adjustment_downgrades_changed_compare(self) -> None:
        from app.api.sessions import _derive_structure_review_adjustment

        adjustment = _derive_structure_review_adjustment(
            "paper_structure_tree:chapters[0].sections[2]",
            {
                "verdict": "keep_current",
                "structure_tree_compare": {
                    "status": "changed",
                    "summary": {"changed": 12, "same": 0},
                    "diffs": [{"type": "field_changed", "field": "end", "before": 138, "after": 92}],
                },
            },
            {"path": "chapters[0].sections[2]", "target_type": "section"},
        )

        self.assertEqual(adjustment["raw_compare_status"], "changed")
        self.assertEqual(adjustment["compare_status"], "same")
        self.assertEqual(adjustment["adjustment_scope"], "no_structural_change")

    def test_auto_format_only_structure_adjustment_is_non_structural(self) -> None:
        from app.api.sessions import _derive_structure_review_adjustment

        adjustment = _derive_structure_review_adjustment(
            "holistic:para-0101",
            {
                "verdict": "needs_human_review",
                "structure_tree_compare": {
                    "status": "auto_format_only",
                    "compare_mode": "holistic_heading_number_auto_format",
                    "summary": {"changed": 0, "same": 1, "auto_format_only": 1},
                    "diffs": [{"type": "heading_title_normalization", "changed_fields": ["title"], "block_index": 101}],
                },
            },
            {"path": "chapters[1].sections[0]", "target_type": "section_heading"},
        )

        self.assertEqual(adjustment["raw_compare_status"], "auto_format_only")
        self.assertEqual(adjustment["compare_status"], "same")
        self.assertEqual(adjustment["adjustment_scope"], "no_structural_change")

    def test_upload_document_auto_starts_check_report_parse_task(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import documents
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import read_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        try:
            task_id = f"upload-auto-parse-task-{uuid4().hex[:8]}"
            accepted = {"accepted": True, "task_id": task_id, "status": "queued"}

            with patch.object(
                documents,
                "submit_tracked_task",
                return_value=SimpleNamespace(task={"task_id": task_id}, accepted=accepted),
            ) as submit_task:
                response = TestClient(app).post(
                    "/api/documents",
                    files={
                        "file": (
                            f"upload-auto-{uuid4().hex[:8]}.docx",
                            b"fake docx bytes",
                            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                        )
                    },
                )

            self.assertEqual(response.status_code, 200)
            payload = response.json()
            self.assertEqual(payload["task_id"], task_id)
            self.assertEqual(payload["auto_report"]["task_id"], task_id)
            self.assertEqual(payload["auto_report"]["session_id"], payload["session_id"])
            self.assertTrue(payload["share_token"])
            session = read_json(SESSIONS_DIR / payload["session_id"] / "session.json")
            self.assertEqual(session["status"], "parse_queued")
            self.assertEqual(session["document_id"], payload["document_id"])
            submit_task.assert_called_once()
            self.assertEqual(submit_task.call_args.args[0], "parse_document")
            self.assertEqual(submit_task.call_args.kwargs["context"]["session_id"], payload["session_id"])
            self.assertEqual(submit_task.call_args.kwargs["dispatch"]["payload"]["session_id"], payload["session_id"])
        finally:
            if "payload" in locals():
                rmtree(DOCUMENTS_DIR / payload["document_id"], ignore_errors=True)
                rmtree(SESSIONS_DIR / payload["session_id"], ignore_errors=True)

    def test_manual_generated_remediation_upload_persists_source_context(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import documents
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        source_document_id = f"manual-source-doc-{uuid4().hex[:8]}"
        source_session_id = f"manual-source-session-{uuid4().hex[:8]}"
        source_token = uuid4().hex
        source_document_dir = DOCUMENTS_DIR / source_document_id
        source_session_dir = SESSIONS_DIR / source_session_id
        source_artifacts_dir = source_session_dir / "artifacts"
        uploaded_payload = None

        try:
            write_json(
                source_document_dir / "document.json",
                {
                    "document_id": source_document_id,
                    "filename": "manual-source.docx",
                    "sha256": "3" * 64,
                    "path": str(source_document_dir / "manual-source.docx"),
                    "created_at": now_iso(),
                    "share_token": source_token,
                },
            )
            write_json(
                source_artifacts_dir / "generated-format-comparison.json",
                {
                    "generated_structure_issue_count": 0,
                    "new_failed_rule_count": 0,
                    "unresolved_rule_count": 5,
                    "remaining_action_queue": [{"rule_id": f"manual.rule.{index}"} for index in range(5)],
                    "manual_resolution_plan": {
                        "schema_version": "generated-manual-resolution-plan.v1",
                        "status": "manual_input_required",
                        "manual_action_count": 5,
                        "resolution_type_counts": {
                            "manual_abstract_rewrite": 1,
                            "signature_asset_import": 2,
                            "signature_text_completion": 2,
                        },
                        "groups": [
                            {
                                "resolution_type": "manual_abstract_rewrite",
                                "action_label": "人工改写摘要或关键词",
                                "next_action": "人工确认后重新解析源 DOCX。",
                                "action_count": 1,
                                "rule_ids": ["abstract_en.content.keywords_in_abstract"],
                                "post_checks": ["rerun_same_format_rule"],
                                "allow_ai_suggestion": True,
                            },
                            {
                                "resolution_type": "signature_asset_import",
                                "action_label": "补齐签名图片资产",
                                "next_action": "导入真实签名图片后重传。",
                                "action_count": 2,
                                "rule_ids": [
                                    "copyright_authorization_signatures.images.complete",
                                    "originality_commitment_signatures.images.complete",
                                ],
                                "post_checks": ["asset_present_after_manual_fix"],
                                "allow_ai_suggestion": False,
                            },
                        ],
                    },
                },
            )
            write_json(
                source_session_dir / "session.json",
                {
                    "session_id": source_session_id,
                    "document_id": source_document_id,
                    "status": "generated_rules_unresolved",
                    "student": "manual-source",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(source_artifacts_dir),
                },
            )

            task_id = f"manual-remediation-task-{uuid4().hex[:8]}"
            accepted = {"accepted": True, "task_id": task_id, "status": "queued"}
            with patch.object(
                documents,
                "submit_tracked_task",
                return_value=SimpleNamespace(task={"task_id": task_id}, accepted=accepted),
            ) as submit_task:
                response = TestClient(app).post(
                    "/api/documents",
                    data={
                        "manual_resolution_source_session_id": source_session_id,
                        "manual_resolution_source_token": source_token,
                    },
                    files={
                        "file": (
                            f"manual-remediation-{uuid4().hex[:8]}.docx",
                            b"fake corrected docx bytes",
                            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                        )
                    },
                )

            self.assertEqual(response.status_code, 200, response.text)
            uploaded_payload = response.json()
            session = read_json(SESSIONS_DIR / uploaded_payload["session_id"] / "session.json")
            source = session["manual_resolution_source"]
            self.assertEqual(source["schema_version"], "source-docx-remediation.v1")
            self.assertEqual(source["source_session_id"], source_session_id)
            self.assertEqual(source["source_document_id"], source_document_id)
            self.assertEqual(source["generated_comparison_status"], "generated_rules_unresolved")
            self.assertEqual(source["manual_action_count"], 5)
            self.assertEqual(source["resolution_type_counts"]["signature_asset_import"], 2)
            self.assertEqual(source["groups"][0]["rule_ids"], ["abstract_en.content.keywords_in_abstract"])
            task_context = submit_task.call_args.kwargs["context"]
            self.assertEqual(task_context["trigger"], "manual_generated_remediation_reupload")
            self.assertEqual(task_context["source_session_id"], source_session_id)
            self.assertEqual(task_context["manual_action_count"], 5)
            self.assertNotIn("share_token", task_context)
        finally:
            rmtree(source_document_dir, ignore_errors=True)
            rmtree(source_session_dir, ignore_errors=True)
            if uploaded_payload:
                rmtree(DOCUMENTS_DIR / uploaded_payload["document_id"], ignore_errors=True)
                rmtree(SESSIONS_DIR / uploaded_payload["session_id"], ignore_errors=True)

    def test_manual_generated_remediation_parse_persists_source_context_for_duplicate_document(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import documents
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"manual-duplicate-doc-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        payload = None
        source_context = {
            "schema_version": "source-docx-remediation.v1",
            "source": "generated_comparison_manual_resolution_plan",
            "source_session_id": "source-session",
            "source_document_id": "source-doc",
            "generated_comparison_status": "generated_rules_unresolved",
            "manual_action_count": 3,
            "groups": [{"resolution_type": "signature_asset_import", "action_count": 2}],
        }

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "manual-duplicate.docx",
                    "sha256": "4" * 64,
                    "path": str(document_dir / "manual-duplicate.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            task_id = f"manual-duplicate-task-{uuid4().hex[:8]}"
            with (
                patch.object(documents, "_manual_resolution_context", return_value=source_context) as context_from_source,
                patch.object(
                    documents,
                    "submit_tracked_task",
                    return_value=SimpleNamespace(task={"task_id": task_id}, accepted={"accepted": True, "task_id": task_id}),
                ),
            ):
                response = TestClient(app).post(
                    f"/api/documents/{document_id}/parse",
                    params={"token": token},
                    json={
                        "manual_resolution_source_session_id": "source-session",
                        "manual_resolution_source_token": "source-token",
                    },
                )

            self.assertEqual(response.status_code, 200, response.text)
            context_from_source.assert_called_once_with("source-session", "source-token")
            payload = response.json()
            session = read_json(SESSIONS_DIR / payload["session_id"] / "session.json")
            self.assertEqual(session["manual_resolution_source"], source_context)
        finally:
            rmtree(document_dir, ignore_errors=True)
            if payload:
                rmtree(SESSIONS_DIR / payload["session_id"], ignore_errors=True)

    def test_parse_document_persists_stage_and_ai_provider_progress(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.services import parse_tasks
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"parse-progress-doc-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        docx_path = document_dir / "progress.docx"
        rules_result = {
            "status": "rules_ready",
            "format_check_batch_path": str(document_dir / "format-check-batch.json"),
            "summary": {"failed": 0},
        }

        def parse_side_effect(*, docx_path, results_dir, student, ai_options, progress_callback):
            self.assertFalse(ai_options.use_ai)
            for phase in (
                "manifest_ready",
                "content_semantics_running",
                "ai_provider_call_start",
                "ai_provider_call_end",
                "content_semantics_done",
                "chapter_structure_running",
                "chapter_structure_done",
            ):
                payload = {"phase": phase}
                if phase.startswith("ai_provider"):
                    payload.update({"provider": "deepseek-api", "prompt_type": "content_block_review", "timeout": 300})
                if phase in {"content_semantics_done", "chapter_structure_done"}:
                    payload.update(
                        {
                            "content_block_count": 9,
                            "content_item_count": 3,
                            "content_needs_review_count": 2,
                            "chapter_heading_reconciliation_split_item_count": 1,
                            "chapter_heading_reconciliation_restored_heading_count": 2,
                            "chapter_count": 1,
                            "chapter_needs_review_count": 1,
                            "non_body_item_count": 2,
                        }
                    )
                progress_callback(payload)
            return {
                "status": "parsed",
                "student": student,
                "results_dir": str(results_dir),
                "paper_structure_tree_path": _write_ready_structure_tree(write_json, results_dir, student),
                "summary": {"content": {}, "chapter": {}, "needs_review_count": 0},
            }

        try:
            docx_path.parent.mkdir(parents=True, exist_ok=True)
            docx_path.write_bytes(b"fake docx; formatter is mocked")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": docx_path.name,
                    "sha256": "6" * 64,
                    "path": str(docx_path),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(parse_tasks.formatter_service, "parse_document", side_effect=parse_side_effect),
                patch.object(
                    parse_tasks.formatter_service,
                    "review_chapter_structure_batch",
                    return_value=_passed_structure_review_result(str(document_dir / "chapter-structure-ai-review.json")),
                ),
                patch.object(parse_tasks.formatter_service, "run_rules", return_value=rules_result),
                patch("app.api.rules._submit_auto_generate_task", return_value=None),
            ):
                response = client.post(f"/api/documents/{document_id}/parse", params={"token": token})
                self.assertEqual(response.status_code, 200, response.text)
                payload = response.json()
                task_id = payload["task_id"]
                session_id = payload["session_id"]

            task = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task["status"], "completed")
            self.assertEqual(task["progress"]["phase"], "chapter_structure_done")
            self.assertEqual(task["progress"]["provider"], "deepseek-api")
            self.assertEqual(task["progress"]["prompt_type"], "content_block_review")
            self.assertEqual(task["progress"]["timeout"], 300)
            self.assertEqual(task["progress"]["content_block_count"], 9)
            self.assertEqual(task["progress"]["content_item_count"], 3)
            self.assertEqual(task["progress"]["content_needs_review_count"], 2)
            self.assertEqual(task["progress"]["chapter_heading_reconciliation_split_item_count"], 1)
            self.assertEqual(task["progress"]["chapter_heading_reconciliation_restored_heading_count"], 2)
            self.assertEqual(task["progress"]["chapter_count"], 1)
            self.assertEqual(task["progress"]["chapter_needs_review_count"], 1)
            self.assertEqual(task["progress"]["non_body_item_count"], 2)

            session = read_json(SESSIONS_DIR / session_id / "session.json")
            self.assertEqual(session["status"], "rules_ready")
            self.assertEqual(session["parse"]["status"], "parsed")
            self.assertEqual(session["rules"]["status"], "rules_ready")
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("document_id") == document_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            for session_path in SESSIONS_DIR.glob("*/session.json"):
                try:
                    payload = read_json(session_path)
                except Exception:
                    continue
                if payload.get("document_id") == document_id:
                    rmtree(session_path.parent, ignore_errors=True)

    def test_parse_success_survives_auto_structure_review_submission_artifact_404(self) -> None:
        try:
            from fastapi import HTTPException
            from fastapi.testclient import TestClient

            from app.services import parse_tasks
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"parse-auto-review-artifact-404-doc-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        docx_path = document_dir / "artifact-404.docx"

        def parse_side_effect(*, docx_path, results_dir, student, ai_options, progress_callback):
            progress_callback({"phase": "parse_artifacts_ready"})
            return {
                "status": "parsed",
                "student": student,
                "results_dir": str(results_dir),
                "paper_structure_tree_path": _write_ready_structure_tree(write_json, results_dir, student),
                "summary": {"content": {}, "chapter": {}, "needs_review_count": 0},
            }

        try:
            docx_path.parent.mkdir(parents=True, exist_ok=True)
            docx_path.write_bytes(b"fake docx; formatter is mocked")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": docx_path.name,
                    "sha256": "a" * 64,
                    "path": str(docx_path),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(parse_tasks, "STRUCTURE_AI_REVIEW_ENABLED", True),
                patch.object(parse_tasks.formatter_service, "parse_document", side_effect=parse_side_effect),
                patch.object(
                    parse_tasks,
                    "_submit_structure_ai_review_task",
                    side_effect=HTTPException(status_code=404, detail="artifact not found: e3137203-a6b8-4562-91ec-2b746edbb2c6.json"),
                ),
            ):
                response = client.post(f"/api/documents/{document_id}/parse", params={"token": token})
                self.assertEqual(response.status_code, 200, response.text)
                payload = response.json()
                task_id = payload["task_id"]
                session_id = payload["session_id"]

            task = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task["status"], "completed")
            self.assertEqual(task["result"]["status"], "parsed")
            self.assertEqual(task["result"]["auto_structure_ai_review_error"]["status_code"], 404)
            self.assertIn("e3137203-a6b8-4562-91ec-2b746edbb2c6.json", task["result"]["auto_structure_ai_review_error"]["message"])

            session = read_json(SESSIONS_DIR / session_id / "session.json")
            self.assertEqual(session["status"], "parsed")
            self.assertEqual(session["parse"]["status"], "parsed")
            self.assertEqual(session["auto_structure_ai_review_error"]["status_code"], 404)
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("document_id") == document_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            for session_path in SESSIONS_DIR.glob("*/session.json"):
                try:
                    payload = read_json(session_path)
                except Exception:
                    continue
                if payload.get("document_id") == document_id:
                    rmtree(session_path.parent, ignore_errors=True)

    def test_parse_success_stops_at_structure_stage_when_structure_ai_review_disabled(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import documents, rules
            from app.services import parse_tasks
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"parse-auto-rules-doc-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        docx_path = document_dir / "auto-rules.docx"

        def parse_side_effect(*, docx_path, results_dir, student, ai_options, progress_callback):
            output_dir = results_dir / student
            tree_path = _write_ready_structure_tree(write_json, results_dir, student)
            progress_callback({"phase": "chapter_structure_done", "content_block_count": 0, "chapter_count": 0})
            return {
                "status": "parsed",
                "student": student,
                "results_dir": str(results_dir),
                "paper_structure_tree_path": tree_path,
                "summary": {"content": {}, "chapter": {}, "needs_review_count": 0},
            }

        rules_result = {
            "status": "rules_ready",
            "format_check_batch_path": str(document_dir / "format-check-batch.json"),
            "summary": {"failed": 0},
        }

        try:
            docx_path.parent.mkdir(parents=True, exist_ok=True)
            docx_path.write_bytes(b"fake docx; formatter is mocked")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": docx_path.name,
                    "sha256": "7" * 64,
                    "path": str(docx_path),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(documents, "PARSE_TASK_TIMEOUT_SECONDS", 111),
                patch.object(parse_tasks, "RULES_TASK_TIMEOUT_SECONDS", 222),
                patch.object(parse_tasks, "STRUCTURE_AI_REVIEW_ENABLED", False),
                patch.object(parse_tasks.formatter_service, "parse_document", side_effect=parse_side_effect),
                patch.object(rules.formatter_service, "run_rules", return_value=rules_result) as run_rules,
            ):
                response = client.post(f"/api/documents/{document_id}/parse", params={"token": token})
                self.assertEqual(response.status_code, 200, response.text)
                payload = response.json()
                parse_task_id = payload["task_id"]
                session_id = payload["session_id"]

            run_rules.assert_not_called()
            session = read_json(SESSIONS_DIR / session_id / "session.json")
            self.assertEqual(session["status"], "parsed")
            self.assertNotIn("rules", session)

            parse_task = read_json(TASKS_DIR / f"{parse_task_id}.json")
            self.assertEqual(parse_task["execution"]["timeout_seconds"], 111)
            self.assertNotIn("auto_rules_task_id", parse_task["result"])
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("document_id") == document_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            for session_path in SESSIONS_DIR.glob("*/session.json"):
                try:
                    payload = read_json(session_path)
                except Exception:
                    continue
                if payload.get("document_id") == document_id:
                    rmtree(session_path.parent, ignore_errors=True)

    def test_parse_success_runs_structure_ai_review_before_rules_when_enabled(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import documents, rules
            from app.services import parse_tasks
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"parse-auto-structure-review-doc-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        docx_path = document_dir / "auto-structure-review.docx"

        def parse_side_effect(*, docx_path, results_dir, student, ai_options, progress_callback):
            tree_path = _write_ready_structure_tree(write_json, results_dir, student)
            return {
                "status": "parsed",
                "student": student,
                "results_dir": str(results_dir),
                "paper_structure_tree_path": tree_path,
                "summary": {"content": {}, "chapter": {}, "needs_review_count": 0},
            }

        structure_result = {
            "status": "structure_ai_review_passed",
            "gate_status": "ready",
            "review_path": str(document_dir / "chapter-structure-ai-review.json"),
            "summary": {"issue_count": 0, "target_count": 1, "review_count": 1},
            "issues": [],
            "reviews": [
                {
                    "target": {
                        "review_id": "paper_structure_tree:chapters[0].sections[0]",
                        "target": {"source": "paper_structure_tree", "path": "chapters[0].sections[0]", "target_type": "section"},
                    },
                    "task": {"review_id": "paper_structure_tree:chapters[0].sections[0]", "artifact": "single_structure_review_task"},
                    "suggestion": {"review_id": "paper_structure_tree:chapters[0].sections[0]", "verdict": "keep_current"},
                }
            ],
        }
        content_result = {
            "status": "structure_content_ai_review_ready",
            "gate_status": "ready",
            "report_path": str(document_dir / "chapter-content-ai-review.json"),
            "summary": {"issue_count": 0, "target_count": 1, "review_count": 1},
            "reviews": [
                {
                    "review_id": "paper_structure_tree:chapters[0].sections[0]",
                    "target": {
                        "review_id": "paper_structure_tree:chapters[0].sections[0]",
                        "source": "paper_structure_tree",
                        "path": "chapters[0].sections[0]",
                        "target_type": "section",
                    },
                    "task": {"review_id": "paper_structure_tree:chapters[0].sections[0]", "artifact": "single_structure_review_task"},
                    "suggestion": {
                        "review_id": "paper_structure_tree:chapters[0].sections[0]",
                        "verdict": "suggest_change",
                        "requires_user_confirmation": False,
                        "default_review_action": "accept_ai",
                        "review_kind": "chapter_content_tree_review",
                        "structure_tree_compare": {"status": "same", "summary": {"changed": 0}},
                    },
                }
            ],
        }

        def content_review_side_effect(*, results_dir, ai_options, progress_callback=None):
            self.assertTrue(callable(progress_callback))
            progress_callback(
                {
                    "phase": "structure_content_ai_review_progress",
                    "content_review_completed_count": 1,
                    "content_review_target_count": 1,
                    "content_review_current_title": "1.1 研究背景",
                }
            )
            return content_result

        rules_result = {
            "status": "rules_ready",
            "format_check_batch_path": str(document_dir / "format-check-batch.json"),
            "summary": {"failed": 0},
        }

        try:
            docx_path.parent.mkdir(parents=True, exist_ok=True)
            docx_path.write_bytes(b"fake docx; formatter is mocked")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": docx_path.name,
                    "sha256": "7" * 64,
                    "path": str(docx_path),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(parse_tasks, "STRUCTURE_AI_REVIEW_ENABLED", True),
                patch.object(parse_tasks.formatter_service, "parse_document", side_effect=parse_side_effect),
                patch.object(parse_tasks.formatter_service, "review_chapter_structure_batch", return_value=structure_result) as review_batch,
                patch.object(parse_tasks.formatter_service, "review_structure_content_batch", side_effect=content_review_side_effect) as content_review_batch,
                patch.object(rules.formatter_service, "run_rules", return_value=rules_result) as run_rules,
                patch.object(rules, "_submit_auto_generate_task", return_value={"status": "completed", "task_id": "generate-task"}),
            ):
                response = client.post(f"/api/documents/{document_id}/parse", params={"token": token})
                self.assertEqual(response.status_code, 200, response.text)
                payload = response.json()
                session_id = payload["session_id"]
                parse_task_id = payload["task_id"]

            review_batch.assert_called_once()
            content_review_batch.assert_called_once()
            run_rules.assert_called_once()
            self.assertEqual(run_rules.call_args.kwargs["rule_scope"], "all")
            session = read_json(SESSIONS_DIR / session_id / "session.json")
            self.assertEqual(session["status"], "rules_ready")
            self.assertEqual(session["structure_ai_review_gate"]["gate_status"], "ready")
            self.assertEqual(session["structure_ai_review_gate"]["summary"]["content_issue_count"], 0)
            self.assertEqual(session["structure_ai_review_gate"]["content_review_path"], content_result["report_path"])
            self.assertEqual(session["rules"]["status"], "rules_ready")
            self.assertEqual(
                session["structure_ai_reviews"]["paper_structure_tree:chapters[0].sections[0]"]["source"],
                "chapter_structure_ai_review_batch",
            )
            self.assertEqual(
                session["structure_ai_reviews"]["content:paper_structure_tree:chapters[0].sections[0]"]["source"],
                "chapter_content_ai_review_batch",
            )
            parse_task = read_json(TASKS_DIR / f"{parse_task_id}.json")
            review_task_id = parse_task["result"]["auto_structure_ai_review_task_id"]
            review_task = read_json(TASKS_DIR / f"{review_task_id}.json")
            self.assertEqual(review_task["kind"], "run_structure_ai_review_batch")
            self.assertEqual(review_task["progress"]["content_review_completed_count"], 1)
            self.assertEqual(review_task["progress"]["content_review_target_count"], 1)
            self.assertEqual(review_task["progress"]["content_review_current_title"], "1.1 研究背景")
            self.assertTrue(any(event.get("phase") == "structure_content_ai_review_progress" for event in review_task["progress_events"]))
            self.assertTrue(review_task["result"]["auto_rules_task_id"])
            rules_task = read_json(TASKS_DIR / f"{review_task['result']['auto_rules_task_id']}.json")
            self.assertEqual(rules_task["kind"], "run_rules")
            self.assertEqual(rules_task["context"]["trigger"], "auto_after_structure_ai_review_passed")
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("document_id") == document_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            for session_path in SESSIONS_DIR.glob("*/session.json"):
                try:
                    payload = read_json(session_path)
                except Exception:
                    continue
                if payload.get("document_id") == document_id:
                    rmtree(session_path.parent, ignore_errors=True)

    def test_incomplete_structure_ai_review_blocks_auto_rules(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import rules
            from app.services import parse_tasks
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"parse-incomplete-structure-review-doc-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        docx_path = document_dir / "incomplete-structure-review.docx"

        def parse_side_effect(*, docx_path, results_dir, student, ai_options, progress_callback):
            tree_path = _write_ready_structure_tree(write_json, results_dir, student)
            return {
                "status": "parsed",
                "student": student,
                "results_dir": str(results_dir),
                "paper_structure_tree_path": tree_path,
                "summary": {"content": {}, "chapter": {}, "needs_review_count": 0},
            }

        structure_result = {
            "status": "structure_ai_review_passed",
            "gate_status": "ready",
            "review_path": str(document_dir / "chapter-structure-ai-review.json"),
            "summary": {"issue_count": 0, "target_count": 1, "review_count": 0},
            "issues": [],
            "reviews": [],
        }

        try:
            docx_path.parent.mkdir(parents=True, exist_ok=True)
            docx_path.write_bytes(b"fake docx; formatter is mocked")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": docx_path.name,
                    "sha256": "7" * 64,
                    "path": str(docx_path),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(parse_tasks, "STRUCTURE_AI_REVIEW_ENABLED", True),
                patch.object(parse_tasks.formatter_service, "parse_document", side_effect=parse_side_effect),
                patch.object(parse_tasks.formatter_service, "review_chapter_structure_batch", return_value=structure_result),
                patch.object(parse_tasks.formatter_service, "review_structure_content_batch") as content_review_batch,
                patch.object(rules.formatter_service, "run_rules") as run_rules,
            ):
                response = client.post(f"/api/documents/{document_id}/parse", params={"token": token})
                self.assertEqual(response.status_code, 200, response.text)
                session_id = response.json()["session_id"]

            run_rules.assert_not_called()
            content_review_batch.assert_not_called()
            session = read_json(SESSIONS_DIR / session_id / "session.json")
            self.assertEqual(session["status"], "structure_ai_review_blocked")
            self.assertEqual(session["structure_ai_review_gate"]["summary"]["target_count"], 1)
            self.assertNotIn("rules", session)
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("document_id") == document_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            for session_path in SESSIONS_DIR.glob("*/session.json"):
                try:
                    payload = read_json(session_path)
                except Exception:
                    continue
                if payload.get("document_id") == document_id:
                    rmtree(session_path.parent, ignore_errors=True)

    def test_content_structure_ai_review_blocks_auto_rules(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import rules
            from app.services import parse_tasks
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"parse-content-structure-review-doc-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        docx_path = document_dir / "content-structure-review.docx"

        def parse_side_effect(*, docx_path, results_dir, student, ai_options, progress_callback):
            tree_path = _write_ready_structure_tree(write_json, results_dir, student)
            return {
                "status": "parsed",
                "student": student,
                "results_dir": str(results_dir),
                "paper_structure_tree_path": tree_path,
                "summary": {"content": {}, "chapter": {}, "needs_review_count": 0},
            }

        structure_result = {
            "status": "structure_ai_review_passed",
            "gate_status": "ready",
            "review_path": str(document_dir / "chapter-structure-ai-review.json"),
            "summary": {"issue_count": 0, "target_count": 1, "review_count": 1},
            "issues": [],
            "reviews": [],
        }
        content_result = {
            "status": "structure_content_ai_review_ready",
            "gate_status": "blocked",
            "report_path": str(document_dir / "chapter-content-ai-review.json"),
            "summary": {"issue_count": 1, "target_count": 1, "review_count": 1},
            "reviews": [
                {
                    "review_id": "paper_structure_tree:chapters[0].sections[0]",
                    "target": {
                        "review_id": "paper_structure_tree:chapters[0].sections[0]",
                        "source": "paper_structure_tree",
                        "path": "chapters[0].sections[0]",
                        "target_type": "section",
                        "title": "4.1 模块实现",
                    },
                    "task": {
                        "review_id": "paper_structure_tree:chapters[0].sections[0]",
                        "target": {
                            "source": "paper_structure_tree",
                            "path": "chapters[0].sections[0]",
                            "target_type": "section",
                            "block_range": [232, 233],
                            "title": "4.1 模块实现",
                        },
                    },
                    "suggestion": {
                        "review_id": "paper_structure_tree:chapters[0].sections[0]",
                        "verdict": "suggest_change",
                        "status": "suggested",
                        "review_kind": "chapter_content_tree_review",
                        "reason": "规则局部结构树提示该 1x1 表格应为 code_table。",
                        "structure_tree_compare": {"status": "changed", "summary": {"changed": 1}},
                        "regex_structure_tree_compare": {"status": "changed", "summary": {"changed": 1}},
                    },
                }
            ],
        }

        try:
            docx_path.parent.mkdir(parents=True, exist_ok=True)
            docx_path.write_bytes(b"fake docx; formatter is mocked")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": docx_path.name,
                    "sha256": "7" * 64,
                    "path": str(docx_path),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(parse_tasks, "STRUCTURE_AI_REVIEW_ENABLED", True),
                patch.object(parse_tasks.formatter_service, "parse_document", side_effect=parse_side_effect),
                patch.object(parse_tasks.formatter_service, "review_chapter_structure_batch", return_value=structure_result),
                patch.object(parse_tasks.formatter_service, "review_structure_content_batch", return_value=content_result) as content_review_batch,
                patch.object(rules.formatter_service, "run_rules") as run_rules,
            ):
                response = client.post(f"/api/documents/{document_id}/parse", params={"token": token})
                self.assertEqual(response.status_code, 200, response.text)
                session_id = response.json()["session_id"]

            content_review_batch.assert_called_once()
            run_rules.assert_not_called()
            session = read_json(SESSIONS_DIR / session_id / "session.json")
            self.assertEqual(session["status"], "structure_ai_review_blocked")
            self.assertEqual(session["structure_ai_review_gate"]["gate_status"], "blocked")
            self.assertEqual(session["structure_ai_review_gate"]["summary"]["content_issue_count"], 1)
            self.assertEqual(session["structure_ai_review_gate"]["issues"][0]["rule_id"], "structure.ai.content_review")
            self.assertNotIn("paper_structure_tree:chapters[0].sections[0]", session["structure_ai_reviews"])
            self.assertEqual(
                session["structure_ai_reviews"]["content:paper_structure_tree:chapters[0].sections[0]"]["source"],
                "chapter_content_ai_review_batch",
            )
            self.assertNotIn("rules", session)
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("document_id") == document_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            for session_path in SESSIONS_DIR.glob("*/session.json"):
                try:
                    payload = read_json(session_path)
                except Exception:
                    continue
                if payload.get("document_id") == document_id:
                    rmtree(session_path.parent, ignore_errors=True)

    def test_incomplete_content_structure_review_creates_visible_gate_issue(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import rules
            from app.services import parse_tasks
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"parse-content-review-empty-doc-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        docx_path = document_dir / "content-review-empty.docx"

        def parse_side_effect(*, docx_path, results_dir, student, ai_options, progress_callback):
            tree_path = _write_ready_structure_tree(write_json, results_dir, student)
            return {
                "status": "parsed",
                "student": student,
                "results_dir": str(results_dir),
                "paper_structure_tree_path": tree_path,
                "summary": {"content": {}, "chapter": {}, "needs_review_count": 0},
            }

        structure_result = {
            "status": "structure_ai_review_passed",
            "gate_status": "ready",
            "summary": {"issue_count": 0, "target_count": 1, "review_count": 1},
            "issues": [],
            "reviews": [],
        }
        content_result = {
            "status": "structure_content_ai_review_ready",
            "gate_status": "blocked",
            "report_path": str(document_dir / "chapter-content-ai-review.json"),
            "summary": {"issue_count": 0, "target_count": 2, "review_count": 1},
            "reviews": [],
        }

        try:
            docx_path.parent.mkdir(parents=True, exist_ok=True)
            docx_path.write_bytes(b"fake docx; formatter is mocked")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": docx_path.name,
                    "sha256": "7" * 64,
                    "path": str(docx_path),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(parse_tasks, "STRUCTURE_AI_REVIEW_ENABLED", True),
                patch.object(parse_tasks.formatter_service, "parse_document", side_effect=parse_side_effect),
                patch.object(parse_tasks.formatter_service, "review_chapter_structure_batch", return_value=structure_result),
                patch.object(parse_tasks.formatter_service, "review_structure_content_batch", return_value=content_result),
                patch.object(rules.formatter_service, "run_rules") as run_rules,
            ):
                response = client.post(f"/api/documents/{document_id}/parse", params={"token": token})
                self.assertEqual(response.status_code, 200, response.text)
                session_id = response.json()["session_id"]

            run_rules.assert_not_called()
            session = read_json(SESSIONS_DIR / session_id / "session.json")
            self.assertEqual(session["status"], "structure_ai_review_blocked")
            self.assertEqual(session["structure_ai_review_gate"]["summary"]["content_issue_count"], 1)
            issue = session["structure_ai_review_gate"]["issues"][0]
            self.assertEqual(issue["issue_id"], "structure-content-ai-review:batch")
            self.assertEqual(issue["rule_id"], "structure.ai.content_review")
            self.assertIn("chapter-content-ai-review", issue["evidence"])
            self.assertNotIn("rules", session)
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("document_id") == document_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            for session_path in SESSIONS_DIR.glob("*/session.json"):
                try:
                    payload = read_json(session_path)
                except Exception:
                    continue
                if payload.get("document_id") == document_id:
                    rmtree(session_path.parent, ignore_errors=True)

    def test_failed_content_structure_review_marks_session_failed_with_visible_gate_issue(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import rules
            from app.services import parse_tasks
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"parse-content-review-fail-doc-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        docx_path = document_dir / "content-review-fail.docx"

        def parse_side_effect(*, docx_path, results_dir, student, ai_options, progress_callback):
            tree_path = _write_ready_structure_tree(write_json, results_dir, student)
            return {
                "status": "parsed",
                "student": student,
                "results_dir": str(results_dir),
                "paper_structure_tree_path": tree_path,
                "summary": {"content": {}, "chapter": {}, "needs_review_count": 0},
            }

        structure_result = {
            "status": "structure_ai_review_passed",
            "gate_status": "ready",
            "summary": {"issue_count": 0, "target_count": 1, "review_count": 1},
            "issues": [],
            "reviews": [],
        }

        try:
            docx_path.parent.mkdir(parents=True, exist_ok=True)
            docx_path.write_bytes(b"fake docx; formatter is mocked")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": docx_path.name,
                    "sha256": "8" * 64,
                    "path": str(docx_path),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(parse_tasks, "STRUCTURE_AI_REVIEW_ENABLED", True),
                patch.object(parse_tasks.formatter_service, "parse_document", side_effect=parse_side_effect),
                patch.object(parse_tasks.formatter_service, "review_chapter_structure_batch", return_value=structure_result),
                patch.object(parse_tasks.formatter_service, "review_structure_content_batch", side_effect=ValueError("target_type is required for single structure review")),
                patch.object(rules.formatter_service, "run_rules") as run_rules,
            ):
                response = client.post(f"/api/documents/{document_id}/parse", params={"token": token})
                self.assertEqual(response.status_code, 200, response.text)
                session_id = response.json()["session_id"]

            run_rules.assert_not_called()
            session = read_json(SESSIONS_DIR / session_id / "session.json")
            self.assertEqual(session["status"], "structure_ai_review_failed")
            gate = session["structure_ai_review_gate"]
            self.assertEqual(gate["gate_status"], "blocked")
            self.assertEqual(gate["summary"]["issue_count"], 1)
            issue = gate["issues"][0]
            self.assertEqual(issue["rule_id"], "structure.ai.review_failed")
            self.assertIn("target_type is required", issue["reason"])
            self.assertNotIn("rules", session)
        finally:
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("document_id") == document_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            for session_path in SESSIONS_DIR.glob("*/session.json"):
                try:
                    payload = read_json(session_path)
                except Exception:
                    continue
                if payload.get("document_id") == document_id:
                    rmtree(session_path.parent, ignore_errors=True)

    def test_resume_parse_reuses_existing_session(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"resume-doc-{uuid4().hex[:8]}"
        session_id = f"resume-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        docx_path = document_dir / "resume.docx"
        rules_result = {
            "status": "rules_ready",
            "format_check_batch_path": str(document_dir / "format-check-batch.json"),
            "summary": {"failed": 0},
        }

        def parse_side_effect(*, docx_path, results_dir, student, ai_options, progress_callback):
            self.assertFalse(ai_options.use_ai)
            lock_path = session_dir / ".session-workspace-runtime.lock"
            self.assertTrue(lock_path.exists())
            self.assertTrue(lock_path.read_text(encoding="utf-8").splitlines()[0].startswith("task:"))
            progress_callback({"phase": "ai_provider_call_skipped", "prompt_type": "prose_span:abstract_en", "resume_reused": True})
            return {
                "status": "parsed",
                "student": student,
                "results_dir": str(results_dir),
                "paper_structure_tree_path": _write_ready_structure_tree(write_json, results_dir, student),
                "summary": {"content": {}, "chapter": {}, "needs_review_count": 0},
            }

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            docx_path.write_bytes(b"fake docx; formatter is mocked")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": docx_path.name,
                    "sha256": "7" * 64,
                    "path": str(docx_path),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "parse_timeout",
                    "student": "resume",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(session_dir / "artifacts"),
                    "parse": None,
                },
            )

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(sessions.formatter_service, "parse_document", side_effect=parse_side_effect),
                patch.object(
                    sessions.formatter_service,
                    "review_chapter_structure_batch",
                    return_value=_passed_structure_review_result(str(document_dir / "chapter-structure-ai-review.json")),
                ),
                patch.object(sessions.formatter_service, "run_rules", return_value=rules_result),
                patch("app.api.rules._submit_auto_generate_task", return_value=None),
            ):
                response = client.post(f"/api/sessions/{session_id}/parse/resume", params={"token": token})
                self.assertEqual(response.status_code, 200, response.text)
                payload = response.json()

            self.assertEqual(payload["session_id"], session_id)
            task = read_json(TASKS_DIR / f"{payload['task_id']}.json")
            self.assertEqual(task["status"], "completed")
            self.assertTrue((task["context"] or {}).get("resumed"))
            self.assertEqual(task["progress"]["phase"], "ai_provider_call_skipped")
            session = read_json(session_dir / "session.json")
            self.assertEqual(session["status"], "rules_ready")
            self.assertEqual(session["parse"]["status"], "parsed")
            self.assertEqual(session["rules"]["status"], "rules_ready")
            self.assertFalse((session_dir / ".session-workspace-runtime.lock").exists())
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

    def test_resume_parse_returns_existing_active_task(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.services.tasks import create_task
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"resume-dedupe-doc-{uuid4().hex[:8]}"
        session_id = f"resume-dedupe-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        docx_path = document_dir / "resume-dedupe.docx"

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            docx_path.write_bytes(b"fake docx; formatter is not called")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": docx_path.name,
                    "sha256": "8" * 64,
                    "path": str(docx_path),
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
                    "student": "resume-dedupe",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(session_dir / "artifacts"),
                    "parse": None,
                },
            )
            active = create_task(
                "parse_document",
                context={"document_id": document_id, "paper_id": document_id, "session_id": session_id},
                phase="parse_document",
                status="queued",
            )

            client = TestClient(app)
            with patch.object(sessions.formatter_service, "parse_document") as parse_document:
                response = client.post(f"/api/sessions/{session_id}/parse/resume", params={"token": token})
                self.assertEqual(response.status_code, 200, response.text)
                payload = response.json()

            parse_document.assert_not_called()
            self.assertEqual(payload["task_id"], active["task_id"])
            self.assertTrue(payload["result"]["deduplicated"])
            task_ids = []
            for task_path in TASKS_DIR.glob("*.json"):
                task = read_json(task_path)
                if (task.get("context") or {}).get("session_id") == session_id and task.get("kind") == "parse_document":
                    task_ids.append(task["task_id"])
            self.assertEqual(task_ids, [active["task_id"]])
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

    def test_parse_document_worker_action_writes_session_and_sanitizes_dispatch(self) -> None:
        try:
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.services import parse_tasks
            from app.services.tasks import create_task, registered_task_actions, run_task_worker_once
            from app.storage.filesystem import now_iso, read_json, task_message_path, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"parse-worker-doc-{uuid4().hex[:8]}"
        session_id = f"parse-worker-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        docx_path = document_dir / "parse-worker.docx"
        rules_result = {
            "status": "rules_ready",
            "format_check_batch_path": str(document_dir / "format-check-batch.json"),
            "summary": {"failed": 0},
        }

        def parse_side_effect(*, docx_path, results_dir, student, ai_options, progress_callback):
            self.assertFalse(ai_options.use_ai)
            self.assertEqual(results_dir, artifacts_dir)
            lock_path = session_dir / ".session-workspace-runtime.lock"
            self.assertTrue(lock_path.exists())
            progress_callback(
                {
                    "phase": "content_semantics_done",
                    "provider": "deepseek-api",
                    "prompt_type": "content_block_review",
                    "timeout": 300,
                    "content_block_count": 9,
                    "chapter_heading_reconciliation_restored_heading_count": 2,
                    "chapter_count": 2,
                    "non_body_item_count": 1,
                }
            )
            return {
                "status": "parsed",
                "student": student,
                "results_dir": str(results_dir),
                "paper_structure_tree_path": _write_ready_structure_tree(write_json, results_dir, student),
                "summary": {"content": {}, "chapter": {}, "needs_review_count": 0},
            }

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            docx_path.write_bytes(b"fake docx; formatter is mocked")
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": docx_path.name,
                    "sha256": "9" * 64,
                    "path": str(docx_path),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "parse_queued",
                    "student": "parse-worker",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": None,
                },
            )
            task = create_task(
                parse_tasks.PARSE_DOCUMENT_ACTION,
                context={"document_id": document_id, "paper_id": document_id, "session_id": session_id, "share_token": token},
                dispatch={
                    "action": parse_tasks.PARSE_DOCUMENT_ACTION,
                    "payload": {
                        "session_id": session_id,
                        "share_token": token,
                        "docx_path": str(docx_path),
                        "artifacts_dir": str(artifacts_dir),
                        "prompt": "private prompt",
                    },
                },
                phase=parse_tasks.PARSE_DOCUMENT_ACTION,
                execution_mode="broker",
                status="queued",
            )
            task_id = task["task_id"]

            self.assertIn(parse_tasks.PARSE_DOCUMENT_ACTION, registered_task_actions())
            queued_message = read_json(task_message_path(task_id))
            self.assertEqual(queued_message["handler_status"], "registered")
            self.assertEqual(queued_message["payload"]["session_id"], session_id)
            self.assertNotIn("share_token", str(queued_message))
            self.assertNotIn("private prompt", str(queued_message))
            self.assertNotIn(str(docx_path), str(queued_message))
            self.assertNotIn(str(artifacts_dir), str(queued_message))

            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(parse_tasks.formatter_service, "parse_document", side_effect=parse_side_effect),
                patch.object(
                    parse_tasks.formatter_service,
                    "review_chapter_structure_batch",
                    return_value=_passed_structure_review_result(str(document_dir / "chapter-structure-ai-review.json")),
                ),
                patch.object(parse_tasks.formatter_service, "run_rules", return_value=rules_result),
                patch("app.api.rules._submit_auto_generate_task", return_value=None),
            ):
                worker_result = run_task_worker_once(worker_id="worker:parse-test", limit=10)

            processed_ids = {item["task_id"] for item in worker_result["processed"]}
            self.assertIn(task_id, processed_ids)
            task_payload = read_json(TASKS_DIR / f"{task_id}.json")
            self.assertEqual(task_payload["status"], "completed")
            self.assertEqual(task_payload["execution"]["worker_id"], "worker:parse-test")
            self.assertEqual(task_payload["result"]["status"], "parsed")
            phases = [event["phase"] for event in task_payload["progress_events"]]
            self.assertIn("task_claimed", phases)
            self.assertIn("parse_running", phases)
            self.assertIn("content_semantics_done", phases)
            content_event = next(event for event in task_payload["progress_events"] if event["phase"] == "content_semantics_done")
            self.assertEqual(content_event["provider"], "deepseek-api")
            self.assertEqual(content_event["prompt_type"], "content_block_review")
            self.assertEqual(content_event["content_block_count"], 9)
            self.assertEqual(content_event["chapter_heading_reconciliation_restored_heading_count"], 2)

            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["status"], "rules_ready")
            self.assertEqual(saved_session["parse"]["status"], "parsed")
            self.assertEqual(saved_session["rules"]["status"], "rules_ready")
            completed_message = read_json(task_message_path(task_id))
            self.assertEqual(completed_message["status"], "completed")
            self.assertNotIn("share_token", str(completed_message))
        finally:
            if "task_id" in locals():
                (TASKS_DIR / f"{task_id}.json").unlink(missing_ok=True)
                task_message_path(task_id).unlink(missing_ok=True)
            for task_path in TASKS_DIR.glob("*.json"):
                try:
                    payload = read_json(task_path)
                except Exception:
                    continue
                if (payload.get("context") or {}).get("document_id") == document_id:
                    task_path.unlink(missing_ok=True)
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_single_structure_ai_review_persists_on_session(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"single-review-doc-{uuid4().hex[:8]}"
        session_id = f"single-review-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "review.docx",
                    "sha256": "8" * 64,
                    "path": str(document_dir / "review.docx"),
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
                    "student": "review",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(session_dir / "artifacts"),
                    "parse": {"paper_structure_tree_path": "paper-structure-tree.json"},
                },
            )

            def review_side_effect(*, results_dir, target, ai_options):
                self.assertTrue(ai_options.use_ai)
                self.assertEqual(target["target_type"], "section")
                return {
                    "status": "suggested",
                    "task_path": str(session_dir / "artifacts" / "single.task.json"),
                    "suggestion_path": str(session_dir / "artifacts" / "single.json"),
                    "task": {
                        "artifact": "single_structure_review_task",
                        "review_id": target["review_id"],
                        "target": target,
                        "evidence_packet": {"content_segments": [{"segment_id": "block-12-seg-4"}]},
                    },
                    "suggestion": {
                        "review_id": target["review_id"],
                        "target": target,
                        "verdict": "keep_current",
                        "confidence": "high",
                        "regex_summary": {
                            "matched_block_count": 1,
                            "matched_block_indexes": [12],
                            "hint_counts": {"body_list_candidate": 1},
                            "suggested_role_counts": {"body_list_group": 1},
                        },
                        "content_segment_findings": [
                            {
                                "segment_id": "block-12-seg-4",
                                "issue_type": "list_level_error",
                                "reason": "正文列表层级需要复核",
                                "severity": "warning",
                            }
                        ],
                        "requires_user_confirmation": True,
                    },
                    "requires_user_confirmation": True,
                }

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(sessions.formatter_service, "review_structure_item", side_effect=review_side_effect),
            ):
                response = client.post(
                    f"/api/sessions/{session_id}/structure/ai-review",
                    params={"token": token},
                    json={
                        "target": {
                            "source": "paper_structure_tree",
                            "path": "chapters[0].sections[0]",
                            "review_id": "paper_structure_tree:chapters[0].sections[0]",
                            "target_type": "section",
                        }
                    },
                )
                self.assertEqual(response.status_code, 200, response.text)
                payload = response.json()

            self.assertEqual(payload["result"]["status"], "suggested")
            task = read_json(TASKS_DIR / f"{payload['task_id']}.json")
            self.assertEqual(task["kind"], "review_structure_item")
            phases = [event.get("phase") for event in task.get("progress_events") or []]
            self.assertIn("structure_ai_review_target_ready", phases)
            self.assertIn("structure_ai_review_provider_running", phases)
            self.assertIn("structure_ai_review_done", phases)
            session = read_json(session_dir / "session.json")
            self.assertEqual(session["status"], "structure_ai_reviewed")
            stored = session["structure_ai_reviews"]["paper_structure_tree:chapters[0].sections[0]"]
            self.assertEqual(stored["status"], "suggested")
            self.assertEqual(stored["task"]["artifact"], "single_structure_review_task")
            self.assertEqual(stored["task"]["evidence_packet"]["content_segments"][0]["segment_id"], "block-12-seg-4")
            self.assertEqual(stored["suggestion"]["verdict"], "keep_current")
            self.assertEqual(stored["suggestion"]["regex_summary"]["matched_block_count"], 1)
            self.assertEqual(stored["suggestion"]["content_segment_findings"][0]["issue_type"], "list_level_error")
            self.assertEqual(session["structure_ai_review_regex_summary"]["matched_block_count"], 1)
            self.assertEqual(session["structure_ai_review_regex_summary"]["hint_counts"]["body_list_candidate"], 1)
            self.assertEqual(session["structure_ai_review_regex_summary"]["suggested_role_counts"]["body_list_group"], 1)
            with patch("app.services.tasks.TASK_BACKEND", "inline"):
                summary_response = client.get(f"/api/sessions/{session_id}", params={"token": token})
            self.assertEqual(summary_response.status_code, 200, summary_response.text)
            summary_payload = summary_response.json()
            self.assertEqual(summary_payload["session"]["structure_ai_review_regex_summary"]["matched_block_count"], 1)
            self.assertEqual(summary_payload["summary"]["structure_ai_review_regex_matched_block_count"], 1)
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

    def test_single_structure_ai_review_resolves_gate_when_confirmation_no_longer_required(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"single-review-resolved-doc-{uuid4().hex[:8]}"
        session_id = f"single-review-resolved-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        review_id = "paper_structure_tree:chapters[4].sections[4].subsections[0]"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "review-resolved.docx",
                    "sha256": "9" * 64,
                    "path": str(document_dir / "review-resolved.docx"),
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
                    "student": "review",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(session_dir / "artifacts"),
                    "parse": {"paper_structure_tree_path": "paper-structure-tree.json"},
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_blocked",
                        "gate_status": "blocked",
                        "summary": {"issue_count": 1},
                        "issues": [{"issue_id": f"structure-ai-review:{review_id}", "raw": {"target": {"review_id": review_id}}}],
                    },
                },
            )

            def review_side_effect(*, results_dir, target, ai_options):
                return {
                    "status": "suggested",
                    "task_path": str(session_dir / "artifacts" / "single.task.json"),
                    "suggestion_path": str(session_dir / "artifacts" / "single.json"),
                    "task": {"artifact": "single_structure_review_task", "review_id": target["review_id"], "target": target},
                    "suggestion": {
                        "review_id": target["review_id"],
                        "target": target,
                        "verdict": "keep_current",
                        "requires_user_confirmation": False,
                        "comparison": {"diffs": []},
                    },
                    "requires_user_confirmation": False,
                }

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(sessions.formatter_service, "review_structure_item", side_effect=review_side_effect),
            ):
                response = client.post(
                    f"/api/sessions/{session_id}/structure/ai-review",
                    params={"token": token},
                    json={
                        "target": {
                            "source": "paper_structure_tree",
                            "path": "chapters[4].sections[4].subsections[0]",
                            "review_id": review_id,
                            "target_type": "subsection",
                        }
                    },
                )
                self.assertEqual(response.status_code, 200, response.text)

            session = read_json(session_dir / "session.json")
            self.assertEqual(session["structure_ai_review_gate"]["gate_status"], "ready")
            self.assertEqual(session["structure_ai_review_gate"]["summary"]["issue_count"], 0)
            self.assertEqual(session["structure_ai_review_gate"]["issues"], [])
            self.assertFalse(session["structure_ai_reviews"][review_id]["suggestion"]["requires_user_confirmation"])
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

    def test_session_restore_hydrates_structure_ai_review_task_from_path(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"single-review-doc-{uuid4().hex[:8]}"
        session_id = f"single-review-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            artifacts_dir.mkdir(parents=True, exist_ok=True)
            task_path = artifacts_dir / "single.task.json"
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "review.docx",
                    "sha256": "8" * 64,
                    "path": str(document_dir / "review.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                task_path,
                {
                    "artifact": "single_structure_review_task",
                    "review_id": "paper_structure_tree:back_matter[0]",
                    "evidence_packet": {"content_segments": [{"segment_id": "block-466-reference-entries"}]},
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_ai_reviewed",
                    "student": "review",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "structure_ai_reviews": {
                        "paper_structure_tree:back_matter[0]": {
                            "status": "suggested",
                            "task_path": str(task_path),
                            "suggestion": {"verdict": "suggest_change"},
                        }
                    },
                },
            )

            client = TestClient(app)
            response = client.get(f"/api/sessions/{session_id}", params={"token": token})
            self.assertEqual(response.status_code, 200, response.text)
            review = response.json()["session"]["structure_ai_reviews"]["paper_structure_tree:back_matter[0]"]
            self.assertEqual(review["task"]["artifact"], "single_structure_review_task")
            self.assertEqual(review["task"]["evidence_packet"]["content_segments"][0]["segment_id"], "block-466-reference-entries")
        finally:
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_apply_structure_ai_review_persists_backend_overrides(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"single-review-apply-doc-{uuid4().hex[:8]}"
        session_id = f"single-review-apply-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        student = "review"
        review_id = "content_map:items[139]"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        confirmed_content = artifacts_dir / student / "content-map.confirmed.json"
        confirmed_chapter = artifacts_dir / student / "chapter-map.confirmed.json"

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            artifacts_dir.mkdir(parents=True, exist_ok=True)
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "review.docx",
                    "sha256": "c" * 64,
                    "path": str(document_dir / "review.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_ai_reviewed",
                    "student": student,
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "structure_ai_reviews": {
                        review_id: {
                            "status": "suggested",
                            "target": {"source": "content_map", "path": "items[139]", "review_id": review_id},
                            "suggestion": {
                                "review_id": review_id,
                                "proposed_segments": [
                                    {"role": "body_list_group", "text": "（一）用户", "list_level": 0}
                                ],
                            },
                        }
                    },
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_blocked",
                        "gate_status": "blocked",
                        "summary": {"issue_count": 1},
                        "issues": [{"issue_id": f"structure-ai-review:{review_id}", "raw": {"target": {"review_id": review_id}}}],
                    },
                },
            )

            result = {
                "status": "structure_ai_review_applied",
                "gate_status": "ready",
                "application_path": str(artifacts_dir / student / "structure-ai-review-application.json"),
                "application_markdown_path": str(artifacts_dir / student / "structure-ai-review-application.md"),
                "paper_structure_tree_path": _write_ready_structure_tree(write_json, artifacts_dir, student),
                "summary": {"application_count": 1},
                "blockers": [],
                "review_id": review_id,
            }

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(sessions.formatter_service, "apply_structure_ai_review", return_value=result) as apply_review,
            ):
                response = client.post(
                    f"/api/sessions/{session_id}/structure/ai-review/apply",
                    params={"token": token},
                    json={"review_id": review_id},
                )
                self.assertEqual(response.status_code, 200, response.text)
                payload = response.json()

            apply_review.assert_called_once()
            self.assertEqual(payload["result"]["status"], "structure_ai_review_applied")
            session = read_json(session_dir / "session.json")
            self.assertEqual(session["status"], "structure_ai_review_applied")
            self.assertEqual(session["structure_application"]["paper_structure_tree_path"], result["paper_structure_tree_path"])
            stored_review = session["structure_ai_reviews"][review_id]
            self.assertEqual(stored_review["application_status"], "structure_ai_review_applied")
            self.assertTrue(stored_review.get("applied_at"))
            self.assertEqual(session["structure_ai_review_gate"]["gate_status"], "ready")
            self.assertEqual(session["structure_ai_review_gate"]["summary"]["issue_count"], 0)
            task = read_json(TASKS_DIR / f"{payload['task_id']}.json")
            self.assertEqual(task["kind"], "apply_structure_ai_review")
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

    def test_apply_batch_structure_ai_review_uses_same_backend_merge_flow(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"batch-review-apply-doc-{uuid4().hex[:8]}"
        session_id = f"batch-review-apply-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        student = "batch-review"
        review_id = "paper_structure_tree:chapters[0].sections[0]"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        confirmed_content = artifacts_dir / student / "content-map.confirmed.json"
        confirmed_chapter = artifacts_dir / student / "chapter-map.confirmed.json"

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            artifacts_dir.mkdir(parents=True, exist_ok=True)
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "batch-review.docx",
                    "sha256": "d" * 64,
                    "path": str(document_dir / "batch-review.docx"),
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
                    "student": student,
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "structure_ai_reviews": {
                        review_id: {
                            "status": "suggested",
                            "source": "chapter_structure_ai_review_batch",
                            "target": {
                                "source": "paper_structure_tree",
                                "path": "chapters[0].sections[0]",
                                "review_id": review_id,
                                "target_type": "section",
                            },
                            "suggestion": {
                                "review_id": review_id,
                                "verdict": "suggest_change",
                                "split_points": [
                                    {"segment_id": "split-1", "block_index": 12, "offset": 5}
                                ],
                            },
                        }
                    },
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_blocked",
                        "gate_status": "blocked",
                        "summary": {"issue_count": 1},
                        "issues": [
                            {
                                "issue_id": f"structure-ai-review:{review_id}",
                                "raw": {"target": {"review_id": review_id}},
                            }
                        ],
                    },
                },
            )

            result = {
                "status": "structure_ai_review_applied",
                "gate_status": "ready",
                "application_path": str(artifacts_dir / student / "structure-ai-review-application.json"),
                "application_markdown_path": str(artifacts_dir / student / "structure-ai-review-application.md"),
                "paper_structure_tree_path": _write_ready_structure_tree(write_json, artifacts_dir, student),
                "summary": {"application_count": 1},
                "blockers": [],
                "review_id": review_id,
            }

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(sessions.formatter_service, "apply_structure_ai_review", return_value=result) as apply_review,
            ):
                response = client.post(
                    f"/api/sessions/{session_id}/structure/ai-review/apply",
                    params={"token": token},
                    json={"review_id": review_id},
                )
                self.assertEqual(response.status_code, 200, response.text)
                payload = response.json()

            apply_review.assert_called_once()
            self.assertEqual(apply_review.call_args.kwargs["review_id"], review_id)
            self.assertEqual(apply_review.call_args.kwargs["target"]["source"], "paper_structure_tree")
            self.assertEqual(apply_review.call_args.kwargs["target"]["path"], "chapters[0].sections[0]")
            self.assertEqual(apply_review.call_args.kwargs["suggestion"]["split_points"][0]["segment_id"], "split-1")
            self.assertEqual(payload["result"]["status"], "structure_ai_review_applied")
            session = read_json(session_dir / "session.json")
            self.assertEqual(session["structure_application"]["paper_structure_tree_path"], result["paper_structure_tree_path"])
            self.assertEqual(session["structure_ai_review_gate"]["gate_status"], "ready")
            self.assertEqual(session["structure_ai_review_gate"]["summary"]["issue_count"], 0)
            self.assertEqual(
                session["structure_ai_reviews"][review_id]["application_status"],
                "structure_ai_review_applied",
            )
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

    def test_apply_structure_ai_review_auto_submits_rules_when_gate_ready(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import rules, sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"single-review-auto-rules-doc-{uuid4().hex[:8]}"
        session_id = f"single-review-auto-rules-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        student = "review-auto"
        review_id = "content_map:items[139]"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        student_dir = artifacts_dir / student
        content_map = student_dir / "content-map.json"
        chapter_map = student_dir / "chapter-map.json"
        confirmed_content = student_dir / "content-map.confirmed.json"
        confirmed_chapter = student_dir / "chapter-map.confirmed.json"

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            student_dir.mkdir(parents=True, exist_ok=True)
            write_json(content_map, {"items": []})
            write_json(chapter_map, {"chapters": []})
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "review.docx",
                    "sha256": "c" * 64,
                    "path": str(document_dir / "review.docx"),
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
                    "student": student,
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {
                        "status": "parsed",
                        "student": student,
                        "results_dir": str(artifacts_dir),
                        "paper_structure_tree_path": _write_ready_structure_tree(write_json, artifacts_dir, student),
                    },
                    "structure_ai_reviews": {
                        review_id: {
                            "status": "suggested",
                            "target": {"source": "content_map", "path": "items[139]", "review_id": review_id},
                            "suggestion": {
                                "review_id": review_id,
                                "proposed_segments": [{"role": "body_list_group", "text": "（一）用户", "list_level": 0}],
                            },
                        }
                    },
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_blocked",
                        "gate_status": "blocked",
                        "summary": {"issue_count": 1},
                        "issues": [{"issue_id": f"structure-ai-review:{review_id}", "raw": {"target": {"review_id": review_id}}}],
                    },
                },
            )

            application_result = {
                "status": "structure_ai_review_applied",
                "gate_status": "ready",
                "application_path": str(student_dir / "structure-ai-review-application.json"),
                "application_markdown_path": str(student_dir / "structure-ai-review-application.md"),
                "paper_structure_tree_path": _write_ready_structure_tree(write_json, artifacts_dir, student),
                "summary": {"application_count": 1},
                "blockers": [],
                "review_id": review_id,
            }
            rules_result = {
                "status": "rules_ready",
                "format_check_batch_path": str(artifacts_dir / "format-check-batch.json"),
                "summary": {"failed": 0},
            }

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(sessions.formatter_service, "apply_structure_ai_review", return_value=application_result),
                patch.object(rules.formatter_service, "run_rules", return_value=rules_result) as run_rules,
                patch.object(rules, "_submit_auto_generate_task", return_value={"status": "completed", "task_id": "generate-task"}),
            ):
                response = client.post(
                    f"/api/sessions/{session_id}/structure/ai-review/apply",
                    params={"token": token},
                    json={"review_id": review_id},
                )
                self.assertEqual(response.status_code, 200, response.text)
                payload = response.json()

            run_rules.assert_called_once()
            self.assertEqual(run_rules.call_args.kwargs["rule_scope"], "all")
            session = read_json(session_dir / "session.json")
            self.assertEqual(session["status"], "rules_ready")
            self.assertEqual(session["structure_ai_review_gate"]["gate_status"], "ready")
            self.assertEqual(session["rules"]["status"], "rules_ready")
            self.assertTrue(payload["result"]["auto_rules_task_id"])
            rules_task = read_json(TASKS_DIR / f"{payload['result']['auto_rules_task_id']}.json")
            self.assertEqual(rules_task["kind"], "run_rules")
            self.assertEqual(rules_task["context"]["trigger"], "auto_after_structure_ai_review_apply")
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

    def test_structure_apply_readiness_trusts_resolved_local_gate_over_stale_engine_summary(self) -> None:
        from app.api import sessions

        session = {
            "session_id": "stale-engine-structure-gate",
            "structure_ai_review_gate": {
                "status": "structure_ai_review_passed",
                "gate_status": "ready",
                "summary": {
                    "issue_count": 0,
                    "target_count": 47,
                    "review_count": 47,
                    "content_review": {"issue_count": 1},
                    "chapter_content_review_issue_count": 1,
                    "content_issue_count": 1,
                },
                "issues": [],
            },
        }
        application_result = {
            "status": "structure_ai_review_applied",
            "summary": {"application_count": 1},
            "blockers": [],
        }
        stale_engine_gate = {
            "ready": False,
            "issue_count": 0,
            "gate_status": "blocked",
            "gate": {
                "summary": {
                    "issue_count": 0,
                    "chapter_content_review_issue_count": 1,
                    "content_issue_count": 1,
                }
            },
        }

        with (
            patch.object(sessions, "workflow_stage_facts", return_value={"parse_ready": True, "structure_ready": False}),
            patch.object(sessions, "workflow_structure_gate_status", return_value=stale_engine_gate),
        ):
            ready, gate_status = sessions._structure_apply_readiness(
                session,
                application_result,
                expected_status="structure_ai_review_applied",
            )

        self.assertTrue(ready)
        self.assertEqual(gate_status["gate_status"], "ready")
        self.assertEqual(gate_status["issue_count"], 0)

    def test_structure_apply_readiness_requires_successful_apply_even_when_local_gate_ready(self) -> None:
        from app.api import sessions

        session = {
            "session_id": "failed-apply-with-ready-gate",
            "structure_ai_review_gate": {
                "status": "structure_ai_review_passed",
                "gate_status": "ready",
                "summary": {"issue_count": 0, "target_count": 1, "review_count": 1},
                "issues": [],
            },
        }
        failed_application_result = {
            "status": "structure_ai_review_apply_failed",
            "summary": {"application_count": 0},
            "blockers": ["paper_structure_tree_missing"],
        }
        stale_engine_gate = {
            "ready": False,
            "issue_count": 0,
            "gate_status": "blocked",
            "gate": {"summary": {"issue_count": 0}},
        }

        with (
            patch.object(sessions, "workflow_stage_facts", return_value={"parse_ready": True, "structure_ready": False}),
            patch.object(sessions, "workflow_structure_gate_status", return_value=stale_engine_gate),
        ):
            ready, gate_status = sessions._structure_apply_readiness(
                session,
                failed_application_result,
                expected_status="structure_ai_review_applied",
            )

        self.assertFalse(ready)
        self.assertEqual(gate_status["gate_status"], "ready")
        self.assertEqual(gate_status["issue_count"], 0)

    def test_structure_application_success_rejects_gate_only_ready_payload(self) -> None:
        from app.api import sessions

        gate_only_result = {
            "status": "structure_ai_review_apply_blocked",
            "gate_status": "ready",
            "summary": {"application_count": 0},
            "blockers": [],
        }

        self.assertFalse(
            sessions._structure_application_succeeded(
                gate_only_result,
                expected_status="structure_ai_review_applied",
            )
        )

    def test_blocked_structure_ai_review_apply_does_not_resolve_gate(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import rules, sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"blocked-single-review-doc-{uuid4().hex[:8]}"
        session_id = f"blocked-single-review-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        student = "blocked-review"
        review_id = "holistic:para-0105"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        student_dir = artifacts_dir / student

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            student_dir.mkdir(parents=True, exist_ok=True)
            write_json(student_dir / "content-map.json", {"items": []})
            write_json(student_dir / "chapter-map.json", {"chapters": []})
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "blocked-review.docx",
                    "sha256": "f" * 64,
                    "path": str(document_dir / "blocked-review.docx"),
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
                    "student": student,
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {
                        "status": "parsed",
                        "student": student,
                        "results_dir": str(artifacts_dir),
                        "paper_structure_tree_path": _write_ready_structure_tree(write_json, artifacts_dir, student),
                    },
                    "structure_ai_reviews": {
                        review_id: {
                            "status": "suggested",
                            "target": {"source": "paper_structure_tree", "path": "ch-2-3-3", "review_id": review_id},
                            "suggestion": {
                                "review_id": review_id,
                                "target": {"source": "paper_structure_tree", "path": "ch-2-3-3", "review_id": review_id},
                                "holistic_modification": {"operation": "set_heading", "heading_number": "2.3.3"},
                            },
                        }
                    },
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_blocked",
                        "gate_status": "blocked",
                        "summary": {"issue_count": 1},
                        "issues": [{"issue_id": f"structure-ai-review:{review_id}", "raw": {"target": {"review_id": review_id}}}],
                    },
                },
            )

            application_result = {
                "status": "structure_ai_review_apply_blocked",
                "gate_status": "blocked",
                "application_path": str(student_dir / "structure-ai-review-application.json"),
                "application_markdown_path": str(student_dir / "structure-ai-review-application.md"),
                "summary": {"application_count": 0, "blocked_decision_count": 1},
                "blockers": ["ai_candidate_hard_constraint_violation:hard_fact_role_violation:para-0007"],
                "review_id": review_id,
            }

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(sessions.formatter_service, "apply_structure_ai_review", return_value=application_result),
                patch.object(rules.formatter_service, "run_rules") as run_rules,
            ):
                response = client.post(
                    f"/api/sessions/{session_id}/structure/ai-review/apply",
                    params={"token": token},
                    json={"review_id": review_id},
                )
                self.assertEqual(response.status_code, 200, response.text)
                payload = response.json()

            run_rules.assert_not_called()
            self.assertEqual(payload["result"]["gate_status"], "blocked")
            self.assertNotIn("auto_rules_task_id", payload["result"])
            session = read_json(session_dir / "session.json")
            self.assertEqual(session["structure_ai_review_gate"]["gate_status"], "blocked")
            self.assertEqual(session["structure_ai_review_gate"]["summary"]["issue_count"], 1)
            stored_review = session["structure_ai_reviews"][review_id]
            self.assertEqual(stored_review["application_status"], "structure_ai_review_apply_blocked")
            self.assertIn("application_attempted_at", stored_review)
            self.assertNotIn("applied_at", stored_review)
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

    def test_apply_structure_ai_review_keeps_structure_stage_when_other_reviews_remain(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import rules, sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"single-review-partial-doc-{uuid4().hex[:8]}"
        session_id = f"single-review-partial-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        student = "review-partial"
        review_id = "content_map:items[139]"
        remaining_review_id = "content_map:items[140]"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        student_dir = artifacts_dir / student

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            student_dir.mkdir(parents=True, exist_ok=True)
            write_json(student_dir / "content-map.json", {"items": []})
            write_json(student_dir / "chapter-map.json", {"chapters": []})
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "review-partial.docx",
                    "sha256": "e" * 64,
                    "path": str(document_dir / "review-partial.docx"),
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
                    "student": student,
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {
                        "status": "parsed",
                        "student": student,
                        "results_dir": str(artifacts_dir),
                        "paper_structure_tree_path": _write_ready_structure_tree(write_json, artifacts_dir, student),
                    },
                    "structure_ai_reviews": {
                        review_id: {
                            "status": "suggested",
                            "target": {"source": "content_map", "path": "items[139]", "review_id": review_id},
                            "suggestion": {
                                "review_id": review_id,
                                "proposed_segments": [{"role": "body_list_group", "text": "（一）用户", "list_level": 0}],
                            },
                        },
                        remaining_review_id: {
                            "status": "suggested",
                            "target": {"source": "content_map", "path": "items[140]", "review_id": remaining_review_id},
                            "suggestion": {"review_id": remaining_review_id, "proposed_segments": []},
                        },
                    },
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_blocked",
                        "gate_status": "blocked",
                        "summary": {"issue_count": 2},
                        "issues": [
                            {"issue_id": f"structure-ai-review:{review_id}", "raw": {"target": {"review_id": review_id}}},
                            {
                                "issue_id": f"structure-ai-review:{remaining_review_id}",
                                "raw": {"target": {"review_id": remaining_review_id}},
                            },
                        ],
                    },
                },
            )

            application_result = {
                "status": "structure_ai_review_applied",
                "gate_status": "ready",
                "application_path": str(student_dir / "structure-ai-review-application.json"),
                "application_markdown_path": str(student_dir / "structure-ai-review-application.md"),
                "paper_structure_tree_path": _write_ready_structure_tree(write_json, artifacts_dir, student),
                "summary": {"application_count": 1},
                "blockers": [],
                "review_id": review_id,
            }

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(sessions.formatter_service, "apply_structure_ai_review", return_value=application_result),
                patch.object(rules.formatter_service, "run_rules") as run_rules,
            ):
                response = client.post(
                    f"/api/sessions/{session_id}/structure/ai-review/apply",
                    params={"token": token},
                    json={"review_id": review_id},
                )
                self.assertEqual(response.status_code, 200, response.text)
                payload = response.json()

            run_rules.assert_not_called()
            self.assertEqual(payload["result"]["gate_status"], "blocked")
            self.assertNotIn("auto_rules_task_id", payload["result"])
            session = read_json(session_dir / "session.json")
            self.assertEqual(session["structure_ai_review_gate"]["gate_status"], "blocked")
            self.assertEqual(session["structure_ai_review_gate"]["summary"]["issue_count"], 1)
            self.assertNotIn("rules", session)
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

    def test_apply_structure_confirmation_runs_content_review_before_rules_when_gate_ready(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import rules, sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"confirm-auto-rules-doc-{uuid4().hex[:8]}"
        session_id = f"confirm-auto-rules-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        student = "confirm-auto"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        student_dir = artifacts_dir / student
        content_map = student_dir / "content-map.json"
        chapter_map = student_dir / "chapter-map.json"

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            student_dir.mkdir(parents=True, exist_ok=True)
            write_json(content_map, {"items": []})
            write_json(chapter_map, {"chapters": []})
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "confirm.docx",
                    "sha256": "d" * 64,
                    "path": str(document_dir / "confirm.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_ai_review_passed",
                    "student": student,
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {
                        "status": "parsed",
                        "student": student,
                        "results_dir": str(artifacts_dir),
                        "paper_structure_tree_path": _write_ready_structure_tree(write_json, artifacts_dir, student),
                    },
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_passed",
                        "gate_status": "ready",
                        "summary": {"issue_count": 0},
                    },
                },
            )

            application_result = {
                "status": "structure_confirmation_applied",
                "summary": {"application_count": 1},
                "blockers": [],
            }
            rules_result = {
                "status": "rules_ready",
                "format_check_batch_path": str(artifacts_dir / "format-check-batch.json"),
                "summary": {"failed": 0},
            }
            content_review_result = {
                "status": "structure_content_ai_review_ready",
                "gate_status": "ready",
                "report_path": str(artifacts_dir / "chapter-content-ai-review.json"),
                "report_markdown_path": str(artifacts_dir / "chapter-content-ai-review.md"),
                "summary": {"target_count": 1, "review_count": 1, "issue_count": 0},
                "reviews": [],
            }

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(sessions.formatter_service, "apply_structure_confirmation", return_value=application_result),
                patch.object(sessions.formatter_service, "review_structure_content_batch", return_value=content_review_result) as content_review,
                patch.object(rules.formatter_service, "run_rules", return_value=rules_result) as run_rules,
                patch.object(rules, "_submit_auto_generate_task", return_value={"status": "completed", "task_id": "generate-task"}),
            ):
                response = client.post(
                    f"/api/sessions/{session_id}/structure-confirmations/apply",
                    params={"token": token},
                )
                self.assertEqual(response.status_code, 200, response.text)
                payload = response.json()

            content_review.assert_called_once()
            run_rules.assert_called_once()
            self.assertEqual(run_rules.call_args.kwargs["rule_scope"], "all")
            self.assertTrue(run_rules.call_args.kwargs["ai_options"].use_ai)
            self.assertNotIn("content_map_overrides", run_rules.call_args.kwargs)
            self.assertNotIn("chapter_map_overrides", run_rules.call_args.kwargs)
            self.assertEqual(payload["result"]["gate_status"], "ready")
            self.assertTrue(payload["result"]["auto_content_review_task_id"])
            session = read_json(session_dir / "session.json")
            self.assertEqual(session["status"], "rules_ready")
            self.assertEqual(session["structure_ai_review_gate"]["summary"]["content_review"]["issue_count"], 0)
            self.assertEqual(session["rules"]["status"], "rules_ready")
            content_task = read_json(TASKS_DIR / f"{payload['result']['auto_content_review_task_id']}.json")
            self.assertEqual(content_task["kind"], "run_structure_content_ai_review_batch")
            self.assertEqual(content_task["context"]["trigger"], "auto_after_structure_confirmation_apply")
            rules_task = next(
                read_json(task_path)
                for task_path in TASKS_DIR.glob("*.json")
                if (read_json(task_path).get("context") or {}).get("session_id") == session_id
                and read_json(task_path).get("kind") == "run_rules"
            )
            self.assertEqual(rules_task["context"]["trigger"], "auto_after_structure_content_ai_review_passed")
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

    def test_confirm_structure_acceptance_resolves_structure_ai_review_gate(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"confirm-ai-gate-doc-{uuid4().hex[:8]}"
        session_id = f"confirm-ai-gate-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        review_id = "paper_structure_tree:chapters[0].sections[0]"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "confirm-ai-gate.docx",
                    "sha256": "d" * 64,
                    "path": str(document_dir / "confirm-ai-gate.docx"),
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
                    "student": "confirm-ai-gate",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_blocked",
                        "gate_status": "blocked",
                        "summary": {"issue_count": 1},
                        "issues": [{"issue_id": f"structure-ai-review:{review_id}", "raw": {"target": {"review_id": review_id}}}],
                    },
                },
            )
            confirmation = {
                "status": "structure_confirmed",
                "gate_status": "ready",
                "confirmation_path": str(artifacts_dir / "structure-confirmation.json"),
                "confirmation_markdown_path": str(artifacts_dir / "structure-confirmation.md"),
                "summary": {"decision_count": 1},
                "blockers": [],
            }

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(sessions.formatter_service, "confirm_structure", return_value=confirmation),
            ):
                response = client.post(
                    f"/api/sessions/{session_id}/structure-confirmations",
                    params={"token": token},
                    json={
                        "decisions": [
                            {
                                "target": {"review_id": review_id},
                                "action": "accept",
                                "review_status": "accepted",
                                "notes": "忽略 AI 建议并保留原解析",
                            }
                        ],
                    },
                )
                self.assertEqual(response.status_code, 200, response.text)

            session = read_json(session_dir / "session.json")
            self.assertEqual(session["structure_ai_review_gate"]["gate_status"], "ready")
            self.assertEqual(session["structure_ai_review_gate"]["summary"]["issue_count"], 0)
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

    def test_confirm_structure_reconciles_stale_uncovered_review_item_after_ai_apply(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"confirm-stale-review-doc-{uuid4().hex[:8]}"
        session_id = f"confirm-stale-review-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        stale_review_id = "holistic:para-0323"
        current_review_ids = [
            "holistic:para-0332",
            "holistic:para-0338",
            "holistic:para-0345",
            "holistic:para-0351",
            "holistic:para-0359",
        ]
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"

        try:
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "confirm-stale-review.docx",
                    "sha256": "e" * 64,
                    "path": str(document_dir / "confirm-stale-review.docx"),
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
                    "student": "confirm-stale-review",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "structure_application": {
                        "status": "structure_ai_review_applied",
                        "gate_status": "ready",
                        "review_id": stale_review_id,
                    },
                    "structure_ai_review_gate": {
                        "status": "structure_ai_review_blocked",
                        "gate_status": "blocked",
                        "summary": {"issue_count": len(current_review_ids), "resolved_issue_count": 1},
                        "issues": [
                            {
                                "issue_id": f"structure-ai-review:{review_id}",
                                "raw": {"target": {"review_id": review_id}},
                            }
                            for review_id in current_review_ids
                        ],
                    },
                },
            )
            confirmation = {
                "status": "structure_confirmation_blocked",
                "gate_status": "blocked",
                "confirmation_path": str(artifacts_dir / "structure-confirmation.json"),
                "confirmation_markdown_path": str(artifacts_dir / "structure-confirmation.md"),
                "summary": {
                    "decision_count": len(current_review_ids),
                    "review_item_count": len(current_review_ids) + 1,
                    "covered_review_item_count": len(current_review_ids),
                    "uncovered_review_item_count": 1,
                },
                "blockers": ["structure review items remain unconfirmed"],
            }
            write_json(artifacts_dir / "structure-confirmation.json", confirmation)
            stale_display_session = {
                "artifacts_dir": str(artifacts_dir),
                "structure_ai_review_gate": {
                    "status": "structure_ai_review_passed",
                    "gate_status": "ready",
                    "summary": {"issue_count": 0},
                    "issues": [],
                },
                "structure_confirmation": confirmation,
            }
            display_payload = sessions._structure_confirmation_payload(stale_display_session)
            self.assertEqual(display_payload["gate_status"], "ready")
            self.assertEqual(display_payload["blockers"], [])

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(sessions.formatter_service, "confirm_structure", return_value=confirmation),
            ):
                response = client.post(
                    f"/api/sessions/{session_id}/structure-confirmations",
                    params={"token": token},
                    json={
                        "decisions": [
                            {
                                "target": {"review_id": review_id},
                                "action": "accept",
                                "review_status": "accepted",
                            }
                            for review_id in current_review_ids
                        ],
                    },
                )
                self.assertEqual(response.status_code, 200, response.text)

            result = response.json()["result"]
            self.assertEqual(result["status"], "structure_confirmed")
            self.assertEqual(result["gate_status"], "ready")
            self.assertEqual(result["blockers"], [])
            self.assertEqual(result["summary"]["uncovered_review_item_count"], 0)
            self.assertEqual(result["summary"]["resolved_review_item_count"], 1)

            session = read_json(session_dir / "session.json")
            self.assertEqual(session["status"], "structure_confirmed")
            self.assertEqual(session["structure_ai_review_gate"]["gate_status"], "ready")
            self.assertEqual(session["structure_ai_review_gate"]["summary"]["issue_count"], 0)
            self.assertEqual(session["structure_confirmation"]["gate_status"], "ready")
            self.assertEqual(session["structure_confirmation"]["blockers"], [])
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

    def test_structure_endpoint_uses_applied_structure_overrides(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"structure-override-doc-{uuid4().hex[:8]}"
        session_id = f"structure-override-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        student = "student-a"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        student_dir = artifacts_dir / student

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            student_dir.mkdir(parents=True, exist_ok=True)
            base_tree_path = student_dir / "paper-structure-tree.json"
            applied_tree_path = student_dir / "paper-structure-tree.ai.json"
            confirmation_path = artifacts_dir / "structure-confirmation.json"
            confirmation_markdown_path = artifacts_dir / "structure-confirmation.md"
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "override.docx",
                    "sha256": "9" * 64,
                    "path": str(document_dir / "override.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                base_tree_path,
                {
                    "root": {
                        "type": "document",
                        "children": [
                            {
                                "id": "parse-tree",
                                "type": "chapter",
                                "number": "1",
                                "title": "原始解析树",
                                "range": {"start_block": 1, "end_block": 1},
                                "children": [],
                            }
                        ],
                    }
                },
            )
            write_json(
                applied_tree_path,
                {
                    "root": {
                        "type": "document",
                        "children": [
                            {
                                "id": "applied-tree",
                                "type": "chapter",
                                "number": "2",
                                "title": "应用后的结构树",
                                "range": {"start_block": 2, "end_block": 2},
                                "children": [],
                            }
                        ],
                    }
                },
            )
            write_json(
                confirmation_path,
                {
                    "gate_status": "ready",
                    "decisions": [
                        {
                            "target": {"review_id": "paper_structure_tree:back_matter[0]"},
                            "review_status": "accepted",
                            "action": "accept",
                        }
                    ],
                },
            )
            confirmation_markdown_path.write_text("# structure confirmation\n", encoding="utf-8")
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "structure_confirmation_applied",
                    "student": student,
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {
                        "paper_structure_tree_path": str(base_tree_path),
                    },
                    "structure_application": {
                        "status": "structure_confirmation_applied",
                        "gate_status": "ready",
                        "paper_structure_tree_path": str(applied_tree_path),
                    },
                    "structure_confirmation": {
                        "gate_status": "ready",
                        "confirmation_path": str(confirmation_path),
                        "confirmation_markdown_path": str(confirmation_markdown_path),
                        "summary": {"decision_count": 1},
                        "blockers": [],
                    },
                },
            )

            client = TestClient(app)
            response = client.get(f"/api/sessions/{session_id}/structure", params={"token": token})
            self.assertEqual(response.status_code, 200, response.text)
            payload = response.json()
            self.assertEqual(payload["structure_sources"]["structure_tree"]["source"], "structure_application")
            self.assertNotIn("content_map", payload)
            self.assertNotIn("chapter_map", payload)
            self.assertNotIn("content_map", payload["structure_sources"])
            self.assertNotIn("chapter_map", payload["structure_sources"])
            chapter = payload["structure_tree"]["root"]["children"][0]
            self.assertEqual(chapter["id"], "applied-tree")
            self.assertEqual(chapter["title"], "应用后的结构树")
            self.assertEqual(payload["structure_confirmation"]["decisions"][0]["review_status"], "accepted")
        finally:
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_structure_endpoint_ignores_stale_confirmed_tree_without_session_application(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"tree-doc-{uuid4().hex[:8]}"
        session_id = f"tree-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        student = "tree-student"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        student_dir = artifacts_dir / student

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            student_dir.mkdir(parents=True, exist_ok=True)
            base_tree_path = student_dir / "paper-structure-tree.json"
            confirmed_tree_path = student_dir / "paper-structure-tree.confirmed.json"
            confirmation_path = artifacts_dir / "structure-confirmation.json"
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "tree.docx",
                    "sha256": "7" * 64,
                    "path": str(document_dir / "tree.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                base_tree_path,
                {
                    "root": {
                        "type": "document",
                        "children": [
                            {
                                "id": "parse-tree",
                                "type": "chapter",
                                "number": "1",
                                "title": "解析树",
                                "range": {"start_block": 1, "end_block": 1},
                                "children": [],
                            }
                        ],
                    }
                },
            )
            write_json(
                confirmed_tree_path,
                {
                    "root": {
                        "type": "document",
                        "children": [
                            {
                                "id": "stale-confirmed-tree",
                                "type": "chapter",
                                "number": "9",
                                "title": "旧确认树",
                                "range": {"start_block": 9, "end_block": 9},
                                "children": [],
                            }
                        ],
                    }
                },
            )
            write_json(confirmation_path, {"gate_status": "ready", "decisions": []})
            write_json(
                session_dir / "session.json",
                {
                    "session_id": session_id,
                    "document_id": document_id,
                    "status": "parsed",
                    "student": student,
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {
                        "status": "parsed",
                        "paper_structure_tree_path": str(base_tree_path),
                    },
                },
            )

            client = TestClient(app)
            response = client.get(f"/api/sessions/{session_id}/structure", params={"token": token})
            self.assertEqual(response.status_code, 200, response.text)
            payload = response.json()
            self.assertEqual(payload["structure_sources"]["structure_tree"]["source"], "parse_artifact")
            self.assertNotIn("content_map", payload)
            self.assertNotIn("chapter_map", payload)
            self.assertNotIn("content_map", payload["structure_sources"])
            self.assertNotIn("chapter_map", payload["structure_sources"])
            chapter = payload["structure_tree"]["root"]["children"][0]
            self.assertEqual(chapter["id"], "parse-tree")
            self.assertEqual(chapter["title"], "解析树")
        finally:
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_session_restore_exposes_paragraph_unit_artifact_metadata_only(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"paragraph-units-doc-{uuid4().hex[:8]}"
        session_id = f"paragraph-units-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        student = "paragraph-units-student"
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id
        artifacts_dir = session_dir / "artifacts"
        student_dir = artifacts_dir / student

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            student_dir.mkdir(parents=True, exist_ok=True)
            tree_path = student_dir / "paper-structure-tree.json"
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "paragraph-units.docx",
                    "sha256": "8" * 64,
                    "path": str(document_dir / "paragraph-units.docx"),
                    "created_at": now_iso(),
                    "share_token": token,
                },
            )
            write_json(
                tree_path,
                {
                    "artifact": "paper_structure_tree",
                    "schema_version": "paper-structure-tree.v1",
                    "source_artifacts": ["raw-facts.json", "paragraph-units.json"],
                    "root": {
                        "type": "document",
                        "children": [
                            {
                                "id": "chapter-1",
                                "type": "chapter",
                                "number": "1",
                                "title": "结构树",
                                "range": {"start_block": 1, "end_block": 2},
                                "children": [],
                            }
                        ],
                    },
                    "indexes": {
                        "media_split_candidates": [
                            {
                                "candidate_id": "msc-1",
                                "source": "paragraph_units.media_split_candidates",
                                "proposed_units": [{"kind": "prose", "text": "不应暴露的正文"}],
                            }
                        ],
                        "media_bindings": [
                            {
                                "binding_id": "figure-binding-1",
                                "source": "paragraph_units.media_boundary_facts",
                                "caption_paragraph_id": "para-caption",
                            }
                        ],
                        "figure_groups": [
                            {
                                "group_id": "figure-group-1",
                                "source": "paragraph_units.media_boundary_facts",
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
                    "status": "parsed",
                    "student": student,
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(artifacts_dir),
                    "parse": {
                        "status": "parsed",
                        "paper_structure_tree_path": str(tree_path),
                    },
                },
            )

            client = TestClient(app)
            response = client.get(f"/api/sessions/{session_id}", params={"token": token})
            self.assertEqual(response.status_code, 200, response.text)
            payload = response.json()
            metadata = payload["session"]["structure_artifact_metadata"]["active_paper_structure_tree"]
            self.assertEqual(metadata["source"], "parse_artifact")
            self.assertEqual(metadata["schema_version"], "paper-structure-tree.v1")
            paragraph_units = metadata["paragraph_units"]
            self.assertTrue(paragraph_units["artifact_present"])
            self.assertEqual(paragraph_units["source_artifact"], "paragraph-units.json")
            self.assertEqual(paragraph_units["media_split_candidate_count"], 1)
            self.assertEqual(paragraph_units["media_binding_count"], 1)
            self.assertEqual(paragraph_units["figure_group_count"], 1)
            self.assertEqual(
                paragraph_units["index_sources"],
                ["paragraph_units.media_boundary_facts", "paragraph_units.media_split_candidates"],
            )
            serialized = str(metadata)
            self.assertNotIn("proposed_units", serialized)
            self.assertNotIn("不应暴露的正文", serialized)
        finally:
            rmtree(document_dir, ignore_errors=True)
            rmtree(session_dir, ignore_errors=True)

    def test_single_structure_ai_review_usage_and_missing_target_are_readable(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"single-review-doc-{uuid4().hex[:8]}"
        session_id = f"single-review-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "review.docx",
                    "sha256": "b" * 64,
                    "path": str(document_dir / "review.docx"),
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
                    "student": "review",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(session_dir / "artifacts"),
                    "parse": {"paper_structure_tree_path": "paper-structure-tree.json"},
                },
            )

            client = TestClient(app)
            usage = client.get(f"/api/sessions/{session_id}/structure/ai-review", params={"token": token})
            self.assertEqual(usage.status_code, 200, usage.text)
            self.assertEqual(usage.json()["status"], "method_requires_post")
            self.assertIn("required_body", usage.json())

            missing = client.post(
                f"/api/sessions/{session_id}/structure/ai-review",
                params={"token": token},
                json={},
            )
            self.assertEqual(missing.status_code, 400, missing.text)
            self.assertEqual(missing.json()["detail"], "structure ai review requires target")

            invalid_source = client.post(
                f"/api/sessions/{session_id}/structure/ai-review",
                params={"token": token},
                json={"target": {"source": "unknown", "path": "chapters[0]"}},
            )
            self.assertEqual(invalid_source.status_code, 400, invalid_source.text)
            self.assertEqual(invalid_source.json()["detail"], "target.source must be paper_structure_tree or chapter_navigation_tree or chaptermap_v2")
            self.assertEqual(read_json(session_dir / "session.json")["status"], "parsed")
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

    def test_single_structure_ai_review_rejects_unsupported_target_as_bad_request(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.api import sessions
            from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR
            from app.main import app
            from app.storage.filesystem import now_iso, read_json, write_json
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        document_id = f"single-review-doc-{uuid4().hex[:8]}"
        session_id = f"single-review-session-{uuid4().hex[:8]}"
        token = uuid4().hex
        document_dir = DOCUMENTS_DIR / document_id
        session_dir = SESSIONS_DIR / session_id

        try:
            document_dir.mkdir(parents=True, exist_ok=True)
            write_json(
                document_dir / "document.json",
                {
                    "document_id": document_id,
                    "filename": "review.docx",
                    "sha256": "9" * 64,
                    "path": str(document_dir / "review.docx"),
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
                    "student": "review",
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                    "artifacts_dir": str(session_dir / "artifacts"),
                    "parse": {"paper_structure_tree_path": "paper-structure-tree.json"},
                },
            )

            client = TestClient(app)
            with (
                patch("app.services.tasks.TASK_BACKEND", "inline"),
                patch.object(
                    sessions.formatter_service,
                    "review_structure_item",
                    side_effect=ValueError("unsupported single structure review target_type: front_matter"),
                ),
            ):
                response = client.post(
                    f"/api/sessions/{session_id}/structure/ai-review",
                    params={"token": token},
                    json={
                        "target": {
                            "source": "paper_structure_tree",
                            "path": "front_matter[0]",
                            "review_id": "paper_structure_tree:front_matter[0]",
                            "target_type": "front_matter",
                        }
                    },
                )

            self.assertEqual(response.status_code, 400, response.text)
            self.assertIn("unsupported single structure review target_type: front_matter", response.json()["detail"])
            saved_session = read_json(session_dir / "session.json")
            self.assertEqual(saved_session["status"], "parsed")
            self.assertNotIn("structure_ai_reviews", saved_session)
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

    def test_resume_parse_reports_missing_session_without_artifact_path(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.main import app
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        client = TestClient(app)
        response = client.post(f"/api/sessions/missing-session-{uuid4().hex[:8]}/parse/resume")

        self.assertEqual(response.status_code, 404, response.text)
        self.assertEqual(response.json()["detail"], "session not found or expired")


if __name__ == "__main__":
    unittest.main()
