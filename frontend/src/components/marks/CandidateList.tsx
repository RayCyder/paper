export function CandidateList({
  title,
  candidateType,
  items,
  fields,
  onReview
}: {
  title: string;
  candidateType: "rule" | "fix";
  items: Array<Record<string, unknown>>;
  fields: string[];
  onReview: (candidateType: "rule" | "fix", candidateId: string, reviewStatus: string) => void;
}) {
  return (
    <section className="candidateList">
      <h3>{title}</h3>
      <div className="table">
        {items.slice(-10).map((item) => (
          <div className="row" key={String(item.candidate_id)}>
            {fields.map((field) => (
              <span key={field}>{String(item[field] ?? "")}</span>
            ))}
            <span className="inlineActions">
              <button type="button" onClick={() => onReview(candidateType, String(item.candidate_id), "accepted")}>通过</button>
              <button type="button" onClick={() => onReview(candidateType, String(item.candidate_id), "needs_revision")}>退修</button>
              <button type="button" onClick={() => onReview(candidateType, String(item.candidate_id), "rejected")}>拒绝</button>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
