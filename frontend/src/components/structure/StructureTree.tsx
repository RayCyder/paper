import type React from "react";
import type { PaperStructureNode, StructureAiReviewPayload, StructureDecision, StructureReviewItem, UserMarkDraft } from "../../types/workflow";
import { buildStructureMarkDraft, canAiReviewStructureNode, countNodeItems, structureNodeToReviewItem } from "../../lib/structure";

export function StructureTree({
  nodes,
  decisions,
  aiReviews,
  activeNodeId,
  nodeRefs,
  onFocusPaperNode,
  onDecisionChange,
  onAiReview,
  onDraftMark,
  loadingActions
}: {
  nodes: PaperStructureNode[];
  decisions: Record<string, StructureDecision>;
  aiReviews: Record<string, StructureAiReviewPayload>;
  activeNodeId: string;
  nodeRefs: React.MutableRefObject<Record<string, HTMLElement | null>>;
  onFocusPaperNode: (nodeId: string) => void;
  onDecisionChange: (item: StructureReviewItem, reviewStatus: StructureDecision["review_status"]) => void;
  onAiReview: (item: StructureReviewItem) => void;
  onDraftMark: (draft: UserMarkDraft) => void;
  loadingActions: Record<string, boolean>;
}) {
  return (
    <section className="paperTree">
      <div className="sectionHeader">
        <h3>论文结构树</h3>
        <span>{nodes.length} 个顶层分区</span>
      </div>
      {nodes.length > 0 ? (
        <div className="treeList">
          {nodes.map((node) => (
            <PaperStructureNodeView
              key={node.node_id}
              node={node}
              decisions={decisions}
              aiReviews={aiReviews}
              activeNodeId={activeNodeId}
              nodeRefs={nodeRefs}
              onFocusPaperNode={onFocusPaperNode}
              onDecisionChange={onDecisionChange}
              onAiReview={onAiReview}
              onDraftMark={onDraftMark}
              loadingActions={loadingActions}
            />
          ))}
        </div>
      ) : (
        <div className="emptyState">上传并解析后显示论文切分结构。</div>
      )}
    </section>
  );
}

function PaperStructureNodeView({
  node,
  decisions,
  aiReviews,
  activeNodeId,
  nodeRefs,
  onFocusPaperNode,
  onDecisionChange,
  onAiReview,
  onDraftMark,
  loadingActions
}: {
  node: PaperStructureNode;
  decisions: Record<string, StructureDecision>;
  aiReviews: Record<string, StructureAiReviewPayload>;
  activeNodeId: string;
  nodeRefs: React.MutableRefObject<Record<string, HTMLElement | null>>;
  onFocusPaperNode: (nodeId: string) => void;
  onDecisionChange: (item: StructureReviewItem, reviewStatus: StructureDecision["review_status"]) => void;
  onAiReview: (item: StructureReviewItem) => void;
  onDraftMark: (draft: UserMarkDraft) => void;
  loadingActions: Record<string, boolean>;
}) {
  const reviewItem = structureNodeToReviewItem(node);
  const decision = decisions[reviewItem.review_id];
  const aiReview = aiReviews[reviewItem.review_id];
  const aiReviewLoading = loadingActions[`structure.aiReview.${reviewItem.review_id}`];
  const canAiReview = canAiReviewStructureNode(node);
  return (
    <article
      className={`treeNode level${Math.min(node.level, 3)} ${activeNodeId === node.node_id ? "activeTreeNode" : ""}`}
      ref={(element) => {
        nodeRefs.current[node.node_id] = element;
      }}
    >
      <header className="treeNodeHeader">
        <button type="button" className="treeNodeTitle treeNodeJump" onClick={() => onFocusPaperNode(node.node_id)}>
          <strong>{node.label}</strong>
          <span>{node.title || "未命名分隔点"}</span>
          <small>
            块 {node.start_block ?? "-"}-{node.end_block ?? "-"} · 内容 {countNodeItems(node)}
          </small>
        </button>
        <div className="treeNodeActions">
          <button
            className={decision?.review_status === "accepted" ? "selectedAction" : ""}
            type="button"
            onClick={() => onDecisionChange(reviewItem, "accepted")}
          >
            确认
          </button>
          {canAiReview ? (
            <button
              className={aiReview ? "selectedAction" : ""}
              type="button"
              onClick={() => onAiReview(reviewItem)}
              disabled={aiReviewLoading}
            >
              {aiReviewLoading ? "复核中" : "AI复核"}
            </button>
          ) : null}
          <button type="button" onClick={() => onDraftMark(buildStructureMarkDraft(reviewItem))}>
            标记
          </button>
        </div>
      </header>
      {aiReview && (
        <div className="treeNodeAiReview">
          <strong>{aiReview.suggestion?.verdict ?? aiReview.status ?? "已复核"}</strong>
          <span>{aiReview.suggestion?.reason || "AI 复核结果需用户确认后才会影响结构。"}</span>
        </div>
      )}
      {node.children.length > 0 && (
        <div className="treeNodeBody">
          <div className="treeChildren">
            {node.children.map((child) => (
              <PaperStructureNodeView
                key={child.node_id}
                node={child}
                decisions={decisions}
                aiReviews={aiReviews}
                activeNodeId={activeNodeId}
                nodeRefs={nodeRefs}
                onFocusPaperNode={onFocusPaperNode}
                onDecisionChange={onDecisionChange}
                onAiReview={onAiReview}
                onDraftMark={onDraftMark}
                loadingActions={loadingActions}
              />
            ))}
          </div>
        </div>
      )}
    </article>
  );
}
