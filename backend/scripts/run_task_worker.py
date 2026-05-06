#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import signal
import sys
import threading
from pathlib import Path
from typing import Any


BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.services.tasks import run_task_worker_loop  # noqa: E402


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Run the file-backed paper task worker.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--once", action="store_true", help="Run one worker tick and exit. This is the default.")
    mode.add_argument("--forever", action="store_true", help="Run until SIGINT or SIGTERM is received.")
    parser.add_argument("--max-ticks", type=int, default=None, help="Stop after this many worker ticks.")
    parser.add_argument("--worker-id", default=None, help="Worker id recorded in task execution metadata.")
    parser.add_argument("--limit", type=int, default=1, help="Maximum task messages processed per tick.")
    parser.add_argument("--idle-sleep", type=float, default=1.0, help="Seconds to sleep between idle ticks.")
    parser.add_argument("--keep-last-ticks", type=int, default=20, help="Number of recent tick summaries to return.")
    parser.add_argument("--json", action="store_true", help="Print the full worker summary as JSON.")
    return parser


def run_from_args(argv: list[str] | None = None) -> dict[str, Any]:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.limit < 1:
        parser.error("--limit must be at least 1")
    if args.keep_last_ticks < 1:
        parser.error("--keep-last-ticks must be at least 1")
    if args.max_ticks is not None and args.max_ticks < 0:
        parser.error("--max-ticks must be greater than or equal to 0")
    if args.forever and args.max_ticks is not None:
        parser.error("--forever cannot be combined with --max-ticks")

    stop_event = threading.Event() if args.forever else None
    if stop_event is not None:
        _install_signal_handlers(stop_event)

    max_ticks = None if args.forever else (args.max_ticks if args.max_ticks is not None else 1)
    return run_task_worker_loop(
        worker_id=args.worker_id,
        limit_per_tick=args.limit,
        idle_sleep_seconds=args.idle_sleep,
        max_ticks=max_ticks,
        stop_event=stop_event,
        keep_last_ticks=args.keep_last_ticks,
    )


def main(argv: list[str] | None = None) -> int:
    result = run_from_args(argv)
    if _wants_json(argv):
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(
            "worker stopped: "
            f"reason={result.get('stop_reason')} "
            f"ticks={result.get('tick_count')} "
            f"processed={result.get('processed_count')} "
            f"failed={result.get('failed_count')} "
            f"skipped={result.get('skipped_count')}"
        )
    return 1 if int(result.get("failed_count") or 0) > 0 else 0


def _install_signal_handlers(stop_event: threading.Event) -> None:
    def stop_worker(_signum: int, _frame: Any) -> None:
        stop_event.set()

    signal.signal(signal.SIGINT, stop_worker)
    signal.signal(signal.SIGTERM, stop_worker)


def _wants_json(argv: list[str] | None) -> bool:
    return "--json" in (argv if argv is not None else sys.argv[1:])


if __name__ == "__main__":
    raise SystemExit(main())
