from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException

from app.services.tasks import summarize_task
from app.storage.filesystem import get_document, get_session, read_json, task_record_path, verify_session_share_token

router = APIRouter(prefix="/api/tasks", tags=["tasks"])


@router.get("/{task_id}")
def get_task(task_id: str, token: str | None = None) -> dict[str, Any]:
    path = task_record_path(task_id)
    if not path.exists():
        raise HTTPException(status_code=404, detail="task not found or expired")
    task = read_json(path)
    context = task.get("context") or {}
    if context.get("session_id"):
        try:
            verify_session_share_token(get_session(str(context["session_id"])), token)
        except HTTPException as error:
            if error.status_code != 404 or not (context.get("document_id") or context.get("paper_id")):
                raise
            get_document(str(context.get("document_id") or context["paper_id"]), token=token)
    elif context.get("document_id") or context.get("paper_id"):
        get_document(str(context.get("document_id") or context["paper_id"]), token=token)
    return summarize_task(task, include_result=True)
