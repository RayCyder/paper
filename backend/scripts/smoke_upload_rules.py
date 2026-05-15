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
        print("Missing dependencies required for FastAPI upload smoke:", file=sys.stderr)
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


def _wait_task(
    client: Any,
    task_id: str,
    *,
    token: str | None,
    timeout_seconds: float,
    poll_seconds: float,
) -> dict[str, Any]:
    deadline = time.monotonic() + timeout_seconds
    last_task: dict[str, Any] | None = None
    while time.monotonic() < deadline:
        response = client.get(f"/api/tasks/{task_id}", params=_token_params(token))
        task = _json_response(response, label=f"task {task_id}")
        last_task = task
        status = task.get("status")
        if status == "completed":
            return task
        if status == "failed":
            raise RuntimeError(f"task {task_id} failed: {json.dumps(task.get('error'), ensure_ascii=False)}")
        time.sleep(poll_seconds)
    raise TimeoutError(f"task {task_id} did not complete in {timeout_seconds}s: {last_task}")


def _token_params(token: str | None) -> dict[str, str]:
    return {"token": token} if token else {}


def run_smoke(docx_path: Path, *, timeout_seconds: float, poll_seconds: float) -> dict[str, Any]:
    _check_dependencies()

    backend_root = _backend_root()
    sys.path.insert(0, str(backend_root))
    os.environ.setdefault("PAPER_WEB_TASK_BACKEND", "inline")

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
        share_token = upload.get("share_token")
        if not share_token:
            raise RuntimeError(f"upload response missing share_token: {upload}")

        denied_parse = client.post(f"/api/documents/{document_id}/parse")
        if denied_parse.status_code != 403:
            raise RuntimeError(f"parse without token should be 403, got {denied_parse.status_code}: {denied_parse.text}")

        parse_accepted = _json_response(
            client.post(f"/api/documents/{document_id}/parse", params=_token_params(str(share_token))),
            label="parse document",
        )
        session_id = parse_accepted.get("session_id")
        parse_task_id = parse_accepted.get("task_id")
        if not session_id or not parse_task_id:
            raise RuntimeError(f"parse response missing session_id/task_id: {parse_accepted}")
        parse_task = _wait_task(
            client,
            parse_task_id,
            token=str(share_token),
            timeout_seconds=timeout_seconds,
            poll_seconds=poll_seconds,
        )

        denied_structure = client.get(f"/api/sessions/{session_id}/structure")
        if denied_structure.status_code != 403:
            raise RuntimeError(
                f"structure without token should be 403, got {denied_structure.status_code}: {denied_structure.text}"
            )
        structure = _json_response(
            client.get(f"/api/sessions/{session_id}/structure", params=_token_params(str(share_token))),
            label="get structure",
        )
        if not isinstance(structure.get("structure_tree"), dict):
            raise RuntimeError("structure response missing structure_tree")

        rules_accepted = _json_response(
            client.post(f"/api/sessions/{session_id}/rules/run", params=_token_params(str(share_token))),
            label="run rules",
        )
        rules_task_id = rules_accepted.get("task_id")
        if not rules_task_id:
            raise RuntimeError(f"rules response missing task_id: {rules_accepted}")
        rules_task = _wait_task(
            client,
            rules_task_id,
            token=str(share_token),
            timeout_seconds=timeout_seconds,
            poll_seconds=poll_seconds,
        )

        report = _json_response(
            client.get(f"/api/sessions/{session_id}/rule-report", params=_token_params(str(share_token))),
            label="get rule report",
        )
        reports = report.get("reports")
        issue_view = report.get("issue_view")
        if not isinstance(reports, list):
            raise RuntimeError("rule report response missing reports list")
        if not isinstance(issue_view, dict):
            raise RuntimeError("rule report response missing issue_view object")

        return {
            "sample": str(docx_path),
            "document_id": document_id,
            "session_id": session_id,
            "share_token_required": True,
            "parse_task_status": parse_task.get("status"),
            "rules_task_status": rules_task.get("status"),
            "structure": {
                "tree_root_keys": sorted((structure.get("structure_tree") or {}).get("root", {}).keys())[:12],
                "tree_source": ((structure.get("structure_sources") or {}).get("structure_tree") or {}).get("source"),
            },
            "rule_report": {
                "report_count": len(reports),
                "issue_count": issue_view.get("issue_count"),
                "workflow_counts": issue_view.get("workflow_counts"),
            },
        }


def main() -> int:
    parser = argparse.ArgumentParser(description="Smoke test upload -> parse -> rules -> issue view.")
    parser.add_argument("--docx", type=Path, default=None, help="Sample .docx path. Defaults to first thesis under out/*/*.docx.")
    parser.add_argument("--timeout", type=float, default=180.0, help="Per-task timeout in seconds.")
    parser.add_argument("--poll", type=float, default=0.5, help="Task polling interval in seconds.")
    args = parser.parse_args()

    summary = run_smoke(args.docx or _default_docx(), timeout_seconds=args.timeout, poll_seconds=args.poll)
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
