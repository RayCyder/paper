import { useMemo, useRef, useState } from "react";
import { LoadingButton, Metric, SummaryCard } from "../components/common";
import { PaperMarkdownPreview } from "../components/structure/PaperMarkdownPreview";
import { StructureTree } from "../components/structure/StructureTree";
import {
  allStructureConfirmableItems,
  buildChapterMapReviewTree,
  buildPaperStructureTree,
  extractChapterStructureGateItems,
  extractStructureReviewItems
} from "../lib/structure";
import type {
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
  const contentSummary = (structure?.content_map.summary ?? {}) as Record<string, unknown>;
  const chapterSummary = (structure?.chapter_map.summary ?? {}) as Record<string, unknown>;
  const chapterStructurePhase = structure?.chapter_structure_phase ?? null;
  const chapterGateReady = chapterStructurePhase?.ready !== false;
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
  const structureTree = useMemo(
    () => (chapterGateReady ? buildPaperStructureTree(structure) : buildChapterMapReviewTree(structure)),
    [chapterGateReady, structure]
  );
  const [activeNodeId, setActiveNodeId] = useState("");
  const treeNodeRefs = useRef<Record<string, HTMLElement | null>>({});
  const paperNodeRefs = useRef<Record<string, HTMLElement | null>>({});
  const confirmationSummary = confirmation?.summary ?? {};
  const acceptedCount = Object.values(decisions).filter((item) => item.review_status === "accepted").length;
  const needsRevisionCount = Object.values(decisions).filter((item) => item.review_status === "needs_revision").length;
  const aiReviewCount = Object.keys(aiReviews).length;
  const latestAiReview = Object.values(aiReviews).slice(-1)[0] ?? null;
  const latestSegmentFindings = latestAiReview?.suggestion?.content_segment_findings ?? [];
  const confirmedSeparatorCount = Object.values(decisions).filter(
    (item) => item.review_status === "accepted" && item.target?.source === "chapter_map"
  ).length;
  const contentReviewCount = toMetricNumber(contentSummary.needs_review_count);
  const chapterReviewCount = toMetricNumber(chapterSummary.needs_review_count);
  const totalReviewCount = chapterGateReady ? contentReviewCount + chapterReviewCount : chapterGateIssueCount;
  const confirmProgress = allConfirmableItems.length > 0
    ? Math.round((acceptedCount / allConfirmableItems.length) * 100)
    : 0;
  const parseTask = latestTaskByKind("parse_document", lastTask, taskHistory);
  const parseTaskStatus = buildParseTaskStatus(parseTask, autoRefresh, Boolean(structure));
  const canResumeParse = Boolean(parseTask && parseTask.kind === "parse_document" && parseTask.status === "failed" && !structure);
  const showParseMaintenance = !structure || canResumeParse || parseTask?.status === "failed";
  const canSubmitConfirmation = canConfirm
    && chapterGateReady
    && allConfirmableItems.length > 0
    && confirmation?.gate_status !== "ready"
    && application?.gate_status !== "ready"
    && application?.gate_status !== "applied";
  const canApplyConfirmation = canConfirm && chapterGateReady && confirmation?.gate_status === "ready";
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
          <p className="panelLead">
            {chapterGateReady
              ? "章节骨架已确认，现在可以继续复核细粒度结构，再确认结构是否可用于规则检查和生成下载。"
              : "先展示并确认 chaptermap 骨架，完成整体结构 AI 复核与人工确定后，再进入细粒度 structure 解析与复核。"}
          </p>
        </div>
        <div className="actions structureActions">
          <LoadingButton
            className="selectedAction"
            type="button"
            onClick={() => onConfirm(allConfirmableItems)}
            disabled={!canSubmitConfirmation}
            loading={loadingActions["structure.confirm"]}
            loadingLabel="提交中"
          >
            确认无误
          </LoadingButton>
          <LoadingButton
            type="button"
            onClick={onApplyConfirmation}
            disabled={!canApplyConfirmation}
            loading={loadingActions["structure.apply"]}
            loadingLabel="应用中"
          >
            下一步
          </LoadingButton>
        </div>
      </div>
      <section className="structureOverview">
        <div className="structureStatusPanel">
          <span className="eyebrow">当前状态</span>
          <strong>{statusText}</strong>
          <p>
            {!chapterGateReady
              ? `当前有 ${chapterGateIssueCount} 个 chaptermap 结构阻断项，需要先完成整体结构复核。`
              : allConfirmableItems.length > 0
              ? `已接受 ${acceptedCount} / ${allConfirmableItems.length} 个可确认项`
              : "等待解析结果生成可确认项"}
          </p>
          <div className="progressTrack" aria-label={`结构确认进度 ${confirmProgress}%`}>
            <span style={{ width: `${confirmProgress}%` }} />
          </div>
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
        </div>
        <div className="metrics structureMetrics">
          <Metric label="内容块" value={contentSummary.block_count} />
          <Metric label="章节数" value={chapterSummary.chapter_count} />
          <Metric label={chapterGateReady ? "待复核" : "骨架阻断"} value={totalReviewCount} />
          <Metric label="AI复核" value={aiReviewCount} />
        </div>
        <div className="structureDetailPanel">
          <div>
            <span>当前阶段</span>
            <strong>{chapterGateReady ? "细粒度结构复核" : "chaptermap 复核"}</strong>
          </div>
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
          <div className="structureGovernanceAction">
            <span>退修治理</span>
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
      {!chapterGateReady && (
        <section className="subpanel structureGatePanel" aria-label="章节骨架结构复核">
          <div className="sectionHeader">
            <h3>chaptermap 结构复核</h3>
            <span className="issueMeta">先处理整体章节结构、边界和前后置角色，再进入细粒度结构复核。</span>
          </div>
          <div className="segmentFindingList">
            {chapterGateItems.length > 0 ? chapterGateItems.map((item) => (
              <div key={item.review_id}>
                <strong>{item.text || item.review_id}</strong>
                <p>{item.reason || "需要人工确认整体结构。"} </p>
                <div className="actions inlineActions">
                  <button type="button" onClick={() => onAiReview(item)}>打开复核</button>
                </div>
              </div>
            )) : (
              <div>
                <strong>等待整体结构复核结果</strong>
                <p>如果最近任务仍在运行，请等待 batch chapter AI review 完成；如果已失败，可从顶部任务面板重试。</p>
              </div>
            )}
          </div>
        </section>
      )}
      <div className="structureReaderLayout">
        <PaperMarkdownPreview
          nodes={structureTree}
          activeNodeId={activeNodeId}
          nodeRefs={paperNodeRefs}
          onSelectNode={focusTreeNode}
          onAiReview={onAiReview}
          aiReviews={aiReviews}
          loadingActions={loadingActions}
        />
        <StructureTree
          nodes={structureTree}
          decisions={decisions}
          aiReviews={aiReviews}
          activeNodeId={activeNodeId}
          nodeRefs={treeNodeRefs}
          onFocusPaperNode={focusPaperNode}
          onDecisionChange={onDecisionChange}
          onAiReview={onAiReview}
          onDraftMark={onDraftMark}
          loadingActions={loadingActions}
        />
      </div>
      {aiReviewCount > 0 && (
        <div className="split">
          <SummaryCard title="AI 结构复核摘要" value={{ review_count: aiReviewCount }} />
          <SummaryCard title="最近 AI 结构复核" value={latestAiReview} />
          {latestSegmentFindings.length > 0 && (
            <section className="subpanel contentSegmentFindings" aria-label="结构分段复核发现">
              <div className="sectionHeader">
                <h3>结构分段复核发现</h3>
                <span className="issueMeta">AI 针对段落边界、列表层级、图题/表题和对象归属输出；仍需用户确认。</span>
              </div>
              <div className="segmentFindingList">
                {latestSegmentFindings.map((finding, index) => (
                  <div key={`${finding.segment_id ?? index}`}>
                    <strong>{String(finding.segment_id ?? `segment-${index + 1}`)}</strong>
                    <p>{String(finding.issue ?? finding.reason ?? finding.description ?? "需要人工复核")}</p>
                    {Boolean(finding.severity) && <span>{String(finding.severity)}</span>}
                  </div>
                ))}
              </div>
            </section>
          )}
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
    </div>
  );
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

function toMetricNumber(value: unknown): number {
  if (typeof value === "number") return value;
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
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
