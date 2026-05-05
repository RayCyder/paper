import { Metric } from "../common";

export function GenerationStatusCards({
  blockingRiskCount,
  unresolvedCount,
  newCount,
  resolvedCount,
  comparisonReady,
  comparisonLabel,
  readinessText,
  downloadReady,
  generatedReady,
  generationStatus
}: {
  blockingRiskCount: number;
  unresolvedCount: number;
  newCount: number;
  resolvedCount: number;
  comparisonReady: boolean;
  comparisonLabel: string;
  readinessText: string;
  downloadReady: boolean;
  generatedReady: boolean;
  generationStatus: string;
}) {
  return (
    <section className="generateStatusGrid issueFirstGrid" aria-label="生成后问题与产物状态">
      <div className={blockingRiskCount > 0 ? "generateReadiness blocked" : "generateReadiness"}>
        <span className="eyebrow">生成后验证</span>
        <strong>{comparisonReady ? `${blockingRiskCount} 个需处理问题` : "等待生成后验证"}</strong>
        <p>{readinessText}</p>
        <div className="metrics compactMetrics">
          <Metric label="仍未解决" value={unresolvedCount || "-"} />
          <Metric label="新增问题" value={newCount || "-"} />
          <Metric label="已自动解决" value={resolvedCount || "-"} />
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
  );
}
