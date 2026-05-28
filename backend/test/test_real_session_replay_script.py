import unittest
from tempfile import TemporaryDirectory
from pathlib import Path


class RealSessionReplayScriptTests(unittest.TestCase):
    def test_parse_real_links_extracts_share_context(self) -> None:
        try:
            from scripts.replay_real_sessions import parse_real_links
        except ModuleNotFoundError as error:
            self.skipTest(f"script dependencies are not installed: {error.name}")

        with TemporaryDirectory() as tmp:
            real_txt = Path(tmp) / "real.txt"
            real_txt.write_text(
                "\n".join(
                    [
                        "https://oslua.com:20014/?document_id=doc-1&token=tok-1&session_id=session-1&stage=fixes",
                        "",
                    ]
                ),
                encoding="utf-8",
            )

            links = parse_real_links(real_txt)

        self.assertEqual(len(links), 1)
        self.assertEqual(links[0].document_id, "doc-1")
        self.assertEqual(links[0].token, "tok-1")
        self.assertEqual(links[0].session_id, "session-1")
        self.assertEqual(links[0].stage, "fixes")

    def test_warning_only_rows_do_not_fail_replay(self) -> None:
        try:
            from scripts.replay_real_sessions import replay_failures
        except ModuleNotFoundError as error:
            self.skipTest(f"script dependencies are not installed: {error.name}")

        failures = replay_failures(
            [
                {
                    "session_id": "warning-session",
                    "session_http": 200,
                    "preview_http": 200,
                    "comparison_http": 200,
                    "download_http": 200,
                    "history_http": 200,
                    "history_selected": True,
                    "download_ready": True,
                    "download_reason": "ready_with_warnings",
                    "warning_count": 3,
                    "blocking_count": 0,
                }
            ]
        )

        self.assertEqual(failures, [])

    def test_replay_failures_report_endpoint_and_history_errors(self) -> None:
        try:
            from scripts.replay_real_sessions import replay_failures
        except ModuleNotFoundError as error:
            self.skipTest(f"script dependencies are not installed: {error.name}")

        failures = replay_failures(
            [
                {
                    "session_id": "bad-session",
                    "session_http": 200,
                    "preview_http": 200,
                    "comparison_http": 200,
                    "download_http": 409,
                    "history_http": 200,
                    "history_selected": False,
                    "download_ready": False,
                }
            ]
        )

        self.assertEqual(len(failures), 2)
        self.assertIn("download_http=409", failures[0])
        self.assertIn("history_selected=false", failures[1])


if __name__ == "__main__":
    unittest.main()
