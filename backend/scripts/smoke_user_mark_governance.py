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
        print("Missing dependencies required for user mark governance smoke:", file=sys.stderr)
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


def _wait_task(
    client: Any,
    task_id: str,
    *,
    token: str | None,
    timeout_seconds: float,
    poll_seconds: float,
    task_backend: str,
    worker_id: str,
) -> dict[str, Any]:
    worker_tick_count = 0
    deadline = time.monotonic() + timeout_seconds
    last_task: dict[str, Any] | None = None
    while time.monotonic() < deadline:
        task = _json_response(client.get(f"/api/tasks/{task_id}", params=_token_params(token)), label=f"task {task_id}")
        last_task = task
        status = task.get("status")
        if status == "completed":
            if task_backend == "file":
                execution = task.get("execution") if isinstance(task.get("execution"), dict) else {}
                if execution.get("worker_id") != worker_id:
                    raise RuntimeError(f"task {task_id} completed without expected worker id {worker_id}: {execution}")
            return task
        if status == "failed":
            raise RuntimeError(f"task {task_id} failed: {json.dumps(task.get('error'), ensure_ascii=False)}")
        if task_backend == "file":
            from app.services.tasks import run_task_worker_once

            run_task_worker_once(worker_id=worker_id, limit=1)
            worker_tick_count += 1
        time.sleep(poll_seconds)
    raise TimeoutError(
        f"task {task_id} did not complete in {timeout_seconds}s after {worker_tick_count} worker ticks: {last_task}"
    )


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


def _accepted_result(
    client: Any,
    accepted: dict[str, Any],
    *,
    label: str,
    token: str,
    timeout_seconds: float,
    poll_seconds: float,
    task_backend: str,
    worker_id: str,
) -> dict[str, Any]:
    result = accepted.get("result")
    if isinstance(result, dict) and result and result.get("status") not in {"queued", "running", "interrupted"}:
        return result
    task_id = _require_task_id(accepted, label=label)
    task = _wait_task(
        client,
        task_id,
        token=token,
        timeout_seconds=timeout_seconds,
        poll_seconds=poll_seconds,
        task_backend=task_backend,
        worker_id=worker_id,
    )
    return _task_result(task, label=label)


def _choose_issue(issue_view: dict[str, Any]) -> dict[str, Any]:
    issues = [item for item in issue_view.get("issues") or [] if isinstance(item, dict)]
    if not issues:
        raise RuntimeError(f"rule report issue_view has no issues: {issue_view}")
    return next((item for item in issues if item.get("block_indexes")), issues[0])


def _mark_payload_from_issue(issue: dict[str, Any]) -> dict[str, Any]:
    block_indexes = issue.get("block_indexes") or []
    first_block = block_indexes[0] if block_indexes else None
    target = {
        "rule_id": issue.get("rule_id"),
        "issue_id": issue.get("issue_id"),
        "workflow_group": issue.get("workflow_group"),
    }
    if first_block is not None:
        target["block_index"] = first_block
    if issue.get("node_id"):
        target["node_id"] = issue.get("node_id")

    return {
        "surface": "rule_report",
        "target": target,
        "issue_type": str(issue.get("title") or issue.get("rule_description") or "用户标记规则报告问题"),
        "description": str(issue.get("reason") or issue.get("suggested_action") or "用户从规则报告标记问题。"),
        "expected": issue.get("expected") or "",
        "actual": issue.get("actual") or issue.get("original_excerpt") or "",
        "evidence": {
            "source": "rule_report_issue_view",
            "rule_id": issue.get("rule_id"),
            "issue_id": issue.get("issue_id"),
            "location": issue.get("location"),
            "block_indexes": block_indexes,
            "raw_failure": issue.get("raw_failure"),
        },
        "created_by": "smoke-user",
    }


def _review_candidate(
    client: Any,
    session_id: str,
    *,
    token: str,
    candidate_type: str,
    candidate_id: str,
    timeout_seconds: float,
    poll_seconds: float,
    task_backend: str,
    worker_id: str,
) -> dict[str, Any]:
    accepted = _json_response(
        client.post(
            f"/api/sessions/{session_id}/user-marks/{candidate_type}/{candidate_id}/review",
            params=_token_params(token),
            json={
                "review_status": "accepted",
                "reviewer": "smoke-user",
                "notes": "Accepted by HTTP smoke to validate governance orchestration.",
            },
        ),
        label=f"review {candidate_type} candidate",
    )
    return _accepted_result(
        client,
        accepted,
        label=f"review {candidate_type} candidate",
        token=token,
        timeout_seconds=timeout_seconds,
        poll_seconds=poll_seconds,
        task_backend=task_backend,
        worker_id=worker_id,
    )


def _post_stage(
    client: Any,
    session_id: str,
    endpoint: str,
    *,
    token: str,
    timeout_seconds: float,
    poll_seconds: float,
    task_backend: str,
    worker_id: str,
) -> dict[str, Any]:
    accepted = _json_response(
        client.post(f"/api/sessions/{session_id}/user-marks/{endpoint}", params=_token_params(token), json={}),
        label=f"user mark {endpoint}",
    )
    result = _accepted_result(
        client,
        accepted,
        label=f"user mark {endpoint}",
        token=token,
        timeout_seconds=timeout_seconds,
        poll_seconds=poll_seconds,
        task_backend=task_backend,
        worker_id=worker_id,
    )
    if not isinstance(result, dict) or not result.get("status"):
        raise RuntimeError(f"user mark {endpoint} response missing status result: {accepted}")
    return result


def run_smoke(
    docx_path: Path,
    *,
    timeout_seconds: float,
    poll_seconds: float,
    task_backend: str,
    worker_id: str,
) -> dict[str, Any]:
    _check_dependencies()
    backend_root = _backend_root()
    sys.path.insert(0, str(backend_root))
    os.environ["PAPER_WEB_TASK_BACKEND"] = task_backend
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
            raise RuntimeError(f"upload response missing document_id or share_token: {upload}")

        parse_accepted = _json_response(
            client.post(f"/api/documents/{document_id}/parse", params=_token_params(str(share_token))),
            label="parse document",
        )
        session_id = parse_accepted.get("session_id")
        if not session_id:
            raise RuntimeError(f"parse response missing session_id: {parse_accepted}")
        parse_task = _wait_task(
            client,
            _require_task_id(parse_accepted, label="parse document"),
            token=str(share_token),
            timeout_seconds=timeout_seconds,
            poll_seconds=poll_seconds,
            task_backend=task_backend,
            worker_id=worker_id,
        )

        rules_accepted = _json_response(
            client.post(f"/api/sessions/{session_id}/rules/run", params=_token_params(str(share_token))),
            label="run rules",
        )
        rules_task = _wait_task(
            client,
            _require_task_id(rules_accepted, label="run rules"),
            token=str(share_token),
            timeout_seconds=timeout_seconds,
            poll_seconds=poll_seconds,
            task_backend=task_backend,
            worker_id=worker_id,
        )

        report = _json_response(
            client.get(f"/api/sessions/{session_id}/rule-report", params=_token_params(str(share_token))),
            label="get rule report",
        )
        issue_view = report.get("issue_view")
        if not isinstance(issue_view, dict):
            raise RuntimeError(f"rule report missing issue_view: {report}")
        selected_issue = _choose_issue(issue_view)

        mark_payload = _mark_payload_from_issue(selected_issue)
        created = _json_response(
            client.post(
                f"/api/sessions/{session_id}/user-marks",
                params=_token_params(str(share_token)),
                json=mark_payload,
            ),
            label="create user mark",
        )
        created_result = _accepted_result(
            client,
            created,
            label="create user mark",
            token=str(share_token),
            timeout_seconds=timeout_seconds,
            poll_seconds=poll_seconds,
            task_backend=task_backend,
            worker_id=worker_id,
        )
        rule_candidate = created_result.get("rule_candidate") or {}
        fix_candidate = created_result.get("fix_candidate") or {}
        rule_candidate_id = rule_candidate.get("candidate_id")
        fix_candidate_id = fix_candidate.get("candidate_id")
        if not rule_candidate_id or not fix_candidate_id:
            raise RuntimeError(f"create user mark did not return candidate IDs: {created}")

        _review_candidate(
            client,
            session_id,
            token=str(share_token),
            candidate_type="rule",
            candidate_id=str(rule_candidate_id),
            timeout_seconds=timeout_seconds,
            poll_seconds=poll_seconds,
            task_backend=task_backend,
            worker_id=worker_id,
        )
        _review_candidate(
            client,
            session_id,
            token=str(share_token),
            candidate_type="fix",
            candidate_id=str(fix_candidate_id),
            timeout_seconds=timeout_seconds,
            poll_seconds=poll_seconds,
            task_backend=task_backend,
            worker_id=worker_id,
        )

        stages = {
            "export": _post_stage(
                client,
                session_id,
                "export-drafts",
                token=str(share_token),
                timeout_seconds=timeout_seconds,
                poll_seconds=poll_seconds,
                task_backend=task_backend,
                worker_id=worker_id,
            ),
            "replay": _post_stage(
                client,
                session_id,
                "replay-drafts",
                token=str(share_token),
                timeout_seconds=timeout_seconds,
                poll_seconds=poll_seconds,
                task_backend=task_backend,
                worker_id=worker_id,
            ),
            "preview": _post_stage(
                client,
                session_id,
                "preview-patches",
                token=str(share_token),
                timeout_seconds=timeout_seconds,
                poll_seconds=poll_seconds,
                task_backend=task_backend,
                worker_id=worker_id,
            ),
            "review_package": _post_stage(
                client,
                session_id,
                "export-review-package",
                token=str(share_token),
                timeout_seconds=timeout_seconds,
                poll_seconds=poll_seconds,
                task_backend=task_backend,
                worker_id=worker_id,
            ),
            "promotion_plan": _post_stage(
                client,
                session_id,
                "plan-promotion",
                token=str(share_token),
                timeout_seconds=timeout_seconds,
                poll_seconds=poll_seconds,
                task_backend=task_backend,
                worker_id=worker_id,
            ),
            "merge_package": _post_stage(
                client,
                session_id,
                "build-merge-package",
                token=str(share_token),
                timeout_seconds=timeout_seconds,
                poll_seconds=poll_seconds,
                task_backend=task_backend,
                worker_id=worker_id,
            ),
            "acceptance_gate": _post_stage(
                client,
                session_id,
                "gate-merge",
                token=str(share_token),
                timeout_seconds=timeout_seconds,
                poll_seconds=poll_seconds,
                task_backend=task_backend,
                worker_id=worker_id,
            ),
        }

        restored = _json_response(
            client.get(f"/api/sessions/{session_id}", params=_token_params(str(share_token))),
            label="restore session",
        )
        session = restored.get("session") or {}
        required_session_keys = {
            "user_mark_candidates",
            "user_mark_draft_export",
            "user_mark_draft_replay",
            "user_mark_patch_preview",
            "user_mark_review_package",
            "user_mark_promotion_plan",
            "user_mark_merge_package",
            "user_mark_merge_acceptance_gate",
        }
        missing_session_keys = sorted(key for key in required_session_keys if key not in session)
        if missing_session_keys:
            raise RuntimeError(f"restored session missing user mark governance keys: {missing_session_keys}")

        timeline = _json_response(
            client.get(
                f"/api/sessions/{session_id}/tasks",
                params={**_token_params(str(share_token)), "include_result": "true", "limit": "30"},
            ),
            label="restore task timeline",
        )
        task_kinds = {str(item.get("kind")) for item in timeline.get("tasks") or [] if isinstance(item, dict)}
        expected_task_kinds = {
            "create_user_mark",
            "review_user_mark_candidate",
            "export_user_mark_candidate_drafts",
            "replay_user_mark_candidate_drafts",
            "preview_user_mark_candidate_patches",
            "export_user_mark_patch_review_package",
            "plan_user_mark_patch_promotion",
            "build_user_mark_patch_merge_package",
            "gate_user_mark_merge_acceptance",
        }
        missing_task_kinds = sorted(expected_task_kinds - task_kinds)
        if missing_task_kinds:
            raise RuntimeError(f"task timeline missing user mark governance task kinds: {missing_task_kinds}")
        gate_task = next(
            (
                item
                for item in timeline.get("tasks") or []
                if item.get("kind") == "gate_user_mark_merge_acceptance"
            ),
            None,
        )
        if not isinstance(gate_task, dict) or not isinstance(gate_task.get("result"), dict):
            raise RuntimeError(f"task timeline did not restore gate result: {timeline}")

        summaries = {
            key: value.get("summary") or {"status": value.get("status")}
            for key, value in stages.items()
            if isinstance(value, dict)
        }
        return {
            "sample": str(docx_path),
            "task_backend": task_backend,
            "worker_id": worker_id if task_backend == "file" else None,
            "document_id": document_id,
            "session_id": session_id,
            "parse_task_status": parse_task.get("status"),
            "rules_task_status": rules_task.get("status"),
            "issue_view": {
                "issue_count": issue_view.get("issue_count"),
                "workflow_counts": issue_view.get("workflow_counts"),
                "selected_rule_id": selected_issue.get("rule_id"),
                "selected_workflow_group": selected_issue.get("workflow_group"),
                "selected_block_indexes": selected_issue.get("block_indexes") or [],
            },
            "created_mark": {
                "status": created_result.get("status"),
                "candidate_kind": rule_candidate.get("candidate_kind"),
                "fix_kind": fix_candidate.get("fix_kind"),
                "summary": created_result.get("summary") or {},
            },
            "governance": summaries,
            "acceptance_gate_status": (stages["acceptance_gate"].get("summary") or {}).get("gate_status"),
            "timeline_task_kinds": sorted(task_kinds & expected_task_kinds),
        }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Smoke test real rule-report issue -> user mark -> candidate governance endpoints."
    )
    parser.add_argument("--docx", type=Path, default=None, help="Sample .docx path. Defaults to first thesis under out/*/*.docx.")
    parser.add_argument("--timeout", type=float, default=240.0, help="Per-task timeout in seconds.")
    parser.add_argument("--poll", type=float, default=0.5, help="Task polling interval in seconds.")
    parser.add_argument(
        "--task-backend",
        choices=("inline", "thread", "file"),
        default=os.getenv("PAPER_WEB_TASK_BACKEND", "inline"),
        help="Task backend used by the TestClient app. Use file to exercise task_messages worker replay.",
    )
    parser.add_argument("--worker-id", default="paper-worker:user-mark-smoke", help="Worker id used in file backend mode.")
    args = parser.parse_args()

    summary = run_smoke(
        args.docx or _default_docx(),
        timeout_seconds=args.timeout,
        poll_seconds=args.poll,
        task_backend=args.task_backend,
        worker_id=args.worker_id,
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
