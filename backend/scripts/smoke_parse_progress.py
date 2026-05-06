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

EXPECTED_PARSE_PHASES = {
    "parse_running",
    "parse_started",
    "manifest_ready",
    "content_map_running",
    "content_map_done",
    "chapter_map_running",
    "chapter_map_done",
    "parse_artifacts_ready",
}
EXPECTED_AI_PROVIDER_PHASES = {"ai_provider_call_start", "ai_provider_call_end"}
EXPECTED_PARSE_COUNT_FIELDS = {
    "content_block_count",
    "content_item_count",
    "content_needs_review_count",
    "chapter_count",
    "chapter_needs_review_count",
    "non_body_item_count",
}
AI_STUB_COMMAND = (
    "python3 -c 'import json,sys,time; "
    "sys.stdin.read(); "
    "time.sleep(0.05); "
    'print(json.dumps({"items":[],"decisions":[],"chapters":[],"blocks":[],"ok":True}))'
    "'"
)


def _check_dependencies() -> None:
    missing: list[str] = []
    for module_name, package_name in REQUIRED_MODULES.items():
        try:
            __import__(module_name)
        except Exception as exc:
            missing.append(f"{package_name} ({module_name}: {exc.__class__.__name__}: {exc})")
    if missing:
        print("Missing dependencies required for parse progress smoke:", file=sys.stderr)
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
    formatter_root = workspace / "paper-formater"
    for candidate in (
        formatter_root / "广州科技职业技术大学.docx",
        formatter_root / "人大学院毕业设计（创作）说明书通用模板202602(4).docx",
        formatter_root / "人大学院毕业设计（创作）说明书通用模板.docx",
    ):
        if candidate.exists():
            return candidate
    raise SystemExit(
        "No .docx sample found under workspace out/*/*.docx or paper-formater template fallbacks"
    )


def _json_response(response: Any, *, label: str) -> dict[str, Any]:
    if response.status_code >= 400:
        raise RuntimeError(f"{label} failed: HTTP {response.status_code}: {response.text}")
    payload = response.json()
    if not isinstance(payload, dict):
        raise RuntimeError(f"{label} returned non-object JSON: {payload!r}")
    return payload


def _token_params(token: str | None) -> dict[str, str]:
    return {"token": token} if token else {}


def _phase_from(task: dict[str, Any]) -> str | None:
    progress = task.get("progress")
    if not isinstance(progress, dict):
        return None
    phase = progress.get("phase")
    return str(phase) if phase else None


def _assert_parse_count_fields(progress: dict[str, Any], *, label: str) -> None:
    missing = sorted(field for field in EXPECTED_PARSE_COUNT_FIELDS if field not in progress)
    if missing:
        raise RuntimeError(f"{label} progress missing parse count fields {missing}: {progress}")
    for field in EXPECTED_PARSE_COUNT_FIELDS:
        value = progress.get(field)
        if not isinstance(value, int) or value < 0:
            raise RuntimeError(f"{label} progress field {field!r} is not a non-negative integer: {progress}")


def _wait_parse_progress(
    client: Any,
    task_id: str,
    *,
    token: str,
    timeout_seconds: float,
    poll_seconds: float,
) -> tuple[dict[str, Any], list[str]]:
    deadline = time.monotonic() + timeout_seconds
    seen: list[str] = []
    last_task: dict[str, Any] | None = None
    while time.monotonic() < deadline:
        task = _json_response(
            client.get(f"/api/tasks/{task_id}", params=_token_params(token)),
            label=f"task {task_id}",
        )
        last_task = task
        phase = _phase_from(task)
        if phase and (not seen or seen[-1] != phase):
            seen.append(phase)
        status = task.get("status")
        if status == "completed":
            return task, seen
        if status == "failed":
            raise RuntimeError(f"parse task failed: {json.dumps(task.get('error'), ensure_ascii=False)}")
        time.sleep(poll_seconds)
    raise TimeoutError(f"parse task did not complete in {timeout_seconds}s: {last_task}")


def run_smoke(docx_path: Path, *, timeout_seconds: float, poll_seconds: float, ai_stub: bool = False) -> dict[str, Any]:
    _check_dependencies()

    backend_root = _backend_root()
    sys.path.insert(0, str(backend_root))
    os.environ.setdefault("PAPER_WEB_TASK_BACKEND", "thread")
    os.environ.setdefault("PAPER_WEB_TASK_THREAD_WORKERS", "1")
    if ai_stub:
        os.environ["PAPER_WEB_AI_ENABLED"] = "1"
        os.environ["PAPER_WEB_AI_PROVIDERS"] = "codex-cli"
        os.environ["PAPER_WEB_CODEX_COMMAND"] = AI_STUB_COMMAND
        os.environ["PAPER_WEB_AI_TIMEOUT"] = "300"
    else:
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
        share_token = upload.get("share_token")
        if not document_id or not share_token:
            raise RuntimeError(f"upload response missing document_id/share_token: {upload}")

        accepted = _json_response(
            client.post(f"/api/documents/{document_id}/parse", params=_token_params(str(share_token))),
            label="parse document",
        )
        session_id = accepted.get("session_id")
        task_id = accepted.get("task_id")
        if not session_id or not task_id:
            raise RuntimeError(f"parse response missing session_id/task_id: {accepted}")

        task, seen_phases = _wait_parse_progress(
            client,
            str(task_id),
            token=str(share_token),
            timeout_seconds=timeout_seconds,
            poll_seconds=poll_seconds,
        )
        final_phase = _phase_from(task)
        if final_phase not in EXPECTED_PARSE_PHASES:
            raise RuntimeError(f"parse task final progress phase is not parse-related: {task.get('progress')}")
        final_progress = task.get("progress") if isinstance(task.get("progress"), dict) else {}
        _assert_parse_count_fields(final_progress, label="final task")
        if ai_stub:
            seen_ai_phases = EXPECTED_AI_PROVIDER_PHASES.intersection(seen_phases)
            if not seen_ai_phases:
                raise RuntimeError(f"AI stub enabled but no AI provider progress phase was observed: {seen_phases}")
            for field, expected in (("provider", "codex-cli"), ("timeout", 300)):
                if final_progress.get(field) != expected:
                    raise RuntimeError(
                        f"AI provider progress field {field!r} was not retained in final task progress: {final_progress}"
                    )
            if not final_progress.get("prompt_type"):
                raise RuntimeError(f"AI provider prompt_type was not retained in final task progress: {final_progress}")

        timeline = _json_response(
            client.get(f"/api/sessions/{session_id}/tasks", params=_token_params(str(share_token))),
            label="restore session task timeline",
        )
        timeline_task = next(
            (item for item in timeline.get("tasks") or [] if item.get("task_id") == task_id),
            None,
        )
        if not isinstance(timeline_task, dict):
            raise RuntimeError(f"session timeline missing parse task {task_id}: {timeline}")
        timeline_phase = _phase_from(timeline_task)
        if timeline_phase != final_phase:
            raise RuntimeError(
                f"session timeline progress phase {timeline_phase!r} does not match task phase {final_phase!r}"
            )
        if ai_stub:
            timeline_progress = timeline_task.get("progress") if isinstance(timeline_task.get("progress"), dict) else {}
            if timeline_progress.get("provider") != "codex-cli" or not timeline_progress.get("prompt_type"):
                raise RuntimeError(f"session timeline did not retain AI provider progress facts: {timeline_progress}")
        timeline_progress = timeline_task.get("progress") if isinstance(timeline_task.get("progress"), dict) else {}
        _assert_parse_count_fields(timeline_progress, label="session timeline")

        timeline_with_result = _json_response(
            client.get(
                f"/api/sessions/{session_id}/tasks",
                params={**_token_params(str(share_token)), "include_result": "true"},
            ),
            label="restore session task timeline with result",
        )
        restored_task = next(
            (item for item in timeline_with_result.get("tasks") or [] if item.get("task_id") == task_id),
            None,
        )
        if not isinstance(restored_task, dict) or not isinstance(restored_task.get("result"), dict):
            raise RuntimeError(f"include_result timeline did not restore parse result: {timeline_with_result}")
        restored_phase = _phase_from(restored_task)
        if restored_phase != final_phase:
            raise RuntimeError(
                f"include_result timeline progress phase {restored_phase!r} does not match task phase {final_phase!r}"
            )
        if ai_stub:
            restored_progress = restored_task.get("progress") if isinstance(restored_task.get("progress"), dict) else {}
            if restored_progress.get("provider") != "codex-cli" or not restored_progress.get("prompt_type"):
                raise RuntimeError(
                    f"include_result timeline did not retain AI provider progress facts: {restored_progress}"
                )
        restored_progress = restored_task.get("progress") if isinstance(restored_task.get("progress"), dict) else {}
        _assert_parse_count_fields(restored_progress, label="include_result timeline")

        return {
            "sample": str(docx_path),
            "document_id": document_id,
            "session_id": session_id,
            "task_id": task_id,
            "task_status": task.get("status"),
            "accepted_progress": accepted.get("result", {}).get("progress"),
            "seen_phases": seen_phases,
            "final_progress": task.get("progress"),
            "timeline_progress": timeline_task.get("progress"),
            "include_result_restored": bool(restored_task.get("result")),
            "ai_stub": ai_stub,
            "ai_progress_verified": bool(ai_stub),
        }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Smoke test real DOCX parse progress polling and session timeline restoration."
    )
    parser.add_argument("--docx", type=Path, default=None, help="Sample .docx path. Defaults to out/*/*.docx, then template fallback.")
    parser.add_argument("--timeout", type=float, default=240.0, help="Parse task timeout in seconds.")
    parser.add_argument("--poll", type=float, default=0.2, help="Task polling interval in seconds.")
    parser.add_argument(
        "--ai-stub",
        action="store_true",
        help="Enable a local codex-cli stub and assert AI provider progress is pollable and restorable.",
    )
    args = parser.parse_args()
    summary = run_smoke(
        args.docx or _default_docx(),
        timeout_seconds=args.timeout,
        poll_seconds=args.poll,
        ai_stub=args.ai_stub,
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
