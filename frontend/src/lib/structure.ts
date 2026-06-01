import type {
  PaperContentItem,
  PaperStructureNode,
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
  const treeArtifact = isRecord(structure.structure_tree) ? structure.structure_tree : undefined;
  return treeArtifact ? buildPaperStructureTreeFromArtifactTree(treeArtifact) : [];
}

const TREE_STRUCTURAL_TYPES = new Set([
  "front_matter",
  "cover",
  "originality_commitment",
  "copyright_authorization",
  "abstract_zh",
  "abstract_en",
  "toc",
  "appendix",
  "body",
  "chapter",
  "section",
  "subsection",
  "back_matter",
  "references",
  "acknowledgements",
]);

export function buildPaperStructureTreeFromArtifactTree(tree: Record<string, unknown> | null | undefined): PaperStructureNode[] {
  if (!isRecord(tree)) return [];
  const root = isRecord(tree.root) ? tree.root : tree;
  return treeArtifactChildrenToStructureNodes(arrayValue(root.children).filter(isRecord), 0);
}

function treeArtifactNodeToStructureNode(
  value: Record<string, unknown>,
  index: number,
  level: number
): PaperStructureNode | null {
  const rawType = firstText(value.type, value.role).toLowerCase();
  if (isTreeArtifactContainer(rawType)) {
    return null;
  }
  if (!TREE_STRUCTURAL_TYPES.has(rawType)) return null;
  const kind = normalizeTreeArtifactKind(rawType);
  const range = isRecord(value.range) ? value.range : {};
  const number = firstText(value.number);
  const titleText = treeArtifactNodeTitle(value);
  const roleLabel = displayRoleLabel(rawType);
  const path = firstText(value.id) || `tree[${index}]`;
  const label = structureNodeLabel(kind, roleLabel, normalizeStructureNumber(kind, number), roleLabel);
  const children = arrayValue(value.children).filter(isRecord);
  const structuralChildren = treeArtifactChildrenToStructureNodes(children, level + 1);
  const items = children
    .filter((child) => !TREE_STRUCTURAL_TYPES.has(firstText(child.type, child.role).toLowerCase()))
    .map((child, childIndex) => treeArtifactContentItem(child, `${path}.items[${childIndex}]`))
    .filter((item): item is PaperContentItem => Boolean(item));
  return {
    node_id: path,
    source: "paper_structure_tree",
    path,
    level: naturalLevelForKind(kind, level),
    label,
    title: titleText || roleLabel,
    start_block: numericValue(range.start_block),
    end_block: numericValue(range.end_block),
    title_block: numericValue(value.title_block ?? range.start_block),
    kind,
    content_item_refs: [],
    children: structuralChildren,
    items,
  };
}

function treeArtifactChildrenToStructureNodes(children: Record<string, unknown>[], level: number): PaperStructureNode[] {
  return children.flatMap((child, index) => {
    const rawType = firstText(child.type, child.role).toLowerCase();
    if (isTreeArtifactContainer(rawType)) {
      return treeArtifactChildrenToStructureNodes(arrayValue(child.children).filter(isRecord), level);
    }
    const node = treeArtifactNodeToStructureNode(child, index, level);
    return node ? [node] : [];
  });
}

function isTreeArtifactContainer(value: string) {
  return value === "document" || value === "front_matter" || value === "body" || value === "back_matter";
}

function naturalLevelForKind(kind: PaperStructureNode["kind"], fallbackLevel: number) {
  if (kind === "chapter") return 0;
  if (kind === "section") return 1;
  if (kind === "subsection") return 2;
  return Math.min(fallbackLevel, 0);
}

function normalizeStructureNumber(kind: PaperStructureNode["kind"], number: string) {
  if (isSyntheticUnnumberedNumber(number)) return "";
  if (kind !== "chapter") return number;
  const trimmed = number.trim();
  if (!trimmed) return "";
  if (/^第.+章$/.test(trimmed)) return trimmed;
  if (/^[一二三四五六七八九十百千零两\d]+章$/.test(trimmed)) return `第${trimmed}`;
  return trimmed;
}

function normalizeTreeArtifactKind(value: string): PaperStructureNode["kind"] {
  if (
    value === "front_matter"
    || value === "cover"
    || value === "originality_commitment"
    || value === "copyright_authorization"
    || value === "abstract_zh"
    || value === "abstract_en"
    || value === "toc"
    || value === "appendix"
    || value === "body"
    || value === "chapter"
    || value === "section"
    || value === "subsection"
    || value === "back_matter"
    || value === "references"
    || value === "acknowledgements"
  ) {
    return value;
  }
  return "section";
}

function treeArtifactNodeTitle(value: Record<string, unknown>) {
  const titleValue = value.title;
  if (isRecord(titleValue)) {
    return firstText(titleValue.text, titleValue.title, titleValue.heading);
  }
  return firstText(titleValue, value.heading, value.name);
}

function treeArtifactContentItem(value: Record<string, unknown>, path: string): PaperContentItem | null {
  const range = isRecord(value.range) ? value.range : {};
  const text = treeArtifactContentText(value);
  const role = firstText(value.role, value.type);
  const kind = firstText(value.type, value.role, "content");
  if (!text && numericValue(range.start_block) === undefined && !role) return null;
  return {
    block_index: numericValue(range.start_block),
    kind,
    role,
    owner: firstText(value.owner, value.parent_id),
    text,
    paragraphTexts: treeArtifactParagraphTexts(value, text),
    needs_review: false,
    confidence: undefined,
    path,
    raw: {
      ...value,
      text,
      normalized_text: text,
      paragraph_texts: treeArtifactParagraphTexts(value, text),
    },
  };
}

function treeArtifactContentText(value: Record<string, unknown>) {
  const projected = firstText(value.text_projection, value.text, value.normalized_text, value.caption, value.heading, value.name);
  if (projected) return projected;
  const listLines = treeArtifactListItemLines(value);
  if (listLines.length) return listLines.join("\n");
  const sequence = arrayValue(value.content_sequence).filter(isRecord);
  if (!sequence.length) return "";
  return sequence
    .map((item) => {
      const type = firstText(item.type).toLowerCase();
      if (type === "text") return firstText(item.text);
      if (type === "object_ref") return `[object:${firstText(item.object_id) || "ref"}]`;
      return firstText(item.text, item.object_id);
    })
    .filter(Boolean)
    .join("")
    .trim();
}

function treeArtifactParagraphTexts(value: Record<string, unknown>, text: string) {
  const explicit = arrayValue(value.paragraph_texts)
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean);
  if (explicit.length) return explicit;
  const listLines = treeArtifactListItemLines(value);
  if (listLines.length) return listLines;
  if (!text.includes("\n")) return [];
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function treeArtifactListItemLines(value: Record<string, unknown>) {
  return arrayValue(value.items)
    .filter(isRecord)
    .map((item) => {
      const label = firstText(item.label).trim();
      const text = firstText(item.text, item.text_projection, item.normalized_text).trim();
      return [label, text].filter(Boolean).join(label && text ? " " : "").trim();
    })
    .filter(Boolean);
}


function structureNodeLabel(kind: PaperStructureNode["kind"], labelPrefix: string, number: string, roleLabel: string) {
  const visibleNumber = visibleStructureNumber(kind, number);
  if (!visibleNumber) {
    if (kind === "chapter" || kind === "section" || kind === "subsection") return "";
    return roleLabel || labelPrefix;
  }
  if (kind === "chapter") return visibleNumber;
  if (kind === "section" || kind === "subsection") return visibleNumber;
  return `${labelPrefix} ${number}`;
}

function visibleStructureNumber(kind: PaperStructureNode["kind"], number: string) {
  const trimmed = number.trim();
  if (!trimmed || isSyntheticUnnumberedNumber(trimmed)) return "";
  if (kind !== "chapter") return trimmed;
  if (/^第.+章$/.test(trimmed)) return trimmed;
  if (/^[一二三四五六七八九十百千零两\d]+章$/.test(trimmed)) return `第${trimmed}`;
  if (/^[一二三四五六七八九十百千零两\d]+$/.test(trimmed)) return `第${trimmed}章`;
  return trimmed;
}

function isSyntheticUnnumberedNumber(value: string) {
  return /^unnumbered:\d+$/i.test(value.trim());
}

export function countNodeItems(node: PaperStructureNode): number {
  return node.items.length + node.children.reduce((sum, child) => sum + countNodeItems(child), 0);
}

export function structureNodeToReviewItem(node: PaperStructureNode): StructureReviewItem {
  return {
    review_id: node.node_id,
    source: "paper_structure_tree",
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
    "code_table",
    "code_block",
    "figure",
    "image",
    "abstract_zh",
    "abstract_en"
  ].includes(String(targetType ?? ""));
}

export function canAiReviewStructureItem(item: StructureReviewItem): boolean {
  return canAiReviewStructureTargetType(item.object_type);
}

export function isResolvedStructureAiReview(review: StructureAiReviewPayload | undefined): boolean {
  const suggestion = review?.suggestion;
  if (!suggestion) return false;
  const suggestionRecord = suggestion as Record<string, unknown>;
  const result = firstText(suggestionRecord.result).toLowerCase();
  const verdict = firstText(suggestion.verdict).toLowerCase();
  const requiresUserConfirmation = booleanValue(suggestionRecord.requires_user_confirmation);
  return requiresUserConfirmation === false || result === "no_change" || verdict === "keep_current";
}

export function isChapterStructureGateReady(structure: StructurePayload | null): boolean {
  if (!structure) return false;
  const phase = structure.chapter_structure_phase;
  if (!phase) return true;
  const gate = isRecord(phase.gate) ? phase.gate : {};
  const gateStatus = firstText(phase.gate_status, gate.gate_status, gate.status).toLowerCase();
  const issueCount = numericValue(phase.issue_count) ?? numericValue(gate.issue_count) ?? numericValue(isRecord(gate.summary) ? gate.summary.issue_count : undefined) ?? 0;
  if (phase.ready === false) return false;
  if (gateStatus === "blocked" || gateStatus.endsWith("_blocked")) return false;
  return issueCount <= 0;
}

export function extractChapterStructureGateItems(structure: StructurePayload | null): StructureReviewItem[] {
  if (!structure) return [];
  const gate = structure.chapter_structure_phase?.gate;
  const issues = Array.isArray(gate?.issues) ? gate.issues : [];
  const overlayItems = overlayChapterReviewItems(structure);
  if (issues.length === 0 && overlayItems.length > 0) return overlayItems;
  const treeByPath = new Map<string, PaperStructureNode>();
  for (const node of buildPaperStructureTree(structure)) {
    collectTreeNodes(node, treeByPath);
  }
  const items = issues.flatMap((issue, index) => {
    if (!isRecord(issue)) return [];
    const raw = isRecord(issue.raw) ? issue.raw : {};
    const target = isRecord(raw.target) ? raw.target : {};
    const suggestion = isRecord(raw.suggestion) ? raw.suggestion : {};
    const compare = isRecord(suggestion.structure_tree_compare) ? suggestion.structure_tree_compare : {};
    const path = firstText(target.path, issue.path);
    if (!path) return [];
    const node = treeByPath.get(path);
    const before = isRecord(compare.before) ? compare.before : {};
    const sharedSource = isRecord(compare.shared_source_content) ? compare.shared_source_content : {};
    const sourceParagraphs = Array.isArray(target.source_paragraphs)
      ? target.source_paragraphs.filter(isRecord)
      : [];
    const firstSourceParagraph = sourceParagraphs[0];
    const issueBlocks = arrayValue(issue.block_indexes).map(numericValue).filter((value): value is number => value !== undefined);
    const compareRange = pairNumberRange(before.block_range) ?? pairNumberRange(sharedSource.block_range);
    const startBlock =
      numericValue(node?.start_block)
      ?? numericValue(firstSourceParagraph?.block_index)
      ?? issueBlocks[0]
      ?? compareRange?.[0]
      ?? undefined;
    const endBlock =
      numericValue(node?.end_block)
      ?? numericValue(sourceParagraphs[sourceParagraphs.length - 1]?.block_index)
      ?? issueBlocks[issueBlocks.length - 1]
      ?? compareRange?.[1]
      ?? startBlock;
    const titleBlock =
      numericValue(node?.title_block)
      ?? numericValue(firstSourceParagraph?.block_index)
      ?? issueBlocks[0]
      ?? startBlock;
    const titleText =
      (node ? formatStructureHeading(node) : "")
      || firstText(target.number, target.title)
      || firstText(issue.title, issue.location, path);
    return [
      {
        review_id: firstText(target.review_id, issue.review_id, issue.issue_id) || `paper_structure_tree:${path}`,
        source: "paper_structure_tree",
        path,
        index: titleBlock,
        object_type: firstText(target.target_type, issue.target_type, node?.kind),
        confidence: undefined,
        needs_review: true,
        reason: firstText(issue.message, raw.message, raw.reason, issue.title) || "章节结构 AI 复核要求人工确认。",
        text: titleText,
        evidence: {
          issue_id: firstText(issue.issue_id) || `structure-issue-${index + 1}`,
          issue_type: firstText(raw.issue_type, issue.issue_type),
          risk: firstText(raw.risk, issue.risk),
          title_block: titleBlock,
          start_block: startBlock,
          end_block: endBlock,
          raw: issue
        }
      } satisfies StructureReviewItem
    ];
  });
  return dedupeReviewItems(items);
}

function pairNumberRange(value: unknown): [number, number] | undefined {
  if (!Array.isArray(value) || value.length < 2) return undefined;
  const start = numericValue(value[0]);
  const end = numericValue(value[1]);
  if (start === undefined && end === undefined) return undefined;
  return [start ?? end ?? 0, end ?? start ?? 0];
}

export function extractStructureReviewItems(structure: StructurePayload | null): StructureReviewItem[] {
  if (!structure) return [];
  const overlayItems = dedupeReviewItems([
    ...overlayChapterReviewItems(structure),
    ...overlayContentReviewItems(structure),
  ]);
  return overlayItems;
}

export function extractResolvedStructureReviewItems(structure: StructurePayload | null): StructureReviewItem[] {
  if (!structure) return [];
  return dedupeReviewItems([
    ...resolvedOverlayChapterReviewItems(structure),
    ...resolvedOverlayContentReviewItems(structure),
  ]);
}

export function allStructureConfirmableItems(structure: StructurePayload | null): StructureReviewItem[] {
  return dedupeReviewItems(extractStructureReviewItems(structure));
}

export function structureAiReviewLookupKeys(reviewId: string): string[] {
  const normalized = reviewId.startsWith("content:") ? reviewId.slice("content:".length) : reviewId;
  return Array.from(new Set([reviewId, normalized, `content:${normalized}`].filter(Boolean)));
}

export function structureAiReviewForReviewId(
  reviews: Record<string, StructureAiReviewPayload> | null | undefined,
  reviewId: string
): StructureAiReviewPayload | undefined {
  if (!reviews || typeof reviews !== "object") return undefined;
  for (const key of structureAiReviewLookupKeys(reviewId)) {
    const review = reviews[key];
    if (review) return review;
  }
  return undefined;
}

export function structureAiReviewForItem(
  reviews: Record<string, StructureAiReviewPayload> | null | undefined,
  item: StructureReviewItem
): StructureAiReviewPayload | undefined {
  return structureAiReviewForReviewId(reviews, item.review_id);
}

function structureReviewOverlay(structure: StructurePayload | null) {
  if (!structure) return undefined;
  const tree = isRecord(structure.structure_tree) ? structure.structure_tree : undefined;
  return isRecord(tree?.review_overlay) ? tree.review_overlay : undefined;
}

function overlayContentReviewItems(structure: StructurePayload | null): StructureReviewItem[] {
  const overlay = structureReviewOverlay(structure);
  return arrayValue(overlay?.content_review_items)
    .filter(isRecord)
    .map((item) => overlayReviewItemToStructureReviewItem(item, "content"))
    .filter((item): item is StructureReviewItem => Boolean(item))
    .filter((item) => item.needs_review !== false);
}

function resolvedOverlayContentReviewItems(structure: StructurePayload | null): StructureReviewItem[] {
  const overlay = structureReviewOverlay(structure);
  return arrayValue(overlay?.content_review_items)
    .filter(isRecord)
    .map((item) => overlayReviewItemToStructureReviewItem(item, "content"))
    .filter((item): item is StructureReviewItem => Boolean(item))
    .filter((item) => item.needs_review === false);
}

function overlayChapterReviewItems(structure: StructurePayload | null): StructureReviewItem[] {
  const overlay = structureReviewOverlay(structure);
  return arrayValue(overlay?.chapter_review_items)
    .filter(isRecord)
    .map((item) => overlayReviewItemToStructureReviewItem(item, "chapter"))
    .filter((item): item is StructureReviewItem => Boolean(item))
    .filter((item) => item.needs_review !== false);
}

function resolvedOverlayChapterReviewItems(structure: StructurePayload | null): StructureReviewItem[] {
  const overlay = structureReviewOverlay(structure);
  return arrayValue(overlay?.chapter_review_items)
    .filter(isRecord)
    .map((item) => overlayReviewItemToStructureReviewItem(item, "chapter"))
    .filter((item): item is StructureReviewItem => Boolean(item))
    .filter((item) => item.needs_review === false);
}

function overlayReviewItemToStructureReviewItem(
  item: Record<string, unknown>,
  reviewKind: "content" | "chapter"
): StructureReviewItem | null {
  const target = isRecord(item.target) ? item.target : {};
  const reviewId = firstText(item.review_id);
  const path = firstText(target.path);
  if (!reviewId || !path) return null;
  const blockRange = pairNumberRange(target.block_range);
  const requiresUserConfirmation = booleanValue(item.requires_user_confirmation);
  const reviewStatus = firstText(item.review_status, item.status).toLowerCase();
  const verdict = firstText(item.verdict).toLowerCase();
  const result = firstText(item.result).toLowerCase();
  const isNoChange = verdict === "keep_current" || result === "no_change";
  const needsReview = isNoChange ? false : requiresUserConfirmation ?? (reviewStatus !== "accepted");
  const title = firstText(target.title);
  const visibleNumber = humanReadableTargetNumber(path, firstText(target.number));
  const consensus = isRecord(item.consensus) ? item.consensus : {};
  const structureTreeCompare = isRecord(item.structure_tree_compare)
    ? item.structure_tree_compare
    : isRecord(consensus.regex_vs_ai_compare)
      ? consensus.regex_vs_ai_compare
      : undefined;
  return {
    review_id: reviewId,
    source: "paper_structure_tree",
    path,
    index: blockRange?.[0],
    object_type: firstText(target.target_type) || reviewKind,
    confidence: numericValue(item.confidence),
    needs_review: needsReview,
    reason: firstText(item.reason, item.verdict) || (reviewKind === "chapter" ? "章节结构待确认。" : "正文结构待确认。"),
    text: mergeVisibleNumberAndTitle(visibleNumber, title) || path,
    evidence: {
      source: "paper_structure_tree.review_overlay",
      review_kind: reviewKind,
      target,
      review_status: firstText(item.review_status),
      status: firstText(item.status),
      verdict: firstText(item.verdict),
      result: firstText(item.result),
      default_review_action: firstText(item.default_review_action),
      non_adopted_ai_structure_reasons: arrayValue(item.non_adopted_ai_structure_reasons).filter(isRecord),
      consensus,
      preferred_candidate: firstText(item.preferred_candidate),
      current_subtree: isRecord(item.current_subtree) ? item.current_subtree : undefined,
      rule_subtree: isRecord(item.rule_subtree) ? item.rule_subtree : undefined,
      ai_subtree: isRecord(item.ai_subtree) ? item.ai_subtree : undefined,
      review_notes: arrayValue(item.review_notes).map((value) => String(value ?? "")).filter(Boolean),
      structure_tree_compare: structureTreeCompare,
      raw: item,
    }
  };
}

function collectTreeNodes(node: PaperStructureNode, items: Map<string, PaperStructureNode>) {
  items.set(node.path, node);
  for (const child of node.children) {
    collectTreeNodes(child, items);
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

function booleanValue(value: unknown) {
  return typeof value === "boolean" ? value : undefined;
}

function humanReadableTargetNumber(path: string, explicitNumber: string) {
  const normalizedExplicit = normalizeHeadingNumber(explicitNumber);
  const fromPath = ordinalFromStructurePath(path);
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

function normalizeHeadingNumber(value: string) {
  return value.trim().replace(/[．。]/g, ".").replace(/\s+/g, "");
}

function ordinalFromStructurePath(path: string) {
  const segments = Array.from(path.matchAll(/\[(\d+)\]/g))
    .map((match) => Number(match[1]) + 1)
    .filter((value) => Number.isFinite(value));
  return segments.length > 0 ? segments.join(".") : "";
}

export function summarizeStructureText(value: Record<string, unknown>) {
  const text = firstText(value.text, value.normalized_text, value.title, value.caption, value.heading, value.name);
  if (!text) return "";
  return text.length > 160 ? `${text.slice(0, 157)}...` : text;
}

export function formatStructureHeading(node: PaperStructureNode) {
  const label = sanitizeVisibleStructureLabel(node.label, node.kind);
  const title = normalizeVisibleStructureTitle(node.title, node.kind, label);
  if (!label && !title) return "未命名分隔点";
  if (!title || title === label) return label || title;
  if (normalizeHeadingText(title) === normalizeHeadingText(label)) return label;
  if (normalizeHeadingText(title).startsWith(normalizeHeadingText(label))) return title;
  return `${label} ${title}`;
}

function normalizeHeadingText(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function sanitizeVisibleStructureLabel(label: string, kind: PaperStructureNode["kind"]) {
  const trimmed = label.trim();
  if (!trimmed) return "";
  if (kind === "chapter" && /^第unnumbered:\d+章$/i.test(trimmed)) return "";
  if ((kind === "section" || kind === "subsection") && /^unnumbered:\d+$/i.test(trimmed)) return "";
  return trimmed;
}

function normalizeVisibleStructureTitle(title: string, kind: PaperStructureNode["kind"], label: string) {
  const trimmed = title.trim();
  if (!trimmed || !label) return trimmed;
  if (kind === "chapter") {
    const chapterNumber = chapterNumberFromLabel(label);
    if (chapterNumber) {
      return trimmed
        .replace(new RegExp(`^第\\s*${escapeRegExp(chapterNumber)}\\s*章\\s*`), "")
        .replace(new RegExp(`^${escapeRegExp(chapterNumber)}[\\s、.．:：-]+`), "")
        .trim();
    }
  }
  if (kind === "section" || kind === "subsection") {
    return trimmed.replace(new RegExp(`^${escapeRegExp(label)}[\\s、.．:：-]+`), "").trim();
  }
  return trimmed;
}

function chapterNumberFromLabel(label: string) {
  const matched = /^第(.+?)章$/.exec(label.trim());
  return matched?.[1]?.trim() ?? "";
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
    appendix: "附录",
    code_table: "代码框",
    code_block: "代码框",
    table: "表格"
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
