import { useMemo, useState } from "react";
import { LoadingButton, Metric } from "../components/common";
import {
  allStructureConfirmableItems,
  buildPaperStructureTree,
  extractChapterStructureGateItems,
  extractResolvedStructureReviewItems,
  extractStructureReviewItems,
  isChapterStructureGateReady
} from "../lib/structure";
import { providerTokenUsageLabel } from "../lib/tokenUsage";
import type {
  EngineContractPayload,
  PaperStructureNode,
  StructureAcceptancePayload,
  StructureApplicationPayload,
  StructureAiReviewPayload,
  StructureDecision,
  StructurePayload,
  StructureReviewItem,
  StructureRevisionMarksPayload,
  TaskRecord,
  UserMarkDraft
} from "../types/workflow";

export function StructurePage({
  structure,
  engineContract,
  canConfirm,
  onReload,
  onSelectKeepItems,
  onSelectAiItems,
  onConfirmStructure,
  onOpenNextStage,
  onExportRevisionMarks,
  onDraftMark,
  onAiReview,
  decisions,
  aiReviews,
  acceptance,
  application,
  revisionMarks,
  lastTask,
  taskHistory,
  autoRefresh,
  onDecisionChange,
  loadingActions
}: {
  structure: StructurePayload | null;
  engineContract: EngineContractPayload | null;
  canConfirm: boolean;
  onReload: () => void;
  onSelectKeepItems: (items: StructureReviewItem[]) => void;
  onSelectAiItems: (items: StructureReviewItem[]) => void;
  onConfirmStructure: (items: StructureReviewItem[]) => void;
  onOpenNextStage: (stage: "rules" | "fixes") => void;
  onExportRevisionMarks: () => void;
  onDraftMark: (draft: UserMarkDraft) => void;
  onAiReview: (item: StructureReviewItem) => void;
  decisions: Record<string, StructureDecision>;
  aiReviews: Record<string, StructureAiReviewPayload>;
  acceptance: StructureAcceptancePayload | null;
  application: StructureApplicationPayload | null;
  revisionMarks: StructureRevisionMarksPayload | null;
  lastTask: TaskRecord | null;
  taskHistory: TaskRecord[];
  autoRefresh: boolean;
  onDecisionChange: (
    item: StructureReviewItem,
    reviewStatus: StructureDecision["review_status"],
    options?: { applyAiSuggestion?: boolean; notes?: string; aiReview?: StructureAiReviewPayload }
  ) => void | Promise<void>;
  loadingActions: Record<string, boolean>;
}) {
  const [reviewListMode, setReviewListMode] = useState<"attention" | "all">("attention");
  const hasStructurePayload = Boolean(structure);
  const chapterStructurePhase = structure?.chapter_structure_phase ?? null;
  const chapterGateReady = isChapterStructureGateReady(structure);
  const chapterGateIssueCount = Number(chapterStructurePhase?.issue_count ?? 0);
  const chapterGateItems = useMemo(() => extractChapterStructureGateItems(structure), [structure]);
  const supportedAiReviewEntries = useMemo(
    () => Object.entries(aiReviews).filter(([, review]) => supportsTreeFirstAiReview(review)),
    [aiReviews]
  );
  const fallbackDetailedReviewItems = useMemo(
    () => buildFallbackDetailedReviewItems(supportedAiReviewEntries),
    [supportedAiReviewEntries]
  );
  const reviewItems = useMemo(
    () => {
      if (!chapterGateReady) return chapterGateItems;
      const extracted = extractStructureReviewItems(structure);
      return extracted.length > 0 ? extracted : fallbackDetailedReviewItems;
    },
    [chapterGateItems, chapterGateReady, fallbackDetailedReviewItems, structure]
  );
  const resolvedReviewItems = useMemo(
    () => chapterGateReady ? extractResolvedStructureReviewItems(structure) : [],
    [chapterGateReady, structure]
  );
  const allConfirmableItems = useMemo(
    () => {
      if (!chapterGateReady) return chapterGateItems;
      const extracted = allStructureConfirmableItems(structure);
      return extracted.length > 0 ? extracted : fallbackDetailedReviewItems;
    },
    [chapterGateItems, chapterGateReady, fallbackDetailedReviewItems, structure]
  );
  const acceptedCount = Object.values(decisions).filter((item) => item.review_status === "accepted").length;
  const needsRevisionCount = Object.values(decisions).filter((item) => item.review_status === "needs_revision").length;
  const aiReviewCount = Object.keys(aiReviews).length;
  const unsupportedAiReviewCount = aiReviewCount - supportedAiReviewEntries.length;
  const reviewItemIds = useMemo(
    () => new Set(reviewItems.map((item) => item.review_id)),
    [reviewItems]
  );
  const chapterGateAiReviews = useMemo(
    () => buildChapterGateAiReviews(chapterGateItems),
    [chapterGateItems]
  );
  const workspaceAiReviews = useMemo(
    () => (
      chapterGateReady
        ? Object.fromEntries(supportedAiReviewEntries.filter(([reviewId]) => reviewItemIds.has(reviewId) || reviewItemIds.has(normalizeStructureReviewId(reviewId))))
        : { ...aiReviews, ...chapterGateAiReviews }
    ),
    [aiReviews, chapterGateAiReviews, chapterGateReady, reviewItemIds, supportedAiReviewEntries]
  );
  const paperStructureTree = useMemo(() => buildPaperStructureTree(structure), [structure]);
  const structureWorkspaceCandidates = useMemo(
    () => buildStructureWorkspaceItems(chapterGateReady ? [...reviewItems, ...resolvedReviewItems] : chapterGateItems, workspaceAiReviews, decisions),
    [chapterGateItems, chapterGateReady, decisions, resolvedReviewItems, reviewItems, workspaceAiReviews]
  );
  const structureWorkspaceItems = useMemo(
    () => structureWorkspaceCandidates.filter((item) => item.compareStatus !== "same"),
    [structureWorkspaceCandidates]
  );
  const blockingReviewItems = useMemo(
    () => structureWorkspaceItems.map((item) => item.item),
    [structureWorkspaceItems]
  );
  const aiCandidateReviewItems = useMemo(
    () => structureWorkspaceItems
      .filter((item) => item.canAdoptAi)
      .map((item) => item.item),
    [structureWorkspaceItems]
  );
  const passedStructureWorkspaceItems = useMemo(
    () => structureWorkspaceCandidates.filter((item) => item.compareStatus === "same"),
    [structureWorkspaceCandidates]
  );
  const displayedWorkspaceItems = useMemo(
    () => {
      if (!chapterGateReady) return structureWorkspaceCandidates;
      if (reviewListMode === "all") return structureWorkspaceCandidates;
      return structureWorkspaceItems;
    },
    [chapterGateReady, reviewListMode, structureWorkspaceCandidates, structureWorkspaceItems]
  );
  const scopeMismatchCount = useMemo(
    () => structureWorkspaceCandidates.filter((item) => item.compareStatus === "source_scope_mismatch").length,
    [structureWorkspaceCandidates]
  );
  const allAiReviewsSame = aiReviewCount > 0 && Object.values(aiReviews).every((review) => {
    const rawCompareStatus = review?.structure_review_adjustment?.compare_status
      ?? review?.suggestion?.structure_tree_compare?.status
      ?? "missing";
    const compareStatus = effectiveStructureCompareStatus(review?.suggestion ?? {}, String(rawCompareStatus));
    return compareStatus === "same";
  });
  const autoPassingStructure = chapterGateReady
    && allAiReviewsSame
    && acceptance?.gate_status !== "ready"
    && application?.gate_status !== "ready"
    && application?.gate_status !== "applied";
  const workflowStageState = structure?.workflow_stage_state ?? structure?.session.workflow_stage_state ?? null;
  const backendCurrentStage = workflowStageState?.current_stage ?? "";
  const backendRecommendedStage = workflowStageState?.recommended_stage ?? "";
  const workflowStructureGate = workflowStageState?.gates?.structure;
  const workflowStructureBlocked = workflowStructureGate?.ready === false || workflowStructureGate?.status === "blocked";
  const applicationReady = application?.gate_status === "ready" || application?.gate_status === "applied";
  const structureAlreadyAdvanced = (applicationReady && !workflowStructureBlocked)
    || workflowStageState?.facts?.rules_ready === true
    || workflowStageState?.facts?.fixes_ready === true
    || backendCurrentStage === "rules"
    || backendCurrentStage === "fixes"
    || backendRecommendedStage === "rules"
    || backendRecommendedStage === "fixes";
  const nextMainStage = backendRecommendedStage === "fixes" || backendCurrentStage === "fixes" ? "fixes" : "rules";
  const nextMainStageLabel = nextMainStage === "fixes" ? "进入论文修复" : "进入规则检查";
  const totalReviewCount = displayedWorkspaceItems.length;
  const confirmProgress = allConfirmableItems.length > 0
    ? Math.round((acceptedCount / allConfirmableItems.length) * 100)
    : 0;
  const parseTask = latestTaskByKind("parse_document", lastTask, taskHistory);
  const parseTaskStatus = buildParseTaskStatus(parseTask, autoRefresh, Boolean(structure));
  const parseTaskActive = parseTask?.status === "queued" || parseTask?.status === "running";
  const parseCompletedWithoutStructure = parseTask?.status === "completed" && !structure;
  const parseAutoRefreshAbnormal = Boolean(parseTaskActive && !autoRefresh);
  const showParseMaintenance = !structure || parseCompletedWithoutStructure || parseAutoRefreshAbnormal;
  const canExportRevisionMarks = canConfirm && Boolean(acceptance) && needsRevisionCount > 0;
  const structureApplyBusy = Boolean(
    loadingActions["structure.apply.sequence"]
    || loadingActions["structure.confirm.keepAndRun"]
    || loadingActions["structure.confirm.aiAndRun"]
    || loadingActions["structure.confirm.finalize"]
    || loadingActions["structure.aiReview.keepOriginal"]
    || loadingActions["structure.apply"]
    || loadingActions["rules.run"]
  );
  const canFinalizeStructure = canConfirm
    && chapterGateReady
    && allConfirmableItems.length > 0
    && !structureAlreadyAdvanced
    && !structureApplyBusy;
  const canBulkKeepCurrent = canConfirm && blockingReviewItems.length > 0 && !structureAlreadyAdvanced && !structureApplyBusy;
  const canBulkAdoptAi = canConfirm && aiCandidateReviewItems.length > 0 && !structureAlreadyAdvanced && !structureApplyBusy;
  const selectedReviewCount = allConfirmableItems.filter((item) => decisions[item.review_id]?.review_status === "accepted").length;
  const pendingReviewCount = Math.max(0, allConfirmableItems.length - selectedReviewCount);
  const nonAdoptableAiCount = structureWorkspaceItems.filter((item) => !item.canAdoptAi && item.aiStructureSummary.length > 0).length;
  const statusText = structureStatusText({
    structure,
    parseTaskStatus,
    chapterGateReady,
    chapterGateIssueCount,
    reviewItemsCount: displayedWorkspaceItems.length,
    scopeMismatchCount,
    needsRevisionCount,
    gateStatus: String(acceptance?.gate_status ?? ""),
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
              ? "结构解析页负责承接结构阻断、章节骨架复核和局部结构处理；规则报告页只保留真正的规则问题。"
              : "先处理章节骨架，再进入局部结构复核；这里只有结构问题，不再和规则报告混放。"}
          </p>
          {unsupportedAiReviewCount > 0 ? (
            <p className="panelLead">
              检测到 {unsupportedAiReviewCount} 条旧版 AI 结构复核产物。前端已取消旧版展示支持，请重新运行结构复核。
            </p>
          ) : null}
        </div>
        <div className="actions structureActions">
          {structureAlreadyAdvanced ? (
            <button type="button" onClick={() => onOpenNextStage(nextMainStage)}>
              {nextMainStageLabel}
            </button>
          ) : (
            <LoadingButton
              type="button"
              onClick={() => onConfirmStructure(allConfirmableItems)}
              disabled={!canFinalizeStructure}
              loading={loadingActions["structure.confirm.finalize"] || loadingActions["structure.apply"] || loadingActions["structure.apply.sequence"]}
              loadingLabel={loadingActions["structure.apply"] ? "进入规则检查中" : "确认中"}
            >
              确认结构并进入规则检查
            </LoadingButton>
          )}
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
              {!hasStructurePayload ? "加载中" : chapterGateReady ? "结构接受入口" : "chaptermap 复核"}
          </div>
          </div>
          <p>
            {!hasStructurePayload
              ? "正在读取当前 session 的结构结果和复核状态。"
              : !chapterGateReady
              ? scopeMismatchCount > 0
                ? `当前没有成立的结构树差异；有 ${scopeMismatchCount} 条复核结果属于正文范围不一致，需要先修正基线。`
                : `当前有 ${chapterGateIssueCount} 个 chaptermap 结构阻断项，需要先完成整体结构复核。`
              : autoPassingStructure
              ? "本轮结构 AI 复核没有发现差异，系统正在自动接受并进入规则检查。"
              : structureWorkspaceItems.length === 0 && aiReviewCount > 0
              ? `已完成 ${aiReviewCount} 条 AI 结构复核，当前全部通过，默认隐藏通过项；需要时可切换查看完整复核列表。`
              : aiReviewCount > 0
              ? `已完成 ${aiReviewCount} 条 AI 结构复核，当前只展示需要你处理的结构差异和阻断项。`
              : "等待 AI 结构复核完成后，再进入局部结构处理。"}
          </p>
          <div className="progressTrack" aria-label={`结构接受进度 ${confirmProgress}%`}>
            <span style={{ width: `${confirmProgress}%` }} />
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
      {hasStructurePayload && structureWorkspaceCandidates.length > 0 && (
        <section className="subpanel" aria-label="结构复核显示选项">
          <div className="sectionHeader">
            <h3>结构复核列表</h3>
            <span className="issueMeta">
              {structureWorkspaceItems.length > 0
                ? `结构复核阻断：${structureWorkspaceItems.length} 条待确认；另有 ${passedStructureWorkspaceItems.length} 条通过项。`
                : `结构复核阻断：0 条；当前 ${passedStructureWorkspaceItems.length} 条 AI 结构复核均已通过，默认隐藏。`}
            </span>
          </div>
          <div className="actions structureReviewToolbar" aria-label="结构复核列表操作">
            <div role="radiogroup" aria-label="结构复核列表显示模式">
              <label>
                <input
                  type="radio"
                  name="structure-review-list-mode"
                  checked={reviewListMode === "attention"}
                  onChange={() => setReviewListMode("attention")}
                />
                仅显示需关注项
              </label>
              <label>
                <input
                  type="radio"
                  name="structure-review-list-mode"
                  checked={reviewListMode === "all"}
                  onChange={() => setReviewListMode("all")}
                />
                显示全部 AI 结构复核（{structureWorkspaceCandidates.length}）
              </label>
            </div>
            <button
              type="button"
              disabled={!canBulkKeepCurrent}
              onClick={() => onSelectKeepItems(blockingReviewItems)}
            >
              一键保留原结构
            </button>
            <button
              type="button"
              disabled={!canBulkAdoptAi}
              onClick={() => onSelectAiItems(aiCandidateReviewItems)}
            >
              一键采用 AI 结构
            </button>
            <span className="issueMeta">
              {structureAlreadyAdvanced
                ? "结构已确认并进入后续阶段，结构决策按钮已锁定。"
                : `已选择 ${selectedReviewCount} 项；未选择 ${pendingReviewCount} 项将默认保留原结构`}
              {nonAdoptableAiCount > 0 ? `；${nonAdoptableAiCount} 项 AI 结构不可采纳` : ""}
            </span>
          </div>
        </section>
      )}
      {hasStructurePayload && displayedWorkspaceItems.length > 0 && (
        <section className="structureIssueStack" aria-label="结构差异复核工作区">
          <div className="sectionHeader">
            <h3>结构复核列表</h3>
            <span className="issueMeta">
              {chapterGateReady
                ? reviewListMode === "all"
                  ? "按问题逐条展示全部 AI 结构复核结果；默认只需要确认存在变化的项目。"
                  : "按问题逐条展示真实结构差异，可单独确认，也可一键确认全部。"
                : "当前先处理章节骨架范围问题；范围异常也会在这里展开，方便直接看正文边界。"}
            </span>
          </div>
          {displayedWorkspaceItems.map((workspaceItem, index) => {
            const currentDecision = decisions[workspaceItem.reviewId];
            const decisionStatus = currentDecision?.review_status ?? "pending";
            const decisionOutcome = structureDecisionOutcome(currentDecision, structureAlreadyAdvanced);
            return (
              <article key={workspaceItem.reviewId} className="structureIssueCard">
                <header className="structureIssueHeader">
                  <div className="structureIssueTitleGroup">
                    <div className="structureIssueIndex">问题 {index + 1}</div>
                    <div>
                      <strong>{workspaceItem.title}</strong>
                      <p>{workspaceItem.summary}</p>
                    </div>
                  </div>
                  <div className="structureIssueHeaderMeta">
                    <span className={`structureDiffStatus tone-${workspaceItem.tone}`}>{workspaceItem.statusLabel}</span>
                    <span>模式 {structureCompareModeLabel(workspaceItem.compareMode)}</span>
                    {workspaceItem.displayKind !== "review_error" && (
                      <>
                        <span>差异 {workspaceItem.diffCount}</span>
                        <span>块 {workspaceItem.changedBlocksLabel}</span>
                        <span>推荐 {workspaceItem.preferredCandidateLabel}</span>
                        <span>共识 {workspaceItem.consensusLabel}</span>
                      </>
                    )}
                    <span>状态 {workspaceItem.decisionLabel}</span>
                    <span className={`structureDiffStatus tone-${decisionOutcome.tone}`}>
                      {decisionOutcome.label}
                    </span>
                  </div>
                </header>

                {workspaceItem.displayKind === "review_error" && (
                  <div className="structureReviewErrorPanel" aria-label={`问题 ${index + 1} 的复核运行错误`}>
                    <strong>这不是结构差异，而是 AI 复核结果格式错误。</strong>
                    <p>{workspaceItem.summary}</p>
                    <div className="structureIssueDiffFacts">
                      {workspaceItem.diffLines.map((line) => renderStructureDiffLine(workspaceItem.reviewId, line, "error"))}
                    </div>
                  </div>
                )}

                <footer className="structureIssueFooter">
                  <div className="structureIssueDiffFacts">
                    {workspaceItem.diffLines.slice(0, 3).map((line) => renderStructureDiffLine(workspaceItem.reviewId, line))}
                  </div>
                  <div className="structureIssueActions">
                      <button
                        type="button"
                        className={decisionStatus === "accepted" && !currentDecision?.ai_review_suggestion ? "selectedAction" : ""}
                        disabled={structureAlreadyAdvanced || structureApplyBusy}
                        onClick={() => {
                        void onDecisionChange(workspaceItem.item, "accepted", { notes: "保留原结构" });
                      }}
                    >
                      保留原结构
                    </button>
                    {workspaceItem.displayKind !== "review_error" && workspaceItem.aiStructureSummary.length > 0 ? (
                      <button
                        type="button"
                        className={decisionStatus === "accepted" && currentDecision?.ai_review_suggestion ? "selectedAction" : ""}
                        disabled={!workspaceItem.canAdoptAi || structureAlreadyAdvanced || structureApplyBusy}
                        title={
                          structureAlreadyAdvanced
                            ? "结构已确认并进入后续阶段，不能再次修改结构决策"
                            : workspaceItem.canAdoptAi
                              ? undefined
                              : "AI 结构不满足可采纳约束，默认保留原结构"
                        }
                        onClick={() => {
                          void onDecisionChange(workspaceItem.item, "accepted", {
                            applyAiSuggestion: true,
                            aiReview: workspaceItem.review,
                            notes: "采用 AI 结构"
                          });
                        }}
                      >
                        采用 AI 结构
                      </button>
                    ) : null}
                  </div>
                </footer>
              </article>
            );
          })}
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
  review?: StructureAiReviewPayload;
  title: string;
  summary: string;
  aiPromptText: string;
  aiPromptLines: string[];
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
  diffLines: StructureDiffLine[];
  currentStructureSummary: StructureSummaryLine[];
  ruleStructureSummary: StructureSummaryLine[];
  aiStructureSummary: StructureSummaryLine[];
  canAdoptAi: boolean;
  preferredCandidateLabel: string;
  consensusLabel: string;
  displayKind?: "structure_diff" | "review_error";
  sharedSourceRange: unknown;
  currentScopeRange: unknown;
  aiScopeRange: unknown;
  currentScopeWithinSharedSource: unknown;
  aiScopeWithinSharedSource: unknown;
};

type StructureSummaryLine = {
  meta: string;
  text: string;
  changed?: boolean;
};

type StructureDiffLine = {
  title: string;
  detail: string;
  sourceText?: string;
  lineNumber?: string;
  contextBefore?: StructureDiffContextLine[];
  contextAfter?: StructureDiffContextLine[];
  before?: string;
  after?: string;
  beforeRoleRail?: StructureDiffRoleRail;
  afterRoleRail?: StructureDiffRoleRail;
};

type StructureDiffContextLine = {
  lineNumber: string;
  text: string;
  roleRail?: StructureDiffRoleRail;
};

type StructureDiffRoleRail = {
  label: string;
  meta: string[];
};

function renderStructureDiffContextLine(
  reviewId: string,
  lineTitle: string,
  context: StructureDiffContextLine,
  keySuffix: string
) {
  return (
    <div key={`${reviewId}:${keySuffix}:${lineTitle}:${context.lineNumber}`} className="structureCodeDiffLine structureCodeDiffLineContext">
      <span className="structureCodeDiffLineNumber" aria-label={`上下文块 ${context.lineNumber}`}>
        {context.lineNumber}
      </span>
      <span className="structureCodeDiffSign" aria-hidden="true"> </span>
      <code>{context.text}</code>
      <StructureDiffRoleRailView label="上下文" rail={context.roleRail} />
    </div>
  );
}

function renderStructureDiffLine(reviewId: string, line: StructureDiffLine, keySuffix = "diff") {
  if (line.before || line.after) {
    return (
      <div key={`${reviewId}:${keySuffix}:${line.title}`} className="structureIssueFact structureIssueDiffBlock">
        <strong>{line.title}</strong>
        <div className="structureCodeDiff" aria-label={`${line.title} 结构差异`}>
          {line.contextBefore?.map((context) => renderStructureDiffContextLine(reviewId, line.title, context, `${keySuffix}:before`))}
          <div className="structureCodeDiffLine structureCodeDiffLineDelete">
            <span className="structureCodeDiffLineNumber" aria-label={line.lineNumber ? `块 ${line.lineNumber}` : "无块号"}>
              {line.lineNumber || "-"}
            </span>
            <span className="structureCodeDiffSign" aria-hidden="true">-</span>
            <code>{line.before || "空"}</code>
            <StructureDiffRoleRailView label="当前" rail={line.beforeRoleRail} />
          </div>
          <div className="structureCodeDiffLine structureCodeDiffLineAdd">
            <span className="structureCodeDiffLineNumber" aria-label={line.lineNumber ? `块 ${line.lineNumber}` : "无块号"}>
              {line.lineNumber || "-"}
            </span>
            <span className="structureCodeDiffSign" aria-hidden="true">+</span>
            <code>{line.after || "空"}</code>
            <StructureDiffRoleRailView label="AI" rail={line.afterRoleRail} />
          </div>
          {line.contextAfter?.map((context) => renderStructureDiffContextLine(reviewId, line.title, context, `${keySuffix}:after`))}
        </div>
        <span className="structureDiffDetail">{line.detail}</span>
      </div>
    );
  }
  return (
    <div key={`${reviewId}:${keySuffix}:${line.title}`} className="structureIssueFact">
      <strong>{line.title}</strong>
      <span>{line.detail}</span>
    </div>
  );
}

function StructureDiffRoleRailView({ label, rail }: { label: string; rail?: StructureDiffRoleRail }) {
  return (
    <span className="structureCodeDiffRoleRail" aria-label={`${label}角色定位`}>
      <strong>{rail?.label ? `${label}：${rail.label}` : `${label}：-`}</strong>
      {rail?.meta.map((item) => <small key={`${label}:${item}`}>{item}</small>)}
    </span>
  );
}

function buildStructureWorkspaceItems(
  reviewItems: StructureReviewItem[],
  aiReviews: Record<string, StructureAiReviewPayload>,
  decisions: Record<string, StructureDecision>
): StructureWorkspaceItem[] {
  const reviewItemById = new Map(reviewItems.map((item) => [item.review_id, item]));
  const reviewItemByNormalizedId = new Map(reviewItems.map((item) => [normalizeStructureReviewId(item.review_id), item]));
  const reviewIds = Array.from(new Set([
    ...reviewItems.map((item) => item.review_id),
    ...Object.keys(aiReviews).filter((reviewId) => !reviewItemByNormalizedId.has(normalizeStructureReviewId(reviewId))),
  ]));
  return reviewIds
    .map((reviewId) => {
      const review = aiReviews[reviewId] ?? aiReviews[`content:${reviewId}`] ?? aiReviews[normalizeStructureReviewId(reviewId)];
      const suggestion = review?.suggestion ?? {};
      const compare = suggestion.structure_tree_compare ?? {};
      const diffs = Array.isArray(compare.diffs) ? compare.diffs : [];
      const item = reviewItemById.get(reviewId) ?? reviewItemByNormalizedId.get(normalizeStructureReviewId(reviewId)) ?? fallbackReviewItem(reviewId, review);
      if (supportsTreeFirstAiReview(review)) {
        return workspaceItemFromTreeFirstReview(reviewId, item, review, suggestion, compare, decisions[item.review_id] ?? decisions[reviewId]);
      }
      const holisticIssue = holisticBlockedWorkspaceItem(reviewId, item, review, decisions[reviewId]);
      if (holisticIssue) {
        return holisticIssue;
      }
      const overlayEvidence = overlayStructureEvidence(item);
      if (overlayEvidence) {
        const decision = decisions[reviewId];
        return workspaceItemFromOverlayEvidence(reviewId, item, overlayEvidence, decision);
      }
      const decision = decisions[reviewId];
      const fallbackItem: StructureWorkspaceItem = {
        reviewId,
        item,
        review,
        title: item.text || reviewId,
        summary: "当前复核还没有稳定结构 diff，请打开详情查看原始任务和建议。",
        aiPromptText: reviewAiPromptText(review, item, "AI 尚未返回可展示的文字建议。"),
        aiPromptLines: reviewAiPromptLines(review, item, "AI 尚未返回可展示的文字建议。"),
        previewText: currentReviewPreviewText(item),
        previewMeta: "论文局部",
        tone: "neutral",
        statusLabel: structureWorkspaceStatusLabel("pending"),
        compareStatus: "pending",
        compareMode: String(compare.compare_mode || "unknown"),
        riskLabel: String(compare.risk || "unknown"),
        diffCount: diffs.length,
        changedBlocks: [],
        changedBlocksLabel: "-",
        localSegmentCount: 0,
        aiSegmentCount: 0,
        decisionLabel: decision?.review_status === "accepted" ? "已确认" : decision?.review_status === "needs_revision" ? "待回退" : "未确认",
        diffLines: buildDiffLines(diffs, compare),
        currentStructureSummary: summarizeStructureTree(undefined, "原结构", 0, 0, "", item.path),
        ruleStructureSummary: [],
        aiStructureSummary: summarizeStructureTree(undefined, "AI 结构", 0, 0, "", item.path),
        canAdoptAi: false,
        preferredCandidateLabel: "AI 建议",
        consensusLabel: "当前与 AI 存在差异",
        sharedSourceRange: compare.shared_source_content?.block_range,
        currentScopeRange: compare.before?.block_range,
        aiScopeRange: compare.after?.block_range,
        currentScopeWithinSharedSource: compare.before?.is_within_shared_source,
        aiScopeWithinSharedSource: compare.after?.is_within_shared_source,
      };
      return fallbackItem;
    })
    .filter((item) => item.compareStatus !== "same")
    .sort((left, right) => workspaceItemRank(left) - workspaceItemRank(right) || left.title.localeCompare(right.title, "zh-CN"));
}

function normalizeStructureReviewId(reviewId: string) {
  return reviewId.startsWith("content:") ? reviewId.slice("content:".length) : reviewId;
}

function structureDecisionOutcome(
  decision: StructureDecision | undefined,
  structureAlreadyAdvanced: boolean
): { label: string; tone: "neutral" | "attention" | "confirmed" } {
  if (decision?.review_status === "needs_revision") {
    return { label: "最终状态：待回退", tone: "attention" };
  }
  if (decision?.review_status === "accepted" && decision.ai_review_suggestion) {
    return { label: "最终采用：AI 结构", tone: "confirmed" };
  }
  if (decision?.review_status === "accepted") {
    return { label: "最终采用：原结构", tone: "confirmed" };
  }
  if (structureAlreadyAdvanced) {
    return { label: "最终采用：原结构（默认）", tone: "confirmed" };
  }
  return { label: "待选择方案", tone: "neutral" };
}

function reviewAiPromptText(
  review: StructureAiReviewPayload | undefined,
  item: StructureReviewItem,
  fallback: string
) {
  return reviewAiPromptLines(review, item, fallback).join("；");
}

function reviewAiPromptLines(
  review: StructureAiReviewPayload | undefined,
  item: StructureReviewItem,
  fallback: string
) {
  const suggestion = asRecord(review?.suggestion);
  const reviewNotes = Array.isArray(suggestion?.review_notes)
    ? suggestion.review_notes.map((value) => firstText(value)).filter(Boolean)
    : [];
  const lines = [
    firstText(suggestion?.reason, item.reason, fallback),
    ...reviewNotes.slice(0, 3),
  ].filter(Boolean);
  return Array.from(new Set(lines));
}

function summaryTextFromCompare(compareStatus: string, diffCount: number) {
  if (compareStatus === "changed") return `AI 建议调整 ${diffCount} 处局部结构；列表已展示原文上下文，可直接决定是否采用。`;
  if (compareStatus === "source_scope_mismatch") return "AI 与当前结构的正文范围不一致，不能直接应用。";
  if (compareStatus === "same") return "AI 认为当前结构无需调整。";
  return "AI 未返回稳定结构 diff，请先重新运行结构复核。";
}

function hasNonAdoptableAiStructureReason(suggestion: NonNullable<StructureAiReviewPayload["suggestion"]> | Record<string, unknown>): boolean {
  const suggestionRecord = asRecord(suggestion) ?? {};
  const reasons = Array.isArray(suggestionRecord.non_adopted_ai_structure_reasons)
    ? suggestionRecord.non_adopted_ai_structure_reasons
    : [];
  return reasons.some((reason: unknown) => {
    const record = asRecord(reason);
    const type = firstText(record?.type);
    const action = firstText(record?.action);
    return type === "list_item_not_natural_paragraph" || action === "reject_ai_structure_keep_current";
  });
}

function workspaceItemFromTreeFirstReview(
  reviewId: string,
  item: StructureReviewItem,
  review: StructureAiReviewPayload | undefined,
  suggestion: NonNullable<StructureAiReviewPayload["suggestion"]> | Record<string, unknown>,
  compare: NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"],
  decision: StructureDecision | undefined
): StructureWorkspaceItem {
  const diffs = Array.isArray(compare?.diffs) ? compare.diffs : [];
  const changedBlocks = changedBlockIndexesFromDiffs(diffs, compare);
  const rawCompareStatus = String(compare?.status || "pending");
  const compareStatus = effectiveStructureCompareStatus(suggestion, rawCompareStatus);
  const tone: StructureWorkspaceItem["tone"] = compareStatus === "changed" || compareStatus === "source_scope_mismatch"
    ? "attention"
    : compareStatus === "same"
    ? "confirmed"
    : "neutral";
  const sourceContent = compareSharedSourceContent(compare);
  const preview = buildWorkspacePreview(item, sourceContent, changedBlocks);
  const currentTree = readCompareTree(compare?.before?.structure_tree);
  const aiTree = readCompareTree(compare?.after?.structure_tree) ?? readCompareTree(suggestion.structure_tree);
  const aiStructureSummary = summarizeStructureTree(aiTree, "AI 结构", 0, 0, "", item.path, changedBlocks);
  const riskLabel = String(compare?.risk || "unknown");
  const suggestionRecord = asRecord(suggestion) ?? {};
  const consensus = asRecord(suggestionRecord.local_structure_consensus);
  const candidate = firstText(consensus?.preferred_candidate) || "ai";
  const consensusDiffLines = consensus ? overlayDiffLines(consensus, candidate) : [];
  const structureDiffLines = buildDiffLines(diffs, compare);
  const visibleDiffLines = structureDiffLines.some((line) => line.before || line.after)
    ? structureDiffLines
    : consensusDiffLines.length > 0
    ? consensusDiffLines
    : structureDiffLines;
  const aiPromptLines = consensusDiffLines.length > 0
    ? [
        overlayActionText(consensus, candidate),
        ...consensusDiffLines.map((line) => `${line.title}：${line.detail}`),
      ]
    : reviewAiPromptLines({ suggestion } as StructureAiReviewPayload, item, summaryTextFromCompare(compareStatus, changedBlocks.length || diffs.length));
  const aiPromptText = aiPromptLines.join("；");
  const summary = compareStatus === "changed"
    ? consensus
      ? overlaySummaryText(consensus, candidate, false, true)
      : `AI 候选调整了 ${changedBlocks.length || diffs.length} 处局部结构；如不认可，可保留原结构。`
    : compareStatus === "source_scope_mismatch"
    ? "当前旧树与 AI 树使用的正文范围不一致，先修正复核范围，再决定是否采用。"
    : compareStatus === "same"
    ? rawCompareStatus === "changed"
      ? "AI 复核结论为保留原结构；当前仅存在序号范围、来源引用等非采用型差异，不需要采用 AI 结构。"
      : "AI 认为当前局部结构与解析基线一致，可直接确认。"
    : "当前复核还没有稳定结构 diff，请打开详情查看原始任务和建议。";
  return {
    reviewId,
    item,
    review,
    title: structureWorkspaceTitle(item, compare, reviewId),
    summary,
    aiPromptText,
    aiPromptLines,
    previewText: preview.text,
    previewMeta: preview.meta,
    tone,
    statusLabel: structureWorkspaceStatusLabel(compareStatus),
    compareStatus,
    compareMode: String(compare?.compare_mode || "unknown"),
    riskLabel,
    diffCount: diffs.length,
    changedBlocks,
    changedBlocksLabel: changedBlocks.length > 0 ? changedBlocks.join(", ") : "-",
    localSegmentCount: numericValue(compare?.summary?.local_segment_count) ?? 0,
    aiSegmentCount: numericValue(compare?.summary?.ai_segment_count) ?? 0,
    decisionLabel: decision?.review_status === "accepted" ? "已确认" : decision?.review_status === "needs_revision" ? "待回退" : "未确认",
    diffLines: visibleDiffLines,
    currentStructureSummary: summarizeStructureTree(currentTree, "原结构", 0, 0, "", item.path, changedBlocks),
    ruleStructureSummary: [],
    aiStructureSummary,
    canAdoptAi: compareStatus === "changed" && aiStructureSummary.length > 0 && !hasNonAdoptableAiStructureReason(suggestion),
    preferredCandidateLabel: "AI 候选结构",
    consensusLabel: consensus ? overlayConsensusLabel(consensus, firstText(consensus.agreement_pattern)) : compareStatus === "same" ? "当前与 AI 一致" : "当前与 AI 存在差异",
    sharedSourceRange: compare?.shared_source_content?.block_range,
    currentScopeRange: compare?.before?.block_range,
    aiScopeRange: compare?.after?.block_range,
    currentScopeWithinSharedSource: compare?.before?.is_within_shared_source,
    aiScopeWithinSharedSource: compare?.after?.is_within_shared_source,
  };
}

function holisticBlockedWorkspaceItem(
  reviewId: string,
  item: StructureReviewItem,
  review: StructureAiReviewPayload | undefined,
  decision: StructureDecision | undefined
): StructureWorkspaceItem | null {
  const suggestion = review?.suggestion;
  const reviewKind = String(suggestion?.review_kind || "").trim();
  if (!reviewKind.includes("holistic")) return null;
  const suggestionRecord = asRecord(suggestion) ?? {};
  const verdict = firstText(suggestionRecord.verdict, suggestionRecord.result).toLowerCase();
  const task = asRecord(review?.task) ?? {};
  const sourceParagraphs = Array.isArray(task.source_paragraphs)
    ? task.source_paragraphs.filter((value): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value)))
    : [];
  const paragraphCount = sourceParagraphs.length;
  const firstTexts = sourceParagraphs
    .map((paragraph) => firstText(paragraph.text))
    .filter(Boolean)
    .slice(0, 2);
  const reason = firstText(suggestion?.reason, item.reason) || "AI 整体结构复核结果未通过结构化校验。";
  const providerResults = Array.isArray(suggestion?.provider_results) ? suggestion.provider_results : [];
  const providerSummary = providerResults
    .map((provider) => {
      const record = asRecord(provider) ?? {};
      const name = firstText(record.provider) || "provider";
      const ok = record.ok === true ? "已返回" : "未返回";
      const tokenUsage = providerTokenUsageLabel(record);
      return [`${name} ${ok}`, tokenUsage].filter(Boolean).join(" · ");
    })
    .join("；");
  if (verdict === "keep_current" || verdict === "no_change") {
    return {
      reviewId,
      item,
      review,
      title: item.text || "整体结构复核",
      summary: `整体结构复核未发现需要调整的问题：${reason}`,
      aiPromptText: reason,
      aiPromptLines: [reason, providerSummary || "AI 已返回 no_change 结论。"],
      previewText: firstTexts.join(" / ") || "整体结构复核没有可展示的段落摘录。",
      previewMeta: paragraphCount > 0 ? `整体复核输入 · ${paragraphCount} 个自然段` : "整体复核输入",
      tone: "confirmed",
      statusLabel: "无变化",
      compareStatus: "same",
      compareMode: "holistic_markdown",
      riskLabel: "holistic_no_change",
      diffCount: 0,
      changedBlocks: [],
      changedBlocksLabel: "-",
      localSegmentCount: paragraphCount,
      aiSegmentCount: 0,
      decisionLabel: decision?.review_status === "accepted" ? "已确认" : "无需确认",
      diffLines: [
        { title: "AI 结论", detail: reason },
        { title: "AI 返回", detail: providerSummary || "AI 已返回 no_change 结论。" },
      ],
      currentStructureSummary: [
        {
          meta: paragraphCount > 0 ? `整体复核输入 · ${paragraphCount} 个自然段` : "整体复核输入",
          text: firstTexts.join(" / ") || "未返回自然段摘要",
        },
      ],
      ruleStructureSummary: [],
      aiStructureSummary: [
        {
          meta: "AI 结构",
          text: "整体复核结论为 no_change，未返回可应用的局部结构修改。",
        },
      ],
      canAdoptAi: false,
      preferredCandidateLabel: "保留原结构",
      consensusLabel: "整体结构无变化",
      displayKind: "structure_diff",
      sharedSourceRange: undefined,
      currentScopeRange: undefined,
      aiScopeRange: undefined,
      currentScopeWithinSharedSource: undefined,
      aiScopeWithinSharedSource: undefined,
    };
  }
  return {
    reviewId,
    item,
    review,
    title: item.text || "整体结构复核",
    summary: `AI 返回字段不符合约定：${reason}`,
    aiPromptText: reason,
    aiPromptLines: [
      reason,
      providerSummary || "AI 未返回可应用的结构化修改。",
      "查看列表上下文和高级信息中的原始输入/输出，必要时重新运行整体结构复核。",
    ],
    previewText: firstTexts.join(" / ") || "整体结构复核没有可展示的段落摘录。",
    previewMeta: paragraphCount > 0 ? `整体复核输入 · ${paragraphCount} 个自然段` : "整体复核输入",
    tone: "attention",
    statusLabel: "对比阻断",
    compareStatus: "blocked",
    compareMode: "holistic_markdown",
    riskLabel: "holistic_parse_blocked",
    diffCount: 1,
    changedBlocks: [],
    changedBlocksLabel: "-",
    localSegmentCount: paragraphCount,
    aiSegmentCount: 0,
    decisionLabel: decision?.review_status === "accepted" ? "已确认" : decision?.review_status === "needs_revision" ? "待回退" : "未确认",
    diffLines: [
      { title: "阻断原因", detail: reason },
      { title: "AI 返回", detail: providerSummary || "AI 未返回可应用的结构化修改。" },
      { title: "处理建议", detail: "查看列表上下文和高级信息中的原始输入/输出，必要时重新运行整体结构复核。" },
    ],
    currentStructureSummary: [
      {
        meta: paragraphCount > 0 ? `整体复核输入 · ${paragraphCount} 个自然段` : "整体复核输入",
        text: firstTexts.join(" / ") || "未返回自然段摘要",
      },
    ],
    ruleStructureSummary: [
      {
        meta: "规则结构",
        text: "整体结构复核不使用规则子结构候选。",
      },
    ],
    aiStructureSummary: [
      {
        meta: "AI 返回被阻断",
        text: reason,
      },
    ],
    canAdoptAi: false,
    preferredCandidateLabel: "需人工查看",
    consensusLabel: "AI 返回未通过校验",
    displayKind: "review_error",
    sharedSourceRange: undefined,
    currentScopeRange: undefined,
    aiScopeRange: undefined,
    currentScopeWithinSharedSource: undefined,
    aiScopeWithinSharedSource: undefined,
  };
}

function workspaceItemFromOverlayEvidence(
  reviewId: string,
  item: StructureReviewItem,
  overlayEvidence: ReturnType<typeof overlayStructureEvidence>,
  decision: StructureDecision | undefined
): StructureWorkspaceItem {
  const currentTree = overlayEvidence?.currentTree;
  const ruleTree = overlayEvidence?.ruleTree;
  const aiTree = overlayEvidence?.aiTree;
  const preferredCandidate = overlayEvidence?.preferredCandidate;
  const compareStatus = overlayEvidence?.compareStatus || "pending";
  const aiStructureSummary = summarizeStructureTree(aiTree, "AI 结构", 0, 0, "", item.path);
  const changedBlocks = overlayEvidence?.changedBlocks ?? [];
  const tone: StructureWorkspaceItem["tone"] = compareStatus === "changed"
    ? "attention"
    : compareStatus === "same"
    ? "confirmed"
    : "neutral";
  return {
    reviewId,
    item,
    review: undefined,
    title: item.text || reviewId,
    summary: overlayEvidence?.summary || "原结构与候选子结构存在差异，需要确认采用哪一侧。",
    aiPromptText: firstText(overlayEvidence?.actionText, item.reason, overlayEvidence?.summary) || "AI 未返回可展示的文字建议。",
    aiPromptLines: [
      firstText(overlayEvidence?.actionText, item.reason, overlayEvidence?.summary) || "AI 未返回可展示的文字建议。",
      ...(overlayEvidence?.diffLines ?? []).map((line) => `${line.title}：${line.detail}`),
    ],
    previewText: currentReviewPreviewText(item),
    previewMeta: "论文局部",
    tone,
    statusLabel: structureWorkspaceStatusLabel(compareStatus),
    compareStatus,
    compareMode: overlayEvidence?.compareMode || "review_overlay",
    riskLabel: "review_overlay",
    diffCount: overlayEvidence?.diffCount ?? 0,
    changedBlocks,
    changedBlocksLabel: formatStructureBlockList(changedBlocks),
    localSegmentCount: 0,
    aiSegmentCount: 0,
    decisionLabel: decision?.review_status === "accepted" ? "已确认" : decision?.review_status === "needs_revision" ? "待回退" : "未确认",
    diffLines: overlayEvidence?.diffLines ?? [],
    currentStructureSummary: summarizeStructureTree(currentTree, "原结构", 0, 0, "", item.path),
    ruleStructureSummary: summarizeStructureTree(ruleTree, "规则结构", 0, 0, "", item.path),
    aiStructureSummary,
    canAdoptAi: compareStatus === "changed" && aiStructureSummary.length > 0,
    preferredCandidateLabel: preferredCandidate === "rule" ? "规则候选结构" : preferredCandidate === "ai" ? "AI 候选结构" : "待确认",
    consensusLabel: overlayEvidence?.consensusLabel || "缺少一致性摘要",
    sharedSourceRange: undefined,
    currentScopeRange: undefined,
    aiScopeRange: undefined,
    currentScopeWithinSharedSource: undefined,
    aiScopeWithinSharedSource: undefined,
  };
}

function overlayStructureEvidence(item: StructureReviewItem) {
  const evidence = asRecord(item.evidence);
  if (firstText(evidence?.source) !== "paper_structure_tree.review_overlay") return null;
  const currentTree = readCompareTree(evidence?.current_subtree);
  const ruleTree = readCompareTree(evidence?.rule_subtree);
  const aiTree = readCompareTree(evidence?.ai_subtree);
  if (!currentTree && !ruleTree && !aiTree) return null;
  const consensus = asRecord(evidence?.consensus);
  const compare = asRecord(evidence?.structure_tree_compare) as NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"] | undefined;
  const compareDiffs = Array.isArray(compare?.diffs) ? compare.diffs : [];
  const compareDiffLines = buildDiffLines(compareDiffs, compare);
  const hasCodeDiffLines = compareDiffLines.some((line) => line.before || line.after);
  const preferredCandidate = firstText(evidence?.preferred_candidate).toLowerCase();
  const agreementPattern = firstText(consensus?.agreement_pattern);
  const diffCount =
    (currentTree && ruleTree ? 1 : 0)
    + (currentTree && aiTree ? 1 : 0)
    + (ruleTree && aiTree ? 1 : 0);
  const changedBlocks = changedBlockIndexesFromDiffs(compareDiffs, compare);
  return {
    currentTree,
    ruleTree,
    aiTree,
    preferredCandidate,
    compareMode: "review_overlay",
    compareStatus: item.needs_review === false ? "same" : "changed",
    summary: overlaySummaryText(consensus, preferredCandidate, Boolean(ruleTree), Boolean(aiTree)),
    actionText: overlayActionText(consensus, preferredCandidate),
    diffCount: compareDiffs.length || diffCount,
    changedBlocks: changedBlocks.length > 0 ? changedBlocks : overlayChangedBlocks(consensus),
    diffLines: hasCodeDiffLines ? compareDiffLines : overlayDiffLines(consensus, preferredCandidate),
    consensusLabel: overlayConsensusLabel(consensus, agreementPattern),
  };
}

function overlaySummaryText(
  consensus: Record<string, unknown> | undefined,
  preferredCandidate: string,
  hasRuleTree: boolean,
  hasAiTree: boolean
) {
  const agreementPattern = firstText(consensus?.agreement_pattern);
  const currentVsAi = overlayCompareStatus(consensus?.current_vs_ai);
  const currentVsRule = overlayCompareStatus(consensus?.current_vs_regex);
  const ruleVsAi = overlayCompareStatus(consensus?.regex_vs_ai);
  const category = overlayClassificationLabel(consensus);
  if (currentVsAi === "changed" && currentVsRule === "same") {
    return `当前结构与规则候选一致，但 AI 候选提出${category}调整；请确认是否采用 AI 候选，或保留当前结构。`;
  }
  if (currentVsRule === "changed" && currentVsAi === "same") {
    return `当前结构与 AI 候选一致，但规则候选提出${category}调整；请确认是否采用规则候选，或保留当前结构。`;
  }
  if (currentVsRule === "changed" && currentVsAi === "changed" && ruleVsAi === "same") {
    return `规则候选与 AI 候选一致，均提出${category}调整；请确认是否切换到候选结构。`;
  }
  if (agreementPattern === "regex_matches_ai") return `规则候选与 AI 候选一致，均提出${category}调整；请确认是否切换到候选结构。`;
  if (agreementPattern === "all_same") return "当前结构、规则结构和 AI 结构一致。";
  if (preferredCandidate === "ai" && hasAiTree) return `AI 候选提出${category}调整；请确认是否采用 AI 候选。`;
  if (preferredCandidate === "rule" && hasRuleTree) return `规则候选提出${category}调整；请确认是否采用规则候选。`;
  return "当前结构与候选子结构存在差异，需要人工确认。";
}

function overlayDiffLines(consensus: Record<string, unknown> | undefined, preferredCandidate: string) {
  const lines: Array<{ title: string; detail: string }> = [];
  const classification = overlayClassificationLabel(consensus);
  if (classification !== "局部结构") {
    lines.push({ title: "差异类型", detail: classification });
  }
  const currentVsAi = overlayCompareStatus(consensus?.current_vs_ai);
  if (currentVsAi) {
    lines.push({ title: "当前结构与 AI 候选", detail: overlayCompareStatusLabel(currentVsAi) });
  }
  const currentVsRegex = overlayCompareStatus(consensus?.current_vs_regex);
  if (currentVsRegex) {
    lines.push({ title: "当前结构与规则候选", detail: overlayCompareStatusLabel(currentVsRegex) });
  }
  const regexVsAi = overlayCompareStatus(consensus?.regex_vs_ai);
  if (regexVsAi) {
    lines.push({ title: "规则候选与 AI 候选", detail: overlayCompareStatusLabel(regexVsAi) });
  }
  if (preferredCandidate) {
    lines.push({ title: "建议动作", detail: overlayCandidateActionLabel(preferredCandidate) });
  }
  return lines.slice(0, 4);
}

function overlayConsensusLabel(consensus: Record<string, unknown> | undefined, agreementPattern: string) {
  const currentVsAi = overlayCompareStatus(consensus?.current_vs_ai);
  const currentVsRegex = overlayCompareStatus(consensus?.current_vs_regex);
  if (currentVsAi === "changed" && currentVsRegex === "same") return "AI 候选与当前结构不同";
  if (currentVsRegex === "changed" && currentVsAi === "same") return "规则候选与当前结构不同";
  if (agreementPattern === "regex_matches_ai") return "规则与 AI 候选一致";
  if (agreementPattern === "all_same") return "三方一致";
  return [overlayCompareStatusLabel(currentVsRegex), overlayCompareStatusLabel(currentVsAi)].filter(Boolean).join(" / ") || "待确认";
}

function overlayActionText(consensus: Record<string, unknown> | undefined, preferredCandidate: string) {
  const category = overlayClassificationLabel(consensus);
  if (preferredCandidate === "ai") return `建议核对${category}差异，再决定是否采用 AI 候选结构。`;
  if (preferredCandidate === "rule") return `建议核对${category}差异，再决定是否采用规则候选结构。`;
  return `建议核对${category}差异，再决定保留当前结构或采用候选结构。`;
}

function overlayCompareStatus(value: unknown) {
  const record = asRecord(value);
  return firstText(record?.status, value).toLowerCase();
}

function overlayCompareStatusLabel(status: string) {
  if (status === "same") return "一致";
  if (status === "changed") return "存在差异";
  if (status === "blocked") return "无法直接对比";
  return status || "";
}

function overlayCandidateActionLabel(candidate: string) {
  if (candidate === "ai") return "核对后可采用 AI 候选结构";
  if (candidate === "rule") return "核对后可采用规则候选结构";
  return candidate;
}

function overlayClassificationLabel(consensus: Record<string, unknown> | undefined) {
  const classification = asRecord(consensus?.regex_only_diff_classification);
  const category = firstText(classification?.category);
  if (category === "media_object_or_caption_structure") return "图/表/题注结构";
  if (category === "unnumbered_ai_list_item") return "无编号列表结构";
  if (category === "source_refs_or_anchor_shape") return "来源定位";
  if (category === "structure_role_or_shape") return "结构角色";
  if (category === "reference_or_back_matter_structure") return "参考文献或后置章节结构";
  if (category === "chapter_scope_or_owner") return "章节归属";
  return "局部结构";
}

function overlayChangedBlocks(consensus: Record<string, unknown> | undefined) {
  const classification = asRecord(consensus?.regex_only_diff_classification);
  const values = [
    ...arrayNumberValues(classification?.before_block_indexes),
    ...arrayNumberValues(classification?.after_block_indexes),
  ];
  return Array.from(new Set(values)).sort((left, right) => left - right);
}

function arrayNumberValues(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => numericValue(item))
    .filter((item): item is number => typeof item === "number");
}

function formatStructureBlockList(blocks: number[]) {
  if (!blocks.length) return "-";
  if (blocks.length <= 6) return blocks.join(", ");
  return `${blocks.slice(0, 6).join(", ")} 等 ${blocks.length} 个块`;
}

function structureCompareModeLabel(mode: string) {
  if (mode === "review_overlay") return "局部结构候选对比";
  if (mode === "holistic_markdown") return "整体结构复核";
  if (mode === "tree_diff") return "结构树对比";
  if (mode === "semantic_structure_unit_diff") return "语义结构单元对比";
  return mode || "-";
}

function buildChapterGateAiReviews(reviewItems: StructureReviewItem[]) {
  const result: Record<string, StructureAiReviewPayload> = {};
  for (const item of reviewItems) {
    const rawIssue = asRecord(item.evidence?.raw);
    const rawTarget = asRecord(rawIssue?.target);
    const rawTask = asRecord(rawIssue?.task);
    const rawSuggestion = asRecord(rawIssue?.suggestion);
    if (!rawSuggestion) continue;
    const review = {
      task: rawTask ?? rawTarget ?? undefined,
      suggestion: rawSuggestion as StructureAiReviewPayload["suggestion"],
    } satisfies StructureAiReviewPayload;
    const reviewKind = String(rawSuggestion.review_kind || "").trim();
    if (supportsTreeFirstAiReview(review) || reviewKind.includes("holistic")) {
      result[item.review_id] = review;
    }
  }
  return result;
}

function buildFallbackDetailedReviewItems(
  entries: Array<[string, StructureAiReviewPayload]>
): StructureReviewItem[] {
  return entries
    .map(([reviewId, review]) => fallbackReviewItem(reviewId, review));
}

function workspaceItemRank(item: StructureWorkspaceItem) {
  if (item.compareStatus === "changed") return 0;
  if (item.compareStatus === "source_scope_mismatch") return 1;
  if (item.compareStatus === "same") return 2;
  return 3;
}

function effectiveStructureCompareStatus(
  suggestion: NonNullable<StructureAiReviewPayload["suggestion"]> | Record<string, unknown>,
  compareStatus: string
) {
  const record = suggestion as Record<string, unknown>;
  const verdict = firstText(record.verdict, record.result).trim();
  if (verdict === "keep_current" || verdict === "no_change") return "same";
  return compareStatus;
}

function structureWorkspaceStatusLabel(status: string) {
  if (status === "changed") return "存在变化";
  if (status === "source_scope_mismatch") return "范围不一致";
  if (status === "same") return "无变化";
  if (status === "blocked") return "对比阻断";
  return "等待复核";
}

function structureWorkspaceTitle(
  item: StructureReviewItem,
  compare: NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"] | undefined,
  reviewId: string
) {
  const beforeTree = readCompareTree(compare?.before?.structure_tree);
  const beforeTitle = truncateStructureTreeText(firstText(
    beforeTree?.display_line,
    beforeTree?.display_text,
    beforeTree?.visible_text,
    beforeTree?.text,
    beforeTree?.title,
    beforeTree?.heading,
    beforeTree?.name
  ));
  return beforeTitle || item.text || reviewId;
}

function fallbackReviewItem(reviewId: string, review: StructureAiReviewPayload): StructureReviewItem {
  const target = asRecord(review?.suggestion?.target) ?? asRecord(review?.task?.target) ?? {};
  const path = String(target.path || reviewId);
  const title = firstText(target.title);
  const visibleNumber = humanReadableTargetNumber(path, firstText(target.number));
  const visibleText = mergeVisibleNumberAndTitle(visibleNumber, title) || path;
  return {
    review_id: reviewId,
    source: "paper_structure_tree",
    path,
    object_type: String(target.target_type || ""),
    text: visibleText,
    evidence: {}
  };
}

function humanReadableTargetNumber(path: string, explicitNumber: string) {
  const fromPath = ordinalFromStructurePath(path);
  const normalizedExplicit = normalizeHeadingNumber(explicitNumber);
  if (!fromPath) return normalizedExplicit;
  if (!normalizedExplicit) return fromPath;
  const pathParts = fromPath.split(".");
  const explicitParts = normalizedExplicit.split(".");
  if (explicitParts.length >= pathParts.length) return normalizedExplicit;
  return [...pathParts.slice(0, pathParts.length - explicitParts.length), ...explicitParts].join(".");
}

function mergeVisibleNumberAndTitle(visibleNumber: string, title: string) {
  const trimmedTitle = title.trim();
  if (!visibleNumber) return trimmedTitle;
  if (!trimmedTitle) return visibleNumber;
  if (trimmedTitle === visibleNumber) return visibleNumber;
  if (trimmedTitle.startsWith(`${visibleNumber} `)) return trimmedTitle;
  return `${visibleNumber} ${trimmedTitle}`.trim();
}

function buildDiffLines(
  diffs: Array<Record<string, unknown>>,
  compare?: NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"]
) {
  const contextLines = sourceBlockContextLines(compare);
  const sourceTextByBlock = sourceBlockTextByIndex(compare);
  return diffs.slice(0, 8).map((diff, index) => {
    const blocks = diffBlockIndexes(diff, compare);
    const block = blocks[0];
    const sourceText = block === undefined ? "" : sourceTextByBlock.get(block) ?? "";
    const beforeValue = structureDiffSideValue(diff, compare, "before");
    const afterValue = structureDiffSideValue(diff, compare, "after");
    const before = naturalStructureDiffText(beforeValue, sourceText, "before", 0);
    const after = naturalStructureDiffText(afterValue, sourceText, "after", 0);
    const changedFields = Array.isArray(diff.changed_fields)
      ? diff.changed_fields.filter((value): value is string => typeof value === "string" && value.trim().length > 0)
      : [];
    const changedFieldText = changedFields.length > 0 ? `；字段 ${changedFields.map(structureDiffFieldLabel).join("、")}` : "";
    const lineNumber = blocks.length > 0 ? blocks.join(",") : "";
    return {
      title: String(diff.type || "") === "source_scope_mismatch" ? "正文范围不一致" : `差异 ${index + 1}`,
      detail: String(diff.type || "") === "source_scope_mismatch"
        ? `共享正文 ${formatBlockRange(diff.source_block_range)}；当前树 ${formatBlockRange(diff.current_tree_block_range)}；AI 树 ${formatBlockRange(diff.ai_tree_block_range)}`
        : readableStructureDiffDetail(sourceText, before, after, changedFieldText, String(diff.type || "structure_changed")),
      sourceText: sourceText ? truncateStructureTreeText(sourceText, 0) : undefined,
      lineNumber,
      contextBefore: structureDiffContextRows(contextLines, blocks, "before"),
      contextAfter: structureDiffContextRows(contextLines, blocks, "after"),
      before: before || undefined,
      after: after || undefined,
      beforeRoleRail: structureDiffRoleRail(beforeValue),
      afterRoleRail: structureDiffRoleRail(afterValue),
    };
  });
}

function readableStructureDiffDetail(sourceText: string, before: string, after: string, changedFieldText: string, type: string) {
  if (before || after) {
    return changedFieldText ? `AI 建议调整${changedFieldText.replace(/^；字段 /, "")}` : "AI 建议调整结构显示";
  }
  const targetText = sourceText ? `${truncateStructureTreeText(sourceText)}：` : "";
  return `${targetText}${type}${changedFieldText}`;
}

function structureDiffSideValue(
  diff: Record<string, unknown>,
  compare: NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"] | undefined,
  side: "before" | "after"
) {
  const direct = side === "before" ? diff.before ?? diff.local : diff.after ?? diff.ai;
  if (asRecord(direct)) return direct;
  const tree = compareNodeForDiff(diff, compare, side)
    ?? (side === "before"
      ? readCompareTree(compare?.before?.structure_tree)
      : readCompareTree(compare?.after?.structure_tree));
  if (!tree) return direct;
  const role = firstText(diffDirectValueCanRepresentRole(diff) ? direct : undefined, tree.role, tree.type);
  return role ? { ...tree, role } : tree;
}

function diffDirectValueCanRepresentRole(diff: Record<string, unknown>) {
  const fields = [
    firstText(diff.field),
    ...(Array.isArray(diff.changed_fields) ? diff.changed_fields.map(firstText) : []),
  ].map((value) => value.trim()).filter(Boolean);
  return fields.some((field) => ["kind", "role", "type"].includes(field));
}

function naturalStructureDiffText(value: unknown, sourceText: string, side: "before" | "after", limit = 80) {
  const fallback = diffValueSummary(value);
  const normalizedSourceText = truncateStructureTreeText(sourceText || "", limit);
  const record = asRecord(value);
  if (!record) return normalizedSourceText || fallback;
  const explicitText = truncateStructureTreeText(
    firstText(record.display_line, record.display_text, record.visible_text, record.text, record.title, record.heading, record.name),
    limit
  );
  const baseText = explicitText || normalizedSourceText || fallback;
  if (side === "before") return baseText;
  const headingNumber = firstText(record.heading_number, record.number, record.numbering_raw);
  if (headingNumber && baseText && !startsWithHeadingNumber(baseText, headingNumber)) {
    return `${headingNumber} ${stripLeadingHeadingNumber(baseText)}`.trim();
  }
  return baseText;
}

function structureDiffRoleRail(value: unknown): StructureDiffRoleRail | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const role = firstText(record.role, record.type, record.kind);
  const label = structureRoleLabel(role) || structureTypeLabel(role);
  const meta = [
    diffRailMeta("归属", firstText(record.owner)),
    diffRailMeta("层级", firstText(record.level, record.list_level)),
  ].filter((item): item is string => Boolean(item));
  if (!label && meta.length === 0) return undefined;
  return { label: label || "-", meta };
}

function diffRailMeta(label: string, value: string) {
  return value ? `${label}：${value}` : "";
}

function startsWithHeadingNumber(text: string, number: string) {
  const escaped = number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${escaped}(?:\\s|[、.．])`).test(text.trim());
}

function stripLeadingHeadingNumber(text: string) {
  return text.trim().replace(/^\d+(?:[.．]\d+)*\s+/, "");
}

function diffBlockIndexes(
  diff: Record<string, unknown>,
  compare?: NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"]
) {
  const values: number[] = [];
  const block = numericValue(diff.block_index ?? diff.block);
  if (block !== undefined) values.push(block);
  if (Array.isArray(diff.blocks)) {
    values.push(...diff.blocks.map(numericValue).filter((value): value is number => value !== undefined));
  }
  if (values.length === 0) {
    values.push(...compareDiffBlockIndexes(diff, compare));
  }
  return Array.from(new Set(values)).sort((left, right) => left - right);
}

function changedBlockIndexesFromDiffs(
  diffs: Array<Record<string, unknown>>,
  compare?: NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"]
) {
  return Array.from(
    new Set(
      diffs.flatMap((diff) => {
        const directBlocks = changedBlockIndexesFromValue(diff);
        return directBlocks.length > 0 ? directBlocks : compareDiffBlockIndexes(diff, compare);
      })
    )
  ).sort((left, right) => left - right);
}

function compareDiffBlockIndexes(
  diff: Record<string, unknown>,
  compare?: NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"]
) {
  const nodes = [
    compareNodeForDiff(diff, compare, "before"),
    compareNodeForDiff(diff, compare, "after"),
  ].filter((value): value is Record<string, unknown> => Boolean(value));
  return nodes.flatMap((node) => blockIndexesFromStructureNode(node));
}

function compareNodeForDiff(
  diff: Record<string, unknown>,
  compare: NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"] | undefined,
  side: "before" | "after"
) {
  const tree = side === "before"
    ? readCompareTree(compare?.before?.structure_tree)
    : readCompareTree(compare?.after?.structure_tree);
  if (!tree) return undefined;
  const path = firstText(diff.path);
  const childIndexes = childIndexesFromDiffPath(path);
  if (childIndexes.length === 0) return tree;
  return childIndexes.reduce<Record<string, unknown> | undefined>((current, childIndex) => {
    if (!current) return undefined;
    const children = structureNodeChildren(current);
    return asRecord(children[childIndex]);
  }, tree);
}

function childIndexesFromDiffPath(path: string) {
  const indexes: number[] = [];
  const matcher = /children\[(\d+)\]/g;
  let matched: RegExpExecArray | null;
  while ((matched = matcher.exec(path))) {
    const index = Number(matched[1]);
    if (Number.isFinite(index)) indexes.push(index);
  }
  return indexes;
}

function structureNodeChildren(node: Record<string, unknown>) {
  if (Array.isArray(node.children)) return node.children;
  const content = asRecord(node.content);
  return Array.isArray(content?.children) ? content.children : [];
}

function blockIndexesFromStructureNode(node: Record<string, unknown>) {
  const values: number[] = [];
  const directCandidates = [
    node.block_index,
    node.block,
    node.start_block,
    node.end_block,
    asRecord(node.range)?.start_block,
    asRecord(node.range)?.end_block,
    asRecord(node.object_ref)?.block,
  ];
  directCandidates.forEach((candidate) => {
    const parsed = numericValue(candidate);
    if (parsed !== undefined) values.push(parsed);
  });
  const sourceRefs = Array.isArray(node.source_refs) ? node.source_refs : [];
  sourceRefs.forEach((ref) => {
    const record = asRecord(ref);
    const parsed = numericValue(record?.block_index ?? record?.block);
    if (parsed !== undefined) values.push(parsed);
  });
  return Array.from(new Set(values));
}

function changedBlockIndexesFromValue(value: unknown, keyHint = ""): number[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => changedBlockIndexesFromValue(item, keyHint));
  }
  const record = asRecord(value);
  if (!record) return [];
  const values: number[] = [];
  for (const [key, child] of Object.entries(record)) {
    const normalizedKey = key.toLowerCase();
    const looksLikeBlockKey = normalizedKey === "block_index"
      || normalizedKey === "block"
      || normalizedKey === "blocks"
      || normalizedKey === "block_range"
      || normalizedKey === "start_block"
      || normalizedKey === "end_block"
      || normalizedKey.endsWith("_block_index")
      || normalizedKey.endsWith("_block")
      || normalizedKey.endsWith("_block_range")
      || normalizedKey.includes("block_index");
    if (looksLikeBlockKey) {
      const numberValue = numericValue(child);
      if (numberValue !== undefined) values.push(numberValue);
      if (Array.isArray(child)) {
        values.push(...child.map(numericValue).filter((item): item is number => item !== undefined));
      }
      continue;
    }
    if (normalizedKey.includes("source_refs") || normalizedKey.includes("block")) {
      values.push(...changedBlockIndexesFromValue(child, normalizedKey));
    } else if (keyHint.includes("block")) {
      values.push(...changedBlockIndexesFromValue(child, keyHint));
    }
  }
  return values;
}

function diffValueSummary(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value
      .map((entry): string => diffValueSummary(entry))
      .filter(Boolean)
      .join(" | ");
  }
  const record = asRecord(value);
  if (!record) return "";
  const label = firstText(record.label, record.title, record.text, record.visible_text);
  const role = structureRoleLabel(firstText(record.role));
  const type = structureTypeLabel(firstText(record.type, record.kind));
  return [label, role || type].filter(Boolean).join(" / ");
}

function structureDiffFieldLabel(field: string) {
  const labels: Record<string, string> = {
    role: "结构角色",
    type: "类型",
    kind: "类型",
    label: "标签",
    title: "标题",
    level: "层级",
  };
  return labels[field] ?? field;
}

function structureRoleLabel(role: string) {
  const labels: Record<string, string> = {
    chapter_heading: "一级标题",
    section_heading: "二级标题",
    subsection_heading: "三级标题",
    abstract_heading: "摘要标题",
    references_heading: "参考文献标题",
    acknowledgements_heading: "致谢标题",
    chapter_body: "正文",
    section_body: "正文",
    subsection_body: "正文",
    abstract_body: "摘要正文",
    body: "正文",
    body_list: "正文列表",
    body_list_group: "正文列表",
    figure: "图",
    figure_body: "图",
    figure_caption: "图标题",
    table: "表",
    table_body: "表",
    table_caption: "表标题",
    code_table: "代码表",
    formula: "公式",
    formula_body: "公式",
    formula_caption: "公式标题",
  };
  return labels[role] ?? role;
}

function structureTypeLabel(type: string) {
  const labels: Record<string, string> = {
    chapter: "一级标题",
    section: "二级标题",
    subsection: "三级标题",
    paragraph: "正文段落",
    list: "列表",
    list_item: "列表项",
    figure: "图",
    table: "表",
    code_table: "代码表",
    formula: "公式",
  };
  return labels[type] ?? type;
}

function sourceBlockTextByIndex(
  compare: NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"] | undefined
) {
  const result = new Map<number, string>();
  for (const block of sharedSourceBlocks(compare)) {
    const blockIndex = numericValue(block.block_index ?? block.index);
    const text = firstText(block.visible_text, block.text, block.text_preview);
    if (blockIndex !== undefined && text) {
      result.set(blockIndex, text);
    }
  }
  return result;
}

function sourceBlockContextLines(
  compare: NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"] | undefined
) {
  const result: Array<StructureDiffContextLine & { blockIndex: number }> = [];
  for (const block of sharedSourceBlocks(compare)) {
    const blockIndex = numericValue(block.block_index ?? block.index);
    const text = firstText(block.visible_text, block.text, block.text_preview);
    if (blockIndex !== undefined && text) {
      result.push({
        blockIndex,
        lineNumber: String(blockIndex),
        text: truncateStructureTreeText(text, 160),
        roleRail: structureDiffRoleRail(block),
      });
    }
  }
  return result.sort((left, right) => left.blockIndex - right.blockIndex);
}

function structureDiffContextRows(
  contextLines: Array<StructureDiffContextLine & { blockIndex: number }>,
  changedBlocks: number[],
  side: "before" | "after",
  contextSize = 2
) {
  if (contextLines.length === 0 || changedBlocks.length === 0) return [];
  const changedBlockSet = new Set(changedBlocks);
  const changedIndexes = changedBlocks
    .map((block) => contextLines.findIndex((line) => line.blockIndex === block))
    .filter((index) => index >= 0);
  if (changedIndexes.length === 0) return [];
  const firstChangedIndex = Math.min(...changedIndexes);
  const lastChangedIndex = Math.max(...changedIndexes);
  const start = side === "before" ? Math.max(0, firstChangedIndex - contextSize) : lastChangedIndex + 1;
  const end = side === "before" ? firstChangedIndex : Math.min(contextLines.length, lastChangedIndex + contextSize + 1);
  return contextLines
    .slice(start, end)
    .filter((line) => !changedBlockSet.has(line.blockIndex))
    .map(({ blockIndex: _blockIndex, ...line }) => line);
}

function sharedSourceBlocks(
  compare: NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"] | undefined
) {
  const shared = compare?.shared_source_content;
  const blocks = Array.isArray(shared?.source_blocks)
    ? shared?.source_blocks
    : Array.isArray(shared?.paragraphs)
      ? shared?.paragraphs
      : [];
  return blocks.filter((block): block is Record<string, unknown> => Boolean(asRecord(block)));
}

function sourceBlockSegments(
  compare: NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"] | undefined
) {
  return sharedSourceBlocks(compare)
    .map((entry) => {
      const blockIndex = numericValue(entry.block_index ?? entry.index);
      const role = structureRoleLabel(firstText(entry.role));
      const text = firstText(entry.visible_text, entry.text, entry.text_preview);
      if (blockIndex === undefined || !text) return null;
      return {
        meta: `共享正文 · 块 ${blockIndex}${role ? ` · ${role}` : ""}`,
        text,
      };
    })
    .filter((entry): entry is { meta: string; text: string } => Boolean(entry));
}

function compareSharedSourceContent(
  compare: NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"] | undefined
) {
  const shared = compare?.shared_source_content;
  const blockSegments = sourceBlockSegments(compare);
  if (blockSegments.length > 0) return blockSegments;
  const text = firstText(shared?.source_markdown);
  const blockRange = Array.isArray(shared?.block_range) ? shared.block_range : [null, null];
  const paragraphCount = numericValue(shared?.paragraph_count);
  if (text) {
    return [{
      meta: `共享 Markdown 正文 · blocks ${formatBlockRange(blockRange)} · paragraphs ${paragraphCount ?? "-"}`,
      text,
    }];
  }
  const sharedText = firstText(shared?.shared_text);
  if (sharedText) {
    return [{
      meta: `共享结构文本 · blocks ${formatBlockRange(blockRange)}`,
      text: sharedText,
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
  const shared = compare?.shared_source_content;
  const hasSharedSource = typeof shared?.source_markdown === "string"
    || typeof shared?.shared_text === "string"
    || Array.isArray(shared?.source_blocks)
    || Array.isArray(shared?.paragraphs);
  return Boolean(reviewKind) && Boolean(compare?.status) && hasBeforeTree && hasAfterTree && hasSharedSource;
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

function summarizeStructureTree(
  tree: Record<string, unknown> | undefined,
  fallbackLabel: string,
  depth = 0,
  siblingIndex = 0,
  parentNumber = "",
  rootPath = "",
  changedBlocks: number[] = []
): StructureSummaryLine[] {
  if (!tree) {
    return [{ meta: fallbackLabel, text: "未返回结构树摘要" }];
  }
  const role = firstText(tree.type, tree.role, tree.kind) || "node";
  const range = asRecord(tree.range);
  const explicitBlockRange = Array.isArray(tree.block_range) ? tree.block_range : undefined;
  const rangeStart = numericValue(tree.start_block) ?? numericValue(range?.start_block) ?? numericValue(explicitBlockRange?.[0]);
  const rangeEnd = numericValue(tree.end_block) ?? numericValue(range?.end_block) ?? numericValue(explicitBlockRange?.[1]);
  const rangeLabel = formatBlockRange([rangeStart ?? null, rangeEnd ?? null]);
  const title = truncateStructureTreeText(structureTreeText(tree.title, tree.heading, tree.name, tree.text_hint)) || "—";
  const headingNumber = displayStructureHeadingNumber(tree, depth, siblingIndex, parentNumber, rootPath);
  const changed = structureSummaryLineChanged(rangeStart, rangeEnd, changedBlocks);
  const lines: StructureSummaryLine[] = [{
    meta: `${"  ".repeat(depth)}${[headingNumber, title].filter(Boolean).join(" ")} [${rangeLabel}]`.trim(),
    text: role,
    changed,
  }];
  const content = asRecord(tree.content);
  const rawChildren = Array.isArray(tree.children)
    ? tree.children
    : Array.isArray(content?.children)
      ? content.children
      : [];
  const children = rawChildren.filter((value): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value)));
  return lines.concat(children.flatMap((child, index) => summarizeStructureTree(child, "子节点", depth + 1, index, headingNumber, rootPath, changedBlocks)));
}

function structureSummaryLineChanged(
  rangeStart: number | undefined,
  rangeEnd: number | undefined,
  changedBlocks: number[]
) {
  if (!changedBlocks.length) return false;
  if (rangeStart === undefined && rangeEnd === undefined) return false;
  const start = rangeStart ?? rangeEnd;
  const end = rangeEnd ?? rangeStart;
  if (start === undefined || end === undefined) return false;
  if (start === end) return changedBlocks.includes(start);
  return changedBlocks.includes(start) && changedBlocks.includes(end);
}

function displayStructureHeadingNumber(
  tree: Record<string, unknown>,
  depth: number,
  siblingIndex: number,
  parentNumber: string,
  rootPath: string
) {
  const explicit = normalizeHeadingNumber(firstText(tree.number, tree.label));
  if (explicit) {
    if (depth > 0 && parentNumber && !explicit.includes(".")) {
      return `${parentNumber}.${explicit}`;
    }
    return explicit;
  }
  if (depth === 0) {
    const fromRootPath = ordinalFromStructurePath(rootPath || firstText(tree.id, tree.path));
    if (fromRootPath) return fromRootPath;
  }
  const fromPath = ordinalFromStructurePath(firstText(tree.id, tree.path));
  if (fromPath) {
    if (depth > 0 && parentNumber && !fromPath.includes(".")) {
      return `${parentNumber}.${fromPath}`;
    }
    return fromPath;
  }
  const fallback = String(siblingIndex + 1);
  return depth > 0 && parentNumber ? `${parentNumber}.${fallback}` : fallback;
}

function ordinalFromStructurePath(path: string) {
  if (!path) return "";
  const matches = Array.from(path.matchAll(/(chapters|sections|subsections)\[(\d+)\]/g));
  if (!matches.length) return "";
  const values = matches
    .map((matched) => Number(matched[2]))
    .filter((value) => Number.isFinite(value))
    .map((value) => String(value + 1));
  return values.join(".");
}

function normalizeHeadingNumber(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const dotted = trimmed.match(/\d+(?:\.\d+)*/g);
  if (dotted?.length) return dotted[dotted.length - 1];
  const chinese = /^第([一二三四五六七八九十百千零两]+)章$/.exec(trimmed);
  if (chinese) return chinese[1];
  return "";
}

function readCompareTree(tree: unknown) {
  const record = asRecord(tree);
  const unit = asRecord(record?.unit);
  return unit ?? record;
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

function structureTreeText(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    const record = asRecord(value);
    const text = firstText(record?.text, record?.text_hint, record?.name, record?.value);
    if (text) return text;
  }
  return "";
}

function truncateStructureTreeText(value: string, limit = 80) {
  const trimmed = value.trim();
  if (limit <= 0) return trimmed;
  return trimmed.length > limit ? `${trimmed.slice(0, limit)}...` : trimmed;
}

function numericValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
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
    content_semantics_running: "正在解析正文语义",
    content_semantics_done: "正文语义解析完成",
    chapter_structure_running: "正在构建章节骨架",
    chapter_structure_done: "章节骨架解析完成",
    ai_provider_call_start: "正在调用 AI provider",
    ai_provider_call_end: "AI provider 调用结束",
    structure_ai_review_running: "正在复核章节结构",
    structure_content_ai_review_running: "正在复核章节内容结构",
    structure_content_ai_review_progress: "正在复核章节内容结构",
    structure_ai_review_done: "结构复核完成",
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
  const contentReviewCompleted = readProgressString(task, "content_review_completed_count");
  const contentReviewTotal = readProgressString(task, "content_review_target_count");
  const contentReviewTitle = readProgressString(task, "content_review_current_title");
  if (contentBlockCount) facts.push({ label: "内容块", value: contentBlockCount });
  if (contentItemCount) facts.push({ label: "结构项", value: contentItemCount });
  if (headingSplitCount) facts.push({ label: "骨架拆分", value: headingSplitCount });
  if (restoredHeadingCount) facts.push({ label: "恢复标题", value: restoredHeadingCount });
  if (chapterCount) facts.push({ label: "章节", value: chapterCount });
  if (nonBodyItemCount) facts.push({ label: "图表对象", value: nonBodyItemCount });
  if (contentReviewCompleted || contentReviewTotal) {
    facts.push({ label: "内容复核", value: `${contentReviewCompleted || 0}/${contentReviewTotal || "?"}` });
  }
  if (contentReviewTitle) facts.push({ label: "当前复核", value: contentReviewTitle });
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
  scopeMismatchCount,
  needsRevisionCount,
  gateStatus,
  applicationStatus
}: {
  structure: StructurePayload | null;
  parseTaskStatus: ReturnType<typeof buildParseTaskStatus>;
  chapterGateReady: boolean;
  chapterGateIssueCount: number;
  reviewItemsCount: number;
  scopeMismatchCount: number;
  needsRevisionCount: number;
  gateStatus: string;
  applicationStatus: string;
}) {
  if (!structure && parseTaskStatus?.title) return parseTaskStatus.title;
  if (!structure) return "等待上传并解析论文";
  if (!chapterGateReady) {
    if (reviewItemsCount > 0) return `chaptermap 结构差异待确认（${reviewItemsCount}）`;
    if (scopeMismatchCount > 0) return `chaptermap 复核范围待修正（${scopeMismatchCount}）`;
    return `chaptermap 结构复核待处理（${chapterGateIssueCount}）`;
  }
  if (applicationStatus === "ready" || applicationStatus === "applied") return "确认结果已应用";
  if (needsRevisionCount > 0) return `有 ${needsRevisionCount} 个退修项待处理`;
  if (gateStatus === "ready") return "结构接受结果可应用";
  if (reviewItemsCount === 0) return "结构树可审阅";
  return `解析结果包含 ${reviewItemsCount} 个需关注信号`;
}
