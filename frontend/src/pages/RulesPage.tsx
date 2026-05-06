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
  structureApplied,
  onRun,
  onAuditAiRuleReadiness,
  onOpenCatalog,
  onFixes,
  onOpenFixes,
  onSkipFixes,
  onDraftMark,
  canRun,
  canUseSession,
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
  structureApplied: boolean;
  onRun: () => void;
  onAuditAiRuleReadiness: () => void;
  onOpenCatalog: () => void;
  onFixes: () => void;
  onOpenFixes: () => void;
  onSkipFixes: () => void;
  onDraftMark: (draft: UserMarkDraft) => void;
  canRun: boolean;
  canUseSession: boolean;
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
  const workflowSteps = buildRuleWorkflowSteps({
    hasAppliedStructure: structureApplied,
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
          <p className="panelLead">这里处理当前论文的问题；格式规则库仅作为只读参考。</p>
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
            disabled={!structureApplied || !report}
            loading={loadingActions["rules.proposeFixes"]}
            loadingLabel="生成中"
          >
            生成待修复任务
          </LoadingButton>
          <button type="button" onClick={onOpenFixes} disabled={!fixQueue}>
            进入修复处理
          </button>
          <button type="button" onClick={onSkipFixes} disabled={!canUseSession || !structureApplied}>进入生成</button>
        </div>
      </div>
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
          onOpenFixes={onOpenFixes}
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
  hasAppliedStructure,
  hasReport,
  rulesRunning,
  failedCount,
  blockedCount,
  queuedFixCount,
  hasFixQueue
}: {
  hasAppliedStructure: boolean;
  hasReport: boolean;
  rulesRunning: boolean;
  failedCount: number;
  blockedCount: number;
  queuedFixCount: number;
  hasFixQueue: boolean;
}): Array<RuleWorkflowStep> {
  const inputStep: RuleWorkflowStep = hasAppliedStructure
    ? {
        kicker: "检查输入",
        title: "结构确认已可用",
        detail: "规则检查会基于当前会话的结构结果和定位证据运行。",
        nextAction: "可以运行规则或刷新报告。",
        tone: "ready"
      }
    : {
        kicker: "检查输入",
        title: "先完成结构确认",
        detail: "规则检查依赖章节、图表、摘要、签名页等结构定位。",
        nextAction: "回到结构解析页生成确认记录，并应用到后续流程。",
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
          detail: "当前页只阅读报告和定位问题，逐项修复交给修复处理页。",
          nextAction: blockedCount > 0 ? "先处理阻断原因，再生成待修复任务。" : "生成待修复任务后进入修复处理。",
          tone: failedCount > 0 || blockedCount > 0 ? "attention" : "ready"
        }
      : {
          kicker: "报告结果",
          title: "尚未运行规则",
          detail: "还没有当前论文检查报告，不能判断是否需要修复。",
          nextAction: "点击运行规则。",
          tone: "attention"
        };

  const handoffStep: RuleWorkflowStep = hasFixQueue
    ? {
        kicker: "修复交接",
        title: `已生成 ${queuedFixCount || 0} 项待修复任务`,
        detail: "待修复任务已经从报告中拆出，后续逐项确认应在修复处理页完成。",
        nextAction: "进入修复处理。",
        tone: "ready"
      }
    : hasReport
      ? {
          kicker: "修复交接",
          title: "待修复任务未生成",
          detail: "报告仍停留在检查页，修复处理页可能没有可处理队列。",
          nextAction: "点击生成待修复任务。",
          tone: "attention"
        }
      : {
          kicker: "修复交接",
          title: "等待报告生成",
          detail: "先完成规则检查，再决定进入修复处理或跳过修复进入生成。",
          nextAction: "运行规则后再交接。",
          tone: "waiting"
        };

  return [inputStep, reportStep, handoffStep];
}

function readCount(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}
