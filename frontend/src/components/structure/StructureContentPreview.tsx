import type { StructureReviewItem } from "../../types/workflow";

export type StructurePreviewLine = {
  meta: string;
  text: string;
};

export function OriginalStructureContentPreview({ item }: { item: StructureReviewItem }) {
  const text = originalReviewText(item);
  return (
    <div className="aiAppliedPreview originalReviewPreview" aria-label="当前被 AI 复核的论文原文">
      <article className="paperMarkdown aiAppliedPaperPreview">
        <div className="paperBlock paperParagraph aiAppliedSegment">
          <span className="paperBlockMeta">{currentReviewMeta(item)}</span>
          <pre className="reviewOriginalText">{text || "当前复核对象没有可展示的论文原文。"}</pre>
        </div>
      </article>
    </div>
  );
}

export function CurrentStructureContentPreview({
  item,
  sourceParagraphs,
  ariaLabel = "当前被 AI 复核的论文内容",
  emptyText = "当前复核对象没有可展示的正文片段，请运行 AI 复核查看建议划分。"
}: {
  item: StructureReviewItem;
  sourceParagraphs?: StructurePreviewLine[];
  ariaLabel?: string;
  emptyText?: string;
}) {
  const overrideLines = sourceParagraphs?.filter((line) => line.text.trim());
  const text = currentReviewText(item);
  const listItems = currentReviewListItems(item);
  const ListTag = currentReviewListOrdered(item) ? "ol" : "ul";
  return (
    <div className="aiAppliedPreview currentReviewPreview" aria-label={ariaLabel}>
      <article className="paperMarkdown aiAppliedPaperPreview">
        {overrideLines && overrideLines.length > 0 ? overrideLines.map((line, index) => (
          <div key={`${item.review_id}:override:${index}`} className="paperBlock paperParagraph aiAppliedSegment">
            <span className="paperBlockMeta">{line.meta}</span>
            <p>{line.text}</p>
          </div>
        )) : listItems.length > 0 ? (
          <div className="paperBlock paperListBlock aiAppliedSegment">
            <div className="paperBlockMeta">{currentReviewMeta(item)}</div>
            <ListTag className="paperList">
              {listItems.map((line, index) => (
                <li key={`${item.review_id}:current-list:${index}`}>{line}</li>
              ))}
            </ListTag>
          </div>
        ) : (
          <div className="paperBlock paperParagraph aiAppliedSegment">
            <span className="paperBlockMeta">{currentReviewMeta(item)}</span>
            <p>{text || emptyText}</p>
          </div>
        )}
      </article>
    </div>
  );
}

export function SourceParagraphPreview({
  lines,
  emptyText,
  ariaLabel = "共享正文基线"
}: {
  lines: StructurePreviewLine[];
  emptyText: string;
  ariaLabel?: string;
}) {
  return (
    <div className="aiAppliedPreview currentReviewPreview" aria-label={ariaLabel}>
      <article className="paperMarkdown aiAppliedPaperPreview">
        {lines.length > 0 ? lines.map((line, index) => (
          <div key={`${ariaLabel}:${index}`} className="paperBlock paperParagraph aiAppliedSegment">
            <span className="paperBlockMeta">{line.meta}</span>
            <p>{line.text}</p>
          </div>
        )) : (
          <div className="paperBlock paperParagraph aiAppliedSegment">
            <span className="paperBlockMeta">未返回正文</span>
            <p>{emptyText}</p>
          </div>
        )}
      </article>
    </div>
  );
}

export function StackedStructureDiffPreview({
  currentTitle,
  currentLines,
  aiTitle,
  aiLines,
  emptyCurrentText,
  emptyAiText,
  ariaLabel = "结构正文差异预览"
}: {
  currentTitle: string;
  currentLines: StructurePreviewLine[];
  aiTitle: string;
  aiLines: StructurePreviewLine[];
  emptyCurrentText: string;
  emptyAiText: string;
  ariaLabel?: string;
}) {
  const rows = alignDiffRows(currentLines, aiLines);
  return (
    <section className="stackedStructureDiff" aria-label={ariaLabel}>
      <DiffPaperPreview
        title={currentTitle}
        rows={rows}
        side="current"
        emptyText={emptyCurrentText}
      />
      <DiffPaperPreview
        title={aiTitle}
        rows={rows}
        side="ai"
        emptyText={emptyAiText}
      />
    </section>
  );
}

export function AiAppliedStructurePreview({
  segments,
  task,
  emptyText = "暂无 AI 复核结果。",
  ariaLabel = "采用 AI 后的局部结构预览"
}: {
  segments: Array<Record<string, unknown>>;
  task?: Record<string, unknown>;
  emptyText?: string;
  ariaLabel?: string;
}) {
  const displaySegments = aiAppliedDisplaySegments(segments, task);
  if (!displaySegments.length) {
    return <EmptyAiReviewResultTable message={emptyText} />;
  }
  return (
    <div className="aiAppliedPreview" aria-label={ariaLabel}>
      <article className="paperMarkdown aiAppliedPaperPreview">
        {displaySegments.map((segment, index) => (
          <AiAppliedSegmentBlock
            key={`${segment.segment_id ?? segment.block_start ?? index}:preview`}
            segment={segment}
            index={index}
            task={task}
          />
        ))}
      </article>
    </div>
  );
}

export function EmptyAiReviewResultTable({ message = "暂无 AI 复核结果。" }: { message?: string }) {
  return (
    <div className="aiAppliedPreview emptyAiReviewTable" aria-label="AI 复核后暂无内容">
      <div className="table">
        <div className="row tableHeader">
          <span>片段</span>
          <span>建议角色</span>
          <span>归属</span>
          <span>说明</span>
        </div>
        <div className="row emptyAiReviewRow">
          <span>-</span>
          <span>-</span>
          <span>-</span>
          <span>{message}</span>
        </div>
      </div>
    </div>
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

function DiffPaperPreview({
  title,
  rows,
  side,
  emptyText
}: {
  title: string;
  rows: DiffAlignedRow[];
  side: "current" | "ai";
  emptyText: string;
}) {
  const hasContent = rows.some((row) => {
    const line = side === "current" ? row.current : row.ai;
    return Boolean(line?.text?.trim());
  });
  return (
    <div className="aiAppliedPreview structureDiffPaperPreview" aria-label={title}>
      <div className="structureDiffPaperHeader">{title}</div>
      <article className="paperMarkdown aiAppliedPaperPreview structureDiffPaperBody">
        {hasContent ? rows.map((row, index) => {
          const line = side === "current" ? row.current : row.ai;
          const otherText = side === "current" ? row.ai?.text ?? "" : row.current?.text ?? "";
          const text = line?.text ?? "";
          const meta = line?.meta ?? "—";
          const changed = text.trim() !== otherText.trim();
          return (
            <PaperStyledDiffEntry
              key={`${title}:${row.key}:${index}`}
              meta={meta}
              text={text}
              otherText={otherText}
              changed={changed}
            />
          );
        }) : (
          <div className="paperBlock paperParagraph aiAppliedSegment structureDiffEntry empty">
            <span className="paperBlockMeta">—</span>
            <p>{emptyText}</p>
          </div>
        )}
      </article>
    </div>
  );
}

function HighlightedDiffText({
  text,
  otherText,
  emptyText
}: {
  text: string;
  otherText: string;
  emptyText: string;
}) {
  if (!text.trim()) {
    return <span>{emptyText}</span>;
  }
  const diff = diffSpan(text, otherText);
  if (!diff.changed) {
    return <span className="structureDiffText">{text}</span>;
  }
  return (
    <span className="structureDiffText">
      {diff.prefix}
      <mark className="structureDiffHighlight">{diff.changedText || text}</mark>
      {diff.suffix}
    </span>
  );
}

function PaperStyledDiffEntry({
  meta,
  text,
  otherText,
  changed,
}: {
  meta: string;
  text: string;
  otherText: string;
  changed: boolean;
}) {
  const role = roleFromMeta(meta);
  const headingLevel = previewHeadingLevel(role);
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const listLike = isBodyListSegment(role, lines);
  const blockClass = `aiAppliedSegment structureDiffEntry${changed ? " changed" : ""}`;

  if (headingLevel) {
    const HeadingTag = `h${headingLevel}` as "h2" | "h3";
    return (
      <section className={`paperMarkdownSection level${headingLevel} ${blockClass}`}>
        <span className="paperBlockMeta">{meta}</span>
        <HeadingTag>
          <HighlightedDiffText text={text} otherText={otherText} emptyText="—" />
        </HeadingTag>
      </section>
    );
  }

  if (listLike) {
    const ordered = !lines.some((line) => /^[•-]/.test(line));
    const ListTag = ordered ? "ol" : "ul";
    return (
      <div className={`paperBlock paperListBlock ${blockClass}`}>
        <div className="paperBlockMeta">{meta}</div>
        <ListTag className="paperList">
          {lines.length > 0 ? lines.map((line, index) => (
            <li key={`${meta}:${index}`}>
              <HighlightedDiffText text={line} otherText={otherTextLine(otherText, index)} emptyText="—" />
            </li>
          )) : <li>—</li>}
        </ListTag>
      </div>
    );
  }

  return (
    <div className={`paperBlock paperParagraph ${blockClass}`}>
      <span className="paperBlockMeta">{meta}</span>
      {lines.length > 1 ? (
        <pre className="reviewOriginalText aiAppliedSegmentText">
          <HighlightedDiffText text={text} otherText={otherText} emptyText="—" />
        </pre>
      ) : (
        <p>
          <HighlightedDiffText text={text} otherText={otherText} emptyText="—" />
        </p>
      )}
    </div>
  );
}

function roleFromMeta(meta: string) {
  const parts = meta.split("·").map((part) => part.trim()).filter(Boolean);
  return parts[1] || "";
}

function otherTextLine(otherText: string, index: number) {
  return otherText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)[index] || "";
}

type DiffAlignedRow = {
  key: string;
  current?: StructurePreviewLine;
  ai?: StructurePreviewLine;
};

function alignDiffRows(currentLines: StructurePreviewLine[], aiLines: StructurePreviewLine[]): DiffAlignedRow[] {
  const currentByKey = new Map<string, StructurePreviewLine>();
  const aiByKey = new Map<string, StructurePreviewLine>();
  const orderedKeys: string[] = [];
  const seen = new Set<string>();

  const register = (
    target: Map<string, StructurePreviewLine>,
    line: StructurePreviewLine,
    index: number,
    side: "current" | "ai"
  ) => {
    const baseKey = structurePreviewAlignmentKey(line, index);
    let key = baseKey;
    let suffix = 1;
    while (target.has(key)) {
      key = `${baseKey}:${side}:${suffix}`;
      suffix += 1;
    }
    target.set(key, line);
    if (!seen.has(key)) {
      seen.add(key);
      orderedKeys.push(key);
    }
  };

  currentLines.forEach((line, index) => register(currentByKey, line, index, "current"));
  aiLines.forEach((line, index) => register(aiByKey, line, index, "ai"));

  if (!orderedKeys.length) {
    orderedKeys.push("empty");
  }

  return orderedKeys.map((key) => ({
    key,
    current: currentByKey.get(key),
    ai: aiByKey.get(key),
  }));
}

function structurePreviewAlignmentKey(line: StructurePreviewLine, index: number) {
  const blockMatch = /#(\d+)/.exec(line.meta);
  if (blockMatch) return `block:${blockMatch[1]}`;
  const rangeMatch = /blocks?\s+(\d+\.\.\d+)/i.exec(line.meta);
  if (rangeMatch) return `range:${rangeMatch[1]}`;
  const metaPrefix = line.meta.split("·")[0]?.trim();
  if (metaPrefix) return `meta:${metaPrefix}`;
  const textPrefix = line.text.trim().slice(0, 40);
  if (textPrefix) return `text:${textPrefix}`;
  return `row:${index}`;
}

function diffSpan(text: string, otherText: string) {
  if (text === otherText) {
    return { changed: false, prefix: text, changedText: "", suffix: "" };
  }
  const a = text ?? "";
  const b = otherText ?? "";
  let prefix = 0;
  const maxPrefix = Math.min(a.length, b.length);
  while (prefix < maxPrefix && a[prefix] === b[prefix]) prefix += 1;

  let suffix = 0;
  const maxSuffix = Math.min(a.length - prefix, b.length - prefix);
  while (
    suffix < maxSuffix
    && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  return {
    changed: true,
    prefix: a.slice(0, prefix),
    changedText: a.slice(prefix, a.length - suffix),
    suffix: a.slice(a.length - suffix),
  };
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

function aiAppliedDisplaySegments(
  segments: Array<Record<string, unknown>>,
  task?: Record<string, unknown>
): Array<Record<string, unknown>> {
  if (segments.length > 0) return segments;
  return taskContentSegments(task).map<Record<string, unknown>>((segment) => ({
    ...segment,
    role: segment.marker ? "body_list_group" : "subsection_body",
    owner: segment.owner ?? "ai_review_evidence",
    reason: "AI 复核未返回 proposed_segments，展示本次复核使用的分段证据"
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

function formatUnknownValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(formatUnknownValue).join("；");
  if (value && typeof value === "object") return JSON.stringify(value);
  return String(value);
}
