import importlib.util
import unittest
from pathlib import Path
from unittest.mock import patch


def _load_smoke_script():
    script_path = Path(__file__).resolve().parents[1] / "scripts" / "smoke_full_workflow.py"
    spec = importlib.util.spec_from_file_location("paper_full_workflow_smoke_under_test", script_path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class FullWorkflowSmokeScriptTests(unittest.TestCase):
    def test_file_backend_wait_ticks_worker_and_requires_worker_id(self) -> None:
        smoke_script = _load_smoke_script()

        states = [
            {"status": "queued", "task_id": "task-full-file"},
            {"status": "completed", "task_id": "task-full-file", "execution": {"worker_id": "worker:full-file"}},
        ]

        class FakeResponse:
            status_code = 200
            text = "{}"

            def __init__(self, payload):
                self._payload = payload

            def json(self):
                return self._payload

        class FakeClient:
            def get(self, path, params=None):
                return FakeResponse(states.pop(0))

        with patch("app.services.tasks.run_task_worker_once", return_value={"processed_count": 1}) as worker_once:
            task = smoke_script._wait_task(
                FakeClient(),
                "task-full-file",
                token="token",
                timeout_seconds=1,
                poll_seconds=0,
                task_backend="file",
                worker_id="worker:full-file",
            )

        self.assertEqual(task["status"], "completed")
        worker_once.assert_called_once_with(worker_id="worker:full-file", limit=1)

    def test_file_backend_wait_rejects_unclaimed_completion(self) -> None:
        smoke_script = _load_smoke_script()

        class FakeResponse:
            status_code = 200
            text = "{}"

            def json(self):
                return {"status": "completed", "task_id": "task-full-file", "execution": {"worker_id": "other"}}

        class FakeClient:
            def get(self, path, params=None):
                return FakeResponse()

        with self.assertRaisesRegex(RuntimeError, "completed without expected worker id"):
            smoke_script._wait_task(
                FakeClient(),
                "task-full-file",
                token="token",
                timeout_seconds=1,
                poll_seconds=0,
                task_backend="file",
                worker_id="worker:full-file",
            )


if __name__ == "__main__":
    unittest.main()
