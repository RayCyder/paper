import type { GeneratedRuleComparisonPayload, GeneratedWorkflowPayload, ManualResolutionFollowupPayload } from "../types/workflow";

export type GeneratedVerificationStatus = "已自动解决" | "仍未解决" | "新增问题" | "源稿未检查" | "生成受阻" | "结构未对齐";

export type GeneratedVerificationRow = {
  id: string;
  status: GeneratedVerificationStatus;
  source: string;
  ruleId: string;
  fixGateLabel?: string;
  failureCount: string;
  blockIndexes: number[];
  structureNodeId?: string;
  location: string;
  target: string;
  description: string;
  aiEvidence?: string;
};

const EMPTY_HEADING_CONTENT_RULE_ID = "body.structure.no_empty_heading_content";

export type ManualResolutionGroup = {
  resolutionType: string;
  actionLabel: string;
  nextAction: string;
  actionCount: number;
  allowAiSuggestion: boolean;
  ruleIds: string[];
  postChecks: string[];
  issues: ManualResolutionIssue[];
};

export type ManualResolutionIssue = {
  ruleId: string;
  location: string;
  target: string;
  recommendation: string;
  expected: string;
  actual: string;
  blockIndexes: number[];
};

export type ManualResolutionPlan = {
  manualActionCount: number;
  groups: ManualResolutionGroup[];
};

export type ManualResolutionFollowupSummary = {
  status: string;
  statusLabel: string;
  sourceSessionId: string;
  sourceManualActionCount: number;
  generatedComparisonStatus: string;
  generatedUnresolvedRuleCount: number;
  generatedNewFailedRuleCount: number;
  generatedStructureIssueCount: number;
  sourceRuleIds: string[];
  clearedSourceRuleIds: string[];
  remainingSourceRuleIds: string[];
  postChecks: string[];
};

export function buildGeneratedManualResolutionPlan(comparison: GeneratedRuleComparisonPayload | null): ManualResolutionPlan {
  const summary = comparisonSummary(comparison);
  const plan = firstRecord(summary.manual_resolution_plan);
  if (!Object.keys(plan).length) {
    return { manualActionCount: 0, groups: [] };
  }
  const groups = queueItems(plan.groups)
    .map((group) => toManualResolutionGroup(group, manualResolutionIssuesForGroup(group, summary)))
    .filter((group): group is ManualResolutionGroup => Boolean(group));
  return {
    manualActionCount: Number(plan.manual_action_count ?? groups.reduce((total, group) => total + group.actionCount, 0)),
    groups
  };
}

export function buildManualResolutionFollowupSummary(
  followup: ManualResolutionFollowupPayload | null | undefined
): ManualResolutionFollowupSummary | null {
  const record = firstRecord(followup);
  const status = String(record.status ?? "");
  if (!status) return null;
  return {
    status,
    statusLabel: manualResolutionFollowupStatusLabel(status),
    sourceSessionId: String(record.source_session_id ?? ""),
    sourceManualActionCount: Number(record.source_manual_action_count ?? 0),
    generatedComparisonStatus: String(record.generated_comparison_status ?? ""),
    generatedUnresolvedRuleCount: Number(record.generated_unresolved_rule_count ?? 0),
    generatedNewFailedRuleCount: Number(record.generated_new_failed_rule_count ?? 0),
    generatedStructureIssueCount: Number(record.generated_structure_issue_count ?? 0),
    sourceRuleIds: stringList(record.source_rule_ids),
    clearedSourceRuleIds: stringList(record.cleared_source_rule_ids),
    remainingSourceRuleIds: stringList(record.remaining_source_rule_ids),
    postChecks: stringList(record.post_checks)
  };
}

export function buildGeneratedVerificationRows(comparison: GeneratedRuleComparisonPayload | null) {
  const rows: GeneratedVerificationRow[] = [];
  const summary = comparisonSummary(comparison);
  const results = Array.isArray(summary.results) ? summary.results : [];
  const summaryActionQueue = queueItems(summary.remaining_action_queue);
  const hasSummaryActionQueue = summaryActionQueue.length > 0;
  let comparisonRuleItemCount = 0;
  for (const result of results) {
    const student = String(result.student ?? "论文");
    const resultActionQueue = queueItems(result.remaining_action_queue);
    const hasResultActionQueue = resultActionQueue.length > 0;
    const useResultComparisonFallback = !hasSummaryActionQueue && !hasResultActionQueue;
    if (useResultComparisonFallback) {
      for (const item of groupStructureIssues(queueItems(result.structure_comparison?.issues))) {
        rows.push(toStructureVerificationRow(student, item));
      }
    }
    const itemComparison = result.comparison ?? {};
    for (const item of itemComparison.resolved_rules ?? []) {
      comparisonRuleItemCount += 1;
      rows.push(...toVerificationRows("已自动解决", student, item));
    }
    if (useResultComparisonFallback) {
      for (const item of itemComparison.unresolved_rules ?? []) {
        comparisonRuleItemCount += 1;
        rows.push(...toVerificationRows("仍未解决", student, item));
      }
      for (const item of itemComparison.new_failed_rules ?? []) {
        comparisonRuleItemCount += 1;
        rows.push(...toVerificationRows("新增问题", student, item));
      }
      for (const item of itemComparison.source_unchecked_failed_rules ?? []) {
        comparisonRuleItemCount += 1;
        rows.push(...toVerificationRows("源稿未检查", student, item));
      }
    }
    appendActionQueueRows(rows, resultActionQueue);
  }
  appendActionQueueRows(rows, summaryActionQueue);
  const repairReport = firstRecord(summary.repair_report);
  if (rows.length === 0 && comparisonRuleItemCount === 0) {
    for (const item of queueItems(repairReport.items)) {
      const student = String(item.student ?? "论文");
      const status = repairStatusLabel(String(item.status ?? ""));
      if (!status) continue;
      rows.push(...toVerificationRows(status, student, item));
    }
  }
  return dedupeVerificationRows(rows);
}

function appendActionQueueRows(rows: GeneratedVerificationRow[], items: Record<string, unknown>[]) {
  for (const item of items) {
    const student = String(item.student ?? "论文");
    if (String(item.status ?? "") === "structure_mismatch" || String(item.rule_id ?? "").startsWith("generated_structure.")) {
      const issueDetails = groupStructureIssues(queueItems(item.failure_details));
      for (const detail of issueDetails) {
        rows.push(
          toStructureVerificationRow(student, {
            ...detail,
            issue_type: detail.issue_type ?? structureIssueTypeFromRuleId(String(item.rule_id ?? "")),
          })
        );
      }
      continue;
    }
    const status = queueStatusLabel(String(item.status ?? ""));
    if (!status) continue;
    rows.push(...toVerificationRows(status, student, item));
  }
}

export function buildGenerationBlockedRows(generated: GeneratedWorkflowPayload | null): GeneratedVerificationRow[] {
  const generation = firstRecord(generated?.generation);
  const status = String(generation.status ?? generated?.status ?? "");
  if (!status.includes("blocked")) return [];
  const summary = firstRecord(generation.summary);
  const reason = String(summary.reason ?? "");
  const missing = Array.isArray(summary.missing) ? summary.missing.map((item) => String(item)).filter(Boolean) : [];
  if (status.includes("missing_parse") || reason === "parse_artifacts_missing") {
    return [
      {
        id: `生成受阻:${status}:parse_artifacts_missing:${missing.join(",")}`,
        status: "生成受阻" as const,
        source: "生成前置检查",
        ruleId: "parse_artifacts_missing",
        failureCount: String(missing.length || 1),
        blockIndexes: [],
        structureNodeId: undefined,
        location: "结构解析产物缺失",
        target: missing.length
          ? `缺失：${missing.map(labelMissingParseField).join("、")}`
          : "缺失：paper-structure-tree.json",
        description: "生成修复版论文前必须先完成论文结构解析。请返回论文上传/解析流程重新解析，再运行规则检查和生成。"
      }
    ];
  }
  if (status.includes("structure_ai_review")) {
    const issueCount = Number(summary.blocking_structure_issue_count ?? 0);
    return [
      {
        id: `生成受阻:${status}:structure_ai_review:${issueCount}`,
        status: "生成受阻" as const,
        source: "结构复核门",
        ruleId: "structure_ai_review_blocked",
        failureCount: String(issueCount || 1),
        blockIndexes: [],
        structureNodeId: undefined,
        location: "结构 AI 复核未通过",
        target: issueCount > 0 ? `待处理结构问题：${issueCount} 项` : "存在未处理结构问题",
        description: "生成修复版论文前必须先处理结构复核问题。请回到论文检查报告中的结构阻断问题，采用 AI 建议或保留原解析。"
      }
    ];
  }
  return [
    {
      id: `生成受阻:${status}`,
      status: "生成受阻" as const,
      source: "生成前置检查",
      ruleId: status || "generation_blocked",
      failureCount: "1",
      blockIndexes: [],
      structureNodeId: undefined,
      location: "生成流程受阻",
      target: "需要查看生成诊断 JSON",
      description: "生成任务被后端前置门禁阻断，请根据诊断 JSON 处理后重新生成。"
    }
  ];
}

export function labelComparisonStatus(status: string, blockingRiskCount: number) {
  if (!status || status === "未验证") return "未验证";
  if (status.includes("structure_blocked")) return "结构对比受阻";
  if (status.includes("structure_mismatch")) return "结构未对齐";
  if (status.includes("blocked")) return "对比受阻";
  if (blockingRiskCount > 0) return "有待处理";
  if (status.includes("new")) return "有新增问题";
  if (status.includes("unresolved")) return "仍有未解决";
  if (status.includes("compared") || status.includes("passed")) return "已完成";
  return status.length > 18 ? `${status.slice(0, 18)}...` : status;
}

export function hasSourceReportMissing(comparison: GeneratedRuleComparisonPayload | null) {
  const summary = comparisonSummary(comparison);
  return Boolean(
    Array.isArray(summary.results) &&
      summary.results.some((result) => result.skipped && result.reason === "source_format_report_missing")
  );
}

function comparisonSummary(comparison: GeneratedRuleComparisonPayload | null) {
  const summary = firstRecord(comparison?.summary);
  if (Object.keys(summary).length > 0) return summary;
  return firstRecord(comparison);
}

function queueItems(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item))
    : [];
}

function groupStructureIssues(items: Record<string, unknown>[]) {
  const grouped: Record<string, unknown>[] = [];
  const byKey = new Map<string, Record<string, unknown>>();
  for (const item of items) {
    const key = String(item.root_cause_key ?? "");
    if (!key) {
      grouped.push(item);
      continue;
    }
    const existing = byKey.get(key);
    if (!existing) {
      const clone = {
        ...item,
        related_issue_count: Number(item.related_issue_count ?? 1),
        related_issues: [item]
      };
      byKey.set(key, clone);
      grouped.push(clone);
      continue;
    }
    const current = Array.isArray(existing.related_issues) ? existing.related_issues : [];
    existing.related_issues = [...current, item];
    existing.related_issue_count = Number(existing.related_issue_count ?? (current.length || 1)) + 1;
    const existingType = String(existing.issue_type ?? "");
    const itemType = String(item.issue_type ?? "");
    if (existingType !== "caption_binding_mismatch" && itemType === "caption_binding_mismatch") {
      Object.assign(existing, item, {
        related_issue_count: current.length + 1,
        related_issues: [...current, item]
      });
    }
  }
  return grouped;
}

function manualResolutionFollowupStatusLabel(status: string) {
  const labels: Record<string, string> = {
    clear: "人工整改已清理",
    manual_actions_remaining: "仍有人工整改项",
    generated_rules_new_failures: "出现新增规则问题",
    generated_structure_mismatch: "生成结构需复核",
    pending_generated_comparison: "等待生成稿复检"
  };
  return labels[status] ?? status;
}

function queueStatusLabel(value: string): GeneratedVerificationStatus | null {
  if (value === "new_failed") return "新增问题";
  if (value === "unresolved") return "仍未解决";
  if (value === "source_unchecked" || value === "source_unchecked_failed") return "源稿未检查";
  return null;
}

function structureIssueTypeFromRuleId(ruleId: string) {
  const prefix = "generated_structure.";
  return ruleId.startsWith(prefix) ? ruleId.slice(prefix.length) : "structure_mismatch";
}

function repairStatusLabel(value: string): GeneratedVerificationStatus | null {
  if (value === "resolved_by_template_generation" || value === "resolved_by_generated_format") return "已自动解决";
  if (value === "unresolved") return "仍未解决";
  if (value === "new_failed") return "新增问题";
  if (value === "source_unchecked" || value === "source_unchecked_failed") return "源稿未检查";
  return null;
}

function dedupeVerificationRows(rows: GeneratedVerificationRow[]) {
  const seen = new Set<string>();
  const deduped: GeneratedVerificationRow[] = [];
  for (const row of rows) {
    const key = [
      row.status,
      row.source,
      row.ruleId,
      row.location,
      row.target,
      row.blockIndexes.join(",")
    ].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(row);
  }
  return deduped;
}

function firstRecord(...values: unknown[]): Record<string, unknown> {
  return values.find((value): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value)) ?? {};
}

function toManualResolutionGroup(group: Record<string, unknown>, issues: ManualResolutionIssue[]): ManualResolutionGroup | null {
  const resolutionType = String(group.resolution_type ?? "");
  if (!resolutionType) return null;
  return {
    resolutionType,
    actionLabel: String(group.action_label ?? resolutionType),
    nextAction: String(group.next_action ?? ""),
    actionCount: Number(group.action_count ?? 0),
    allowAiSuggestion: Boolean(group.allow_ai_suggestion),
    ruleIds: stringList(group.rule_ids),
    postChecks: stringList(group.post_checks),
    issues
  };
}

function manualResolutionIssuesForGroup(group: Record<string, unknown>, summary: Record<string, unknown>) {
  const resolutionType = String(group.resolution_type ?? "");
  const ruleIds = new Set(stringList(group.rule_ids));
  const items = [
    ...queueItems(summary.remaining_action_queue),
    ...queueItems(summary.results).flatMap((result) => queueItems(result.remaining_action_queue))
  ];
  return items
    .filter((item) => {
      const manualResolution = firstRecord(item.manual_resolution);
      const itemResolutionType = String(manualResolution.resolution_type ?? "");
      const itemRuleId = firstString(item, ["rule_id"]);
      return (resolutionType && itemResolutionType === resolutionType) || (itemRuleId && ruleIds.has(itemRuleId));
    })
    .map(toManualResolutionIssue)
    .filter((issue, index, issues) => {
      const key = manualResolutionIssueKey(issue);
      return issues.findIndex((candidate) => manualResolutionIssueKey(candidate) === key) === index;
    });
}

function toManualResolutionIssue(item: Record<string, unknown>): ManualResolutionIssue {
  const student = String(item.student ?? "论文");
  const failures = readFailures(item);
  const details = readFailureDetails(item);
  const failureCount = String(item.failure_count ?? (failures.length ? failures.length : "-"));
  return {
    ruleId: firstString(item, ["rule_id"]),
    location: buildIssueLocation(student, item, failures),
    target: buildIssueTarget(item, failures, failureCount),
    recommendation: manualResolutionIssueRecommendation(item),
    expected: firstStringFromRecords(details, ["expected"]),
    actual: firstStringFromRecords(details, ["actual"]),
    blockIndexes: buildIssueBlockIndexes(item, failures)
  };
}

function manualResolutionIssueKey(issue: ManualResolutionIssue) {
  return [
    issue.ruleId,
    issue.location,
    issue.target,
    issue.expected,
    issue.actual,
    issue.blockIndexes.join(",")
  ].join("|");
}

function manualResolutionIssueRecommendation(item: Record<string, unknown>) {
  const ruleId = firstString(item, ["rule_id"]);
  if (ruleId === EMPTY_HEADING_CONTENT_RULE_ID) {
    return "处理建议：先确认源稿是否确实缺正文；若缺失，补写正文、删除该标题或并入相邻小节；若源稿已有正文，修正结构归属后复跑。";
  }
  const manualResolution = firstRecord(item.manual_resolution);
  const nextAction = firstString(manualResolution, ["next_action"]);
  const recommendedAction = firstString(item, ["recommended_action", "suggested_action"]);
  return nextAction || recommendedAction;
}

function stringList(value: unknown) {
  return Array.isArray(value) ? value.map((item) => String(item)).filter(Boolean) : [];
}

function labelMissingParseField(value: string) {
  const labels: Record<string, string> = {
    paper_structure_tree_path: "paper-structure-tree.json"
  };
  return labels[value] ?? value;
}

function toVerificationRows(status: GeneratedVerificationStatus, student: string, item: Record<string, unknown>) {
  const displayItem = displayRecordForComparisonItem(item);
  if (displayItem.rule_id === "figure_asset.preservation.source_image_present" && Array.isArray(displayItem.failure_details)) {
    const failures = readFailures(displayItem);
    return displayItem.failure_details.map((detail, index) => {
      const singleDetail = detail && typeof detail === "object" && !Array.isArray(detail) ? detail as Record<string, unknown> : {};
      return toVerificationRow(status, student, {
        ...displayItem,
        failure_count: 1,
        failures: failures[index] ? [failures[index]] : [],
        failure_details: [singleDetail],
        caption_text: singleDetail.caption_text ?? displayItem.caption_text
      });
    });
  }
  const failures = readFailures(displayItem);
  const failureDetails = readFailureDetails(displayItem);
  const expandedCount = Math.max(
    failuresGroupedAsSingleIssue(displayItem) ? 0 : failures.length,
    failureDetails.length
  );
  if (expandedCount > 1) {
    return Array.from({ length: expandedCount }, (_, index) => {
      const singleDetail = failureDetails[index] ?? {};
      const singleFailure = failures[index];
      return toVerificationRow(status, student, {
        ...displayItem,
        failure_count: 1,
        failures: singleFailure ? [singleFailure] : [],
        failure_details: Object.keys(singleDetail).length > 0 ? [singleDetail] : [],
        caption_text: singleDetail.caption_text ?? displayItem.caption_text
      });
    });
  }
  return [toVerificationRow(status, student, displayItem)];
}

function failuresGroupedAsSingleIssue(item: Record<string, unknown>) {
  return firstString(item, ["rule_id"]) === "reference_entries.content.cited_in_body";
}

function displayRecordForComparisonItem(item: Record<string, unknown>) {
  const generated = firstRecord(item.generated);
  const source = firstRecord(item.source);
  if (!generated.rule_id && !source.rule_id) return item;
  return {
    ...source,
    ...generated,
    rule_id: generated.rule_id ?? source.rule_id ?? item.rule_id,
    source_failure_count: source.failure_count,
    generated_failure_count: generated.failure_count,
    source_failures: readFailures(source),
    generated_failures: readFailures(generated),
    source_failure_details: readFailureDetails(source),
    generated_failure_details: readFailureDetails(generated)
  };
}

function toVerificationRow(status: GeneratedVerificationStatus, student: string, item: Record<string, unknown>) {
  const ruleId = String(item.rule_id ?? "");
  const failures = readFailures(item);
  const description = buildIssueDescription(item, failures);
  const failureCount = String(item.failure_count ?? (failures.length ? failures.length : "-"));
  const blockIndexes = buildIssueBlockIndexes(item, failures);
  const location = buildIssueLocation(student, item, failures);
  const target = buildIssueTarget(item, failures, failureCount);
  const fixGateLabel = buildFixGateLabel(item);
  return {
    id: `${status}:${student}:${ruleId}:${blockIndexes.join(",")}:${location}:${target}:${description}:${failureCount}:${fixGateLabel}`,
    status,
    source: student,
    ruleId,
    fixGateLabel,
    failureCount,
    blockIndexes,
    structureNodeId: undefined,
    location,
    target,
    description,
    aiEvidence: buildAiEvidence(item)
  };
}

function toStructureVerificationRow(student: string, item: Record<string, unknown>): GeneratedVerificationRow {
  const issueType = String(item.issue_type ?? "structure_mismatch");
  const sourceUnit = firstRecord(item.source_unit);
  const generatedUnit = firstRecord(item.generated_unit);
  const sourceBinding = firstRecord(item.source_binding);
  const generatedBinding = firstRecord(item.generated_binding);
  const blockIndexes = uniqueNumbers([
    sourceUnit.start_block,
    generatedUnit.start_block,
    sourceBinding.caption_block_index,
    sourceBinding.object_block_index,
    generatedBinding.caption_block_index,
    generatedBinding.object_block_index,
  ]);
  const location =
    structureIssueLocation(student, item, sourceUnit, generatedUnit, sourceBinding, generatedBinding);
  const target = structureIssueTarget(item, sourceUnit, generatedUnit, sourceBinding, generatedBinding);
  const relatedIssueCount = Number(item.related_issue_count ?? 1);
  const description = [
    structureIssueDescription(item, sourceUnit, generatedUnit, sourceBinding, generatedBinding),
    relatedIssueCount > 1 ? `同一根因合并 ${relatedIssueCount} 个结构检查项。` : ""
  ].filter(Boolean).join(" ");
  return {
    id: `结构未对齐:${student}:${String(item.root_cause_key ?? issueType)}:${location}:${target}`,
    status: "结构未对齐",
    source: student,
    ruleId: `generated_structure.${issueType}`,
    failureCount: String(relatedIssueCount || 1),
    blockIndexes,
    structureNodeId: structureIssueNodeId(item, sourceUnit, generatedUnit),
    location,
    target,
    description,
  };
}

function structureIssueNodeId(
  item: Record<string, unknown>,
  sourceUnit: Record<string, unknown>,
  generatedUnit: Record<string, unknown>
) {
  const sourcePath = String(sourceUnit.path ?? item.source_path ?? "");
  if (sourcePath) return sourcePath;
  const parentPath = String(item.parent_path ?? "");
  if (parentPath.startsWith("chapters[") || parentPath.includes(".sections[") || parentPath.includes(".subsections[")) {
    return parentPath;
  }
  const generatedPath = String(generatedUnit.path ?? item.generated_path ?? "");
  return generatedPath;
}

function structureIssueLocation(
  student: string,
  item: Record<string, unknown>,
  sourceUnit: Record<string, unknown>,
  generatedUnit: Record<string, unknown>,
  sourceBinding: Record<string, unknown>,
  generatedBinding: Record<string, unknown>
) {
  const issueType = String(item.issue_type ?? "");
  if (issueType === "caption_binding_mismatch") {
    const binding = Object.keys(sourceBinding).length ? sourceBinding : generatedBinding;
    const block = firstString(binding, ["caption_block_index"]);
    const captionText = firstString(binding, ["caption_text"]);
    const kind = firstString(binding, ["caption_kind"]);
    const parts = [
      block ? `位置：块 ${block}` : "",
      kind ? `类型：${kind === "figure" ? "图题" : kind === "table" ? "表题" : kind}` : "",
      captionText ? `题注：${captionText}` : "",
    ].filter(Boolean);
    return parts.join(" / ") || "结构路径未提供";
  }
  const sourcePath = String(sourceUnit.path ?? item.source_path ?? "");
  const generatedPath = String(generatedUnit.path ?? item.generated_path ?? "");
  const sourceLocation = structureUnitLocationLabel(sourceUnit, sourcePath);
  const generatedLocation = structureUnitLocationLabel(generatedUnit, generatedPath);
  const parts = [
    sourceLocation && generatedLocation && sourceLocation === generatedLocation && sourcePath === generatedPath
      ? `位置：${sourceLocation}`
      : "",
    sourceLocation && !(sourceLocation === generatedLocation && sourcePath === generatedPath) ? `源位置：${sourceLocation}` : "",
    generatedLocation && !(sourceLocation === generatedLocation && sourcePath === generatedPath) ? `生成位置：${generatedLocation}` : "",
  ].filter(Boolean);
  return unique(parts).join(" / ") || "结构路径未提供";
}

function structureUnitLocationLabel(unit: Record<string, unknown>, fallbackPath: string) {
  const number = String(unit.number ?? "").trim();
  const title = String(unit.title ?? "").trim();
  if (number && title) return `${number} ${title}`;
  if (number) return number;
  if (title) return title;
  return fallbackPath;
}

function structureIssueTarget(
  item: Record<string, unknown>,
  sourceUnit: Record<string, unknown>,
  generatedUnit: Record<string, unknown>,
  sourceBinding: Record<string, unknown>,
  generatedBinding: Record<string, unknown>
) {
  const issueType = String(item.issue_type ?? "");
  if (issueType === "caption_binding_mismatch") {
    const binding = Object.keys(sourceBinding).length ? sourceBinding : generatedBinding;
    const changeKind = String(item.change_kind ?? "");
    const captionRole = firstString(binding, ["caption_role"]);
    const captionText = firstString(binding, ["caption_text"]);
    const objectBlock = firstString(binding, ["object_block_index"]);
    const classification = firstString(binding, ["classification"]);
    const parts = [
      `结构类型：${captionRole || "unknown"}`,
      captionText ? `标题：${captionText}` : "",
      changeKind ? `变化：${changeKind}` : "",
      classification ? `判定：${classification}` : "",
      objectBlock ? `对象块：${objectBlock}` : "对象块：未找到",
    ].filter(Boolean);
    return parts.join("；");
  }
  const preferred = Object.keys(sourceUnit).length ? sourceUnit : generatedUnit;
  const title = String(preferred.title ?? "-");
  const number = String(preferred.number ?? "");
  const unitType = String(preferred.type ?? "");
  const parts = [
    `结构类型：${unitType || "unknown"}`,
    number ? `编号：${number}` : "",
    title ? `标题：${title}` : "",
    issueType === "content_children_mismatch" ? `源子项数：${String(item.source_child_count ?? "-")}` : "",
    issueType === "content_children_mismatch" ? `生成子项数：${String(item.generated_child_count ?? "-")}` : "",
    issueType === "caption_binding_mismatch" ? `源绑定：${String((item.source_binding as Record<string, unknown> | undefined)?.bound ?? "-")}` : "",
    issueType === "caption_binding_mismatch" ? `生成绑定：${String((item.generated_binding as Record<string, unknown> | undefined)?.bound ?? "-")}` : "",
    issueType === "parent_mismatch" ? `源父级：${String(item.source_parent_identity_key ?? "-")}` : "",
    issueType === "parent_mismatch" ? `生成父级：${String(item.generated_parent_identity_key ?? "-")}` : "",
  ].filter(Boolean);
  return parts.join("；");
}

function structureIssueDescription(
  item: Record<string, unknown>,
  sourceUnit: Record<string, unknown>,
  generatedUnit: Record<string, unknown>,
  sourceBinding: Record<string, unknown>,
  generatedBinding: Record<string, unknown>
) {
  const issueType = String(item.issue_type ?? "");
  if (issueType === "missing_unit") {
    return `生成稿缺少源论文中的结构单元：${String(sourceUnit.path ?? "-")}。`;
  }
  if (issueType === "unexpected_unit") {
    return `生成稿出现源论文中不存在的结构单元：${String(generatedUnit.path ?? "-")}。`;
  }
  if (issueType === "parent_mismatch") {
    return `结构单元仍存在，但父子归属发生漂移，可能导致正文挂到错误章节下。`;
  }
  if (issueType === "order_mismatch") {
    return `同级结构顺序与源论文不一致，生成稿目录或正文展开顺序可能错位。`;
  }
  if (issueType === "field_mismatch") {
    const changed = Array.isArray(item.changed_fields)
      ? item.changed_fields.map((value) => structureFieldLabel(String(value))).join("、")
      : "";
    const changes = structureFieldChangeSummaries(item, sourceUnit, generatedUnit);
    return [
      `结构字段与源论文不一致：${changed || "字段变化"}。`,
      changes.length > 0 ? `具体变化：${changes.join("；")}。` : ""
    ].filter(Boolean).join("");
  }
  if (issueType === "content_children_mismatch") {
    return `结构单元下的内容子项序列与源论文不一致，常见于参考文献、列表或正文条目被重复、丢失或错序。`;
  }
  if (issueType === "caption_binding_mismatch") {
    const binding = Object.keys(sourceBinding).length ? sourceBinding : generatedBinding;
    const changeKind = String(item.change_kind ?? "");
    const captionText = firstString(binding, ["caption_text"]);
    const reason = firstString(binding, ["reason"]);
    const sourceOrGenerated = Object.keys(sourceBinding).length ? "源论文" : "生成稿";
    const prefix =
      changeKind === "missing_generated_binding"
        ? `源论文中的题注${captionText ? `「${captionText}」` : ""}在生成稿里没有找到对应绑定`
        : changeKind === "unexpected_generated_binding"
          ? `生成稿新增了题注${captionText ? `「${captionText}」` : ""}，但源论文里没有对应绑定`
          : `图表题注与对象的绑定关系与源论文不一致`;
    const reasonText =
      reason === "nearby_object_not_found_in_structure_tree"
        ? `${sourceOrGenerated}结构树里没有找到相邻对象`
        : reason || "";
    return [prefix, reasonText].filter(Boolean).join("，") + "。";
  }
  return "生成稿结构与源论文不对齐。";
}

function readFailures(item: Record<string, unknown>) {
  return Array.isArray(item.failures) ? item.failures.map((value) => String(value)).filter(Boolean) : [];
}

function buildIssueLocation(student: string, item: Record<string, unknown>, failures: string[]) {
  const details = readFailureDetails(item);
  const firstDetail = details[0] ?? {};
  const chapterPath = buildIssueChapterPath(item, details, failures);
  const ruleId = firstString(item, ["rule_id"]);
  const nodeId = firstString(item, ["node_id"]);
  const blockIndexes = buildIssueBlockIndexes(item, failures);
  const explicitBlockLocation = blockIndexes.length > 0 ? `位置：块 ${blockIndexes.join("、")}` : "";
  const structuralScope = structuralScopeLabel(ruleId, nodeId, failures);
  const parts = [
    ruleId === "reference_entries.content.cited_in_body" ? "参考文献" : "",
    structuralScope,
    firstString(firstDetail, ["region_label"]),
    chapterPath,
    firstStringFromRecords(details, ["caption_text"]) ? `题注：${firstStringFromRecords(details, ["caption_text"])}` : "",
    readableLocationFromFailures(failures),
    !chapterPath ? explicitBlockLocation : ""
  ].filter(Boolean);
  return unique(parts).join(" / ") || "未提供章节定位";
}

function buildIssueTarget(item: Record<string, unknown>, failures: string[], failureCount: string) {
  const details = readFailureDetails(item);
  const chapterPath = buildIssueChapterPath(item, details, failures);
  const ruleId = firstString(item, ["rule_id"]);
  if (ruleId === EMPTY_HEADING_CONTENT_RULE_ID) {
    return buildEmptyHeadingContentTarget(item, details, failures);
  }
  const nodeId = firstString(item, ["node_id"]);
  const caption = firstString(item, [
    "caption_text",
    "caption",
    "table_caption",
    "table_title",
    "figure_caption",
    "figure_title",
    "object_title",
    "title"
  ]) || firstStringFromRecords(details, ["caption_text"]);
  const role = humanRole(firstString(item, ["role", "content_role", "caption_role"]) || firstStringFromRecords(details, ["role"]));
  const text = firstStringFromRecords(details, ["text"]) || textFromFailures(failures);
  const blockIndexes = buildIssueBlockIndexes(item, failures);
  const missingChildren = failures.map(missingStructureChildLabel).filter(Boolean);
  const missingSignatureAssets = failures.map(signatureFailureLabel).filter(Boolean);
  const structuralScope = structuralScopeLabel(ruleId, nodeId, failures).replace(/^位置：/, "");
  const fallbackChapter = ruleId === "reference_entries.content.cited_in_body"
    ? ""
    : signatureScopeLabel(ruleId, nodeId)
      ? signatureScopeLabel(ruleId, nodeId)
    : structuralScope
      ? `结构范围：${structuralScope}`
    : missingChildren.length > 0
      ? `结构范围：${structuralNodeLabel(nodeId) || "全局结构节点"}`
      : blockIndexes.length > 0
      ? `章节：未落到章节树（可先按块 ${blockIndexes.join("、")} 回看）`
      : "章节：未定位（需回到结构解析确认）";
  const objectParts = [
    ruleId === "reference_entries.content.cited_in_body" ? "参考文献引用关系" : "",
    chapterPath || fallbackChapter,
    missingChildren.length > 0 ? `缺失节点：${missingChildren.join("、")}` : "",
    missingSignatureAssets.length > 0 ? `缺失签名项：${missingSignatureAssets.join("、")}` : "",
    caption ? `题注：${caption}` : "",
    text && text !== caption ? `片段：${text}` : "",
    role ? `角色：${role}` : "",
    `失败对象：${failureCount}`
  ].filter(Boolean);
  return unique(objectParts).join("；") || "需要回到结构解析确认定位";
}

function buildIssueChapterPath(item: Record<string, unknown>, details: Array<Record<string, unknown>>, failures: string[]) {
  const chapter = firstString(item, ["chapter_title", "chapterTitle", "chapter_name", "chapter", "parent_chapter_title"]) ||
    firstStringFromRecords(details, ["chapter_title", "chapter"]) ||
    firstMatch(failures, /(?:^|:)chapter(?:_title)?:([^:]+)/);
  const section = firstString(item, ["section_title", "sectionTitle", "section_name", "section", "parent_section_title", "heading_title", "heading"]) ||
    firstStringFromRecords(details, ["section_title", "section"]) ||
    firstMatch(failures, /(?:^|:)section(?:_title)?:([^:]+)/);
  const parts = [
    chapter ? `章节：${chapter}` : "",
    section ? `小节：${section}` : ""
  ].filter(Boolean);
  return parts.join(" / ");
}

function buildIssueDescription(item: Record<string, unknown>, failures: string[]) {
  if (firstString(item, ["rule_id"]) === EMPTY_HEADING_CONTENT_RULE_ID) {
    return buildEmptyHeadingContentDescription(item, failures);
  }
  const ruleDescription = firstString(item, ["rule_description", "description"]) || firstString(item, ["node_id"]) || "规则检查问题";
  const evidence = failureEvidence(failures);
  const diagnosis = failureDiagnosis(item, failures);
  const aiEvidence = buildAiEvidence(item);
  const comparison = comparisonEvidence(item);
  const recommendedAction = firstString(item, ["recommended_action", "suggested_action"]);
  const normalizedRuleDescription = ruleDescription.replace(/[。；;,\s]+$/g, "");
  return [normalizedRuleDescription, diagnosis, evidence, recommendedAction, aiEvidence, comparison].filter(Boolean).join("。");
}

function buildFixGateLabel(item: Record<string, unknown>) {
  const fixGate = firstRecord(item.fix_gate);
  const strategy = firstString(item, ["fix_strategy"]) || firstString(fixGate, ["fix_strategy"]);
  const disposition = firstString(fixGate, ["disposition"]);
  const requiresHumanApproval = booleanField(item, "requires_human_approval")
    || booleanField(fixGate, "approval_required")
    || disposition === "manual_approval_required";
  const autoApply = booleanField(item, "auto_apply_fix") || booleanField(fixGate, "auto_apply");
  const allowAiSuggestion = booleanField(fixGate, "allow_ai_suggestion");
  if (!requiresHumanApproval && !autoApply && !strategy && !allowAiSuggestion) return "";
  if (firstString(item, ["rule_id"]) === EMPTY_HEADING_CONTENT_RULE_ID) {
    return requiresHumanApproval ? "待确认：标题下无正文" : "标题内容待核对";
  }
  const labels = [
    requiresHumanApproval ? "需人工批准" : autoApply ? "可自动修复" : "",
    strategy === "block_for_asset" ? "补齐签名资产" : "",
    strategy === "manual_rewrite_abstract_or_keywords" ? "人工改写摘要/关键词" : "",
    allowAiSuggestion ? "可由 AI 给出建议" : "",
  ].filter(Boolean);
  if (labels.length > 0) return unique(labels).join(" / ");
  return strategy ? `策略：${strategy}` : "";
}

function buildEmptyHeadingContentTarget(
  item: Record<string, unknown>,
  details: Array<Record<string, unknown>>,
  failures: string[]
) {
  const detail = details[0] ?? {};
  const role = humanRole(firstString(detail, ["role"]) || firstString(item, ["role", "content_role"]));
  const block = firstString(detail, ["block_index", "line_number"]) || firstMatch(failures, /(?:^|:)block:(\d+)(?::|$)/);
  const heading = firstString(detail, ["heading_title", "section_title", "text"]) || textFromFailures(failures);
  const childCount = firstString(detail, ["child_count", "content_child_count"]) || "0";
  const nextNumber = firstString(detail, ["next_sibling_number"]) || firstMatch(failures, /next_sibling=([^:]+)/);
  const nextTitle = firstString(detail, ["next_sibling_title"]);
  const nextBlock = firstString(detail, ["next_sibling_block"]) || firstMatch(failures, /next_sibling_block=(\d+)/);
  const nextHeading = [nextNumber, nextTitle].filter(Boolean).join(" ").trim();
  const parts = [
    role ? `当前识别：${role}` : "当前识别：标题",
    heading ? `标题：${heading}` : "",
    block ? `标题块：${block}` : "",
    `识别到的子内容：${childCount} 项`,
    nextHeading ? `下一同级标题：${nextHeading}${nextBlock ? `（块 ${nextBlock}）` : ""}` : ""
  ].filter(Boolean);
  return unique(parts).join("；") || "当前标题下未识别到正文内容";
}

function buildEmptyHeadingContentDescription(item: Record<string, unknown>, failures: string[]) {
  const details = readFailureDetails(item);
  const detail = details[0] ?? {};
  const heading = firstString(detail, ["heading_title", "section_title", "text"]) || textFromFailures(failures) || "该标题";
  const expected = firstString(detail, ["expected"]);
  const actual = firstString(detail, ["actual"]);
  const recommendedAction = firstString(item, ["recommended_action", "suggested_action"]);
  const manualResolution = firstRecord(item.manual_resolution);
  const nextAction = firstString(manualResolution, ["next_action"]);
  const action = recommendedAction.includes("人工确认该标题")
    ? recommendedAction
    : "先人工确认源稿是否确实缺正文；若缺失，补写正文、删除标题或并入相邻小节；若源稿已有正文，返回结构解析证据修正归属后复跑。";
  const parts = [
    `问题：${heading} 是标题节点，但当前结构树没有给它挂载正文、列表、图、表、公式或代码块。`,
    expected ? `规则要求：${expected}` : "",
    actual ? `当前识别：${actual}` : "",
    `处理建议：${action}`,
    nextAction && nextAction.includes("确认该标题") && nextAction !== action ? `人工后续：${nextAction}` : ""
  ].filter(Boolean);
  return parts.join(" ");
}

function buildIssueBlockIndexes(item: Record<string, unknown>, failures: string[]) {
  const details = readFailureDetails(item);
  const values = [
    ...details.map((detail) => detail.block_index),
    ...details.map((detail) => detail.line_number),
    ...failures.map((failure) => firstMatch([failure], /(?:^|:)block:(\d+)(?::|$)/))
  ];
  return uniqueNumbers(values);
}

function firstString(item: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = item[key];
    if (value === undefined || value === null) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return "";
}

function firstStringFromRecords(items: Array<Record<string, unknown>>, keys: string[]) {
  for (const item of items) {
    const value = firstString(item, keys);
    if (value) return value;
  }
  return "";
}

function booleanField(item: Record<string, unknown>, key: string) {
  const value = item[key];
  if (value === true) return true;
  if (typeof value === "string") return value.toLowerCase() === "true";
  return false;
}

function readFailureDetails(item: Record<string, unknown>) {
  return Array.isArray(item.failure_details)
    ? item.failure_details.filter((value): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value))
    : [];
}

function structureFieldChangeSummaries(
  item: Record<string, unknown>,
  sourceUnit: Record<string, unknown>,
  generatedUnit: Record<string, unknown>
) {
  const fieldChanges = firstRecord(item.field_changes);
  const changedFields = Array.isArray(item.changed_fields)
    ? item.changed_fields.map((value) => String(value)).filter(Boolean)
    : [];
  const fields = unique([...Object.keys(fieldChanges), ...changedFields]);
  return fields.map((field) => {
    const change = firstRecord(fieldChanges[field]);
    const before = structureFieldValue(field, change.before ?? sourceUnit[field]);
    const after = structureFieldValue(field, change.after ?? generatedUnit[field]);
    const label = structureFieldLabel(field);
    if (!before && !after) return label;
    return `${label}：源稿「${before || "空"}」，生成稿「${after || "空"}」`;
  }).filter(Boolean);
}

function structureFieldValue(field: string, value: unknown) {
  if (value === undefined || value === null) return "";
  const text = String(value).trim();
  if (!text) return "";
  return field === "role" ? humanRole(text) : text;
}

function structureFieldLabel(field: string) {
  const labels: Record<string, string> = {
    title: "标题",
    number: "编号",
    role: "角色",
    type: "结构类型"
  };
  return labels[field] ?? field;
}

function humanRole(role: string) {
  const cleaned = role.trim();
  if (!cleaned) return "";
  const tokens = cleaned.split(/\s+/);
  const lastToken = tokens[tokens.length - 1] ?? cleaned;
  const labels: Record<string, string> = {
    table_caption: "表标题",
    figure_caption: "图标题",
    table_body: "表格",
    figure_body: "图片",
    database_table: "表格",
    blank: "空段落",
    code_table: "代码框",
    abstract_zh_keywords: "中文关键词",
    abstract_en_keywords: "英文关键词",
    chapter_heading: "一级标题",
    section_heading: "二级标题",
    subsection_heading: "三级标题",
    section_body: "正文段落",
    subsection_body: "正文段落",
    chapter_lead_text: "章节正文"
  };
  return labels[lastToken] ?? cleaned;
}

function readableLocationFromFailures(failures: string[]) {
  const chapter = firstMatch(failures, /(?:^|:)chapter:([^:]+)/);
  const section = firstMatch(failures, /(?:^|:)section:([^:]+)/);
  const parts = [
    chapter ? `章节 ${chapter}` : "",
    section ? `小节 ${section}` : ""
  ].filter(Boolean);
  return parts.join(" / ");
}

function textFromFailures(failures: string[]) {
  return firstMatch(failures, /(?:^|:)text=([^:]+)/) || firstMatch(failures, /(?:^|:)actual=([^:]+)/) || "";
}

function failureEvidence(failures: string[]) {
  const missingChildren = failures.map(missingStructureChildLabel).filter(Boolean);
  if (missingChildren.length > 0) return `缺失结构节点：${missingChildren.join("、")}`;
  const signatureFailures = failures.map(signatureFailureLabel).filter(Boolean);
  if (signatureFailures.length > 0) return `签名页缺失：${signatureFailures.join("、")}`;
  const missingCitations = failures.map(missingBodyCitationLabel).filter(Boolean);
  if (missingCitations.length > 0) return `未引用序号：${missingCitations.join("、")}`;
  const outOfRangeCitations = failures.map(citationWithoutReferenceLabel).filter(Boolean);
  if (outOfRangeCitations.length > 0) return `越界引用：${outOfRangeCitations.join("、")}`;
  const missingKeywords = failures.map(keywordMissingFromAbstractLabel).filter(Boolean);
  if (missingKeywords.length > 0) return `未被摘要正文支撑的关键词：${missingKeywords.join("、")}`;
  const figureBindings = failures.map(figureBindingLabel).filter(Boolean);
  if (figureBindings.length > 0) return `图文绑定失败：${figureBindings.join("；")}`;
  const captionFormats = failures.map(captionFormatLabel).filter(Boolean);
  if (captionFormats.length > 0) return `题注格式差异：${captionFormats.join("；")}`;
  const continuedCaptions = failures.map(continuedCaptionLabel).filter(Boolean);
  if (continuedCaptions.length > 0) return `续表题注格式差异：${continuedCaptions.join("；")}`;
  const samples = failures.slice(0, 2).map((failure) => humanizeFailure(failure)).filter(Boolean);
  return samples.length > 0 ? `示例：${samples.join("；")}` : "";
}

function failureDiagnosis(item: Record<string, unknown>, failures: string[]) {
  const ruleId = firstString(item, ["rule_id"]);
  if (
    ruleId === "back_matter.structure.required_children"
    || ruleId === "acknowledgements.structure.required_children"
    || ruleId === "references.structure.required_children"
    || ruleId === "chapter.structure.required_children"
  ) {
    const nodeId = firstString(item, ["node_id"]);
    const missingChildren = failures.map(missingStructureChildLabel).filter(Boolean);
    const chapterName = firstMatch(failures, /(?:^|:)chapter:([^:]+)/);
    const scope = ruleId === "chapter.structure.required_children"
      ? (chapterName ? `章节 ${chapterName}` : "章节")
      : (structuralNodeLabel(nodeId) || "当前结构节点");
    return missingChildren.length > 0
      ? `原因：${scope}缺少规则要求的子节点 ${missingChildren.join("、")}`
      : `原因：${scope}缺少规则要求的后置结构节点`;
  }
  if (ruleId.includes("keywords_in_abstract")) {
    return "原因：关键词列表中的部分词没有在摘要正文中逐字出现或被规则判定为缺少明确语义支撑";
  }
  if (ruleId === "figure_body.binding.nearby_figure_caption") {
    return "原因：被检查对象进入了图对象绑定规则，但相邻位置没有图标题，或只找到了表标题；若该块实际是表格/续表，应修正结构角色，若实际是图片，应补齐相邻图标题";
  }
  if (ruleId === "figure_caption.numbering.figure_prefix") {
    return "原因：图编号和标题正文之间缺少规则要求的空格";
  }
  if (ruleId === "reference_entries.content.cited_in_body") {
    return "原因：参考文献表中存在条目编号，但正文未出现对应引用编号";
  }
  if (ruleId === "figure_caption.binding.nearby_figure") {
    const outOfWindow = failures
      .map((failure) => {
        const text = firstMatch([failure], /(?:^|:)text=([^:]+)/);
        const block = firstMatch([failure], /(?:^|:)block:(\d+)(?::|$)/);
        const classification = firstMatch([failure], /classification=([^:]+)/);
        if (!block) return "";
        if (classification === "object_distance_exceeds_window") {
          return `块 ${block} 的图标题${text ? `「${text}」` : ""}在同章 3 块窗口内没有找到对应图片对象，已发现的匹配对象超出允许距离`;
        }
        return `块 ${block} 的图标题${text ? `「${text}」` : ""}没有找到可绑定的图片对象`;
      })
      .filter(Boolean);
    return outOfWindow.length > 0 ? `原因：${outOfWindow.join("；")}` : "原因：图标题附近没有找到可绑定的图片对象";
  }
  if (ruleId === "table_caption.structure.continued_table_caption") {
    const parts = failures
      .map((failure) => {
        const block = firstMatch([failure], /(?:^|:)block:(\d+)(?::|$)/);
        const previous = firstMatch([failure], /previous_table_block=(\d+)/);
        return block
          ? `块 ${block} 的表格前缺少续表标题${previous ? `（上一段表格块 ${previous}）` : ""}`
          : "";
      })
      .filter(Boolean);
    return parts.length > 0 ? `原因：${parts.join("；")}` : "原因：跨页续表前缺少规则要求的续表标题";
  }
  if (ruleId === "abstract_zh_en.ai.semantic_consistency") {
    const ratio = firstMatch(failures, /abstract_length_ratio=([0-9.]+)/);
    const expected = firstMatch(failures, /expected=([0-9.\-]+)/);
    return ratio && expected
      ? `原因：中英文摘要长度比例为 ${ratio}，超出规则允许区间 ${expected}`
      : "原因：中英文摘要在主题或长度比例上被判定为不一致";
  }
  if (failures.some((failure) => failure.includes("continued_caption_prefix_expected"))) {
    return "原因：续表题注没有使用规则要求的前缀格式";
  }
  return "";
}

function comparisonEvidence(item: Record<string, unknown>) {
  const source = firstString(item, ["source_failure_count"]);
  const generated = firstString(item, ["generated_failure_count"]);
  if (!source && !generated) return "";
  if (source && generated && source !== generated) return `对比：源稿失败 ${source} 项，生成稿仍失败 ${generated} 项`;
  return `对比：生成稿仍保留源稿中的 ${generated || source} 项失败`;
}

function buildAiEvidence(item: Record<string, unknown>) {
  const aiReview = firstRecord(item.ai_review);
  const used = String(aiReview.used ?? "").toLowerCase() === "true";
  const providers = Array.isArray(aiReview.providers) ? aiReview.providers.map((value) => String(value)).filter(Boolean) : [];
  const coverage = Array.isArray(item.ai_keyword_coverage) ? item.ai_keyword_coverage : [];
  const uncovered = coverage
    .flatMap((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
      const keywords = (entry as Record<string, unknown>).uncovered_keywords;
      return Array.isArray(keywords)
        ? keywords.map((keyword) => firstString(keyword && typeof keyword === "object" && !Array.isArray(keyword) ? keyword as Record<string, unknown> : {}, ["keyword"])).filter(Boolean)
        : [];
    });
  const resultIssues = Array.isArray(aiReview.results)
    ? aiReview.results.flatMap((entry) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
        const parsed = firstRecord((entry as Record<string, unknown>).parsed_json);
        const issues = parsed.issues;
        if (Array.isArray(issues)) return issues.map((value) => String(value)).filter(Boolean);
        const reason = firstString(parsed, ["reason", "diagnosis"]);
        return reason ? [reason] : [];
      })
    : [];
  const parts = [
    used ? `AI复核：${providers.length ? providers.join("、") : "已执行"}` : "",
    uncovered.length ? `AI未覆盖关键词：${unique(uncovered).slice(0, 4).join("、")}` : "",
    resultIssues.length ? `AI结论：${unique(resultIssues).slice(0, 2).join("；")}` : ""
  ].filter(Boolean);
  return parts.join("；");
}

function citationLabel(value: string) {
  return value.startsWith("[") ? value : `[${value}]`;
}

function missingBodyCitationLabel(failure: string) {
  const match = failure.match(/^missing_body_citation:(\[[^\]]+\]|\d+)$/);
  return match ? `参考文献 ${citationLabel(match[1])}` : "";
}

function citationWithoutReferenceLabel(failure: string) {
  const match = failure.match(/^citation_without_reference:(\[[^\]]+\]|\d+)$/);
  return match ? `正文引用 ${citationLabel(match[1])}` : "";
}

function keywordMissingFromAbstractLabel(failure: string) {
  const keyword = firstMatch([failure], /(?:^|:)keyword_not_in_abstract:([^:]+)/);
  return keyword ? `「${keyword}」` : "";
}

function figureBindingLabel(failure: string) {
  if (!failure.includes("missing_caption_role=figure_caption")) return "";
  const block = firstMatch([failure], /(?:^|:)block:(\d+)(?::|$)/);
  const captionRole = firstMatch([failure], /nearby_caption_role=([^:]+)/);
  const captionBlock = firstMatch([failure], /caption_block=(\d+)/);
  const captionText = firstMatch([failure], /caption_text=([^:]+)/);
  if (captionText) {
    return `块 ${block || "?"} 附近只匹配到${humanRole(captionRole)}块 ${captionBlock || "?"}「${captionText}」`;
  }
  if (failure.includes("nearby_caption_not_found")) return `块 ${block || "?"} 附近未找到图标题`;
  return "";
}

function captionFormatLabel(failure: string) {
  if (!failure.includes("figure_caption_number_format_invalid")) return "";
  const actual = firstMatch([failure], /(?:^|:)actual=([^:]+)/);
  const expected = firstMatch([failure], /(?:^|:)expected=([^:]+)/);
  if (!actual && !expected) return "";
  return `当前「${actual || "未识别"}」，应为「${expected || "规则格式"}」`;
}

function continuedCaptionLabel(failure: string) {
  const expected = firstMatch([failure], /continued_caption_prefix_expected=([^:]+)/);
  if (!expected) return "";
  const text = firstMatch([failure], /(?:^|:)text=([^:]+)/);
  return `当前「${text || "未识别"}」，应以前缀「${expected || "续表表"}」开头`;
}

function humanizeFailure(failure: string) {
  const missingChild = missingStructureChildLabel(failure);
  if (missingChild) return `缺少结构节点「${missingChild}」`;
  const missingCitation = missingBodyCitationLabel(failure);
  if (missingCitation) return `${missingCitation} 未在正文引用`;
  const outOfRangeCitation = citationWithoutReferenceLabel(failure);
  if (outOfRangeCitation) return `${outOfRangeCitation} 没有对应参考文献条目`;
  const text = firstMatch([failure], /(?:^|:)text=([^:]+)/);
  const actual = firstMatch([failure], /(?:^|:)actual=([^:]+)/);
  const expected = firstMatch([failure], /(?:^|:)expected=([^:]+)/);
  const reason = failure
    .split(":")
    .find((part) => part && !part.startsWith("block") && !part.includes("=") && !/^\d+$/.test(part));
  const parts = [
    reason ? reason.replace(/_/g, " ") : "",
    text ? `文本「${text}」` : "",
    actual ? `实际「${actual}」` : "",
    expected ? `期望「${expected}」` : ""
  ].filter(Boolean);
  return parts.join("，") || failure.slice(0, 120);
}

function firstMatch(values: string[], pattern: RegExp) {
  for (const value of values) {
    const match = value.match(pattern);
    if (match?.[1]) return match[1].trim().slice(0, 120);
  }
  return "";
}

function structuralNodeLabel(nodeId: string) {
  const labels: Record<string, string> = {
    back_matter: "后置部分",
    acknowledgements: "致谢部分",
    references: "参考文献部分",
    chapter: "章节",
    abstract_zh: "中文摘要",
    abstract_zh_body: "中文摘要",
    abstract_zh_keywords: "中文关键词",
    abstract_en: "英文摘要",
    abstract_en_body: "英文摘要",
    abstract_en_keywords: "英文关键词",
    originality_commitment: "独创性承诺",
    originality_commitment_signatures: "独创性承诺签名区",
    copyright_authorization: "版权使用授权书",
    copyright_authorization_signatures: "版权使用授权书签名区",
  };
  return labels[nodeId] ?? nodeId;
}

function structuralScopeLabel(ruleId: string, nodeId: string, failures: string[]) {
  const label = structuralNodeLabel(nodeId);
  if (!label) return "";
  if (/^abstract_(zh|en)(?:_body|_keywords|\.)/.test(ruleId) || /^abstract_(zh|en)(?:_|$)/.test(nodeId)) {
    return `位置：${label}`;
  }
  if (signatureScopeLabel(ruleId, nodeId)) {
    return `位置：${label}`;
  }
  if (ruleId.endsWith(".structure.required_children") || failures.some((failure) => failure.includes("missing_child:"))) {
    return `位置：${label}`;
  }
  return "";
}

function signatureScopeLabel(ruleId: string, nodeId: string) {
  if (!ruleId.includes("signature") && !nodeId.includes("signature")) return "";
  return structuralNodeLabel(nodeId) || "签名页";
}

function signatureFailureLabel(failure: string) {
  const imageSlot = firstMatch([failure], /^missing_signature_image_slot:(.+)$/);
  if (imageSlot) return signatureSlotLabel(imageSlot);
  const fragment = firstMatch([failure], /^missing_signature_fragment:(.+)$/);
  if (fragment) return fragment;
  const imageCount = failure.match(/^signature_image_count:(\d+)<min:(\d+)$/);
  if (imageCount) return `签名图片 ${imageCount[1]}/${imageCount[2]}`;
  const dateCount = failure.match(/^signature_date_count:(\d+)<min:(\d+)$/);
  if (dateCount) return `签名日期 ${dateCount[1]}/${dateCount[2]}`;
  return "";
}

function signatureSlotLabel(value: string) {
  const labels: Record<string, string> = {
    author_signature_image: "作者签名图片",
    advisor_signature_image: "指导教师签名图片",
    advisor_signature_image_1: "指导教师签名图片 1",
    advisor_signature_image_2: "指导教师签名图片 2",
    advisor_confirm_signature_image: "指导教师确认签名图片",
    advisor_confirm_signature_image_1: "指导教师确认签名图片 1",
    advisor_confirm_signature_image_2: "指导教师确认签名图片 2",
  };
  return labels[value] ?? value.replace(/_/g, " ");
}

function missingStructureChildLabel(failure: string) {
  const child = firstMatch([failure], /missing_child:([^:]+)/);
  if (!child) return "";
  const labels: Record<string, string> = {
    acknowledgements: "致谢",
    acknowledgements_title: "致谢标题",
    acknowledgements_body: "致谢正文",
    references: "参考文献",
    references_title: "参考文献标题",
    reference_entries: "参考文献条目",
    section: "二级标题",
    subsection: "三级标题",
    chapter_title: "章节标题",
  };
  return labels[child] ?? child;
}

function unique(values: string[]) {
  return Array.from(new Set(values));
}

function uniqueNumbers(values: unknown[]) {
  const numbers = values
    .filter((value) => value !== undefined && value !== null && String(value).trim() !== "")
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value >= 0);
  return Array.from(new Set(numbers));
}
