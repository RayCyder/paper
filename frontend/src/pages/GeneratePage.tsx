import { JsonPreview } from "../components/common";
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
  const unresolvedIssues = buildUnresolvedIssues(ruleReport, fixPreview);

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
      {unresolvedIssues.length > 0 && (
        <section className="subpanel">
          <h3>未修复或不可修复问题</h3>
          <div className="table">
            {unresolvedIssues.slice(0, 30).map((issue) => (
              <div className="row issueRow" key={issue.id}>
                <span>{issue.severity}</span>
                <span>{issue.fixability}</span>
                <span>{issue.ruleId}</span>
                <span>{issue.location}</span>
                <span>{issue.title}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      <JsonPreview value={generated ?? {}} />
    </div>
  );
}

function buildUnresolvedIssues(ruleReport: RuleReportPayload | null, fixPreview: FixPreviewPayload | null) {
  const adoptedOrReady = new Set(
    (fixPreview?.result?.previews ?? [])
      .filter((item) => item.status === "preview_ready")
      .map((item) => `${String(item.format_rule_id ?? item.rule_id ?? "")}:${String(item.block_index ?? item.field ?? "")}`)
  );
  return extractRuleIssues(ruleReport)
    .filter((issue) => {
      const ruleId = String(issue.rule_id ?? "");
      if (issue.block_indexes.length === 0) return !adoptedOrReady.has(`${ruleId}:`);
      return !issue.block_indexes.some((blockIndex) => adoptedOrReady.has(`${ruleId}:${String(blockIndex)}`));
    })
    .map((issue) => ({
      id: issue.issue_id,
      severity: issue.severity,
      fixability: issue.fixability,
      ruleId: String(issue.rule_id ?? ""),
      location: issue.location,
      title: issue.title
    }));
}
