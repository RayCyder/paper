import type {
  PaperContentItem,
  PaperStructureNode,
  StructureConfirmationPayload,
  StructureDecision,
  StructureAiReviewPayload,
  StructurePayload,
  StructureReviewItem,
  UserMarkDraft
} from "../types/workflow";

export type PaperListBlock = {
  ordered: boolean;
  items: string[];
};

export function buildStructureMarkDraft(item: StructureReviewItem): UserMarkDraft {
  const label = item.object_type || item.path;
  return {
    surface: "structure_view",
    target: {
      review_id: item.review_id,
      source: item.source,
      path: item.path,
      index: item.index,
      object_type: item.object_type,
      confidence: item.confidence,
      needs_review: item.needs_review,
      rule_guess: item.rule_guess
    },
    issueType: `结构复核：${label}`,
    description: `${label} 需要人工确认结构解析是否正确。`,
    expected: "结构对象应有明确类型、章节归属、文本边界和可复跑的解析证据。",
    actual: item.reason || "解析器输出低置信度、待复核或 rule_guess 证据，需要用户补充判断。",
    evidence: {
      source: "structure_review",
      text: item.text,
      reason: item.reason,
      confidence: item.confidence,
      needs_review: item.needs_review,
      rule_guess: item.rule_guess,
      raw: item.evidence
    }
  };
}

export function buildStructureDecision(
  item: StructureReviewItem,
  reviewStatus: StructureDecision["review_status"]
): StructureDecision {
  return {
    target: {
      review_id: item.review_id,
      source: item.source,
      path: item.path,
      object_type: item.object_type,
      confidence: item.confidence
    },
    action: reviewStatus === "accepted" ? "accept" : "request_revision",
    review_status: reviewStatus,
    confidence: reviewStatus === "accepted" ? 1 : 0.4,
    notes: reviewStatus === "accepted" ? "结构项已人工接受" : "结构项需要退修或补充规则"
  };
}

export function buildPaperStructureTree(structure: StructurePayload | null): PaperStructureNode[] {
  if (!structure) return [];
  const contentItems = extractContentItems(structure.content_map);
  const chapterMap = structure.chapter_map;
  const roots: PaperStructureNode[] = [];

  for (const [index, value] of arrayValue(chapterMap.front_matter).entries()) {
    if (!isRecord(value)) continue;
    roots.push(buildStructureNode(value, `front_matter[${index}]`, "front_matter", 0, "前置"));
  }

  for (const [chapterIndex, chapterValue] of arrayValue(chapterMap.chapters).entries()) {
    if (!isRecord(chapterValue)) continue;
    const chapter = buildStructureNode(chapterValue, `chapters[${chapterIndex}]`, "chapter", 0, "章");
    chapter.children = arrayValue(chapterValue.sections).flatMap((sectionValue, sectionIndex) => {
      if (!isRecord(sectionValue)) return [];
      const section = buildStructureNode(
        sectionValue,
        `chapters[${chapterIndex}].sections[${sectionIndex}]`,
        "section",
        1,
        "节"
      );
      section.children = arrayValue(sectionValue.subsections).flatMap((subsectionValue, subsectionIndex) => {
        if (!isRecord(subsectionValue)) return [];
        return [
          buildStructureNode(
            subsectionValue,
            `chapters[${chapterIndex}].sections[${sectionIndex}].subsections[${subsectionIndex}]`,
            "subsection",
            2,
            "小节"
          )
        ];
      });
      return [section];
    });
    roots.push(chapter);
  }

  for (const [index, value] of arrayValue(chapterMap.back_matter).entries()) {
    if (!isRecord(value)) continue;
    roots.push(buildBackMatterStructureNode(value, index));
  }

  for (const node of roots) {
    attachContentItems(node, contentItems);
  }
  return roots;
}

export function buildChapterMapReviewTree(structure: StructurePayload | null): PaperStructureNode[] {
  if (!structure) return [];
  return buildPaperStructureTree({
    ...structure,
    content_map: { ...(structure.content_map ?? {}), items: [] }
  });
}

export function applyStructureReviewSuggestionToStructure(
  structure: StructurePayload | null,
  item: StructureReviewItem,
  review: StructureAiReviewPayload | undefined
): StructurePayload | null {
  const suggestion = review?.suggestion;
  if (!structure || !suggestion) return structure;
  const proposedSegments = reviewProposedSegments(review);
  const blockRoleUpdates = Array.isArray(suggestion.block_role_updates) ? suggestion.block_role_updates : [];
  if (!proposedSegments.length && !blockRoleUpdates.length) return structure;

  const cloned = cloneStructurePayload(structure);
  const contentMap = cloned.content_map;
  const items = Array.isArray(contentMap.items) ? contentMap.items : [];
  const proposedByStart = groupProposedSegmentsByStartBlock(proposedSegments);
  const replacedBlocks = proposedSegmentBlockSet(proposedSegments);
  const roleUpdates = new Map(
    blockRoleUpdates
      .map((update) => [numericValue(update.block_index), update])
      .filter((entry): entry is [number, Record<string, unknown>] => entry[0] !== undefined)
  );

  const nextItems: Record<string, unknown>[] = [];
  for (const original of items) {
    if (!isRecord(original)) {
      nextItems.push(original as Record<string, unknown>);
      continue;
    }
    const blockIndex = numericValue(original.block_index);
    const proposedForBlock = blockIndex === undefined ? [] : proposedByStart.get(blockIndex) ?? [];
    if (proposedForBlock.length > 0) {
      proposedForBlock.forEach((segment, index) => {
        const synthetic = contentItemFromProposedSegment(original, segment, index, item.review_id);
        const updateBlock = numericValue(segment.block_start) ?? blockIndex;
        applyRoleUpdate(synthetic, updateBlock === undefined ? undefined : roleUpdates.get(updateBlock));
        nextItems.push(synthetic);
      });
      continue;
    }
    if (blockIndex !== undefined && replacedBlocks.has(blockIndex)) {
      continue;
    }
    const updated = { ...original };
    applyRoleUpdate(updated, blockIndex === undefined ? undefined : roleUpdates.get(blockIndex));
    nextItems.push(updated);
  }

  contentMap.items = nextItems;
  const proposedRange = proposedSegmentRange(proposedSegments);
  const chapterMapUpdated = applyChapterMapReviewRange(cloned.chapter_map, item, proposedRange);
  cloned.session = {
    ...cloned.session,
    structure_display_override: {
      source: "structure_ai_review",
      review_id: item.review_id,
      applied_at: new Date().toISOString(),
      proposed_segment_count: proposedSegments.length,
      proposed_segment_source: proposedSegments.some((segment) => segment.ai_review_evidence_fallback === true)
        ? "task_content_segments"
        : "suggestion_proposed_segments",
      block_role_update_count: blockRoleUpdates.length,
      chapter_map_updated: chapterMapUpdated,
      applied_block_start: proposedRange?.start,
      applied_block_end: proposedRange?.end
    }
  };
  return cloned;
}

function reviewProposedSegments(review: StructureAiReviewPayload | undefined) {
  const suggestionSegments = Array.isArray(review?.suggestion?.proposed_segments)
    ? review.suggestion.proposed_segments
    : [];
  if (suggestionSegments.length > 0) {
    return suggestionSegments.map((segment) => withTaskSegmentText(segment, review?.task));
  }
  if (Array.isArray(review?.suggestion?.split_points) && review.suggestion.split_points.length > 0) {
    return [];
  }
  return taskContentSegments(review?.task).map((segment, index) => {
    const text = firstText(segment.text, segment.evidence_text, segment.normalized_text);
    const blockIndex = numericValue(segment.block_index);
    return {
      ...segment,
      segment_id: firstText(segment.segment_id) || `task-content-segment-${index + 1}`,
      block_start: numericValue(segment.block_start) ?? blockIndex,
      block_end: numericValue(segment.block_end) ?? numericValue(segment.block_start) ?? blockIndex,
      role: segment.marker ? "body_list_group" : firstText(segment.role, segment.owner) || "subsection_body",
      owner: firstText(segment.owner) || "ai_review_evidence",
      text,
      full_text: text,
      normalized_text: text,
      paragraph_texts: paragraphTextsFromTaskSegment(segment, text),
      ai_review_evidence_fallback: true,
      reason: "AI 复核未返回 proposed_segments，采用本次复核证据分段写回论文内容展示。"
    };
  });
}

function withTaskSegmentText(segment: Record<string, unknown>, task: Record<string, unknown> | undefined) {
  const text = firstText(segment.text, segment.evidence_text, segment.normalized_text, taskContentSegmentText(task, segment));
  if (!text) return segment;
  return {
    ...segment,
    text,
    full_text: firstText(segment.full_text) || text,
    normalized_text: firstText(segment.normalized_text) || text,
    paragraph_texts: paragraphTextsFromSegment(segment, text)
  };
}

function taskContentSegmentText(task: Record<string, unknown> | undefined, segment: Record<string, unknown>) {
  const segmentId = String(segment.segment_id ?? "");
  const byId = segmentId ? taskContentSegments(task).find((item) => String(item.segment_id ?? "") === segmentId) : undefined;
  if (byId) return firstText(byId.text, byId.evidence_text, byId.normalized_text);
  const blockStart = numericValue(segment.block_start ?? segment.block_index);
  const blockEnd = numericValue(segment.block_end ?? segment.block_start ?? segment.block_index) ?? blockStart;
  if (blockStart === undefined) return "";
  return taskContentSegments(task)
    .filter((entry) => {
      const blockIndex = numericValue(entry.block_index);
      return blockIndex !== undefined && blockIndex >= blockStart && blockIndex <= (blockEnd ?? blockStart);
    })
    .map((entry) => firstText(entry.text, entry.evidence_text, entry.normalized_text))
    .filter(Boolean)
    .join("\n")
    .trim();
}

function taskContentSegments(task: Record<string, unknown> | undefined) {
  const packet = isRecord(task?.evidence_packet) ? task.evidence_packet : undefined;
  return arrayValue(packet?.content_segments).filter(isRecord);
}

function paragraphTextsFromTaskSegment(segment: Record<string, unknown>, fallbackText: string) {
  const explicit = arrayValue(segment.paragraph_texts)
    .map((line) => (typeof line === "string" ? line.trim() : ""))
    .filter(Boolean);
  if (explicit.length) return explicit;
  const marker = firstText(segment.marker);
  const text = fallbackText.trim();
  if (!text) return [];
  if (marker && !text.startsWith(marker)) return [`${marker}${text}`];
  return text.includes("\n") ? text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) : [text];
}

function buildBackMatterStructureNode(value: Record<string, unknown>, index: number): PaperStructureNode {
  const role = firstText(value.role);
  if (role === "references") {
    return buildStructureNode(value, `back_matter[${index}]`, "references", 0, "后置");
  }
  if (role === "acknowledgements") {
    return buildStructureNode(value, `back_matter[${index}]`, "acknowledgements", 0, "后置");
  }
  return buildStructureNode(value, `back_matter[${index}]`, "back_matter", 0, "后置");
}

function buildStructureNode(
  value: Record<string, unknown>,
  path: string,
  kind: PaperStructureNode["kind"],
  level: number,
  labelPrefix: string
): PaperStructureNode {
  const number = firstText(value.number);
  const role = firstText(value.role);
  const title = firstText(value.title, value.text, value.name, role);
  const roleLabel = displayRoleLabel(role);
  const label = structureNodeLabel(kind, labelPrefix, number, roleLabel);
  return {
    node_id: `chapter_map:${path}`,
    source: "chapter_map",
    path,
    level,
    label,
    title,
    start_block: numericValue(value.start_block),
    end_block: numericValue(value.end_block),
    title_block: numericValue(value.title_block),
    kind,
    content_item_refs: arrayValue(value.content_item_refs).map((item) => String(item)).filter(Boolean),
    children: [],
    items: []
  };
}

function structureNodeLabel(kind: PaperStructureNode["kind"], labelPrefix: string, number: string, roleLabel: string) {
  if (!number) return roleLabel || labelPrefix;
  if (kind === "chapter") return `第${number}章`;
  if (kind === "section" || kind === "subsection") return number;
  return `${labelPrefix} ${number}`;
}

function attachContentItems(node: PaperStructureNode, contentItems: PaperContentItem[]) {
  if (node.content_item_refs?.length) {
    const refs = new Set(node.content_item_refs);
    node.items = contentItems.filter((item) => refs.has(item.path));
    for (const child of node.children) {
      attachContentItems(child, contentItems);
    }
    return;
  }
  if (node.kind === "references" || node.kind === "acknowledgements") {
    node.items = contentItems.filter((item) => item.owner === node.kind && item.role !== "blank");
    return;
  }
  const childRanges = node.children.map((child) => ({
    start: child.start_block,
    end: child.end_block
  }));
  node.items = contentItems.filter((item) => {
    if (!isBlockInRange(item.block_index, node.start_block, node.end_block)) return false;
    return !childRanges.some((range) => isBlockInRange(item.block_index, range.start, range.end));
  });
  for (const child of node.children) {
    attachContentItems(child, contentItems);
  }
}

function extractContentItems(contentMap: Record<string, unknown>): PaperContentItem[] {
  return arrayValue(contentMap.items)
    .flatMap((value, index) => {
      if (!isRecord(value)) return [];
      return [
        {
          block_index: numericValue(value.block_index),
          kind: firstText(value.kind),
          role: firstText(value.role),
          owner: firstText(value.owner),
          text: fullStructureText(value),
          paragraphTexts: paragraphTextsFromContentItem(value),
          needs_review: value.needs_review === true,
          confidence: numericValue(value.confidence),
          path: `items[${index}]`,
          raw: value
        }
      ];
    })
    .sort((left, right) => (left.block_index ?? 0) - (right.block_index ?? 0));
}

function isBlockInRange(blockIndex: number | undefined, start: number | undefined, end: number | undefined) {
  if (blockIndex === undefined || start === undefined || end === undefined) return false;
  return blockIndex >= start && blockIndex <= end;
}

export function countNodeItems(node: PaperStructureNode): number {
  return node.items.length + node.children.reduce((sum, child) => sum + countNodeItems(child), 0);
}

export function structureNodeToReviewItem(node: PaperStructureNode): StructureReviewItem {
  return {
    review_id: node.node_id,
    source: "chapter_map",
    path: node.path,
    index: node.title_block ?? node.start_block,
    object_type: node.kind,
    confidence: undefined,
    needs_review: false,
    reason: "用户确认论文分隔点标题与内容范围。",
    text: `${node.label} ${node.title}`.trim(),
    evidence: {
      source: "paper_structure_tree",
      title_block: node.title_block,
      start_block: node.start_block,
      end_block: node.end_block,
      item_count: countNodeItems(node),
      edit_extension: {
        can_edit_boundary_later: true,
        fields: ["title_block", "start_block", "end_block", "kind", "title"]
      }
    }
  };
}

export function canAiReviewStructureNode(node: PaperStructureNode): boolean {
  return (
    node.kind === "chapter" ||
    node.kind === "section" ||
    node.kind === "subsection" ||
    node.kind === "back_matter" ||
    node.kind === "references" ||
    node.kind === "acknowledgements"
  );
}

export function canAiReviewStructureTargetType(targetType: string | undefined): boolean {
  return [
    "chapter",
    "section",
    "subsection",
    "back_matter",
    "references",
    "acknowledgements",
    "table",
    "figure",
    "image",
    "abstract_zh"
  ].includes(String(targetType ?? ""));
}

export function canAiReviewStructureItem(item: StructureReviewItem): boolean {
  return canAiReviewStructureTargetType(item.object_type);
}

export function extractChapterStructureGateItems(structure: StructurePayload | null): StructureReviewItem[] {
  if (!structure) return [];
  const gate = structure.chapter_structure_phase?.gate;
  const issues = Array.isArray(gate?.issues) ? gate.issues : [];
  const treeByPath = new Map<string, PaperStructureNode>();
  for (const node of buildPaperStructureTree(structure)) {
    collectTreeNodes(node, treeByPath);
  }
  const items = issues.flatMap((issue, index) => {
    if (!isRecord(issue)) return [];
    const raw = isRecord(issue.raw) ? issue.raw : {};
    const target = isRecord(raw.target) ? raw.target : {};
    const path = firstText(target.path);
    const source = firstText(target.source) === "content_map" ? "content_map" : "chapter_map";
    if (!path) return [];
    const node = treeByPath.get(path);
    return [
      {
        review_id: firstText(target.review_id, issue.issue_id) || `${source}:${path}`,
        source,
        path,
        index: numericValue(node?.title_block ?? node?.start_block),
        object_type: firstText(target.target_type, node?.kind),
        confidence: undefined,
        needs_review: true,
        reason: firstText(issue.message, raw.message, raw.reason) || "章节结构 AI 复核要求人工确认。",
        text: [node?.label, node?.title].filter(Boolean).join(" ").trim() || path,
        evidence: {
          issue_id: firstText(issue.issue_id) || `structure-issue-${index + 1}`,
          issue_type: firstText(raw.issue_type, issue.issue_type),
          risk: firstText(raw.risk, issue.risk),
          title_block: node?.title_block,
          start_block: node?.start_block,
          end_block: node?.end_block,
          raw: issue
        }
      } satisfies StructureReviewItem
    ];
  });
  return dedupeReviewItems(items);
}

export function extractStructureReviewItems(structure: StructurePayload | null): StructureReviewItem[] {
  if (!structure) return [];
  const direct = directStructureConfirmation(structure.structure_confirmation);
  const nested = nestedStructureConfirmation(structure.structure_confirmation);
  const directItems = Array.isArray(direct?.review_items) ? direct.review_items : undefined;
  const nestedItems = Array.isArray(nested?.review_items) ? nested.review_items : undefined;
  const serviceItems = directItems ?? nestedItems;
  if (serviceItems?.length) return serviceItems.map(normalizeServiceReviewItem);
  const items: StructureReviewItem[] = [];
  collectReviewItems(structure.content_map, "content_map", "content_map", items);
  collectReviewItems(structure.chapter_map, "chapter_map", "chapter_map", items);
  return dedupeReviewItems(items);
}

function directStructureConfirmation(value: StructurePayload["structure_confirmation"]): StructureConfirmationPayload | undefined {
  if (value && "gate_status" in value) return value;
  return undefined;
}

function nestedStructureConfirmation(value: StructurePayload["structure_confirmation"]): StructureConfirmationPayload | undefined {
  if (value && "result" in value) return value.result;
  return undefined;
}

export function allStructureConfirmableItems(structure: StructurePayload | null): StructureReviewItem[] {
  const reviewItems = extractStructureReviewItems(structure);
  const treeItems: StructureReviewItem[] = [];
  for (const node of buildPaperStructureTree(structure)) {
    collectStructureTreeReviewItems(node, treeItems);
  }
  return dedupeReviewItems([...reviewItems, ...treeItems]);
}

function collectStructureTreeReviewItems(node: PaperStructureNode, items: StructureReviewItem[]) {
  items.push(structureNodeToReviewItem(node));
  for (const child of node.children) {
    collectStructureTreeReviewItems(child, items);
  }
}

function collectTreeNodes(node: PaperStructureNode, items: Map<string, PaperStructureNode>) {
  items.set(node.path, node);
  for (const child of node.children) {
    collectTreeNodes(child, items);
  }
}

function cloneStructurePayload(structure: StructurePayload): StructurePayload {
  return JSON.parse(JSON.stringify(structure)) as StructurePayload;
}

function groupProposedSegmentsByStartBlock(segments: Record<string, unknown>[]) {
  const grouped = new Map<number, Record<string, unknown>[]>();
  for (const segment of segments) {
    const start = numericValue(segment.block_start ?? segment.block_index);
    if (start === undefined) continue;
    const items = grouped.get(start) ?? [];
    items.push(segment);
    grouped.set(start, items);
  }
  return grouped;
}

function proposedSegmentBlockSet(segments: Record<string, unknown>[]) {
  const blocks = new Set<number>();
  for (const segment of segments) {
    const start = numericValue(segment.block_start ?? segment.block_index);
    const end = numericValue(segment.block_end ?? segment.block_start ?? segment.block_index);
    if (start === undefined || end === undefined) continue;
    for (let block = Math.min(start, end); block <= Math.max(start, end); block += 1) {
      blocks.add(block);
    }
  }
  return blocks;
}

function proposedSegmentRange(segments: Record<string, unknown>[]) {
  let start: number | undefined;
  let end: number | undefined;
  for (const segment of segments) {
    const segmentStart = numericValue(segment.block_start ?? segment.block_index);
    const segmentEnd = numericValue(segment.block_end ?? segment.block_start ?? segment.block_index);
    if (segmentStart === undefined || segmentEnd === undefined) continue;
    const low = Math.min(segmentStart, segmentEnd);
    const high = Math.max(segmentStart, segmentEnd);
    start = start === undefined ? low : Math.min(start, low);
    end = end === undefined ? high : Math.max(end, high);
  }
  return start === undefined || end === undefined ? null : { start, end };
}

function applyChapterMapReviewRange(
  chapterMap: Record<string, unknown>,
  item: StructureReviewItem,
  range: { start: number; end: number } | null
) {
  if (!range || item.source !== "chapter_map") return false;
  const target = resolveChapterMapRecord(chapterMap, item.path);
  if (!target) return false;
  target.start_block = range.start;
  target.end_block = range.end;
  const titleBlock = numericValue(item.evidence?.title_block ?? target.title_block);
  if (titleBlock !== undefined) {
    target.title_block = titleBlock;
  }
  for (const ancestor of resolveChapterMapAncestorRecords(chapterMap, item.path)) {
    const currentStart = numericValue(ancestor.start_block);
    const currentEnd = numericValue(ancestor.end_block);
    ancestor.start_block = currentStart === undefined ? range.start : Math.min(currentStart, range.start);
    ancestor.end_block = currentEnd === undefined ? range.end : Math.max(currentEnd, range.end);
  }
  return true;
}

function resolveChapterMapAncestorRecords(root: Record<string, unknown>, path: string) {
  const parts = path.split(".");
  const ancestors: Record<string, unknown>[] = [];
  for (let index = 1; index < parts.length; index += 1) {
    const ancestor = resolveChapterMapRecord(root, parts.slice(0, index).join("."));
    if (ancestor) ancestors.push(ancestor);
  }
  return ancestors;
}

function resolveChapterMapRecord(root: Record<string, unknown>, path: string): Record<string, unknown> | null {
  let current: unknown = root;
  for (const part of path.split(".")) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\[(\d+)\]$/.exec(part);
    if (!match || !isRecord(current)) return null;
    const collection = current[match[1]];
    if (!Array.isArray(collection)) return null;
    current = collection[Number(match[2])];
  }
  return isRecord(current) ? current : null;
}

function contentItemFromProposedSegment(
  original: Record<string, unknown>,
  segment: Record<string, unknown>,
  index: number,
  reviewId: string
) {
  const blockIndex = numericValue(segment.block_start ?? segment.block_index) ?? numericValue(original.block_index);
  const role = firstText(segment.role, original.role);
  const text = firstText(segment.text, segment.evidence_text, segment.reason, original.text, original.full_text, original.normalized_text);
  return {
    ...original,
    block_index: blockIndex,
    role,
    kind: firstText(segment.kind, original.kind, original.type) || "paragraph",
    owner: firstText(segment.owner, original.owner),
    text,
    full_text: text,
    normalized_text: text,
    paragraph_texts: paragraphTextsFromSegment(segment, text),
    confidence: numericValue(segment.confidence) ?? numericValue(original.confidence) ?? 0.99,
    ai_review_display_override: true,
    ai_review_id: reviewId,
    ai_segment_id: firstText(segment.segment_id) || `${reviewId}:segment:${index + 1}`,
    ai_segment_reason: firstText(segment.reason)
  };
}

function paragraphTextsFromSegment(segment: Record<string, unknown>, fallbackText: string) {
  const explicit = arrayValue(segment.paragraph_texts)
    .map((line) => (typeof line === "string" ? line.trim() : ""))
    .filter(Boolean);
  if (explicit.length) return explicit;
  if (fallbackText.includes("\n")) return fallbackText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return [fallbackText].filter(Boolean);
}

function applyRoleUpdate(item: Record<string, unknown>, update: Record<string, unknown> | undefined) {
  if (!update) return;
  const suggestedRole = firstText(update.suggested_role, update.role);
  if (suggestedRole) item.role = suggestedRole;
  const suggestedKind = firstText(update.suggested_kind, update.kind);
  if (suggestedKind) item.kind = suggestedKind;
  const owner = firstText(update.owner, update.suggested_owner);
  if (owner) item.owner = owner;
  item.ai_role_update_reason = firstText(update.reason);
}

function normalizeServiceReviewItem(item: StructureReviewItem): StructureReviewItem {
  return {
    ...item,
    review_id: String(item.review_id),
    source: item.source === "chapter_map" ? "chapter_map" : "content_map",
    path: String(item.path ?? ""),
    evidence: item.evidence ?? {}
  };
}

function collectReviewItems(
  value: unknown,
  source: StructureReviewItem["source"],
  path: string,
  items: StructureReviewItem[]
) {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => collectReviewItems(entry, source, path ? `${path}[${index}]` : `[${index}]`, items));
    return;
  }
  if (!isRecord(value)) return;

  const confidence = numericValue(value.confidence);
  const needsReview = value.needs_review === true || value.needsReview === true;
  const ruleGuess = value.rule_guess ?? value.ruleGuess;
  const reason = firstText(value.review_reason, value.reason, value.note, value.issue, value.status_reason);
  const shouldShow =
    needsReview ||
    confidence !== undefined && confidence < 0.82 ||
    ruleGuess !== undefined ||
    Boolean(reason && /review|复核|uncertain|ambiguous|low/i.test(reason));

  if (shouldShow && path !== source) {
    items.push({
      review_id: `${source}:${path}`,
      source,
      path,
      index: numericValue(value.index) ?? numericValue(value.block_index) ?? numericValue(value.paragraph_index),
      object_type: firstText(value.type, value.kind, value.block_type, value.content_type, value.role, value.node_type),
      confidence,
      needs_review: needsReview,
      rule_guess: ruleGuess,
      reason,
      text: summarizeStructureText(value),
      evidence: compactEvidence(value)
    });
  }

  for (const [key, child] of Object.entries(value)) {
    if (key === "raw_xml" || key === "xml") continue;
    if (Array.isArray(child) || isRecord(child)) {
      collectReviewItems(child, source, `${path}.${key}`, items);
    }
  }
}

function dedupeReviewItems(items: StructureReviewItem[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.source}:${item.path}:${item.text ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function compactEvidence(value: Record<string, unknown>) {
  const evidence: Record<string, unknown> = {};
  for (const key of [
    "id",
    "index",
    "block_index",
    "paragraph_index",
    "type",
    "kind",
    "block_type",
    "content_type",
    "role",
    "node_type",
    "confidence",
    "needs_review",
    "rule_guess",
    "review_reason",
    "chapter_id",
    "parent_id",
    "heading_level"
  ]) {
    if (value[key] !== undefined) evidence[key] = value[key];
  }
  const text = summarizeStructureText(value);
  if (text) evidence.text = text;
  return evidence;
}

export function summarizeStructureText(value: Record<string, unknown>) {
  const text = firstText(value.text, value.normalized_text, value.title, value.caption, value.heading, value.name);
  if (!text) return "";
  return text.length > 160 ? `${text.slice(0, 157)}...` : text;
}

export function formatStructureHeading(node: PaperStructureNode) {
  const label = node.label.trim();
  const title = node.title.trim();
  if (!label && !title) return "未命名分隔点";
  if (!title || title === label) return label || title;
  if (normalizeHeadingText(title) === normalizeHeadingText(label)) return label;
  return `${label} ${title}`;
}

function normalizeHeadingText(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function displayRoleLabel(role: string) {
  const labels: Record<string, string> = {
    cover: "封面",
    originality_commitment: "独创性承诺",
    copyright_authorization: "版权使用授权书",
    abstract_zh: "中文摘要",
    abstract_en: "英文摘要",
    toc: "目录",
    references: "参考文献",
    acknowledgements: "致谢",
    appendix: "附录"
  };
  return labels[role] ?? role;
}

export function fullStructureText(value: Record<string, unknown>) {
  return firstText(value.text, value.normalized_text, value.title, value.caption, value.heading, value.name);
}

function isTocLikeContent(item: PaperContentItem) {
  const role = String(item.role ?? "").toLowerCase();
  const kind = String(item.kind ?? "").toLowerCase();
  const evidence = firstText(item.raw.evidence).toLowerCase();
  return role === "toc" || role === "toc_entries" || kind === "toc" || evidence.includes("region_hint=toc");
}

export function tocLinesFromContentItem(item: PaperContentItem) {
  if (!isTocLikeContent(item)) return [];
  const explicitLines = item.paragraphTexts.length > 1 ? item.paragraphTexts : [];
  const sourceLines = explicitLines.length ? explicitLines : splitCompressedTocText(item.text || fullStructureText(item.raw));
  return sourceLines.map((line) => normalizeTocLine(line)).filter(Boolean);
}

function splitCompressedTocText(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.includes("\n")) return trimmed.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const normalized = trimmed.replace(/\s+/g, " ");
  return insertTocSectionBreaks(normalized
    .replace(/^(目\s*录|目录)\s*/, "$1\n")
    .replace(/(?=第[一二三四五六七八九十\d]+章\s*)/g, "\n")
    .replace(/(?=参考文献|致谢|附录)/g, "\n"))
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function insertTocSectionBreaks(text: string) {
  let output = "";
  for (let index = 0; index < text.length; index += 1) {
    const previous = text[index - 1] ?? "";
    const current = text[index];
    const rest = text.slice(index);
    const isSectionStart = /^[1-9](?:\.\d+){1,3}(?=\s|[\u4e00-\u9fa5A-Za-z])/.test(rest);
    if (isSectionStart && previous !== "." && output && !output.endsWith("\n")) {
      output += "\n";
    }
    output += current;
  }
  return output;
}

function normalizeTocLine(line: string) {
  return line.replace(/^目\s*录$/, "目录").trim();
}

export function isTocTitleLine(line: string) {
  return /^目\s*录$|^目录$/.test(line.trim());
}

function paragraphTextsFromContentItem(value: Record<string, unknown>) {
  const paragraphTexts = arrayValue(value.paragraph_texts)
    .map((line) => (typeof line === "string" ? line.trim() : ""))
    .filter(Boolean);
  if (paragraphTexts.length) return paragraphTexts;
  const text = fullStructureText(value);
  if (!text.includes("\n")) return [];
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

export function listBlockFromContentItem(item: PaperContentItem): PaperListBlock | null {
  const lines = listCandidateLines(item);
  if (lines.length < 2) return null;
  const explicitKind = firstText(item.raw.body_list_group_kind).toLowerCase();
  const explicitList =
    item.raw.is_list_group === true ||
    explicitKind.includes("list") ||
    arrayValue(item.raw.list_levels).length > 0 ||
    arrayValue(item.raw.list_num_ids).length > 0;
  const markerCount = lines.filter((line) => listMarkerKind(line)).length;
  if (!explicitList && markerCount < 2) return null;
  if (markerCount < lines.length) return null;
  const ordered = explicitKind.includes("ordered") || lines.filter((line) => listMarkerKind(line) === "ordered").length >= markerCount;
  return {
    ordered,
    items: lines.map(stripListMarker).filter(Boolean)
  };
}

function listCandidateLines(item: PaperContentItem) {
  if (item.paragraphTexts.length > 1) return item.paragraphTexts;
  const text = item.text || fullStructureText(item.raw);
  if (!text) return [];
  const newlineLines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (newlineLines.length > 1) return newlineLines;
  return [];
}

function listMarkerKind(line: string): "ordered" | "unordered" | "" {
  if (/^\s*(?:\d+|[A-Za-z]|[一二三四五六七八九十]+)[.)、]\s+/.test(line)) return "ordered";
  if (/^\s*[（(]\s*(?:\d+|[A-Za-z]|[一二三四五六七八九十]+)\s*[）)]\s*/.test(line)) return "ordered";
  if (/^\s*[①②③④⑤⑥⑦⑧⑨⑩]\s*/.test(line)) return "ordered";
  if (/^\s*(?:[-*+]|[•·])\s+/.test(line)) return "unordered";
  return "";
}

function stripListMarker(line: string) {
  return line
    .replace(/^\s*(?:\d+|[A-Za-z]|[一二三四五六七八九十]+)[.)、]\s+/, "")
    .replace(/^\s*[（(]\s*(?:\d+|[A-Za-z]|[一二三四五六七八九十]+)\s*[）)]\s*/, "")
    .replace(/^\s*[①②③④⑤⑥⑦⑧⑨⑩]\s*/, "")
    .replace(/^\s*(?:[-*+]|[•·])\s+/, "")
    .trim();
}

export function tableRowsFromContentItem(item: PaperContentItem): string[][] {
  const cells = arrayValue(item.raw.source_cells).filter(isRecord);
  if (!cells.length && item.kind !== "table" && item.role !== "cover_info_table") return [];
  if (!cells.length) return textToTableRows(item.text || "");
  const rowNumbers = cells.map((cell) => numericValue(cell.row) ?? 0);
  const colNumbers = cells.map((cell) => numericValue(cell.col) ?? 0);
  const minRow = Math.min(...rowNumbers);
  const minCol = Math.min(...colNumbers);
  const rowCount = Math.max(...rowNumbers) - minRow + 1;
  const colCount = Math.max(...colNumbers) - minCol + 1;
  const rows = Array.from({ length: rowCount }, () => Array.from({ length: colCount }, () => ""));
  for (const cell of cells) {
    const row = (numericValue(cell.row) ?? minRow) - minRow;
    const col = (numericValue(cell.col) ?? minCol) - minCol;
    rows[row][col] = firstText(cell.text, cell.normalized_text);
  }
  return rows.filter((row) => row.some((cell) => cell.trim()));
}

function textToTableRows(text: string): string[][] {
  const parts = text.split("|").map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return [];
  const width = parts.length % 5 === 0 ? 5 : parts.length % 4 === 0 ? 4 : Math.min(parts.length, 4);
  const rows: string[][] = [];
  for (let index = 0; index < parts.length; index += width) {
    rows.push(parts.slice(index, index + width));
  }
  return rows;
}

export function isFigureLikeContent(item: PaperContentItem) {
  const kind = String(item.kind ?? "").toLowerCase();
  const role = String(item.role ?? "").toLowerCase();
  const hasImageSource = arrayValue(item.raw.image_sources).length > 0 || (numericValue(item.raw.image_count) ?? 0) > 0;
  if (role.includes("caption") && !hasImageSource) return false;
  return kind.includes("image") || kind.includes("figure") || role.includes("figure");
}

export function isSignatureLikeContent(item: PaperContentItem) {
  const text = String(item.text ?? "");
  const kind = String(item.kind ?? "").toLowerCase();
  const role = String(item.role ?? "").toLowerCase();
  const hasSignatureLabel = /签\s*名|签字|签署/.test(text);
  return (
    hasSignatureLabel &&
    (role.includes("signature") || kind.includes("signature") || text.includes("作者") || text.includes("指导教师"))
  );
}

export function signatureSlots(item: PaperContentItem) {
  const text = item.text || "";
  const slots: string[] = [];
  if (text.includes("作者")) slots.push("作者签名");
  if (text.includes("学生")) slots.push("学生签名");
  if (text.includes("指导教师")) slots.push("指导教师签名");
  if (!slots.length) slots.push("签名");
  return slots;
}

function firstText(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function numericValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
