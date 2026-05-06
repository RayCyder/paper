#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any


BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def run_smoke(*, cleanup: bool = True, worker_id: str = "paper-worker:smoke-action") -> dict[str, Any]:
    from app.api import rules
    from app.core.config import TASKS_DIR
    from app.services.tasks import create_task, run_task_worker_once
    from app.storage.filesystem import read_json, task_message_path

    task = create_task(
        "audit_ai_rule_readiness",
        context={
            "scope": "global",
            "artifact": "format-rule-definition",
            "share_token": "private-share-token",
        },
        dispatch={
            "action": rules.AUDIT_AI_RULE_READINESS_ACTION,
            "payload": {
                "scope": "global",
                "artifact": "format-rule-definition",
                "prompt": "private prompt",
                "audit_path": "/tmp/private-ai-rule-readiness.json",
                "deepseek_api_key": "private-key",
            },
        },
        phase="audit_ai_rule_readiness",
        execution_mode="broker",
        status="queued",
    )
    task_id = task["task_id"]
    message_path = task_message_path(task_id)
    task_path = TASKS_DIR / f"{task_id}.json"
    try:
        queued_message = read_json(message_path)
        _assert_dispatch_safe(queued_message, label="queued message")
        if queued_message.get("handler_status") != "registered":
            raise RuntimeError(f"worker action is not registered: {queued_message}")

        worker_result = run_task_worker_once(worker_id=worker_id, limit=10)
        processed_ids = {item.get("task_id") for item in worker_result.get("processed") or []}
        if task_id not in processed_ids:
            raise RuntimeError(f"worker did not process smoke task {task_id}: {worker_result}")

        completed_task = read_json(task_path)
        completed_message = read_json(message_path)
        _assert_dispatch_safe(completed_task.get("dispatch") or {}, label="completed task dispatch")
        _assert_dispatch_safe(completed_message, label="completed message")
        if completed_task.get("status") != "completed":
            raise RuntimeError(f"task did not complete: {completed_task.get('status')} {completed_task.get('error')}")
        if completed_message.get("status") != "completed":
            raise RuntimeError(f"message did not complete: {completed_message}")
        if (completed_task.get("execution") or {}).get("worker_id") != worker_id:
            raise RuntimeError(f"worker id was not persisted: {completed_task.get('execution')}")

        phases = [event.get("phase") for event in completed_task.get("progress_events") or []]
        required_phases = {
            "task_claimed",
            "ai_rule_readiness_inputs_ready",
            "ai_rule_readiness_engine_running",
            "ai_rule_readiness_engine_done",
            "ai_rule_readiness_audit_persisted",
            "ai_rule_readiness_ready",
        }
        missing = sorted(required_phases.difference(phases))
        if missing:
            raise RuntimeError(f"task progress is missing phases: {missing}")

        result = completed_task.get("result") if isinstance(completed_task.get("result"), dict) else {}
        summary = result.get("summary") if isinstance(result.get("summary"), dict) else {}
        if summary.get("rule_count") is None:
            raise RuntimeError(f"AI rule readiness result is missing summary.rule_count: {result}")

        return {
            "status": "passed",
            "task_id": task_id,
            "worker_id": worker_id,
            "worker_result": {
                "status": worker_result.get("status"),
                "processed_count": len(worker_result.get("processed") or []),
                "failed_count": len(worker_result.get("failed") or []),
                "skipped_count": len(worker_result.get("skipped") or []),
            },
            "message_status": completed_message.get("status"),
            "handler_status": completed_message.get("handler_status"),
            "result_status": result.get("status"),
            "rule_count": summary.get("rule_count"),
            "progress_phases": phases,
            "dispatch_safe": True,
            "cleanup": cleanup,
        }
    finally:
        if cleanup:
            task_path.unlink(missing_ok=True)
            message_path.unlink(missing_ok=True)


def _assert_dispatch_safe(payload: dict[str, Any], *, label: str) -> None:
    serialized = json.dumps(payload, ensure_ascii=False, sort_keys=True)
    forbidden = [
        "private-share-token",
        "private prompt",
        "private-key",
        "/tmp/private-ai-rule-readiness.json",
        "deepseek_api_key",
        "share_token",
        "audit_path",
        "prompt",
    ]
    leaked = [marker for marker in forbidden if marker in serialized]
    if leaked:
        raise RuntimeError(f"{label} leaked sensitive dispatch fields: {leaked}")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Smoke test one registered file-worker task action.")
    parser.add_argument("--worker-id", default="paper-worker:smoke-action")
    parser.add_argument("--no-cleanup", action="store_true", help="Keep generated task/message files for debugging.")
    parser.add_argument("--json", action="store_true", help="Print the full smoke result as JSON.")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    result = run_smoke(cleanup=not args.no_cleanup, worker_id=args.worker_id)
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(
            "worker action smoke passed: "
            f"task_id={result['task_id']} "
            f"worker_id={result['worker_id']} "
            f"result_status={result.get('result_status')} "
            f"rule_count={result.get('rule_count')}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
