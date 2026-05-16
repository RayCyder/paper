import { useEffect, useMemo, useState } from "react";
import type React from "react";
import type { PaperContentItem, PaperStructureNode, StructureAiReviewPayload, StructureReviewItem } from "../../types/workflow";
import {
  formatStructureHeading,
  fullStructureText,
  canAiReviewStructureNode,
  isFigureLikeContent,
  isSignatureLikeContent,
  isTocTitleLine,
  listBlockFromContentItem,
  signatureSlots,
  structureNodeToReviewItem,
  summarizeStructureText,
  tableRowsFromContentItem,
  tocLinesFromContentItem
} from "../../lib/structure";

export function PaperMarkdownPreview({
  nodes,
  activeNodeId,
  activeBlockIndexes,
  nodeRefs,
  blockRefs,
  title = "论文内容",
  headerActions,
  onSelectNode,
  onAiReview,
  aiReviews = {},
  loadingActions = {}
}: {
  nodes: PaperStructureNode[];
  activeNodeId: string;
  activeBlockIndexes?: Set<number>;
  nodeRefs: React.MutableRefObject<Record<string, HTMLElement | null>>;
  blockRefs?: React.MutableRefObject<Record<string, HTMLElement | null>>;
  title?: string;
  headerActions?: React.ReactNode;
  onSelectNode: (nodeId: string) => void;
  onAiReview?: (item: StructureReviewItem) => void;
  aiReviews?: Record<string, StructureAiReviewPayload>;
  loadingActions?: Record<string, boolean>;
}) {
  const outlineItems = useMemo(() => buildPaperOutline(nodes), [nodes]);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [expandedOutlineIds, setExpandedOutlineIds] = useState<Set<string>>(new Set());
  const activeOutlineItem = outlineItems.find((item) => item.nodeId === activeNodeId);
  const visibleOutlineItems = outlineItems.filter(
    (item) => item.level === 1 || item.ancestorIds.every((ancestorId) => expandedOutlineIds.has(ancestorId))
  );

  useEffect(() => {
    if (!activeOutlineItem?.ancestorIds.length) {
      return;
    }
    setExpandedOutlineIds((current) => {
      const next = new Set(current);
      activeOutlineItem.ancestorIds.forEach((ancestorId) => next.add(ancestorId));
      return next.size === current.size ? current : next;
    });
  }, [activeOutlineItem]);

  function jumpToNode(nodeId: string) {
    onSelectNode(nodeId);
    window.setTimeout(() => {
      nodeRefs.current[nodeId]?.scrollIntoView({ block: "start", behavior: "smooth" });
    }, 0);
  }

  function handleOutlineClick(item: PaperOutlineItem) {
    if (item.hasChildren) {
      setExpandedOutlineIds((current) => {
        const next = new Set(current);
        if (next.has(item.nodeId)) {
          next.delete(item.nodeId);
        } else {
          next.add(item.nodeId);
        }
        return next;
      });
    }
    jumpToNode(item.nodeId);
  }

  return (
    <section className="paperMarkdownPane">
      <div className="sectionHeader">
        <h3>{title}</h3>
        {headerActions ? <div className="paperTitleActions">{headerActions}</div> : <span>只读 · 可选择文本</span>}
      </div>
      <div className={`paperReaderLayout ${outlineOpen ? "outlineOpen" : "outlineClosed"}`}>
        <nav className="paperOutlineNav" aria-label="论文内容导航">
          <div className="paperOutlineHeader">
            <button
              type="button"
              className="outlinePanelToggle"
              onClick={() => setOutlineOpen((open) => !open)}
              aria-expanded={outlineOpen}
              title={outlineOpen ? "收起内容导航" : "展开内容导航"}
            >
              <span className="outlinePanelIcon" aria-hidden="true" />
              <strong>{outlineOpen ? "内容导航" : "目录"}</strong>
            </button>
            {outlineOpen ? <span>默认收起 · 点击展开目录</span> : null}
          </div>
          {outlineOpen && outlineItems.length > 0 ? (
            <ol>
              {visibleOutlineItems.map((item) => (
                <li
                  key={item.nodeId}
                  className={`outlineLevel${item.level} ${item.hasChildren ? "hasChildren" : "leaf"} ${
                    expandedOutlineIds.has(item.nodeId) ? "expanded" : "collapsed"
                  } ${activeNodeId === item.nodeId ? "active" : ""}`}
                >
                  <button
                    type="button"
                    onClick={() => handleOutlineClick(item)}
                    title={item.title}
                    aria-expanded={item.hasChildren ? expandedOutlineIds.has(item.nodeId) : undefined}
                  >
                    {item.hasChildren ? <span className="outlineToggleIcon" aria-hidden="true" /> : null}
                    {item.title}
                  </button>
                </li>
              ))}
            </ol>
          ) : outlineOpen ? (
            <p>暂无标题导航</p>
          ) : null}
        </nav>
        <article className="paperMarkdown">
          {nodes.length > 0 ? (
            nodes.map((node) => (
              <PaperMarkdownNode
                key={node.node_id}
                node={node}
                activeNodeId={activeNodeId}
                activeBlockIndexes={activeBlockIndexes}
                nodeRefs={nodeRefs}
                blockRefs={blockRefs}
                onSelectNode={onSelectNode}
                onAiReview={onAiReview}
                aiReviews={aiReviews}
                loadingActions={loadingActions}
              />
            ))
          ) : (
            <div className="emptyState">上传并解析后显示整篇论文。</div>
          )}
        </article>
      </div>
    </section>
  );
}

type PaperOutlineItem = {
  nodeId: string;
  title: string;
  level: number;
  ancestorIds: string[];
  hasChildren: boolean;
};

const TECHNICAL_OUTLINE_TITLES = new Set([
  "cover",
  "originality_commitment",
  "copyright_authorization",
  "abstract_zh",
  "abstract_en",
  "toc",
  "references",
  "acknowledgements",
  "appendix",
  "front_matter",
  "back_matter",
  "chapter",
  "section",
  "subsection"
]);

function buildPaperOutline(nodes: PaperStructureNode[], maxLevel = 3): PaperOutlineItem[] {
  const items: PaperOutlineItem[] = [];
  function walk(node: PaperStructureNode, ancestorIds: string[]) {
    const level = Math.min(node.level + 1, 3);
    if (level <= maxLevel) {
      items.push({
        nodeId: node.node_id,
        title: formatPaperOutlineTitle(node),
        level,
        ancestorIds,
        hasChildren: node.children.length > 0 && level < maxLevel
      });
    }
    node.children.forEach((child) => walk(child, level <= maxLevel ? [...ancestorIds, node.node_id] : ancestorIds));
  }
  nodes.forEach((node) => walk(node, []));
  return items;
}

function formatPaperOutlineTitle(node: PaperStructureNode) {
  const label = node.label.trim();
  const title = node.title.trim();
  if (label && TECHNICAL_OUTLINE_TITLES.has(title)) {
    return label;
  }
  return formatStructureHeading(node);
}

function PaperMarkdownNode({
  node,
  activeNodeId,
  activeBlockIndexes,
  nodeRefs,
  blockRefs,
  onSelectNode,
  onAiReview,
  aiReviews,
  loadingActions
}: {
  node: PaperStructureNode;
  activeNodeId: string;
  activeBlockIndexes?: Set<number>;
  nodeRefs: React.MutableRefObject<Record<string, HTMLElement | null>>;
  blockRefs?: React.MutableRefObject<Record<string, HTMLElement | null>>;
  onSelectNode: (nodeId: string) => void;
  onAiReview?: (item: StructureReviewItem) => void;
  aiReviews: Record<string, StructureAiReviewPayload>;
  loadingActions: Record<string, boolean>;
}) {
  const headingLevel = Math.min(node.level + 1, 3);
  const title = formatPaperOutlineTitle(node);
  const HeadingTag = `h${headingLevel}` as "h1" | "h2" | "h3";
  const renderSyntheticHeading = shouldRenderSyntheticHeading(node, title);
  const nodeReview = canAiReviewStructureNode(node) ? structureNodeToReviewItem(node) : undefined;
  return (
    <section
      className={`paperMarkdownSection level${headingLevel} ${activeNodeId === node.node_id ? "activePaperSection" : ""}`}
      ref={(element) => {
        nodeRefs.current[node.node_id] = element;
      }}
      onClick={(event) => {
        event.stopPropagation();
        onSelectNode(node.node_id);
      }}
      onMouseUp={(event) => {
        event.stopPropagation();
        onSelectNode(node.node_id);
      }}
    >
      {renderSyntheticHeading ? (
        <div className="paperHeadingRow">
          <HeadingTag>{title}</HeadingTag>
          {nodeReview ? (
            <AiReviewInlineButton
              item={nodeReview}
              onAiReview={onAiReview}
              review={aiReviews[nodeReview.review_id]}
              loading={loadingActions[`structure.aiReview.${nodeReview.review_id}`]}
            />
          ) : null}
        </div>
      ) : null}
      {node.items.map((item) => (
        <PaperMarkdownBlock
          key={`${node.node_id}:${item.path}`}
          item={item}
          active={item.block_index !== undefined && activeBlockIndexes?.has(item.block_index)}
          blockRefs={blockRefs}
          onAiReview={onAiReview}
          aiReviews={aiReviews}
          loadingActions={loadingActions}
          nodeReviewItem={nodeReview}
        />
      ))}
      {node.children.map((child) => (
        <PaperMarkdownNode
          key={child.node_id}
          node={child}
          activeNodeId={activeNodeId}
          activeBlockIndexes={activeBlockIndexes}
          nodeRefs={nodeRefs}
          blockRefs={blockRefs}
          onSelectNode={onSelectNode}
          onAiReview={onAiReview}
          aiReviews={aiReviews}
          loadingActions={loadingActions}
        />
      ))}
    </section>
  );
}

function shouldRenderSyntheticHeading(node: PaperStructureNode, title: string) {
  const titleItem = node.items.find((item) => {
    if (node.title_block !== undefined && item.block_index === node.title_block) return true;
    return item.block_index === node.start_block;
  });
  if (!titleItem?.text) return true;
  return !isSameHeadingText(titleItem.text, node, title);
}

function isSameHeadingText(text: string, node: PaperStructureNode, syntheticTitle: string) {
  const actual = normalizeHeadingForPreview(text);
  if (!actual) return false;
  return headingVariants(node, syntheticTitle).some((candidate) => normalizeHeadingForPreview(candidate) === actual);
}

function headingVariants(node: PaperStructureNode, syntheticTitle: string) {
  const labelWithoutPrefix = node.label.replace(/^(?:章|节|小节|前置|后置)\s*/, "").trim();
  const title = node.title.trim();
  const variants = [syntheticTitle, syntheticTitle.replace(/^(?:章|节|小节|前置|后置)\s*/, ""), title];
  if (labelWithoutPrefix && title) {
    variants.push(`${labelWithoutPrefix} ${title}`, `${labelWithoutPrefix}${title}`);
    if (node.kind === "chapter") variants.push(`第${labelWithoutPrefix}章 ${title}`, `第${labelWithoutPrefix}章${title}`);
  }
  return variants;
}

function normalizeHeadingForPreview(text: string) {
  return text.replace(/\s+/g, "").replace(/[．]/g, ".").trim();
}

function PaperMarkdownBlock({
  item,
  active,
  blockRefs,
  onAiReview,
  aiReviews,
  loadingActions,
  nodeReviewItem
}: {
  item: PaperContentItem;
  active?: boolean;
  blockRefs?: React.MutableRefObject<Record<string, HTMLElement | null>>;
  onAiReview?: (item: StructureReviewItem) => void;
  aiReviews: Record<string, StructureAiReviewPayload>;
  loadingActions: Record<string, boolean>;
  nodeReviewItem?: StructureReviewItem;
}) {
  const blockClass = `paperBlock ${active ? "activeIssueBlock" : ""}`.trim();
  const blockRef = (element: HTMLElement | null) => {
    if (blockRefs && item.block_index !== undefined) blockRefs.current[String(item.block_index)] = element;
  };
  if (isCodeTableContent(item)) {
    return (
      <div className={`${blockClass} paperCodeBlock`} data-block-index={item.block_index} ref={blockRef}>
        <span className="paperBlockMeta">#{item.block_index ?? "-"} · {item.role || item.kind || "code"}</span>
        <pre>
          <code>{codeTextFromContentItem(item)}</code>
        </pre>
      </div>
    );
  }
  const tableRows = tableRowsFromContentItem(item);
  if (tableRows.length > 0) {
    const review = contentReviewItem(item, "table");
    return (
      <div className={`${blockClass} paperTableBlock`} data-block-index={item.block_index} ref={blockRef}>
        <div className="paperBlockMeta">
          #{item.block_index ?? "-"} · {item.role || item.kind || "table"}
          <AiReviewInlineButton
            item={review}
            onAiReview={onAiReview}
            review={aiReviews[review.review_id]}
            loading={loadingActions[`structure.aiReview.${review.review_id}`]}
          />
        </div>
        <div className="paperTableScroll">
          <table>
            <tbody>
              {tableRows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, cellIndex) => (
                    rowIndex === 0 ? <th key={cellIndex}>{cell}</th> : <td key={cellIndex}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }
  const tocLines = tocLinesFromContentItem(item);
  if (tocLines.length > 0) {
    return (
      <div className={`${blockClass} paperTocBlock`} data-block-index={item.block_index} ref={blockRef}>
        <span className="paperBlockMeta">#{item.block_index ?? "-"} · {item.role || item.kind || "toc"}</span>
        <div className="paperTocLines">
          {tocLines.map((line, index) => (
            <div className={index === 0 && isTocTitleLine(line) ? "paperTocTitleLine" : "paperTocLine"} key={`${item.path}:toc:${index}`}>
              {line}
            </div>
          ))}
        </div>
      </div>
    );
  }
  const referenceLines = referenceLinesFromContentItem(item);
  if (referenceLines.length > 0) {
    const review = nodeReviewItem ? contentReviewItemFromNode(nodeReviewItem, item) : contentReviewItem(item, "references");
    return (
      <div className={`${blockClass} paperReferenceBlock`} data-block-index={item.block_index} ref={blockRef}>
        <span className="paperBlockMeta">
          #{item.block_index ?? "-"} · {item.role || item.kind || "references"}
          <AiReviewInlineButton
            item={review}
            onAiReview={onAiReview}
            review={aiReviews[review.review_id]}
            loading={loadingActions[`structure.aiReview.${review.review_id}`]}
          />
        </span>
        <div className="paperReferenceLines">
          {referenceLines.map((line, index) => (
            <p className="paperReferenceLine" key={`${item.path}:reference:${index}`}>
              {line}
            </p>
          ))}
        </div>
      </div>
    );
  }
  const listBlock = listBlockFromContentItem(item);
  if (listBlock) {
    const ListTag = listBlock.ordered ? "ol" : "ul";
    const review = nodeReviewItem && isTextReviewableContent(item) ? contentReviewItemFromNode(nodeReviewItem, item) : undefined;
    return (
      <div className={`${blockClass} paperListBlock`} data-block-index={item.block_index} ref={blockRef}>
        <div className="paperBlockMeta">
          #{item.block_index ?? "-"} · {item.role || item.kind || "list"}
          {review ? (
            <AiReviewInlineButton
              item={review}
              onAiReview={onAiReview}
              review={aiReviews[review.review_id]}
              loading={loadingActions[`structure.aiReview.${review.review_id}`]}
            />
          ) : null}
        </div>
        <ListTag className="paperList">
          {listBlock.items.map((line, index) => (
            <li key={`${item.path}:list:${index}`}>{line}</li>
          ))}
        </ListTag>
      </div>
    );
  }
  if (isFigureLikeContent(item)) {
    const review = contentReviewItem(item, "figure");
    return (
      <figure className={`${blockClass} paperFigureBlock`} data-block-index={item.block_index} ref={blockRef}>
        <div className="paperBlockMeta">
          #{item.block_index ?? "-"} · {item.role || item.kind || "figure"}
          <AiReviewInlineButton
            item={review}
            onAiReview={onAiReview}
            review={aiReviews[review.review_id]}
            loading={loadingActions[`structure.aiReview.${review.review_id}`]}
          />
        </div>
        <div className="figurePlaceholder">图</div>
        <figcaption>{item.text || summarizeStructureText(item.raw) || "图片或图注"}</figcaption>
      </figure>
    );
  }
  if (isSignatureLikeContent(item)) {
    return (
      <div className={`${blockClass} paperSignatureBlock`} data-block-index={item.block_index} ref={blockRef}>
        <span className="paperBlockMeta">#{item.block_index ?? "-"} · {item.role || item.kind || "signature"}</span>
        <div className="signatureLine">
          {signatureSlots(item).map((slot, index) => (
            <span className="signatureSlot" key={`${slot}-${index}`}>
              <span>{slot}</span>
              <strong aria-label={`${slot}占位`} />
            </span>
          ))}
        </div>
      </div>
    );
  }
  const text = item.text || fullStructureText(item.raw);
  if (!text) return null;
  const review = nodeReviewItem && isTextReviewableContent(item) ? contentReviewItemFromNode(nodeReviewItem, item) : undefined;
  return (
    <p className={`${blockClass} paperParagraph`} data-block-index={item.block_index} ref={blockRef}>
      <span className="paperBlockMeta">
        #{item.block_index ?? "-"} · {item.role || item.kind || "text"}
        {review ? (
          <AiReviewInlineButton
            item={review}
            onAiReview={onAiReview}
            review={aiReviews[review.review_id]}
            loading={loadingActions[`structure.aiReview.${review.review_id}`]}
          />
        ) : null}
      </span>
      {text}
    </p>
  );
}

function isTextReviewableContent(item: PaperContentItem) {
  const role = String(item.role ?? "").toLowerCase();
  return role.includes("body") || role.includes("heading") || role.endsWith("_title") || role === "body" || role === "reference_entries";
}

function contentReviewItemFromNode(nodeReviewItem: StructureReviewItem, item: PaperContentItem): StructureReviewItem {
  const text = item.text || fullStructureText(item.raw);
  const listBlock = listBlockFromContentItem(item);
  return {
    ...nodeReviewItem,
    index: item.block_index ?? nodeReviewItem.index,
    text: nodeReviewItem.text,
    evidence: {
      ...nodeReviewItem.evidence,
      selected_block_index: item.block_index,
      selected_block_role: item.role,
      selected_block_kind: item.kind,
      selected_text: text,
      selected_original_lines: item.paragraphTexts.length > 0 ? item.paragraphTexts : text ? text.split(/\r?\n/) : [],
      selected_paragraph_texts: item.paragraphTexts,
      selected_list_items: listBlock?.items,
      selected_list_ordered: listBlock?.ordered
    }
  };
}

function contentReviewItem(item: PaperContentItem, targetType: "table" | "figure" | "references"): StructureReviewItem {
  return {
    review_id: `paper_structure_tree:${item.path}`,
    source: "paper_structure_tree",
    path: item.path,
    index: item.block_index,
    object_type: targetType,
    confidence: item.confidence,
    needs_review: item.needs_review,
    reason: `AI 复核${contentReviewTargetLabel(targetType)}结构归属与边界证据。`,
    text: item.text || summarizeStructureText(item.raw),
    evidence: {
      source: "paper_markdown_preview",
      block_index: item.block_index,
      role: item.role,
      kind: item.kind
    }
  };
}

function contentReviewTargetLabel(targetType: "table" | "figure" | "references") {
  if (targetType === "table") return "表格";
  if (targetType === "references") return "参考文献";
  return "图像";
}

function AiReviewInlineButton({
  item,
  onAiReview,
  review,
  loading
}: {
  item: StructureReviewItem;
  onAiReview?: (item: StructureReviewItem) => void;
  review?: StructureAiReviewPayload;
  loading?: boolean;
}) {
  if (!onAiReview) return null;
  return (
    <button
      type="button"
      className={`inlineAiReviewButton ${review ? "selectedAction" : ""}`}
      disabled={loading}
      onClick={(event) => {
        event.stopPropagation();
        onAiReview(item);
      }}
    >
      {loading ? "复核中" : review ? "已AI复核" : "AI复核"}
    </button>
  );
}

function isCodeTableContent(item: PaperContentItem) {
  const role = String(item.role ?? "").toLowerCase();
  const kind = String(item.kind ?? "").toLowerCase();
  const rawRole = String(item.raw.template_role ?? item.raw.node_id ?? item.raw.content_type ?? "").toLowerCase();
  const styleNames = Array.isArray(item.raw.style_names) ? item.raw.style_names.map(String).join(" ") : "";
  const cellStyleNames = Array.isArray(item.raw.cell_style_names) ? item.raw.cell_style_names.map(String).join(" ") : "";
  const styleText = `${styleNames} ${cellStyleNames}`.toLowerCase();
  return (
    role === "code_table" ||
    kind === "code_table" ||
    rawRole === "code_table" ||
    rawRole.includes("code_listing") ||
    styleText.includes("代码")
  );
}

function codeTextFromContentItem(item: PaperContentItem) {
  if (item.paragraphTexts.length > 0) {
    return formatCodeListingText(item.paragraphTexts.join("\n"));
  }
  const sourceCells = Array.isArray(item.raw.source_cells) ? item.raw.source_cells : [];
  const cellTexts = sourceCells
    .map((cell) => {
      if (!cell || typeof cell !== "object") return "";
      const record = cell as Record<string, unknown>;
      const preservedParagraphs = record.whitespace_preserved_paragraph_texts ?? record.paragraph_texts;
      if (Array.isArray(preservedParagraphs)) {
        return preservedParagraphs.filter((value) => typeof value === "string" && value.trim()).join("\n");
      }
      const value = record.whitespace_preserved_text ?? record.raw_text ?? record.text ?? record.normalized_text;
      return typeof value === "string" ? value : "";
    })
    .filter(Boolean);
  const source = cellTexts.join("\n") || item.text || fullStructureText(item.raw);
  return formatCodeListingText(source);
}

function formatCodeListingText(value: string) {
  const normalized = value.replace(/\r\n?/g, "\n").replace(/\t/g, "  ").trim();
  if (!normalized || normalized.includes("\n")) return normalized;
  return normalized
    .replace(/:\s+(?=(?:__|[A-Za-z_]\w*\s*=|#))/g, ":\n    ")
    .replace(/\)\s+(?=(?:[A-Za-z_]\w*\s*=|@[A-Za-z_]|def\s+|async\s+def\s+|class\s+))/g, ")\n    ")
    .replace(/(?<=[\u4e00-\u9fa5A-Za-z0-9）)])\s+(?=[A-Za-z_]\w*\s*=)/g, "\n    ")
    .replace(/\s+(?=(?:async\s+def|def|class|return|raise|if|elif|else:|for|while|try:|except|finally:|with)\b)/g, "\n")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

function referenceLinesFromContentItem(item: PaperContentItem) {
  const role = String(item.role ?? "").toLowerCase();
  if (role !== "reference_entries") return [];
  const sourceLines = item.paragraphTexts.length > 0 ? item.paragraphTexts : splitReferenceEntries(item.text || fullStructureText(item.raw));
  return sourceLines.map((line) => line.trim()).filter(Boolean);
}

function splitReferenceEntries(text: string) {
  return text
    .replace(/\s*(?=\[\d+\])/g, "\n")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}
