import { JsonPreview, Metric } from "../components/common";
import type { GeneratedRuleComparisonPayload, GeneratedWorkflowPayload, PreviewPayload } from "../types/workflow";

export function GeneratePage({
  generated,
  preview,
  downloadUrl,
  canDownload,
  canPreview,
  onGenerate
}: {
  generated: GeneratedWorkflowPayload | null;
  preview: PreviewPayload | null;
  downloadUrl: string;
  canDownload: boolean;
  canPreview: boolean;
  onGenerate: () => void;
  onPreview: () => void;
}) {
  const comparison = generated?.comparison ?? null;
  const verificationRows = buildGeneratedVerificationRows(comparison);
  const unresolvedRows = verificationRows.filter((item) => item.status === "仍未解决");
  const newRows = verificationRows.filter((item) => item.status === "新增问题");
  const resolvedRows = verificationRows.filter((item) => item.status === "已自动解决");
  const blockingRows = [...unresolvedRows, ...newRows];
  const blockingRiskCount = unresolvedRows.length + newRows.length;
  const generatedReady = Boolean(generated);
  const downloadReady = Boolean(preview?.summary?.download_ready || canDownload);
  const generationStatus = String(generated?.status ?? (generatedReady ? "已生成" : "未生成"));
  const comparisonStatus = String(comparison?.status ?? "未验证");
  const comparisonLabel = labelComparisonStatus(comparisonStatus, blockingRiskCount);
  const readinessText =
    !comparison
      ? "生成后会自动重新解析和检查生成稿，用对比结果确认格式问题是否被模板生成消除。"
    : blockingRiskCount === 0
        ? "生成后规则对比没有发现未解决或新增问题，可以结合验收结果下载。"
      : blockingRiskCount > 0
        ? "生成后仍有未解决或新增问题，下载前需要回到源论文、结构解析或规则检查继续处理。"
        : "生成后对比已完成。";

  return (
    <div className="panel">
      <div className="panelHeader">
        <div>
          <h2>生成下载</h2>
          <p className="panelLead">生成 DOCX 后优先查看仍未解决和新增问题，确认风险后再下载。</p>
        </div>
        <div className="actions">
          <button type="button" onClick={onGenerate} disabled={!canPreview}>
            生成论文
          </button>
          <a className={canDownload ? "buttonLink" : "buttonLink disabled"} href={canDownload ? downloadUrl : undefined}>
            下载 DOCX
          </a>
        </div>
      </div>
      <section className="generateStatusGrid issueFirstGrid" aria-label="生成后问题与产物状态">
        <div className={blockingRiskCount > 0 ? "generateReadiness blocked" : "generateReadiness"}>
          <span className="eyebrow">生成后验证</span>
          <strong>{comparison ? `${blockingRiskCount} 个需处理问题` : "等待生成后验证"}</strong>
          <p>{readinessText}</p>
          <div className="metrics compactMetrics">
            <Metric label="仍未解决" value={unresolvedRows.length || "-"} />
            <Metric label="新增问题" value={newRows.length || "-"} />
            <Metric label="已自动解决" value={resolvedRows.length || "-"} />
            <Metric label="对比状态" value={comparisonLabel} />
          </div>
        </div>
        <div className="generateReadiness">
          <span className="eyebrow">产物状态</span>
          <strong>{downloadReady ? "可下载" : generatedReady ? "已生成，待确认风险" : "等待生成"}</strong>
          <p>在线预览暂时隐藏；下载前以生成后规则对比、验收摘要和未解决/新增问题清单为准。</p>
          <div className="metrics compactMetrics">
            <Metric label="生成记录" value={generationStatus} />
            <Metric label="下载状态" value={downloadReady ? "可下载" : "不可下载"} />
            <Metric label="问题总数" value={blockingRiskCount || "-"} />
            <Metric label="预览状态" value="暂不展示" />
          </div>
        </div>
      </section>
      <section className="subpanel priorityIssuePanel">
        <div className="panelHeader compactHeader">
          <div>
            <h3>未解决与新增问题</h3>
            <p className="panelLead">下载前优先处理这些问题；已自动解决的问题折叠在下方诊断区。</p>
          </div>
          <span className={blockingRiskCount > 0 ? "statusPill blocked" : "statusPill ok"}>
            {blockingRiskCount > 0 ? `${blockingRiskCount} 个待处理` : "暂无待处理"}
          </span>
        </div>
        {blockingRows.length > 0 ? (
          <div className="table">
            <div className="row generateRiskRow tableHeader">
              <span>状态</span>
              <span>来源</span>
              <span>规则</span>
              <span>失败对象</span>
              <span>说明</span>
            </div>
            {blockingRows.slice(0, 40).map((item) => (
              <div className={`row generateRiskRow ${item.status === "新增问题" ? "newIssueRow" : "unresolvedIssueRow"}`} key={item.id}>
                <span>{item.status}</span>
                <span>{item.source}</span>
                <span>{item.ruleId}</span>
                <span>{item.failureCount}</span>
                <span>{item.description}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="emptyPreview">生成后规则对比没有发现仍未解决或新增问题。</div>
        )}
      </section>
      {resolvedRows.length > 0 && (
        <section className="subpanel">
          <details>
            <summary>已自动解决问题</summary>
            <div className="table">
              <div className="row generateRiskRow tableHeader">
                <span>状态</span>
                <span>来源</span>
                <span>规则</span>
                <span>失败对象</span>
                <span>说明</span>
              </div>
              {resolvedRows.slice(0, 40).map((item) => (
                <div className="row generateRiskRow resolvedIssueRow" key={item.id}>
                  <span>{item.status}</span>
                  <span>{item.source}</span>
                  <span>{item.ruleId}</span>
                  <span>{item.failureCount}</span>
                  <span>{item.description}</span>
                </div>
              ))}
            </div>
          </details>
        </section>
      )}
      <details className="rawStructure">
        <summary>生成诊断 JSON</summary>
        <JsonPreview value={generated ?? {}} />
      </details>
    </div>
  );
}

function labelComparisonStatus(status: string, blockingRiskCount: number) {
  if (!status || status === "未验证") return "未验证";
  if (blockingRiskCount > 0) return "有待处理";
  if (status.includes("new")) return "有新增问题";
  if (status.includes("unresolved")) return "仍有未解决";
  if (status.includes("compared") || status.includes("passed")) return "已完成";
  return status.length > 18 ? `${status.slice(0, 18)}...` : status;
}

function buildGeneratedVerificationRows(comparison: GeneratedRuleComparisonPayload | null) {
  const rows: Array<{
    id: string;
    status: "已自动解决" | "仍未解决" | "新增问题";
    source: string;
    ruleId: string;
    failureCount: string;
    description: string;
  }> = [];
  for (const result of comparison?.summary?.results ?? []) {
    const student = String(result.student ?? "论文");
    const itemComparison = result.comparison ?? {};
    for (const item of itemComparison.resolved_rules ?? []) {
      rows.push(toVerificationRow("已自动解决", student, item));
    }
    for (const item of itemComparison.unresolved_rules ?? []) {
      rows.push(toVerificationRow("仍未解决", student, firstRecord(item.generated, item.source, item)));
    }
    for (const item of itemComparison.new_failed_rules ?? []) {
      rows.push(toVerificationRow("新增问题", student, item));
    }
  }
  return rows;
}

function firstRecord(...values: unknown[]): Record<string, unknown> {
  return values.find((value): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value)) ?? {};
}

function toVerificationRow(status: "已自动解决" | "仍未解决" | "新增问题", student: string, item: Record<string, unknown>) {
  const ruleId = String(item.rule_id ?? "");
  const description = String(item.rule_description ?? item.node_id ?? "规则检查问题");
  const failureCount = String(item.failure_count ?? (Array.isArray(item.failures) ? item.failures.length : "-"));
  return {
    id: `${status}:${student}:${ruleId}:${description}:${failureCount}`,
    status,
    source: student,
    ruleId,
    failureCount,
    description
  };
}
