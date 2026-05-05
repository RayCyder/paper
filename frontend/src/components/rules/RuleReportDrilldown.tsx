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
  fixPreviews,
  selectedPreviewIds,
  onPreviewFixes,
  onTogglePreview,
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
  fixPreviews: Array<Record<string, unknown>>;
  selectedPreviewIds: string[];
  onPreviewFixes: () => void;
  onTogglePreview: (previewId: string) => void;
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
          <h3>格式检查报告</h3>
          <button type="button" onClick={onFixes} disabled={!reportReady}>生成修复队列</button>
        </div>
        {issueGroups.map((group) => (
          <div className="issueGroup" key={group.label}>
            <div className="issueGroupHeader">
              <strong>{group.label}</strong>
              <span>{group.items.length} 项</span>
            </div>
            {group.items.slice(0, 40).map((issue) => {
              const repair = matchIssueRepair(issue, fixPreviews);
              const selected = repair.previewId ? selectedPreviewIds.includes(repair.previewId) : false;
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
                    {repair.previewId && repair.repairable ? (
                      <>
                        <span>修复后：{repair.after || "-"}</span>
                        <button
                          type="button"
                          className={selected ? "selectedAction" : ""}
                          onClick={(event) => {
                            event.stopPropagation();
                            onTogglePreview(repair.previewId);
                          }}
                        >
                          {selected ? "已采用" : "采用此修复"}
                        </button>
                      </>
                    ) : (
                      <>
                        <span>{repair.reason}</span>
                        <button
                          type="button"
                          disabled={!reportReady}
                          onClick={(event) => {
                            event.stopPropagation();
                            if (fixPreviews.length > 0) return;
                            if (reportReady) onPreviewFixes();
                          }}
                        >
                          {fixPreviews.length > 0 ? "生成后验证" : "模板生成预计修复"}
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ))}
        <div className="selectedIssueDetail">
          <div className="sectionHeader">
            <h3>处理建议</h3>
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

function matchIssueRepair(issue: RuleIssue, previews: Array<Record<string, unknown>>) {
  const blockIndexes = new Set(issue.block_indexes.map((item) => String(item)));
  const byBlock = previews.find((item) => {
    const ruleId = readString(item.format_rule_id ?? item.rule_id);
    const blockIndex = readString(item.block_index ?? item.field);
    return ruleId === String(issue.rule_id ?? "") && blockIndex && blockIndexes.has(blockIndex);
  });
  const byRule = previews.find((item) => readString(item.format_rule_id ?? item.rule_id) === String(issue.rule_id ?? ""));
  const preview = byBlock ?? byRule;
  if (!preview) {
    return {
      previewId: "",
      repairable: false,
      after: "",
      reason:
        issue.fixability === "规则修复"
          ? "模板生成预计修复，生成后复跑确认"
          : "生成后验证；必要时转为标记或人工处理"
    };
  }
  const status = readString(preview.status);
  return {
    previewId: readString(preview.preview_id),
    repairable: status === "preview_ready" && Boolean(readString(preview.preview_id)),
    after: readString(preview.after),
    reason: status === "preview_ready" ? "缺少可采用的 preview id" : readString(preview.reason) || status || "生成后验证"
  };
}

function readString(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function RuleExcerptFallback({ issue }: { issue: RuleIssue | null }) {
  return (
    <div className="paperBlock activeIssueBlock">
      <span className="paperBlockMeta">规则报告片段</span>
      <p>{issue?.original_excerpt ?? "暂无可定位的论文片段。先运行结构解析和规则检查。"}</p>
    </div>
  );
}
