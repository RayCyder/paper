import { useMemo, useRef, useState } from "react";
import { PaperMarkdownPreview } from "../structure/PaperMarkdownPreview";
import type { RuleIssue, RuleIssueGroup } from "../../lib/rules";
import type {
  PaperStructureNode,
  StructureAiReviewPayload,
  StructureReviewItem
} from "../../types/workflow";

export function RuleReportDrilldown({
  issueGroups,
  selectedIssue,
  structureTree,
  highlightedBlocks,
  onSelectIssue,
  onAiReview,
  aiReviews,
  loadingActions,
  reportReady
}: {
  issueGroups: RuleIssueGroup[];
  selectedIssue: RuleIssue | null;
  structureTree: PaperStructureNode[];
  highlightedBlocks: Set<number>;
  onSelectIssue: (issue: RuleIssue) => void;
  onAiReview: (item: StructureReviewItem) => void;
  aiReviews: Record<string, StructureAiReviewPayload>;
  loadingActions: Record<string, boolean>;
  reportReady: boolean;
}) {
  const blockRefs = useRef<Record<string, HTMLElement | null>>({});
  const paperNodeRefs = useRef<Record<string, HTMLElement | null>>({});
  const [groupOpen, setGroupOpen] = useState<Record<string, boolean>>({});
  const [issuePaneCollapsed, setIssuePaneCollapsed] = useState(false);
  const [paperCollapsed, setPaperCollapsed] = useState(() => defaultPaperCollapsed());
  const allPanesCollapsed = paperCollapsed && issuePaneCollapsed;
  const activeBlockIndexes = useMemo(() => {
    const indexes = issueBlockIndexes(selectedIssue, structureTree);
    return indexes.length ? new Set(indexes) : highlightedBlocks;
  }, [highlightedBlocks, selectedIssue, structureTree]);

  function selectIssue(issue: RuleIssue) {
    onSelectIssue(issue);
    const firstBlock = issueBlockIndexes(issue, structureTree)[0];
    if (firstBlock !== undefined) {
      setPaperCollapsed(false);
      window.setTimeout(() => {
        blockRefs.current[String(firstBlock)]?.scrollIntoView({ block: "center", behavior: "smooth" });
      }, 0);
    }
  }

  return (
    <div className={`ruleReportLayout ${issuePaneCollapsed ? "issuePaneCollapsed" : ""} ${paperCollapsed ? "paperCollapsed" : ""}`}>
      {allPanesCollapsed ? (
        <section className="reportRestorePanel">
          <h3>论文检查报告</h3>
          <p>论文内容已收起 · 问题列表已收起</p>
          <div className="actions">
            <button type="button" onClick={() => setPaperCollapsed(false)}>展开论文</button>
            <button type="button" onClick={() => setIssuePaneCollapsed(false)}>展开问题列表</button>
          </div>
        </section>
      ) : null}
      {paperCollapsed && !allPanesCollapsed ? (
        <button
          type="button"
          className="paperPaneRestore"
          onClick={() => setPaperCollapsed(false)}
          aria-label="展开左侧论文内容"
          title="展开论文内容"
        >
          论文
        </button>
      ) : null}
      {!paperCollapsed && structureTree.length > 0 ? (
        <PaperMarkdownPreview
          nodes={structureTree}
          activeNodeId=""
          activeBlockIndexes={activeBlockIndexes}
          nodeRefs={paperNodeRefs}
          blockRefs={blockRefs}
          title="论文内容"
          headerActions={(
            <>
              <button
                type="button"
                className="paperPaneCollapse"
                onClick={() => setPaperCollapsed(true)}
                aria-label="收起左侧论文内容"
              >
                收起论文
              </button>
              {issuePaneCollapsed ? (
                <button
                  type="button"
                  className="issuePaneRestore"
                  onClick={() => setIssuePaneCollapsed(false)}
                  aria-label="展开右侧问题列表"
                >
                  展开问题列表
                </button>
              ) : null}
            </>
          )}
          onSelectNode={() => undefined}
          onAiReview={onAiReview}
          aiReviews={aiReviews}
          loadingActions={loadingActions}
        />
      ) : !paperCollapsed ? (
        <section className="paperMarkdownPane paperReportPane">
          <div className="sectionHeader">
            <h3>论文内容</h3>
            <div className="paperTitleActions">
              <button
                type="button"
                className="paperPaneCollapse"
                onClick={() => setPaperCollapsed(true)}
                aria-label="收起左侧论文内容"
              >
                收起论文
              </button>
              <span>规则报告片段</span>
            </div>
          </div>
          <article className="paperMarkdown">
            <RuleExcerptFallback issue={selectedIssue} />
          </article>
        </section>
      ) : null}
      <section className="ruleIssuePane" aria-hidden={issuePaneCollapsed}>
        <div className="sectionHeader">
          <h3>问题列表</h3>
          <div className="actions compactActions">
            <span>只读报告</span>
            {paperCollapsed ? (
              <button
                type="button"
                className="paperPaneRestoreInline"
                onClick={() => setPaperCollapsed(false)}
                aria-label="展开左侧论文内容"
              >
                展开论文
              </button>
            ) : null}
            <button type="button" onClick={() => setIssuePaneCollapsed(true)}>收起</button>
          </div>
        </div>
        {issueGroups.length === 0 && (
          <div className="emptyState">
            {reportReady ? "当前报告暂无可展开的问题，左侧仍可查看论文全文。" : "规则检查运行中，左侧论文全文和目录保持可见。"}
          </div>
        )}
        {issueGroups.map((group) => {
          const open = groupOpen[group.label] ?? defaultIssueGroupOpen(group.label);
          return (
            <details
              className="issueGroup"
              key={group.label}
              open={open}
              onToggle={(event) => {
                const nextOpen = event.currentTarget.open;
                setGroupOpen((current) => ({ ...current, [group.label]: nextOpen }));
              }}
            >
              <summary className="issueGroupHeader">
                <strong>{group.label}</strong>
                <span>{open ? "收起" : "展开"} · {group.items.length} 项</span>
              </summary>
              {group.items.slice(0, 40).map((issue) => {
                return (
                  <article
                    className={selectedIssue?.issue_id === issue.issue_id ? "ruleIssueCard active" : "ruleIssueCard"}
                    key={issue.issue_id}
                    onClick={() => selectIssue(issue)}
                  >
                    <span className="issueMeta">
                      {issue.severity} · {issue.fixability} · {issue.locator_quality}
                    </span>
                    <strong>{issue.title}</strong>
                    <span className="issueLocation">{issue.location}</span>
                    <span className="issueExpectation">期望：{issue.expected}</span>
                    <span className="issueActual">当前：{issue.actual}</span>
                    <span className="issueExcerpt">{issue.original_excerpt}</span>
                    <KeywordCoverageEvidence issue={issue} />
                    <AiReviewEvidence issue={issue} />
                    <span className="issueReportHint">{reportHint(issue)}</span>
                    <StructureReviewHint issue={issue} />
                    <StructureBlockerActions issue={issue} onAiReview={onAiReview} />
                  </article>
                );
              })}
            </details>
          );
        })}
      </section>
    </div>
  );
}

function KeywordCoverageEvidence({ issue }: { issue: RuleIssue }) {
  const evidence = issue.coverage_evidence;
  if (!evidence) return null;
  const covered = evidence.covered_keywords ?? [];
  const uncovered = evidence.uncovered_keywords ?? [];
  const hasCoverage = covered.length > 0 || uncovered.length > 0;
  if (!hasCoverage && !stringValue(evidence.reason)) return null;
  const summaryParts = [
    covered.length ? `已覆盖 ${covered.length}` : "",
    uncovered.length ? `缺少 ${uncovered.length}` : ""
  ].filter(Boolean);
  return (
    <details className="keywordCoverageEvidence" onClick={(event) => event.stopPropagation()}>
      <summary className="keywordCoverageHeader">
        <strong>AI 覆盖证据</strong>
        <span>{[stringValue(evidence.provider), summaryParts.join(" / ")].filter(Boolean).join(" · ")}</span>
      </summary>
      {covered.length > 0 && (
        <div>
          <span className="coverageLabel">已覆盖</span>
          <ul>
            {covered.slice(0, 4).map((item, index) => (
              <li key={`covered-${recordText(item, "keyword") || index}`}>
                <strong>{recordText(item, "keyword") || "关键词"}</strong>
                {recordText(item, "coverage_type") && <span>{recordText(item, "coverage_type")}</span>}
                {recordText(item, "evidence") && <em>{recordText(item, "evidence")}</em>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {uncovered.length > 0 && (
        <div>
          <span className="coverageLabel warning">缺少覆盖</span>
          <ul>
            {uncovered.slice(0, 4).map((item, index) => (
              <li key={`uncovered-${recordText(item, "keyword") || index}`}>
                <strong>{recordText(item, "keyword") || "关键词"}</strong>
                {recordText(item, "reason") && <span>{recordText(item, "reason")}</span>}
                {recordText(item, "needed_evidence") && <em>建议证据：{recordText(item, "needed_evidence")}</em>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {stringValue(evidence.reason) && <p className="coverageReason">{stringValue(evidence.reason)}</p>}
    </details>
  );
}

function AiReviewEvidence({ issue }: { issue: RuleIssue }) {
  const evidence = issue.ai_review_evidence;
  if (!evidence) return null;
  const issues = (evidence.issues ?? []).map((item) => stringValue(item)).filter(Boolean);
  const reason = stringValue(evidence.reason);
  if (!issues.length && !reason) return null;
  return (
    <div className="aiReviewEvidence">
      <div className="keywordCoverageHeader">
        <strong>AI 判定证据</strong>
        {stringValue(evidence.provider) && <span>{stringValue(evidence.provider)}</span>}
        {evidence.confidence !== undefined && <span>置信度：{String(evidence.confidence)}</span>}
      </div>
      {issues.length > 0 && (
        <ul>
          {issues.slice(0, 6).map((item, index) => (
            <li key={`${item}-${index}`}>{item}</li>
          ))}
        </ul>
      )}
      {reason && <p className="coverageReason">{reason}</p>}
    </div>
  );
}

function StructureReviewHint({ issue }: { issue: RuleIssue }) {
  const hint = issue.structure_review_hint;
  if (!hint) return null;
  const adjustment = issue.structure_review_adjustment;
  const compareProfile = readRecord(adjustment?.compare_change_profile);
  const diffTypeCounts = readRecord(compareProfile.diff_type_counts);
  const changedFieldCounts = readRecord(compareProfile.changed_field_counts);
  const topDiffEntries = Object.entries(diffTypeCounts)
    .map(([name, count]) => ({ name, count: Number(count) }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)
    .map((item) => `${item.name}(${item.count})`);
  const topFieldEntries = Object.entries(changedFieldCounts)
    .map(([name, count]) => ({ name, count: Number(count) }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)
    .map((item) => `${item.name}(${item.count})`);
  const meta = [
    adjustment?.compare_status ? `对比状态：${String(adjustment.compare_status)}` : null,
    adjustment?.adjustment_scope ? `影响范围：${String(adjustment.adjustment_scope)}` : null,
    adjustment?.changed_segment_count ? `差异段：${String(adjustment.changed_segment_count)}` : null,
    topDiffEntries.length ? `主要差异：${topDiffEntries.join("、")}` : null,
    topFieldEntries.length ? `主要字段：${topFieldEntries.join("、")}` : null,
    compareProfile.dominant_field ? `关键字段：${String(compareProfile.dominant_field)}` : null,
  ].filter(Boolean);
  return (
    <div className="structureReviewHint" onClick={(event) => event.stopPropagation()}>
      <strong>结构复核联动</strong>
      <span>{hint}</span>
      {meta.length > 0 ? <span className="structureReviewHintMeta">{meta.join(" · ")}</span> : null}
      {adjustment?.changed_blocks?.length ? (
        <span className="structureReviewHintMeta">变更块位：{adjustment.changed_blocks.slice(0, 8).join(",")}</span>
      ) : null}
    </div>
  );
}

function StructureBlockerActions({
  issue,
  onAiReview
}: {
  issue: RuleIssue;
  onAiReview: (item: StructureReviewItem) => void;
}) {
  const item = structureIssueToReviewItem(issue);
  if (!item) return null;
  return (
    <div className="structureBlockerActions" onClick={(event) => event.stopPropagation()}>
      <div>
        <strong>待确认结构</strong>
        <span>{item.text || item.path}</span>
      </div>
      <button type="button" onClick={() => onAiReview(item)}>
        确认处理
      </button>
    </div>
  );
}

function structureIssueToReviewItem(issue: RuleIssue): StructureReviewItem | null {
  if (issue.workflow_group !== "结构阻断" && issue.fixability !== "先处理结构") return null;
  const rawTarget = readRecord(issue.raw.target);
  const nestedTarget = readRecord(rawTarget.target);
  const detailTarget = issue.failure_details.map((detail) => readRecord(detail.target)).find((target) => Object.keys(target).length > 0) ?? {};
  const target = Object.keys(rawTarget).length ? rawTarget : detailTarget;
  const reviewId = stringValue(target.review_id) || stringValue(nestedTarget.review_id) || issue.issue_id.replace(/^structure-ai-review:/, "");
  const source = stringValue(target.source) || stringValue(nestedTarget.source) || "chapter_map";
  const path = stringValue(target.path) || stringValue(nestedTarget.path) || String(issue.node_id ?? "");
  if (!reviewId || !path) return null;
  const title = stringValue(target.title) || issue.original_excerpt || issue.title.replace(/^结构复核需确认：/, "");
  const objectType = stringValue(target.target_type) || stringValue(nestedTarget.target_type) || sourceLabelFromLocation(issue.location);
  const blockIndexes = issue.block_indexes.length ? issue.block_indexes : uniqueNumbers([target.block_index]);
  return {
    review_id: reviewId,
    source: source === "content_map" ? "content_map" : "chapter_map",
    path,
    index: blockIndexes[0],
    object_type: objectType || "section",
    confidence: numericValue(target.confidence),
    needs_review: true,
    reason: issue.reason || issue.actual,
    text: title,
    evidence: {
      source: "rule_report_structure_blocker",
      issue_id: issue.issue_id,
      title,
      location: issue.location,
      expected: issue.expected,
      actual: issue.actual,
      reason: issue.reason,
      block_indexes: issue.block_indexes,
      raw_target: target
    }
  };
}

function readRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function recordText(record: Record<string, unknown>, key: string) {
  return stringValue(record[key]);
}

function numericValue(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function sourceLabelFromLocation(location: string) {
  const value = location.split("/")[0]?.trim();
  return value && value !== "chapter_map" ? value : "";
}

function uniqueNumbers(values: unknown[]) {
  return Array.from(new Set(values.map((value) => Number(value)).filter((value) => Number.isInteger(value) && value >= 0)));
}

function defaultPaperCollapsed() {
  return typeof window !== "undefined" && window.matchMedia("(max-width: 760px)").matches;
}

function defaultIssueGroupOpen(label: string) {
  return label !== "内容风险";
}

function issueBlockIndexes(issue: RuleIssue | null, structureTree: PaperStructureNode[]) {
  if (!issue) return [];
  if (issue.block_indexes.length > 0) return issue.block_indexes;
  const target = String(issue.node_id ?? "").trim();
  if (!target) return [];
  const blockIndex = findFirstContentBlockForTarget(structureTree, target);
  return blockIndex === undefined ? [] : [blockIndex];
}

function findFirstContentBlockForTarget(nodes: PaperStructureNode[], target: string): number | undefined {
  for (const node of nodes) {
    if (node.kind === target && node.start_block !== undefined) return node.start_block;
    for (const item of node.items) {
      if (item.block_index === undefined) continue;
      if (item.role === target || item.owner === target || item.kind === target) return item.block_index;
    }
    const childMatch = findFirstContentBlockForTarget(node.children, target);
    if (childMatch !== undefined) return childMatch;
  }
  return undefined;
}

function reportHint(issue: RuleIssue) {
  if (issue.structure_review_hint) return issue.structure_review_hint;
  if (issue.workflow_group === "结构阻断" || issue.fixability === "先处理结构") return "建议从论文内容旁打开单条 AI 复核";
  if (issue.workflow_group === "内容风险" || issue.fixability === "AI辅助" || issue.fixability === "人工确认") {
    return "内容风险需在修复页统一处理";
  }
  if (issue.workflow_group === "格式问题" || issue.fixability === "规则修复") return "格式问题在修复页统一处理";
  return "生成后复查；必要时转为标记";
}

function RuleExcerptFallback({ issue }: { issue: RuleIssue | null }) {
  return (
    <div className="paperBlock activeIssueBlock">
      <span className="paperBlockMeta">规则报告片段</span>
      <p>{issue?.original_excerpt ?? "暂无可定位的论文片段。先运行结构解析和规则检查。"}</p>
    </div>
  );
}
