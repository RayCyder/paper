import { useMemo, useRef, useState } from "react";
import { JsonPreview, Metric } from "../components/common";
import {
  blockedCount,
  buildRuleMarkDraft,
  extractRuleIssues,
  groupRuleIssuesBySeverity,
  type RuleIssue
} from "../lib/rules";
import { buildPaperStructureTree, fullStructureText } from "../lib/structure";
import type {
  AiEvidenceAuditPayload,
  AiRuleReadinessPayload,
  FormatRuleCatalogPayload,
  PaperContentItem,
  PaperStructureNode,
  RuleReportPayload,
  StructurePayload,
  UserMarkDraft
} from "../types/workflow";

export function RulesPage({
  catalog,
  report,
  structure,
  aiRuleReadiness,
  aiEvidenceAudit,
  onRun,
  onReloadCatalog,
  onAuditAiRuleReadiness,
  onFixes,
  onDraftMark,
  canRun,
  busy
}: {
  catalog: FormatRuleCatalogPayload | null;
  report: RuleReportPayload | null;
  structure: StructurePayload | null;
  aiRuleReadiness: AiRuleReadinessPayload | null;
  aiEvidenceAudit: AiEvidenceAuditPayload | null;
  onRun: () => void;
  onReloadCatalog: () => void;
  onAuditAiRuleReadiness: () => void;
  onFixes: () => void;
  onDraftMark: (draft: UserMarkDraft) => void;
  canRun: boolean;
  busy: boolean;
}) {
  const [selectedIssueId, setSelectedIssueId] = useState("");
  const blockRefs = useRef<Record<string, HTMLElement | null>>({});
  const counts = (report?.batch.status_counts ?? {}) as Record<string, unknown>;
  const readinessSummary = aiRuleReadiness?.summary ?? {};
  const catalogSummary = catalog?.summary ?? {};
  const ruleIssues = useMemo(() => extractRuleIssues(report), [report]);
  const issueGroups = useMemo(() => groupRuleIssuesBySeverity(ruleIssues), [ruleIssues]);
  const structureBlocks = useMemo(() => flattenStructureBlocks(buildPaperStructureTree(structure)), [structure]);
  const readinessByRuleId = useMemo(() => {
    return new Map((aiRuleReadiness?.rules ?? []).map((item) => [String(item.rule_id ?? ""), item]));
  }, [aiRuleReadiness]);
  const selectedIssue = selectedIssueId
    ? ruleIssues.find((item) => item.issue_id === selectedIssueId) ?? null
    : ruleIssues[0] ?? null;
  const selectedRuleId = String(selectedIssue?.rule_id ?? "");
  const selectedRule = selectedRuleId ? readinessByRuleId.get(selectedRuleId) ?? null : null;
  const evidenceSummary = aiEvidenceAudit?.summary ?? {};
  const highlightedBlocks = new Set(selectedIssue?.block_indexes ?? []);

  function selectIssue(issue: RuleIssue) {
    setSelectedIssueId(issue.issue_id);
    const firstBlock = issue.block_indexes[0];
    if (firstBlock !== undefined) {
      window.setTimeout(() => {
        blockRefs.current[String(firstBlock)]?.scrollIntoView({ block: "center", behavior: "smooth" });
      }, 0);
    }
  }

  return (
    <div className="panel">
      <div className="panelHeader">
        <h2>规则报告</h2>
        <div className="actions">
          <button type="button" onClick={onReloadCatalog}>刷新规则库</button>
          <button type="button" onClick={onAuditAiRuleReadiness}>AI 规则审计</button>
          <button type="button" onClick={onRun} disabled={!canRun || busy}>
            {busy ? "规则检查中" : "运行规则"}
          </button>
          <button type="button" onClick={onFixes} disabled={!report}>生成修复队列</button>
        </div>
      </div>
      {catalog && (
        <div className="subpanel">
          <h3>格式规则库</h3>
          <div className="metrics compactMetrics">
            <Metric label="规则数" value={catalogSummary.rule_count ?? catalog.rule_count} />
            <Metric label="节点数" value={catalogSummary.node_count} />
            <Metric label="修复覆盖" value={catalogSummary.repair_covered_rule_count} />
            <Metric label="未覆盖" value={catalogSummary.repair_uncovered_rule_count} />
          </div>
          <JsonPreview
            value={{
              check_method_counts: catalogSummary.check_method_counts,
              engine_counts: catalogSummary.engine_counts,
              ai_usage_counts: catalogSummary.ai_usage_counts,
              readiness_counts: catalogSummary.readiness_counts,
              category_counts: catalogSummary.category_counts
            }}
          />
          <div className="table compactTable">
            {(catalog.items ?? []).slice(0, 12).map((item) => (
              <div className="ruleButton" key={String(item.rule_id ?? "")}>
                <span>{String(item.category ?? "")}</span>
                <strong>{String(item.rule_id ?? "")}</strong>
                <span>{String(item.check_method_type ?? "missing")}</span>
                <span>{String(item.execution_policy?.engine ?? "deterministic")}</span>
                <span>{String(item.ai_readiness?.readiness ?? "")}</span>
                <span>{item.repair_coverage?.covered ? "有修复" : "未覆盖"}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="metrics">
        <Metric label="通过" value={counts.passed} />
        <Metric label="失败" value={counts.failed} />
        <Metric label="阻断" value={blockedCount(counts)} />
        <Metric label="不适用" value={counts.not_applicable_no_target} />
      </div>
      {aiRuleReadiness && (
        <div className="subpanel">
          <h3>AI 规则判定就绪</h3>
          <div className="metrics compactMetrics">
            <Metric label="状态" value={readinessSummary.overall_status} />
            <Metric label="规则数" value={readinessSummary.rule_count} />
            <Metric label="AI 引擎" value={JSON.stringify(readinessSummary.engine_counts ?? {})} />
            <Metric label="就绪分布" value={JSON.stringify(readinessSummary.readiness_counts ?? {})} />
          </div>
          <JsonPreview
            value={{
              issue_counts: readinessSummary.issue_counts,
              warning_counts: readinessSummary.warning_counts,
              ai_usage_counts: readinessSummary.ai_usage_counts,
              audit_path: aiRuleReadiness.audit_path
            }}
          />
        </div>
      )}
      {ruleIssues.length > 0 && (
        <div className="ruleReportLayout">
          <section className="paperMarkdownPane">
            <div className="sectionHeader">
              <h3>论文内容</h3>
              <span>{highlightedBlocks.size > 0 ? `高亮 ${highlightedBlocks.size} 处` : "选择右侧问题定位"}</span>
            </div>
            <article className="rulePaperView">
              {structureBlocks.length > 0 ? (
                structureBlocks.map((block) => (
                  <div
                    className={highlightedBlocks.has(Number(block.block_index)) ? "rulePaperBlock activeIssueBlock" : "rulePaperBlock"}
                    key={`${block.path}:${String(block.block_index ?? "")}`}
                    ref={(element) => {
                      if (block.block_index !== undefined) blockRefs.current[String(block.block_index)] = element;
                    }}
                  >
                    <span className="paperBlockMeta">
                      #{block.block_index ?? "-"} · {block.role || block.kind || "text"}
                    </span>
                    <p>{block.text}</p>
                  </div>
                ))
              ) : (
                <RuleExcerptFallback issue={selectedIssue} />
              )}
            </article>
          </section>
          <section className="ruleIssuePane">
            <div className="sectionHeader">
              <h3>格式检查报告</h3>
              <button type="button" onClick={onFixes} disabled={!report}>生成修复队列</button>
            </div>
            {issueGroups.map((group) => (
              <div className="issueGroup" key={group.severity}>
                <div className="issueGroupHeader">
                  <strong>{group.severity}</strong>
                  <span>{group.items.length} 项</span>
                </div>
                {group.items.slice(0, 40).map((issue) => (
                  <button
                    className={selectedIssue?.issue_id === issue.issue_id ? "ruleIssueCard active" : "ruleIssueCard"}
                    key={issue.issue_id}
                    type="button"
                    onClick={() => selectIssue(issue)}
                  >
                    <span className="issueMeta">{String(issue.status ?? "")} · {String(issue.level ?? "")}</span>
                    <strong>{String(issue.rule_id ?? "")}</strong>
                    <span>{issue.location}</span>
                    <span className="issueExcerpt">{issue.original_excerpt}</span>
                  </button>
                ))}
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
                  <span>位置</span>
                  <strong>{selectedIssue.location}</strong>
                  <span>原因</span>
                  <p>{selectedIssue.reason}</p>
                  <span>建议动作</span>
                  <p>{selectedIssue.suggested_action}</p>
                  <span>AI/修复</span>
                  <p>{selectedRule ? `${selectedRule.readiness ?? "未审计"} · ${selectedRule.ai_usage ?? "none"}` : "未运行 AI 规则审计"}</p>
                </div>
              ) : (
                <div className="emptyState">运行规则后显示可读检查报告。</div>
              )}
            </div>
          </section>
        </div>
      )}
      <details className="rawStructure">
        <summary>规则运行摘要 JSON</summary>
        <JsonPreview value={report?.batch ?? {}} />
      </details>
    </div>
  );
}

function RuleExcerptFallback({ issue }: { issue: RuleIssue | null }) {
  return (
    <div className="rulePaperBlock activeIssueBlock">
      <span className="paperBlockMeta">规则报告片段</span>
      <p>{issue?.original_excerpt ?? "暂无可定位的论文片段。先运行结构解析和规则检查。"}</p>
    </div>
  );
}

function flattenStructureBlocks(nodes: PaperStructureNode[]) {
  const blocks: Array<PaperContentItem & { text: string }> = [];
  const walk = (node: PaperStructureNode) => {
    for (const item of node.items) {
      const text = item.text || item.paragraphTexts.join("\n") || fullStructureText(item.raw);
      if (text.trim()) blocks.push({ ...item, text: text.trim() });
    }
    node.children.forEach(walk);
  };
  nodes.forEach(walk);
  const seen = new Set<string>();
  return blocks.filter((block) => {
    const key = String(block.block_index ?? block.path);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
