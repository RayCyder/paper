import { JsonPreview, Metric, SummaryCard } from "../components/common";
import type {
  AiEvidenceAuditPayload,
  AiRuleReadinessPayload
} from "../types/workflow";

export function AiAuditPage({
  aiRuleReadiness,
  aiEvidenceAudit,
  onAuditAiRuleReadiness,
  onAuditAiEvidence,
  canAuditEvidence
}: {
  aiRuleReadiness: AiRuleReadinessPayload | null;
  aiEvidenceAudit: AiEvidenceAuditPayload | null;
  onAuditAiRuleReadiness: () => void;
  onAuditAiEvidence: () => void;
  canAuditEvidence: boolean;
}) {
  const ruleSummary = aiRuleReadiness?.summary ?? {};
  const evidenceSummary = aiEvidenceAudit?.summary ?? {};
  const notReadyRules = (aiRuleReadiness?.rules ?? [])
    .filter((item) => item.readiness && item.readiness !== "ready")
    .slice(0, 20);

  return (
    <div className="panel">
      <div className="panelHeader">
        <h2>AI 审计</h2>
        <div className="actions">
          <button type="button" onClick={onAuditAiRuleReadiness}>审计 AI 规则</button>
          <button type="button" onClick={onAuditAiEvidence} disabled={!canAuditEvidence}>
            审计修复证据
          </button>
        </div>
      </div>

      <div className="metrics">
        <Metric label="规则状态" value={ruleSummary.overall_status} />
        <Metric label="规则数" value={ruleSummary.rule_count} />
        <Metric label="规则就绪" value={JSON.stringify(ruleSummary.readiness_counts ?? {})} />
        <Metric label="证据状态" value={evidenceSummary.overall_status} />
        <Metric label="AI 任务" value={evidenceSummary.task_count} />
        <Metric label="证据就绪" value={JSON.stringify(evidenceSummary.readiness_counts ?? {})} />
      </div>

      <div className="split">
        <SummaryCard
          title="AI 规则边界"
          value={{
            engine_counts: ruleSummary.engine_counts,
            ai_usage_counts: ruleSummary.ai_usage_counts,
            issue_counts: ruleSummary.issue_counts,
            warning_counts: ruleSummary.warning_counts,
            audit_path: aiRuleReadiness?.audit_path
          }}
        />
        <SummaryCard
          title="AI 证据边界"
          value={{
            issue_counts: evidenceSummary.issue_counts,
            warning_counts: evidenceSummary.warning_counts,
            target_locator_counts: evidenceSummary.target_locator_counts,
            application_lane_counts: evidenceSummary.application_lane_counts,
            audit_path: aiEvidenceAudit?.audit_path
          }}
        />
      </div>

      {notReadyRules.length > 0 && (
        <section className="summaryCard">
          <h3>需处理的 AI 规则</h3>
          <div className="table">
            {notReadyRules.map((item) => (
              <div className="row" key={String(item.rule_id ?? item.node_id)}>
                <span>{String(item.readiness ?? "")}</span>
                <span>{String(item.rule_id ?? "")}</span>
                <span>{String(item.engine ?? "")}</span>
                <span>{String(item.ai_usage ?? "")}</span>
                <span>{[...(item.issues ?? []), ...(item.warnings ?? [])].join("; ")}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="split">
        <SummaryCard title="规则审计原始摘要" value={aiRuleReadiness ?? {}} />
        <SummaryCard title="证据审计原始摘要" value={aiEvidenceAudit ?? {}} />
      </div>
      {!aiRuleReadiness && !aiEvidenceAudit && <JsonPreview value={{ hint: "先运行 AI 规则审计或修复证据审计" }} />}
    </div>
  );
}
