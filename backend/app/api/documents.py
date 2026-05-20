from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, File, HTTPException, UploadFile

from app.core.config import DOCUMENTS_DIR, PARSE_TASK_TIMEOUT_SECONDS, SESSIONS_DIR
from app.services.ai_options import ai_runtime_summary
from app.services.parse_tasks import PARSE_DOCUMENT_ACTION, run_parse_for_session
from app.services.tasks import submit_tracked_task
from app.storage.filesystem import (
    document_record_path,
    ensure_document_share_token,
    get_document as read_document_record,
    hash_file,
    list_document_sessions,
    now_iso,
    read_json,
    session_record_path,
    write_json,
)

router = APIRouter(prefix="/api/documents", tags=["documents"])


def _create_check_report_session(document_id: str, document: dict[str, Any]) -> dict[str, Any]:
    session_id = str(uuid4())
    session_dir = SESSIONS_DIR / session_id
    artifacts_dir = session_dir / "artifacts"
    session = {
        "session_id": session_id,
        "document_id": document_id,
        "status": "parse_queued",
        "created_at": now_iso(),
        "updated_at": now_iso(),
        "artifacts_dir": str(artifacts_dir),
        "student": Path(document["filename"]).stem,
        "ai_runtime": ai_runtime_summary(),
        "parse": None,
    }
    write_json(session_record_path(session_id), session)

    submitted = submit_tracked_task(
        PARSE_DOCUMENT_ACTION,
        lambda task_id: run_parse_for_session(session_id, task_id),
        context={"document_id": document_id, "paper_id": document_id, "session_id": session_id},
        dispatch={
            "action": PARSE_DOCUMENT_ACTION,
            "payload": {
                "session_id": session_id,
            },
        },
        phase="parse_document",
        timeout_seconds=PARSE_TASK_TIMEOUT_SECONDS,
    )
    return {
        "session_id": session_id,
        "parse_run_id": session_id,
        "task_id": submitted.task["task_id"],
        "result": submitted.accepted,
    }


@router.post("")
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

    digest = hash_file(uploaded_path)
    document_id = digest[:16]
    document_dir = DOCUMENTS_DIR / document_id
    document_dir.mkdir(parents=True, exist_ok=True)
    final_path = document_dir / filename
    existing_record = read_json(document_record_path(document_id)) if document_record_path(document_id).exists() else None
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
        "created_at": now_iso(),
        "share_token": (existing_record or {}).get("share_token"),
    }
    ensure_document_share_token(record)
    write_json(document_record_path(document_id), record)
    auto_report = _create_check_report_session(document_id, record)
    record["auto_report"] = auto_report
    record["session_id"] = auto_report["session_id"]
    record["parse_run_id"] = auto_report["parse_run_id"]
    record["task_id"] = auto_report["task_id"]
    return record


@router.get("/{document_id}")
def get_document(document_id: str, token: str | None = None) -> dict[str, Any]:
    return read_document_record(document_id, token=token)


@router.get("/{document_id}/sessions")
def get_document_sessions(document_id: str, token: str | None = None) -> dict[str, Any]:
    document = read_document_record(document_id, token=token)
    return {
        "document": document,
        "sessions": list_document_sessions(document_id),
    }


@router.post("/{document_id}/parse")
def parse_document(document_id: str, token: str | None = None) -> dict[str, Any]:
    document = read_document_record(document_id, token=token)
    return _create_check_report_session(document_id, document)
