import { useMemo } from "react";
import { Metric, SummaryCard } from "../components/common";
import type {
  AiEvidenceAuditPayload,
  FixDefinitionCatalogItem,
  FixDefinitionCatalogPayload,
  FixExecutionAuditPayload,
  FixPreviewPayload,
  FixQueuePayload,
  RepairRerunPayload
} from "../types/workflow";

export function FixesPage({
  catalog,
  executionAudit,
  queue,
  preview,
  aiEvidenceAudit,
  selectedPreviewIds,
  repairRerun,
  onPreview,
  onReloadCatalog,
  onAiPreview,
  onAuditAiEvidence,
  onApplyPreview,
  onTogglePreview,
  onGenerate,
  canGenerate
}: {
  catalog: FixDefinitionCatalogPayload | null;
  executionAudit: FixExecutionAuditPayload | null;
  queue: FixQueuePayload | null;
  preview: FixPreviewPayload | null;
  aiEvidenceAudit: AiEvidenceAuditPayload | null;
  selectedPreviewIds: string[];
  repairRerun: RepairRerunPayload | null;
  onPreview: () => void;
  onReloadCatalog: () => void;
  onAiPreview: () => void;
  onAuditAiEvidence: () => void;
  onApplyPreview: () => void;
  onTogglePreview: (previewId: string) => void;
  onGenerate: () => void;
  canGenerate: boolean;
}) {
  const catalogSummary = catalog?.summary ?? {};
  const executionSummary = executionAudit?.summary ?? {};
  const summary = preview?.result?.summary ?? {};
  const auditSummary = aiEvidenceAudit?.summary ?? {};
  const previews = preview?.result?.previews ?? [];
  const selectedCount = selectedPreviewIds.length;
  const queueItems = queue?.queue.items ?? [];
  const statusCounts = summary.status_counts as Record<string, unknown> | undefined;
  const previewReadyCount = readNumber(statusCounts?.preview_ready);
  const skippedCount = readNumber(statusCounts?.skipped);
  const fixRows = useMemo(
    () => buildFixRows(queueItems, previews, catalog?.items ?? []),
    [queueItems, previews, catalog?.items]
  );
  const repairableRows = fixRows.filter((item) => item.repairable);
  const blockedRows = fixRows.filter((item) => !item.repairable);
  const queueCount = fixRows.length || Number(queue?.queue.queue_count ?? 0);

  return (
    <div className="panel">
      <div className="panelHeader">
        <div>
          <h2>修复处理</h2>
          <p className="panelLead">这是独立的主流程步骤：对定位到的违规问题逐项预览修复，用户确认采用后再应用并复跑。</p>
        </div>
        <div className="actions repairPrimaryActions" aria-label="修复处理主动作">
          <button type="button" onClick={onPreview} disabled={!queue}>生成一键修复预览</button>
          <button type="button" onClick={onApplyPreview} disabled={selectedCount === 0}>
            应用已确认修复并复跑
          </button>
          <button type="button" onClick={onGenerate} disabled={!canGenerate}>生成论文</button>
        </div>
      </div>

      <section className="repairProgress" aria-label="修复处理进度">
        <div>
          <span>待处理</span>
          <strong>{queueCount || "-"}</strong>
          <p>来自规则检查页生成的待修复任务。</p>
        </div>
        <div>
          <span>可预览修复</span>
          <strong>{repairableRows.length || previewReadyCount || "-"}</strong>
          <p>已具备 before/after，可逐项确认。</p>
        </div>
        <div>
          <span>已确认采用</span>
          <strong>{selectedCount || "-"}</strong>
          <p>点击应用后才会写入派生产物并复跑。</p>
        </div>
        <div>
          <span>复跑状态</span>
          <strong>{repairRerun?.comparison?.status ?? "-"}</strong>
          <p>完成后交接生成下载页查看生成稿。</p>
        </div>
      </section>

      <div className="metrics compactMetrics">
        <Metric label="违规问题" value={queueCount} />
        <Metric label="可一键修复" value={repairableRows.length || previewReadyCount} />
        <Metric label="不可修复" value={blockedRows.length || skippedCount} />
        <Metric label="AI 审计" value={auditSummary.overall_status} />
      </div>

      {!queue && (
        <div className="notice warningNotice">请先从规则检查页生成待修复任务，再在这里逐项预览和确认修复。</div>
      )}
      {queue && previews.length === 0 && (
        <div className="notice">待修复任务已生成。点击“生成一键修复预览”后，可修复项会显示 before/after，无法修复项会置灰。</div>
      )}

      <details className="repairAssistant">
        <summary>AI 辅助修复</summary>
        <p>
          仅当问题需要内容理解、摘要改写、关键词补充或确定性修复无法覆盖时使用。AI 建议仍需用户确认，不能直接写入生成稿。
        </p>
        <div className="actions">
          <button type="button" onClick={onAuditAiEvidence} disabled={!queue}>AI 证据审计</button>
          <button type="button" onClick={onAiPreview} disabled={!queue}>预览 AI 建议</button>
        </div>
      </details>

      <section className="subpanel">
        <div className="panelHeader">
          <div>
            <h3>可修复违规问题</h3>
            <p className="panelLead">逐项查看定位、原文和修复后内容，确认后才会被应用。</p>
          </div>
        </div>
        <div className="fixIssueList">
          {repairableRows.length === 0 && <div className="emptyPreview">暂无可一键修复项</div>}
          {repairableRows.slice(0, 30).map((item) => (
            <FixIssueCard
              key={item.id}
              item={item}
              selected={selectedPreviewIds.includes(item.previewId)}
              onToggle={() => onTogglePreview(item.previewId)}
            />
          ))}
        </div>
      </section>

      {blockedRows.length > 0 && (
        <section className="subpanel">
          <h3>不可一键修复</h3>
          <div className="fixIssueList">
            {blockedRows.slice(0, 30).map((item) => (
              <FixIssueCard key={item.id} item={item} selected={false} onToggle={() => undefined} />
            ))}
          </div>
        </section>
      )}

      <details className="rawStructure">
        <summary>修复能力诊断</summary>
        <button type="button" onClick={onReloadCatalog}>刷新修复库诊断</button>
        <div className="metrics">
          <Metric label="修复规则" value={catalogSummary.rule_count} />
          <Metric label="覆盖规则" value={catalogSummary.format_rule_count} />
          <Metric label="定义有效" value={catalogSummary.definition_valid} />
          <Metric label="自动应用" value={catalogSummary.auto_apply_count} />
          <Metric label="AI 候选" value={catalogSummary.ai_fix_candidate_count} />
          <Metric label="需确认" value={catalogSummary.human_approval_required_count} />
        </div>
        {(catalog || executionAudit) && (
          <div className="split">
            <SummaryCard title="修复库风险" value={catalogSummary.risk_counts} />
            <SummaryCard title="操作类型" value={catalogSummary.operation_type_counts} />
            <SummaryCard title="策略分布" value={catalogSummary.strategy_counts} />
            <SummaryCard title="执行车道" value={executionSummary.execution_lane_counts} />
          </div>
        )}
        {aiEvidenceAudit && (
          <div className="split">
            <SummaryCard title="证据 readiness" value={auditSummary.readiness_counts} />
            <SummaryCard title="证据问题" value={auditSummary.issue_counts} />
            <SummaryCard title="目标定位" value={auditSummary.target_locator_counts} />
            <SummaryCard title="应用车道" value={auditSummary.application_lane_counts} />
          </div>
        )}
      </details>

      {repairRerun && (
        <div className="split">
          <SummaryCard title="应用" value={repairRerun.application} />
          <SummaryCard title="生成" value={repairRerun.generation} />
          <SummaryCard title="验收" value={repairRerun.validation} />
          <SummaryCard title="复跑" value={repairRerun.comparison} />
        </div>
      )}
    </div>
  );
}

type FixIssueRow = {
  id: string;
  previewId: string;
  ruleId: string;
  fixRuleId: string;
  status: string;
  risk: string;
  location: string;
  before: string;
  after: string;
  reason: string;
  description: string;
  repairable: boolean;
};

function FixIssueCard({
  item,
  selected,
  onToggle
}: {
  item: FixIssueRow;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <article className={`fixIssueCard ${item.repairable ? "" : "disabled"}`}>
      <div className="fixIssueHeader">
        <div>
          <strong>{item.description || item.ruleId || "未命名违规问题"}</strong>
          <span>{item.ruleId}</span>
        </div>
        <button
          type="button"
          className={selected ? "selectedAction" : ""}
          disabled={!item.repairable}
          onClick={onToggle}
        >
          {item.repairable ? (selected ? "已采用" : "采用此修复") : "不可修复"}
        </button>
      </div>
      <dl className="fixIssueMeta">
        <div>
          <dt>位置</dt>
          <dd>{item.location || "-"}</dd>
        </div>
        <div>
          <dt>风险</dt>
          <dd>{item.risk || "-"}</dd>
        </div>
        <div>
          <dt>状态</dt>
          <dd>{item.status || "-"}</dd>
        </div>
        <div>
          <dt>修复方案</dt>
          <dd>{item.fixRuleId || "-"}</dd>
        </div>
      </dl>
      <div className="fixDiffGrid">
        <div>
          <span>当前内容</span>
          <p>{item.before || "-"}</p>
        </div>
        <div>
          <span>{item.repairable ? "修复后" : "不可修复原因"}</span>
          <p>{item.repairable ? item.after || "-" : item.reason || item.after || "-"}</p>
        </div>
      </div>
    </article>
  );
}

function buildFixRows(
  queueItems: Array<Record<string, unknown>>,
  previews: Array<Record<string, unknown>>,
  catalogItems: Array<FixDefinitionCatalogItem>
): Array<FixIssueRow> {
  const descriptions = new Map(
    catalogItems.map((item) => [String(item.format_rule_id ?? item.id ?? ""), String(item.notes?.[0] ?? item.strategy ?? "")])
  );
  const previewRows = previews.map((item, index) => {
    const status = readString(item.status);
    const ruleId = readString(item.format_rule_id ?? item.rule_id);
    return {
      id: readString(item.preview_id) || `preview-${index}`,
      previewId: readString(item.preview_id),
      ruleId,
      fixRuleId: readString(item.fix_rule_id),
      status,
      risk: readString(item.risk),
      location: readString(item.block_index ?? item.field ?? item.owner ?? item.role),
      before: readString(item.before),
      after: readString(item.after),
      reason: readString(item.reason),
      description: descriptions.get(ruleId) ?? readString(item.strategy),
      repairable: status === "preview_ready" && Boolean(readString(item.preview_id))
    };
  });
  if (previewRows.length > 0) return previewRows;

  return queueItems.map((item, index) => {
    const ruleId = readString(item.rule_id ?? item.format_rule_id);
    return {
      id: readString(item.task_id ?? item.fix_id ?? item.rule_id) || `queue-${index}`,
      previewId: "",
      ruleId,
      fixRuleId: readString(item.fix_rule_id),
      status: "待生成预览",
      risk: readString(item.risk),
      location: readString(item.block_index ?? item.field ?? item.target),
      before: readString(item.current ?? item.before ?? item.actual),
      after: "",
      reason: "尚未生成可确认的修复预览",
      description: descriptions.get(ruleId) ?? readString(item.issue_type ?? item.description),
      repairable: false
    };
  });
}

function readString(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function readNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}
