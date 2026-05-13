import { useEffect, useMemo, useRef, useState } from "react";
import type React from "react";
import { LoadingButton, Metric } from "../components/common";
import {
  allStructureConfirmableItems,
  buildPaperStructureTree,
  extractChapterStructureGateItems,
  extractStructureReviewItems
} from "../lib/structure";
import type {
  PaperStructureNode,
  StructureApplicationPayload,
  StructureAiReviewPayload,
  StructureConfirmationPayload,
  StructureDecision,
  StructurePayload,
  StructureReviewItem,
  StructureRevisionMarksPayload,
  TaskRecord,
  UserMarkDraft
} from "../types/workflow";

export function StructurePage({
  structure,
  canConfirm,
  onReload,
  onResumeParse,
  onConfirm,
  onApplyConfirmation,
  onExportRevisionMarks,
  onDraftMark,
  onAiReview,
  decisions,
  aiReviews,
  confirmation,
  application,
  revisionMarks,
  lastTask,
  taskHistory,
  autoRefresh,
  onDecisionChange,
  loadingActions
}: {
  structure: StructurePayload | null;
  canConfirm: boolean;
  onReload: () => void;
  onResumeParse: () => void;
  onConfirm: (items: StructureReviewItem[]) => void;
  onApplyConfirmation: () => void;
  onExportRevisionMarks: () => void;
  onDraftMark: (draft: UserMarkDraft) => void;
  onAiReview: (item: StructureReviewItem) => void;
  decisions: Record<string, StructureDecision>;
  aiReviews: Record<string, StructureAiReviewPayload>;
  confirmation: StructureConfirmationPayload | null;
  application: StructureApplicationPayload | null;
  revisionMarks: StructureRevisionMarksPayload | null;
  lastTask: TaskRecord | null;
  taskHistory: TaskRecord[];
  autoRefresh: boolean;
  onDecisionChange: (item: StructureReviewItem, reviewStatus: StructureDecision["review_status"]) => void;
  loadingActions: Record<string, boolean>;
}) {
  const hasStructurePayload = Boolean(structure);
  const chapterStructurePhase = structure?.chapter_structure_phase ?? null;
  const chapterGateReady = hasStructurePayload && chapterStructurePhase?.ready !== false;
  const chapterGateIssueCount = Number(chapterStructurePhase?.issue_count ?? 0);
  const chapterGateItems = useMemo(() => extractChapterStructureGateItems(structure), [structure]);
  const reviewItems = useMemo(
    () => (chapterGateReady ? extractStructureReviewItems(structure) : chapterGateItems),
    [chapterGateItems, chapterGateReady, structure]
  );
  const allConfirmableItems = useMemo(
    () => (chapterGateReady ? allStructureConfirmableItems(structure) : chapterGateItems),
    [chapterGateItems, chapterGateReady, structure]
  );
  const confirmationSummary = confirmation?.summary ?? {};
  const acceptedCount = Object.values(decisions).filter((item) => item.review_status === "accepted").length;
  const needsRevisionCount = Object.values(decisions).filter((item) => item.review_status === "needs_revision").length;
  const aiReviewCount = Object.keys(aiReviews).length;
  const supportedAiReviewEntries = useMemo(
    () => Object.entries(aiReviews).filter(([, review]) => supportsTreeFirstAiReview(review)),
    [aiReviews]
  );
  const unsupportedAiReviewCount = aiReviewCount - supportedAiReviewEntries.length;
  const chapterGateAiReviews = useMemo(
    () => buildChapterGateAiReviews(chapterGateItems),
    [chapterGateItems]
  );
  const workspaceAiReviews = useMemo(
    () => (chapterGateReady ? Object.fromEntries(supportedAiReviewEntries) : chapterGateAiReviews),
    [chapterGateAiReviews, chapterGateReady, supportedAiReviewEntries]
  );
  const paperStructureTree = useMemo(() => buildPaperStructureTree(structure), [structure]);
  const contentBlockCount = useMemo(() => countStructureTreeBlocks(paperStructureTree), [paperStructureTree]);
  const chapterCount = useMemo(() => countStructureTreeNodes(paperStructureTree, "chapter"), [paperStructureTree]);
  const structureWorkspaceItems = useMemo(
    () => buildStructureWorkspaceItems(chapterGateReady ? reviewItems : chapterGateItems, workspaceAiReviews, decisions),
    [chapterGateItems, chapterGateReady, decisions, reviewItems, workspaceAiReviews]
  );
  const allAiReviewsSame = aiReviewCount > 0 && Object.values(aiReviews).every((review) => {
    const compareStatus = review?.structure_review_adjustment?.compare_status
      ?? review?.suggestion?.structure_tree_compare?.status
      ?? "missing";
    return String(compareStatus) === "same";
  });
  const autoPassingStructure = chapterGateReady
    && allAiReviewsSame
    && confirmation?.gate_status !== "ready"
    && application?.gate_status !== "ready"
    && application?.gate_status !== "applied";
  const [activeWorkspaceReviewId, setActiveWorkspaceReviewId] = useState("");
  const [activePaperNodeId, setActivePaperNodeId] = useState("");
  const paperNodeRefs = useRef<Record<string, HTMLElement | null>>({});
  useEffect(() => {
    if (!structureWorkspaceItems.length) {
      if (activeWorkspaceReviewId) setActiveWorkspaceReviewId("");
      return;
    }
    if (!structureWorkspaceItems.some((item) => item.reviewId === activeWorkspaceReviewId)) {
      setActiveWorkspaceReviewId(structureWorkspaceItems[0]?.reviewId ?? "");
    }
  }, [activeWorkspaceReviewId, structureWorkspaceItems]);
  const activeWorkspaceItem = structureWorkspaceItems.find((item) => item.reviewId === activeWorkspaceReviewId)
    ?? structureWorkspaceItems[0]
    ?? null;
  const activePaperBlockIndexes = useMemo(() => {
    const highlightedBlocks = activeWorkspaceItem?.changedBlocks.length
      ? activeWorkspaceItem.changedBlocks
      : blockIndexesFromRange(activeWorkspaceItem?.sharedSourceRange ?? activeWorkspaceItem?.currentScopeRange);
    return new Set(highlightedBlocks);
  }, [activeWorkspaceItem]);
  const relatedStructureTree = useMemo(
    () => filterStructureNodesByBlocks(paperStructureTree, activePaperBlockIndexes),
    [activePaperBlockIndexes, paperStructureTree]
  );
  useEffect(() => {
    if (!relatedStructureTree.length) {
      if (activePaperNodeId) setActivePaperNodeId("");
      return;
    }
    const firstHighlightedBlock = Array.from(activePaperBlockIndexes)[0];
    if (firstHighlightedBlock === undefined) {
      if (!activePaperNodeId) {
        setActivePaperNodeId(relatedStructureTree[0]?.node_id ?? "");
      }
      return;
    }
    const matchedNodeId = findStructureNodeIdForBlock(relatedStructureTree, firstHighlightedBlock);
    if (matchedNodeId && matchedNodeId !== activePaperNodeId) {
      setActivePaperNodeId(matchedNodeId);
    }
  }, [activePaperBlockIndexes, activePaperNodeId, relatedStructureTree]);
  const totalReviewCount = chapterGateReady ? reviewItems.length : chapterGateIssueCount;
  const confirmProgress = allConfirmableItems.length > 0
    ? Math.round((acceptedCount / allConfirmableItems.length) * 100)
    : 0;
  const parseTask = latestTaskByKind("parse_document", lastTask, taskHistory);
  const parseTaskStatus = buildParseTaskStatus(parseTask, autoRefresh, Boolean(structure));
  const canResumeParse = Boolean(parseTask && parseTask.kind === "parse_document" && parseTask.status === "failed" && !structure);
  const showParseMaintenance = !structure || canResumeParse || parseTask?.status === "failed";
  const canSubmitConfirmation = canConfirm
    && chapterGateReady
    && aiReviewCount > 0
    && allConfirmableItems.length > 0
    && confirmation?.gate_status !== "ready"
    && application?.gate_status !== "ready"
    && application?.gate_status !== "applied";
  const canApplyConfirmation = canConfirm && chapterGateReady && confirmation?.gate_status === "ready";
  const confirmationReady = confirmation?.gate_status === "ready";
  const canExportRevisionMarks = canConfirm && Boolean(confirmation) && needsRevisionCount > 0;
  const statusText = structureStatusText({
    structure,
    parseTaskStatus,
    chapterGateReady,
    chapterGateIssueCount,
    reviewItemsCount: reviewItems.length,
    needsRevisionCount,
    gateStatus: String(confirmation?.gate_status ?? ""),
    applicationStatus: String(application?.gate_status ?? "")
  });

  return (
    <div className="panel">
      <div className="panelHeader">
        <div>
          <h2>结构解析</h2>
          <p className="panelLead">
            {!hasStructurePayload
              ? "正在加载结构结果。"
              : chapterGateReady
              ? "解析基线树只作为内部事实；页面默认展示 AI 复核后的结构差异，用户只确认变化点。"
              : "先展示并确认 chaptermap 骨架，完成整体结构 AI 复核与人工确定后，再进入细粒度 structure 解析与复核。"}
          </p>
          {unsupportedAiReviewCount > 0 ? (
            <p className="panelLead">
              检测到 {unsupportedAiReviewCount} 条旧版 AI 结构复核产物。前端已取消旧版展示支持，请重新运行结构复核。
            </p>
          ) : null}
        </div>
        <div className="actions structureActions">
          <LoadingButton
            className={canApplyConfirmation ? undefined : "selectedAction"}
            type="button"
            onClick={() => onConfirm(allConfirmableItems)}
            disabled={!canSubmitConfirmation}
            loading={loadingActions["structure.confirm"]}
            loadingLabel="提交中"
          >
            {confirmationReady ? "确认记录已生成" : "一键确认结构"}
          </LoadingButton>
          <LoadingButton
            className={canApplyConfirmation ? "selectedAction" : undefined}
            type="button"
            onClick={onApplyConfirmation}
            disabled={!canApplyConfirmation}
            loading={loadingActions["structure.apply"]}
            loadingLabel="应用中"
          >
            确认后进入规则检查
          </LoadingButton>
        </div>
      </div>
      <section className="structureOverview">
        <div className="structureHeroPanel">
          <div className="structureHeroHeader">
            <div>
              <span className="eyebrow">当前状态</span>
            <strong>{statusText}</strong>
          </div>
          <div className="structureHeroBadge">
              {!hasStructurePayload ? "加载中" : chapterGateReady ? "AI 差异复核" : "chaptermap 复核"}
          </div>
          </div>
          <p>
            {!hasStructurePayload
              ? "正在读取当前 session 的结构结果和复核状态。"
              : !chapterGateReady
              ? `当前有 ${chapterGateIssueCount} 个 chaptermap 结构阻断项，需要先完成整体结构复核。`
              : autoPassingStructure
              ? "本轮结构 AI 复核没有发现差异，系统正在自动确认并进入规则检查。"
              : aiReviewCount > 0
              ? `已完成 ${aiReviewCount} 条 AI 结构复核，当前只展示复核差异和局部上下文。`
              : "等待 AI 结构复核完成后再展示结构差异。"}
          </p>
          <div className="progressTrack" aria-label={`结构确认进度 ${confirmProgress}%`}>
            <span style={{ width: `${confirmProgress}%` }} />
          </div>
          <div className="metrics structureMetrics">
            <Metric label="内容块" value={contentBlockCount || "-"} />
            <Metric label="章节数" value={chapterCount || "-"} />
            <Metric label={chapterGateReady ? "待复核" : "骨架阻断"} value={totalReviewCount} />
            <Metric label="AI复核" value={aiReviewCount} />
            <Metric label="已确认" value={acceptedCount} />
            <Metric label="待回退" value={needsRevisionCount} />
            <Metric label="未覆盖" value={confirmationSummary.uncovered_review_item_count ?? "-"} />
            <Metric label="下一步" value={canApplyConfirmation ? "应用确认" : confirmationReady ? "等待应用确认" : "先生成确认记录"} />
          </div>
          <div className="structureHeroActions">
            {showParseMaintenance && (
              <div className="structureMaintenanceActions" aria-label="结构解析维护动作">
                <LoadingButton
                  type="button"
                  onClick={onReload}
                  disabled={!canConfirm}
                  loading={loadingActions["structure.reload"]}
                  loadingLabel="刷新中"
                >
                  刷新解析
                </LoadingButton>
                <LoadingButton
                  type="button"
                  onClick={onResumeParse}
                  disabled={!canResumeParse}
                  loading={loadingActions["structure.resumeParse"]}
                  loadingLabel="继续中"
                >
                  继续解析
                </LoadingButton>
              </div>
            )}
            <LoadingButton
              type="button"
              onClick={onExportRevisionMarks}
              disabled={!canExportRevisionMarks}
              loading={loadingActions["structure.exportMarks"]}
              loadingLabel="转换中"
            >
              退修项转标记
            </LoadingButton>
          </div>
        </div>
      </section>
      {hasStructurePayload && (
        <section className="structureDiffWorkspace" aria-label="结构差异复核工作区">
          <div className="structureDiffSidebar">
            <div className="sectionHeader">
              <h3>{chapterGateReady ? "结构差异列表" : "chaptermap 差异列表"}</h3>
              <span className="issueMeta">{chapterGateReady ? "只显示有差异的复核项。" : "当前先处理 chaptermap 骨架差异。"}</span>
            </div>
            {structureWorkspaceItems.length > 0 ? (
              <div className="structureDiffList">
                {structureWorkspaceItems.map((item) => (
                  <button
                    key={item.reviewId}
                    type="button"
                    className={`structureDiffCard${item.reviewId === activeWorkspaceItem?.reviewId ? " selectedDiffCard" : ""}`}
                    onClick={() => setActiveWorkspaceReviewId(item.reviewId)}
                  >
                    <div className="structureDiffCardHeader">
                      <strong>{item.title}</strong>
                      <span className={`structureDiffStatus tone-${item.tone}`}>{item.statusLabel}</span>
                    </div>
                    <p>{item.summary}</p>
                    <div className="structureDiffExcerpt">
                      <span>{item.previewMeta}</span>
                      <p>{item.previewText}</p>
                    </div>
                    <div className="structureDiffMeta">
                      <span>风险 {item.riskLabel}</span>
                      <span>差异 {item.diffCount}</span>
                      <span>块 {item.changedBlocksLabel}</span>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <EmptyStructureDiffTable
                columns={["状态", "对象", "说明"]}
                row={[
                  autoPassingStructure ? "已完成" : "等待中",
                  autoPassingStructure ? "当前会话" : "结构复核",
                  autoPassingStructure ? "当前结构无需人工处理。" : "暂无可展示的结构差异。"
                ]}
              />
            )}
          </div>
          <div className="structureDiffDetail">
            {activeWorkspaceItem ? (
              <>
                <div className="sectionHeader">
                  <h3>{chapterGateReady ? "结构差异对比" : "chaptermap 差异对比"}</h3>
                  <div className="structureDiffHeaderActions">
                    <span className="issueMeta">{chapterGateReady ? "以本次发给 AI 的正文范围作为唯一对比基线。" : "当前展示 regex/navigation baseline 与 AI navigation subtree 的对比。"}</span>
                    <button type="button" onClick={() => onAiReview(activeWorkspaceItem.item)}>打开复核详情</button>
                  </div>
                </div>
                <div className="structureDiffCompareHeader">
                  <strong>{activeWorkspaceItem.title}</strong>
                  <div className="structureDiffCompareMeta">
                    <span className={`structureDiffStatus tone-${activeWorkspaceItem.tone}`}>{activeWorkspaceItem.statusLabel}</span>
                    <span>基线 {activeWorkspaceItem.sourceContent[0]?.meta || "未返回"}</span>
                    <span>模式 {activeWorkspaceItem.compareMode}</span>
                    <span>差异 {activeWorkspaceItem.diffCount}</span>
                  </div>
                </div>
                {activeWorkspaceItem.compareStatus === "source_scope_mismatch" ? (
                  <div className="structureCompareWarning">
                    当前旧树和 AI 树没有完全落在同一段 AI 输入正文范围内，先修正复核范围，再决定是否采用。
                  </div>
                ) : null}
                <div className="structureDiffSourceStrip" aria-label="对比基线">
                  <span className="structureDiffSourceStripLabel">对比基线</span>
                  <div className="structureDiffSourceStripBody">
                    {activeWorkspaceItem.sourceContent.length > 0 ? activeWorkspaceItem.sourceContent.map((line, index) => (
                      <div key={`${activeWorkspaceItem.reviewId}:source:${index}`} className="structureDiffSourceLine">
                        <strong>{line.meta}</strong>
                        <p>{line.text}</p>
                      </div>
                    )) : (
                      <div className="structureDiffSourceLine">
                        <strong>未返回对比基线</strong>
                        <p>当前复核结果没有附带本次发送给 AI 的正文内容。</p>
                      </div>
                    )}
                  </div>
                </div>
                <div className="structureGitDiff">
                  <section className="structureGitPane structureGitPaneCurrent">
                    <header className="structureGitPaneHeader">
                      <div>
                        <strong>当前结构</strong>
                        <span>
                          {activeWorkspaceItem.compareStatus === "source_scope_mismatch"
                            ? "当前树覆盖范围"
                            : "同一段基线正文下的当前解析结果。"}
                        </span>
                      </div>
                    </header>
                    <div className="structureGitPaneBody">
                      {activeWorkspaceItem.compareStatus === "source_scope_mismatch" ? (
                        <StructureScopeSummary
                          title="当前树覆盖范围"
                          blockRange={activeWorkspaceItem.currentScopeRange}
                          withinSharedSource={activeWorkspaceItem.currentScopeWithinSharedSource}
                        />
                      ) : (
                        <StructureOutline lines={activeWorkspaceItem.currentOutline} emptyText="当前 task 没有返回局部基线树。" />
                      )}
                    </div>
                  </section>
                  <section className="structureGitPane structureGitPaneAi">
                    <header className="structureGitPaneHeader">
                      <div>
                        <strong>AI 结构</strong>
                        <span>
                          {activeWorkspaceItem.compareStatus === "source_scope_mismatch"
                            ? "AI 树覆盖范围"
                            : "同一段基线正文下的 AI 候选结构。"}
                        </span>
                      </div>
                    </header>
                    <div className="structureGitPaneBody">
                      {activeWorkspaceItem.compareStatus === "source_scope_mismatch" ? (
                        <StructureScopeSummary
                          title="AI 树覆盖范围"
                          blockRange={activeWorkspaceItem.aiScopeRange}
                          withinSharedSource={activeWorkspaceItem.aiScopeWithinSharedSource}
                        />
                      ) : (
                        <StructureOutline lines={activeWorkspaceItem.aiOutline} emptyText="AI 没有返回新的结构子树。" />
                      )}
                    </div>
                  </section>
                </div>
              </>
            ) : (
              <>
                <div className="sectionHeader">
                  <h3>结构差异对比</h3>
                  <span className="issueMeta">等待左侧选择或新的结构复核结果。</span>
                </div>
                <EmptyStructureDiffTable
                  columns={["区域", "状态", "说明"]}
                  row={["详情面板", "空白", "请选择左侧复核项，或等待新的结构复核结果。"]}
                />
              </>
            )}
          </div>
        </section>
      )}
      {hasStructurePayload && chapterGateReady && (
        <section className="subpanel structurePaperPanel" aria-label="相关目录结构">
          <div className="sectionHeader">
            <h3>相关目录结构</h3>
            <span className="issueMeta">只保留当前差异涉及的章节、节和小节。</span>
          </div>
          <RelatedStructureTree
            nodes={relatedStructureTree}
            activeNodeId={activePaperNodeId}
            nodeRefs={paperNodeRefs}
            onSelectNode={setActivePaperNodeId}
          />
        </section>
      )}
      {revisionMarks && (
        <section className="subpanel structureRevisionNotice" aria-label="退修标记结果">
          <div className="sectionHeader">
            <h3>退修标记结果</h3>
            <span className="issueMeta">仅保留当前批次的转换结果摘要。</span>
          </div>
          <div className="metrics structureMetrics">
            <Metric label="创建标记" value={revisionMarks.summary?.created_count ?? "-"} />
            <Metric label="跳过决策" value={revisionMarks.summary?.skipped_count ?? "-"} />
            <Metric label="决策数" value={revisionMarks.summary?.revision_decision_count ?? "-"} />
            <Metric label="状态" value={revisionMarks.status ?? "-"} />
          </div>
        </section>
      )}
    </div>
  );
}

type StructureWorkspaceItem = {
  reviewId: string;
  item: StructureReviewItem;
  title: string;
  summary: string;
  previewText: string;
  previewMeta: string;
  tone: "neutral" | "attention" | "confirmed";
  statusLabel: string;
  compareStatus: string;
  compareMode: string;
  riskLabel: string;
  diffCount: number;
  changedBlocks: number[];
  changedBlocksLabel: string;
  localSegmentCount: number;
  aiSegmentCount: number;
  decisionLabel: string;
  diffLines: Array<{ title: string; detail: string }>;
  sourceContent: Array<{ meta: string; text: string }>;
  currentOutline: Array<{ depth: number; text: string }>;
  aiOutline: Array<{ depth: number; text: string }>;
  sharedSourceRange: unknown;
  currentScopeRange: unknown;
  aiScopeRange: unknown;
  currentScopeWithinSharedSource: unknown;
  aiScopeWithinSharedSource: unknown;
};

function buildStructureWorkspaceItems(
  reviewItems: StructureReviewItem[],
  aiReviews: Record<string, StructureAiReviewPayload>,
  decisions: Record<string, StructureDecision>
): StructureWorkspaceItem[] {
  const reviewItemById = new Map(reviewItems.map((item) => [item.review_id, item]));
  return Object.entries(aiReviews)
    .map(([reviewId, review]) => {
      const suggestion = review?.suggestion ?? {};
      const compare = suggestion.structure_tree_compare ?? {};
      const diffs = Array.isArray(compare.diffs) ? compare.diffs : [];
      const item = reviewItemById.get(reviewId) ?? fallbackReviewItem(reviewId, review);
      const changedBlocks = Array.from(
        new Set(
          diffs
            .map((diff) => numericValue(diff.block_index))
            .filter((value): value is number => value !== undefined)
        )
      ).sort((left, right) => left - right);
      const compareStatus = String(compare.status || "pending");
      const tone: StructureWorkspaceItem["tone"] = compareStatus === "changed" || compareStatus === "source_scope_mismatch"
        ? "attention"
        : compareStatus === "same"
        ? "confirmed"
        : "neutral";
      const sourceContent = compareSharedSourceContent(compare, review?.task);
      const preview = buildWorkspacePreview(item, sourceContent, changedBlocks);
      const riskLabel = String(compare.risk || "unknown");
      const summary = compareStatus === "changed"
        ? `AI 改动了 ${changedBlocks.length || diffs.length} 处局部结构，默认采用 AI 结果，必要时再回退。`
        : compareStatus === "source_scope_mismatch"
        ? "当前旧树与 AI 树使用的正文范围不一致，先修正复核范围，再决定是否采用。"
        : compareStatus === "same"
        ? "AI 认为当前局部结构与解析基线一致，可直接确认。"
        : "当前复核还没有稳定结构 diff，请打开详情查看原始任务和建议。";
      const decision = decisions[reviewId];
      return {
        reviewId,
        item,
        title: item.text || reviewId,
        summary,
        previewText: preview.text,
        previewMeta: preview.meta,
        tone,
        statusLabel: structureWorkspaceStatusLabel(compareStatus),
        compareStatus,
        compareMode: String(compare.compare_mode || "unknown"),
        riskLabel,
        diffCount: diffs.length,
        changedBlocks,
        changedBlocksLabel: changedBlocks.length > 0 ? changedBlocks.join(", ") : "-",
        localSegmentCount: numericValue(compare.summary?.local_segment_count) ?? 0,
        aiSegmentCount: numericValue(compare.summary?.ai_segment_count) ?? 0,
        decisionLabel: decision?.review_status === "accepted" ? "已确认" : decision?.review_status === "needs_revision" ? "待回退" : "未确认",
        diffLines: buildDiffLines(diffs),
        sourceContent,
        currentOutline: structureTreeOutline(readCompareTree(compare.before?.structure_tree)),
        aiOutline: structureTreeOutline(readCompareTree(compare.after?.structure_tree) ?? suggestion.structure_tree),
        sharedSourceRange: compare.shared_source_content?.block_range,
        currentScopeRange: compare.before?.block_range,
        aiScopeRange: compare.after?.block_range,
        currentScopeWithinSharedSource: compare.before?.is_within_shared_source,
        aiScopeWithinSharedSource: compare.after?.is_within_shared_source,
      };
    })
    .filter((item) => item.compareStatus !== "same")
    .sort((left, right) => workspaceItemRank(left) - workspaceItemRank(right) || left.title.localeCompare(right.title, "zh-CN"));
}

function buildChapterGateAiReviews(reviewItems: StructureReviewItem[]) {
  const result: Record<string, StructureAiReviewPayload> = {};
  for (const item of reviewItems) {
    const rawIssue = asRecord(item.evidence?.raw);
    const rawTarget = asRecord(rawIssue?.target);
    const rawSuggestion = asRecord(rawIssue?.suggestion);
    if (!rawSuggestion) continue;
    const review = {
      task: rawTarget ?? undefined,
      suggestion: rawSuggestion as StructureAiReviewPayload["suggestion"],
    } satisfies StructureAiReviewPayload;
    if (supportsTreeFirstAiReview(review)) {
      result[item.review_id] = review;
    }
  }
  return result;
}

function workspaceItemRank(item: StructureWorkspaceItem) {
  if (item.compareStatus === "changed") return 0;
  if (item.compareStatus === "source_scope_mismatch") return 1;
  if (item.compareStatus === "same") return 2;
  return 3;
}

function structureWorkspaceStatusLabel(status: string) {
  if (status === "changed") return "存在变化";
  if (status === "source_scope_mismatch") return "范围不一致";
  if (status === "same") return "无变化";
  if (status === "blocked") return "对比阻断";
  return "等待复核";
}

function fallbackReviewItem(reviewId: string, review: StructureAiReviewPayload): StructureReviewItem {
  const target = asRecord(review?.suggestion?.target) ?? asRecord(review?.task?.target) ?? {};
  const sourceValue = String(target.source || "");
  return {
    review_id: reviewId,
    source: sourceValue === "content_map" ? "content_map" : sourceValue === "chaptermap_v2" ? "chaptermap_v2" : "chapter_map",
    path: String(target.path || reviewId),
    object_type: String(target.target_type || ""),
    text: String(target.path || reviewId),
    evidence: {}
  };
}

function buildDiffLines(diffs: Array<Record<string, unknown>>) {
  return diffs.slice(0, 8).map((diff, index) => {
    const block = numericValue(diff.block_index);
    const before = diffValueSummary(diff.before);
    const after = diffValueSummary(diff.after);
    const changedFields = Array.isArray(diff.changed_fields)
      ? diff.changed_fields.filter((value): value is string => typeof value === "string" && value.trim().length > 0)
      : [];
    const changedFieldText = changedFields.length > 0 ? `；字段 ${changedFields.join("、")}` : "";
    return {
      title: String(diff.type || "") === "source_scope_mismatch" ? "正文范围不一致" : block === undefined ? `差异 ${index + 1}` : `块 ${block}`,
      detail: String(diff.type || "") === "source_scope_mismatch"
        ? `共享正文 ${formatBlockRange(diff.source_block_range)}；当前树 ${formatBlockRange(diff.current_tree_block_range)}；AI 树 ${formatBlockRange(diff.ai_tree_block_range)}`
        : `${String(diff.type || "structure_changed")} · ${before || "空"} -> ${after || "空"}${changedFieldText}`
    };
  });
}

function blockIndexesFromRange(value: unknown) {
  if (!Array.isArray(value) || value.length < 2) return [];
  const start = numericValue(value[0]);
  const end = numericValue(value[1]);
  if (start === undefined || end === undefined || end < start) return [];
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

function findStructureNodeIdForBlock(nodes: PaperStructureNode[], blockIndex: number): string | undefined {
  for (const node of nodes) {
    if (node.start_block !== undefined && node.end_block !== undefined && blockIndex >= node.start_block && blockIndex <= node.end_block) {
      const childMatch = findStructureNodeIdForBlock(node.children, blockIndex);
      return childMatch ?? node.node_id;
    }
    const childMatch = findStructureNodeIdForBlock(node.children, blockIndex);
    if (childMatch) return childMatch;
  }
  return undefined;
}

function filterStructureNodesByBlocks(
  nodes: PaperStructureNode[],
  blockIndexes: Set<number>
): PaperStructureNode[] {
  if (!nodes.length) return [];
  if (!blockIndexes.size) {
    return nodes.slice(0, 3).map(cloneStructureNodeWithoutItems);
  }
  return nodes
    .map((node) => filterStructureNodeByBlocks(node, blockIndexes))
    .filter((node): node is PaperStructureNode => Boolean(node));
}

function filterStructureNodeByBlocks(
  node: PaperStructureNode,
  blockIndexes: Set<number>
): PaperStructureNode | null {
  const childMatches = node.children
    .map((child) => filterStructureNodeByBlocks(child, blockIndexes))
    .filter((child): child is PaperStructureNode => Boolean(child));
  const localMatch = nodeMatchesAnyBlock(node, blockIndexes);
  if (!localMatch && childMatches.length === 0) return null;
  return {
    ...node,
    children: childMatches,
    items: [],
    content_item_refs: [],
  };
}

function cloneStructureNodeWithoutItems(node: PaperStructureNode): PaperStructureNode {
  return {
    ...node,
    children: node.children.map(cloneStructureNodeWithoutItems),
    items: [],
    content_item_refs: [],
  };
}

function nodeMatchesAnyBlock(node: PaperStructureNode, blockIndexes: Set<number>) {
  if (node.start_block === undefined || node.end_block === undefined) return false;
  for (const blockIndex of blockIndexes) {
    if (blockIndex >= node.start_block && blockIndex <= node.end_block) return true;
  }
  return false;
}

function diffValueSummary(value: unknown) {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (!Array.isArray(value)) return "";
  return value
    .map((entry) => {
      const record = asRecord(entry) ?? {};
      const type = String(record.type || "").trim();
      const role = String(record.role || "").trim();
      const label = String(record.label || "").trim();
      return [label, role, type].filter(Boolean).join(" / ");
    })
    .filter(Boolean)
    .join(" | ");
}

function compareSharedSourceContent(
  compare: NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"] | undefined,
  _task: Record<string, unknown> | undefined
) {
  const shared = compare?.shared_source_content;
  const text = firstText(shared?.shared_text, shared?.text_preview);
  const blockRange = Array.isArray(shared?.block_range) ? shared.block_range : [null, null];
  const paragraphCount = numericValue(shared?.paragraph_count);
  if (text) {
    return [{
      meta: `共享正文 · blocks ${formatBlockRange(blockRange)} · paragraphs ${paragraphCount ?? "-"}`,
      text,
    }];
  }
  return [];
}

function supportsTreeFirstAiReview(review: StructureAiReviewPayload | undefined) {
  const suggestion = review?.suggestion;
  if (!suggestion) return false;
  const reviewKind = String(suggestion.review_kind || "").trim();
  const compare = suggestion.structure_tree_compare;
  const hasBeforeTree = Boolean(readCompareTree(compare?.before?.structure_tree));
  const hasAfterTree = Boolean(readCompareTree(compare?.after?.structure_tree) ?? readCompareTree(suggestion.structure_tree));
  const hasSharedSource = typeof compare?.shared_source_content?.shared_text === "string";
  return Boolean(reviewKind) && Boolean(compare?.status) && hasBeforeTree && hasAfterTree && hasSharedSource;
}

function EmptyStructureDiffTable({
  title,
  columns,
  row,
}: {
  title?: string;
  columns: string[];
  row: string[];
}) {
  const gridTemplateColumns = `repeat(${columns.length}, minmax(0, 1fr))`;
  return (
    <div className="subpanel structureDiffEmpty">
      <div className="aiAppliedPreview emptyAiReviewTable" aria-label={title}>
        <div className="table">
          <div className="row tableHeader" style={{ gridTemplateColumns }}>
            {columns.map((column) => (
              <span key={column}>{column}</span>
            ))}
          </div>
          <div className="row emptyAiReviewRow" style={{ gridTemplateColumns }}>
            {row.map((value, index) => (
              <span key={`${title ?? "empty"}:${index}`}>{value}</span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function buildWorkspacePreview(
  item: StructureReviewItem,
  sourceContent: Array<{ meta: string; text: string }>,
  changedBlocks: number[]
) {
  if (changedBlocks.length > 0) {
    const matched = sourceContent.filter((segment) => {
      const block = blockNumberFromMeta(segment.meta);
      return block !== undefined && changedBlocks.includes(block);
    });
    if (matched.length > 0) {
      return {
        meta: changedBlocks.length === 1
          ? `变动段落 · 块 ${changedBlocks[0]}`
          : `变动段落 · 块 ${changedBlocks.slice(0, 4).join(", ")}`,
        text: matched.map((segment) => segment.text).join(" ").trim()
      };
    }
  }
  if (sourceContent[0]?.text) {
    return {
      meta: sourceContent[0].meta || "论文局部",
      text: sourceContent[0].text
    };
  }
  return {
    meta: "论文局部",
    text: currentReviewPreviewText(item)
  };
}

function blockNumberFromMeta(meta: string) {
  const matched = /块\s+(\d+)/.exec(meta);
  if (!matched) return undefined;
  return Number(matched[1]);
}

function formatBlockRange(value: unknown) {
  if (!Array.isArray(value) || value.length < 2) return "-";
  const [start, end] = value;
  if (start == null && end == null) return "-";
  return `${String(start ?? "-")}..${String(end ?? "-")}`;
}

function currentReviewPreviewText(item: StructureReviewItem) {
  const evidence = asRecord(item.evidence) ?? {};
  const paragraphTexts = Array.isArray(evidence.selected_paragraph_texts)
    ? evidence.selected_paragraph_texts.filter((value): value is string => typeof value === "string" && value.trim().length > 0).slice(0, 2)
    : [];
  if (paragraphTexts.length > 0) return paragraphTexts.join(" ").trim();
  return firstText(evidence.selected_text, item.text) || "当前卡片没有可展示的论文局部内容。";
}

function readCompareTree(tree: unknown) {
  return unwrapTreeNode(asRecord(tree));
}

function structureTreeOutline(tree: Record<string, unknown> | undefined) {
  const node = unwrapTreeNode(tree);
  const lines: Array<{ depth: number; text: string }> = [];
  collectStructureOutline(node, 0, lines);
  return lines.slice(0, 16);
}

function unwrapTreeNode(tree: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!tree) return undefined;
  const unit = asRecord(tree.unit);
  if (unit) return unit;
  return tree;
}

function collectStructureOutline(
  node: Record<string, unknown> | undefined,
  depth: number,
  lines: Array<{ depth: number; text: string }>
) {
  if (!node) return;
  const label = structureNodeText(node);
  if (label) lines.push({ depth, text: label });
  const children = Array.isArray(node.children) ? node.children : [];
  for (const child of children) {
    collectStructureOutline(asRecord(child) ?? undefined, depth + 1, lines);
  }
}

function structureNodeText(node: Record<string, unknown>) {
  const type = String(node.type || node.role || "").trim();
  const titleRecord = asRecord(node.title);
  const title = firstText(node.label, titleRecord?.text, node.text, node.name, node.id);
  const number = String(node.number || "").trim();
  const range = asRecord(node.range);
  const start = numericValue(range?.start_block ?? node.start_block);
  const end = numericValue(range?.end_block ?? node.end_block);
  const rangeText = start === undefined ? "" : end === undefined || end === start ? ` [${start}]` : ` [${start}-${end}]`;
  return [number, title || type].filter(Boolean).join(" ").trim() + rangeText;
}

function StructureOutline({
  lines,
  emptyText
}: {
  lines: Array<{ depth: number; text: string }>;
  emptyText: string;
}) {
  if (!lines.length) {
    return <p className="structureOutlineEmpty">{emptyText}</p>;
  }
  return (
    <div className="structureOutline">
      {lines.map((line, index) => (
        <div
          key={`${line.depth}:${index}:${line.text}`}
          className="structureOutlineLine"
          style={{ paddingLeft: `${line.depth * 18}px` }}
        >
          {line.text}
        </div>
      ))}
    </div>
  );
}

function StructureScopeSummary({
  title,
  blockRange,
  withinSharedSource
}: {
  title: string;
  blockRange: unknown;
  withinSharedSource: unknown;
}) {
  const isWithin = withinSharedSource === true;
  const isOutside = withinSharedSource === false;
  const verdict = isWithin ? "位于共享正文范围内" : isOutside ? "超出共享正文范围" : "未返回范围校验结果";
  return (
    <div className="structureEvidenceList" aria-label={title}>
      <div className="structureEvidenceCard">
        <strong>{title}</strong>
        <p>范围 {formatBlockRange(blockRange)}</p>
        <p>{verdict}</p>
      </div>
    </div>
  );
}

function RelatedStructureTree({
  nodes,
  activeNodeId,
  nodeRefs,
  onSelectNode,
}: {
  nodes: PaperStructureNode[];
  activeNodeId: string;
  nodeRefs: React.MutableRefObject<Record<string, HTMLElement | null>>;
  onSelectNode: (nodeId: string) => void;
}) {
  if (!nodes.length) {
    return (
      <div className="emptyState">
        当前差异没有返回可定位的章节结构。
      </div>
    );
  }
  return (
    <div className="treeList">
      {nodes.map((node) => (
        <RelatedStructureNode
          key={node.node_id}
          node={node}
          activeNodeId={activeNodeId}
          nodeRefs={nodeRefs}
          onSelectNode={onSelectNode}
        />
      ))}
    </div>
  );
}

function RelatedStructureNode({
  node,
  activeNodeId,
  nodeRefs,
  onSelectNode,
}: {
  node: PaperStructureNode;
  activeNodeId: string;
  nodeRefs: React.MutableRefObject<Record<string, HTMLElement | null>>;
  onSelectNode: (nodeId: string) => void;
}) {
  return (
    <article
      className={`treeNode level${Math.min(node.level, 3)} ${activeNodeId === node.node_id ? "activeTreeNode" : ""}`}
      ref={(element) => {
        nodeRefs.current[node.node_id] = element;
      }}
    >
      <header className="treeNodeHeader">
        <button type="button" className="treeNodeTitle treeNodeJump" onClick={() => onSelectNode(node.node_id)}>
          <strong>{node.label || node.kind}</strong>
          <span>{node.title || "未命名分隔点"}</span>
          <small>
            块 {node.start_block ?? "-"}-{node.end_block ?? "-"}
          </small>
        </button>
      </header>
      {node.children.length > 0 ? (
        <div className="treeNodeBody">
          <div className="treeChildren">
            {node.children.map((child) => (
              <RelatedStructureNode
                key={child.node_id}
                node={child}
                activeNodeId={activeNodeId}
                nodeRefs={nodeRefs}
                onSelectNode={onSelectNode}
              />
            ))}
          </div>
        </div>
      ) : null}
    </article>
  );
}

function asRecord(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function firstText(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function numericValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function countStructureTreeNodes(
  nodes: PaperStructureNode[],
  kind: PaperStructureNode["kind"]
): number {
  return nodes.reduce((sum, node) => {
    const local = node.kind === kind ? 1 : 0;
    return sum + local + countStructureTreeNodes(node.children, kind);
  }, 0);
}

function countStructureTreeBlocks(nodes: PaperStructureNode[]): number {
  const blockIndexes = new Set<number>();
  const collect = (value: PaperStructureNode) => {
    for (const item of value.items) {
      if (typeof item.block_index === "number") blockIndexes.add(item.block_index);
    }
    for (const child of value.children) collect(child);
  };
  for (const node of nodes) collect(node);
  return blockIndexes.size;
}

function latestTaskByKind(kind: string, lastTask: TaskRecord | null, history: TaskRecord[]): TaskRecord | null {
  const tasks = [lastTask, ...history].filter((task): task is TaskRecord => Boolean(task?.task_id));
  const matches = tasks.filter((task) => task.kind === kind);
  matches.sort((left, right) => taskTime(right) - taskTime(left));
  return matches[0] ?? null;
}

function buildParseTaskStatus(task: TaskRecord | null, autoRefresh: boolean, hasStructure: boolean) {
  if (!task && hasStructure) return null;
  if (!task) {
    return {
      tone: "waiting",
      title: "还没有读取到解析任务",
      detail: "当前页面没有解析任务记录；可以返回上传页发起解析，或用分享链接恢复已有解析流程。",
      phase: "-",
      countFacts: [],
      updatedAt: "-",
      taskId: "-"
    };
  }

  const phase = progressLabel(String(task.progress?.phase ?? task.kind ?? ""));
  const provider = readProgressString(task, "provider");
  const promptType = readProgressString(task, "prompt_type");
  const timeout = readProgressString(task, "timeout");
  const countFacts = buildParseProgressCountFacts(task);
  const updatedAt = formatTaskTime(task.updated_at ?? task.completed_at ?? task.created_at ?? "");
  const staleMinutes = activeTaskStaleMinutes(task);
  const taskId = shortTaskId(task.task_id);
  if (task.status === "failed") {
    return {
      tone: "failed",
      title: "解析任务失败",
      detail: "后端已经返回失败状态，不是正常等待；请查看错误信息后重新上传或重新解析。",
      phase,
      provider,
      promptType,
      timeout,
      countFacts,
      updatedAt,
      taskId,
      error: task.error?.message || "未返回具体错误信息"
    };
  }
  if (task.status === "queued") {
    if (staleMinutes >= 5) {
      return {
        tone: "attention",
        title: "解析任务排队过久",
        detail: `任务 ${staleMinutes} 分钟没有更新，可能后台任务队列没有继续执行；可以返回上传页重新发起解析。`,
        phase,
        provider,
        promptType,
        timeout,
        countFacts,
        updatedAt,
        taskId
      };
    }
    return {
      tone: "running",
      title: "解析任务排队中",
      detail: autoRefresh ? "任务已创建，页面正在自动刷新状态。" : "任务已创建，但当前没有检测到自动刷新；可点击刷新解析或重新进入该会话。",
      phase,
      provider,
      promptType,
      timeout,
      countFacts,
      updatedAt,
      taskId
    };
  }
  if (task.status === "running") {
    if (staleMinutes >= 5) {
      return {
        tone: "attention",
        title: "解析任务长时间无更新",
        detail: `任务 ${staleMinutes} 分钟没有心跳，可能后端线程已停止、服务重启或解析卡住；这不是正常短暂等待。`,
        phase,
        provider,
        promptType,
        timeout,
        countFacts,
        updatedAt,
        taskId
      };
    }
    return {
      tone: "running",
      title: "解析任务仍在运行",
      detail: autoRefresh ? "这是正常异步等待，页面会持续刷新；完成后会自动加载结构结果。" : "任务仍显示运行中，但当前没有检测到自动刷新；可手动刷新解析状态。",
      phase,
      provider,
      promptType,
      timeout,
      countFacts,
      updatedAt,
      taskId
    };
  }
  if (task.status === "completed" && !hasStructure) {
    return {
      tone: "attention",
      title: "解析已完成，结构尚未加载",
      detail: "任务已完成但页面还没有结构数据；点击“刷新解析”重新读取结构结果。",
      phase,
      provider,
      promptType,
      timeout,
      countFacts,
      updatedAt,
      taskId
    };
  }
  return null;
}

function activeTaskStaleMinutes(task: TaskRecord) {
  if (task.status !== "queued" && task.status !== "running") return 0;
  const value = task.updated_at ?? task.created_at ?? "";
  const updated = new Date(value).getTime();
  if (Number.isNaN(updated)) return 0;
  return Math.max(0, Math.floor((Date.now() - updated) / 60000));
}

function progressLabel(value: string) {
  const labels: Record<string, string> = {
    parse_document: "解析 Word 论文",
    parse_queued: "等待解析执行",
    parse_running: "读取 DOCX 并生成结构产物",
    manifest_ready: "已生成学生清单",
    content_map_running: "正在解析内容结构",
    content_map_done: "内容结构解析完成",
    chapter_map_running: "正在解析章节结构",
    chapter_map_done: "章节结构解析完成",
    ai_provider_call_start: "正在调用 AI provider",
    ai_provider_call_end: "AI provider 调用结束",
    task_timeout: "任务超时",
    parse_artifacts_ready: "解析产物已生成",
    parsed: "解析完成"
  };
  return labels[value] ?? (value || "-");
}

function buildParseProgressCountFacts(task: TaskRecord) {
  const facts: Array<{ label: string; value: string }> = [];
  const contentBlockCount = readProgressString(task, "content_block_count");
  const contentItemCount = readProgressString(task, "content_item_count");
  const contentNeedsReviewCount = readProgressString(task, "content_needs_review_count");
  const headingSplitCount = readProgressString(task, "chapter_heading_reconciliation_split_item_count");
  const restoredHeadingCount = readProgressString(task, "chapter_heading_reconciliation_restored_heading_count");
  const chapterCount = readProgressString(task, "chapter_count");
  const chapterNeedsReviewCount = readProgressString(task, "chapter_needs_review_count");
  const nonBodyItemCount = readProgressString(task, "non_body_item_count");
  if (contentBlockCount) facts.push({ label: "内容块", value: contentBlockCount });
  if (contentItemCount) facts.push({ label: "结构项", value: contentItemCount });
  if (headingSplitCount) facts.push({ label: "骨架拆分", value: headingSplitCount });
  if (restoredHeadingCount) facts.push({ label: "恢复标题", value: restoredHeadingCount });
  if (chapterCount) facts.push({ label: "章节", value: chapterCount });
  if (nonBodyItemCount) facts.push({ label: "图表对象", value: nonBodyItemCount });
  if (contentNeedsReviewCount || chapterNeedsReviewCount) {
    const totalNeedsReview = Number(contentNeedsReviewCount || 0) + Number(chapterNeedsReviewCount || 0);
    facts.push({ label: "待复核", value: String(totalNeedsReview) });
  }
  return facts;
}

function readProgressString(task: TaskRecord, key: string) {
  const value = task.progress?.[key];
  if (value === undefined || value === null || value === "") return "";
  return String(value);
}

function taskTime(task: TaskRecord) {
  const value = task.updated_at ?? task.completed_at ?? task.created_at ?? "";
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function formatTaskTime(value: string) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { hour12: false });
}

function shortTaskId(taskId: string) {
  if (!taskId) return "-";
  return taskId.length > 12 ? `${taskId.slice(0, 8)}...${taskId.slice(-4)}` : taskId;
}

function structureStatusText({
  structure,
  parseTaskStatus,
  chapterGateReady,
  chapterGateIssueCount,
  reviewItemsCount,
  needsRevisionCount,
  gateStatus,
  applicationStatus
}: {
  structure: StructurePayload | null;
  parseTaskStatus: ReturnType<typeof buildParseTaskStatus>;
  chapterGateReady: boolean;
  chapterGateIssueCount: number;
  reviewItemsCount: number;
  needsRevisionCount: number;
  gateStatus: string;
  applicationStatus: string;
}) {
  if (!structure && parseTaskStatus?.title) return parseTaskStatus.title;
  if (!structure) return "等待上传并解析论文";
  if (!chapterGateReady) return `chaptermap 结构复核待处理（${chapterGateIssueCount}）`;
  if (applicationStatus === "ready" || applicationStatus === "applied") return "确认结果已应用";
  if (needsRevisionCount > 0) return `有 ${needsRevisionCount} 个退修项待处理`;
  if (gateStatus === "ready") return "结构确认可应用";
  if (reviewItemsCount === 0) return "结构树可审阅";
  return `解析结果包含 ${reviewItemsCount} 个需关注信号`;
}
