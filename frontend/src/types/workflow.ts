export type Stage =
  | "upload"
  | "structure"
  | "rules"
  | "ruleCatalog"
  | "ruleDetail"
  | "ai"
  | "aiRepair"
  | "fixes"
  | "marks"
  | "generate"
  | "download";

export type WorkflowStageState = {
  current_stage?: "structure" | "rules" | "fixes";
  recommended_stage?: "structure" | "rules" | "fixes";
  allowed_stages?: Array<"structure" | "rules" | "fixes">;
  aliases?: Partial<Record<Stage, "structure" | "rules" | "fixes">>;
  gates?: Record<string, { status?: string; ready?: boolean; blockers?: string[]; summary?: Record<string, unknown> }>;
  blockers?: Partial<Record<"structure" | "rules" | "fixes", string[]>>;
  facts?: {
    status?: string;
    parse_ready?: boolean;
    structure_ready?: boolean;
    rules_ready?: boolean;
    fixes_ready?: boolean;
    structure_issue_count?: number;
  };
  artifacts?: Record<string, unknown>;
};

export type DocumentRecord = {
  document_id: string;
  filename: string;
  sha256: string;
  share_token?: string;
};

export type DocumentHistoryItem = DocumentRecord & {
  last_session_id?: string;
  last_stage?: Stage;
  uploaded_at?: string;
  last_opened_at?: string;
  latest_status?: string;
  session_count?: number;
  unavailable?: boolean;
};

export type SessionState = {
  session_id: string;
  status?: string;
  document_id?: string;
  token_usage_summary?: TokenUsageSummary;
  workflow_stage_state?: WorkflowStageState;
  structure_ai_review_regex_summary?: {
    review_count?: number;
    matched_block_count?: number;
    hint_counts?: Record<string, number>;
    suggested_role_counts?: Record<string, number>;
  };
  structure_ai_review_gate?: {
    status?: string;
    gate_status?: string;
    summary?: {
      issue_count?: number;
      resolved_issue_count?: number;
      [key: string]: unknown;
    };
    issues?: Array<Record<string, unknown>>;
  };
  structure_confirmation?: StructureAcceptancePayload;
  structure_application?: StructureApplicationPayload;
  structure_ai_reviews?: Record<string, StructureAiReviewPayload>;
  structure_display_override?: Record<string, unknown>;
  parse?: Record<string, unknown> | null;
  rules?: Record<string, unknown> | null;
  generation?: Record<string, unknown>;
  validation?: Record<string, unknown>;
  generated_rule_comparison?: GeneratedRuleComparisonPayload;
  manual_resolution_followup?: ManualResolutionFollowupPayload;
  fix_post_check_plan?: FixPostCheckPlanPayload;
};

export type SessionHistoryItem = {
  session_id: string;
  parse_run_id?: string;
  document_id?: string;
  status?: string;
  student?: string;
  created_at?: string;
  updated_at?: string;
  has_structure?: boolean;
  has_rule_report?: boolean;
  has_fix_queue?: boolean;
  has_generation?: boolean;
  has_preview?: boolean;
  has_structure_ai_reviews?: boolean;
  structure_ai_review_regex_matched_block_count?: number;
};

export type DocumentSessionsPayload = {
  document: DocumentRecord;
  sessions: Array<SessionHistoryItem>;
  selected_session_id?: string;
};

export type TokenUsageSummary = {
  task_count?: number;
  token_task_count?: number;
  record_count?: number;
  provider_usage_count?: number;
  provider_prompt_tokens?: number;
  provider_completion_tokens?: number;
  provider_total_tokens?: number;
  estimated_prompt_tokens?: number;
  estimated_completion_tokens?: number;
  estimated_total_tokens?: number;
  prompt_chars?: number;
  completion_chars?: number;
  total_chars?: number;
  elapsed_seconds?: number;
  providers?: Record<string, number>;
  prompt_types?: Record<string, number>;
};

export type SessionRestorePayload = {
  session: SessionState;
  summary?: SessionHistoryItem;
  workflow_stage_state?: WorkflowStageState;
};

export type TaskRecord = {
  task_id: string;
  kind?: string;
  status?: string;
  created_at?: string;
  updated_at?: string;
  completed_at?: string | null;
  context?: Record<string, unknown>;
  execution?: {
    mode?: string;
    [key: string]: unknown;
  };
  progress?: {
    phase?: string;
    [key: string]: unknown;
  };
  progress_events?: Array<{
    at?: string;
    phase?: string;
    [key: string]: unknown;
  }>;
  token_usage_summary?: TokenUsageSummary;
  has_result?: boolean;
  result?: unknown;
  error?: {
    type?: string;
    message?: string;
    status_code?: number | null;
  } | null;
};

export type TaskHistoryPayload = {
  session_id: string;
  tasks: Array<TaskRecord>;
};

export type StructurePayload = {
  session: SessionState;
  workflow_stage_state?: WorkflowStageState;
  structure_tree?: Record<string, unknown> | null;
  structure_confirmation?: StructureAcceptancePayload;
  structure_ai_review_previews?: Record<string, StructureAiReviewPayload>;
  chapter_structure_phase?: {
    stage?: "chaptermap_review" | "detailed_structure_review";
    gate_status?: string;
    ready?: boolean;
    issue_count?: number;
    gate?: Record<string, unknown>;
  };
  structure_sources?: Record<string, Record<string, unknown>>;
};

export type RuleReportPayload = {
  batch: Record<string, unknown>;
  reports: Array<Record<string, unknown>>;
  issue_view?: {
    schema?: string;
    issue_count?: number;
    rule_count?: number;
    failure_detail_count?: number;
    structured_detail_count?: number;
    structured_expected_actual_count?: number;
    workflow_counts?: Record<string, unknown>;
    severity_counts?: Record<string, unknown>;
    issues?: Array<Record<string, unknown>>;
    structure_ai_review_adjustments?: Record<string, Record<string, unknown>>;
    structure_ai_review?: {
      status?: string;
      gate_status?: string;
      review_path?: string;
      summary?: Record<string, unknown>;
      structure_review_adjustments?: Record<string, Record<string, unknown>>;
      adjustment_totals?: Record<string, unknown>;
    };
  };
};

export type StructureReviewAdjustmentPayload = {
  review_id?: string;
  compare_status?: string;
  compare_mode?: string;
  risk?: string;
  local_segment_count?: number;
  ai_segment_count?: number;
  same_segment_count?: number;
  changed_segment_count?: number;
  diff_count?: number;
  compare_change_profile?: {
    diff_type_counts?: Record<string, number>;
    changed_field_counts?: Record<string, number>;
    dominant_field?: string | null;
  };
  changed_blocks?: number[];
  adjustment_scope?: "same" | "structural_change" | "no_structural_change";
  target?: {
    source?: string;
    path?: string;
    target_type?: string;
  };
  updated_at?: string;
};

export type FormatRuleCatalogItem = {
  rule_id?: string;
  node_id?: string;
  category?: string;
  level?: string;
  description?: string;
  check_method_type?: string;
  required_evidence?: Array<unknown>;
  source?: unknown;
  execution_policy?: {
    engine?: string;
    ai_usage?: string;
    fallback?: string;
    requires_human_approval?: boolean;
    auto_apply_fix?: boolean;
    analysis_lane?: string;
  };
  ai_readiness?: {
    readiness?: string;
    issues?: Array<string>;
    warnings?: Array<string>;
    ai_contract?: Record<string, unknown>;
  };
  fix_policy?: Record<string, unknown>;
  repair_coverage?: {
    covered?: boolean;
    fix_rule_count?: number;
    fix_intent_lane?: string;
    fix_rules?: Array<Record<string, unknown>>;
  };
};

export type FormatRuleCatalogPayload = {
  artifact?: string;
  definition_id?: string;
  version?: string;
  rule_count?: number;
  summary?: {
    rule_count?: number;
    category_counts?: Record<string, unknown>;
    level_counts?: Record<string, unknown>;
    node_count?: number;
    top_node_counts?: Record<string, unknown>;
    check_method_counts?: Record<string, unknown>;
    engine_counts?: Record<string, unknown>;
    ai_usage_counts?: Record<string, unknown>;
    readiness_counts?: Record<string, unknown>;
    analysis_lane_counts?: Record<string, unknown>;
    fix_intent_lane_counts?: Record<string, unknown>;
    post_check_policy_counts?: Record<string, unknown>;
    repair_covered_rule_count?: number;
    repair_uncovered_rule_count?: number;
  };
  items?: Array<FormatRuleCatalogItem>;
};

export type FormatRuleDetailPayload = {
  artifact?: string;
  updated?: boolean;
  created?: boolean;
  definition_id?: string;
  version?: string;
  rule_id?: string;
  rule?: Record<string, unknown>;
  catalog_item?: FormatRuleCatalogItem | null;
  validation?: Record<string, unknown>;
  rule_validation_issues?: Array<Record<string, unknown>>;
  guidance?: string[];
};

export type FormatRuleTestPayload = {
  artifact?: string;
  rule_id?: string;
  status?: string;
  validation?: Record<string, unknown>;
  report?: Record<string, unknown> | null;
  dataset?: {
    dataset_id?: string;
    label?: string;
    description?: string;
  };
  summary?: {
    rule_count?: number;
    status_counts?: Record<string, unknown>;
    passed_count?: number;
    failed_count?: number;
    blocked_count?: number;
  };
};

export type FormatRuleTestDatasetCatalogPayload = {
  artifact?: string;
  version?: string;
  dataset_count?: number;
  items?: Array<{
    dataset_id?: string;
    label?: string;
    description?: string;
    content_item_count?: number;
    chapter_count?: number;
  }>;
};

export type EngineContractPayload = {
  status?: string;
  engine?: string;
  checks?: {
    template_exists?: boolean;
    format_rules_valid?: boolean;
    fix_definition_valid?: boolean;
    fix_catalog_valid?: boolean;
    fix_execution_supported?: boolean;
  };
  structure?: {
    definition_id?: string;
    version?: string;
    status?: string;
    artifact_count?: number;
    evidence_artifact_count?: number;
    parse_phase_count?: number;
    ai_progress_phase_count?: number;
    review_gate_count?: number;
    progress_count_field_count?: number;
    artifact_phase_counts?: Record<string, unknown>;
    paragraph_units?: {
      schema_version?: string;
      split_model_schema_version?: string;
      split_model_hash?: string;
      checksum_algorithm?: string;
      split_boundary_source_count?: number;
      independent_object_kind_count?: number;
      split_forbidden_count?: number;
      summary_field?: string;
    };
    paper_structure_tree?: {
      schema_version?: string;
      media_split_candidates?: {
        schema_version?: string;
        index_name?: string;
        source_path?: string;
        candidate_source?: string;
        stable_field_count?: number;
        forbidden_body_text_field_count?: number;
        status_value_count?: number;
        index_model_hash?: string;
        checksum_algorithm?: string;
      };
      media_binding_split_summary?: {
        schema_version?: string;
        index_name?: string;
        source_path?: string;
        split_source?: string;
        stable_field_count?: number;
        source_block_field_count?: number;
        forbidden_body_text_field_count?: number;
        index_model_hash?: string;
        checksum_algorithm?: string;
      };
    };
  };
  generated_format?: {
    locator_attribution_markdown_display?: {
      definition_id?: string;
      version?: string;
      status?: string;
      schema_version?: string;
      source?: string;
      markdown_output_count?: number;
      boundary_fact_id_max_visible?: number;
      overflow_indicator?: string;
      raw_json_field?: string;
    };
    manual_resolution_plan?: {
      definition_id?: string;
      version?: string;
      status?: string;
      schema_version?: string;
      source?: string;
      json_output_count?: number;
      markdown_output_count?: number;
      status_value_count?: number;
      group_field_count?: number;
      required_group_field_count?: number;
      list_field_count?: number;
      post_check_source?: string;
      plan_contract_hash?: string;
      checksum_algorithm?: string;
    };
  };
  chapter_structure_ai?: {
    definition_id?: string;
    version?: string;
    status?: string;
    recommended_strategy?: string;
    base_signal_count?: number;
    uncertainty_source_count?: number;
    task_type_count?: number;
    artifact_count?: number;
    blocking_issue_type_count?: number;
    non_blocking_issue_type_count?: number;
  };
  template?: {
    exists?: boolean;
    definition_id?: string;
    version?: string;
    status?: string;
    fixed_cover_field_count?: number;
    required_signature_slot_count?: number;
    preserved_native_object_count?: number;
    construction_step_count?: number;
    fill_lane_counts?: Record<string, unknown>;
    gate_policy_counts?: Record<string, unknown>;
    required_generation_input_count?: number;
    fill_object_count?: number;
    output_artifact_count?: number;
    delivery_gate_count?: number;
    preview_download_boundary_count?: number;
    ai_repair_boundary_count?: number;
  };
  format_rules?: {
    rule_count?: number;
    validation?: {
      valid?: boolean;
      issue_count?: number;
      severity_counts?: Record<string, unknown>;
    };
    rule_issue_view_structured_fields?: {
      definition_id?: string;
      version?: string;
      status?: string;
      schema_version?: string;
      source?: string;
      issue_view_schema?: string;
      structured_field_count?: number;
      required_display_field_count?: number;
      detail_priority_count?: number;
      seed_rule_id_count?: number;
      string_parsing_allowed?: boolean;
      contract_hash?: string;
      checksum_algorithm?: string;
    };
    category_counts?: Record<string, unknown>;
    engine_counts?: Record<string, unknown>;
    ai_usage_counts?: Record<string, unknown>;
    analysis_lane_counts?: Record<string, unknown>;
    fix_intent_lane_counts?: Record<string, unknown>;
    post_check_policy_counts?: Record<string, unknown>;
  };
  ai_capability?: {
    definition_id?: string;
    version?: string;
    status?: string;
    structure_lane_count?: number;
    format_rule_count?: number;
    ai_rule_count?: number;
    ai_primary_rule_count?: number;
    ai_template_fill_lane_count?: number;
    analysis_lane_counts?: Record<string, unknown>;
    ai_usage_counts?: Record<string, unknown>;
    readiness_counts?: Record<string, unknown>;
    template_fill_lane_counts?: Record<string, unknown>;
  };
  ai_rule_readiness?: {
    definition_id?: string;
    version?: string;
    status?: string;
    rule_count?: number;
    engine_counts?: Record<string, unknown>;
    ai_usage_counts?: Record<string, unknown>;
    readiness_counts?: Record<string, unknown>;
    issue_counts?: Record<string, unknown>;
    warning_counts?: Record<string, unknown>;
    gates?: Record<string, unknown>;
  };
  fix_definition?: {
    rule_count?: number;
    validation?: {
      valid?: boolean;
      issue_count?: number;
      severity_counts?: Record<string, unknown>;
    };
    operation_type_counts?: Record<string, unknown>;
  };
  fix_catalog?: {
    definition_valid?: boolean;
    rule_count?: number;
    deterministic_count?: number;
    ai_fix_candidate_count?: number;
    human_approval_required_count?: number;
    risk_counts?: Record<string, unknown>;
  };
  fix_execution?: {
    definition_valid?: boolean;
    supported_count?: number;
    unsupported_count?: number;
    execution_lane_counts?: Record<string, unknown>;
  };
  fix_dsl_contract?: {
    definition_id?: string;
    version?: string;
    status?: string;
    rule_count?: number;
    auto_apply_after_preview_count?: number;
    ai_approval_required_count?: number;
    human_approval_required_count?: number;
    approval_policy_counts?: Record<string, unknown>;
    post_check_counts?: Record<string, unknown>;
    execution_lane_counts?: Record<string, unknown>;
    approval_gates?: Record<string, unknown>;
  };
};

export type FixQueuePayload = {
  session?: SessionState;
  queue: {
    queue_count?: number;
    pending_ai_suggestion_count?: number;
    pending_human_approval_count?: number;
    approved_count?: number;
    items?: Array<Record<string, unknown>>;
  };
};

export type FixPreviewPayload = {
  result?: {
    summary?: {
      definition_valid?: boolean;
      preview_count?: number;
      status_counts?: Record<string, unknown>;
      validation_issue_count?: number;
    };
    previews?: Array<Record<string, unknown>>;
  };
};

export type FixDefinitionCatalogItem = {
  id?: string;
  format_rule_id?: string;
  node_id?: string;
  field?: string;
  strategy?: string;
  risk?: string;
  deterministic?: boolean;
  auto_apply?: boolean;
  requires_human_approval?: boolean;
  uses_ai?: boolean;
  operation_type?: string;
  operation_param_keys?: Array<string>;
  input_evidence?: Array<string>;
  audit_fields?: Array<string>;
  notes?: Array<string>;
};

export type FixDefinitionCatalogPayload = {
  artifact?: string;
  definition_id?: string;
  version?: string;
  purpose?: string;
  summary?: {
    rule_count?: number;
    format_rule_count?: number;
    deterministic_count?: number;
    auto_apply_count?: number;
    ai_fix_candidate_count?: number;
    human_approval_required_count?: number;
    risk_counts?: Record<string, unknown>;
    operation_type_counts?: Record<string, unknown>;
    strategy_counts?: Record<string, unknown>;
    definition_valid?: boolean;
    validation_issue_count?: number;
  };
  items?: Array<FixDefinitionCatalogItem>;
};

export type FixExecutionAuditItem = {
  id?: string;
  format_rule_id?: string;
  node_id?: string;
  field?: string;
  strategy?: string;
  operation_type?: string;
  risk?: string;
  deterministic?: boolean;
  auto_apply?: boolean;
  execution_lane?: string;
  supported_by_engine?: boolean;
  requires_human_approval?: boolean;
  can_auto_apply_after_preview?: boolean;
  reasons?: Array<string>;
};

export type FixExecutionAuditPayload = {
  artifact?: string;
  definition_id?: string;
  version?: string;
  summary?: {
    rule_count?: number;
    supported_count?: number;
    unsupported_count?: number;
    auto_apply_executable_count?: number;
    ai_suggestion_count?: number;
    human_or_asset_block_count?: number;
    execution_lane_counts?: Record<string, unknown>;
    operation_type_counts?: Record<string, unknown>;
    definition_valid?: boolean;
    validation_issue_count?: number;
  };
  items?: Array<FixExecutionAuditItem>;
};

export type RepairRerunPayload = {
  application?: Record<string, unknown> & {
    post_check_plan?: FixPostCheckPlanPayload;
  };
  generation?: Record<string, unknown>;
  validation?: Record<string, unknown>;
  comparison?: GeneratedRuleComparisonPayload;
};

export type FixPostCheckPlanPayload = {
  status?: string;
  student_count?: number;
  rule_checks?: Array<string>;
  audit_checks?: Array<string>;
  students?: Array<{
    student?: string;
    preview_ids?: Array<string>;
    format_rule_ids?: Array<string>;
    post_checks?: Array<string>;
  }>;
  skipped_post_check_sources?: Array<Record<string, unknown>>;
};

export type GeneratedRuleComparisonPayload = {
  status?: string;
  summary?: {
    skipped_count?: number;
    resolved_rule_count?: number;
    unresolved_rule_count?: number;
    new_failed_rule_count?: number;
    source_unchecked_failed_rule_count?: number;
    all_source_failures_resolved?: boolean;
    repair_report?: {
      resolved_rule_count?: number;
      resolved_failure_count?: number;
      items?: Array<Record<string, unknown>>;
    };
    remaining_action_queue?: Array<Record<string, unknown>>;
    manual_resolution_plan?: {
      schema_version?: string;
      status?: string;
      manual_action_count?: number;
      resolution_type_counts?: Record<string, number>;
      groups?: Array<Record<string, unknown>>;
    };
    results?: Array<{
      student?: string;
      skipped?: boolean;
      reason?: string;
      paper_structure_tree?: Record<string, unknown> | null;
      source_report_path?: string;
      source_report_candidate_paths?: string[];
      structure_comparison?: {
        aligned?: boolean;
        summary?: Record<string, unknown>;
        issues?: Array<Record<string, unknown>>;
      };
      comparison?: {
        resolved_rules?: Array<Record<string, unknown>>;
        unresolved_rules?: Array<Record<string, unknown>>;
        new_failed_rules?: Array<Record<string, unknown>>;
        source_unchecked_failed_rules?: Array<Record<string, unknown>>;
      };
    }> | Record<string, unknown>;
  };
};

export type ManualResolutionFollowupPayload = {
  schema_version?: string;
  status?: string;
  source_session_id?: string;
  source_manual_action_count?: number;
  source_rule_ids?: Array<string>;
  post_checks?: Array<string>;
  generated_comparison_status?: string;
  generated_unresolved_rule_count?: number;
  generated_new_failed_rule_count?: number;
  generated_structure_issue_count?: number;
  cleared_source_rule_ids?: Array<string>;
  remaining_source_rule_ids?: Array<string>;
};

export type GeneratedWorkflowPayload = {
  status?: string;
  generation?: Record<string, unknown>;
  validation?: Record<string, unknown>;
  comparison?: GeneratedRuleComparisonPayload;
  manual_resolution_followup?: ManualResolutionFollowupPayload;
  review_task_id?: string;
  review_task?: Record<string, unknown>;
};

export type PreviewPayload = {
  status?: string;
  summary?: {
    student?: string;
    item_count?: number;
    preview_item_count?: number;
    generated?: boolean;
    generated_docx?: string;
    generation_status?: string;
    validation_status?: string;
    download_ready?: boolean;
    download_block_reason?: string;
    generated_comparison_status?: string;
    generated_comparison_blocking_count?: number;
    generated_comparison_warning_count?: number;
  };
  html?: string;
};

export type AiEvidenceAuditPayload = {
  summary?: {
    overall_status?: string;
    task_count?: number;
    readiness_counts?: Record<string, unknown>;
    issue_counts?: Record<string, unknown>;
    warning_counts?: Record<string, unknown>;
    target_locator_counts?: Record<string, unknown>;
    application_lane_counts?: Record<string, unknown>;
    structure_review_candidate_count?: number;
    structure_risk_counts?: Record<string, unknown>;
  };
  audit_path?: string;
  audit_markdown_path?: string;
  report?: Record<string, unknown>;
};

export type AiRuleReadinessItem = {
  rule_id?: string;
  node_id?: string;
  category?: string;
  level?: string;
  check_method_type?: string;
  engine?: string;
  ai_usage?: string;
  fallback?: string;
  readiness?: string;
  issues?: Array<string>;
  warnings?: Array<string>;
  requires_human_approval?: boolean;
  auto_apply_fix?: boolean;
  ai_contract?: Record<string, unknown>;
  fix_policy?: Record<string, unknown>;
};

export type AiRuleReadinessPayload = {
  summary?: {
    overall_status?: string;
    rule_count?: number;
    engine_counts?: Record<string, unknown>;
    ai_usage_counts?: Record<string, unknown>;
    readiness_counts?: Record<string, unknown>;
    issue_counts?: Record<string, unknown>;
    warning_counts?: Record<string, unknown>;
  };
  rules?: Array<AiRuleReadinessItem>;
  audit_path?: string;
  audit_markdown_path?: string;
};

export type AiLaneAuditPayload = {
  status?: string;
  summary?: {
    overall_status?: string;
    lane_count?: number;
    lane_status_counts?: Record<string, unknown>;
    lane_risk_counts?: Record<string, unknown>;
  };
  lanes?: Array<{
    lane?: string;
    purpose?: string;
    status?: string;
    risk?: string;
    gate?: string;
    approval?: string;
    next_action?: string;
    summary?: Record<string, unknown>;
    examples?: Array<Record<string, unknown>>;
    ai_rules?: Array<Record<string, unknown>>;
    blockers?: Array<Record<string, unknown>>;
  }>;
  audit_path?: string;
  audit_markdown_path?: string;
  report?: Record<string, unknown>;
};

export type AiAuditRestorePayload = {
  ai_evidence_audit?: AiEvidenceAuditPayload | null;
  ai_lane_audit?: AiLaneAuditPayload | null;
};

export type UserMarkCandidatesPayload = {
  candidates: {
    summary?: Record<string, unknown>;
    store?: {
      source_marks?: Array<Record<string, unknown>>;
      rule_candidates?: Array<Record<string, unknown>>;
      fix_candidates?: Array<Record<string, unknown>>;
      supplement_packages?: Array<Record<string, unknown>>;
      supplement_summary?: Record<string, unknown>;
    };
  };
};

export type CandidateDraftExportPayload = {
  rule_draft_count?: number;
  fix_draft_count?: number;
  included_statuses?: Array<string>;
};

export type CandidateDraftReplayPayload = {
  rule_draft_count?: number;
  fix_draft_count?: number;
  replay_count?: number;
  status_counts?: Record<string, unknown>;
  kind_counts?: Record<string, unknown>;
};

export type CandidateSkippedItem = {
  kind?: string;
  id?: string;
  candidate_id?: string;
  status?: string;
  issues?: Array<string>;
  warnings?: Array<string>;
};

export type CandidatePatchPreviewPayload = {
  rule_patch_count?: number;
  fix_patch_count?: number;
  skipped_count?: number;
  replay_status_counts?: Record<string, unknown>;
  skipped?: Array<CandidateSkippedItem>;
};

export type CandidateReviewPackagePayload = {
  rule_patch_count?: number;
  fix_patch_count?: number;
  skipped_count?: number;
  blocked_count?: number;
  needs_revision_count?: number;
  replay_status_counts?: Record<string, unknown>;
  skipped?: Array<CandidateSkippedItem>;
};

export type CandidatePromotionPlanPayload = {
  item_count?: number;
  ready_for_manual_merge_count?: number;
  blocked_count?: number;
  skipped_count?: number;
  status_counts?: Record<string, unknown>;
  blocker_counts?: Record<string, unknown>;
  skipped?: Array<CandidateSkippedItem>;
};

export type CandidateMergePackagePayload = {
  item_count?: number;
  added_count?: number;
  blocked_count?: number;
  blocked_by_plan_count?: number;
  skipped_count?: number;
  status_counts?: Record<string, unknown>;
  kind_counts?: Record<string, unknown>;
  issue_counts?: Record<string, unknown>;
};

export type CandidateMergeAcceptancePayload = {
  gate_status?: string;
  blocker_count?: number;
  warning_count?: number;
  blockers?: Array<string>;
  warnings?: Array<string>;
  merge_summary?: Record<string, unknown>;
  definition_counts?: Record<string, unknown>;
  fix_definition_valid?: boolean;
  coverage_regressions?: Record<string, unknown>;
  coverage_summary?: Record<string, unknown>;
};

export type UserMarkDraft = {
  surface: string;
  target: Record<string, unknown>;
  issueType: string;
  description: string;
  expected: string;
  actual: string;
  evidence: Record<string, unknown>;
};

export type StructureReviewItem = {
  review_id: string;
  source: "paper_structure_tree";
  path: string;
  index?: number;
  object_type?: string;
  confidence?: number;
  needs_review?: boolean;
  rule_guess?: unknown;
  reason?: string;
  text?: string;
  evidence: Record<string, unknown>;
};

export type PaperContentItem = {
  block_index?: number;
  kind?: string;
  role?: string;
  owner?: string;
  text?: string;
  paragraphTexts: string[];
  needs_review?: boolean;
  confidence?: number;
  path: string;
  raw: Record<string, unknown>;
};

export type PaperStructureNode = {
  node_id: string;
  source: "paper_structure_tree";
  path: string;
  level: number;
  label: string;
  title: string;
  start_block?: number;
  end_block?: number;
  title_block?: number;
  kind:
    | "front_matter"
    | "cover"
    | "originality_commitment"
    | "copyright_authorization"
    | "abstract_zh"
    | "abstract_en"
    | "toc"
    | "appendix"
    | "body"
    | "chapter"
    | "section"
    | "subsection"
    | "back_matter"
    | "references"
    | "acknowledgements";
  content_item_refs?: string[];
  children: PaperStructureNode[];
  items: PaperContentItem[];
};

export type StructureDecision = {
  decision_id?: string;
  target: Record<string, unknown>;
  action: string;
  review_status: "accepted" | "needs_revision";
  confidence?: number;
  notes?: string;
  ai_review_suggestion?: StructureAiReviewPayload["suggestion"];
};

export type StructureConfirmationPayload = {
  gate_status?: string;
  summary?: {
    decision_count?: number;
    review_item_count?: number;
    covered_review_item_count?: number;
    uncovered_review_item_count?: number;
    decision_status_counts?: Record<string, unknown>;
  };
  blockers?: Array<string>;
  review_items?: Array<StructureReviewItem>;
  uncovered_review_items?: Array<StructureReviewItem>;
  decisions?: Array<StructureDecision>;
};

export type StructureAcceptancePayload = StructureConfirmationPayload;

export type StructureApplicationPayload = {
  status?: string;
  gate_status?: string;
  summary?: {
    decision_count?: number;
    application_count?: number;
    blocked_decision_count?: number;
    skipped_decision_count?: number;
  };
  blockers?: Array<string>;
  paper_structure_tree_path?: string;
  chapter_navigation_tree_path?: string;
  auto_rules_task_id?: string;
  auto_rules_task?: Record<string, unknown>;
};

export type StructureRevisionMarksPayload = {
  status?: string;
  report_path?: string;
  markdown_path?: string;
  summary?: {
    revision_decision_count?: number;
    created_count?: number;
    skipped_count?: number;
  };
  blockers?: Array<string>;
  created_marks?: Array<Record<string, unknown>>;
  skipped_decisions?: Array<Record<string, unknown>>;
};

export type StructureAiReviewPayload = {
  status?: string;
  task_path?: string;
  suggestion_path?: string;
  task?: Record<string, unknown>;
  suggestion?: {
    review_id?: string;
    review_kind?: string;
    target?: Record<string, unknown>;
    status?: string;
    verdict?: string;
    confidence?: string;
    suggested_updates?: Record<string, unknown>;
    evidence_used?: Array<string>;
    split_points?: Array<Record<string, unknown>>;
    proposed_segments?: Array<Record<string, unknown>>;
    block_role_updates?: Array<Record<string, unknown>>;
    caption_bindings?: Array<Record<string, unknown>>;
    navigation_changes?: Array<Record<string, unknown>>;
    regex_summary?: {
      matched_block_count?: number;
      matched_block_indexes?: number[];
      hint_counts?: Record<string, number>;
      suggested_role_counts?: Record<string, number>;
    };
    structure_tree_compare?: {
      status?: string;
      compare_mode?: string;
      risk?: string;
      summary?: {
        same?: number;
        changed?: number;
        local_segment_count?: number;
        ai_segment_count?: number;
        shared_source_match?: boolean;
      };
      shared_source_content?: {
        block_range?: [number | null, number | null];
        source_blocks?: Array<Record<string, unknown>>;
        paragraphs?: Array<Record<string, unknown>>;
        paragraph_ids?: string[];
        paragraph_count?: number;
        source_markdown?: string;
        source_text?: string;
        shared_text?: string;
        text_preview?: string;
        current_tree_block_range?: [number | null, number | null];
        ai_tree_block_range?: [number | null, number | null];
        comparison_requires_shared_content?: boolean;
      };
      before?: {
        block_range?: [number | null, number | null];
        is_within_shared_source?: boolean;
        structure_tree?: Record<string, unknown>;
      };
      after?: {
        block_range?: [number | null, number | null];
        is_within_shared_source?: boolean;
        structure_tree?: Record<string, unknown>;
      };
      diffs?: Array<Record<string, unknown>>;
    };
    structure_tree?: Record<string, unknown>;
    structure_tree_warnings?: Array<Record<string, unknown>>;
    structure_findings?: Array<Record<string, unknown>>;
    content_segment_findings?: Array<Record<string, unknown>>;
    reason?: string;
    requires_user_confirmation?: boolean;
    selected_provider?: string;
    provider_results?: Array<Record<string, unknown>>;
  };
  structure_review_adjustment?: StructureReviewAdjustmentPayload;
  requires_user_confirmation?: boolean;
};
