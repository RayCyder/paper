from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from app.core.config import DEFAULT_TEMPLATE_DOCX
from app.services.ai_options import ai_runtime_summary
from app.services.formatter import formatter_service

router = APIRouter(prefix="/api", tags=["system"])


def _validation_summary(validation: dict[str, Any] | None) -> dict[str, Any]:
    validation = validation or {}
    return {
        "valid": bool(validation.get("valid")),
        "issue_count": int(validation.get("issue_count") or 0),
        "severity_counts": validation.get("severity_counts") or {},
    }


def build_engine_contract() -> dict[str, Any]:
    structure_contract = formatter_service.get_structure_parse_contract()
    chapter_structure_ai_contract = formatter_service.get_chapter_structure_ai_contract()
    content_structure_markdown_extension = formatter_service.get_content_structure_markdown_extension_contract()
    format_catalog = formatter_service.get_format_rule_catalog()
    rule_issue_view_structured_fields = formatter_service.get_rule_issue_view_structured_fields_contract()
    template_catalog = formatter_service.get_template_contract_catalog()
    template_readiness = formatter_service.get_template_generation_readiness_contract()
    template_post_check_metadata = formatter_service.get_template_fill_post_check_metadata_contract()
    generated_format_locator_display = (
        formatter_service.get_generated_format_locator_attribution_markdown_display_contract()
    )
    generated_format_manual_resolution_plan = formatter_service.get_generated_format_manual_resolution_plan_contract()
    ai_contract = formatter_service.get_ai_capability_contract()
    ai_rule_readiness = formatter_service.get_ai_rule_readiness_contract()
    fix_validation = formatter_service.validate_fix_definition()
    fix_catalog = formatter_service.get_fix_definition_catalog()
    fix_audit = formatter_service.audit_fix_execution()
    fix_dsl_contract = formatter_service.get_fix_dsl_execution_contract()

    format_summary = format_catalog.get("summary") or {}
    rule_issue_view_structured_fields_summary = rule_issue_view_structured_fields.get("summary") or {}
    structure_summary = structure_contract.get("summary") or {}
    paragraph_units_contract = structure_contract.get("paragraph_units") or {}
    paragraph_units_split_model = paragraph_units_contract.get("split_model") or {}
    paper_structure_tree_contract = structure_contract.get("paper_structure_tree") or {}
    paper_structure_tree_indexes = paper_structure_tree_contract.get("indexes") or {}
    paper_structure_tree_role_vocabulary = paper_structure_tree_contract.get("role_vocabulary") or {}
    validated_structure_patches = paper_structure_tree_contract.get("validated_structure_patches") or {}
    media_split_candidate_index = paper_structure_tree_indexes.get("media_split_candidates") or {}
    media_binding_split_summary = paper_structure_tree_indexes.get("media_binding_split_summary") or {}
    template_summary = template_catalog.get("summary") or {}
    template_readiness_summary = template_readiness.get("summary") or {}
    template_post_check_metadata_summary = template_post_check_metadata.get("summary") or {}
    generated_format_locator_display_summary = generated_format_locator_display.get("summary") or {}
    generated_format_manual_resolution_plan_summary = generated_format_manual_resolution_plan.get("summary") or {}
    ai_summary = ai_contract.get("summary") or {}
    chapter_structure_ai_summary = chapter_structure_ai_contract.get("summary") or {}
    content_structure_markdown_extension_summary = content_structure_markdown_extension.get("summary") or {}
    ai_rule_summary = ai_rule_readiness.get("summary") or {}
    format_validation = _validation_summary(format_catalog.get("validation"))
    fix_validation_summary = _validation_summary(fix_validation)
    fix_catalog_summary = fix_catalog.get("summary") or {}
    fix_audit_summary = fix_audit.get("summary") or {}
    fix_dsl_summary = fix_dsl_contract.get("summary") or {}

    checks = {
        "template_exists": DEFAULT_TEMPLATE_DOCX.exists(),
        "format_rules_valid": format_validation["valid"],
        "fix_definition_valid": fix_validation_summary["valid"],
        "fix_catalog_valid": bool(fix_catalog_summary.get("definition_valid")),
        "fix_execution_supported": int(fix_audit_summary.get("unsupported_count") or 0) == 0,
    }

    return {
        "status": "ok" if all(checks.values()) else "failed",
        "engine": "paper-formater",
        "checks": checks,
        "structure": {
            "definition_id": structure_contract.get("definition_id"),
            "version": structure_contract.get("version"),
            "status": structure_contract.get("status"),
            "artifact_count": structure_summary.get("artifact_count"),
            "evidence_artifact_count": structure_summary.get("evidence_artifact_count"),
            "parse_phase_count": structure_summary.get("parse_phase_count"),
            "ai_progress_phase_count": structure_summary.get("ai_progress_phase_count"),
            "review_gate_count": structure_summary.get("review_gate_count"),
            "progress_count_field_count": structure_summary.get("progress_count_field_count"),
            "artifact_phase_counts": structure_summary.get("artifact_phase_counts") or {},
            "paragraph_units": {
                "schema_version": paragraph_units_contract.get("schema_version"),
                "split_model_schema_version": paragraph_units_split_model.get("schema_version"),
                "split_model_hash": paragraph_units_contract.get("split_model_hash"),
                "checksum_algorithm": paragraph_units_contract.get("checksum_algorithm"),
                "split_boundary_source_count": structure_summary.get("paragraph_unit_split_boundary_source_count"),
                "independent_object_kind_count": structure_summary.get("paragraph_unit_independent_object_kind_count"),
                "split_forbidden_count": structure_summary.get("paragraph_unit_split_forbidden_count"),
                "summary_field": paragraph_units_split_model.get("summary_field"),
            },
            "paper_structure_tree": {
                "schema_version": paper_structure_tree_contract.get("schema_version"),
                "role_vocabulary": {
                    "schema_version": paper_structure_tree_role_vocabulary.get("schema_version"),
                    "source_artifact": paper_structure_tree_role_vocabulary.get("source_artifact"),
                    "canonical_body_role": paper_structure_tree_role_vocabulary.get("canonical_body_role"),
                    "output_role_count": len(paper_structure_tree_role_vocabulary.get("output_roles") or []),
                    "forbidden_output_role_count": len(
                        paper_structure_tree_role_vocabulary.get("forbidden_output_roles") or []
                    ),
                    "legacy_input_alias_count": len(paper_structure_tree_role_vocabulary.get("legacy_input_aliases") or []),
                    "role_vocabulary_hash": structure_summary.get("paper_structure_tree_role_vocabulary_hash"),
                    "checksum_algorithm": paper_structure_tree_contract.get("checksum_algorithm"),
                },
                "validated_structure_patches": {
                    "schema_version": validated_structure_patches.get("schema_version"),
                    "source_artifact_count": structure_summary.get("validated_structure_patch_source_artifact_count"),
                    "action_count": structure_summary.get("validated_structure_patch_action_count"),
                    "apply_policy_count": structure_summary.get("validated_structure_patch_apply_policy_count"),
                    "set_node_role_validator_count": structure_summary.get(
                        "validated_structure_patch_set_node_role_validator_count"
                    ),
                    "role_requirement_count": structure_summary.get("validated_structure_patch_role_requirement_count"),
                    "caption_binding_kind_count": structure_summary.get(
                        "validated_structure_patch_caption_binding_kind_count"
                    ),
                    "forbidden_field_count": structure_summary.get("validated_structure_patch_forbidden_field_count"),
                    "body_list_marker_required": structure_summary.get(
                        "validated_structure_patch_body_list_marker_required"
                    ),
                    "bind_caption_reclassifies_role": structure_summary.get(
                        "validated_structure_patch_bind_caption_reclassifies_role"
                    ),
                    "no_implicit_paragraph_split": structure_summary.get(
                        "validated_structure_patch_no_implicit_paragraph_split"
                    ),
                    "patch_contract_hash": structure_summary.get("validated_structure_patch_contract_hash"),
                    "checksum_algorithm": paper_structure_tree_contract.get("checksum_algorithm"),
                },
                "media_split_candidates": {
                    "schema_version": media_split_candidate_index.get("schema_version"),
                    "index_name": media_split_candidate_index.get("index_name"),
                    "source_path": media_split_candidate_index.get("source_path"),
                    "candidate_source": media_split_candidate_index.get("candidate_source"),
                    "stable_field_count": len(media_split_candidate_index.get("stable_fields") or []),
                    "forbidden_body_text_field_count": len(media_split_candidate_index.get("forbidden_body_text_fields") or []),
                    "status_value_count": len(media_split_candidate_index.get("status_values") or []),
                    "index_model_hash": structure_summary.get("media_split_candidate_index_model_hash"),
                    "checksum_algorithm": "sha256-canonical-json",
                },
                "media_binding_split_summary": {
                    "schema_version": media_binding_split_summary.get("schema_version"),
                    "index_name": media_binding_split_summary.get("index_name"),
                    "source_path": media_binding_split_summary.get("source_path"),
                    "split_source": media_binding_split_summary.get("split_source"),
                    "stable_field_count": len(media_binding_split_summary.get("stable_fields") or []),
                    "source_block_field_count": len(media_binding_split_summary.get("source_block_fields") or []),
                    "forbidden_body_text_field_count": len(media_binding_split_summary.get("forbidden_body_text_fields") or []),
                    "index_model_hash": structure_summary.get("media_binding_split_summary_model_hash"),
                    "checksum_algorithm": "sha256-canonical-json",
                },
            },
        },
        "chapter_structure_ai": {
            "definition_id": chapter_structure_ai_contract.get("definition_id"),
            "version": chapter_structure_ai_contract.get("version"),
            "status": chapter_structure_ai_contract.get("status"),
            "recommended_strategy": chapter_structure_ai_summary.get("recommended_strategy"),
            "base_signal_count": chapter_structure_ai_summary.get("base_signal_count"),
            "uncertainty_source_count": chapter_structure_ai_summary.get("uncertainty_source_count"),
            "task_type_count": chapter_structure_ai_summary.get("task_type_count"),
            "artifact_count": chapter_structure_ai_summary.get("artifact_count"),
            "blocking_issue_type_count": chapter_structure_ai_summary.get("blocking_issue_type_count"),
            "non_blocking_issue_type_count": chapter_structure_ai_summary.get("non_blocking_issue_type_count"),
            "body_boundary_schema_version": chapter_structure_ai_summary.get("schema_version"),
            "body_content_allowed": chapter_structure_ai_summary.get("body_content_allowed"),
            "body_context_policy": chapter_structure_ai_summary.get("body_context_policy"),
            "forbidden_output_field_count": chapter_structure_ai_summary.get("forbidden_output_field_count"),
            "review_task_artifact_count": chapter_structure_ai_summary.get("review_task_artifact_count"),
            "body_boundary_contract_hash": chapter_structure_ai_summary.get("body_boundary_contract_hash"),
            "checksum_algorithm": chapter_structure_ai_summary.get("checksum_algorithm"),
        },
        "content_structure_ai": {
            "markdown_extension_tags": {
                "definition_id": content_structure_markdown_extension.get("definition_id"),
                "version": content_structure_markdown_extension.get("version"),
                "status": content_structure_markdown_extension.get("status"),
                "schema_version": content_structure_markdown_extension_summary.get("schema_version"),
                "review_protocol": content_structure_markdown_extension_summary.get("review_protocol"),
                "source": content_structure_markdown_extension_summary.get("source"),
                "target_type_count": content_structure_markdown_extension_summary.get("target_type_count"),
                "role_group_count": content_structure_markdown_extension_summary.get("role_group_count"),
                "generic_markdown_role_count": content_structure_markdown_extension_summary.get(
                    "generic_markdown_role_count"
                ),
                "thesis_extension_role_count": content_structure_markdown_extension_summary.get(
                    "thesis_extension_role_count"
                ),
                "abstract_role_count": content_structure_markdown_extension_summary.get("abstract_role_count"),
                "back_matter_role_count": content_structure_markdown_extension_summary.get("back_matter_role_count"),
                "utility_role_count": content_structure_markdown_extension_summary.get("utility_role_count"),
                "body_content_return_allowed": content_structure_markdown_extension_summary.get(
                    "body_content_return_allowed"
                ),
                "contract_hash": content_structure_markdown_extension_summary.get("contract_hash"),
                "checksum_algorithm": content_structure_markdown_extension_summary.get("checksum_algorithm"),
            },
        },
        "template": {
            "exists": checks["template_exists"],
            "definition_id": template_catalog.get("definition_id"),
            "version": template_catalog.get("version"),
            "status": template_catalog.get("status"),
            "fixed_cover_field_count": template_summary.get("fixed_cover_field_count"),
            "required_signature_slot_count": template_summary.get("required_signature_slot_count"),
            "preserved_native_object_count": template_summary.get("preserved_native_object_count"),
            "construction_step_count": template_summary.get("construction_step_count"),
            "fill_lane_counts": template_summary.get("fill_lane_counts") or {},
            "gate_policy_counts": template_summary.get("gate_policy_counts") or {},
            "required_generation_input_count": template_summary.get("required_generation_input_count"),
            "fill_object_count": template_summary.get("fill_object_count"),
            "output_artifact_count": template_summary.get("output_artifact_count"),
            "delivery_gate_count": template_summary.get("delivery_gate_count"),
            "preview_download_boundary_count": template_summary.get("preview_download_boundary_count"),
            "ai_repair_boundary_count": template_summary.get("ai_repair_boundary_count"),
        },
        "template_generation_readiness": {
            "definition_id": template_readiness.get("definition_id"),
            "version": template_readiness.get("version"),
            "status": template_readiness.get("status"),
            "required_generation_input_count": template_readiness_summary.get("required_generation_input_count"),
            "structure_confirmation_input_count": template_readiness_summary.get("structure_confirmation_input_count"),
            "approved_fix_overlay_input_count": template_readiness_summary.get("approved_fix_overlay_input_count"),
            "deterministic_fill_lane_count": template_readiness_summary.get("deterministic_fill_lane_count"),
            "ai_user_approval_fill_lane_count": template_readiness_summary.get("ai_user_approval_fill_lane_count"),
            "post_generation_check_count": template_readiness_summary.get("post_generation_check_count"),
            "delivery_gate_count": template_readiness_summary.get("delivery_gate_count"),
            "preview_download_boundary_count": template_readiness_summary.get("preview_download_boundary_count"),
            "ai_repair_boundary_count": template_readiness_summary.get("ai_repair_boundary_count"),
            "fill_lane_counts": template_readiness_summary.get("fill_lane_counts") or {},
            "readiness_gates": template_readiness.get("readiness_gates") or {},
            "post_generation_checks": template_readiness.get("post_generation_checks") or [],
            "preview_download_boundaries": template_readiness.get("preview_download_boundaries") or [],
            "ai_repair_boundaries": template_readiness.get("ai_repair_boundaries") or [],
            "post_check_metadata": {
                "definition_id": template_post_check_metadata.get("definition_id"),
                "version": template_post_check_metadata.get("version"),
                "status": template_post_check_metadata.get("status"),
                "schema_version": template_post_check_metadata_summary.get("schema_version"),
                "source": template_post_check_metadata_summary.get("source"),
                "json_output_count": template_post_check_metadata_summary.get("json_output_count"),
                "status_value_count": template_post_check_metadata_summary.get("status_value_count"),
                "required_field_count": template_post_check_metadata_summary.get("required_field_count"),
                "list_field_count": template_post_check_metadata_summary.get("list_field_count"),
                "rule_check_id_count": template_post_check_metadata_summary.get("rule_check_id_count"),
                "audit_check_id_count": template_post_check_metadata_summary.get("audit_check_id_count"),
                "body_content_allowed": template_post_check_metadata_summary.get("body_content_allowed"),
                "metadata_contract_hash": template_post_check_metadata_summary.get("metadata_contract_hash"),
                "checksum_algorithm": template_post_check_metadata_summary.get("checksum_algorithm"),
            },
        },
        "generated_format": {
            "locator_attribution_markdown_display": {
                "definition_id": generated_format_locator_display.get("definition_id"),
                "version": generated_format_locator_display.get("version"),
                "status": generated_format_locator_display.get("status"),
                "schema_version": generated_format_locator_display_summary.get("schema_version"),
                "source": generated_format_locator_display_summary.get("source"),
                "markdown_output_count": generated_format_locator_display_summary.get("markdown_output_count"),
                "boundary_fact_id_max_visible": generated_format_locator_display_summary.get(
                    "boundary_fact_id_max_visible"
                ),
                "overflow_indicator": generated_format_locator_display_summary.get("overflow_indicator"),
                "raw_json_field": generated_format_locator_display_summary.get("raw_json_field"),
                "display_contract_hash": generated_format_locator_display_summary.get("display_contract_hash"),
                "checksum_algorithm": generated_format_locator_display_summary.get("checksum_algorithm"),
            },
            "manual_resolution_plan": {
                "definition_id": generated_format_manual_resolution_plan.get("definition_id"),
                "version": generated_format_manual_resolution_plan.get("version"),
                "status": generated_format_manual_resolution_plan.get("status"),
                "schema_version": generated_format_manual_resolution_plan_summary.get("schema_version"),
                "source": generated_format_manual_resolution_plan_summary.get("source"),
                "json_output_count": generated_format_manual_resolution_plan_summary.get("json_output_count"),
                "markdown_output_count": generated_format_manual_resolution_plan_summary.get("markdown_output_count"),
                "status_value_count": generated_format_manual_resolution_plan_summary.get("status_value_count"),
                "group_field_count": generated_format_manual_resolution_plan_summary.get("group_field_count"),
                "required_group_field_count": generated_format_manual_resolution_plan_summary.get(
                    "required_group_field_count"
                ),
                "list_field_count": generated_format_manual_resolution_plan_summary.get("list_field_count"),
                "post_check_source": generated_format_manual_resolution_plan_summary.get("post_check_source"),
                "plan_contract_hash": generated_format_manual_resolution_plan_summary.get("plan_contract_hash"),
                "checksum_algorithm": generated_format_manual_resolution_plan_summary.get("checksum_algorithm"),
            },
        },
        "format_rules": {
            "definition_id": format_catalog.get("definition_id"),
            "version": format_catalog.get("version"),
            "rule_count": format_summary.get("rule_count") or format_catalog.get("rule_count"),
            "validation": format_validation,
            "category_counts": format_summary.get("category_counts") or {},
            "engine_counts": format_summary.get("engine_counts") or {},
            "ai_usage_counts": format_summary.get("ai_usage_counts") or {},
            "analysis_lane_counts": format_summary.get("analysis_lane_counts") or {},
            "fix_intent_lane_counts": format_summary.get("fix_intent_lane_counts") or {},
            "post_check_policy_counts": format_summary.get("post_check_policy_counts") or {},
            "rule_issue_view_structured_fields": {
                "definition_id": rule_issue_view_structured_fields.get("definition_id"),
                "version": rule_issue_view_structured_fields.get("version"),
                "status": rule_issue_view_structured_fields.get("status"),
                "schema_version": rule_issue_view_structured_fields_summary.get("schema_version"),
                "source": rule_issue_view_structured_fields_summary.get("source"),
                "issue_view_schema": rule_issue_view_structured_fields_summary.get("issue_view_schema"),
                "structured_field_count": rule_issue_view_structured_fields_summary.get("structured_field_count"),
                "required_display_field_count": rule_issue_view_structured_fields_summary.get(
                    "required_display_field_count"
                ),
                "detail_priority_count": rule_issue_view_structured_fields_summary.get("detail_priority_count"),
                "seed_rule_id_count": rule_issue_view_structured_fields_summary.get("seed_rule_id_count"),
                "string_parsing_allowed": rule_issue_view_structured_fields_summary.get("string_parsing_allowed"),
                "contract_hash": rule_issue_view_structured_fields_summary.get("contract_hash"),
                "checksum_algorithm": rule_issue_view_structured_fields_summary.get("checksum_algorithm"),
            },
        },
        "ai_capability": {
            "definition_id": ai_contract.get("definition_id"),
            "version": ai_contract.get("version"),
            "status": ai_contract.get("status"),
            "structure_lane_count": ai_summary.get("structure_lane_count"),
            "format_rule_count": ai_summary.get("format_rule_count"),
            "ai_rule_count": ai_summary.get("ai_rule_count"),
            "ai_primary_rule_count": ai_summary.get("ai_primary_rule_count"),
            "ai_template_fill_lane_count": ai_summary.get("ai_template_fill_lane_count"),
            "analysis_lane_counts": ai_summary.get("analysis_lane_counts") or {},
            "ai_usage_counts": ai_summary.get("ai_usage_counts") or {},
            "readiness_counts": ai_summary.get("readiness_counts") or {},
            "template_fill_lane_counts": ai_summary.get("template_fill_lane_counts") or {},
        },
        "ai_rule_readiness": {
            "definition_id": ai_rule_readiness.get("definition_id"),
            "version": ai_rule_readiness.get("version"),
            "status": ai_rule_readiness.get("status"),
            "rule_count": ai_rule_summary.get("rule_count"),
            "engine_counts": ai_rule_summary.get("engine_counts") or {},
            "ai_usage_counts": ai_rule_summary.get("ai_usage_counts") or {},
            "readiness_counts": ai_rule_summary.get("readiness_counts") or {},
            "issue_counts": ai_rule_summary.get("issue_counts") or {},
            "warning_counts": ai_rule_summary.get("warning_counts") or {},
            "gates": ai_rule_readiness.get("gates") or {},
        },
        "fix_definition": {
            "definition_id": fix_validation.get("definition_id"),
            "version": fix_validation.get("version"),
            "rule_count": fix_validation.get("rule_count"),
            "validation": fix_validation_summary,
            "operation_type_counts": fix_validation.get("operation_type_counts") or {},
        },
        "fix_catalog": {
            "definition_valid": bool(fix_catalog_summary.get("definition_valid")),
            "rule_count": fix_catalog_summary.get("rule_count"),
            "deterministic_count": fix_catalog_summary.get("deterministic_count"),
            "ai_fix_candidate_count": fix_catalog_summary.get("ai_fix_candidate_count"),
            "human_approval_required_count": fix_catalog_summary.get("human_approval_required_count"),
            "risk_counts": fix_catalog_summary.get("risk_counts") or {},
        },
        "fix_execution": {
            "definition_valid": bool(fix_audit_summary.get("definition_valid")),
            "supported_count": fix_audit_summary.get("supported_count"),
            "unsupported_count": fix_audit_summary.get("unsupported_count"),
            "execution_lane_counts": fix_audit_summary.get("execution_lane_counts") or {},
        },
        "fix_dsl_contract": {
            "definition_id": fix_dsl_contract.get("definition_id"),
            "version": fix_dsl_contract.get("version"),
            "status": fix_dsl_contract.get("status"),
            "rule_count": fix_dsl_summary.get("rule_count"),
            "auto_apply_after_preview_count": fix_dsl_summary.get("auto_apply_after_preview_count"),
            "ai_approval_required_count": fix_dsl_summary.get("ai_approval_required_count"),
            "human_approval_required_count": fix_dsl_summary.get("human_approval_required_count"),
            "approval_policy_counts": fix_dsl_summary.get("approval_policy_counts") or {},
            "post_check_counts": fix_dsl_summary.get("post_check_counts") or {},
            "execution_lane_counts": fix_dsl_summary.get("execution_lane_counts") or {},
            "approval_gates": fix_dsl_contract.get("approval_gates") or {},
        },
    }


@router.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "engine": "paper-formater",
        "template_exists": DEFAULT_TEMPLATE_DOCX.exists(),
        "ai": ai_runtime_summary(),
    }


@router.get("/engine-contract")
def get_engine_contract() -> dict[str, Any]:
    return build_engine_contract()


@router.get("/fix-definition/validation")
def get_fix_definition_validation() -> dict[str, Any]:
    return formatter_service.validate_fix_definition()


@router.get("/fix-definition/catalog")
def get_fix_definition_catalog() -> dict[str, Any]:
    return formatter_service.get_fix_definition_catalog()


@router.get("/fix-definition/execution-audit")
def get_fix_definition_execution_audit() -> dict[str, Any]:
    return formatter_service.audit_fix_execution()
