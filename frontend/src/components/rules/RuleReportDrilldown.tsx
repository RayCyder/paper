import { useRef } from "react";
import { PaperMarkdownPreview } from "../structure/PaperMarkdownPreview";
import { buildRuleMarkDraft, type RuleIssue, type RuleIssueGroup } from "../../lib/rules";
import type { AiRuleReadinessItem, PaperStructureNode, UserMarkDraft } from "../../types/workflow";

export function RuleReportDrilldown({
  issueGroups,
  selectedIssue,
  selectedRule,
  evidenceSummary,
  structureTree,
  highlightedBlocks,
  onSelectIssue,
  onFixes,
  onOpenFixes,
  onOpenStructureReview,
  hasFixQueue,
  onDraftMark,
  reportReady
}: {
  issueGroups: RuleIssueGroup[];
  selectedIssue: RuleIssue | null;
  selectedRule: AiRuleReadinessItem | null;
  evidenceSummary: Record<string, unknown>;
  structureTree: PaperStructureNode[];
  highlightedBlocks: Set<number>;
  onSelectIssue: (issue: RuleIssue) => void;
  onFixes: () => void;
  onOpenFixes: () => void;
  onOpenStructureReview: () => void;
  hasFixQueue: boolean;
  onDraftMark: (draft: UserMarkDraft) => void;
  reportReady: boolean;
}) {
  const blockRefs = useRef<Record<string, HTMLElement | null>>({});
  const paperNodeRefs = useRef<Record<string, HTMLElement | null>>({});

  function selectIssue(issue: RuleIssue) {
    onSelectIssue(issue);
    const firstBlock = issue.block_indexes[0];
    if (firstBlock !== undefined) {
      window.setTimeout(() => {
        blockRefs.current[String(firstBlock)]?.scrollIntoView({ block: "center", behavior: "smooth" });
      }, 0);
    }
  }

  return (
    <div className="ruleReportLayout">
      {structureTree.length > 0 ? (
        <PaperMarkdownPreview
          nodes={structureTree}
          activeNodeId=""
          activeBlockIndexes={highlightedBlocks}
          nodeRefs={paperNodeRefs}
          blockRefs={blockRefs}
          title="论文内容"
          headerActions={(
            <>
              <button type="button" onClick={onOpenStructureReview}>AI复核结构</button>
              <button
                type="button"
                onClick={() => {
                  if (!selectedIssue) return;
                  onDraftMark(buildRuleMarkDraft(selectedIssue, selectedRule, evidenceSummary));
                }}
                disabled={!selectedIssue}
              >
                标记问题
              </button>
            </>
          )}
          onSelectNode={() => undefined}
        />
      ) : (
        <section className="paperMarkdownPane">
          <div className="sectionHeader">
            <h3>论文内容</h3>
            <span>规则报告片段</span>
          </div>
          <article className="paperMarkdown">
            <RuleExcerptFallback issue={selectedIssue} />
          </article>
        </section>
      )}
      <section className="ruleIssuePane">
        <div className="sectionHeader">
          <h3>问题列表</h3>
          <button type="button" onClick={hasFixQueue ? onOpenFixes : onFixes} disabled={!reportReady}>
            {hasFixQueue ? "进入论文修复" : "开始修复"}
          </button>
        </div>
        {issueGroups.length === 0 && (
          <div className="emptyState">
            {reportReady ? "当前报告暂无可展开的问题，左侧仍可查看论文全文。" : "规则检查运行中，左侧论文全文和目录保持可见。"}
          </div>
        )}
        {issueGroups.map((group) => (
          <div className="issueGroup" key={group.label}>
            <div className="issueGroupHeader">
              <strong>{group.label}</strong>
              <span>{group.items.length} 项</span>
            </div>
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
                  <div className="issueRepairControls">
                    <span>{repairHint(issue)}</span>
                    <button
                      type="button"
                      disabled={!reportReady}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (hasFixQueue) {
                          onOpenFixes();
                        } else {
                          onFixes();
                        }
                      }}
                    >
                      {hasFixQueue ? "进入修复" : "修复此问题"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ))}
        <div className="selectedIssueDetail">
          <div className="sectionHeader">
            <h3>处理建议</h3>
            <div className="actions compactActions">
              {selectedIssue?.workflow_group === "结构阻断" && (
                <button type="button" onClick={onOpenStructureReview}>复核结构</button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!selectedIssue) return;
                  onDraftMark(buildRuleMarkDraft(selectedIssue, selectedRule, evidenceSummary));
                }}
                disabled={!selectedIssue}
              >
                转为标记
              </button>
            </div>
          </div>
          {selectedIssue ? (
            <div className="issueDetailGrid">
              <span>问题</span>
              <strong>{selectedIssue.title}</strong>
              <span>位置</span>
              <strong>{selectedIssue.location}</strong>
              <span>期望</span>
              <p>{selectedIssue.expected}</p>
              <span>当前</span>
              <p>{selectedIssue.actual}</p>
              <span>证据</span>
              <p>{selectedIssue.evidence}</p>
              <span>原因</span>
              <p>{selectedIssue.reason}</p>
              <span>建议动作</span>
              <p>{selectedIssue.suggested_action}</p>
              <span>AI/修复</span>
              <p>
                {selectedIssue.fixability} ·{" "}
                {selectedRule ? `${selectedRule.readiness ?? "未审计"} · ${selectedRule.ai_usage ?? "none"}` : "未运行 AI 规则审计"}
              </p>
              <span>原始规则</span>
              <details className="issueRawDetail">
                <summary>{String(selectedIssue.rule_id ?? "未命名规则")}</summary>
                <p>{selectedIssue.raw_failure || String(selectedIssue.rule_description ?? "")}</p>
              </details>
            </div>
          ) : (
            <div className="emptyState">运行规则后显示可读检查报告。</div>
          )}
        </div>
      </section>
    </div>
  );
}

function repairHint(issue: RuleIssue) {
  if (issue.workflow_group === "结构阻断" || issue.fixability === "先处理结构") return "建议先复核结构，再刷新报告";
  if (issue.workflow_group === "内容风险" || issue.fixability === "AI辅助" || issue.fixability === "人工确认") {
    return "进入内容修复逐项确认";
  }
  if (issue.workflow_group === "可规则修复" || issue.fixability === "规则修复") return "规则修复将自动执行，生成后验收";
  return "生成后复查；必要时标记问题";
}

function RuleExcerptFallback({ issue }: { issue: RuleIssue | null }) {
  return (
    <div className="paperBlock activeIssueBlock">
      <span className="paperBlockMeta">规则报告片段</span>
      <p>{issue?.original_excerpt ?? "暂无可定位的论文片段。先运行结构解析和规则检查。"}</p>
    </div>
  );
}
