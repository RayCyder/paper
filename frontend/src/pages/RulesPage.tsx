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
  AiEvidenceAuditPayload,
  AiRuleReadinessPayload,
  FixQueuePayload,
  FormatRuleCatalogPayload,
  RuleReportPayload,
  StructureAiReviewPayload,
  StructurePayload,
  StructureReviewItem,
  UserMarkDraft
} from "../types/workflow";

type RulesPageProps = {
  catalog: FormatRuleCatalogPayload | null;
  report: RuleReportPayload | null;
  structure: StructurePayload | null;
  aiRuleReadiness: AiRuleReadinessPayload | null;
  aiEvidenceAudit: AiEvidenceAuditPayload | null;
  fixQueue: FixQueuePayload | null;
  onRun: () => void;
  onRunAi: () => void;
  onAuditAiRuleReadiness: () => void;
  onOpenCatalog: () => void;
  onFixes: () => void;
  onOpenFixes: () => void;
  onAiReview: (item: StructureReviewItem) => void;
  aiReviews: Record<string, StructureAiReviewPayload>;
  onDraftMark: (draft: UserMarkDraft) => void;
  canRun: boolean;
  busy: boolean;
  rulesRunning: boolean;
  aiRulesRunning: boolean;
  aiRuleReadinessRunning: boolean;
  loadingActions: Record<string, boolean>;
};

export const RulesPage = memo(function RulesPage({
  catalog,
  report,
  structure,
  aiRuleReadiness,
  aiEvidenceAudit,
  fixQueue,
  onRun,
  onRunAi,
  onAuditAiRuleReadiness,
  onOpenCatalog,
  onFixes,
  onOpenFixes,
  onAiReview,
  aiReviews,
  onDraftMark,
  canRun,
  busy,
  rulesRunning,
  aiRulesRunning,
  aiRuleReadinessRunning,
  loadingActions
}: RulesPageProps) {
  const [selectedIssueId, setSelectedIssueId] = useState("");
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
  const reportReady = Boolean(report);
  const ruleRunLabel = rulesRunning ? "检查中" : reportReady ? "再次检查" : "开始检查";
  const aiRuleRunLabel = aiRulesRunning ? "AI检查中" : "运行AI检查";

  return (
    <div className="panel">
      <div className="panelHeader">
        <div>
          <h2>论文检查报告</h2>
          <p className="panelLead">上传解析后直接生成检查报告；结构复核是报告里的回退动作，不再阻断主流程。</p>
        </div>
        <div className="actions">
          <LoadingButton
            type="button"
            onClick={() => onRun()}
            disabled={!canRun || busy || rulesRunning}
            loading={loadingActions["rules.run"] || rulesRunning}
            loadingLabel="检查中"
          >
            {ruleRunLabel}
          </LoadingButton>
          <LoadingButton
            type="button"
            onClick={() => onRunAi()}
            disabled={!canRun || busy || aiRulesRunning}
            loading={loadingActions["rules.runAi"] || aiRulesRunning}
            loadingLabel="AI检查中"
          >
            {aiRuleRunLabel}
          </LoadingButton>
          <LoadingButton
            type="button"
            onClick={fixQueue ? onOpenFixes : onFixes}
            disabled={!report}
            loading={loadingActions["rules.proposeFixes"]}
            loadingLabel="准备修复页"
          >
            进入论文修复
          </LoadingButton>
        </div>
      </div>
      {catalog && (
        <div className="notice">
          已加载 {catalog.summary?.rule_count ?? catalog.rule_count ?? "-"} 条格式规则。规则库详情已移到只读页面，当前页聚焦论文检查结果。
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
          selectedRule={selectedRule}
          evidenceSummary={evidenceSummary}
          structureTree={structureTree}
          highlightedBlocks={highlightedBlocks}
          onSelectIssue={(issue: RuleIssue) => setSelectedIssueId(issue.issue_id)}
          onAiReview={onAiReview}
          aiReviews={aiReviews}
          onDraftMark={onDraftMark}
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

function areRulesPagePropsEqual(previous: RulesPageProps, next: RulesPageProps) {
  return (
    previous.catalog === next.catalog &&
    previous.report === next.report &&
    previous.structure === next.structure &&
    previous.aiRuleReadiness === next.aiRuleReadiness &&
    previous.aiEvidenceAudit === next.aiEvidenceAudit &&
    previous.fixQueue === next.fixQueue &&
    previous.aiReviews === next.aiReviews &&
    previous.loadingActions === next.loadingActions &&
    previous.canRun === next.canRun &&
    previous.busy === next.busy &&
    previous.rulesRunning === next.rulesRunning &&
    previous.aiRulesRunning === next.aiRulesRunning &&
    previous.aiRuleReadinessRunning === next.aiRuleReadinessRunning
  );
}
