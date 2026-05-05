import type { AiRuleReadinessItem, RuleReportPayload, UserMarkDraft } from "../types/workflow";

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
  location: string;
  block_indexes: number[];
  original_excerpt: string;
  reason: string;
  suggested_action: string;
  failure_details: Array<Record<string, unknown>>;
  raw: Record<string, unknown>;
};

export type RuleIssueGroup = {
  severity: RuleIssue["severity"];
  items: RuleIssue[];
};

export function blockedCount(counts: Record<string, unknown>) {
  return Object.entries(counts)
    .filter(([key]) => key.startsWith("blocked_"))
    .reduce((total, [, value]) => total + Number(value || 0), 0);
}

export function extractRuleIssues(report: RuleReportPayload | null): RuleIssue[] {
  const rows: RuleIssue[] = [];
  for (const studentReport of report?.reports ?? []) {
    const student = studentReport.student;
    for (const result of (studentReport.rule_results as Array<Record<string, unknown>> | undefined) ?? []) {
      const status = String(result.status ?? "");
      if (status === "passed" || status.startsWith("not_applicable")) continue;
      const failureDetails = asRecordList(result.failure_details);
      const blockIndexes = uniqueNumbers(failureDetails.map((item) => item.block_index));
      rows.push({
        issue_id: [
          String(student ?? "student"),
          String(result.rule_id ?? "rule"),
          status,
          blockIndexes.join("-") || "no-block"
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
        location: readableLocation(failureDetails, result),
        block_indexes: blockIndexes,
        original_excerpt: readableExcerpt(failureDetails, result),
        reason: readableReason(result),
        suggested_action: suggestedActionForResult(result),
        failure_details: failureDetails,
        raw: result
      });
    }
  }
  return rows.sort((left, right) => {
    if (left.severity_rank !== right.severity_rank) return left.severity_rank - right.severity_rank;
    return String(left.rule_id ?? "").localeCompare(String(right.rule_id ?? ""));
  });
}

export function extractRuleRows(report: RuleReportPayload | null) {
  return extractRuleIssues(report);
}

export function groupRuleIssuesBySeverity(issues: RuleIssue[]): RuleIssueGroup[] {
  const groups: RuleIssueGroup[] = [
    { severity: "严重", items: [] },
    { severity: "较重", items: [] },
    { severity: "一般", items: [] },
    { severity: "提示", items: [] }
  ];
  const bySeverity = new Map(groups.map((group) => [group.severity, group.items]));
  for (const issue of issues) {
    bySeverity.get(issue.severity)?.push(issue);
  }
  return groups.filter((group) => group.items.length > 0);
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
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

function readableLocation(details: Array<Record<string, unknown>>, result: Record<string, unknown>) {
  const first = details[0] ?? {};
  const parts = [
    first.region_label,
    first.chapter_title,
    first.section_title,
    first.role,
    first.block_index !== undefined ? `块 ${String(first.block_index)}` : ""
  ].filter(Boolean);
  if (parts.length > 0) return parts.join(" / ");
  return String(result.node_id || result.category || "未定位到具体段落");
}

function readableExcerpt(details: Array<Record<string, unknown>>, result: Record<string, unknown>) {
  const detailText = details.map((item) => String(item.text ?? "").trim()).find(Boolean);
  if (detailText) return detailText;
  const failures = result.failures;
  if (Array.isArray(failures) && failures.length > 0) return String(failures[0]);
  return String(result.rule_description || "该问题暂无原文片段。");
}

function readableReason(result: Record<string, unknown>) {
  const failures = result.failures;
  if (Array.isArray(failures) && failures.length > 0) return failures.map((item) => String(item)).join("；");
  const status = String(result.status || "未通过");
  const checked = result.checked_target_count;
  if (status.startsWith("blocked")) return "规则检查被前置条件阻断，需要先完成结构确认或补齐检查证据。";
  if (checked === 0) return "规则没有找到可检查对象，可能是论文缺少该部分或结构解析未定位。";
  return `规则状态为 ${status}，需要复核对应格式要求。`;
}

function suggestedActionForResult(result: Record<string, unknown>) {
  const ruleId = String(result.rule_id ?? "");
  const category = String(result.category ?? "");
  const status = String(result.status ?? "");
  if (status.startsWith("blocked")) return "先返回结构确认页处理阻断项，再重新运行规则检查。";
  if (ruleId.includes("reference") || category === "citation") return "检查参考文献与正文引用是否一一对应，必要时补引用或删除未引用条目。";
  if (ruleId.includes("signature")) return "补齐签名、日期或授权页固定内容，完成后重新运行规则检查。";
  if (category === "layout") return "套用模板中的对应段落样式，再用预览确认版式效果。";
  if (category === "structure") return "确认章节、摘要、目录等结构位置是否识别正确，必要时转为标记补规则。";
  if (category === "content") return "补齐缺失文本或按规则调整内容表达，之后生成修复队列。";
  return "生成修复队列查看可自动处理项；无法自动处理时转为标记进入规则库学习。";
}
