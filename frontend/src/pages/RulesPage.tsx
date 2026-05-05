import { useMemo, useState } from "react";
import { JsonPreview, Metric } from "../components/common";
import { AiRuleReadinessSummary } from "../components/rules/AiRuleReadinessSummary";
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
  FixPreviewPayload,
  FixQueuePayload,
  FormatRuleCatalogPayload,
  RepairRerunPayload,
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
  fixQueue,
  fixPreview,
  selectedPreviewIds,
  repairRerun,
  onRun,
  onAuditAiRuleReadiness,
  onOpenCatalog,
  onFixes,
  onPreviewFixes,
  onAiPreviewFixes,
  onApplyPreviewFixes,
  onTogglePreview,
  onSkipFixes,
  onDraftMark,
  canRun,
  canUseSession,
  busy,
  rulesRunning,
  aiRuleReadinessRunning
}: {
  catalog: FormatRuleCatalogPayload | null;
  report: RuleReportPayload | null;
  structure: StructurePayload | null;
  aiRuleReadiness: AiRuleReadinessPayload | null;
  aiEvidenceAudit: AiEvidenceAuditPayload | null;
  fixQueue: FixQueuePayload | null;
  fixPreview: FixPreviewPayload | null;
  selectedPreviewIds: string[];
  repairRerun: RepairRerunPayload | null;
  onRun: () => void;
  onAuditAiRuleReadiness: () => void;
  onOpenCatalog: () => void;
  onFixes: () => void;
  onPreviewFixes: () => void;
  onAiPreviewFixes: () => void;
  onApplyPreviewFixes: () => void;
  onTogglePreview: (previewId: string) => void;
  onSkipFixes: () => void;
  onDraftMark: (draft: UserMarkDraft) => void;
  canRun: boolean;
  canUseSession: boolean;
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
  const fixPreviews = fixPreview?.result?.previews ?? [];
  const repairableCount = fixPreviews.filter((item) => item.status === "preview_ready").length;
  const selectedFixCount = selectedPreviewIds.length;
  const canPreviewFixes = Boolean(fixQueue);

  return (
    <div className="panel">
      <div className="panelHeader">
        <div>
          <h2>论文检查报告</h2>
          <p className="panelLead">这里处理当前论文的问题；格式规则库仅作为只读参考。</p>
        </div>
        <div className="actions">
          <button type="button" onClick={onRun} disabled={!canRun || busy || rulesRunning}>
            {rulesRunning ? "规则检查中" : "运行规则"}
          </button>
          <button type="button" onClick={canPreviewFixes ? onPreviewFixes : onFixes} disabled={!report}>
            {canPreviewFixes ? "生成修复预览" : "生成待修复任务"}
          </button>
          <button type="button" onClick={onSkipFixes} disabled={!canUseSession}>进入生成</button>
        </div>
      </div>
      {catalog && (
        <div className="notice">
          已加载 {catalog.summary?.rule_count ?? catalog.rule_count ?? "-"} 条格式规则。规则库详情已移到只读页面，当前页聚焦论文检查结果。
        </div>
      )}
      <div className="metrics">
        <Metric label="通过" value={counts.passed} />
        <Metric label="失败" value={counts.failed} />
        <Metric label="阻断" value={blockedCount(counts)} />
        <Metric label="不适用" value={counts.not_applicable_no_target} />
        <Metric label="可修复" value={repairableCount || "-"} />
        <Metric label="已采用修复" value={selectedFixCount || "-"} />
      </div>
      <div className="actions ruleRepairActions">
        <button type="button" onClick={onApplyPreviewFixes} disabled={selectedFixCount === 0}>
          应用已确认修复并复跑
        </button>
        {Boolean(repairRerun?.comparison?.status) && (
          <span className="actionHint">复跑：{String(repairRerun?.comparison?.status)}</span>
        )}
      </div>
      <details className="rawStructure">
        <summary>诊断与高级操作</summary>
        <div className="actions ruleRepairActions">
          <button type="button" onClick={onOpenCatalog}>查看规则库</button>
          <button type="button" onClick={onAuditAiRuleReadiness} disabled={busy || aiRuleReadinessRunning}>
            {aiRuleReadinessRunning ? "AI 配置检查中" : "检查 AI 规则配置"}
          </button>
          <button type="button" onClick={onAiPreviewFixes} disabled={!fixQueue}>预览 AI 建议</button>
        </div>
      </details>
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
          fixPreviews={fixPreviews}
          selectedPreviewIds={selectedPreviewIds}
          onPreviewFixes={onPreviewFixes}
          onTogglePreview={onTogglePreview}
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
