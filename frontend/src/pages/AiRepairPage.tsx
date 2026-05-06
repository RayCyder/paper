import { LoadingButton, Metric, SummaryCard } from "../components/common";
import type {
  AiEvidenceAuditPayload,
  FixPreviewPayload,
  FixQueuePayload
} from "../types/workflow";

export function AiRepairPage({
  queue,
  preview,
  aiEvidenceAudit,
  onAuditAiEvidence,
  onAiPreview,
  onOpenFixes,
  loadingActions
}: {
  queue: FixQueuePayload | null;
  preview: FixPreviewPayload | null;
  aiEvidenceAudit: AiEvidenceAuditPayload | null;
  onAuditAiEvidence: () => void;
  onAiPreview: () => void;
  onOpenFixes: () => void;
  loadingActions: Record<string, boolean>;
}) {
  const queueSummary = queue?.queue ?? {};
  const auditSummary = aiEvidenceAudit?.summary ?? {};
  const previewSummary = preview?.result?.summary ?? {};
  const previews = preview?.result?.previews ?? [];
  const aiPreviewRows = previews
    .filter((item) => String(item.fix_rule_id ?? item.strategy ?? "").toLowerCase().includes("ai"))
    .slice(0, 12);

  return (
    <div className="panel">
      <div className="panelHeader">
        <div>
          <h2>AI 修复</h2>
          <p className="panelLead">
            这是辅助工作区：只为内容理解型问题生成可审阅建议。所有建议都必须回到修复处理页逐项确认，不能直接应用。
          </p>
        </div>
        <div className="actions">
          <LoadingButton
            type="button"
            onClick={onAuditAiEvidence}
            disabled={!queue}
            loading={loadingActions["ai.evidenceAudit"]}
            loadingLabel="审计中"
          >
            AI 证据审计
          </LoadingButton>
          <LoadingButton
            type="button"
            onClick={onAiPreview}
            disabled={!queue}
            loading={loadingActions["ai.previewFixes"]}
            loadingLabel="预览中"
          >
            预览 AI 建议
          </LoadingButton>
          <button type="button" onClick={onOpenFixes}>回到修复处理</button>
        </div>
      </div>

      {!queue && (
        <div className="notice warningNotice">请先在规则检查页生成待修复任务，再进入 AI 修复生成内容理解型建议。</div>
      )}

      <section className="repairProgress" aria-label="AI 修复支撑状态">
        <div>
          <span>待修复任务</span>
          <strong>{queueSummary.queue_count ?? "-"}</strong>
          <p>AI 建议只面向已有待修复任务。</p>
        </div>
        <div>
          <span>待 AI 建议</span>
          <strong>{queueSummary.pending_ai_suggestion_count ?? "-"}</strong>
          <p>需要内容理解或生成式建议的问题。</p>
        </div>
        <div>
          <span>证据状态</span>
          <strong>{auditSummary.overall_status ?? "-"}</strong>
          <p>证据不足时应先处理定位或 provider 配置。</p>
        </div>
        <div>
          <span>建议预览</span>
          <strong>{previewSummary.preview_count ?? "-"}</strong>
          <p>预览后仍需回到修复处理页确认采用。</p>
        </div>
      </section>

      <div className="metrics compactMetrics">
        <Metric label="证据任务" value={auditSummary.task_count} />
        <Metric label="证据就绪" value={JSON.stringify(auditSummary.readiness_counts ?? {})} />
        <Metric label="预览状态" value={JSON.stringify(previewSummary.status_counts ?? {})} />
        <Metric label="校验问题" value={previewSummary.validation_issue_count} />
      </div>

      <div className="split">
        <SummaryCard
          title="AI 修复边界"
          value={{
            rule: "只生成建议，不应用修改",
            handoff: "回到修复处理页逐项采用",
            evidence_audit: aiEvidenceAudit?.audit_path,
            preview_count: previewSummary.preview_count
          }}
        />
        <SummaryCard
          title="证据审计摘要"
          value={{
            overall_status: auditSummary.overall_status,
            issue_counts: auditSummary.issue_counts,
            warning_counts: auditSummary.warning_counts,
            target_locator_counts: auditSummary.target_locator_counts,
            application_lane_counts: auditSummary.application_lane_counts
          }}
        />
      </div>

      <section className="subpanel">
        <div className="panelHeader">
          <div>
            <h3>AI 建议预览摘要</h3>
            <p className="panelLead">这里只确认建议是否已生成；采用、拒绝和应用复跑仍在修复处理页完成。</p>
          </div>
        </div>
        <div className="table">
          {aiPreviewRows.length === 0 && (
            <div className="row">
              <span>暂无 AI 建议预览</span>
              <span>点击“预览 AI 建议”后再回到修复处理页确认采用</span>
            </div>
          )}
          {aiPreviewRows.map((item, index) => (
            <div className="row" key={String(item.preview_id ?? index)}>
              <span>{String(item.status ?? "")}</span>
              <span>{String(item.format_rule_id ?? item.rule_id ?? "")}</span>
              <span>{String(item.fix_rule_id ?? item.strategy ?? "")}</span>
              <span>{String(item.reason ?? item.after ?? "").slice(0, 120)}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
