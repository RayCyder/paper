#!/usr/bin/env python3
from __future__ import annotations

from shutil import rmtree
from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.config import DOCUMENTS_DIR, SESSIONS_DIR
from app.main import app
from app.storage.filesystem import now_iso, write_json


def main() -> None:
    document_id = f"preview-smoke-{uuid4().hex[:8]}"
    session_id = f"preview-smoke-{uuid4().hex[:8]}"
    token = uuid4().hex
    document_dir = DOCUMENTS_DIR / document_id
    session_dir = SESSIONS_DIR / session_id
    artifacts_dir = session_dir / "artifacts"
    tree_path = artifacts_dir / "paper-structure-tree.json"

    try:
        write_json(
            document_dir / "document.json",
            {
                "document_id": document_id,
                "filename": "preview-smoke.docx",
                "sha256": "0" * 64,
                "path": str(document_dir / "preview-smoke.docx"),
                "created_at": now_iso(),
                "share_token": token,
            },
        )
        write_json(
            tree_path,
            {
                "root": {
                    "id": "document",
                    "type": "document",
                    "role": "document",
                    "children": [
                        {
                            "id": "body",
                            "type": "body",
                            "role": "body",
                            "children": [
                                {
                                    "id": "block:1:abstract_zh_body",
                                    "type": "paragraph",
                                    "role": "abstract_zh_body",
                                    "owner": "front_matter",
                                    "text": "预览 smoke 内容",
                                    "range": {"start_block": 1, "end_block": 1},
                                    "source_refs": [
                                        {
                                            "type": "content_map_item",
                                            "block_index": 1,
                                            "role": "abstract_zh_body",
                                        }
                                    ],
                                    "children": [],
                                }
                            ],
                        }
                    ],
                },
                "indexes": {"node_count": 2, "content_node_count": 1},
            },
        )
        write_json(
            session_dir / "session.json",
            {
                "session_id": session_id,
                "document_id": document_id,
                "status": "parsed",
                "student": "preview-smoke",
                "created_at": now_iso(),
                "updated_at": now_iso(),
                "artifacts_dir": str(artifacts_dir),
                "parse": {
                    "paper_structure_tree_path": str(tree_path),
                },
                "generation": {},
            },
        )

        client = TestClient(app)
        denied = client.get(f"/api/sessions/{session_id}/preview")
        if denied.status_code != 403:
            raise AssertionError(f"preview without token should be 403, got {denied.status_code}: {denied.text}")

        response = client.get(f"/api/sessions/{session_id}/preview", params={"token": token})
        if response.status_code != 200:
            raise AssertionError(f"preview should be 200 without generation, got {response.status_code}: {response.text}")
        payload = response.json()
        summary = payload.get("result", {}).get("summary", {})
        if summary.get("download_ready") is not False:
            raise AssertionError(f"download_ready should be false without generation: {summary}")
        if summary.get("generated") is not False:
            raise AssertionError(f"generated should be false without generation: {summary}")
        print("preview without generation smoke ok")
    finally:
        rmtree(document_dir, ignore_errors=True)
        rmtree(session_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
