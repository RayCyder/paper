import { JsonPreview } from "../components/common";
import { GeneratedIssueTable } from "../components/generation/GeneratedIssueTable";
import { GenerationStatusCards } from "../components/generation/GenerationStatusCards";
import { buildGeneratedVerificationRows, labelComparisonStatus } from "../lib/generation";
import type { GeneratedWorkflowPayload, PreviewPayload } from "../types/workflow";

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
      <GenerationStatusCards
        blockingRiskCount={blockingRiskCount}
        unresolvedCount={unresolvedRows.length}
        newCount={newRows.length}
        resolvedCount={resolvedRows.length}
        comparisonReady={Boolean(comparison)}
        comparisonLabel={comparisonLabel}
        readinessText={readinessText}
        downloadReady={downloadReady}
        generatedReady={generatedReady}
        generationStatus={generationStatus}
      />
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
        <GeneratedIssueTable rows={blockingRows} emptyText="生成后规则对比没有发现仍未解决或新增问题。" />
      </section>
      {resolvedRows.length > 0 && (
        <section className="subpanel">
          <details>
            <summary>已自动解决问题</summary>
            <GeneratedIssueTable rows={resolvedRows} emptyText="暂无已自动解决问题。" />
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
