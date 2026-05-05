import type React from "react";
import type { PaperStructureNode, StructureDecision, StructureReviewItem, UserMarkDraft } from "../../types/workflow";
import { buildStructureMarkDraft, countNodeItems, structureNodeToReviewItem } from "../../lib/structure";

export function StructureTree({
  nodes,
  decisions,
  activeNodeId,
  nodeRefs,
  onFocusPaperNode,
  onDecisionChange,
  onDraftMark
}: {
  nodes: PaperStructureNode[];
  decisions: Record<string, StructureDecision>;
  activeNodeId: string;
  nodeRefs: React.MutableRefObject<Record<string, HTMLElement | null>>;
  onFocusPaperNode: (nodeId: string) => void;
  onDecisionChange: (item: StructureReviewItem, reviewStatus: StructureDecision["review_status"]) => void;
  onDraftMark: (draft: UserMarkDraft) => void;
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
              activeNodeId={activeNodeId}
              nodeRefs={nodeRefs}
              onFocusPaperNode={onFocusPaperNode}
              onDecisionChange={onDecisionChange}
              onDraftMark={onDraftMark}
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
  activeNodeId,
  nodeRefs,
  onFocusPaperNode,
  onDecisionChange,
  onDraftMark
}: {
  node: PaperStructureNode;
  decisions: Record<string, StructureDecision>;
  activeNodeId: string;
  nodeRefs: React.MutableRefObject<Record<string, HTMLElement | null>>;
  onFocusPaperNode: (nodeId: string) => void;
  onDecisionChange: (item: StructureReviewItem, reviewStatus: StructureDecision["review_status"]) => void;
  onDraftMark: (draft: UserMarkDraft) => void;
}) {
  const reviewItem = structureNodeToReviewItem(node);
  const decision = decisions[reviewItem.review_id];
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
          <button
            className={decision?.review_status === "needs_revision" ? "selectedAction" : ""}
            type="button"
            onClick={() => onDecisionChange(reviewItem, "needs_revision")}
          >
            退修
          </button>
          <button type="button" onClick={() => onDraftMark(buildStructureMarkDraft(reviewItem))}>
            标记
          </button>
        </div>
      </header>
      {node.children.length > 0 && (
        <div className="treeNodeBody">
          <div className="treeChildren">
            {node.children.map((child) => (
              <PaperStructureNodeView
                key={child.node_id}
                node={child}
                decisions={decisions}
                activeNodeId={activeNodeId}
                nodeRefs={nodeRefs}
                onFocusPaperNode={onFocusPaperNode}
                onDecisionChange={onDecisionChange}
                onDraftMark={onDraftMark}
              />
            ))}
          </div>
        </div>
      )}
    </article>
  );
}
