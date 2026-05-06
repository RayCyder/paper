import { useMemo, useState } from "react";
import { JsonPreview, LoadingButton, Metric } from "../components/common";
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
  FixQueuePayload,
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
  fixQueue,
  onRun,
  onAuditAiRuleReadiness,
  onOpenCatalog,
  onFixes,
  onOpenFixes,
  onOpenStructureReview,
  onDraftMark,
  canRun,
  busy,
  rulesRunning,
  aiRuleReadinessRunning,
  loadingActions
}: {
  catalog: FormatRuleCatalogPayload | null;
  report: RuleReportPayload | null;
  structure: StructurePayload | null;
  aiRuleReadiness: AiRuleReadinessPayload | null;
  aiEvidenceAudit: AiEvidenceAuditPayload | null;
  fixQueue: FixQueuePayload | null;
  onRun: () => void;
  onAuditAiRuleReadiness: () => void;
  onOpenCatalog: () => void;
  onFixes: () => void;
  onOpenFixes: () => void;
  onOpenStructureReview: () => void;
  onDraftMark: (draft: UserMarkDraft) => void;
  canRun: boolean;
  busy: boolean;
  rulesRunning: boolean;
  aiRuleReadinessRunning: boolean;
  loadingActions: Record<string, boolean>;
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
  const queuedFixCount = fixQueue?.queue.queue_count ?? fixQueue?.queue.items?.length ?? 0;
  const reportReady = Boolean(report);
  const repairSummary = summarizeRepairReadiness(ruleIssues);
  const workflowSteps = buildRuleWorkflowSteps({
    hasStructure: Boolean(structure),
    hasReport: Boolean(report),
    rulesRunning,
    failedCount: readCount(counts.failed),
    blockedCount: blockedCount(counts),
    queuedFixCount,
    hasFixQueue: Boolean(fixQueue)
  });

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
            onClick={onRun}
            disabled={!canRun || busy || rulesRunning}
            loading={loadingActions["rules.run"] || rulesRunning}
            loadingLabel="规则检查中"
          >
            运行规则
          </LoadingButton>
          <LoadingButton
            type="button"
            onClick={onFixes}
            disabled={!report}
            loading={loadingActions["rules.proposeFixes"]}
            loadingLabel="生成中"
          >
            开始修复
          </LoadingButton>
          <button type="button" onClick={onOpenFixes} disabled={!fixQueue}>
            进入论文修复
          </button>
          <button type="button" onClick={onOpenStructureReview} disabled={!structure}>
            复核结构并刷新报告
          </button>
        </div>
      </div>
      <section className="reportRepairSummary" aria-label="检查报告修复入口">
        <article>
          <span>需内容确认</span>
          <strong>{repairSummary.contentCount}</strong>
          <p>进入修复流程逐项确认，AI 建议或手动修改都要留痕。</p>
        </article>
        <article>
          <span>自动规则修复</span>
          <strong>{repairSummary.ruleFixCount}</strong>
          <p>不逐项审批，生成修复版时自动执行并记录结果。</p>
        </article>
        <article>
          <span>结构风险</span>
          <strong>{repairSummary.structureRiskCount}</strong>
          <p>可切回复核结构，再重新运行规则刷新报告。</p>
        </article>
        <LoadingButton
          type="button"
          onClick={onFixes}
          disabled={!report}
          loading={loadingActions["rules.proposeFixes"]}
          loadingLabel="准备修复中"
        >
          {repairSummary.contentCount > 0 ? "进入内容修复" : "开始自动修复并生成"}
        </LoadingButton>
      </section>
      <section className="ruleWorkflowConsole" aria-label="规则检查处理台">
        {workflowSteps.map((item) => (
          <article key={item.title} className={`ruleWorkflowStep ${item.tone}`}>
            <span>{item.kicker}</span>
            <strong>{item.title}</strong>
            <p>{item.detail}</p>
            <em>{item.nextAction}</em>
          </article>
        ))}
      </section>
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
        <Metric label="待修复任务" value={queuedFixCount || "-"} />
        <Metric label="处理入口" value={fixQueue ? "已生成" : "未生成"} />
      </div>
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
          onFixes={onFixes}
          onOpenFixes={onOpenFixes}
          onOpenStructureReview={onOpenStructureReview}
          hasFixQueue={Boolean(fixQueue)}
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

type RuleWorkflowStep = {
  kicker: string;
  title: string;
  detail: string;
  nextAction: string;
  tone: "ready" | "waiting" | "attention";
};

function buildRuleWorkflowSteps({
  hasStructure,
  hasReport,
  rulesRunning,
  failedCount,
  blockedCount,
  queuedFixCount,
  hasFixQueue
}: {
  hasStructure: boolean;
  hasReport: boolean;
  rulesRunning: boolean;
  failedCount: number;
  blockedCount: number;
  queuedFixCount: number;
  hasFixQueue: boolean;
}): Array<RuleWorkflowStep> {
  const inputStep: RuleWorkflowStep = hasStructure
    ? {
        kicker: "检查输入",
        title: "解析结构已可用",
        detail: "规则检查直接消费当前解析结果；结构疑点在报告页回退复核。",
        nextAction: "可以运行规则或刷新报告。",
        tone: "ready"
      }
    : {
        kicker: "检查输入",
        title: "等待解析结构",
        detail: "规则检查依赖章节、图表、摘要、签名页等结构定位。",
        nextAction: "上传论文并等待解析完成。",
        tone: "attention"
      };

  const reportStep: RuleWorkflowStep = rulesRunning
    ? {
        kicker: "报告结果",
        title: "规则检查中",
        detail: "等待当前任务完成后再阅读失败、阻断和不适用项。",
        nextAction: "先查看顶部任务状态。",
        tone: "waiting"
      }
    : hasReport
      ? {
          kicker: "报告结果",
          title: `${failedCount} 个失败，${blockedCount} 个阻断`,
          detail: "当前页左侧定位论文，右侧阅读问题并从报告入口进入修复。",
          nextAction: blockedCount > 0 ? "先查看结构风险或 AI 阻断，再进入修复。" : "从报告入口进入修复流程。",
          tone: failedCount > 0 || blockedCount > 0 ? "attention" : "ready"
        }
      : {
          kicker: "报告结果",
          title: "尚未生成报告",
          detail: "还没有当前论文检查报告，不能判断是否需要修复。",
          nextAction: "点击运行规则。",
          tone: "attention"
        };

  const handoffStep: RuleWorkflowStep = hasFixQueue
    ? {
        kicker: "修复交接",
        title: `已生成 ${queuedFixCount || 0} 项修复上下文`,
        detail: "修复上下文已从报告拆出，可进入论文修复处理内容问题并生成修复版。",
        nextAction: "进入论文修复。",
        tone: "ready"
      }
    : hasReport
      ? {
          kicker: "修复交接",
          title: "等待进入修复",
          detail: "报告已可读，报告页会带着问题分类进入修复流程。",
          nextAction: "点击开始修复。",
          tone: "attention"
        }
      : {
          kicker: "修复交接",
          title: "等待报告生成",
          detail: "先完成规则检查，再决定进入内容修复或自动规则/格式修复。",
          nextAction: "运行规则后再交接。",
          tone: "waiting"
        };

  return [inputStep, reportStep, handoffStep];
}

function summarizeRepairReadiness(issues: RuleIssue[]) {
  return {
    contentCount: issues.filter(
      (item) => item.workflow_group === "内容风险" || item.fixability === "AI辅助" || item.fixability === "人工确认"
    ).length,
    ruleFixCount: issues.filter((item) => item.workflow_group === "可规则修复" || item.fixability === "规则修复").length,
    structureRiskCount: issues.filter(
      (item) => item.workflow_group === "结构阻断" || item.fixability === "先处理结构"
    ).length
  };
}

function readCount(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}
