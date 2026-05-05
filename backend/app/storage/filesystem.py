from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import HTTPException

from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR, TASKS_DIR


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def read_json(path: Path) -> dict[str, Any]:
    if not path.exists():
        raise HTTPException(status_code=404, detail=f"artifact not found: {path.name}")
    return json.loads(path.read_text(encoding="utf-8"))


def document_record_path(document_id: str) -> Path:
    return DOCUMENTS_DIR / document_id / "document.json"


def session_record_path(session_id: str) -> Path:
    return SESSIONS_DIR / session_id / "session.json"


def task_record_path(task_id: str) -> Path:
    return TASKS_DIR / f"{task_id}.json"


def get_session(session_id: str) -> dict[str, Any]:
    return read_json(session_record_path(session_id))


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
    batch_path = Path(generated.get("generated_docx_batch_path") or "")
    if not batch_path.exists():
        raise HTTPException(status_code=404, detail="generated DOCX batch not found")
    batch = read_json(batch_path)
    for item in batch.get("results") or []:
        docx = Path(item.get("generated_docx_path") or item.get("generated_docx") or "")
        if docx.exists():
            return docx
    raise HTTPException(status_code=404, detail="generated DOCX not found")
