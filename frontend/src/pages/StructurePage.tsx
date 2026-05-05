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
  const contentReviewCount = toMetricNumber(contentSummary.needs_review_count);
  const chapterReviewCount = toMetricNumber(chapterSummary.needs_review_count);
  const totalReviewCount = contentReviewCount + chapterReviewCount;
  const confirmProgress = allConfirmableItems.length > 0
    ? Math.round((acceptedCount / allConfirmableItems.length) * 100)
    : 0;
  const statusText = structureStatusText({
    structure,
    reviewItemsCount: reviewItems.length,
    needsRevisionCount,
    gateStatus: String(confirmation?.gate_status ?? ""),
    applicationStatus: String(application?.gate_status ?? "")
  });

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
        <div>
          <h2>结构解析</h2>
          <p className="panelLead">先审阅论文解析结果，再确认结构是否可用于规则检查和生成下载。</p>
        </div>
        <div className="actions structureActions">
          <button type="button" onClick={onReload} disabled={!canConfirm}>刷新解析</button>
          <button type="button" onClick={() => onAcceptAll(allConfirmableItems)} disabled={!canConfirm || allConfirmableItems.length === 0}>
            接受全部可确认项
          </button>
          <button className="selectedAction" type="button" onClick={() => onConfirm(allConfirmableItems)} disabled={!canConfirm}>
            提交结构确认
          </button>
          <button
            type="button"
            onClick={onApplyConfirmation}
            disabled={!canConfirm || confirmation?.gate_status !== "ready"}
          >
            应用确认结果
          </button>
          <button
            type="button"
            onClick={onExportRevisionMarks}
            disabled={!canConfirm || !confirmation || needsRevisionCount === 0}
          >
            退修项转标记
          </button>
        </div>
      </div>
      <section className="structureOverview">
        <div className="structureStatusPanel">
          <span className="eyebrow">当前状态</span>
          <strong>{statusText}</strong>
          <p>
            {allConfirmableItems.length > 0
              ? `已接受 ${acceptedCount} / ${allConfirmableItems.length} 个可确认项`
              : "等待解析结果生成可确认项"}
          </p>
          <div className="progressTrack" aria-label={`结构确认进度 ${confirmProgress}%`}>
            <span style={{ width: `${confirmProgress}%` }} />
          </div>
        </div>
        <div className="metrics structureMetrics">
          <Metric label="内容块" value={contentSummary.block_count} />
          <Metric label="章节数" value={chapterSummary.chapter_count} />
          <Metric label="待复核" value={totalReviewCount} />
          <Metric label="需退修" value={needsRevisionCount} />
        </div>
        <div className="structureDetailPanel">
          <div>
            <span>标题确认</span>
            <strong>{confirmedSeparatorCount}</strong>
          </div>
          <div>
            <span>未覆盖</span>
            <strong>{confirmationSummary.uncovered_review_item_count ?? "-"}</strong>
          </div>
          <div>
            <span>确认状态</span>
            <strong>{confirmation?.gate_status ?? "未提交"}</strong>
          </div>
          <div>
            <span>派生状态</span>
            <strong>{application?.gate_status ?? "未应用"}</strong>
          </div>
        </div>
      </section>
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

function toMetricNumber(value: unknown): number {
  if (typeof value === "number") return value;
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function structureStatusText({
  structure,
  reviewItemsCount,
  needsRevisionCount,
  gateStatus,
  applicationStatus
}: {
  structure: StructurePayload | null;
  reviewItemsCount: number;
  needsRevisionCount: number;
  gateStatus: string;
  applicationStatus: string;
}) {
  if (!structure) return "等待上传并解析论文";
  if (applicationStatus === "ready" || applicationStatus === "applied") return "确认结果已应用";
  if (needsRevisionCount > 0) return `有 ${needsRevisionCount} 个退修项待处理`;
  if (gateStatus === "ready") return "结构确认可应用";
  if (reviewItemsCount === 0) return "未发现低置信度解析项";
  return `还有 ${reviewItemsCount} 个解析项待复核`;
}
