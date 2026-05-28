from __future__ import annotations

import hashlib
import json
import secrets
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import HTTPException, status

from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR, TASK_MESSAGES_DIR

JSON_ROUTING_PREFIX_BYTES = 64 * 1024


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = path.with_name(f".{path.name}.{secrets.token_hex(8)}.tmp")
    temp_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    temp_path.replace(path)


def read_json(path: Path) -> dict[str, Any]:
    if not path.exists():
        raise HTTPException(status_code=404, detail=f"artifact not found: {path.name}")
    return json.loads(path.read_text(encoding="utf-8"))


def json_prefix_contains(path: Path, field: str, value: str, *, limit: int = JSON_ROUTING_PREFIX_BYTES) -> bool:
    """Filter large JSON records by routing fields before full deserialization."""
    try:
        with path.open("rb") as handle:
            prefix = handle.read(limit)
    except OSError:
        return False
    text = prefix.decode("utf-8", errors="ignore")
    return f'"{field}": "{value}"' in text


def document_record_path(document_id: str) -> Path:
    return DOCUMENTS_DIR / document_id / "document.json"


def session_record_path(session_id: str) -> Path:
    return SESSIONS_DIR / session_id / "session.json"


def task_record_path(task_id: str) -> Path:
    return TASKS_DIR / f"{task_id}.json"


def task_message_path(task_id: str) -> Path:
    return TASK_MESSAGES_DIR / f"{task_id}.json"


def get_session(session_id: str) -> dict[str, Any]:
    path = session_record_path(session_id)
    if not path.exists():
        raise HTTPException(status_code=404, detail="session not found or expired")
    return read_json(path)


def task_context_for_session(session: dict[str, Any], **extra: Any) -> dict[str, Any]:
    document_id = session.get("document_id")
    context = {
        "session_id": session.get("session_id"),
        "document_id": document_id,
        "paper_id": document_id,
    }
    context.update(extra)
    return {key: value for key, value in context.items() if value is not None}


def generate_share_token() -> str:
    return secrets.token_urlsafe(24)


def ensure_document_share_token(document: dict[str, Any]) -> dict[str, Any]:
    if document.get("share_token"):
        return document
    document["share_token"] = generate_share_token()
    write_json(document_record_path(str(document["document_id"])), document)
    return document


def verify_document_share_token(document: dict[str, Any], token: str | None) -> None:
    expected = document.get("share_token")
    if not expected:
        return
    if token != expected:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="invalid or missing document share token",
        )


def get_document(document_id: str, *, token: str | None = None) -> dict[str, Any]:
    try:
        document = read_json(document_record_path(document_id))
    except HTTPException as exc:
        if exc.status_code == 404:
            raise HTTPException(status_code=404, detail="document not found or expired") from exc
        raise
    verify_document_share_token(document, token)
    return document


def verify_session_share_token(session: dict[str, Any], token: str | None) -> None:
    document_id = session.get("document_id")
    if not document_id:
        return
    try:
        document = read_json(document_record_path(str(document_id)))
    except HTTPException as exc:
        if exc.status_code == 404:
            raise HTTPException(status_code=404, detail="session not found or expired") from exc
        raise
    verify_document_share_token(document, token)


def get_authorized_session(session_id: str, *, token: str | None = None) -> dict[str, Any]:
    session = get_session(session_id)
    verify_session_share_token(session, token)
    return session


def summarize_session(session: dict[str, Any]) -> dict[str, Any]:
    parse = session.get("parse") or {}
    structure_tree_path = str(parse.get("paper_structure_tree_path") or "").strip()
    regex_summary = session.get("structure_ai_review_regex_summary") if isinstance(session.get("structure_ai_review_regex_summary"), dict) else {}
    summary = {
        "session_id": session.get("session_id"),
        "parse_run_id": session.get("session_id"),
        "document_id": session.get("document_id"),
        "status": session.get("status"),
        "student": session.get("student"),
        "created_at": session.get("created_at"),
        "updated_at": session.get("updated_at"),
        "ai_runtime": session.get("ai_runtime"),
        "has_structure": bool(structure_tree_path and Path(structure_tree_path).exists()),
        "has_rule_report": bool(session.get("rules")),
        "has_fix_queue": bool(session.get("fix_queue")),
        "has_generation": bool(session.get("generation")),
        "has_preview": bool(session.get("generation") or session.get("validation")),
        "has_structure_ai_reviews": bool(session.get("structure_ai_reviews")),
        "structure_ai_review_regex_matched_block_count": int(regex_summary.get("matched_block_count") or 0),
    }
    return summary


def list_document_sessions(document_id: str) -> list[dict[str, Any]]:
    sessions: list[dict[str, Any]] = []
    for path in sorted(SESSIONS_DIR.glob("*/session.json")):
        if not json_prefix_contains(path, "document_id", document_id):
            continue
        session = read_json(path)
        if session.get("document_id") == document_id:
            sessions.append(summarize_session(session))
    sessions.sort(key=lambda item: str(item.get("updated_at") or item.get("created_at") or ""), reverse=True)
    return sessions


def save_session(session: dict[str, Any]) -> None:
    session["updated_at"] = now_iso()
    write_json(session_record_path(str(session["session_id"])), session)


def hash_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def latest_generated_docx(session: dict[str, Any]) -> Path:
    generated = session.get("generation") or {}
    batch_path_value = str(generated.get("generated_docx_batch_path") or "").strip()
    if not batch_path_value:
        raise HTTPException(status_code=404, detail="generated DOCX batch not found")
    batch_path = Path(batch_path_value)
    if not batch_path.is_file():
        raise HTTPException(status_code=404, detail="generated DOCX batch not found")
    batch = read_json(batch_path)
    for item in batch.get("results") or []:
        docx_path_value = str(item.get("generated_docx_path") or item.get("generated_docx") or "").strip()
        if not docx_path_value:
            continue
        docx = Path(docx_path_value)
        if docx.is_file():
            return docx
    raise HTTPException(status_code=404, detail="generated DOCX not found")
