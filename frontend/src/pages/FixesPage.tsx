import { Metric, SummaryCard } from "../components/common";
import type {
  AiEvidenceAuditPayload,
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

  return (
    <div className="panel">
      <div className="panelHeader">
        <h2>修复审批</h2>
        <div className="actions">
          <button type="button" onClick={onReloadCatalog}>刷新修复库</button>
          <button type="button" onClick={onPreview} disabled={!queue}>预览 DSL 修复</button>
          <button type="button" onClick={onAuditAiEvidence} disabled={!queue}>AI 证据审计</button>
          <button type="button" onClick={onAiPreview} disabled={!queue}>预览 AI 建议</button>
          <button type="button" onClick={onApplyPreview} disabled={selectedCount === 0}>
            应用并复跑
          </button>
          <button type="button" onClick={onGenerate} disabled={!canGenerate}>生成论文</button>
        </div>
      </div>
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
      {executionAudit && (
        <>
          <div className="metrics">
            <Metric label="执行支持" value={executionSummary.supported_count} />
            <Metric label="不可执行" value={executionSummary.unsupported_count} />
            <Metric label="规则执行器" value={executionSummary.auto_apply_executable_count} />
            <Metric label="AI 队列" value={executionSummary.ai_suggestion_count} />
            <Metric label="人工/资产阻断" value={executionSummary.human_or_asset_block_count} />
          </div>
          <div className="table">
            {(executionAudit.items ?? []).slice(0, 12).map((item) => (
              <div className="row" key={String(item.id)}>
                <span>{String(item.id ?? "")}</span>
                <span>{String(item.execution_lane ?? "")}</span>
                <span>{item.supported_by_engine ? "支持" : "不支持"}</span>
                <span>{item.can_auto_apply_after_preview ? "可自动" : "需确认"}</span>
                <span>{(item.reasons ?? []).join("；")}</span>
              </div>
            ))}
          </div>
        </>
      )}
      <div className="metrics">
        <Metric label="队列" value={queue?.queue.queue_count} />
        <Metric label="待 AI" value={queue?.queue.pending_ai_suggestion_count} />
        <Metric label="待确认" value={queue?.queue.pending_human_approval_count} />
        <Metric label="已批准" value={queue?.queue.approved_count} />
        <Metric label="AI 审计" value={auditSummary.overall_status} />
        <Metric label="AI 任务" value={auditSummary.task_count} />
        <Metric label="DSL 预览" value={summary.preview_count} />
        <Metric label="定义有效" value={summary.definition_valid} />
        <Metric label="已选择" value={selectedCount} />
        <Metric label="复跑状态" value={repairRerun?.comparison?.status} />
      </div>
      <div className="table">
        {(catalog?.items ?? []).slice(0, 12).map((item) => (
          <div className="row" key={String(item.id)}>
            <span>{String(item.id ?? "")}</span>
            <span>{String(item.format_rule_id ?? "")}</span>
            <span>{String(item.operation_type ?? "")}</span>
            <span>{String(item.risk ?? "")}</span>
            <span>{item.auto_apply ? "自动" : "审批"}</span>
            <span>{item.uses_ai ? "AI" : "规则"}</span>
          </div>
        ))}
      </div>
      {aiEvidenceAudit && (
        <div className="split">
          <SummaryCard title="证据 readiness" value={auditSummary.readiness_counts} />
          <SummaryCard title="证据问题" value={auditSummary.issue_counts} />
          <SummaryCard title="目标定位" value={auditSummary.target_locator_counts} />
          <SummaryCard title="应用车道" value={auditSummary.application_lane_counts} />
        </div>
      )}
      <div className="table">
        {(queue?.queue.items ?? []).slice(0, 20).map((item) => (
          <div className="row" key={String(item.task_id)}>
            <span>{String(item.approval_status ?? "")}</span>
            <span>{String(item.rule_id ?? "")}</span>
            <span>{String(item.risk ?? "")}</span>
          </div>
        ))}
      </div>
      <div className="table">
        {previews.slice(0, 20).map((item) => (
          <div className="row previewRow" key={String(item.preview_id)}>
            <label className="checkCell">
              <input
                type="checkbox"
                checked={selectedPreviewIds.includes(String(item.preview_id))}
                disabled={item.status !== "preview_ready"}
                onChange={() => onTogglePreview(String(item.preview_id))}
              />
              {String(item.status ?? "")}
            </label>
            <span>{String(item.preview_kind ?? "dsl")}</span>
            <span>{String(item.risk ?? "")}</span>
            <span>{String(item.fix_rule_id ?? "")}</span>
            <span>{String(item.block_index ?? item.field ?? "")}</span>
            <span className="diffText">{String(item.before ?? "")}</span>
            <span className="diffText">{String(item.after ?? item.reason ?? "")}</span>
          </div>
        ))}
      </div>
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
