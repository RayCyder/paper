import { useMemo, useState } from "react";
import { JsonPreview, Metric } from "../components/common";
import { AiRuleReadinessSummary } from "../components/rules/AiRuleReadinessSummary";
import { RuleCatalogSummary } from "../components/rules/RuleCatalogSummary";
import { RuleReportDrilldown } from "../components/rules/RuleReportDrilldown";
import {
  blockedCount,
  extractRuleIssues,
  groupRuleIssuesByWorkflow,
  summarizeAiRuntimeWarnings,
  type RuleIssue
} from "../lib/rules";
import { buildPaperStructureTree } from "../lib/structure";
import type {
  AiEvidenceAuditPayload,
  AiRuleReadinessPayload,
  FormatRuleCatalogPayload,
  RuleReportPayload,
  StructurePayload,
  UserMarkDraft
} from "../types/workflow";

export function RulesPage({
  catalog,
  report,
  structure,
  aiRuleReadiness,
  aiEvidenceAudit,
  onRun,
  onReloadCatalog,
  onAuditAiRuleReadiness,
  onFixes,
  onDraftMark,
  canRun,
  busy,
  rulesRunning,
  aiRuleReadinessRunning
}: {
  catalog: FormatRuleCatalogPayload | null;
  report: RuleReportPayload | null;
  structure: StructurePayload | null;
  aiRuleReadiness: AiRuleReadinessPayload | null;
  aiEvidenceAudit: AiEvidenceAuditPayload | null;
  onRun: () => void;
  onReloadCatalog: () => void;
  onAuditAiRuleReadiness: () => void;
  onFixes: () => void;
  onDraftMark: (draft: UserMarkDraft) => void;
  canRun: boolean;
  busy: boolean;
  rulesRunning: boolean;
  aiRuleReadinessRunning: boolean;
}) {
  const [selectedIssueId, setSelectedIssueId] = useState("");
  const counts = (report?.batch.status_counts ?? {}) as Record<string, unknown>;
  const ruleIssues = useMemo(() => extractRuleIssues(report), [report]);
  const issueGroups = useMemo(() => groupRuleIssuesByWorkflow(ruleIssues), [ruleIssues]);
  const aiRuntimeWarning = useMemo(() => summarizeAiRuntimeWarnings(report), [report]);
  const structureTree = useMemo(() => buildPaperStructureTree(structure), [structure]);
  const readinessByRuleId = useMemo(() => {
    return new Map((aiRuleReadiness?.rules ?? []).map((item) => [String(item.rule_id ?? ""), item]));
  }, [aiRuleReadiness]);
  const selectedIssue = selectedIssueId
    ? ruleIssues.find((item) => item.issue_id === selectedIssueId) ?? null
    : ruleIssues[0] ?? null;
  const selectedRuleId = String(selectedIssue?.rule_id ?? "");
  const selectedRule = selectedRuleId ? readinessByRuleId.get(selectedRuleId) ?? null : null;
  const evidenceSummary = aiEvidenceAudit?.summary ?? {};
  const highlightedBlocks = new Set(selectedIssue?.block_indexes ?? []);

  return (
    <div className="panel">
      <div className="panelHeader">
        <h2>规则报告</h2>
        <div className="actions">
          <button type="button" onClick={onReloadCatalog}>刷新规则库</button>
          <button type="button" onClick={onAuditAiRuleReadiness} disabled={busy || aiRuleReadinessRunning}>
            {aiRuleReadinessRunning ? "AI 审计中" : "AI 规则审计"}
          </button>
          <button type="button" onClick={onRun} disabled={!canRun || busy || rulesRunning}>
            {rulesRunning ? "规则检查中" : "运行规则"}
          </button>
          <button type="button" onClick={onFixes} disabled={!report}>生成修复队列</button>
        </div>
      </div>
      <RuleCatalogSummary catalog={catalog} />
      <div className="metrics">
        <Metric label="通过" value={counts.passed} />
        <Metric label="失败" value={counts.failed} />
        <Metric label="阻断" value={blockedCount(counts)} />
        <Metric label="不适用" value={counts.not_applicable_no_target} />
      </div>
      {aiRuntimeWarning && (
        <div className="notice warningNotice">
          AI 规则已尝试执行 {aiRuntimeWarning.attemptedRuleCount} 项，
          {aiRuntimeWarning.blockedCount > 0 ? `其中 ${aiRuntimeWarning.blockedCount} 项因 AI 不可用被阻断。` : "但 provider 返回错误。"}
          {aiRuntimeWarning.providerErrors.length > 0 && `错误：${aiRuntimeWarning.providerErrors.join("；")}`}
        </div>
      )}
      <AiRuleReadinessSummary readiness={aiRuleReadiness} />
      {ruleIssues.length > 0 && (
        <RuleReportDrilldown
          issueGroups={issueGroups}
          selectedIssue={selectedIssue}
          selectedRule={selectedRule}
          evidenceSummary={evidenceSummary}
          structureTree={structureTree}
          highlightedBlocks={highlightedBlocks}
          onSelectIssue={(issue: RuleIssue) => setSelectedIssueId(issue.issue_id)}
          onFixes={onFixes}
          onDraftMark={onDraftMark}
          reportReady={Boolean(report)}
        />
      )}
      <details className="rawStructure">
        <summary>规则运行摘要 JSON</summary>
        <JsonPreview value={report?.batch ?? {}} />
      </details>
    </div>
  );
}
