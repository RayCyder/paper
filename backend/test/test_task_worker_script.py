import importlib.util
import io
import unittest
from contextlib import redirect_stderr
from pathlib import Path
from unittest.mock import patch


def _load_worker_script():
    script_path = Path(__file__).resolve().parents[1] / "scripts" / "run_task_worker.py"
    spec = importlib.util.spec_from_file_location("paper_worker_script_under_test", script_path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class TaskWorkerScriptTests(unittest.TestCase):
    def test_default_run_uses_single_bounded_tick(self) -> None:
        try:
            worker_script = _load_worker_script()
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        with patch.object(worker_script, "run_task_worker_loop") as worker_loop:
            worker_loop.return_value = {
                "status": "stopped",
                "stop_reason": "max_ticks",
                "tick_count": 1,
                "processed_count": 0,
                "failed_count": 0,
                "skipped_count": 0,
            }
            result = worker_script.run_from_args([])

        self.assertEqual(result["tick_count"], 1)
        worker_loop.assert_called_once()
        kwargs = worker_loop.call_args.kwargs
        self.assertEqual(kwargs["max_ticks"], 1)
        self.assertIsNone(kwargs["stop_event"])
        self.assertEqual(kwargs["limit_per_tick"], 1)
        self.assertEqual(kwargs["keep_last_ticks"], 20)

    def test_forever_mode_uses_stop_event_without_max_ticks(self) -> None:
        try:
            worker_script = _load_worker_script()
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        with (
            patch.object(worker_script, "_install_signal_handlers") as install_handlers,
            patch.object(worker_script, "run_task_worker_loop") as worker_loop,
        ):
            worker_loop.return_value = {
                "status": "stopped",
                "stop_reason": "stop_event",
                "tick_count": 0,
                "processed_count": 0,
                "failed_count": 0,
                "skipped_count": 0,
            }
            result = worker_script.run_from_args(
                [
                    "--forever",
                    "--worker-id",
                    "paper-worker:test",
                    "--limit",
                    "3",
                    "--idle-sleep",
                    "0.25",
                    "--keep-last-ticks",
                    "5",
                ]
            )

        self.assertEqual(result["stop_reason"], "stop_event")
        install_handlers.assert_called_once()
        kwargs = worker_loop.call_args.kwargs
        self.assertEqual(kwargs["worker_id"], "paper-worker:test")
        self.assertEqual(kwargs["limit_per_tick"], 3)
        self.assertEqual(kwargs["idle_sleep_seconds"], 0.25)
        self.assertEqual(kwargs["keep_last_ticks"], 5)
        self.assertIsNone(kwargs["max_ticks"])
        self.assertIsNotNone(kwargs["stop_event"])

    def test_forever_rejects_max_ticks(self) -> None:
        try:
            worker_script = _load_worker_script()
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        with redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit):
                worker_script.run_from_args(["--forever", "--max-ticks", "2"])


if __name__ == "__main__":
    unittest.main()
