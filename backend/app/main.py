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

PAPER_FORMATER_ROOT = Path(__file__).resolve().parents[3] / "paper-formater" / "src"
if PAPER_FORMATER_ROOT.exists():
    sys.path.insert(0, str(PAPER_FORMATER_ROOT))

from paper_formater import PaperFormatterService  # noqa: E402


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


def _hash_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "engine": "paper-formater",
        "template_exists": DEFAULT_TEMPLATE_DOCX.exists(),
    }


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
    session = _read_json(_session_record_path(session_id))
    parse = session.get("parse") or {}
    return {
        "session": session,
        "content_map": _read_json(Path(parse["content_map_path"])),
        "chapter_map": _read_json(Path(parse["chapter_map_path"])),
    }


@app.post("/api/sessions/{session_id}/rules/run")
def run_rules(session_id: str) -> dict[str, Any]:
    session = _read_json(_session_record_path(session_id))
    result = service.run_rules(results_dir=Path(session["artifacts_dir"]))
    session["status"] = result["status"]
    session["updated_at"] = _now()
    session["rules"] = result
    _write_json(_session_record_path(session_id), session)
    task = _save_task("run_rules", result)
    return {"session_id": session_id, "task_id": task["task_id"], "result": result}


@app.get("/api/sessions/{session_id}/rule-report")
def get_rule_report(session_id: str) -> dict[str, Any]:
    session = _read_json(_session_record_path(session_id))
    rules = session.get("rules") or {}
    batch_path = Path(rules.get("format_check_batch_path") or Path(session["artifacts_dir"]) / "format-check-batch.json")
    reports = []
    for item in (_read_json(batch_path).get("results") or []):
        reports.append(_read_json(Path(item["format_report_path"])))
    return {"batch": _read_json(batch_path), "reports": reports}


@app.get("/api/tasks/{task_id}")
def get_task(task_id: str) -> dict[str, Any]:
    return _read_json(_task_record_path(task_id))
