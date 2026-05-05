import { useMemo, useState } from "react";
import { JsonPreview, Metric } from "../components/common";
import { blockedCount, buildRuleMarkDraft, extractRuleRows } from "../lib/rules";
import type {
  AiEvidenceAuditPayload,
  AiRuleReadinessPayload,
  FormatRuleCatalogPayload,
  RuleReportPayload,
  UserMarkDraft
} from "../types/workflow";

export function RulesPage({
  catalog,
  report,
  aiRuleReadiness,
  aiEvidenceAudit,
  onRun,
  onReloadCatalog,
  onAuditAiRuleReadiness,
  onFixes,
  onDraftMark,
  canRun
}: {
  catalog: FormatRuleCatalogPayload | null;
  report: RuleReportPayload | null;
  aiRuleReadiness: AiRuleReadinessPayload | null;
  aiEvidenceAudit: AiEvidenceAuditPayload | null;
  onRun: () => void;
  onReloadCatalog: () => void;
  onAuditAiRuleReadiness: () => void;
  onFixes: () => void;
  onDraftMark: (draft: UserMarkDraft) => void;
  canRun: boolean;
}) {
  const [selectedRuleId, setSelectedRuleId] = useState("");
  const counts = (report?.batch.status_counts ?? {}) as Record<string, unknown>;
  const readinessSummary = aiRuleReadiness?.summary ?? {};
  const catalogSummary = catalog?.summary ?? {};
  const ruleRows = useMemo(() => extractRuleRows(report), [report]);
  const readinessByRuleId = useMemo(() => {
    return new Map((aiRuleReadiness?.rules ?? []).map((item) => [String(item.rule_id ?? ""), item]));
  }, [aiRuleReadiness]);
  const selectedRule = selectedRuleId ? readinessByRuleId.get(selectedRuleId) ?? null : null;
  const selectedRuleRow = selectedRuleId
    ? ruleRows.find((item) => String(item.rule_id ?? "") === selectedRuleId) ?? null
    : null;
  const evidenceSummary = aiEvidenceAudit?.summary ?? {};

  return (
    <div className="panel">
      <div className="panelHeader">
        <h2>规则报告</h2>
        <div className="actions">
          <button type="button" onClick={onReloadCatalog}>刷新规则库</button>
          <button type="button" onClick={onAuditAiRuleReadiness}>AI 规则审计</button>
          <button type="button" onClick={onRun} disabled={!canRun}>运行规则</button>
          <button type="button" onClick={onFixes} disabled={!report}>生成修复队列</button>
        </div>
      </div>
      {catalog && (
        <div className="subpanel">
          <h3>格式规则库</h3>
          <div className="metrics compactMetrics">
            <Metric label="规则数" value={catalogSummary.rule_count ?? catalog.rule_count} />
            <Metric label="节点数" value={catalogSummary.node_count} />
            <Metric label="修复覆盖" value={catalogSummary.repair_covered_rule_count} />
            <Metric label="未覆盖" value={catalogSummary.repair_uncovered_rule_count} />
          </div>
          <JsonPreview
            value={{
              check_method_counts: catalogSummary.check_method_counts,
              engine_counts: catalogSummary.engine_counts,
              ai_usage_counts: catalogSummary.ai_usage_counts,
              readiness_counts: catalogSummary.readiness_counts,
              category_counts: catalogSummary.category_counts
            }}
          />
          <div className="table compactTable">
            {(catalog.items ?? []).slice(0, 12).map((item) => (
              <div className="ruleButton" key={String(item.rule_id ?? "")}>
                <span>{String(item.category ?? "")}</span>
                <strong>{String(item.rule_id ?? "")}</strong>
                <span>{String(item.check_method_type ?? "missing")}</span>
                <span>{String(item.execution_policy?.engine ?? "deterministic")}</span>
                <span>{String(item.ai_readiness?.readiness ?? "")}</span>
                <span>{item.repair_coverage?.covered ? "有修复" : "未覆盖"}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="metrics">
        <Metric label="通过" value={counts.passed} />
        <Metric label="失败" value={counts.failed} />
        <Metric label="阻断" value={blockedCount(counts)} />
        <Metric label="不适用" value={counts.not_applicable_no_target} />
      </div>
      {aiRuleReadiness && (
        <div className="subpanel">
          <h3>AI 规则判定就绪</h3>
          <div className="metrics compactMetrics">
            <Metric label="状态" value={readinessSummary.overall_status} />
            <Metric label="规则数" value={readinessSummary.rule_count} />
            <Metric label="AI 引擎" value={JSON.stringify(readinessSummary.engine_counts ?? {})} />
            <Metric label="就绪分布" value={JSON.stringify(readinessSummary.readiness_counts ?? {})} />
          </div>
          <JsonPreview
            value={{
              issue_counts: readinessSummary.issue_counts,
              warning_counts: readinessSummary.warning_counts,
              ai_usage_counts: readinessSummary.ai_usage_counts,
              audit_path: aiRuleReadiness.audit_path
            }}
          />
        </div>
      )}
      {ruleRows.length > 0 && (
        <div className="split ruleDrilldown">
          <section className="summaryCard">
            <h3>失败与阻断规则</h3>
            <div className="table compactTable">
              {ruleRows.slice(0, 30).map((item) => {
                const ruleId = String(item.rule_id ?? "");
                const readiness = readinessByRuleId.get(ruleId);
                return (
                  <button
                    className={selectedRuleId === ruleId ? "ruleButton active" : "ruleButton"}
                    key={`${String(item.student ?? "")}-${ruleId}-${String(item.status ?? "")}`}
                    type="button"
                    onClick={() => setSelectedRuleId(ruleId)}
                  >
                    <span>{String(item.status ?? "")}</span>
                    <strong>{ruleId}</strong>
                    <span>{String(readiness?.readiness ?? "未审计")}</span>
                  </button>
                );
              })}
            </div>
          </section>
          <section className="summaryCard">
            <div className="sectionHeader">
              <h3>规则详情</h3>
              <button
                type="button"
                onClick={() => {
                  if (!selectedRuleId) return;
                  onDraftMark(buildRuleMarkDraft(selectedRuleRow, selectedRule, evidenceSummary));
                }}
                disabled={!selectedRuleId}
              >
                转为标记
              </button>
            </div>
            <JsonPreview
              value={
                selectedRule
                  ? {
                      rule_id: selectedRule.rule_id,
                      node_id: selectedRule.node_id,
                      category: selectedRule.category,
                      level: selectedRule.level,
                      check_method_type: selectedRule.check_method_type,
                      execution_policy: {
                        engine: selectedRule.engine,
                        ai_usage: selectedRule.ai_usage,
                        fallback: selectedRule.fallback,
                        requires_human_approval: selectedRule.requires_human_approval,
                        auto_apply_fix: selectedRule.auto_apply_fix
                      },
                      ai_readiness: {
                        readiness: selectedRule.readiness,
                        issues: selectedRule.issues,
                        warnings: selectedRule.warnings,
                        ai_contract: selectedRule.ai_contract
                      },
                      fix_policy: selectedRule.fix_policy,
                      evidence_packet_audit: aiEvidenceAudit
                        ? {
                            overall_status: evidenceSummary.overall_status,
                            readiness_counts: evidenceSummary.readiness_counts,
                            issue_counts: evidenceSummary.issue_counts,
                            target_locator_counts: evidenceSummary.target_locator_counts
                          }
                        : "未运行 AI 证据审计"
                    }
                  : { hint: "选择左侧失败或阻断规则查看详情" }
              }
            />
          </section>
        </div>
      )}
      <JsonPreview value={report?.batch ?? {}} />
    </div>
  );
}
