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
  if (items.length === 0) {
    return (
      <section className="candidateList structureReviewList">
        <div className="sectionTitleRow">
          <div>
            <h3>待复核解析项</h3>
            <p>没有低置信度解析项时，仍需在上方阅读区和结构树确认关键结构是否符合论文实际内容。</p>
          </div>
          <span>0 项</span>
        </div>
        <div className="emptyState">当前没有需要逐项复核的解析项。</div>
      </section>
    );
  }
  return (
    <section className="candidateList structureReviewList">
      <div className="sectionTitleRow">
        <div>
          <h3>待复核解析项</h3>
          <p>优先处理低置信度项；接受表示解析可用，退修表示后续需要转成标记或人工处理。</p>
        </div>
        <span>{items.length} 项</span>
      </div>
      <div className="table">
        <div className="row structureReviewRow tableHeader">
          <span>来源</span>
          <span>对象</span>
          <span>置信度</span>
          <span>解析内容</span>
          <span>复核原因</span>
          <span>处理</span>
        </div>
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
