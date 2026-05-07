import { LoadingButton } from "../common";

const FIELD_LABELS: Record<string, string> = {
  proposed_rule_id: "候选规则",
  candidate_kind: "旧类型",
  rule_type: "规则类型",
  classification_reason: "判定理由",
  fix_strategy: "修复策略",
  risk: "风险",
  review_status: "审核",
  fix_kind: "修复类型",
  required_evidence: "证据要求",
  check_method_proposal: "检查方法",
  execution_plan: "执行方案",
  post_checks: "后置检查"
};

export function CandidateList({
  title,
  candidateType,
  items,
  fields,
  onReview,
  loadingActions = {}
}: {
  title: string;
  candidateType: "rule" | "fix";
  items: Array<Record<string, unknown>>;
  fields: string[];
  onReview: (candidateType: "rule" | "fix", candidateId: string, reviewStatus: string) => void;
  loadingActions?: Record<string, boolean>;
}) {
  return (
    <section className="candidateList">
      <h3>{title}</h3>
      <div className="table">
        {items.slice(-10).map((item) => {
          const candidateId = String(item.candidate_id);
          const loading = loadingActions[`marks.review.${candidateId}`];
          return (
            <div className="row" key={candidateId}>
              <div className="candidateFields">
                {fields.map((field) => (
                  <span key={field} className={field === "classification_reason" ? "wide" : ""}>
                    <em>{FIELD_LABELS[field] ?? field}</em>
                    <strong>{formatCandidateField(item[field])}</strong>
                  </span>
                ))}
              </div>
              <span className="inlineActions">
                <LoadingButton
                  type="button"
                  onClick={() => onReview(candidateType, candidateId, "accepted")}
                  loading={loading}
                  loadingLabel="提交中"
                >
                  通过
                </LoadingButton>
                <LoadingButton
                  type="button"
                  onClick={() => onReview(candidateType, candidateId, "needs_revision")}
                  loading={loading}
                  loadingLabel="提交中"
                >
                  退修
                </LoadingButton>
                <LoadingButton
                  type="button"
                  onClick={() => onReview(candidateType, candidateId, "rejected")}
                  loading={loading}
                  loadingLabel="提交中"
                >
                  拒绝
                </LoadingButton>
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function formatCandidateField(value: unknown): string {
  if (Array.isArray(value)) {
    return value.map((item) => String(item)).join("、");
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.type === "string") return record.type;
    if (typeof record.strategy === "string") return record.strategy;
    if (typeof record.mode === "string") return record.mode;
    return JSON.stringify(value);
  }
  return String(value ?? "");
}
