import { JsonPreview, Metric } from "../common";
import type {
  CandidateMergeAcceptancePayload,
  CandidateMergePackagePayload,
  CandidatePromotionPlanPayload,
  CandidateSkippedItem
} from "../../types/workflow";

export function SkippedIssuesList({ title, items }: { title: string; items: Array<CandidateSkippedItem> }) {
  if (!items.length) return null;
  return (
    <section className="candidateList">
      <h3>{title}</h3>
      <div className="table">
        {items.slice(0, 12).map((item) => {
          const reasons = [...(item.issues ?? []), ...(item.warnings ?? [])].join("；");
          return (
            <div className="row issueRow" key={`${item.kind}-${item.id}-${item.candidate_id}`}>
              <span>{item.status ?? ""}</span>
              <span>{item.kind ?? ""}</span>
              <span>{item.id ?? ""}</span>
              <span>{item.candidate_id ?? ""}</span>
              <span>{reasons}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function PromotionPlanSummary({ plan }: { plan: CandidatePromotionPlanPayload | null }) {
  if (!plan) return null;
  return (
    <section className="candidateList">
      <h3>晋级计划</h3>
      <div className="metrics compactMetrics">
        <Metric label="patch 项" value={plan.item_count} />
        <Metric label="可人工合并" value={plan.ready_for_manual_merge_count} />
        <Metric label="阻断" value={plan.blocked_count} />
        <Metric label="skipped" value={plan.skipped_count} />
      </div>
      <JsonPreview value={{ status_counts: plan.status_counts, blocker_counts: plan.blocker_counts }} />
    </section>
  );
}

export function MergePackageSummary({ mergePackage }: { mergePackage: CandidateMergePackagePayload | null }) {
  if (!mergePackage) return null;
  return (
    <section className="candidateList">
      <h3>合并包</h3>
      <div className="metrics compactMetrics">
        <Metric label="处理项" value={mergePackage.item_count} />
        <Metric label="写入 next" value={mergePackage.added_count} />
        <Metric label="合并阻断" value={mergePackage.blocked_count} />
        <Metric label="计划阻断" value={mergePackage.blocked_by_plan_count} />
      </div>
      <JsonPreview
        value={{
          status_counts: mergePackage.status_counts,
          kind_counts: mergePackage.kind_counts,
          issue_counts: mergePackage.issue_counts
        }}
      />
    </section>
  );
}

export function MergeAcceptanceSummary({ acceptance }: { acceptance: CandidateMergeAcceptancePayload | null }) {
  if (!acceptance) return null;
  return (
    <section className="candidateList">
      <h3>合并验收门</h3>
      <div className="metrics compactMetrics">
        <Metric label="状态" value={acceptance.gate_status} />
        <Metric label="阻断" value={acceptance.blocker_count} />
        <Metric label="警告" value={acceptance.warning_count} />
        <Metric label="修复 DSL" value={acceptance.fix_definition_valid ? "valid" : "invalid"} />
      </div>
      <JsonPreview
        value={{
          blockers: acceptance.blockers,
          warnings: acceptance.warnings,
          definition_counts: acceptance.definition_counts,
          coverage_regressions: acceptance.coverage_regressions,
          coverage_summary: acceptance.coverage_summary
        }}
      />
    </section>
  );
}
