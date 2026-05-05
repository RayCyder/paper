import type { AiRuleReadinessItem, RuleReportPayload, UserMarkDraft } from "../types/workflow";

export function blockedCount(counts: Record<string, unknown>) {
  return Object.entries(counts)
    .filter(([key]) => key.startsWith("blocked_"))
    .reduce((total, [, value]) => total + Number(value || 0), 0);
}

export function extractRuleRows(report: RuleReportPayload | null) {
  const rows: Array<Record<string, unknown>> = [];
  for (const studentReport of report?.reports ?? []) {
    const student = studentReport.student;
    for (const result of (studentReport.rule_results as Array<Record<string, unknown>> | undefined) ?? []) {
      const status = String(result.status ?? "");
      if (status === "passed" || status.startsWith("not_applicable")) continue;
      rows.push({
        student,
        rule_id: result.rule_id,
        status: result.status,
        category: result.category,
        level: result.level
      });
    }
  }
  return rows;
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
