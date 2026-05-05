import { JsonPreview, Metric } from "../components/common";
import { extractRuleIssues } from "../lib/rules";
import type { FixPreviewPayload, PreviewPayload, RuleReportPayload } from "../types/workflow";

export function GeneratePage({
  generated,
  preview,
  ruleReport,
  fixPreview,
  downloadUrl,
  canDownload,
  canPreview,
  onGenerate,
  onPreview
}: {
  generated: Record<string, unknown> | null;
  preview: PreviewPayload | null;
  ruleReport: RuleReportPayload | null;
  fixPreview: FixPreviewPayload | null;
  downloadUrl: string;
  canDownload: boolean;
  canPreview: boolean;
  onGenerate: () => void;
  onPreview: () => void;
}) {
  const downloadRisks = buildDownloadRiskIssues(ruleReport, fixPreview);
  const blockingRiskCount = downloadRisks.filter((issue) => issue.severityRank <= 1).length;
  const generatedReady = Boolean(generated);
  const previewReady = Boolean(preview?.html);
  const downloadReady = Boolean(preview?.summary?.download_ready || canDownload);
  const previewItemCount = preview?.summary?.preview_item_count ?? "-";
  const generationStatus = String(generated?.status ?? (generatedReady ? "已生成" : "未生成"));
  const readinessText =
    downloadRisks.length === 0
      ? "当前规则报告没有待处理问题，可以生成后预览并下载。"
      : blockingRiskCount > 0
        ? "仍有阻断级风险，下载前应回到规则检查页处理。"
        : "仍有未修复或不可修复问题，下载前需要确认风险可接受。";

  return (
    <div className="panel">
      <div className="panelHeader">
        <div>
          <h2>生成下载</h2>
          <p className="panelLead">生成 DOCX 后先预览内容，确认无明显问题再下载。</p>
        </div>
        <div className="actions">
          <button type="button" onClick={onGenerate} disabled={!canPreview}>
            生成论文
          </button>
          <button type="button" onClick={onPreview} disabled={!canPreview}>
            刷新预览
          </button>
          <a className={canDownload ? "buttonLink" : "buttonLink disabled"} href={canDownload ? downloadUrl : undefined}>
            下载 DOCX
          </a>
        </div>
      </div>
      <section className="generateStatusGrid" aria-label="生成前检查与产物状态">
        <div className={blockingRiskCount > 0 ? "generateReadiness blocked" : "generateReadiness"}>
          <span className="eyebrow">生成前检查</span>
          <strong>{downloadRisks.length === 0 ? "未发现下载前风险" : `${downloadRisks.length} 个下载前风险`}</strong>
          <p>{readinessText}</p>
          <div className="metrics compactMetrics">
            <Metric label="阻断风险" value={blockingRiskCount || "-"} />
            <Metric label="待确认问题" value={downloadRisks.length || "-"} />
          </div>
        </div>
        <div className="generateReadiness">
          <span className="eyebrow">产物状态</span>
          <strong>{downloadReady ? "可下载" : generatedReady ? "已生成，待确认预览" : "等待生成"}</strong>
          <p>生成成功只代表后端已产出文件；下载前仍应结合规则复跑、验收摘要和在线预览判断。</p>
          <div className="metrics compactMetrics">
            <Metric label="生成记录" value={generationStatus} />
            <Metric label="在线预览" value={previewReady ? "已就绪" : "未就绪"} />
            <Metric label="下载状态" value={downloadReady ? "可下载" : "不可下载"} />
            <Metric label="预览块数" value={previewItemCount} />
          </div>
        </div>
      </section>
      <div className="previewShell">
        <div className="previewHeader">
          <strong>在线预览</strong>
          <span>
            {preview?.summary?.download_ready ? "生成稿可下载" : "生成稿未就绪"}
            {preview?.summary?.preview_item_count ? ` · ${preview.summary.preview_item_count} 个内容块` : ""}
          </span>
        </div>
        {preview?.html ? (
          <iframe className="previewFrame" title="论文在线预览" srcDoc={preview.html} />
        ) : (
          <div className="emptyPreview">暂时复用论文内容预览；后续接入在线 DOCX 展示方案。</div>
        )}
      </div>
      {downloadRisks.length > 0 && (
        <section className="subpanel">
          <h3>下载前风险列表</h3>
          <div className="table">
            <div className="row generateRiskRow tableHeader">
              <span>严重级别</span>
              <span>修复状态</span>
              <span>规则</span>
              <span>位置</span>
              <span>问题</span>
            </div>
            {downloadRisks.slice(0, 30).map((issue) => (
              <div className="row generateRiskRow" key={issue.id}>
                <span>{issue.severity}</span>
                <span>{issue.repairStatus}</span>
                <span>{issue.ruleId}</span>
                <span>{issue.location}</span>
                <span>{issue.title}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      <details className="rawStructure">
        <summary>生成诊断 JSON</summary>
        <JsonPreview value={generated ?? {}} />
      </details>
    </div>
  );
}

function buildDownloadRiskIssues(ruleReport: RuleReportPayload | null, fixPreview: FixPreviewPayload | null) {
  const previewStatusByTarget = buildPreviewStatusMap(fixPreview);
  return extractRuleIssues(ruleReport)
    .map((issue) => ({
      id: issue.issue_id,
      severity: issue.severity,
      severityRank: issue.severity_rank,
      ruleId: String(issue.rule_id ?? ""),
      location: issue.location,
      title: issue.title,
      repairStatus: describeRepairStatus(issue.rule_id, issue.block_indexes, previewStatusByTarget, issue.fixability)
    }));
}

function buildPreviewStatusMap(fixPreview: FixPreviewPayload | null) {
  const previewStatusByTarget = new Map<string, string>();
  for (const item of fixPreview?.result?.previews ?? []) {
    const ruleId = String(item.format_rule_id ?? item.rule_id ?? "");
    const target = String(item.block_index ?? item.field ?? "");
    previewStatusByTarget.set(`${ruleId}:${target}`, String(item.status ?? ""));
  }
  return previewStatusByTarget;
}

function describeRepairStatus(
  ruleIdValue: unknown,
  blockIndexes: number[],
  previewStatusByTarget: Map<string, string>,
  fallback: string
) {
  const ruleId = String(ruleIdValue ?? "");
  const keys = blockIndexes.length > 0 ? blockIndexes.map((blockIndex) => `${ruleId}:${String(blockIndex)}`) : [`${ruleId}:`];
  const statuses = keys.map((key) => previewStatusByTarget.get(key)).filter(Boolean);
  if (statuses.includes("preview_ready")) return "已有修复预览，需在规则页采用并复跑";
  if (statuses.length > 0) return statuses.join(" / ");
  return fallback || "未生成修复";
}
