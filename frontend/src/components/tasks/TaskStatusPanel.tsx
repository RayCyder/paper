import { useMemo, useState } from "react";
import type { TaskRecord, TokenUsageSummary } from "../../types/workflow";

type Props = {
  task: TaskRecord | null;
  taskId: string;
  history: TaskRecord[];
  sessionTokenUsage?: TokenUsageSummary;
  autoRefresh: boolean;
  onRecoverWorkflow?: (sessionId?: string) => void | Promise<void>;
  recoverWorkflowDisabled?: boolean;
};

export function TaskStatusPanel({
  task,
  taskId,
  history,
  sessionTokenUsage,
  autoRefresh,
  onRecoverWorkflow,
  recoverWorkflowDisabled = false
}: Props) {
  const [selectedGanttTaskId, setSelectedGanttTaskId] = useState("");
  const taskFeed = mergeTasks(task, history);
  const ganttRows = useMemo(() => buildTaskGanttRows(taskFeed, Date.now()), [taskFeed]);
  const activeTask = taskFeed.find(isTaskActive);
  const currentTask = activeTask ?? task ?? taskFeed[0] ?? null;
  const selectedGanttTask = taskFeed.find((item) => item.task_id === selectedGanttTaskId) ?? null;
  const detailTask = selectedGanttTask ?? currentTask;
  const current = describeTask(currentTask, taskId);
  const detail = describeTask(detailTask, taskId);
  const currentProgressFacts = buildProgressFacts(detailTask);
  const currentTokenUsage = buildTokenUsageDisplay(currentTask);
  const latestTokenTask = currentTokenUsage ? currentTask : findLatestTokenUsageTask(taskFeed);
  const visibleTokenUsage = currentTokenUsage ?? buildTokenUsageDisplay(latestTokenTask);
  const visibleTokenTitle = currentTokenUsage ? "AI 消耗" : "最近 AI 消耗";
  const sessionTokenUsageDisplay = buildTokenUsageDisplayFromSummary(sessionTokenUsage);
  const detailTokenUsage = buildTokenUsageDisplay(detailTask);
  const phaseRows = useMemo(() => buildPhaseGanttRows(detailTask, Date.now()), [detailTask]);
  const activeTaskBlocksRetry = Boolean(activeTask && activeTask.task_id !== currentTask?.task_id);
  const canRecoverWorkflow = Boolean(
    onRecoverWorkflow && isWorkflowRecoveryVisible(currentTask) && !activeTaskBlocksRetry
  );
  const retrySessionId = taskSessionId(currentTask);
  if (!taskId && history.length === 0 && !sessionTokenUsageDisplay) return null;

  return (
    <details className="taskStatus" aria-label="工作流任务状态">
      <summary className="taskStatusCurrent">
        <div className="taskStatusMain">
          <span className={`taskBadge ${current.statusClass}`}>{current.statusText}</span>
          <div>
            <span className="taskTitleLine">
              <strong>{activeTask ? `当前执行：${current.title}` : `最近任务：${current.title}`}</strong>
              {canRecoverWorkflow && (
                <button
                  type="button"
                  className="taskRetryButton"
                  title="从失败处继续"
                  aria-label="从失败处继续"
                  disabled={recoverWorkflowDisabled}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    void onRecoverWorkflow?.(retrySessionId || undefined);
                  }}
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
                    <path d="M20 11a8 8 0 0 0-14.2-5" />
                    <path d="M5 3v5h5" />
                    <path d="M4 13a8 8 0 0 0 14.2 5" />
                    <path d="M19 21v-5h-5" />
                  </svg>
                </button>
              )}
            </span>
            <span className="taskSummaryLine">
              <span>{current.summary}</span>
              {visibleTokenUsage && (
                <span
                  className={`taskTokenBadge ${visibleTokenUsage.source}`}
                  title={visibleTokenTitle}
                  aria-label={`${visibleTokenTitle}：${visibleTokenUsage.compact}`}
                >
                  {visibleTokenUsage.compact}
                </span>
              )}
              {sessionTokenUsageDisplay && (
                <span
                  className={`taskTokenBadge ${sessionTokenUsageDisplay.source}`}
                  title="本报告 AI 消耗"
                  aria-label={`本报告 AI 消耗：${sessionTokenUsageDisplay.compact}`}
                >
                  本报告 {sessionTokenUsageDisplay.compact}
                </span>
              )}
            </span>
          </div>
        </div>
        <div className="taskStatusMeta">
          {autoRefresh && <span className="taskPolling">自动刷新中</span>}
          <span>{current.updatedAt}</span>
          {task?.error?.message && <span className="taskError">{task.error.message}</span>}
        </div>
      </summary>
      <div className="taskStatusDetails">
        {ganttRows.length > 0 && (
          <div className="taskGantt" aria-label="任务甘特图">
            <div className="taskGanttHeader">
              <strong>任务时间线</strong>
              <span>最近 {ganttRows.length} 个任务</span>
            </div>
            <div className="taskGanttScroller">
              <ol className="taskGanttRows">
                {ganttRows.map((row) => {
                  const display = describeTask(row.task, row.task.task_id);
                  return (
                    <li key={row.task.task_id} className={display.statusClass}>
                      <span className="taskGanttLabel" title={display.title}>{display.title}</span>
                      <button
                        type="button"
                        className={`taskGanttTrack ${selectedGanttTaskId === row.task.task_id ? "selected" : ""}`}
                        onClick={() => setSelectedGanttTaskId(row.task.task_id)}
                        onFocus={() => setSelectedGanttTaskId(row.task.task_id)}
                        aria-label={`${display.title}，${display.statusText}，耗时 ${row.durationLabel}`}
                      >
                        <span
                          className={`taskGanttBar ${display.statusClass}`}
                          style={{ left: `${row.leftPercent}%`, width: `${row.widthPercent}%` }}
                        />
                      </button>
                      <span className="taskGanttTime">{row.timeLabel}</span>
                      <span className="taskGanttDuration">{row.durationLabel}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
            {detailTask && (
              <div className="taskGanttDetails" aria-label="选中任务详情">
                <span className={`taskBadge ${detail.statusClass}`}>{detail.statusText}</span>
                <strong>{detail.title}</strong>
                <span>{detail.summary}</span>
                {detailTokenUsage && (
                  <dl className="taskTokenFacts" aria-label="AI 消耗">
                    {detailTokenUsage.details.map((fact) => (
                      <div key={fact.label}>
                        <dt>{fact.label}</dt>
                        <dd>{fact.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {sessionTokenUsageDisplay && (
                  <dl className="taskTokenFacts" aria-label="本报告 AI 消耗">
                    {sessionTokenUsageDisplay.details.map((fact) => (
                      <div key={fact.label}>
                        <dt>{fact.label}</dt>
                        <dd>{fact.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {detailTask.error?.message && <em>{detailTask.error.message}</em>}
              </div>
            )}
            {phaseRows.length > 0 && (
              <div className="taskPhaseGantt" aria-label="任务内阶段甘特图">
                <div className="taskPhaseHeader">
                  <strong>阶段时间线</strong>
                  <span>{phaseRows.length} 个 progress_events</span>
                </div>
                <ol className="taskPhaseRows">
                  {phaseRows.map((row) => (
                    <li key={`${row.phase}-${row.start}`}>
                      <span className="taskPhaseLabel" title={row.label}>{row.label}</span>
                      <span className="taskPhaseTrack" aria-label={`${row.label}，耗时 ${row.durationLabel}`}>
                        <span
                          className="taskPhaseBar"
                          style={{ left: `${row.leftPercent}%`, width: `${row.widthPercent}%` }}
                        />
                      </span>
                      <span className="taskPhaseTime">{row.timeLabel}</span>
                      <span className="taskPhaseDuration">{row.durationLabel}</span>
                      {row.facts.length > 0 && <small>{row.facts.map((fact) => `${fact.label}：${fact.value}`).join(" · ")}</small>}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )}
        {currentProgressFacts.length > 0 && (
          <dl className="taskProgressFacts" aria-label="当前任务进度详情">
            {currentProgressFacts.map((fact) => (
              <div key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {history.length > 0 && (
          <details className="taskHistoryDetails">
            <summary>历史任务记录（{history.length}）</summary>
            <ol className="taskTimeline" aria-label="会话任务时间线">
              {history.slice(0, 8).map((item) => {
                const display = describeTask(item, item.task_id);
                const progressFacts = buildProgressFacts(item);
                const tokenUsage = buildTokenUsageDisplay(item);
                const historyFacts = [
                  ...progressFacts.map((fact) => `${fact.label}：${fact.value}`),
                  ...(tokenUsage ? [tokenUsage.compact] : [])
                ];
                return (
                  <li key={item.task_id}>
                    <span className={`taskDot ${display.statusClass}`} />
                    <strong>{display.title}</strong>
                    <span>{display.statusText} · {display.summary}</span>
                    {historyFacts.length > 0 && <small>{historyFacts.join(" · ")}</small>}
                    <time>{display.updatedAt}</time>
                    {item.error?.message && <em>{item.error.message}</em>}
                  </li>
                );
              })}
            </ol>
          </details>
        )}
      </div>
    </details>
  );
}

function mergeTasks(task: TaskRecord | null, history: TaskRecord[]) {
  const byId = new Map<string, TaskRecord>();
  for (const item of [task, ...history]) {
    if (!item) continue;
    byId.set(item.task_id || `${item.kind}-${item.created_at}`, item);
  }
  return Array.from(byId.values()).sort((a, b) => taskTime(b) - taskTime(a));
}

function findLatestTokenUsageTask(tasks: TaskRecord[]) {
  return tasks.find((item) => Boolean(buildTokenUsageDisplay(item))) ?? null;
}

function buildTaskGanttRows(tasks: TaskRecord[], now: number) {
  const limited = tasks.slice(0, 10).reverse();
  const normalized = limited.map((task) => {
    const start = readTaskStartTime(task, now);
    const end = readTaskEndTime(task, now, start);
    return { task, start, end };
  });
  if (normalized.length === 0) return [];
  const minStart = Math.min(...normalized.map((item) => item.start));
  const maxEnd = Math.max(...normalized.map((item) => item.end), minStart + 60_000);
  const range = Math.max(maxEnd - minStart, 60_000);
  return normalized.map(({ task, start, end }) => {
    const duration = Math.max(end - start, 1_000);
    const leftPercent = clampPercent(((start - minStart) / range) * 100);
    const widthPercent = Math.max(2.5, clampPercent((duration / range) * 100));
    return {
      task,
      leftPercent,
      widthPercent: Math.min(widthPercent, 100 - leftPercent),
      timeLabel: `${formatShortTaskTime(start)} - ${formatShortTaskTime(end)}`,
      durationLabel: formatDuration(duration)
    };
  });
}

function buildPhaseGanttRows(task: TaskRecord | null, now: number) {
  if (!task?.progress_events?.length) return [];
  const taskEnd = readTaskEndTime(task, now, readTaskStartTime(task, now));
  const normalized = task.progress_events
    .map((event, index) => {
      const start = readTaskTime(event.at ?? "") ?? readTaskStartTime(task, now);
      const next = task.progress_events?.[index + 1];
      const end = readTaskTime(next?.at ?? "") ?? taskEnd;
      return {
        event,
        phase: String(event.phase ?? `progress_${index + 1}`),
        start,
        end: Math.max(end, start + 1_000)
      };
    })
    .filter((item) => item.start > 0);
  if (normalized.length === 0) return [];
  const minStart = Math.min(...normalized.map((item) => item.start));
  const maxEnd = Math.max(...normalized.map((item) => item.end), minStart + 60_000);
  const range = Math.max(maxEnd - minStart, 60_000);
  return normalized.map(({ event, phase, start, end }) => {
    const duration = Math.max(end - start, 1_000);
    const leftPercent = clampPercent(((start - minStart) / range) * 100);
    const widthPercent = Math.max(2.5, clampPercent((duration / range) * 100));
    return {
      phase,
      start,
      label: progressLabel(phase),
      leftPercent,
      widthPercent: Math.min(widthPercent, 100 - leftPercent),
      timeLabel: `${formatShortTaskTime(start)} - ${formatShortTaskTime(end)}`,
      durationLabel: formatDuration(duration),
      facts: buildProgressEventFacts(event)
    };
  });
}

function readTaskStartTime(task: TaskRecord, fallback: number) {
  return readTaskTime(task.created_at) ?? readTaskTime(task.updated_at) ?? readTaskTime(task.completed_at ?? "") ?? fallback;
}

function readTaskEndTime(task: TaskRecord, now: number, start: number) {
  const running = isTaskActive(task);
  const value = running
    ? now
    : readTaskTime(task.completed_at ?? "") ?? readTaskTime(task.updated_at) ?? readTaskTime(task.created_at);
  return Math.max(value ?? now, start + 1_000);
}

function readTaskTime(value?: string | null) {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

function clampPercent(value: number) {
  return Math.min(100, Math.max(0, value));
}

function formatShortTaskTime(value: number) {
  return new Date(value).toLocaleTimeString("zh-CN", { hour12: false, hour: "2-digit", minute: "2-digit" });
}

function formatDuration(milliseconds: number) {
  const seconds = Math.max(1, Math.round(milliseconds / 1000));
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes ? `${hours} 小时 ${remainingMinutes} 分钟` : `${hours} 小时`;
}

function describeTask(task: TaskRecord | null, fallbackId = "") {
  if (!task) {
    return {
      title: "最近任务",
      statusText: "等待记录",
      statusClass: "unknown",
      summary: "尚未读取到任务状态",
      updatedAt: fallbackId
    };
  }
  const result = asRecord(task.result);
  const businessStatus = String(result?.status ?? "");
  const gateStatus = String(result?.gate_status ?? "");
  const blocked = task.status === "failed" || businessStatus.includes("blocked") || gateStatus === "blocked";
  const completed = task.status === "completed";
  const running = task.status === "running" || task.status === "queued";
  const statusText = task.status === "failed"
    ? "失败"
    : blocked
      ? "需处理"
      : running
        ? "进行中"
        : completed
          ? "已完成"
          : "未知";
  const statusClass = task.status === "failed"
    ? "failed"
    : blocked
      ? "blocked"
      : running
        ? "running"
        : completed
          ? "completed"
          : "unknown";
  return {
    title: taskTitle(task.kind),
    statusText,
    statusClass,
    summary: taskSummary(task, result, businessStatus, gateStatus),
    updatedAt: formatTaskTime(task.updated_at ?? task.completed_at ?? task.created_at ?? fallbackId)
  };
}

function taskTitle(kind?: string) {
  const titles: Record<string, string> = {
    parse_document: "解析论文",
    confirm_structure: "确认结构选择",
    apply_structure_confirmation: "进入规则检查",
    review_structure_item: "AI 复核结构项",
    export_structure_revision_marks: "结构退修转标记",
    run_rules: "检查格式与 AI 规则",
    run_ai_rules: "检查 AI 规则",
    audit_ai_rule_readiness: "审计 AI 规则",
    propose_fixes: "生成修复队列",
    preview_fixes: "预览规则修复",
    preview_ai_suggestion_fixes: "预览 AI 修复",
    audit_ai_evidence_packets: "审计 AI 证据",
    audit_ai_lanes: "审计 AI 能力分层",
    apply_preview_fixes: "应用修复",
    apply_preview_fixes_and_rerun: "应用修复并复查",
    create_user_mark: "记录用户标记",
    review_user_mark_candidate: "审核标记候选",
    generate_document: "生成格式化论文",
    review_generated_document: "复核生成稿",
    validate_document: "验收生成结果"
  };
  return titles[String(kind ?? "")] ?? String(kind || "最近任务");
}

function taskSummary(
  task: TaskRecord,
  result: Record<string, unknown> | null,
  businessStatus: string,
  gateStatus: string
) {
  if (task.error?.message) return task.error.message;
  if (task.kind === "confirm_structure") {
    const summary = asRecord(result?.summary);
    const uncovered = Number(summary?.uncovered_review_item_count ?? 0);
    if (gateStatus === "ready") return "结构项已接受，可以进入规则检查";
    if (uncovered > 0) return `仍有 ${uncovered} 个结构项未确认`;
    if (businessStatus) return statusLabel(businessStatus);
  }
  if (task.kind === "parse_document") {
    const summary = asRecord(result?.summary);
    const content = asRecord(summary?.content);
    const reviewCount = Number(content?.needs_review_count ?? 0);
    return reviewCount > 0 ? `解析完成，${reviewCount} 个内容块需复核` : "解析完成，可确认结构";
  }
  if (task.kind === "run_rules") {
    if (task.status === "queued" || task.status === "running") return progressLabel(task.progress?.phase ?? "run_rules");
    const summary = asRecord(result?.summary);
    const failed = Number(summary?.failed_count ?? 0);
    const blocked = Number(summary?.blocked_count ?? 0);
    if (failed || blocked) return `发现 ${failed + blocked} 个格式问题`;
    return "规则检查完成";
  }
  if (task.kind === "propose_fixes") return "修复队列已生成，等待预览或确认";
  if (task.kind === "apply_preview_fixes_and_rerun") {
    if (task.status === "queued" || task.status === "running") return progressLabel(task.progress?.phase ?? "apply_preview_fixes_and_rerun");
    return "修复复跑完成，可查看预览与对比";
  }
  if (task.kind === "generate_document") {
    if (task.status === "queued" || task.status === "running") {
      return progressLabel(task.progress?.phase ?? "generate_document");
    }
    return businessStatus ? statusLabel(businessStatus) : "生成后验证完成，可预览或下载";
  }
  if (task.kind === "review_generated_document") {
    if (task.status === "queued" || task.status === "running") {
      return progressLabel(task.progress?.phase ?? "review_generated_document");
    }
    return businessStatus ? statusLabel(businessStatus) : "生成稿复核完成，可查看问题变化";
  }
  if (task.kind === "validate_document") return "验收完成，可查看报告";
  if (businessStatus) return statusLabel(businessStatus);
  return progressLabel(task.progress?.phase ?? task.status);
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    parsed: "解析完成，可确认结构",
    structure_confirming: "需要确认论文结构",
    structure_confirmed: "结构已确认，可以进入规则检查",
    structure_confirmation_blocked: "结构尚未确认，需要继续处理",
    rules_checked: "规则检查完成",
    fixes_proposed: "修复队列已生成",
    fix_rerun_queued: "修复复跑已排队",
    applying_preview_fixes: "正在应用已批准修复",
    generating_after_fix: "修复后正在生成论文",
    generated_review_queued: "生成稿复核已排队",
    validating_after_fix: "修复后正在验收生成稿",
    comparing_generated_rules: "正在对比生成前后规则报告",
    fix_rerun_failed: "修复复跑失败",
    generated_review_failed: "生成稿复核失败",
    generated_structure_blocked: "生成后结构对比被阻断",
    generated_structure_mismatch: "生成稿结构与源稿不对齐",
    generated_rules_blocked: "生成后规则对比被阻断",
    generated_rules_new_failures: "生成稿引入新增格式问题",
    generated_rules_unresolved: "生成稿仍有未解决格式问题",
    generated_rules_compared: "生成后规则对比完成",
    generated: "论文已生成",
    validated: "生成结果已验收"
  };
  return labels[status] ?? status;
}

function progressLabel(value?: string) {
  if (!value) return "等待任务进度";
  const labels: Record<string, string> = {
    parse_document: "正在解析论文",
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
    parse_artifacts_ready: "解析产物已生成",
    task_timeout: "任务超时",
    confirm_structure: "正在确认结构选择",
    review_structure_item: "正在 AI 复核结构项",
    run_rules: "正在检查格式与 AI 规则",
    run_ai_rules: "正在检查 AI 规则",
    apply_preview_fixes_and_rerun: "正在应用修复并复查",
    generate_document: "正在生成论文",
    review_generated_document: "正在复核生成稿",
    validating_after_generation: "正在验收生成稿",
    comparing_generated_rules: "正在对比生成前后规则报告",
    validate_document: "正在验收结果"
  };
  return labels[value] ?? value;
}

function buildProgressFacts(task: TaskRecord | null) {
  if (!task?.progress) return [];
  return buildProgressEventFacts(task.progress);
}

function buildProgressEventFacts(progress: Record<string, unknown>) {
  const facts: Array<{ label: string; value: string }> = [];
  const phase = readProgressString(progress, "phase");
  const provider = readProgressString(progress, "provider");
  const promptType = readProgressString(progress, "prompt_type");
  const timeout = readProgressString(progress, "timeout");
  const timedOutAfter = readProgressString(progress, "timed_out_after_seconds");
  const contentBlockCount = readProgressString(progress, "content_block_count");
  const contentItemCount = readProgressString(progress, "content_item_count");
  const contentNeedsReviewCount = readProgressString(progress, "content_needs_review_count");
  const headingSplitCount = readProgressString(progress, "chapter_heading_reconciliation_split_item_count");
  const restoredHeadingCount = readProgressString(progress, "chapter_heading_reconciliation_restored_heading_count");
  const chapterCount = readProgressString(progress, "chapter_count");
  const chapterNeedsReviewCount = readProgressString(progress, "chapter_needs_review_count");
  const nonBodyItemCount = readProgressString(progress, "non_body_item_count");
  const contentReviewCompleted = readProgressString(progress, "content_review_completed_count");
  const contentReviewTotal = readProgressString(progress, "content_review_target_count");
  const contentReviewTitle = readProgressString(progress, "content_review_current_title");
  if (phase) facts.push({ label: "阶段", value: progressLabel(phase) });
  if (provider) facts.push({ label: "AI provider", value: provider });
  if (promptType) facts.push({ label: "Prompt 类型", value: promptType });
  if (timeout) facts.push({ label: "超时", value: `${timeout} 秒` });
  if (timedOutAfter) facts.push({ label: "超时阈值", value: `${timedOutAfter} 秒` });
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

function readProgressString(progress: Record<string, unknown>, key: string) {
  const value = progress[key];
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function buildTokenUsageDisplay(task: TaskRecord | null) {
  return buildTokenUsageDisplayFromSummary(task?.token_usage_summary);
}

function buildTokenUsageDisplayFromSummary(summary: TokenUsageSummary | undefined) {
  if (!summary || Number(summary.record_count ?? 0) <= 0) return null;
  const providerTotal = positiveNumber(summary.provider_total_tokens);
  const estimatedTotal = positiveNumber(summary.estimated_total_tokens);
  const total = providerTotal || estimatedTotal;
  if (!total) return null;
  const source = providerTotal ? "provider" : "estimated";
  const details: Array<{ label: string; value: string }> = [
    { label: "调用", value: `${formatInteger(summary.record_count)} 次` }
  ];
  const tokenTaskCount = positiveNumber(summary.token_task_count);
  const taskCount = positiveNumber(summary.task_count);
  if (tokenTaskCount || taskCount) {
    details.push({ label: "任务", value: `${formatInteger(tokenTaskCount || 0)}/${formatInteger(taskCount || 0)}` });
  }
  if (providerTotal) details.push({ label: "Provider token", value: formatInteger(providerTotal) });
  if (estimatedTotal) details.push({ label: "估算 token", value: formatInteger(estimatedTotal) });
  const elapsed = positiveNumber(summary.elapsed_seconds);
  if (elapsed) details.push({ label: "AI 耗时", value: `${formatDecimal(elapsed)} 秒` });
  const providers = formatCountMap(summary.providers);
  if (providers) details.push({ label: "Provider", value: providers });
  const promptTypes = formatCountMap(summary.prompt_types);
  if (promptTypes) details.push({ label: "Prompt", value: promptTypes });
  return {
    compact: `${source === "provider" ? "Token" : "估算 Token"} ${formatInteger(total)}`,
    details,
    source
  };
}

function positiveNumber(value: unknown) {
  const number = Number(value ?? 0);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function formatInteger(value: unknown) {
  return Math.round(Number(value ?? 0)).toLocaleString("zh-CN");
}

function formatDecimal(value: number) {
  return value >= 10 ? Math.round(value).toLocaleString("zh-CN") : value.toFixed(1);
}

function formatCountMap(value?: Record<string, number>) {
  if (!value) return "";
  const entries = Object.entries(value)
    .map(([key, count]) => [key.trim(), Number(count)] as const)
    .filter(([key, count]) => key && Number.isFinite(count) && count > 0)
    .sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return "";
  return entries.slice(0, 3).map(([key, count]) => `${key} x${formatInteger(count)}`).join(" · ");
}

function isTaskActive(task: TaskRecord | null) {
  return task?.status === "queued" || task?.status === "running";
}

function isRecoverableWorkflowTask(task: TaskRecord | null) {
  if (!task) return false;
  const result = asRecord(task.result);
  const businessStatus = String(result?.status ?? task.progress?.status ?? "");
  const gateStatus = String(result?.gate_status ?? "");
  return task.status === "failed" || (task.status === "completed" && (businessStatus.includes("blocked") || gateStatus === "blocked"));
}

function isWorkflowRecoveryVisible(task: TaskRecord | null) {
  return isRecoverableWorkflowTask(task);
}

function taskSessionId(task: TaskRecord | null) {
  const context = asRecord(task?.context);
  const result = asRecord(task?.result);
  const contextSessionId = context?.session_id;
  if (typeof contextSessionId === "string" && contextSessionId.trim()) return contextSessionId.trim();
  const resultSessionId = result?.session_id;
  if (typeof resultSessionId === "string" && resultSessionId.trim()) return resultSessionId.trim();
  return "";
}

function taskTime(task: TaskRecord) {
  const value = task.updated_at ?? task.completed_at ?? task.created_at ?? "";
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function formatTaskTime(value: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { hour12: false });
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
