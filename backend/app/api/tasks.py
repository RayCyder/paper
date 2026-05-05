from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from app.storage.filesystem import read_json, task_record_path

router = APIRouter(prefix="/api/tasks", tags=["tasks"])


@router.get("/{task_id}")
def get_task(task_id: str) -> dict[str, Any]:
    return read_json(task_record_path(task_id))
