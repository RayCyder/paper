import { JsonPreview, LoadingButton, Metric } from "../components/common";
import {
  StackedStructureDiffPreview,
  type StructurePreviewLine,
} from "../components/structure/StructureContentPreview";
import { canAiReviewStructureItem } from "../lib/structure";
import type { StructureAiReviewPayload, StructureDecision, StructureReviewItem } from "../types/workflow";

export function StructureReviewPage({
  item,
  review,
  decision,
  onBack,
  onRunReview,
  onSaveDecision,
  loadingActions
}: {
  item: StructureReviewItem | null;
  review?: StructureAiReviewPayload;
  decision?: StructureDecision;
  onBack: () => void;
  onRunReview: () => void;
  onSaveDecision: (status: StructureDecision["review_status"], notes?: string, applyAiSuggestion?: boolean) => void;
  loadingActions: Record<string, boolean>;
}) {
  if (!item) {
    return (
      <div className="panel structureReviewPage">
        <div className="panelHeader">
          <div>
            <h2>单条复核</h2>
            <p className="panelLead">请先从论文内容旁选择一个复核对象。</p>
          </div>
          <button type="button" onClick={onBack}>返回结构页</button>
        </div>
      </div>
    );
  }

  const suggestion = review?.suggestion;
  const findings = suggestion?.content_segment_findings ?? [];
  const splitPoints = suggestion?.split_points ?? [];
  const proposedSegments = suggestion?.proposed_segments ?? [];
  const blockRoleUpdates = suggestion?.block_role_updates ?? [];
  const captionBindings = suggestion?.caption_bindings ?? [];
  const structureFindings = suggestion?.structure_findings ?? [];
  const structureCompare = suggestion?.structure_tree_compare;
  const structureDiffs = Array.isArray(structureCompare?.diffs) ? structureCompare.diffs : [];
  const actionableFindings = findings.filter(hasActionableFinding);
  const compareAction = deriveStructureCompareAction(structureCompare, suggestion);
  const reviewKind = String(suggestion?.review_kind || "");
  const isNavigationReview = reviewKind.includes("chapter_navigation_review") || reviewKind.includes("chaptermap_v2_structure_review");
  const hasSupportedReview = supportsTreeFirstReview(review);
  const adoptedNotes = suggestion
    ? `采用 AI 复核结果：${suggestion.verdict ?? "-"}；${suggestion.reason ?? ""}`.trim()
    : "人工接受该结构项。";
  const keepOriginalNotes = suggestion
    ? `忽略 AI 建议并保留原解析：${suggestion.reason ?? ""}`.trim()
    : "保留当前结构解析。";
  const canRunReview = canAiReviewStructureItem(item);
  const canApplyAiSuggestion = hasActionableSuggestion(suggestion);

  return (
    <div className="structureReviewOverlay">
      <section className="structureReviewModal" role="dialog" aria-modal="true" aria-label="结构复核">
        <header className="structureReviewModalHeader">
          <div>
            <h2>{item.text || item.review_id}</h2>
            <p>{item.source} / {item.path}</p>
          </div>
          <div className="actions">
            <button type="button" onClick={onBack}>关闭</button>
            <LoadingButton
              type="button"
              onClick={onRunReview}
              loading={loadingActions[`structure.aiReview.${item.review_id}`]}
              disabled={!canRunReview || loadingActions[`structure.aiReview.${item.review_id}`]}
              loadingLabel="复核中"
            >
              运行AI复核
            </LoadingButton>
          </div>
        </header>

        <div className="structureReviewModalBody">
          <main className="structureReviewMain">
            {review && !hasSupportedReview ? (
              <ReviewRerunNotice onRunReview={onRunReview} loading={loadingActions[`structure.aiReview.${item.review_id}`]} />
            ) : isNavigationReview ? (
              <NavigationReviewWorkspace
                review={review}
                item={item}
              />
            ) : (
              <>
                <ReviewContentPreview item={item} review={review} />
              </>
            )}

            <details className="reviewAdvancedPanel">
              <summary>高级信息</summary>
              <div className="metrics compactMetrics">
                <Metric label="分段数" value={findings.length} />
                <Metric label="分割点" value={splitPoints.length} />
                <Metric label="建议划分" value={proposedSegments.length} />
                <Metric label="角色调整" value={blockRoleUpdates.length} />
                <Metric label="题注绑定" value={captionBindings.length} />
                <Metric label="可处理发现" value={actionableFindings.length} />
                <Metric label="结构对比" value={structureCompare?.status || "unknown"} />
                <Metric label="保存后" value="后端合并并刷新结构" />
              </div>
              <ReviewAdvancedInfo item={item} review={review} decision={decision} />
            </details>
          </main>
        </div>

        <footer className="structureReviewModalFooter">
          <span>采用 AI 结果会提交后端合并，成功后刷新结构并继续后续检查。</span>
          <div className="actions">
            <button
              type="button"
              className={canApplyAiSuggestion ? "selectedAction" : ""}
              disabled={!canApplyAiSuggestion}
              onClick={() => onSaveDecision("accepted", adoptedNotes, true)}
            >
              采用AI结果
            </button>
            <button
              type="button"
              className={canApplyAiSuggestion ? "" : "selectedAction"}
              onClick={() => onSaveDecision("accepted", keepOriginalNotes, false)}
            >
              忽略并保留原解析
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}

function NavigationReviewWorkspace({
  review,
  item,
}: {
  review?: StructureAiReviewPayload;
  item: StructureReviewItem;
}) {
  return (
    <NavigationReviewPreview review={review} item={item} />
  );
}

function ReviewAdvancedInfo({
  item,
  review,
  decision
}: {
  item: StructureReviewItem;
  review?: StructureAiReviewPayload;
  decision?: StructureDecision;
}) {
  return (
    <div className="reviewAdvancedStack">
      <details open>
        <summary>AI 输入 task</summary>
        <JsonPreview value={review?.task ?? {}} />
      </details>
      <details open>
        <summary>AI 输出 suggestion</summary>
        <JsonPreview value={review?.suggestion ?? {}} />
      </details>
      <details>
        <summary>用户决策 decision</summary>
        <JsonPreview value={decision ?? {}} />
      </details>
      <details>
        <summary>复核对象 item</summary>
        <JsonPreview value={item} />
      </details>
    </div>
  );
}

function hasActionableFinding(finding: Record<string, unknown>) {
  return Boolean(finding.issue || finding.reason || finding.description || finding.evidence_text || finding.suggested_action);
}

function hasActionableSuggestion(suggestion: StructureAiReviewPayload["suggestion"] | undefined) {
  if (!suggestion || suggestion.status === "ai_unavailable") return false;
  if (!supportsTreeFirstSuggestion(suggestion)) return false;
  return (
    String(suggestion.structure_tree_compare?.status || "") === "changed" ||
    (suggestion.block_role_updates ?? []).length > 0 ||
    (suggestion.caption_bindings ?? []).length > 0 ||
    String(suggestion.verdict ?? "") === "suggest_change"
  );
}

function deriveStructureCompareAction(
  comparePayload: StructureAiReviewPayload["suggestion"] extends infer T
    ? T extends { structure_tree_compare?: infer U }
      ? U
      : undefined
    : undefined,
  suggestion?: StructureAiReviewPayload["suggestion"]
) {
  const compareStatus = String(comparePayload?.status || "unknown").trim();
  const verdict = String(suggestion?.verdict || comparePayload?.status || "").trim();
  const compareMode = String(comparePayload?.compare_mode || "unknown").trim();
  const risk = String(comparePayload?.risk || "unknown").trim();

  if (compareStatus === "same") {
    return {
      action: "建议保留当前结构",
      label: "结构一致：建议忽略复核差异"
    };
  }
  if (compareStatus === "changed") {
    if (verdict === "suggest_change") {
      return {
        action: "建议采用 AI 建议并提交结构决策，再继续规则检查",
        label: `结构变化：${compareMode} / 风险 ${risk}`
      };
    }
    return {
      action: "有结构变化：建议核对差异后决定是否采用",
      label: `结构变化（${compareMode}）`
    };
  }
  if (compareStatus === "source_scope_mismatch") {
    return {
      action: "当前旧树与 AI 树对应的正文范围不一致，请先修正复核范围，再决定是否采用",
      label: "正文范围不一致：不可直接对比"
    };
  }
  if (compareStatus === "blocked") {
    return {
      action: "当前对比被阻断，请先检查输入范围与证据后重试",
      label: "对比被阻断：需人工确认"
    };
  }
  return {
    action: "先运行 AI 复核以生成结构对比建议",
    label: "待生成结构对比"
  };
}

function ReviewContentPreview({
  item,
  review
}: {
  item: StructureReviewItem;
  review?: StructureAiReviewPayload;
}) {
  const task = review?.task;
  const suggestion = review?.suggestion;
  const segments = suggestion?.proposed_segments ?? [];
  const displaySegments = aiAppliedDisplaySegments(segments, task);
  const compare = suggestion?.structure_tree_compare;
  const compareAction = deriveStructureCompareAction(compare, suggestion);
  return (
    <section className="reviewFindingPanel structureProposalPanel reviewContentPreview" aria-label="AI 复核内容预览">
      <div className="sectionHeader">
        <h3>AI diff 详情</h3>
        <span className="issueMeta">{compareAction.label}</span>
      </div>
      <StackedStructureDiffPreview
        currentTitle="当前正文"
        currentLines={detailCurrentParagraphs(item)}
        aiTitle="AI 结果"
        aiLines={detailAiParagraphs(displaySegments, task)}
        emptyCurrentText="当前复核对象没有可展示的正文片段。"
        emptyAiText="AI 尚未返回可展示的正文结果。"
        ariaLabel="结构复核正文差异详情"
      />
    </section>
  );
}

function ReviewRerunNotice({
  onRunReview,
  loading,
}: {
  onRunReview: () => void;
  loading: boolean;
}) {
  return (
    <section className="reviewFindingPanel structureProposalPanel" aria-label="旧版结构复核产物提示">
      <div className="sectionHeader">
        <h3>需要重新运行结构复核</h3>
        <span className="issueMeta">当前 session 仍是旧版结构复核产物</span>
      </div>
      <p>
        这个右侧弹窗现在只支持新的 tree-first 结构复核协议。当前记录缺少共享正文和前后结构树对比信息，
        不再继续兼容旧版展示。请重新运行一次 AI 结构复核，再查看差异。
      </p>
      <div className="actions">
        <LoadingButton
          type="button"
          onClick={onRunReview}
          loading={loading}
          disabled={loading}
          loadingLabel="复核中"
        >
          重新运行AI复核
        </LoadingButton>
      </div>
    </section>
  );
}

function NavigationReviewPreview({
  review,
  item
}: {
  review?: StructureAiReviewPayload;
  item: StructureReviewItem;
}) {
  const task = review?.task;
  const suggestion = review?.suggestion;
  const compare = suggestion?.structure_tree_compare;
  const compareStatus = String(compare?.status || "");
  const scopeMismatch = compareStatus === "source_scope_mismatch";
  const currentLines = detailCurrentParagraphs(item);
  const aiLines = navigationCompareParagraphs(compare);
  const compareAction = deriveStructureCompareAction(compare, suggestion);
  return (
    <section className="reviewFindingPanel structureProposalPanel reviewContentPreview" aria-label="章节导航复核预览">
      <div className="sectionHeader">
        <h3>AI diff 详情</h3>
        <span className="issueMeta">{compareAction.label}</span>
      </div>
      {scopeMismatch ? (
        <div className="structureCompareWarning">
          当前旧树和 AI 树没有完全落在同一段 AI 输入正文范围内，先修正复核范围，再决定是否采用。
        </div>
      ) : null}
      <StackedStructureDiffPreview
        currentTitle="当前正文"
        currentLines={currentLines}
        aiTitle="AI 基线"
        aiLines={aiLines}
        emptyCurrentText="当前复核对象没有可展示的正文片段。"
        emptyAiText="AI 没有返回可展示的对比基线。"
        ariaLabel="章节导航复核正文差异详情"
      />
    </section>
  );
}

function originalReviewText(item: StructureReviewItem) {
  const originalLines = item.evidence?.selected_original_lines;
  if (Array.isArray(originalLines) && originalLines.length > 0) return originalLines.map(formatUnknownValue).join("\n");
  const paragraphs = item.evidence?.selected_paragraph_texts;
  if (Array.isArray(paragraphs) && paragraphs.length > 0) return paragraphs.map(formatUnknownValue).join("\n");
  const selectedText = item.evidence?.selected_text;
  if (typeof selectedText === "string" && selectedText) return selectedText;
  return item.text ?? "";
}

function currentReviewText(item: StructureReviewItem) {
  const selectedText = item.evidence?.selected_text;
  if (typeof selectedText === "string" && selectedText.trim()) return selectedText.trim();
  const paragraphs = item.evidence?.selected_paragraph_texts;
  if (Array.isArray(paragraphs) && paragraphs.length > 0) return paragraphs.map(formatUnknownValue).join("\n").trim();
  return item.text?.trim() ?? "";
}

function currentReviewListItems(item: StructureReviewItem) {
  const listItems = item.evidence?.selected_list_items;
  if (!Array.isArray(listItems)) return [];
  return listItems.map(formatUnknownValue).map((line) => line.trim()).filter(Boolean);
}

function currentReviewListOrdered(item: StructureReviewItem) {
  return item.evidence?.selected_list_ordered !== false;
}

function currentReviewMeta(item: StructureReviewItem) {
  const blockIndex = item.evidence?.selected_block_index ?? item.index ?? "-";
  const role = item.evidence?.selected_block_role ?? item.object_type ?? "structure";
  return `#${String(blockIndex)} · ${String(role)} · 当前解析`;
}

function AiAppliedSegmentBlock({ segment, index, task }: { segment: Record<string, unknown>; index: number; task?: Record<string, unknown> }) {
  const role = String(segment.role ?? "");
  const text = segmentPreviewText(segment, task);
  const headingLevel = previewHeadingLevel(role);
  const meta = segmentBlockMeta(segment, index);
  const lines = segmentPreviewLines(text);
  const listLike = isBodyListSegment(role, lines);
  if (headingLevel) {
    const HeadingTag = `h${headingLevel}` as "h2" | "h3";
    return (
      <section className={`paperMarkdownSection level${headingLevel} aiAppliedSegment`} data-ai-segment-id={String(segment.segment_id ?? index + 1)}>
        <span className="paperBlockMeta">{meta}</span>
        <HeadingTag>{text || formatSegmentTitle(segment, index)}</HeadingTag>
      </section>
    );
  }
  if (listLike) {
    return (
      <div className="paperBlock paperListBlock aiAppliedSegment" data-ai-segment-id={String(segment.segment_id ?? index + 1)}>
        <div className="paperBlockMeta">{meta}</div>
        <div className="aiAppliedSegmentLines">
          {lines.length > 0 ? lines.map((line, lineIndex) => <p key={`${segment.segment_id ?? index}:line:${lineIndex}`}>{line}</p>) : <p>{formatUnknownValue(segment.reason ?? "AI 未返回该片段文本")}</p>}
        </div>
      </div>
    );
  }
  return (
    <div className="paperBlock paperParagraph aiAppliedSegment" data-ai-segment-id={String(segment.segment_id ?? index + 1)}>
      <span className="paperBlockMeta">{meta}</span>
      {lines.length > 1 ? (
        <pre className="reviewOriginalText aiAppliedSegmentText">{text}</pre>
      ) : (
        <p>{text || formatUnknownValue(segment.reason ?? "AI 未返回该片段文本")}</p>
      )}
    </div>
  );
}

function previewHeadingLevel(role: string) {
  const normalized = role.toLowerCase();
  if (normalized.includes("section_heading")) return 2;
  if (normalized.includes("subsection_heading")) return 3;
  if (normalized === "section" || normalized === "heading") return 2;
  if (normalized === "subsection") return 3;
  return null;
}

function segmentPreviewText(segment: Record<string, unknown>, task?: Record<string, unknown>) {
  const direct = segment.text ?? segment.evidence_text ?? segment.title ?? segment.heading;
  if (typeof direct === "string") return direct.trim();
  if (Array.isArray(direct)) return direct.map(formatUnknownValue).join("\n").trim();
  const matched = taskContentSegmentText(task, segment);
  if (matched) return matched;
  return "";
}

function segmentPreviewLines(text: string) {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function isBodyListSegment(role: string, lines: string[]) {
  const normalized = role.toLowerCase();
  if (normalized.includes("body_list_group") || normalized.includes("list")) return true;
  return lines.length > 1 && lines.some((line) => /^（[一二三四五六七八九十\d]+）|^\d+[）)]/.test(line));
}

function aiAppliedDisplaySegments(segments: Array<Record<string, unknown>>, task?: Record<string, unknown>) {
  if (segments.length > 0) return segments;
  return taskContentSegments(task).map((segment) => ({
    ...segment,
    role: segment.marker ? "body_list_group" : "subsection_body",
    owner: segment.owner ?? "ai_review_evidence",
    reason: "AI 复核未返回 proposed_segments，展示本次复核使用的分段证据。"
  }));
}

function taskContentSegmentText(task: Record<string, unknown> | undefined, segment: Record<string, unknown>) {
  const segmentId = String(segment.segment_id ?? "");
  const byId = segmentId ? taskContentSegments(task).find((item) => String(item.segment_id ?? "") === segmentId) : undefined;
  if (byId) return formatUnknownValue(byId.text ?? "").trim();
  const blockStart = Number(segment.block_start ?? segment.block_index);
  const blockEnd = Number(segment.block_end ?? segment.block_start ?? segment.block_index);
  if (!Number.isFinite(blockStart)) return "";
  const lines = taskContentSegments(task)
    .filter((item) => {
      const blockIndex = Number(item.block_index);
      return Number.isFinite(blockIndex) && blockIndex >= blockStart && blockIndex <= (Number.isFinite(blockEnd) ? blockEnd : blockStart);
    })
    .map((item) => formatUnknownValue(item.text ?? "").trim())
    .filter(Boolean);
  return lines.join("\n").trim();
}

function taskContentSegments(task: Record<string, unknown> | undefined) {
  const packet = recordValue(task?.evidence_packet);
  const segments = packet?.content_segments;
  if (!Array.isArray(segments)) return [];
  return segments.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object" && !Array.isArray(item)));
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function numericValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function segmentBlockMeta(segment: Record<string, unknown>, index: number) {
  const start = segment.block_start ?? segment.block_index ?? "-";
  const end = segment.block_end;
  const range = end === undefined || end === start ? `#${String(start)}` : `#${String(start)}-${String(end)}`;
  const role = segment.role ? ` · ${String(segment.role)}` : "";
  const owner = segment.owner ? ` · ${String(segment.owner)}` : "";
  const listLevel = segment.list_level !== undefined ? ` · ${String(segment.list_level)}级列表` : "";
  return `${range}${role}${owner}${listLevel || "" || ` · segment-${index + 1}`}`;
}

function formatSegmentTitle(segment: Record<string, unknown>, index: number) {
  const segmentId = segment.segment_id ? String(segment.segment_id) : `segment-${index + 1}`;
  const role = segment.role ? ` · ${String(segment.role)}` : "";
  return `${segmentId}${role}`;
}

function supportsTreeFirstReview(review: StructureAiReviewPayload | undefined) {
  return supportsTreeFirstSuggestion(review?.suggestion);
}

function supportsTreeFirstSuggestion(suggestion: StructureAiReviewPayload["suggestion"] | undefined) {
  if (!suggestion) return false;
  const reviewKind = String(suggestion.review_kind || "").trim();
  const compare = suggestion.structure_tree_compare;
  const hasBeforeTree = Boolean(readCompareTree(compare?.before?.structure_tree));
  const hasAfterTree = Boolean(readCompareTree(compare?.after?.structure_tree) || readCompareTree(suggestion.structure_tree));
  const hasSharedSource = typeof compare?.shared_source_content?.shared_text === "string";
  return Boolean(reviewKind) && Boolean(compare?.status) && hasBeforeTree && hasAfterTree && hasSharedSource;
}

function readCompareTree(tree: unknown) {
  return unwrapTreeNode(recordValue(tree));
}

function unwrapTreeNode(tree: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!tree) return undefined;
  const unit = recordValue(tree.unit);
  if (unit) return unit;
  return tree;
}
function detailCurrentParagraphs(item: StructureReviewItem): StructurePreviewLine[] {
  const raw = recordValue(item.evidence?.raw);
  const target = recordValue(raw?.target);
  const sourceParagraphs = Array.isArray(target?.source_paragraphs)
    ? target.source_paragraphs.filter((value): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value)))
    : [];
  const lines = sourceParagraphs
    .map((paragraph) => {
      const text = firstNonEmptyText(paragraph.text);
      if (!text) return null;
      const blockIndex = numericValue(paragraph.block_index);
      const role = firstNonEmptyText(paragraph.role, paragraph.kind) || "paragraph";
      return {
        meta: `#${String(blockIndex ?? "-")} · ${role} · 当前解析`,
        text,
      };
    })
    .filter((line): line is StructurePreviewLine => Boolean(line));
  if (lines.length > 0) return lines;
  const fallback = currentReviewText(item);
  return fallback ? [{ meta: currentReviewMeta(item), text: fallback }] : [];
}

function detailAiParagraphs(segments: Array<Record<string, unknown>>, task?: Record<string, unknown>): StructurePreviewLine[] {
  return segments
    .map((segment, index) => {
      const text = segmentPreviewText(segment, task);
      if (!text) return null;
      return {
        meta: segmentBlockMeta(segment, index),
        text,
      };
    })
    .filter((line): line is StructurePreviewLine => Boolean(line));
}

function navigationCompareParagraphs(
  compare:
    | NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"]
    | undefined
): StructurePreviewLine[] {
  const shared = compare?.shared_source_content;
  const sharedRecord = recordValue(shared);
  const paragraphs = Array.isArray(sharedRecord?.paragraphs)
    ? sharedRecord.paragraphs.filter((value): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value)))
    : [];
  const lines = paragraphs
    .map((paragraph) => {
      const text = firstNonEmptyText(paragraph.text);
      if (!text) return null;
      const blockIndex = numericValue(paragraph.block_index);
      const role = firstNonEmptyText(paragraph.role, paragraph.kind) || "paragraph";
      return {
        meta: `#${String(blockIndex ?? "-")} · ${role} · AI 基线`,
        text,
      };
    })
    .filter((line): line is StructurePreviewLine => Boolean(line));
  if (lines.length > 0) return lines;

  const sharedText = typeof shared?.shared_text === "string" ? shared.shared_text.trim() : "";
  if (!sharedText) return [];
  const blockRange = Array.isArray(shared?.block_range) ? shared.block_range : [null, null];
  const paragraphCount = typeof shared?.paragraph_count === "number" ? shared.paragraph_count : 0;
  return [{
    meta: `共享正文 · blocks ${formatBlockRange(blockRange)} · paragraphs ${paragraphCount || "-"}`,
    text: sharedText,
  }];
}

function formatBlockRange(value: unknown) {
  if (!Array.isArray(value) || value.length < 2) return "-";
  const [start, end] = value;
  if (start == null && end == null) return "-";
  return `${String(start ?? "-")}..${String(end ?? "-")}`;
}

function formatUnknownValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(formatUnknownValue).join("；");
  if (value && typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function firstNonEmptyText(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}
