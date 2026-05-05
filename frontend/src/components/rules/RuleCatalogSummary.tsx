import { JsonPreview, Metric } from "../common";
import type { FormatRuleCatalogPayload } from "../../types/workflow";

export function RuleCatalogSummary({ catalog }: { catalog: FormatRuleCatalogPayload | null }) {
  if (!catalog) return null;

  const summary = catalog.summary ?? {};

  return (
    <div className="subpanel">
      <h3>格式规则库</h3>
      <div className="metrics compactMetrics">
        <Metric label="规则数" value={summary.rule_count ?? catalog.rule_count} />
        <Metric label="节点数" value={summary.node_count} />
        <Metric label="修复覆盖" value={summary.repair_covered_rule_count} />
        <Metric label="未覆盖" value={summary.repair_uncovered_rule_count} />
      </div>
      <JsonPreview
        value={{
          check_method_counts: summary.check_method_counts,
          ai_usage_counts: summary.ai_usage_counts,
          readiness_counts: summary.readiness_counts,
          category_counts: summary.category_counts
        }}
      />
    </div>
  );
}
