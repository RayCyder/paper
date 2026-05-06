import { LoadingButton } from "../common";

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
              {fields.map((field) => (
                <span key={field}>{String(item[field] ?? "")}</span>
              ))}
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
