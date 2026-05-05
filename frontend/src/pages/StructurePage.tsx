import { useMemo, useRef, useState } from "react";
import { JsonPreview, Metric, SummaryCard } from "../components/common";
import { PaperMarkdownPreview } from "../components/structure/PaperMarkdownPreview";
import { StructureReviewList } from "../components/structure/StructureReviewList";
import { StructureTree } from "../components/structure/StructureTree";
import { allStructureConfirmableItems, buildPaperStructureTree, extractStructureReviewItems } from "../lib/structure";
import type {
  StructureApplicationPayload,
  StructureConfirmationPayload,
  StructureDecision,
  StructurePayload,
  StructureReviewItem,
  StructureRevisionMarksPayload,
  UserMarkDraft
} from "../types/workflow";

export function StructurePage({
  structure,
  canConfirm,
  onReload,
  onConfirm,
  onApplyConfirmation,
  onExportRevisionMarks,
  onDraftMark,
  decisions,
  confirmation,
  application,
  revisionMarks,
  onDecisionChange,
  onAcceptAll
}: {
  structure: StructurePayload | null;
  canConfirm: boolean;
  onReload: () => void;
  onConfirm: (items: StructureReviewItem[]) => void;
  onApplyConfirmation: () => void;
  onExportRevisionMarks: () => void;
  onDraftMark: (draft: UserMarkDraft) => void;
  decisions: Record<string, StructureDecision>;
  confirmation: StructureConfirmationPayload | null;
  application: StructureApplicationPayload | null;
  revisionMarks: StructureRevisionMarksPayload | null;
  onDecisionChange: (item: StructureReviewItem, reviewStatus: StructureDecision["review_status"]) => void;
  onAcceptAll: (items: StructureReviewItem[]) => void;
}) {
  const contentSummary = (structure?.content_map.summary ?? {}) as Record<string, unknown>;
  const chapterSummary = (structure?.chapter_map.summary ?? {}) as Record<string, unknown>;
  const reviewItems = useMemo(() => extractStructureReviewItems(structure), [structure]);
  const allConfirmableItems = useMemo(() => allStructureConfirmableItems(structure), [structure]);
  const structureTree = useMemo(() => buildPaperStructureTree(structure), [structure]);
  const [activeNodeId, setActiveNodeId] = useState("");
  const treeNodeRefs = useRef<Record<string, HTMLElement | null>>({});
  const paperNodeRefs = useRef<Record<string, HTMLElement | null>>({});
  const confirmationSummary = confirmation?.summary ?? {};
  const acceptedCount = Object.values(decisions).filter((item) => item.review_status === "accepted").length;
  const needsRevisionCount = Object.values(decisions).filter((item) => item.review_status === "needs_revision").length;
  const confirmedSeparatorCount = Object.values(decisions).filter(
    (item) => item.review_status === "accepted" && item.target?.source === "chapter_map"
  ).length;

  function focusTreeNode(nodeId: string) {
    setActiveNodeId(nodeId);
    treeNodeRefs.current[nodeId]?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  function focusPaperNode(nodeId: string) {
    setActiveNodeId(nodeId);
    paperNodeRefs.current[nodeId]?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  return (
    <div className="panel">
      <div className="panelHeader">
        <h2>结构确认</h2>
        <div className="actions">
          <button type="button" onClick={onReload} disabled={!canConfirm}>刷新</button>
          <button type="button" onClick={() => onAcceptAll(allConfirmableItems)} disabled={!canConfirm || allConfirmableItems.length === 0}>
            全部接受
          </button>
          <button type="button" onClick={() => onConfirm(allConfirmableItems)} disabled={!canConfirm}>确认结构</button>
          <button
            type="button"
            onClick={onApplyConfirmation}
            disabled={!canConfirm || confirmation?.gate_status !== "ready"}
          >
            应用确认层
          </button>
          <button
            type="button"
            onClick={onExportRevisionMarks}
            disabled={!canConfirm || !confirmation || needsRevisionCount === 0}
          >
            退修转标记
          </button>
        </div>
      </div>
      <div className="metrics">
        <Metric label="内容块" value={contentSummary.block_count} />
        <Metric label="待复核" value={contentSummary.needs_review_count} />
        <Metric label="章节数" value={chapterSummary.chapter_count} />
        <Metric label="章节复核" value={chapterSummary.needs_review_count} />
        <Metric label="已接受" value={acceptedCount} />
        <Metric label="可确认" value={allConfirmableItems.length} />
        <Metric label="标题确认" value={confirmedSeparatorCount} />
        <Metric label="需退修" value={needsRevisionCount} />
        <Metric label="确认状态" value={confirmation?.gate_status} />
        <Metric label="未覆盖" value={confirmationSummary.uncovered_review_item_count} />
        <Metric label="派生层" value={application?.gate_status} />
      </div>
      <div className="structureReaderLayout">
        <PaperMarkdownPreview
          nodes={structureTree}
          activeNodeId={activeNodeId}
          nodeRefs={paperNodeRefs}
          onSelectNode={focusTreeNode}
        />
        <StructureTree
          nodes={structureTree}
          decisions={decisions}
          activeNodeId={activeNodeId}
          nodeRefs={treeNodeRefs}
          onFocusPaperNode={focusPaperNode}
          onDecisionChange={onDecisionChange}
          onDraftMark={onDraftMark}
        />
      </div>
      <StructureReviewList
        items={reviewItems}
        decisions={decisions}
        onDecisionChange={onDecisionChange}
        onDraftMark={onDraftMark}
      />
      {confirmation && (
        <div className="split">
          <SummaryCard title="确认摘要" value={confirmation.summary} />
          <SummaryCard
            title="确认阻断"
            value={{ blockers: confirmation.blockers, uncovered_review_items: confirmation.uncovered_review_items?.slice(0, 10) }}
          />
        </div>
      )}
      {application && (
        <div className="split">
          <SummaryCard title="派生摘要" value={application.summary} />
          <SummaryCard
            title="派生产物"
            value={{
              gate_status: application.gate_status,
              blockers: application.blockers,
              content_map_overrides: application.content_map_overrides,
              chapter_map_overrides: application.chapter_map_overrides
            }}
          />
        </div>
      )}
      {revisionMarks && (
        <div className="split">
          <SummaryCard title="退修标记摘要" value={revisionMarks.summary} />
          <SummaryCard
            title="退修标记结果"
            value={{
              status: revisionMarks.status,
              blockers: revisionMarks.blockers,
              created_marks: revisionMarks.created_marks,
              skipped_decisions: revisionMarks.skipped_decisions
            }}
          />
        </div>
      )}
      <details className="rawStructure">
        <summary>原始结构 JSON</summary>
        <JsonPreview value={structure?.chapter_map ?? {}} />
      </details>
    </div>
  );
}
