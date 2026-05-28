import { memo, useMemo, useState } from "react";
import { JsonPreview, LoadingButton } from "../components/common";
import { AiRuleReadinessSummary } from "../components/rules/AiRuleReadinessSummary";
import { RuleReportDrilldown } from "../components/rules/RuleReportDrilldown";
import {
  extractRuleIssues,
  groupRuleIssuesByWorkflow,
  summarizeAiRuntimeWarnings,
  type RuleIssue
} from "../lib/rules";
import { buildPaperStructureTree } from "../lib/structure";
import type {
  AiRuleReadinessPayload,
  FormatRuleCatalogPayload,
  RuleReportPayload,
  StructureAiReviewPayload,
  StructurePayload,
  StructureReviewItem
} from "../types/workflow";

type RulesPageProps = {
  catalog: FormatRuleCatalogPayload | null;
  report: RuleReportPayload | null;
  structure: StructurePayload | null;
  aiRuleReadiness: AiRuleReadinessPayload | null;
  onRun: () => void;
  onAuditAiRuleReadiness: () => void;
  onOpenCatalog: () => void;
  onAiReview: (item: StructureReviewItem) => void;
  aiReviews: Record<string, StructureAiReviewPayload>;
  canRun: boolean;
  runDisabledReason?: string;
  busy: boolean;
  rulesRunning: boolean;
  aiRuleReadinessRunning: boolean;
  loadingActions: Record<string, boolean>;
};

export const RulesPage = memo(function RulesPage({
  catalog,
  report,
  structure,
  aiRuleReadiness,
  onRun,
  onAuditAiRuleReadiness,
  onOpenCatalog,
  onAiReview,
  aiReviews,
  canRun,
  runDisabledReason = "",
  busy,
  rulesRunning,
  aiRuleReadinessRunning,
  loadingActions
}: RulesPageProps) {
  const [selectedIssueId, setSelectedIssueId] = useState("");
  const ruleIssues = useMemo(() => extractRuleIssues(report), [report]);
  const visibleRuleIssues = useMemo(
    () => ruleIssues.filter((issue) => issue.workflow_group !== "结构阻断" && issue.fixability !== "先处理结构"),
    [ruleIssues]
  );
  const issueGroups = useMemo(() => groupRuleIssuesByWorkflow(visibleRuleIssues), [visibleRuleIssues]);
  const aiRuntimeWarning = useMemo(() => summarizeAiRuntimeWarnings(report), [report]);
  const structureContextLabel = useMemo(() => formatStructureContextLabel(report), [report]);
  const issueViewSummary = useMemo(() => formatRuleIssueViewSummary(report), [report]);
  const structureTree = useMemo(() => buildPaperStructureTree(structure), [structure]);
  const selectedIssue = selectedIssueId
    ? visibleRuleIssues.find((item) => item.issue_id === selectedIssueId) ?? null
    : visibleRuleIssues[0] ?? null;
  const highlightedBlocks = new Set(selectedIssue?.block_indexes ?? []);
  const reportReady = Boolean(report);
  const ruleRunLabel = rulesRunning ? "检查中" : reportReady ? "再次检查" : "开始检查";

  return (
    <div className="panel">
      <div className="panelHeader">
        <div>
          <h2>规则检查报告</h2>
          <p className="panelLead">结构解析确认后生成规则检查报告；报告负责定位问题并交接到论文修复。</p>
        </div>
        <div className="actions">
          <LoadingButton
            type="button"
            onClick={() => onRun()}
            disabled={!canRun || busy || rulesRunning}
            loading={loadingActions["rules.run"] || rulesRunning}
            loadingLabel="检查中"
            title={!canRun ? runDisabledReason : undefined}
          >
            {ruleRunLabel}
          </LoadingButton>
        </div>
      </div>
      {!canRun && runDisabledReason && (
        <div className="notice warningNotice">
          {runDisabledReason}
        </div>
      )}
      {catalog && (
        <div className="notice">
          已加载 {catalog.summary?.rule_count ?? catalog.rule_count ?? "-"} 条格式规则。规则库详情已移到只读页面，当前页聚焦论文检查结果。
        </div>
      )}
      {structureContextLabel && (
        <div className="notice">
          规则结构来源：{structureContextLabel}
        </div>
      )}
      <details className="rawStructure">
        <summary>诊断与高级操作</summary>
        <div className="actions ruleRepairActions">
          <button type="button" onClick={onOpenCatalog}>查看规则库</button>
          <LoadingButton
            type="button"
            onClick={onAuditAiRuleReadiness}
            disabled={busy || aiRuleReadinessRunning}
            loading={loadingActions["ai.ruleReadiness"] || aiRuleReadinessRunning}
            loadingLabel="AI 配置检查中"
          >
            检查 AI 规则配置
          </LoadingButton>
        </div>
        <AiRuleReadinessSummary readiness={aiRuleReadiness} />
        {issueViewSummary && (
          <div className="notice">
            后端问题视图摘要：{issueViewSummary}
          </div>
        )}
      </details>
      {aiRuntimeWarning && (
        <div className="notice warningNotice">
          AI 规则已尝试执行 {aiRuntimeWarning.attemptedRuleCount} 项，
          {aiRuntimeWarning.blockedCount > 0 ? `其中 ${aiRuntimeWarning.blockedCount} 项因 AI 不可用被阻断。` : "但 provider 返回错误。"}
          {aiRuntimeWarning.providerErrors.length > 0 && `错误：${aiRuntimeWarning.providerErrors.join("；")}`}
        </div>
      )}
      {(structureTree.length > 0 || reportReady) && (
        <RuleReportDrilldown
          issueGroups={issueGroups}
          selectedIssue={selectedIssue}
          structureTree={structureTree}
          highlightedBlocks={highlightedBlocks}
          onSelectIssue={(issue: RuleIssue) => setSelectedIssueId(issue.issue_id)}
          onAiReview={onAiReview}
          aiReviews={aiReviews}
          loadingActions={loadingActions}
          reportReady={Boolean(report)}
        />
      )}
      <details className="rawStructure">
        <summary>规则运行摘要 JSON</summary>
        <JsonPreview value={report?.batch ?? {}} />
      </details>
    </div>
  );
}, areRulesPagePropsEqual);

function formatStructureContextLabel(report: RuleReportPayload | null) {
  const counts = report?.batch?.structure_context_counts;
  if (!counts || typeof counts !== "object" || Array.isArray(counts)) return "";
  const labels: Record<string, string> = {
    confirmed_structure_tree: "已确认结构树",
    parsed_structure_tree: "解析结构树",
    unknown: "未知来源"
  };
  return Object.entries(counts)
    .filter(([, count]) => Number(count || 0) > 0)
    .map(([basis, count]) => `${labels[basis] ?? basis} ${Number(count)}`)
    .join("；");
}

function formatRuleIssueViewSummary(report: RuleReportPayload | null) {
  const issueView = report?.issue_view;
  if (!issueView) return "";
  const parts = [
    `问题 ${Number(issueView.issue_count ?? 0)}`,
    `规则 ${Number(issueView.rule_count ?? 0)}`,
    `明细 ${Number(issueView.failure_detail_count ?? 0)}`,
    `结构化明细 ${Number(issueView.structured_detail_count ?? 0)}`,
    `expected/actual ${Number(issueView.structured_expected_actual_count ?? 0)}`
  ];
  return parts.join("；");
}

function areRulesPagePropsEqual(previous: RulesPageProps, next: RulesPageProps) {
  return (
    previous.catalog === next.catalog &&
    previous.report === next.report &&
    previous.structure === next.structure &&
    previous.aiRuleReadiness === next.aiRuleReadiness &&
    previous.aiReviews === next.aiReviews &&
    previous.runDisabledReason === next.runDisabledReason &&
    previous.loadingActions === next.loadingActions &&
    previous.canRun === next.canRun &&
    previous.busy === next.busy &&
    previous.rulesRunning === next.rulesRunning &&
    previous.aiRuleReadinessRunning === next.aiRuleReadinessRunning
  );
}
