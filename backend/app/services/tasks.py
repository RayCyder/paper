from __future__ import annotations

from typing import Any
from uuid import uuid4

from app.storage.filesystem import now_iso, task_record_path, write_json


def save_task(kind: str, payload: dict[str, Any]) -> dict[str, Any]:
    task = {
        "task_id": str(uuid4()),
        "kind": kind,
        "status": "completed",
        "created_at": now_iso(),
        "completed_at": now_iso(),
        "result": payload,
    }
    write_json(task_record_path(task["task_id"]), task)
    return task
