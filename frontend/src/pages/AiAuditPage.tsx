import { JsonPreview, LoadingButton, Metric, SummaryCard } from "../components/common";
import { filterActionableAiRuleReadinessItems } from "../lib/rules";
import type {
  AiEvidenceAuditPayload,
  AiLaneAuditPayload,
  AiRuleReadinessPayload
} from "../types/workflow";

export function AiAuditPage({
  aiRuleReadiness,
  aiEvidenceAudit,
  aiLaneAudit,
  onAuditAiRuleReadiness,
  onAuditAiEvidence,
  onAuditAiLanes,
  canAuditEvidence,
  canAuditLanes,
  loadingActions
}: {
  aiRuleReadiness: AiRuleReadinessPayload | null;
  aiEvidenceAudit: AiEvidenceAuditPayload | null;
  aiLaneAudit: AiLaneAuditPayload | null;
  onAuditAiRuleReadiness: () => void;
  onAuditAiEvidence: () => void;
  onAuditAiLanes: () => void;
  canAuditEvidence: boolean;
  canAuditLanes: boolean;
  loadingActions: Record<string, boolean>;
}) {
  const ruleSummary = aiRuleReadiness?.summary ?? {};
  const evidenceSummary = aiEvidenceAudit?.summary ?? {};
  const laneSummary = aiLaneAudit?.summary ?? {};
  const actionableRules = filterActionableAiRuleReadinessItems(aiRuleReadiness?.rules).slice(0, 20);

  return (
    <div className="panel">
      <div className="panelHeader">
        <h2>AI 审计</h2>
        <div className="actions">
          <LoadingButton
            type="button"
            onClick={onAuditAiRuleReadiness}
            loading={loadingActions["ai.ruleReadiness"]}
            loadingLabel="审计中"
          >
            审计 AI 规则
          </LoadingButton>
          <LoadingButton
            type="button"
            onClick={onAuditAiEvidence}
            disabled={!canAuditEvidence}
            loading={loadingActions["ai.evidenceAudit"]}
            loadingLabel="审计中"
          >
            审计修复证据
          </LoadingButton>
          <LoadingButton
            type="button"
            onClick={onAuditAiLanes}
            disabled={!canAuditLanes}
            loading={loadingActions["ai.laneAudit"]}
            loadingLabel="审计中"
          >
            审计 AI 分层
          </LoadingButton>
        </div>
      </div>

      <div className="metrics">
        <Metric label="规则状态" value={ruleSummary.overall_status} />
        <Metric label="规则数" value={ruleSummary.rule_count} />
        <Metric label="规则就绪" value={JSON.stringify(ruleSummary.readiness_counts ?? {})} />
        <Metric label="证据状态" value={evidenceSummary.overall_status} />
        <Metric label="AI 任务" value={evidenceSummary.task_count} />
        <Metric label="证据就绪" value={JSON.stringify(evidenceSummary.readiness_counts ?? {})} />
        <Metric label="分层状态" value={laneSummary.overall_status} />
        <Metric label="分层数量" value={laneSummary.lane_count} />
        <Metric label="分层风险" value={JSON.stringify(laneSummary.lane_risk_counts ?? {})} />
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
        <SummaryCard
          title="AI 分层边界"
          value={{
            lane_status_counts: laneSummary.lane_status_counts,
            lane_risk_counts: laneSummary.lane_risk_counts,
            audit_path: aiLaneAudit?.audit_path
          }}
        />
      </div>

      {(aiLaneAudit?.lanes ?? []).length > 0 && (
        <section className="summaryCard">
          <h3>AI 分层车道</h3>
          <div className="table">
            {(aiLaneAudit?.lanes ?? []).map((lane) => (
              <div className="row" key={String(lane.lane ?? lane.purpose)}>
                <span>{String(lane.status ?? "")}</span>
                <span>{String(lane.risk ?? "")}</span>
                <span>{String(lane.lane ?? "")}</span>
                <span>{String(lane.gate ?? "")}</span>
                <span>{String(lane.next_action ?? "")}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {actionableRules.length > 0 && (
        <section className="summaryCard">
          <h3>需处理的 AI 规则</h3>
          <div className="table">
            {actionableRules.map((item) => (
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
        <SummaryCard title="分层审计原始摘要" value={aiLaneAudit ?? {}} />
      </div>
      {!aiRuleReadiness && !aiEvidenceAudit && !aiLaneAudit && (
        <JsonPreview value={{ hint: "先运行 AI 规则审计、修复证据审计或 AI 分层审计" }} />
      )}
    </div>
  );
}
