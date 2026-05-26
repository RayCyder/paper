import type { AiRuleReadinessItem, RuleReportPayload, UserMarkDraft } from "../types/workflow";
import type { StructureReviewAdjustmentPayload } from "../types/workflow";

export type RuleIssue = {
  issue_id: string;
  student?: unknown;
  rule_id?: unknown;
  rule_description?: unknown;
  status?: unknown;
  category?: unknown;
  level?: unknown;
  node_id?: unknown;
  checked_target_count?: unknown;
  severity: "严重" | "较重" | "一般" | "提示";
  severity_rank: number;
  workflow_group: "结构阻断" | "内容风险" | "格式问题" | "AI/人工确认" | "格式与提示";
  workflow_rank: number;
  title: string;
  location: string;
  block_indexes: number[];
  original_excerpt: string;
  expected: string;
  actual: string;
  evidence: string;
  coverage_evidence?: KeywordCoverageEvidence | null;
  ai_review_evidence?: AiReviewEvidence | null;
  locator_evidence?: LocatorEvidence | null;
  fixability: "先处理结构" | "规则修复" | "AI辅助" | "人工确认" | "暂不处理";
  locator_quality: "精确定位" | "范围定位" | "全局问题";
  reason: string;
  suggested_action: string;
  raw_failure: string;
  failure_details: Array<Record<string, unknown>>;
  raw: Record<string, unknown>;
  structure_review_adjustment?: StructureReviewAdjustmentPayload;
  structure_review_hint?: string;
};

export type KeywordCoverageEvidence = {
  provider?: unknown;
  covered_keywords?: Array<Record<string, unknown>>;
  uncovered_keywords?: Array<Record<string, unknown>>;
  issues?: unknown[];
  reason?: unknown;
};

export type AiReviewEvidence = {
  provider?: unknown;
  confidence?: unknown;
  issues?: unknown[];
  reason?: unknown;
  rewrite_needed?: unknown;
};

export type LocatorEvidence = {
  source?: unknown;
  table_group_count?: unknown;
  matched_table_count?: unknown;
  boundary_fact_ids?: unknown[];
};

export type RuleIssueGroup = {
  label: RuleIssue["workflow_group"];
  items: RuleIssue[];
};

export type AiRuntimeWarning = {
  blockedCount: number;
  attemptedRuleCount: number;
  providerErrors: string[];
};

export function filterActionableAiRuleReadinessItems(items: AiRuleReadinessItem[] = []) {
  return items.filter((item) => {
    const readiness = String(item.readiness ?? "");
    const issueCount = (item.issues ?? []).length;
    const warningCount = (item.warnings ?? []).length;
    return readiness === "needs_rule_design_repair" || issueCount > 0 || warningCount > 0;
  });
}

export function blockedCount(counts: Record<string, unknown>) {
  return Object.entries(counts)
    .filter(([key]) => key.startsWith("blocked_"))
    .reduce((total, [, value]) => total + Number(value || 0), 0);
}

export function summarizeAiRuntimeWarnings(report: RuleReportPayload | null): AiRuntimeWarning | null {
  const errors = new Set<string>();
  let attemptedRuleCount = 0;
  let blockedCountValue = 0;

  for (const studentReport of report?.reports ?? []) {
    for (const result of (studentReport.rule_results as Array<Record<string, unknown>> | undefined) ?? []) {
      const status = String(result.status ?? "");
      if (status === "blocked_by_ai_unavailable") blockedCountValue += 1;
      const aiReview = isRecord(result.ai_review) ? result.ai_review : null;
      if (!aiReview || aiReview.used !== true) continue;
      attemptedRuleCount += 1;
      for (const providerResult of asRecordList(aiReview.results)) {
        const error = String(providerResult.error ?? "").trim();
        if (error) errors.add(error);
      }
    }
  }

  if (!blockedCountValue && errors.size === 0) return null;
  return {
    blockedCount: blockedCountValue,
    attemptedRuleCount,
    providerErrors: Array.from(errors).sort()
  };
}

export function extractRuleIssues(report: RuleReportPayload | null): RuleIssue[] {
  const backendIssues = report?.issue_view?.issues;
  if (backendIssues?.length) {
    return backendIssues.map(normalizeBackendIssue).sort(compareRuleIssues);
  }

  const rows: RuleIssue[] = [];
  for (const studentReport of report?.reports ?? []) {
    const student = studentReport.student;
    for (const result of (studentReport.rule_results as Array<Record<string, unknown>> | undefined) ?? []) {
      const status = String(result.status ?? "");
      if (status === "passed" || status.startsWith("not_applicable")) continue;
      const failureDetails = asRecordList(result.failure_details);
      const failures = asStringList(result.failures);
      const issueInputs = buildIssueInputs(failures, failureDetails);
      for (const [index, input] of issueInputs.entries()) {
        const details = input.detail ? [input.detail] : failureDetails;
        const failure = input.failure || String(input.detail?.failure ?? "");
        const blockIndexes = uniqueNumbers([
          input.detail?.block_index,
          failureBlockIndex(failure),
          ...details.map((item) => item.block_index)
        ]);
        const normalized = normalizeFailure(failure, result, input.detail);
        rows.push({
          issue_id: [
            String(student ?? "student"),
            String(result.rule_id ?? "rule"),
            status,
            blockIndexes.join("-") || "no-block",
            index
          ].join(":"),
          student,
          rule_id: result.rule_id,
          rule_description: result.rule_description,
          status: result.status,
          category: result.category,
          level: result.level,
          node_id: result.node_id,
          checked_target_count: result.checked_target_count,
          severity: severityForResult(result),
          severity_rank: severityRankForResult(result),
          workflow_group: normalized.workflow_group,
          workflow_rank: normalized.workflow_rank,
          title: normalized.title,
          location: readableLocation(details, result, blockIndexes),
          block_indexes: blockIndexes,
          original_excerpt: readableExcerpt(details, result, failure),
          expected: normalized.expected,
          actual: normalized.actual,
          evidence: readableEvidence(details, failure),
          coverage_evidence: normalizeCoverageEvidence(result.coverage_evidence),
          ai_review_evidence: normalizeAiReviewEvidence(result.ai_review_evidence) ?? extractAiReviewEvidence(result, failure),
          locator_evidence: normalizeLocatorEvidence(result.locator_evidence),
          fixability: normalized.fixability,
          locator_quality: locatorQuality(blockIndexes, details),
          reason: normalized.reason,
          suggested_action: normalized.suggested_action,
          raw_failure: failure,
          failure_details: details,
          raw: result
        });
      }
    }
  }
  return rows.sort(compareRuleIssues);
}

export function extractRuleRows(report: RuleReportPayload | null) {
  return extractRuleIssues(report);
}

export function groupRuleIssuesByWorkflow(issues: RuleIssue[]): RuleIssueGroup[] {
  const groups: RuleIssueGroup[] = [
    { label: "结构阻断", items: [] },
    { label: "内容风险", items: [] },
    { label: "格式问题", items: [] },
    { label: "AI/人工确认", items: [] },
    { label: "格式与提示", items: [] }
  ];
  const bySeverity = new Map(groups.map((group) => [group.label, group.items]));
  for (const issue of issues) {
    bySeverity.get(issue.workflow_group)?.push(issue);
  }
  return groups.filter((group) => group.items.length > 0);
}

export function groupRuleIssuesBySeverity(issues: RuleIssue[]): RuleIssueGroup[] {
  return groupRuleIssuesByWorkflow(issues);
}

export function buildRuleMarkDraft(
  row: Record<string, unknown> | null,
  readiness: AiRuleReadinessItem | null,
  evidenceSummary: Record<string, unknown>
): UserMarkDraft {
  const ruleId = String(row?.rule_id ?? readiness?.rule_id ?? "");
  const status = String(row?.status ?? "");
  return {
    surface: "rule_report",
    target: {
      rule_id: ruleId,
      node_id: readiness?.node_id ?? row?.node_id,
      category: readiness?.category ?? row?.category,
      level: readiness?.level ?? row?.level,
      status,
      student: row?.student,
      check_method_type: readiness?.check_method_type
    },
    issueType: `规则失败：${ruleId || "未命名规则"}`,
    description: `规则报告中 ${ruleId || "所选规则"} 状态为 ${status || "待复核"}，需要确认是否应转为规则候选或修复候选。`,
    expected: "规则失败对象有明确结构定位、证据和可复跑的修复后置检查。",
    actual: "来自规则 drilldown 的失败/阻断项，需要用户补充问题描述和期望结果。",
    evidence: {
      source: "rule_drilldown",
      rule_status: status,
      reason: row?.reason,
      original_excerpt: row?.original_excerpt,
      suggested_action: row?.suggested_action,
      block_indexes: row?.block_indexes,
      ai_readiness: readiness
        ? {
            readiness: readiness.readiness,
            engine: readiness.engine,
            ai_usage: readiness.ai_usage,
            issues: readiness.issues,
            warnings: readiness.warnings
          }
        : null,
      evidence_packet_audit: evidenceSummary
        ? {
            overall_status: evidenceSummary.overall_status,
            readiness_counts: evidenceSummary.readiness_counts,
            issue_counts: evidenceSummary.issue_counts,
            target_locator_counts: evidenceSummary.target_locator_counts
          }
        : null
    }
  };
}

function asRecordList(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item)).filter(Boolean) : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeBackendIssue(issue: Record<string, unknown>): RuleIssue {
  return {
    issue_id: String(issue.issue_id ?? `${String(issue.student ?? "student")}:${String(issue.rule_id ?? "rule")}`),
    student: issue.student,
    rule_id: issue.rule_id,
    rule_description: issue.rule_description,
    status: issue.status,
    category: issue.category,
    level: issue.level,
    node_id: issue.node_id,
    checked_target_count: issue.checked_target_count,
    severity: normalizeSeverity(issue.severity),
    severity_rank: Number(issue.severity_rank ?? 3),
    workflow_group: normalizeWorkflowGroup(issue.workflow_group),
    workflow_rank: Number(issue.workflow_rank ?? 4),
    title: String(issue.title ?? issue.rule_description ?? issue.rule_id ?? "规则检查问题"),
    location: String(issue.location ?? issue.node_id ?? "未定位到具体段落"),
    block_indexes: uniqueNumbers(asUnknownList(issue.block_indexes)),
    original_excerpt: String(issue.original_excerpt ?? ""),
    expected: String(issue.expected ?? ""),
    actual: String(issue.actual ?? ""),
    evidence: String(issue.evidence ?? ""),
    coverage_evidence: normalizeCoverageEvidence(issue.coverage_evidence),
    ai_review_evidence: normalizeAiReviewEvidence(issue.ai_review_evidence) ?? extractAiReviewEvidence(isRecord(issue.raw) ? issue.raw : issue, String(issue.raw_failure ?? "")),
    locator_evidence: normalizeLocatorEvidence(issue.locator_evidence ?? (isRecord(issue.raw) ? issue.raw.locator_evidence : null)),
    fixability: normalizeFixability(issue.fixability),
    locator_quality: normalizeLocatorQuality(issue.locator_quality),
      reason: String(issue.reason ?? ""),
      suggested_action: String(issue.suggested_action ?? ""),
      raw_failure: String(issue.raw_failure ?? ""),
      failure_details: asRecordList(issue.failure_details),
      raw: isRecord(issue.raw) ? issue.raw : issue,
      structure_review_adjustment: isRecord(issue.structure_review_adjustment)
        ? (issue.structure_review_adjustment as StructureReviewAdjustmentPayload)
        : undefined,
      structure_review_hint: String(issue.structure_review_hint ?? "")
  };
}

function normalizeCoverageEvidence(value: unknown): KeywordCoverageEvidence | null {
  if (!isRecord(value)) return null;
  return {
    provider: value.provider,
    covered_keywords: asRecordList(value.covered_keywords),
    uncovered_keywords: asRecordList(value.uncovered_keywords),
    issues: asUnknownList(value.issues),
    reason: value.reason
  };
}

function normalizeAiReviewEvidence(value: unknown): AiReviewEvidence | null {
  if (!isRecord(value)) return null;
  return {
    provider: value.provider,
    confidence: value.confidence,
    issues: asUnknownList(value.issues),
    reason: value.reason,
    rewrite_needed: value.rewrite_needed
  };
}

function normalizeLocatorEvidence(value: unknown): LocatorEvidence | null {
  if (!isRecord(value)) return null;
  const boundaryFactIds = asUnknownList(value.boundary_fact_ids).filter((item) => String(item ?? "").trim());
  const evidence: LocatorEvidence = {
    source: value.source,
    table_group_count: value.table_group_count,
    matched_table_count: value.matched_table_count,
    boundary_fact_ids: boundaryFactIds
  };
  if (
    String(evidence.source ?? "").trim() ||
    Number.isFinite(Number(evidence.table_group_count)) ||
    Number.isFinite(Number(evidence.matched_table_count)) ||
    boundaryFactIds.length > 0
  ) {
    return evidence;
  }
  return null;
}

function extractAiReviewEvidence(result: Record<string, unknown>, failure: string): AiReviewEvidence | null {
  if (!failure.includes("abstract_inconsistent") && !failure.includes("abstract_keyword_mismatch")) return null;
  const aiReview = isRecord(result.ai_review) ? result.ai_review : null;
  if (!aiReview) return null;
  const provider = failureAiProvider(failure);
  const results = asRecordList(aiReview.results);
  const selected = results.find((item) => !provider || String(item.provider ?? "") === provider) ?? results[0];
  if (!selected) return null;
  const parsed = isRecord(selected.parsed_json) ? selected.parsed_json : {};
  const issues = asUnknownList(parsed.issues);
  const reason = parsed.reason ?? readReasonSuffix(failure);
  if (!issues.length && !String(reason ?? "").trim()) return null;
  return {
    provider: selected.provider,
    confidence: parsed.confidence,
    issues,
    reason,
    rewrite_needed: parsed.rewrite_needed
  };
}

function compareRuleIssues(left: RuleIssue, right: RuleIssue) {
  if (left.workflow_rank !== right.workflow_rank) return left.workflow_rank - right.workflow_rank;
  if (left.severity_rank !== right.severity_rank) return left.severity_rank - right.severity_rank;
  const leftBlock = left.block_indexes[0] ?? Number.MAX_SAFE_INTEGER;
  const rightBlock = right.block_indexes[0] ?? Number.MAX_SAFE_INTEGER;
  if (leftBlock !== rightBlock) return leftBlock - rightBlock;
  return String(left.rule_id ?? "").localeCompare(String(right.rule_id ?? ""));
}

function asUnknownList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function normalizeSeverity(value: unknown): RuleIssue["severity"] {
  if (value === "严重" || value === "较重" || value === "一般" || value === "提示") return value;
  return "提示";
}

function normalizeWorkflowGroup(value: unknown): RuleIssue["workflow_group"] {
  if (value === "结构阻断" || value === "内容风险" || value === "格式问题" || value === "AI/人工确认" || value === "格式与提示") {
    return value;
  }
  return "格式与提示";
}

function normalizeFixability(value: unknown): RuleIssue["fixability"] {
  if (value === "先处理结构" || value === "规则修复" || value === "AI辅助" || value === "人工确认" || value === "暂不处理") {
    return value;
  }
  return "暂不处理";
}

function normalizeLocatorQuality(value: unknown): RuleIssue["locator_quality"] {
  if (value === "精确定位" || value === "范围定位" || value === "全局问题") return value;
  return "全局问题";
}

function uniqueNumbers(values: unknown[]) {
  return Array.from(
    new Set(
      values
        .map((value) => Number(value))
        .filter((value) => Number.isFinite(value))
    )
  );
}

function severityRankForResult(result: Record<string, unknown>) {
  const status = String(result.status ?? "");
  const level = String(result.level ?? "");
  if (status.startsWith("blocked")) return 0;
  if (level === "required") return 1;
  if (level === "important") return 2;
  return 3;
}

function severityForResult(result: Record<string, unknown>): RuleIssue["severity"] {
  const rank = severityRankForResult(result);
  if (rank === 0) return "严重";
  if (rank === 1) return "较重";
  if (rank === 2) return "一般";
  return "提示";
}

function buildIssueInputs(failures: string[], details: Array<Record<string, unknown>>) {
  if (failures.length === 0 && details.length === 0) return [{ failure: "", detail: null }];
  if (failures.length === 0) {
    return details.map((detail) => ({ failure: String(detail.failure ?? ""), detail }));
  }
  return failures.map((failure, index) => {
    const block = failureBlockIndex(failure);
    const matchedDetail =
      details.find((detail) => String(detail.failure ?? "") === failure) ??
      (block === null ? undefined : details.find((detail) => Number(detail.block_index) === block)) ??
      details[index];
    return { failure, detail: matchedDetail ?? null };
  });
}

function readableLocation(
  details: Array<Record<string, unknown>>,
  result: Record<string, unknown>,
  blockIndexes: number[]
) {
  const first = details[0] ?? {};
  const parts = [
    first.region_label,
    first.chapter_title,
    first.section_title,
    first.role,
    first.block_index !== undefined ? `块 ${String(first.block_index)}` : blockIndexes[0] !== undefined ? `块 ${blockIndexes[0]}` : ""
  ].filter(Boolean);
  if (parts.length > 0) return parts.join(" / ");
  return String(result.node_id || result.category || "未定位到具体段落");
}

function readableExcerpt(details: Array<Record<string, unknown>>, result: Record<string, unknown>, failure: string) {
  const detailText = details.map((item) => String(item.text ?? "").trim()).find(Boolean);
  if (detailText) return detailText;
  const contextText = details
    .flatMap((item) => asRecordList(item.local_block_context).map((context) => String(context.text ?? "").trim()))
    .find(Boolean);
  if (contextText) return contextText;
  if (failure) return humanizeRawFailure(failure);
  return String(result.rule_description || "该问题暂无原文片段。");
}

function readableEvidence(details: Array<Record<string, unknown>>, failure: string) {
  const detail = details[0] ?? {};
  const text = String(detail.text ?? "").trim();
  if (text) return text;
  const caption = String(detail.caption_text ?? "").trim();
  if (caption) return caption;
  const context = asRecordList(detail.local_block_context)
    .map((item) => {
      const block = item.block_index !== undefined ? `块 ${String(item.block_index)}` : "相邻块";
      const value = String(item.text ?? "").trim();
      return value ? `${block}：${value}` : "";
    })
    .filter(Boolean)
    .slice(0, 3)
    .join("；");
  if (context) return context;
  if (failure) return humanizeRawFailure(failure);
  return "该问题暂无可展示证据，需回到结构解析或原始报告确认。";
}

function suggestedActionForResult(result: Record<string, unknown>) {
  const ruleId = String(result.rule_id ?? "");
  const category = String(result.category ?? "");
  const status = String(result.status ?? "");
  if (status.startsWith("blocked")) return "先返回结构解析页处理阻断项，再重新运行规则检查。";
  if (ruleId.includes("reference") || category === "citation") return "检查参考文献与正文引用是否一一对应，必要时补引用或删除未引用条目。";
  if (ruleId.includes("signature")) return "补齐签名、日期或授权页固定内容，完成后重新运行规则检查。";
  if (category === "layout") return "套用模板中的对应段落样式，再用预览确认版式效果。";
  if (category === "structure") return "确认章节、摘要、目录等结构位置是否识别正确，必要时转为标记补规则。";
  if (category === "content") return "补齐缺失文本或按规则调整内容表达，之后生成修复队列。";
  return "生成修复队列查看可自动处理项；无法自动处理时转为标记进入规则库学习。";
}

function normalizeFailure(failure: string, result: Record<string, unknown>, detail: Record<string, unknown> | null) {
  const status = String(result.status ?? "");
  const ruleDescription = String(result.rule_description || result.rule_id || "规则检查");
  const category = String(result.category ?? "");
  const cleanFailure = stripBlockPrefix(failure);
  const parsed = parseKnownFailure(cleanFailure, ruleDescription);
  const fixability = fixabilityForFailure(cleanFailure, result);
  const workflow = workflowForIssue(status, category, cleanFailure, fixability);
  const locationText = detail?.block_index !== undefined ? `块 ${String(detail.block_index)}` : "当前检查对象";
  const checked = result.checked_target_count;

  if (status.startsWith("blocked")) {
    return {
      ...workflow,
      title: `前置条件阻断：${ruleDescription}`,
      expected: "结构解析、定位证据或 AI 前置审计完成后再运行该规则。",
      actual: parsed.actual || "规则未完成检查。",
      reason: "规则检查被前置条件阻断，需要先处理结构项或补齐检查证据。",
      suggested_action: "先返回结构解析页处理阻断项，再重新运行规则检查。",
      fixability
    };
  }

  if (!failure && checked === 0) {
    return {
      ...workflow,
      title: `未找到可检查对象：${ruleDescription}`,
      expected: "论文中应存在该规则要求检查的结构或内容。",
      actual: "当前解析结果没有找到可检查对象。",
      reason: "规则没有找到可检查对象，可能是论文缺少该部分或结构解析未定位。",
      suggested_action: suggestedActionForResult(result),
      fixability
    };
  }

  return {
    ...workflow,
    title: parsed.title || `${locationText} 未满足：${ruleDescription}`,
    expected: parsed.expected || `满足规则要求：${ruleDescription}`,
    actual: parsed.actual || humanizeRawFailure(cleanFailure || failure),
    reason: parsed.reason || `检查对象未满足规则：${ruleDescription}`,
    suggested_action: parsed.suggested_action || suggestedActionForResult(result),
    fixability
  };
}

function parseKnownFailure(failure: string, ruleDescription: string) {
  const missingFixed = failure.match(/^missing_fixed_fragment:(.+)$/);
  if (missingFixed) {
    const fragment = missingFixed[1];
    return {
      title: `固定文本缺失：${fragment}`,
      expected: `应包含固定文本“${fragment}”。`,
      actual: "当前论文未找到该固定文本。",
      reason: "固定内容不完整。",
      suggested_action: "按模板补齐缺失固定文本，补齐后重新运行规则检查。"
    };
  }

  const missingSignature = failure.match(/^missing_signature_fragment:(.+)$/);
  if (missingSignature) {
    const fragment = missingSignature[1];
    return {
      title: `签名页内容缺失：${fragment}`,
      expected: `签名页应包含“${fragment}”。`,
      actual: "当前签名页未识别到该内容。",
      reason: "签名页固定内容不完整。",
      suggested_action: "补齐签名页固定内容；涉及签名图像时需人工确认。"
    };
  }

  const dateCount = failure.match(/^date_count:(\d+)<min:(\d+)$/);
  if (dateCount) {
    return {
      title: "签名页日期数量不足",
      expected: `至少 ${dateCount[2]} 个日期。`,
      actual: `识别到 ${dateCount[1]} 个日期。`,
      reason: "签名页日期不完整。",
      suggested_action: "补齐缺失日期，并确认日期格式与模板一致。"
    };
  }

  const imageCount = failure.match(/^signature_image_count:(\d+)<min:(\d+)$/);
  if (imageCount) {
    return {
      title: "签名图片数量不足",
      expected: `至少 ${imageCount[2]} 个签名图片。`,
      actual: `识别到 ${imageCount[1]} 个签名图片。`,
      reason: "签名图片不完整。",
      suggested_action: "补齐签名图片；该项通常需要人工确认后再修复。"
    };
  }

  const missingSlot = failure.match(/^missing_signature_image_slot:(.+)$/);
  if (missingSlot) {
    return {
      title: `签名图片位置缺失：${missingSlot[1]}`,
      expected: `应在“${missingSlot[1]}”位置提供签名图片。`,
      actual: "当前未识别到对应签名图片。",
      reason: "签名图片位置不完整。",
      suggested_action: "补齐对应签名图片，完成后重新运行规则检查。"
    };
  }

  const keywordMissing = failure.match(/^keyword_not_in_abstract:(.+)$/);
  if (keywordMissing) {
    const keyword = keywordMissing[1];
    return {
      title: `摘要关键词未覆盖：${keyword}`,
      expected: `摘要正文应覆盖关键词“${keyword}”。`,
      actual: "当前摘要正文未直接体现该关键词。",
      reason: "关键词与摘要正文存在覆盖缺口。",
      suggested_action: "检查摘要表达是否遗漏该主题；可用 AI 辅助判断是否需要改写摘要。"
    };
  }

  const aiMissingKeywords = failure.match(/missing_keywords:([^:]+)/);
  if (aiMissingKeywords) {
    return {
      title: `AI 判定关键词覆盖不足：${aiMissingKeywords[1]}`,
      expected: "摘要正文与关键词应语义一致。",
      actual: `AI 判定缺少覆盖：${aiMissingKeywords[1]}。`,
      reason: readReasonSuffix(failure) || "AI 复核认为关键词与摘要正文不一致。",
      suggested_action: "查看 AI 判定依据，人工确认后再改写摘要或关键词。"
    };
  }

  if (failure.includes("abstract_keyword_mismatch")) {
    return {
      title: "摘要与关键词语义不一致",
      expected: "摘要正文应覆盖关键词表达的核心主题。",
      actual: readReasonSuffix(failure) || "AI 判定摘要与关键词存在不一致。",
      reason: "摘要关键词一致性检查未通过。",
      suggested_action: "使用 AI 生成改写建议，但修复前需要用户确认。"
    };
  }

  if (failure.includes("abstract_inconsistent")) {
    return {
      title: "中英文摘要内容不一致",
      expected: "中英文摘要应表达同一研究内容与结论。",
      actual: readReasonSuffix(failure) || "AI 判定中英文摘要存在不一致。",
      reason: "摘要一致性检查未通过。",
      suggested_action: "使用 AI 对齐中英文摘要，保留人工确认步骤。"
    };
  }

  const abstractRatio = failure.match(/^abstract_length_ratio=([^:]+):expected=([^:]+)$/);
  if (abstractRatio) {
    return {
      title: "中英文摘要长度比例异常",
      expected: `长度比例应在 ${abstractRatio[2]} 范围内。`,
      actual: `当前比例为 ${abstractRatio[1]}。`,
      reason: "中英文摘要长度差异超过规则范围。",
      suggested_action: "检查是否漏译、扩写或过度压缩英文摘要。"
    };
  }

  const keywordCountMismatch = failure.match(/^keyword_count_mismatch:zh=(\d+):en=(\d+):max_delta=(\d+)$/);
  if (keywordCountMismatch) {
    return {
      title: "中英文关键词数量不一致",
      expected: `中英文关键词数量差值不超过 ${keywordCountMismatch[3]}。`,
      actual: `中文 ${keywordCountMismatch[1]} 个，英文 ${keywordCountMismatch[2]} 个。`,
      reason: "中英文关键词数量差异超过规则范围。",
      suggested_action: "补齐或合并关键词，保持中英文关键词对应。"
    };
  }

  const missingTerms = failure.match(/^missing_shared_ascii_terms:(.+)$/);
  if (missingTerms) {
    return {
      title: `英文摘要缺少共享术语：${missingTerms[1]}`,
      expected: "英文摘要应保留中文摘要中的关键英文/缩写术语。",
      actual: `缺少术语：${missingTerms[1]}。`,
      reason: "中英文摘要术语覆盖不一致。",
      suggested_action: "确认术语是否应保留，并在英文摘要中补齐。"
    };
  }

  const missingBodyCitation = failure.match(/^missing_body_citation:(.+)$/);
  if (missingBodyCitation) {
    return {
      title: `参考文献未在正文引用：${missingBodyCitation[1]}`,
      expected: "参考文献列表中的条目应在正文中被引用。",
      actual: `未找到正文引用 ${missingBodyCitation[1]}。`,
      reason: "参考文献与正文引用未一一对应。",
      suggested_action: "补充正文引用，或删除未实际引用的参考文献条目。"
    };
  }

  const noKeywords = failure.match(/^no_keywords_parsed$/);
  if (noKeywords) {
    return {
      title: "未解析到关键词",
      expected: "关键词段落应包含可分隔的关键词列表。",
      actual: "当前关键词段落无法解析出关键词。",
      reason: "关键词格式可能缺少分隔符或结构识别错误。",
      suggested_action: "检查关键词段落格式，确认后重新运行规则检查。"
    };
  }

  if (failure.includes(":empty") || failure === "empty") {
    return {
      title: `内容为空：${ruleDescription}`,
      expected: "该结构位置应包含正文内容。",
      actual: "当前定位到的内容为空。",
      reason: "必填结构缺少内容。",
      suggested_action: "补齐对应内容；若结构定位错误，先回到结构页修正。"
    };
  }

  const expectedActual = failure.match(/expected=([^:]+):actual=([^:]+)/);
  if (expectedActual) {
    return {
      title: `当前值不符合规则：${ruleDescription}`,
      expected: `期望：${expectedActual[1]}。`,
      actual: `当前：${expectedActual[2]}。`,
      reason: "检查对象的实际值与规则期望不一致。",
      suggested_action: "按模板或规则库要求调整该处内容/样式。"
    };
  }

  const lessThanMinimum = failure.match(/^([^:]+):([^<:]+)<min:([^:]+)$/);
  if (lessThanMinimum) {
    return {
      title: `${humanizeToken(lessThanMinimum[1])}不足`,
      expected: `至少 ${lessThanMinimum[3]}。`,
      actual: `当前 ${lessThanMinimum[2]}。`,
      reason: "数量未达到规则最低要求。",
      suggested_action: suggestedActionFromToken(lessThanMinimum[1])
    };
  }

  return {
    title: "",
    expected: "",
    actual: "",
    reason: "",
    suggested_action: ""
  };
}

function workflowForIssue(
  status: string,
  category: string,
  failure: string,
  fixability: RuleIssue["fixability"]
): Pick<RuleIssue, "workflow_group" | "workflow_rank"> {
  if (isStructureBlockedStatus(status) || fixability === "先处理结构") return { workflow_group: "结构阻断", workflow_rank: 0 };
  if (status === "blocked_by_template") return { workflow_group: "格式问题", workflow_rank: 2 };
  if (status === "blocked_by_ai_required" || status === "blocked_by_ai_unavailable") {
    return { workflow_group: "AI/人工确认", workflow_rank: 3 };
  }
  if (failure.includes("ai_") || failure.includes("ai_provider")) {
    return { workflow_group: "AI/人工确认", workflow_rank: 3 };
  }
  if (category === "content" || failure.includes("abstract") || failure.includes("keyword")) {
    return { workflow_group: "内容风险", workflow_rank: 1 };
  }
  if (fixability === "AI辅助") return { workflow_group: "AI/人工确认", workflow_rank: 3 };
  if (fixability === "规则修复") return { workflow_group: "格式问题", workflow_rank: 2 };
  return { workflow_group: "格式与提示", workflow_rank: 4 };
}

function fixabilityForFailure(failure: string, result: Record<string, unknown>): RuleIssue["fixability"] {
  const status = String(result.status ?? "");
  const category = String(result.category ?? "");
  if (isStructureBlockedStatus(status)) return "先处理结构";
  if (status === "blocked_by_template") return "规则修复";
  if (status === "blocked_by_ai_required" || status === "blocked_by_ai_unavailable") return "AI辅助";
  if (status.startsWith("blocked")) return "暂不处理";
  if (failure.includes("ai_") || failure.includes("ai_provider") || failure.includes("abstract_inconsistent")) return "AI辅助";
  if (failure.includes("signature_image") || failure.includes("missing_signature")) return "人工确认";
  if (category === "layout" || category === "citation" || failure.includes("expected=") || failure.includes("caption")) {
    return "规则修复";
  }
  if (category === "content" || failure.includes("keyword") || failure.includes("abstract")) return "AI辅助";
  return "规则修复";
}

function locatorQuality(blockIndexes: number[], details: Array<Record<string, unknown>>): RuleIssue["locator_quality"] {
  if (blockIndexes.length === 1) return "精确定位";
  if (blockIndexes.length > 1 || details.length > 1) return "范围定位";
  return "全局问题";
}

function isStructureBlockedStatus(status: string) {
  return status === "blocked_by_parse_gate" || status === "blocked_by_structure_ai_review";
}

function failureBlockIndex(failure: string) {
  const match = failure.match(/(?:^|:)block:(\d+)(?::|$)/) ?? failure.match(/^block:(\d+)(?::|$)/);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

function stripBlockPrefix(failure: string) {
  return failure.replace(/^block:\d+:/, "");
}

function readReasonSuffix(failure: string) {
  const match = failure.match(/:reason:(.+)$/);
  return match ? match[1] : "";
}

function failureAiProvider(failure: string) {
  const match = failure.match(/ai_provider=([^:]+)/);
  return match ? match[1] : "";
}

function humanizeRawFailure(failure: string) {
  if (!failure) return "未提供具体失败原因。";
  return stripBlockPrefix(failure)
    .split(":")
    .map((part) => humanizeToken(part))
    .join("；");
}

function humanizeToken(token: string) {
  const normalized = token.replace(/_/g, " ").replace(/=/g, "：");
  const dictionary: Record<string, string> = {
    "missing abstract zh body": "缺少中文摘要正文",
    "missing abstract en body": "缺少英文摘要正文",
    "missing abstract zh keywords": "缺少中文关键词",
    "missing abstract en keywords": "缺少英文关键词",
    "no keywords parsed": "未解析到关键词",
    "keyword not in abstract": "关键词未出现在摘要中",
    "abstract keyword mismatch": "摘要关键词不一致",
    "abstract inconsistent": "摘要内容不一致",
    "ai rule review failed": "AI 规则复核失败"
  };
  return dictionary[normalized] ?? normalized;
}

function suggestedActionFromToken(token: string) {
  if (token.includes("date")) return "补齐日期后重新运行规则检查。";
  if (token.includes("image")) return "补齐图片并由用户确认后再修复。";
  return "按规则补齐数量不足的对象，完成后重新运行检查。";
}
