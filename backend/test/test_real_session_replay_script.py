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
            from scripts.replay_real_sessions import _summary, _task_timeline_summary, replay_failures
        except ModuleNotFoundError as error:
            self.skipTest(f"script dependencies are not installed: {error.name}")

        row = {
            "session_id": "warning-session",
            "session_http": 200,
            "preview_http": 200,
            "comparison_http": 200,
            "download_http": 200,
            "history_http": 200,
            "tasks_http": 200,
            "history_selected": True,
            "download_ready": True,
            "download_reason": "ready_with_warnings",
            "warning_count": 3,
            "blocking_count": 0,
            "manual_resolution_types": ["manual_abstract_rewrite"],
            "engine_contract_http": 200,
            "rule_issue_view_contract_definition_id": "rule-issue-view-structured-fields-contract",
            "rule_issue_view_contract_schema_version": "rule-issue-view-structured-fields.v1",
            "rule_issue_view_contract_source": "format-check-report.rule_results[].failure_details",
            "rule_issue_view_contract_issue_view_schema": "paper_formater.rule_issue_view.v1",
            "rule_issue_view_contract_structured_field_count": 12,
            "rule_issue_view_contract_string_parsing_allowed": False,
            "rule_issue_view_contract_hash": "sha256:" + "a" * 64,
            "rule_issue_view_contract_checksum_algorithm": "sha256-canonical-json",
            "manual_groups": [
                {
                    "resolution_type": "manual_abstract_rewrite",
                    "action_count": 1,
                    "rule_ids": ["abstract_en.content.keywords_in_abstract"],
                    "post_checks": ["rerun_same_format_rule"],
                    "allow_ai_suggestion": True,
                }
            ],
        }
        row.update(
            _task_timeline_summary(
                [
                    {
                        "kind": "review_generated_document",
                        "status": "completed",
                        "progress_events": [
                            {"phase": "generated_validate_document_running"},
                            {"phase": "generated_compare_rules_done"},
                        ],
                    },
                    {
                        "kind": "run_structure_ai_review_batch",
                        "status": "interrupted",
                        "progress_events": [{"phase": "task_lease_expired"}],
                    }
                ]
            )
        )

        failures = replay_failures([row])

        self.assertEqual(failures, [])
        self.assertEqual(row["task_count"], 2)
        self.assertEqual(row["interrupted_task_count"], 1)
        self.assertEqual(row["active_task_count"], 0)
        self.assertEqual(row["latest_task_kind"], "review_generated_document")
        self.assertEqual(row["latest_task_status"], "completed")
        self.assertEqual(row["latest_task_phase"], "generated_compare_rules_done")
        summary = _summary([row], failures, Path("/tmp/real.txt"))
        self.assertEqual(summary["warning_sessions"][0]["manual_resolution_types"], ["manual_abstract_rewrite"])
        self.assertEqual(summary["stage_mismatch_sessions"], [])
        self.assertEqual(
            summary["warning_sessions"][0]["manual_groups"][0]["rule_ids"],
            ["abstract_en.content.keywords_in_abstract"],
        )
        self.assertEqual(summary["warning_sessions"][0]["manual_groups"][0]["post_checks"], ["rerun_same_format_rule"])

    def test_warning_only_rows_require_rule_issue_view_structured_contract(self) -> None:
        try:
            from scripts.replay_real_sessions import (
                _rule_issue_view_structured_fields_contract_summary,
                replay_failures,
            )
        except ModuleNotFoundError as error:
            self.skipTest(f"script dependencies are not installed: {error.name}")

        row = {
            "session_id": "warning-session",
            "session_http": 200,
            "preview_http": 200,
            "comparison_http": 200,
            "download_http": 200,
            "history_http": 200,
            "tasks_http": 200,
            "history_selected": True,
            "download_reason": "ready_with_warnings",
            "warning_count": 1,
            "active_task_count": 0,
            "engine_contract_http": 200,
        }
        row.update(
            _rule_issue_view_structured_fields_contract_summary(
                {
                    "format_rules": {
                        "rule_issue_view_structured_fields": {
                            "definition_id": "rule-issue-view-structured-fields-contract",
                            "schema_version": "rule-issue-view-structured-fields.v1",
                            "source": "format-check-report.rule_results[].failure_details",
                            "issue_view_schema": "paper_formater.rule_issue_view.v1",
                            "structured_field_count": 12,
                            "required_display_field_count": 3,
                            "detail_priority_count": 5,
                            "seed_rule_id_count": 3,
                            "string_parsing_allowed": False,
                            "contract_hash": "sha256:" + "b" * 64,
                            "checksum_algorithm": "sha256-canonical-json",
                        }
                    }
                }
            )
        )

        self.assertEqual(replay_failures([row]), [])

        broken = dict(row)
        broken["rule_issue_view_contract_string_parsing_allowed"] = True

        self.assertEqual(
            replay_failures([broken]),
            ["warning-session: rule_issue_view_structured_fields_contract_missing"],
        )

    def test_structured_issue_rows_require_rule_issue_view_contract_hash(self) -> None:
        try:
            from scripts.replay_real_sessions import replay_failures
        except ModuleNotFoundError as error:
            self.skipTest(f"script dependencies are not installed: {error.name}")

        row = {
            "session_id": "structured-issue-session",
            "session_http": 200,
            "preview_http": 200,
            "comparison_http": 200,
            "download_http": 200,
            "history_http": 200,
            "tasks_http": 200,
            "history_selected": True,
            "download_reason": "ready",
            "warning_count": 0,
            "active_task_count": 0,
            "engine_contract_http": 200,
            "rule_issue_view_contract_definition_id": "rule-issue-view-structured-fields-contract",
            "rule_issue_view_contract_schema_version": "rule-issue-view-structured-fields.v1",
            "rule_issue_view_contract_source": "format-check-report.rule_results[].failure_details",
            "rule_issue_view_contract_issue_view_schema": "paper_formater.rule_issue_view.v1",
            "rule_issue_view_contract_structured_field_count": 12,
            "rule_issue_view_contract_string_parsing_allowed": False,
            "rule_issue_view_contract_hash": "",
            "rule_issue_view_contract_checksum_algorithm": "sha256-canonical-json",
            "rule_issue_structured_expected_actual_count": 1,
        }

        self.assertEqual(
            replay_failures([row]),
            ["structured-issue-session: rule_issue_view_structured_fields_contract_missing"],
        )

    def test_summary_reports_real_txt_stage_drift_without_failing_replay(self) -> None:
        try:
            from scripts.replay_real_sessions import _summary, replay_failures
        except ModuleNotFoundError as error:
            self.skipTest(f"script dependencies are not installed: {error.name}")

        row = {
            "session_id": "advanced-session",
            "stage": "structure",
            "current_stage": "fixes",
            "recommended_stage": "fixes",
            "session_http": 200,
            "preview_http": 200,
            "comparison_http": 200,
            "download_http": 200,
            "history_http": 200,
            "tasks_http": 200,
            "history_selected": True,
            "active_task_count": 0,
        }

        failures = replay_failures([row])
        summary = _summary([row], failures, Path("/tmp/real.txt"))

        self.assertEqual(failures, [])
        self.assertEqual(
            summary["stage_mismatch_sessions"],
            [
                {
                    "session_id": "advanced-session",
                    "link_stage": "structure",
                    "current_stage": "fixes",
                    "recommended_stage": "fixes",
                }
            ],
        )

    def test_manual_resolution_group_summaries_keep_engine_fields(self) -> None:
        try:
            from scripts.replay_real_sessions import _manual_resolution_group_summaries
        except ModuleNotFoundError as error:
            self.skipTest(f"script dependencies are not installed: {error.name}")

        groups = _manual_resolution_group_summaries(
            {
                "groups": [
                    {
                        "resolution_type": "signature_asset_import",
                        "action_count": 2,
                        "rule_ids": ["signature.images.complete"],
                        "post_checks": ["asset_present_after_manual_fix"],
                        "allow_ai_suggestion": False,
                        "next_action": "human-only prose is intentionally not repeated in replay summaries",
                    },
                    "bad-group",
                ]
            }
        )

        self.assertEqual(
            groups,
            [
                {
                    "resolution_type": "signature_asset_import",
                    "action_count": 2,
                    "rule_ids": ["signature.images.complete"],
                    "post_checks": ["asset_present_after_manual_fix"],
                    "allow_ai_suggestion": False,
                }
            ],
        )

    def test_rule_issue_view_summary_counts_structured_details(self) -> None:
        try:
            from scripts.replay_real_sessions import _rule_issue_view_summary
        except ModuleNotFoundError as error:
            self.skipTest(f"script dependencies are not installed: {error.name}")

        summary = _rule_issue_view_summary(
            {
                "issues": [
                    {
                        "rule_id": "abstract_en.format.keyword_separator",
                        "checked_target_count": 1,
                        "failure_details": [
                            {
                                "block_index": 73,
                                "expected": "Keywords: movie recommendation",
                                "actual": "Key Words: movie recommendation",
                            }
                        ],
                    },
                    {
                        "rule_id": "body.font",
                        "failure_details": [{"block_index": 88, "text": "body"}],
                    },
                    "bad-issue",
                ]
            }
        )

        self.assertEqual(
            summary,
            {
                "rule_issue_count": 2,
                "rule_issue_rule_count": 2,
                "rule_issue_failure_detail_count": 2,
                "rule_issue_structured_detail_count": 2,
                "rule_issue_structured_expected_actual_count": 1,
                "rule_issue_selected_structured_rule_count": 1,
                "rule_issue_selected_structured_detail_count": 1,
                "rule_issue_selected_structured_missing_rules": [],
            },
        )

    def test_rule_issue_view_summary_prefers_engine_summary_counts(self) -> None:
        try:
            from scripts.replay_real_sessions import _rule_issue_view_summary
        except ModuleNotFoundError as error:
            self.skipTest(f"script dependencies are not installed: {error.name}")

        summary = _rule_issue_view_summary(
            {
                "issue_count": 9,
                "rule_count": 4,
                "failure_detail_count": 8,
                "structured_detail_count": 7,
                "structured_expected_actual_count": 6,
                "issues": [
                    {
                        "rule_id": "abstract_en.format.keyword_separator",
                        "checked_target_count": 1,
                        "failure_details": [
                            {
                                "block_index": 73,
                                "expected": "Keywords: movie recommendation",
                                "actual": "Key Words: movie recommendation",
                            }
                        ],
                    }
                ],
            }
        )

        self.assertEqual(summary["rule_issue_count"], 9)
        self.assertEqual(summary["rule_issue_rule_count"], 4)
        self.assertEqual(summary["rule_issue_failure_detail_count"], 8)
        self.assertEqual(summary["rule_issue_structured_detail_count"], 7)
        self.assertEqual(summary["rule_issue_structured_expected_actual_count"], 6)
        self.assertEqual(summary["rule_issue_selected_structured_rule_count"], 1)
        self.assertEqual(summary["rule_issue_selected_structured_detail_count"], 1)

    def test_selected_rule_missing_structured_details_fails_replay(self) -> None:
        try:
            from scripts.replay_real_sessions import _rule_issue_view_summary, replay_failures
        except ModuleNotFoundError as error:
            self.skipTest(f"script dependencies are not installed: {error.name}")

        row = {
            "session_id": "keyword-session",
            "session_http": 200,
            "preview_http": 200,
            "comparison_http": 200,
            "download_http": 200,
            "history_http": 200,
            "tasks_http": 200,
            "history_selected": True,
            "active_task_count": 0,
        }
        row.update(
            _rule_issue_view_summary(
                {
                    "issues": [
                        {
                            "rule_id": "abstract_en.format.keyword_separator",
                            "failure_details": [{"block_index": 73, "text": "Key Words: ..."}],
                        }
                    ]
                }
            )
        )

        failures = replay_failures([row])

        self.assertEqual(row["rule_issue_selected_structured_rule_count"], 1)
        self.assertEqual(row["rule_issue_selected_structured_detail_count"], 0)
        self.assertEqual(
            row["rule_issue_selected_structured_missing_rules"],
            ["abstract_en.format.keyword_separator"],
        )
        self.assertEqual(
            failures,
            [
                "keyword-session: selected_rule_structured_details_missing="
                "abstract_en.format.keyword_separator"
            ],
        )

    def test_selected_rule_target_missing_does_not_require_structured_expected_actual(self) -> None:
        try:
            from scripts.replay_real_sessions import _rule_issue_view_summary, replay_failures
        except ModuleNotFoundError as error:
            self.skipTest(f"script dependencies are not installed: {error.name}")

        row = {
            "session_id": "keyword-target-missing-session",
            "session_http": 200,
            "preview_http": 200,
            "comparison_http": 200,
            "download_http": 200,
            "history_http": 200,
            "tasks_http": 200,
            "history_selected": True,
            "active_task_count": 0,
        }
        row.update(
            _rule_issue_view_summary(
                {
                    "issues": [
                        {
                            "rule_id": "abstract_en.format.keyword_separator",
                            "checked_target_count": 0,
                            "failure_details": [],
                            "raw_failure": "abstract_en_keywords_target_not_found",
                        }
                    ]
                }
            )
        )

        self.assertEqual(row["rule_issue_selected_structured_rule_count"], 0)
        self.assertEqual(row["rule_issue_selected_structured_missing_rules"], [])
        self.assertEqual(replay_failures([row]), [])

    def test_warning_only_rows_do_not_fail_replay_without_manual_details(self) -> None:
        try:
            from scripts.replay_real_sessions import replay_failures
        except ModuleNotFoundError as error:
            self.skipTest(f"script dependencies are not installed: {error.name}")

        contract_fields = {
            "engine_contract_http": 200,
            "rule_issue_view_contract_definition_id": "rule-issue-view-structured-fields-contract",
            "rule_issue_view_contract_schema_version": "rule-issue-view-structured-fields.v1",
            "rule_issue_view_contract_source": "format-check-report.rule_results[].failure_details",
            "rule_issue_view_contract_issue_view_schema": "paper_formater.rule_issue_view.v1",
            "rule_issue_view_contract_structured_field_count": 12,
            "rule_issue_view_contract_string_parsing_allowed": False,
            "rule_issue_view_contract_hash": "sha256:" + "c" * 64,
            "rule_issue_view_contract_checksum_algorithm": "sha256-canonical-json",
        }
        failures = replay_failures(
            [
                {
                    "session_id": "warning-session",
                    "session_http": 200,
                    "preview_http": 200,
                    "comparison_http": 200,
                    "download_http": 200,
                    "history_http": 200,
                    "tasks_http": 200,
                    "history_selected": True,
                    "download_ready": True,
                    "download_reason": "ready_with_warnings",
                    "warning_count": 3,
                    "blocking_count": 0,
                    **contract_fields,
                }
            ]
        )

        self.assertEqual(failures, [])

    def test_structure_stage_rows_do_not_require_generated_delivery(self) -> None:
        try:
            from scripts.replay_real_sessions import replay_failures
        except ModuleNotFoundError as error:
            self.skipTest(f"script dependencies are not installed: {error.name}")

        failures = replay_failures(
            [
                {
                    "session_id": "structure-session",
                    "stage": "structure",
                    "current_stage": "structure",
                    "recommended_stage": "structure",
                    "session_http": 200,
                    "preview_http": 200,
                    "comparison_http": 404,
                    "download_http": 409,
                    "history_http": 200,
                    "tasks_http": 200,
                    "history_selected": True,
                    "download_ready": False,
                    "download_reason": "generated_docx_missing",
                    "active_task_count": 0,
                }
            ]
        )

        self.assertEqual(failures, [])

    def test_replay_failures_report_endpoint_history_and_active_task_errors(self) -> None:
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
                    "tasks_http": 500,
                    "active_task_count": 1,
                    "history_selected": False,
                    "download_ready": False,
                }
            ]
        )

        self.assertEqual(len(failures), 4)
        self.assertIn("tasks_http=500", failures[0])
        self.assertIn("history_selected=false", failures[1])
        self.assertIn("active_task_count=1", failures[2])
        self.assertIn("download_http=409", failures[3])


if __name__ == "__main__":
    unittest.main()
