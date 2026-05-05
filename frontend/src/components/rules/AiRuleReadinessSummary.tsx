import { JsonPreview, Metric } from "../common";
import type { AiRuleReadinessPayload } from "../../types/workflow";

export function AiRuleReadinessSummary({ readiness }: { readiness: AiRuleReadinessPayload | null }) {
  if (!readiness) return null;

  const summary = readiness.summary ?? {};

  return (
    <div className="subpanel">
      <h3>AI 规则判定就绪</h3>
      <div className="metrics compactMetrics">
        <Metric label="状态" value={summary.overall_status} />
        <Metric label="规则数" value={summary.rule_count} />
        <Metric label="AI 引擎" value={JSON.stringify(summary.engine_counts ?? {})} />
        <Metric label="就绪分布" value={JSON.stringify(summary.readiness_counts ?? {})} />
      </div>
      <JsonPreview
        value={{
          issue_counts: summary.issue_counts,
          warning_counts: summary.warning_counts,
          ai_usage_counts: summary.ai_usage_counts,
          audit_path: readiness.audit_path
        }}
      />
    </div>
  );
}
