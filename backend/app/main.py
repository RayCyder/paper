from __future__ import annotations

import hashlib
import json
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse

PAPER_FORMATER_ROOT = Path(__file__).resolve().parents[3] / "paper-formater" / "src"
if PAPER_FORMATER_ROOT.exists():
    sys.path.insert(0, str(PAPER_FORMATER_ROOT))

from paper_formater import GenerationOptions, PaperFormatterService  # noqa: E402


APP_ROOT = Path(__file__).resolve().parents[1]
DATA_ROOT = APP_ROOT / ".data"
DOCUMENTS_DIR = DATA_ROOT / "documents"
SESSIONS_DIR = DATA_ROOT / "sessions"
TASKS_DIR = DATA_ROOT / "tasks"
DEFAULT_TEMPLATE_DOCX = Path(__file__).resolve().parents[3] / "paper-formater" / "广州科技职业技术大学.docx"

app = FastAPI(title="paper web backend", version="0.1.0")
service = PaperFormatterService(docs_dir=Path(__file__).resolve().parents[3] / "paper-formater" / "docs")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def _read_json(path: Path) -> dict[str, Any]:
    if not path.exists():
        raise HTTPException(status_code=404, detail=f"artifact not found: {path.name}")
    return json.loads(path.read_text(encoding="utf-8"))


def _get_session(session_id: str) -> dict[str, Any]:
    return _read_json(_session_record_path(session_id))


def _save_session(session: dict[str, Any]) -> None:
    session["updated_at"] = _now()
    _write_json(_session_record_path(str(session["session_id"])), session)


def _document_record_path(document_id: str) -> Path:
    return DOCUMENTS_DIR / document_id / "document.json"


def _session_record_path(session_id: str) -> Path:
    return SESSIONS_DIR / session_id / "session.json"


def _task_record_path(task_id: str) -> Path:
    return TASKS_DIR / f"{task_id}.json"


def _save_task(kind: str, payload: dict[str, Any]) -> dict[str, Any]:
    task = {
        "task_id": str(uuid4()),
        "kind": kind,
        "status": "completed",
        "created_at": _now(),
        "completed_at": _now(),
        "result": payload,
    }
    _write_json(_task_record_path(task["task_id"]), task)
    return task


def _queue_counts(queue: dict[str, Any]) -> dict[str, int]:
    items = queue.get("items") or []
    return {
        "queue_count": len(items),
        "pending_ai_suggestion_count": sum(1 for item in items if item.get("approval_status") == "pending_ai_suggestion"),
        "pending_human_approval_count": sum(
            1 for item in items if item.get("approval_status") == "pending_human_approval"
        ),
        "approved_count": sum(1 for item in items if item.get("approved") is True),
        "rejected_count": sum(1 for item in items if item.get("approval_status") == "rejected"),
    }


def _refresh_queue_counts(queue: dict[str, Any]) -> dict[str, Any]:
    queue.update(_queue_counts(queue))
    return queue


def _latest_generated_docx(session: dict[str, Any]) -> Path:
    generated = session.get("generation") or {}
    batch_path = Path(generated.get("generated_docx_batch_path") or "")
    if not batch_path.exists():
        raise HTTPException(status_code=404, detail="generated DOCX batch not found")
    batch = _read_json(batch_path)
    for item in batch.get("results") or []:
        docx = Path(item.get("generated_docx_path") or item.get("generated_docx") or "")
        if docx.exists():
            return docx
    raise HTTPException(status_code=404, detail="generated DOCX not found")


def _hash_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _structure_content_map_overrides(session: dict[str, Any]) -> dict[str, str]:
    return (session.get("structure_application") or {}).get("content_map_overrides") or {}


def _structure_chapter_map_overrides(session: dict[str, Any]) -> dict[str, str]:
    return (session.get("structure_application") or {}).get("chapter_map_overrides") or {}


def _current_content_map_overrides(session: dict[str, Any]) -> dict[str, str] | None:
    structure_overrides = _structure_content_map_overrides(session)
    fix_overrides = (
        (session.get("fix_dsl_application") or {}).get("content_map_overrides")
        or (session.get("fix_application") or {}).get("content_map_overrides")
        or {}
    )
    combined = {**structure_overrides, **fix_overrides}
    return combined or None


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "engine": "paper-formater",
        "template_exists": DEFAULT_TEMPLATE_DOCX.exists(),
    }


@app.get("/api/fix-definition/validation")
def get_fix_definition_validation() -> dict[str, Any]:
    return service.validate_fix_definition()


@app.get("/api/rules/ai-readiness")
def get_ai_rule_readiness() -> dict[str, Any]:
    result = service.audit_ai_rule_readiness(output_dir=DATA_ROOT / "rule-audits")
    task = _save_task("audit_ai_rule_readiness", result)
    return {"task_id": task["task_id"], "result": result}


@app.post("/api/documents")
def upload_document(file: UploadFile = File(...)) -> dict[str, Any]:
    filename = file.filename or "uploaded.docx"
    if not filename.lower().endswith(".docx"):
        raise HTTPException(status_code=400, detail="only .docx uploads are supported")

    temp_id = str(uuid4())
    temp_dir = DOCUMENTS_DIR / temp_id
    temp_dir.mkdir(parents=True, exist_ok=True)
    uploaded_path = temp_dir / filename
    with uploaded_path.open("wb") as handle:
        shutil.copyfileobj(file.file, handle)

    digest = _hash_file(uploaded_path)
    document_id = digest[:16]
    document_dir = DOCUMENTS_DIR / document_id
    document_dir.mkdir(parents=True, exist_ok=True)
    final_path = document_dir / filename
    if not final_path.exists():
        uploaded_path.replace(final_path)
    else:
        uploaded_path.unlink(missing_ok=True)
    temp_dir.rmdir()

    record = {
        "document_id": document_id,
        "filename": filename,
        "sha256": digest,
        "path": str(final_path),
        "created_at": _now(),
    }
    _write_json(_document_record_path(document_id), record)
    return record


@app.get("/api/documents/{document_id}")
def get_document(document_id: str) -> dict[str, Any]:
    return _read_json(_document_record_path(document_id))


@app.post("/api/documents/{document_id}/parse")
def parse_document(document_id: str) -> dict[str, Any]:
    document = _read_json(_document_record_path(document_id))
    session_id = str(uuid4())
    session_dir = SESSIONS_DIR / session_id
    result = service.parse_document(
        docx_path=Path(document["path"]),
        results_dir=session_dir / "artifacts",
        student=Path(document["filename"]).stem,
    )
    session = {
        "session_id": session_id,
        "document_id": document_id,
        "status": result["status"],
        "created_at": _now(),
        "updated_at": _now(),
        "artifacts_dir": result["results_dir"],
        "student": result["student"],
        "parse": result,
    }
    _write_json(_session_record_path(session_id), session)
    task = _save_task("parse_document", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.get("/api/sessions/{session_id}/structure")
def get_structure(session_id: str) -> dict[str, Any]:
    session = _get_session(session_id)
    parse = session.get("parse") or {}
    confirmation = service.read_structure_confirmation(results_dir=Path(session["artifacts_dir"]))
    return {
        "session": session,
        "content_map": _read_json(Path(parse["content_map_path"])),
        "chapter_map": _read_json(Path(parse["chapter_map_path"])),
        "structure_confirmation": confirmation,
    }


@app.post("/api/sessions/{session_id}/structure-confirmations")
def confirm_structure(session_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    session = _get_session(session_id)
    confirmation = service.confirm_structure(
        results_dir=Path(session["artifacts_dir"]),
        decisions=payload.get("decisions") or [],
        notes=payload.get("notes") or "",
        created_by=payload.get("confirmed_by") or "web-user",
    )
    session["structure_confirmation"] = {
        "gate_status": confirmation["gate_status"],
        "confirmation_path": confirmation["confirmation_path"],
        "confirmation_markdown_path": confirmation["confirmation_markdown_path"],
        "summary": confirmation["summary"],
        "blockers": confirmation["blockers"],
    }
    session["status"] = confirmation["status"]
    _save_session(session)
    task = _save_task("confirm_structure", confirmation)
    return {"session_id": session_id, "task_id": task["task_id"], "result": confirmation}


@app.get("/api/sessions/{session_id}/structure-confirmations")
def get_structure_confirmation(session_id: str) -> dict[str, Any]:
    session = _get_session(session_id)
    result = service.read_structure_confirmation(results_dir=Path(session["artifacts_dir"]))
    return {"session": session, "result": result}


@app.post("/api/sessions/{session_id}/structure-confirmations/apply")
def apply_structure_confirmation(session_id: str) -> dict[str, Any]:
    session = _get_session(session_id)
    confirmation_meta = session.get("structure_confirmation") or {}
    result = service.apply_structure_confirmation(
        results_dir=Path(session["artifacts_dir"]),
        confirmation_path=Path(confirmation_meta["confirmation_path"])
        if confirmation_meta.get("confirmation_path")
        else None,
    )
    session["status"] = result["status"]
    session["structure_application"] = result
    _save_session(session)
    task = _save_task("apply_structure_confirmation", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.post("/api/sessions/{session_id}/structure-confirmations/export-revision-marks")
def export_structure_revision_marks(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = _get_session(session_id)
    payload = payload or {}
    confirmation_meta = session.get("structure_confirmation") or {}
    result = service.export_structure_revision_marks(
        results_dir=Path(session["artifacts_dir"]),
        confirmation_path=Path(payload.get("confirmation_path") or confirmation_meta["confirmation_path"])
        if payload.get("confirmation_path") or confirmation_meta.get("confirmation_path")
        else None,
        created_by=payload.get("created_by") or "web-user",
    )
    session["status"] = result["status"]
    session["structure_revision_marks"] = result
    session["user_mark_candidates"] = {
        "candidate_store_path": str(Path(session["artifacts_dir"]) / "user-mark-candidates.json"),
        "candidate_markdown_path": str(Path(session["artifacts_dir"]) / "user-mark-candidates.md"),
        "summary": result.get("summary") or {},
    }
    _save_session(session)
    task = _save_task("export_structure_revision_marks", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.post("/api/sessions/{session_id}/rules/run")
def run_rules(session_id: str) -> dict[str, Any]:
    session = _get_session(session_id)
    result = service.run_rules(
        results_dir=Path(session["artifacts_dir"]),
        content_map_overrides=_structure_content_map_overrides(session),
        chapter_map_overrides=_structure_chapter_map_overrides(session),
    )
    session["status"] = result["status"]
    session["rules"] = result
    _save_session(session)
    task = _save_task("run_rules", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.get("/api/sessions/{session_id}/rule-report")
def get_rule_report(session_id: str) -> dict[str, Any]:
    session = _get_session(session_id)
    rules = session.get("rules") or {}
    batch_path = Path(rules.get("format_check_batch_path") or Path(session["artifacts_dir"]) / "format-check-batch.json")
    reports = []
    for item in (_read_json(batch_path).get("results") or []):
        reports.append(_read_json(Path(item["format_report_path"])))
    return {"batch": _read_json(batch_path), "reports": reports}


@app.post("/api/sessions/{session_id}/fixes/propose")
def propose_fixes(session_id: str) -> dict[str, Any]:
    session = _get_session(session_id)
    tasks = service.propose_fixes(results_dir=Path(session["artifacts_dir"]))
    queue = service.build_approval_queue(results_dir=Path(session["artifacts_dir"]), tasks_path=tasks["tasks_path"])
    result = {"tasks": tasks, "queue": queue}
    session["status"] = "fixes_proposed"
    session["fix_tasks"] = tasks
    session["fix_queue"] = queue
    _save_session(session)
    task = _save_task("propose_fixes", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.get("/api/sessions/{session_id}/fixes")
def get_fixes(session_id: str) -> dict[str, Any]:
    session = _get_session(session_id)
    queue = session.get("fix_queue") or {}
    queue_path = Path(queue.get("approval_queue_path") or Path(session["artifacts_dir"]) / "approved-content-fixes.json")
    return {"session": session, "queue": _read_json(queue_path)}


@app.post("/api/sessions/{session_id}/ai/evidence-audit")
def audit_ai_evidence_packets(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = _get_session(session_id)
    payload = payload or {}
    tasks_meta = session.get("fix_tasks") or {}
    result = service.audit_ai_evidence_packets(
        results_dir=Path(session["artifacts_dir"]),
        tasks_path=Path(payload.get("tasks_path") or tasks_meta["tasks_path"])
        if payload.get("tasks_path") or tasks_meta.get("tasks_path")
        else None,
    )
    session["status"] = result["status"]
    session["ai_evidence_audit"] = {
        "audit_path": result["audit_path"],
        "audit_markdown_path": result["audit_markdown_path"],
        "summary": result["summary"],
    }
    _save_session(session)
    task = _save_task("audit_ai_evidence_packets", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.post("/api/sessions/{session_id}/fixes/preview")
def preview_fixes(session_id: str) -> dict[str, Any]:
    session = _get_session(session_id)
    result = service.preview_fix_plan(
        results_dir=Path(session["artifacts_dir"]),
        content_map_overrides=_structure_content_map_overrides(session),
    )
    session["status"] = result["status"]
    session["fix_preview"] = result
    _save_session(session)
    task = _save_task("preview_fixes", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.post("/api/sessions/{session_id}/fixes/ai-preview")
def preview_ai_suggestion_fixes(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = _get_session(session_id)
    payload = payload or {}
    tasks_meta = session.get("fix_tasks") or {}
    suggestions = service.build_repair_suggestions(
        results_dir=Path(session["artifacts_dir"]),
        tasks_path=Path(payload.get("tasks_path") or tasks_meta["tasks_path"]) if payload.get("tasks_path") or tasks_meta.get("tasks_path") else None,
    )
    result = service.preview_ai_suggestions(
        results_dir=Path(session["artifacts_dir"]),
        suggestions_path=Path(suggestions["suggestions_path"]),
        tasks_path=Path(payload.get("tasks_path") or tasks_meta["tasks_path"]) if payload.get("tasks_path") or tasks_meta.get("tasks_path") else None,
    )
    session["status"] = result["status"]
    session["ai_suggestions"] = suggestions
    session["fix_preview"] = result
    _save_session(session)
    task = _save_task("preview_ai_suggestion_fixes", {"suggestions": suggestions, "preview": result})
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.post("/api/sessions/{session_id}/fixes/apply-preview")
def apply_preview_fixes(session_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    session = _get_session(session_id)
    preview_meta = session.get("fix_preview") or {}
    result = service.apply_fix_plan(
        results_dir=Path(session["artifacts_dir"]),
        preview_path=Path(preview_meta["preview_path"]) if preview_meta.get("preview_path") else None,
        approved_preview_ids=[str(item) for item in payload.get("approved_preview_ids") or []],
        approve_all_preview_ready=bool(payload.get("approve_all_preview_ready") or False),
    )
    session["status"] = result["status"]
    session["fix_dsl_application"] = result
    _save_session(session)
    task = _save_task("apply_preview_fixes", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.post("/api/sessions/{session_id}/fixes/apply-preview-and-rerun")
def apply_preview_fixes_and_rerun(session_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    session = _get_session(session_id)
    preview_meta = session.get("fix_preview") or {}
    application = service.apply_fix_plan(
        results_dir=Path(session["artifacts_dir"]),
        preview_path=Path(preview_meta["preview_path"]) if preview_meta.get("preview_path") else None,
        approved_preview_ids=[str(item) for item in payload.get("approved_preview_ids") or []],
        approve_all_preview_ready=bool(payload.get("approve_all_preview_ready") or False),
    )
    generation = service.generate_document(
        results_dir=Path(session["artifacts_dir"]),
        template_docx=Path(payload.get("template_docx") or DEFAULT_TEMPLATE_DOCX),
        generation_options=GenerationOptions(
            strict=bool(payload.get("strict") or False),
            strict_level=payload.get("strict_level"),
            table_fill_mode=payload.get("table_fill_mode") or "structured-cells",
        ),
        content_map_overrides={
            **_structure_content_map_overrides(session),
            **(application.get("content_map_overrides") or {}),
        }
        or None,
    )
    validation = service.validate_document(results_dir=Path(session["artifacts_dir"]))
    comparison = service.compare_generated_rules(results_dir=Path(session["artifacts_dir"]))
    result = {
        "application": application,
        "generation": generation,
        "validation": validation,
        "comparison": comparison,
    }
    session["status"] = comparison["status"]
    session["fix_dsl_application"] = application
    session["generation"] = generation
    session["validation"] = validation
    session["generated_rule_comparison"] = comparison
    _save_session(session)
    task = _save_task("apply_preview_fixes_and_rerun", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.post("/api/sessions/{session_id}/user-marks")
def create_user_mark(session_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    session = _get_session(session_id)
    required = ["surface", "target", "issue_type", "description"]
    missing = [key for key in required if not payload.get(key)]
    if missing:
        raise HTTPException(status_code=400, detail=f"missing fields: {', '.join(missing)}")
    result = service.create_user_mark(
        results_dir=Path(session["artifacts_dir"]),
        surface=str(payload["surface"]),
        target=dict(payload["target"]),
        issue_type=str(payload["issue_type"]),
        description=str(payload["description"]),
        expected=payload.get("expected"),
        actual=payload.get("actual"),
        evidence=payload.get("evidence") or {},
        created_by=payload.get("created_by") or "web-user",
    )
    session["status"] = "user_mark_candidates_ready"
    session["user_mark_candidates"] = {
        "candidate_store_path": result["candidate_store_path"],
        "candidate_markdown_path": result["candidate_markdown_path"],
        "summary": result["summary"],
    }
    _save_session(session)
    task = _save_task("create_user_mark", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.get("/api/sessions/{session_id}/user-marks")
def get_user_mark_candidates(session_id: str) -> dict[str, Any]:
    session = _get_session(session_id)
    result = service.list_user_mark_candidates(results_dir=Path(session["artifacts_dir"]))
    return {"session": session, "candidates": result}


@app.post("/api/sessions/{session_id}/user-marks/{candidate_type}/{candidate_id}/review")
def review_user_mark_candidate(
    session_id: str,
    candidate_type: str,
    candidate_id: str,
    payload: dict[str, Any],
) -> dict[str, Any]:
    session = _get_session(session_id)
    try:
        result = service.review_user_mark_candidate(
            results_dir=Path(session["artifacts_dir"]),
            candidate_type=candidate_type,
            candidate_id=candidate_id,
            review_status=str(payload.get("review_status") or ""),
            reviewer=payload.get("reviewer") or "web-user",
            notes=payload.get("notes") or "",
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"candidate not found: {exc}") from exc
    session["user_mark_candidates"] = {
        "candidate_store_path": result["candidate_store_path"],
        "candidate_markdown_path": result["candidate_markdown_path"],
        "summary": result["summary"],
    }
    _save_session(session)
    task = _save_task("review_user_mark_candidate", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.post("/api/sessions/{session_id}/user-marks/export-drafts")
def export_user_mark_candidate_drafts(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = _get_session(session_id)
    payload = payload or {}
    result = service.export_user_mark_candidate_drafts(
        results_dir=Path(session["artifacts_dir"]),
        include_statuses=[str(item) for item in payload.get("include_statuses") or ["accepted"]],
    )
    session["user_mark_draft_export"] = result
    _save_session(session)
    task = _save_task("export_user_mark_candidate_drafts", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.post("/api/sessions/{session_id}/user-marks/replay-drafts")
def replay_user_mark_candidate_drafts(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = _get_session(session_id)
    payload = payload or {}
    result = service.replay_user_mark_candidate_drafts(
        results_dir=Path(session["artifacts_dir"]),
        drafts_dir=Path(payload["drafts_dir"]) if payload.get("drafts_dir") else None,
    )
    session["user_mark_draft_replay"] = result
    _save_session(session)
    task = _save_task("replay_user_mark_candidate_drafts", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.post("/api/sessions/{session_id}/user-marks/preview-patches")
def preview_user_mark_candidate_patches(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = _get_session(session_id)
    payload = payload or {}
    replay_meta = session.get("user_mark_draft_replay") or {}
    result = service.preview_user_mark_candidate_patches(
        results_dir=Path(session["artifacts_dir"]),
        drafts_dir=Path(payload["drafts_dir"]) if payload.get("drafts_dir") else None,
        replay_path=Path(payload.get("replay_path") or replay_meta["replay_path"])
        if payload.get("replay_path") or replay_meta.get("replay_path")
        else None,
    )
    session["user_mark_patch_preview"] = result
    _save_session(session)
    task = _save_task("preview_user_mark_candidate_patches", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.post("/api/sessions/{session_id}/user-marks/export-review-package")
def export_user_mark_patch_review_package(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = _get_session(session_id)
    payload = payload or {}
    replay_meta = session.get("user_mark_draft_replay") or {}
    preview_meta = session.get("user_mark_patch_preview") or {}
    result = service.export_user_mark_patch_review_package(
        results_dir=Path(session["artifacts_dir"]),
        drafts_dir=Path(payload["drafts_dir"]) if payload.get("drafts_dir") else None,
        replay_path=Path(payload.get("replay_path") or replay_meta["replay_path"])
        if payload.get("replay_path") or replay_meta.get("replay_path")
        else None,
        preview_path=Path(payload.get("preview_path") or preview_meta["preview_path"])
        if payload.get("preview_path") or preview_meta.get("preview_path")
        else None,
    )
    session["user_mark_review_package"] = result
    _save_session(session)
    task = _save_task("export_user_mark_patch_review_package", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.post("/api/sessions/{session_id}/user-marks/plan-promotion")
def plan_user_mark_patch_promotion(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = _get_session(session_id)
    payload = payload or {}
    replay_meta = session.get("user_mark_draft_replay") or {}
    preview_meta = session.get("user_mark_patch_preview") or {}
    package_meta = session.get("user_mark_review_package") or {}
    result = service.plan_user_mark_patch_promotion(
        results_dir=Path(session["artifacts_dir"]),
        drafts_dir=Path(payload["drafts_dir"]) if payload.get("drafts_dir") else None,
        replay_path=Path(payload.get("replay_path") or replay_meta["replay_path"])
        if payload.get("replay_path") or replay_meta.get("replay_path")
        else None,
        preview_path=Path(payload.get("preview_path") or preview_meta["preview_path"])
        if payload.get("preview_path") or preview_meta.get("preview_path")
        else None,
        package_path=Path(payload.get("package_path") or package_meta["package_path"])
        if payload.get("package_path") or package_meta.get("package_path")
        else None,
    )
    session["user_mark_promotion_plan"] = result
    _save_session(session)
    task = _save_task("plan_user_mark_patch_promotion", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.post("/api/sessions/{session_id}/user-marks/build-merge-package")
def build_user_mark_patch_merge_package(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = _get_session(session_id)
    payload = payload or {}
    replay_meta = session.get("user_mark_draft_replay") or {}
    preview_meta = session.get("user_mark_patch_preview") or {}
    package_meta = session.get("user_mark_review_package") or {}
    promotion_meta = session.get("user_mark_promotion_plan") or {}
    result = service.build_user_mark_patch_merge_package(
        results_dir=Path(session["artifacts_dir"]),
        drafts_dir=Path(payload["drafts_dir"]) if payload.get("drafts_dir") else None,
        replay_path=Path(payload.get("replay_path") or replay_meta["replay_path"])
        if payload.get("replay_path") or replay_meta.get("replay_path")
        else None,
        preview_path=Path(payload.get("preview_path") or preview_meta["preview_path"])
        if payload.get("preview_path") or preview_meta.get("preview_path")
        else None,
        package_path=Path(payload.get("package_path") or package_meta["package_path"])
        if payload.get("package_path") or package_meta.get("package_path")
        else None,
        plan_path=Path(payload.get("plan_path") or promotion_meta["plan_path"])
        if payload.get("plan_path") or promotion_meta.get("plan_path")
        else None,
    )
    session["user_mark_merge_package"] = result
    _save_session(session)
    task = _save_task("build_user_mark_patch_merge_package", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.post("/api/sessions/{session_id}/user-marks/gate-merge")
def gate_user_mark_merge_acceptance(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = _get_session(session_id)
    payload = payload or {}
    promotion_meta = session.get("user_mark_promotion_plan") or {}
    merge_meta = session.get("user_mark_merge_package") or {}
    result = service.gate_user_mark_merge_acceptance(
        results_dir=Path(session["artifacts_dir"]),
        drafts_dir=Path(payload["drafts_dir"]) if payload.get("drafts_dir") else None,
        plan_path=Path(payload.get("plan_path") or promotion_meta["plan_path"])
        if payload.get("plan_path") or promotion_meta.get("plan_path")
        else None,
        merge_package_path=Path(payload.get("merge_package_path") or merge_meta["package_path"])
        if payload.get("merge_package_path") or merge_meta.get("package_path")
        else None,
    )
    session["user_mark_merge_acceptance_gate"] = result
    _save_session(session)
    task = _save_task("gate_user_mark_merge_acceptance", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.post("/api/sessions/{session_id}/fixes/{fix_id}/approval")
def approve_fix(session_id: str, fix_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    session = _get_session(session_id)
    queue_meta = session.get("fix_queue") or {}
    queue_path = Path(queue_meta.get("approval_queue_path") or Path(session["artifacts_dir"]) / "approved-content-fixes.json")
    queue = _read_json(queue_path)
    matched = None
    for item in queue.get("items") or []:
        if str(item.get("task_id")) == fix_id:
            matched = item
            break
    if matched is None:
        raise HTTPException(status_code=404, detail="fix item not found")

    action = str(payload.get("action") or "").lower()
    if action not in {"approve", "reject"}:
        raise HTTPException(status_code=400, detail="approval action must be approve or reject")

    approved = action == "approve"
    matched["approved"] = approved
    matched["approval_status"] = "approved" if approved else "rejected"
    matched["approved_by"] = payload.get("approved_by") or "web-user"
    matched["approved_at"] = _now()
    matched["human_notes"] = payload.get("human_notes") or matched.get("human_notes") or ""
    if "suggested_fix" in payload:
        matched["suggested_fix"] = payload["suggested_fix"]

    queue = _refresh_queue_counts(queue)
    _write_json(queue_path, queue)
    session["fix_queue"]["summary"] = _queue_counts(queue)
    _save_session(session)
    task = _save_task("approve_fix", {"fix_id": fix_id, "approved": approved})
    return {"session_id": session_id, "task_id": task["task_id"], "result": {"queue": queue, "item": matched}}


@app.post("/api/sessions/{session_id}/fixes/apply-approved")
def apply_approved_fixes(session_id: str) -> dict[str, Any]:
    session = _get_session(session_id)
    queue_meta = session.get("fix_queue") or {}
    queue_path = Path(queue_meta.get("approval_queue_path") or Path(session["artifacts_dir"]) / "approved-content-fixes.json")
    result = service.apply_approved_fixes(results_dir=Path(session["artifacts_dir"]), approved_fixes_path=queue_path)
    session["status"] = result["status"]
    session["fix_application"] = result
    _save_session(session)
    task = _save_task("apply_approved_fixes", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.post("/api/sessions/{session_id}/generate")
def generate_document(session_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    session = _get_session(session_id)
    payload = payload or {}
    result = service.generate_document(
        results_dir=Path(session["artifacts_dir"]),
        template_docx=Path(payload.get("template_docx") or DEFAULT_TEMPLATE_DOCX),
        generation_options=GenerationOptions(
            strict=bool(payload.get("strict") or False),
            strict_level=payload.get("strict_level"),
            table_fill_mode=payload.get("table_fill_mode") or "structured-cells",
        ),
        content_map_overrides=_current_content_map_overrides(session),
    )
    session["status"] = result["status"]
    session["generation"] = result
    _save_session(session)
    task = _save_task("generate_document", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.post("/api/sessions/{session_id}/validate")
def validate_document(session_id: str) -> dict[str, Any]:
    session = _get_session(session_id)
    result = service.validate_document(results_dir=Path(session["artifacts_dir"]))
    session["status"] = result["status"]
    session["validation"] = result
    _save_session(session)
    task = _save_task("validate_document", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.get("/api/sessions/{session_id}/download")
def download_generated_document(session_id: str) -> FileResponse:
    session = _get_session(session_id)
    docx = _latest_generated_docx(session)
    return FileResponse(
        path=docx,
        filename=docx.name,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )


@app.get("/api/tasks/{task_id}")
def get_task(task_id: str) -> dict[str, Any]:
    return _read_json(_task_record_path(task_id))
