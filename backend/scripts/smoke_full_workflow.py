#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path
from typing import Any


REQUIRED_MODULES = {
    "fastapi": "fastapi",
    "starlette": "starlette",
    "multipart": "python-multipart",
}


def _check_dependencies() -> None:
    missing: list[str] = []
    for module_name, package_name in REQUIRED_MODULES.items():
        try:
            __import__(module_name)
        except Exception as exc:
            missing.append(f"{package_name} ({module_name}: {exc.__class__.__name__}: {exc})")
    if missing:
        print("Missing dependencies required for FastAPI full workflow smoke:", file=sys.stderr)
        for item in missing:
            print(f"- {item}", file=sys.stderr)
        raise SystemExit(2)


def _backend_root() -> Path:
    return Path(__file__).resolve().parents[1]


def _default_docx() -> Path:
    workspace = _backend_root().parents[1]
    candidates = sorted((workspace / "out").glob("*/*.docx"))
    thesis_candidates = [
        path
        for path in candidates
        if not path.name.startswith("任务书") and not path.name.startswith("开题报告")
    ]
    if thesis_candidates:
        return thesis_candidates[0]
    if candidates:
        return candidates[0]
    raise SystemExit("No .docx sample found under workspace out/*/*.docx")


def _json_response(response: Any, *, label: str) -> dict[str, Any]:
    if response.status_code >= 400:
        raise RuntimeError(f"{label} failed: HTTP {response.status_code}: {response.text}")
    payload = response.json()
    if not isinstance(payload, dict):
        raise RuntimeError(f"{label} returned non-object JSON: {payload!r}")
    return payload


def _wait_task(client: Any, task_id: str, *, timeout_seconds: float, poll_seconds: float) -> dict[str, Any]:
    deadline = time.monotonic() + timeout_seconds
    last_task: dict[str, Any] | None = None
    while time.monotonic() < deadline:
        task = _json_response(client.get(f"/api/tasks/{task_id}"), label=f"task {task_id}")
        last_task = task
        status = task.get("status")
        if status == "completed":
            return task
        if status == "failed":
            raise RuntimeError(f"task {task_id} failed: {json.dumps(task.get('error'), ensure_ascii=False)}")
        time.sleep(poll_seconds)
    raise TimeoutError(f"task {task_id} did not complete in {timeout_seconds}s: {last_task}")


def _require_task_id(payload: dict[str, Any], *, label: str) -> str:
    task_id = payload.get("task_id")
    if not task_id:
        raise RuntimeError(f"{label} response missing task_id: {payload}")
    return str(task_id)


def _task_result(task: dict[str, Any], *, label: str) -> dict[str, Any]:
    result = task.get("result")
    if not isinstance(result, dict):
        raise RuntimeError(f"{label} task result missing object payload: {task}")
    return result


def _generation_summary(result: dict[str, Any]) -> dict[str, Any]:
    summary = result.get("summary") or {}
    generated_paths = [
        item.get("generated_docx_path")
        for item in summary.get("results") or []
        if isinstance(item, dict) and item.get("generated_docx_path")
    ]
    return {
        "status": result.get("status"),
        "student_count": summary.get("student_count"),
        "generated_count": summary.get("generated_count"),
        "blocked_count": summary.get("blocked_count"),
        "generated_docx_count": len(generated_paths),
        "strict": summary.get("strict"),
        "strict_level": summary.get("strict_level"),
        "table_fill_mode": summary.get("table_fill_mode"),
    }


def _validation_summary(result: dict[str, Any]) -> dict[str, Any]:
    summary = result.get("summary") or {}
    totals = summary.get("totals") or {}
    return {
        "status": result.get("status"),
        "student_count": summary.get("student_count"),
        "valid_count": summary.get("valid_count"),
        "invalid_count": summary.get("invalid_count"),
        "drawing_count": totals.get("drawing_count"),
        "table_count": totals.get("table_count"),
        "caption_count": totals.get("caption_count"),
        "caption_bound_count": totals.get("caption_bound_count"),
        "missing_media_relationship_count": totals.get("missing_media_relationship_count"),
    }


def run_smoke(docx_path: Path, *, timeout_seconds: float, poll_seconds: float) -> dict[str, Any]:
    _check_dependencies()

    backend_root = _backend_root()
    sys.path.insert(0, str(backend_root))
    os.environ.setdefault("PAPER_WEB_TASK_BACKEND", "inline")
    os.environ.setdefault("PAPER_WEB_AI_ENABLED", "0")

    from fastapi.testclient import TestClient

    from app.main import app

    docx_path = docx_path.resolve()
    if not docx_path.exists() or docx_path.suffix.lower() != ".docx":
        raise SystemExit(f"Sample DOCX does not exist or is not .docx: {docx_path}")

    with TestClient(app) as client:
        with docx_path.open("rb") as handle:
            upload = _json_response(
                client.post(
                    "/api/documents",
                    files={
                        "file": (
                            docx_path.name,
                            handle,
                            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                        )
                    },
                ),
                label="upload document",
            )
        document_id = upload.get("document_id")
        if not document_id:
            raise RuntimeError(f"upload response missing document_id: {upload}")

        parse_accepted = _json_response(client.post(f"/api/documents/{document_id}/parse"), label="parse document")
        session_id = parse_accepted.get("session_id")
        if not session_id:
            raise RuntimeError(f"parse response missing session_id: {parse_accepted}")
        parse_task = _wait_task(
            client,
            _require_task_id(parse_accepted, label="parse document"),
            timeout_seconds=timeout_seconds,
            poll_seconds=poll_seconds,
        )

        structure = _json_response(client.get(f"/api/sessions/{session_id}/structure"), label="get structure")
        content_map = structure.get("content_map") or {}
        chapter_map = structure.get("chapter_map") or {}
        if not isinstance(content_map, dict) or not isinstance(chapter_map, dict):
            raise RuntimeError("structure response missing content_map or chapter_map objects")

        rules_accepted = _json_response(client.post(f"/api/sessions/{session_id}/rules/run"), label="run rules")
        rules_task = _wait_task(
            client,
            _require_task_id(rules_accepted, label="run rules"),
            timeout_seconds=timeout_seconds,
            poll_seconds=poll_seconds,
        )

        report = _json_response(client.get(f"/api/sessions/{session_id}/rule-report"), label="get rule report")
        reports = report.get("reports")
        issue_view = report.get("issue_view")
        if not isinstance(reports, list):
            raise RuntimeError("rule report response missing reports list")
        if not isinstance(issue_view, dict):
            raise RuntimeError("rule report response missing issue_view object")

        preview_accepted = _json_response(client.post(f"/api/sessions/{session_id}/fixes/preview"), label="preview fixes")
        preview_result = preview_accepted.get("result")
        if not isinstance(preview_result, dict):
            raise RuntimeError(f"fix preview response missing result object: {preview_accepted}")

        generation_accepted = _json_response(client.post(f"/api/sessions/{session_id}/generate", json={}), label="generate document")
        generation_task = _wait_task(
            client,
            _require_task_id(generation_accepted, label="generate document"),
            timeout_seconds=timeout_seconds,
            poll_seconds=poll_seconds,
        )
        generation_result = _task_result(generation_task, label="generate document")

        validation_accepted = _json_response(client.post(f"/api/sessions/{session_id}/validate"), label="validate document")
        validation_task = _wait_task(
            client,
            _require_task_id(validation_accepted, label="validate document"),
            timeout_seconds=timeout_seconds,
            poll_seconds=poll_seconds,
        )
        validation_result = _task_result(validation_task, label="validate document")

        preview = _json_response(client.get(f"/api/sessions/{session_id}/preview"), label="get preview")
        preview_payload = preview.get("result")
        if not isinstance(preview_payload, dict) or not preview_payload.get("html"):
            raise RuntimeError(f"preview response missing html payload: {preview}")
        preview_summary = preview_payload.get("summary") or {}
        if not preview_summary.get("download_ready"):
            raise RuntimeError(f"preview summary does not mark download ready: {preview_summary}")

        download = client.get(f"/api/sessions/{session_id}/download")
        if download.status_code >= 400:
            raise RuntimeError(f"download failed: HTTP {download.status_code}: {download.text}")
        content_type = download.headers.get("content-type", "")
        if "wordprocessingml.document" not in content_type:
            raise RuntimeError(f"download returned unexpected content-type: {content_type}")
        if not download.content:
            raise RuntimeError("download returned empty body")

        return {
            "sample": str(docx_path),
            "document_id": document_id,
            "session_id": session_id,
            "parse_task_status": parse_task.get("status"),
            "rules_task_status": rules_task.get("status"),
            "generate_task_status": generation_task.get("status"),
            "validate_task_status": validation_task.get("status"),
            "structure": {
                "content_item_count": len(content_map.get("items") or []),
                "chapter_count": len(chapter_map.get("chapters") or []),
            },
            "rule_report": {
                "report_count": len(reports),
                "issue_count": issue_view.get("issue_count"),
                "workflow_counts": issue_view.get("workflow_counts"),
            },
            "fix_preview": {
                "status": preview_result.get("status"),
                "summary": preview_result.get("summary") or {},
            },
            "generation": _generation_summary(generation_result),
            "validation": _validation_summary(validation_result),
            "preview": preview_summary,
            "download": {
                "content_type": content_type,
                "byte_count": len(download.content),
            },
        }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Smoke test upload -> parse -> rules -> fix preview -> generate -> validate -> preview -> download."
    )
    parser.add_argument("--docx", type=Path, default=None, help="Sample .docx path. Defaults to first thesis under out/*/*.docx.")
    parser.add_argument("--timeout", type=float, default=240.0, help="Per-task timeout in seconds.")
    parser.add_argument("--poll", type=float, default=0.5, help="Task polling interval in seconds.")
    args = parser.parse_args()

    summary = run_smoke(args.docx or _default_docx(), timeout_seconds=args.timeout, poll_seconds=args.poll)
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
