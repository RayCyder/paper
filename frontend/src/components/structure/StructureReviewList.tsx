import type { StructureDecision, StructureReviewItem, UserMarkDraft } from "../../types/workflow";
import { buildStructureMarkDraft } from "../../lib/structure";

export function StructureReviewList({
  items,
  decisions,
  onDecisionChange,
  onDraftMark
}: {
  items: StructureReviewItem[];
  decisions: Record<string, StructureDecision>;
  onDecisionChange: (item: StructureReviewItem, reviewStatus: StructureDecision["review_status"]) => void;
  onDraftMark: (draft: UserMarkDraft) => void;
}) {
  if (items.length === 0) return null;
  return (
    <section className="candidateList">
      <h3>待复核结构项</h3>
      <div className="table">
        {items.slice(0, 30).map((item) => (
          <div className="row structureReviewRow" key={item.review_id}>
            <span>{item.source}</span>
            <span>{item.object_type ?? item.path}</span>
            <span>{item.confidence ?? "-"}</span>
            <span className="diffText">{item.text ?? item.reason ?? ""}</span>
            <span>{item.reason ?? ""}</span>
            <span className="inlineActions">
              <button
                className={decisions[item.review_id]?.review_status === "accepted" ? "selectedAction" : ""}
                type="button"
                onClick={() => onDecisionChange(item, "accepted")}
              >
                接受
              </button>
              <button
                className={decisions[item.review_id]?.review_status === "needs_revision" ? "selectedAction" : ""}
                type="button"
                onClick={() => onDecisionChange(item, "needs_revision")}
              >
                退修
              </button>
              <button type="button" onClick={() => onDraftMark(buildStructureMarkDraft(item))}>
                标记
              </button>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
