import json
import importlib
import unittest
from unittest.mock import patch


class BackendEngineContractTests(unittest.TestCase):
    def test_ai_options_support_dashscope_provider_env(self) -> None:
        try:
            from app.core import config
            from app.services import ai_options
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        with patch.dict(
            "os.environ",
            {
                "PAPER_WEB_AI_PROVIDERS": "dashscope-api",
                "DASHSCOPE_API_KEY": "dashscope-env-key",
                "PAPER_WEB_DASHSCOPE_API_KEY": "paper-web-key",
                "PAPER_WEB_DASHSCOPE_THINKING_TYPE": "disabled",
            },
        ):
            importlib.reload(config)
            reloaded_ai_options = importlib.reload(ai_options)
            options = reloaded_ai_options.default_ai_options()
            summary = reloaded_ai_options.ai_runtime_summary()

        importlib.reload(config)
        importlib.reload(ai_options)

        self.assertEqual(options.providers, ("dashscope-api",))
        self.assertEqual(options.dashscope_api_key, "paper-web-key")
        self.assertEqual(options.dashscope_base_url, "https://dashscope.aliyuncs.com/compatible-mode/v1")
        self.assertEqual(options.dashscope_model, "deepseek-v4-flash")
        self.assertEqual(options.dashscope_thinking_type, "disabled")
        self.assertEqual(summary["providers"], ["dashscope-api"])
        self.assertEqual(summary["dashscope_base_url"], "https://dashscope.aliyuncs.com/compatible-mode/v1")
        self.assertEqual(summary["dashscope_model"], "deepseek-v4-flash")
        self.assertEqual(summary["dashscope_thinking_type"], "disabled")
        self.assertTrue(summary["dashscope_api_key_configured"])
        self.assertNotIn("dashscope_api_key", summary)

    def test_health_reports_default_dashscope_flash_model(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.main import app
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        client = TestClient(app)
        response = client.get("/api/health")
        self.assertEqual(response.status_code, 200, response.text)

        payload = response.json()
        self.assertEqual(payload["ai"]["providers"], ["dashscope-api"])
        self.assertEqual(payload["ai"]["deepseek_model"], "deepseek-v4-flash")
        self.assertEqual(payload["ai"]["deepseek_thinking_type"], "disabled")
        self.assertEqual(payload["ai"]["dashscope_model"], "deepseek-v4-flash")
        self.assertEqual(payload["ai"]["dashscope_thinking_type"], "disabled")
        self.assertEqual(payload["ai"]["dashscope_base_url"], "https://dashscope.aliyuncs.com/compatible-mode/v1")
        self.assertNotIn("deepseek_api_key", payload["ai"])
        self.assertNotIn("dashscope_api_key", payload["ai"])

    def test_engine_contract_endpoint_returns_summary_only(self) -> None:
        try:
            from fastapi.testclient import TestClient

            from app.main import app
            from app.services.formatter import formatter_service
        except ModuleNotFoundError as error:
            self.skipTest(f"FastAPI test dependencies are not installed: {error.name}")

        client = TestClient(app)
        response = client.get("/api/engine-contract")
        self.assertEqual(response.status_code, 200, response.text)

        payload = response.json()
        self.assertEqual(payload["engine"], "paper-formater")
        self.assertEqual(payload["status"], "ok")
        self.assertTrue(payload["checks"]["template_exists"])
        self.assertTrue(payload["checks"]["format_rules_valid"])
        self.assertTrue(payload["checks"]["fix_definition_valid"])
        self.assertTrue(payload["checks"]["fix_catalog_valid"])
        self.assertTrue(payload["checks"]["fix_execution_supported"])

        self.assertEqual(payload["structure"]["definition_id"], "structure-parse-contract")
        self.assertEqual(payload["structure"]["status"], "ready")
        self.assertGreaterEqual(payload["structure"]["artifact_count"], 5)
        self.assertEqual(payload["structure"]["artifact_count"], payload["structure"]["evidence_artifact_count"])
        self.assertGreaterEqual(payload["structure"]["parse_phase_count"], 7)
        self.assertEqual(payload["structure"]["ai_progress_phase_count"], 2)
        self.assertGreaterEqual(payload["structure"]["review_gate_count"], 3)
        self.assertGreaterEqual(payload["structure"]["progress_count_field_count"], 6)
        self.assertEqual(payload["structure"]["artifact_phase_counts"]["natural_paragraph_projection"], 1)
        self.assertNotIn("content_role_mapping", payload["structure"]["artifact_phase_counts"])
        self.assertEqual(payload["structure"]["paragraph_units"]["schema_version"], "paragraph-units.v3")
        self.assertEqual(payload["structure"]["paragraph_units"]["split_model_schema_version"], "paragraph-unit-split.v1")
        self.assertRegex(payload["structure"]["paragraph_units"]["split_model_hash"], r"^sha256:[0-9a-f]{64}$")
        self.assertEqual(payload["structure"]["paragraph_units"]["checksum_algorithm"], "sha256-canonical-json")
        self.assertEqual(payload["structure"]["paragraph_units"]["split_boundary_source_count"], 2)
        self.assertEqual(payload["structure"]["paragraph_units"]["independent_object_kind_count"], 5)
        self.assertEqual(payload["structure"]["paragraph_units"]["split_forbidden_count"], 3)
        self.assertEqual(payload["structure"]["paragraph_units"]["summary_field"], "summary.split_media_unit_count")
        media_candidates = payload["structure"]["paper_structure_tree"]["media_split_candidates"]
        self.assertEqual(media_candidates["schema_version"], "media-split-candidate-index.v1")
        self.assertEqual(media_candidates["index_name"], "media_split_candidates")
        self.assertEqual(media_candidates["source_path"], "paper_structure_tree.indexes.media_split_candidates")
        self.assertEqual(media_candidates["candidate_source"], "paragraph_units.media_split_candidates")
        self.assertEqual(media_candidates["stable_field_count"], 13)
        self.assertEqual(media_candidates["forbidden_body_text_field_count"], 4)
        self.assertEqual(media_candidates["status_value_count"], 2)
        self.assertRegex(media_candidates["index_model_hash"], r"^sha256:[0-9a-f]{64}$")
        self.assertEqual(media_candidates["checksum_algorithm"], "sha256-canonical-json")
        media_binding_split = payload["structure"]["paper_structure_tree"]["media_binding_split_summary"]
        self.assertEqual(media_binding_split["schema_version"], "media-binding-split-summary.v1")
        self.assertEqual(media_binding_split["index_name"], "media_bindings")
        self.assertEqual(media_binding_split["source_path"], "paper_structure_tree.indexes.media_bindings")
        self.assertEqual(media_binding_split["split_source"], "paragraph_units.media_atoms")
        self.assertEqual(media_binding_split["stable_field_count"], 9)
        self.assertEqual(media_binding_split["source_block_field_count"], 1)
        self.assertEqual(media_binding_split["forbidden_body_text_field_count"], 4)
        self.assertRegex(media_binding_split["index_model_hash"], r"^sha256:[0-9a-f]{64}$")
        self.assertEqual(media_binding_split["checksum_algorithm"], "sha256-canonical-json")
        role_vocabulary = payload["structure"]["paper_structure_tree"]["role_vocabulary"]
        self.assertEqual(role_vocabulary["schema_version"], "paper-structure-tree-role-vocabulary.v1")
        self.assertEqual(role_vocabulary["source_artifact"], "paper-structure-tree.json")
        self.assertEqual(role_vocabulary["canonical_body_role"], "body")
        self.assertGreaterEqual(role_vocabulary["output_role_count"], 1)
        self.assertGreaterEqual(role_vocabulary["forbidden_output_role_count"], 1)
        self.assertGreaterEqual(role_vocabulary["legacy_input_alias_count"], 1)
        self.assertRegex(role_vocabulary["role_vocabulary_hash"], r"^sha256:[0-9a-f]{64}$")
        self.assertEqual(role_vocabulary["checksum_algorithm"], "sha256-canonical-json")
        engine_structure_contract = formatter_service.get_structure_parse_contract()
        self.assertEqual(
            role_vocabulary["role_vocabulary_hash"],
            engine_structure_contract["summary"]["paper_structure_tree_role_vocabulary_hash"],
        )
        validated_structure_patches = payload["structure"]["paper_structure_tree"]["validated_structure_patches"]
        self.assertEqual(validated_structure_patches["schema_version"], "validated-structure-patches.v1")
        self.assertEqual(validated_structure_patches["source_artifact_count"], 3)
        self.assertEqual(validated_structure_patches["action_count"], 2)
        self.assertEqual(validated_structure_patches["apply_policy_count"], 2)
        self.assertGreaterEqual(validated_structure_patches["set_node_role_validator_count"], 4)
        self.assertEqual(validated_structure_patches["role_requirement_count"], 5)
        self.assertEqual(validated_structure_patches["caption_binding_kind_count"], 3)
        self.assertEqual(validated_structure_patches["forbidden_field_count"], 6)
        self.assertEqual(validated_structure_patches["body_list_marker_required"], True)
        self.assertEqual(validated_structure_patches["bind_caption_reclassifies_role"], False)
        self.assertEqual(validated_structure_patches["no_implicit_paragraph_split"], True)
        self.assertRegex(validated_structure_patches["patch_contract_hash"], r"^sha256:[0-9a-f]{64}$")
        self.assertEqual(validated_structure_patches["checksum_algorithm"], "sha256-canonical-json")
        self.assertEqual(
            validated_structure_patches["patch_contract_hash"],
            engine_structure_contract["summary"]["validated_structure_patch_contract_hash"],
        )

        self.assertGreaterEqual(payload["format_rules"]["rule_count"], 1)
        self.assertEqual(payload["format_rules"]["validation"]["issue_count"], 0)
        self.assertEqual(payload["template"]["definition_id"], "template-fill-contract")
        self.assertGreaterEqual(payload["template"]["fixed_cover_field_count"], 1)
        self.assertEqual(payload["template"]["gate_policy_counts"]["requires_confirmed_structure"], 1)
        self.assertEqual(payload["template"]["gate_policy_counts"]["requires_approved_fixes"], 1)
        self.assertEqual(payload["template"]["gate_policy_counts"]["requires_generated_rule_compare"], 1)
        self.assertGreater(payload["template"]["fill_lane_counts"]["deterministic_body_block_fill"], 0)
        self.assertGreater(payload["template"]["fill_lane_counts"]["ai_content_repair_requires_user_approval"], 0)
        self.assertEqual(payload["template"]["required_generation_input_count"], 2)
        self.assertGreaterEqual(payload["template"]["fill_object_count"], 6)
        self.assertGreaterEqual(payload["template"]["output_artifact_count"], 5)
        self.assertGreaterEqual(payload["template"]["delivery_gate_count"], 3)
        self.assertGreaterEqual(payload["template"]["preview_download_boundary_count"], 3)
        self.assertGreaterEqual(payload["template"]["ai_repair_boundary_count"], 4)
        self.assertEqual(payload["template_generation_readiness"]["definition_id"], "template-generation-readiness-contract")
        self.assertEqual(payload["template_generation_readiness"]["status"], "ready")
        self.assertEqual(payload["template_generation_readiness"]["required_generation_input_count"], 2)
        self.assertEqual(payload["template_generation_readiness"]["structure_confirmation_input_count"], 2)
        self.assertEqual(payload["template_generation_readiness"]["approved_fix_overlay_input_count"], 1)
        self.assertGreater(payload["template_generation_readiness"]["deterministic_fill_lane_count"], 0)
        self.assertGreater(payload["template_generation_readiness"]["ai_user_approval_fill_lane_count"], 0)
        self.assertGreaterEqual(payload["template_generation_readiness"]["post_generation_check_count"], 3)
        self.assertIn("structure_confirmation", payload["template_generation_readiness"]["readiness_gates"])
        self.assertIn("fix_approval", payload["template_generation_readiness"]["readiness_gates"])
        self.assertIn("compare_generated_format", payload["template_generation_readiness"]["post_generation_checks"])
        self.assertIn(
            "generation_engine_never_calls_ai_directly",
            payload["template_generation_readiness"]["ai_repair_boundaries"],
        )
        post_check_metadata = payload["template_generation_readiness"]["post_check_metadata"]
        self.assertEqual(
            post_check_metadata["definition_id"],
            "template-fill-post-check-metadata-contract",
        )
        self.assertEqual(post_check_metadata["schema_version"], "template-fill-post-check-metadata.v1")
        self.assertEqual(
            post_check_metadata["source"],
            "filled-template-draft.figure_caption_numbering_normalization.post_check_plan",
        )
        self.assertGreaterEqual(post_check_metadata["rule_check_id_count"], 2)
        self.assertEqual(post_check_metadata["audit_check_id_count"], 1)
        self.assertEqual(post_check_metadata["body_content_allowed"], False)
        self.assertRegex(post_check_metadata["metadata_contract_hash"], r"^sha256:[0-9a-f]{64}$")
        engine_post_check_metadata = formatter_service.get_template_fill_post_check_metadata_contract()
        self.assertEqual(
            post_check_metadata["metadata_contract_hash"],
            engine_post_check_metadata["summary"]["metadata_contract_hash"],
        )
        locator_markdown_display = payload["generated_format"]["locator_attribution_markdown_display"]
        self.assertEqual(
            locator_markdown_display["definition_id"],
            "generated-format-locator-attribution-markdown-display-contract",
        )
        self.assertEqual(locator_markdown_display["version"], "locator-attribution-markdown-display.v1")
        self.assertEqual(locator_markdown_display["status"], "ready")
        self.assertEqual(
            locator_markdown_display["schema_version"],
            "locator-attribution-markdown-display.v1",
        )
        self.assertEqual(locator_markdown_display["source"], "locator_attribution.boundary_fact_ids")
        self.assertEqual(locator_markdown_display["markdown_output_count"], 1)
        self.assertEqual(locator_markdown_display["boundary_fact_id_max_visible"], 3)
        self.assertEqual(locator_markdown_display["overflow_indicator"], "前 {visible}/{total}")
        self.assertEqual(
            locator_markdown_display["raw_json_field"],
            "locator_attribution.boundary_fact_ids",
        )
        self.assertRegex(locator_markdown_display["display_contract_hash"], r"^sha256:[0-9a-f]{64}$")
        self.assertEqual(locator_markdown_display["checksum_algorithm"], "sha256-canonical-json")
        engine_locator_display = formatter_service.get_generated_format_locator_attribution_markdown_display_contract()
        self.assertEqual(
            locator_markdown_display["display_contract_hash"],
            engine_locator_display["summary"]["display_contract_hash"],
        )
        manual_resolution_plan = payload["generated_format"]["manual_resolution_plan"]
        self.assertEqual(
            manual_resolution_plan["definition_id"],
            "generated-format-manual-resolution-plan-contract",
        )
        self.assertEqual(manual_resolution_plan["version"], "generated-manual-resolution-plan.v1")
        self.assertEqual(manual_resolution_plan["status"], "ready")
        self.assertEqual(manual_resolution_plan["schema_version"], "generated-manual-resolution-plan.v1")
        self.assertEqual(manual_resolution_plan["source"], "remaining_action_queue.manual_resolution")
        self.assertEqual(manual_resolution_plan["json_output_count"], 2)
        self.assertEqual(manual_resolution_plan["markdown_output_count"], 1)
        self.assertEqual(manual_resolution_plan["status_value_count"], 2)
        self.assertEqual(manual_resolution_plan["group_field_count"], 10)
        self.assertEqual(manual_resolution_plan["required_group_field_count"], 4)
        self.assertEqual(manual_resolution_plan["list_field_count"], 5)
        self.assertEqual(
            manual_resolution_plan["post_check_source"],
            "remaining_action_queue[].manual_resolution.post_checks",
        )
        self.assertRegex(manual_resolution_plan["plan_contract_hash"], r"^sha256:[0-9a-f]{64}$")
        self.assertEqual(manual_resolution_plan["checksum_algorithm"], "sha256-canonical-json")
        engine_manual_resolution_plan = formatter_service.get_generated_format_manual_resolution_plan_contract()
        self.assertEqual(
            manual_resolution_plan["group_field_count"],
            engine_manual_resolution_plan["summary"]["group_field_count"],
        )
        self.assertEqual(
            manual_resolution_plan["list_field_count"],
            engine_manual_resolution_plan["summary"]["list_field_count"],
        )
        self.assertEqual(
            manual_resolution_plan["plan_contract_hash"],
            engine_manual_resolution_plan["summary"]["plan_contract_hash"],
        )
        self.assertGreaterEqual(payload["fix_definition"]["rule_count"], 1)
        self.assertEqual(payload["fix_definition"]["validation"]["issue_count"], 0)
        self.assertEqual(payload["fix_execution"]["unsupported_count"], 0)
        self.assertEqual(payload["fix_dsl_contract"]["definition_id"], "fix-dsl-execution-contract")
        self.assertEqual(payload["fix_dsl_contract"]["status"], "ready")
        self.assertGreater(payload["fix_dsl_contract"]["auto_apply_after_preview_count"], 0)
        self.assertGreater(payload["fix_dsl_contract"]["ai_approval_required_count"], 0)
        self.assertEqual(payload["fix_dsl_contract"]["post_check_counts"]["missing_post_checks"], 0)
        self.assertIn("ai_suggestion_approval", payload["fix_dsl_contract"]["approval_gates"])
        self.assertGreater(payload["format_rules"]["analysis_lane_counts"]["deterministic_rule_check"], 0)
        self.assertGreater(payload["format_rules"]["analysis_lane_counts"]["ai_primary_judgement"], 0)
        self.assertGreater(payload["format_rules"]["fix_intent_lane_counts"]["ai_fix_requires_user_approval"], 0)
        self.assertGreater(payload["format_rules"]["post_check_policy_counts"]["has_post_checks"], 0)
        self.assertEqual(payload["ai_capability"]["definition_id"], "ai-capability-contract")
        self.assertEqual(payload["ai_capability"]["status"], "ready")
        self.assertEqual(payload["ai_capability"]["structure_lane_count"], 3)
        self.assertGreater(payload["ai_capability"]["ai_rule_count"], 0)
        self.assertGreater(payload["ai_capability"]["ai_primary_rule_count"], 0)
        self.assertGreater(payload["ai_capability"]["ai_template_fill_lane_count"], 0)
        self.assertGreater(payload["ai_capability"]["analysis_lane_counts"]["deterministic_rule_check"], 0)
        self.assertGreater(payload["ai_capability"]["analysis_lane_counts"]["ai_primary_judgement"], 0)
        self.assertEqual(payload["ai_rule_readiness"]["definition_id"], "ai-rule-readiness-contract")
        self.assertIn(payload["ai_rule_readiness"]["status"], {"ready", "ready_with_warnings"})
        self.assertGreater(payload["ai_rule_readiness"]["rule_count"], 0)
        self.assertGreater(payload["ai_rule_readiness"]["engine_counts"]["deterministic"], 0)
        self.assertGreater(payload["ai_rule_readiness"]["engine_counts"]["ai_primary"], 0)
        self.assertIn("ai_primary", payload["ai_rule_readiness"]["gates"])
        self.assertIn("block delivery", payload["ai_rule_readiness"]["gates"]["ai_primary"])
        issue_view_structured_fields = payload["format_rules"]["rule_issue_view_structured_fields"]
        self.assertEqual(
            issue_view_structured_fields["definition_id"],
            "rule-issue-view-structured-fields-contract",
        )
        self.assertEqual(
            issue_view_structured_fields["schema_version"],
            "rule-issue-view-structured-fields.v1",
        )
        self.assertEqual(
            issue_view_structured_fields["source"],
            "format-check-report.rule_results[].failure_details",
        )
        self.assertEqual(issue_view_structured_fields["issue_view_schema"], "paper_formater.rule_issue_view.v1")
        self.assertGreaterEqual(issue_view_structured_fields["structured_field_count"], 10)
        self.assertGreaterEqual(issue_view_structured_fields["required_display_field_count"], 3)
        self.assertGreaterEqual(issue_view_structured_fields["detail_priority_count"], 5)
        self.assertGreaterEqual(issue_view_structured_fields["seed_rule_id_count"], 3)
        self.assertEqual(issue_view_structured_fields["string_parsing_allowed"], False)
        self.assertRegex(issue_view_structured_fields["contract_hash"], r"^sha256:[0-9a-f]{64}$")
        self.assertEqual(issue_view_structured_fields["checksum_algorithm"], "sha256-canonical-json")
        engine_issue_view_contract = formatter_service.get_rule_issue_view_structured_fields_contract()
        self.assertEqual(
            issue_view_structured_fields["contract_hash"],
            engine_issue_view_contract["summary"]["contract_hash"],
        )

        chapter_structure_ai = payload["chapter_structure_ai"]
        self.assertEqual(chapter_structure_ai["definition_id"], "chapter-structure-ai-contract")
        self.assertEqual(chapter_structure_ai["body_boundary_schema_version"], "chapter-structure-ai-body-boundary.v1")
        self.assertEqual(chapter_structure_ai["body_content_allowed"], False)
        self.assertEqual(chapter_structure_ai["body_context_policy"], "local_context_only_no_full_document_body_text")
        self.assertGreaterEqual(chapter_structure_ai["forbidden_output_field_count"], 10)
        self.assertEqual(chapter_structure_ai["review_task_artifact_count"], 2)
        self.assertRegex(chapter_structure_ai["body_boundary_contract_hash"], r"^sha256:[0-9a-f]{64}$")
        self.assertEqual(chapter_structure_ai["checksum_algorithm"], "sha256-canonical-json")
        engine_chapter_contract = formatter_service.get_chapter_structure_ai_contract()
        self.assertEqual(
            chapter_structure_ai["body_boundary_contract_hash"],
            engine_chapter_contract["summary"]["body_boundary_contract_hash"],
        )
        content_structure_tags = payload["content_structure_ai"]["markdown_extension_tags"]
        self.assertEqual(
            content_structure_tags["definition_id"],
            "content-structure-markdown-extension-tags-contract",
        )
        self.assertEqual(
            content_structure_tags["schema_version"],
            "content-structure-markdown-extension-tags.v1",
        )
        self.assertEqual(content_structure_tags["review_protocol"], "chapter_content_node_role_review_v3")
        self.assertEqual(
            content_structure_tags["source"],
            "chapter-content-ai-review.payload.source_content.source_markdown",
        )
        engine_content_structure = formatter_service.get_content_structure_markdown_extension_contract()
        self.assertEqual(
            content_structure_tags["generic_markdown_role_count"],
            engine_content_structure["summary"]["generic_markdown_role_count"],
        )
        self.assertEqual(
            content_structure_tags["thesis_extension_role_count"],
            engine_content_structure["summary"]["thesis_extension_role_count"],
        )
        self.assertEqual(content_structure_tags["body_content_return_allowed"], False)
        self.assertRegex(content_structure_tags["contract_hash"], r"^sha256:[0-9a-f]{64}$")
        self.assertEqual(content_structure_tags["checksum_algorithm"], "sha256-canonical-json")
        self.assertEqual(
            content_structure_tags["contract_hash"],
            engine_content_structure["summary"]["contract_hash"],
        )

        serialized = json.dumps(payload, ensure_ascii=False)
        self.assertNotIn("/Volumes/", serialized)
        self.assertNotIn("raw-facts.json", serialized)
        self.assertNotIn("docs/format-rule-definition", serialized)
        self.assertNotIn("docs/fix-rule-definition", serialized)


if __name__ == "__main__":
    unittest.main()
