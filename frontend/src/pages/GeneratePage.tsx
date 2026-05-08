import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { JsonPreview, LoadingButton } from "../components/common";
import { GeneratedIssueTable } from "../components/generation/GeneratedIssueTable";
import { PaperMarkdownPreview } from "../components/structure/PaperMarkdownPreview";
import {
  buildGeneratedVerificationRows,
  buildGenerationBlockedRows,
  hasSourceReportMissing,
  labelComparisonStatus
} from "../lib/generation";
import { buildPaperStructureTree } from "../lib/structure";
import type { GeneratedWorkflowPayload, PreviewPayload, StructurePayload } from "../types/workflow";

type GeneratePageProps = {
  view?: "compare" | "download";
  generated: GeneratedWorkflowPayload | null;
  preview: PreviewPayload | null;
  structure: StructurePayload | null;
  downloadUrl: string;
  canDownload: boolean;
  canPreview: boolean;
  onGenerate: () => void;
  onPreview: () => void;
  onOpenDownload?: () => void;
  onOpenCompare?: () => void;
  onOpenRules?: () => void;
  loadingActions: Record<string, boolean>;
};

export function GeneratePage(props: GeneratePageProps) {
  return <GeneratedWorkflowPanel {...props} />;
}

export function GeneratedWorkflowPanel({
  view = "compare",
  generated,
  preview,
  structure,
  downloadUrl,
  canDownload,
  canPreview,
  onGenerate,
  onPreview,
  onOpenDownload,
  onOpenCompare,
  onOpenRules,
  loadingActions,
  embedded = false
}: GeneratePageProps & { embedded?: boolean }) {
  const comparison = generated?.comparison ?? null;
  const verificationRows = buildGeneratedVerificationRows(comparison);
  const generationBlockedRows = buildGenerationBlockedRows(generated);
  const unresolvedRows = verificationRows.filter((item) => item.status === "仍未解决");
  const newRows = verificationRows.filter((item) => item.status === "新增问题");
  const sourceUncheckedRows = verificationRows.filter((item) => item.status === "源稿未检查");
  const resolvedRows = verificationRows.filter((item) => item.status === "已自动解决");
  const blockingRows = [...generationBlockedRows, ...unresolvedRows, ...newRows, ...sourceUncheckedRows];
  const [selectedRowId, setSelectedRowId] = useState("");
  const [paperCollapsed, setPaperCollapsed] = useState(() => defaultGeneratedPaperCollapsed(embedded));
  const selectedIssue = blockingRows.find((item) => item.id === selectedRowId) ?? blockingRows[0] ?? null;
  const structureTree = useMemo(() => buildPaperStructureTree(structure), [structure]);
  const activeBlockIndexes = useMemo(() => new Set(selectedIssue?.blockIndexes ?? []), [selectedIssue]);
  const paperNodeRefs = useRef<Record<string, HTMLElement | null>>({});
  const paperBlockRefs = useRef<Record<string, HTMLElement | null>>({});
  const blockingRiskCount = generationBlockedRows.length + unresolvedRows.length + newRows.length + sourceUncheckedRows.length;
  const sourceReportMissing = hasSourceReportMissing(comparison);
  const generatedReady = Boolean(generated);
  const downloadReady = Boolean(preview?.summary?.download_ready || canDownload);
  const generationStatus = String(generated?.status ?? (generatedReady ? "已生成" : "未生成"));
  const comparisonStatus = String(comparison?.status ?? "未验证");
  const comparisonLabel = labelComparisonStatus(comparisonStatus, blockingRiskCount);
  const isDownloadView = view === "download";
  const showDownloadOnly = !embedded && isDownloadView;
  const readinessHeadline = !generatedReady
    ? "等待生成修复版论文"
    : sourceReportMissing
      ? "已生成，源报告缺失"
      : generationBlockedRows.length > 0
        ? "生成受阻，需先处理前置问题"
      : blockingRiskCount > 0
        ? `已生成，仍有 ${blockingRiskCount} 个风险`
        : "已生成，未发现新增风险";
  const readinessText =
    generationBlockedRows.length > 0
      ? generationBlockedRows[0].description
    : !comparison
      ? "生成后会自动重新解析和检查生成稿，用对比结果确认格式问题是否被模板生成消除。"
    : sourceReportMissing
      ? "源规则报告缺失，无法对比旧问题和新增问题。请先重新运行论文检查，再重新生成修复版论文。"
    : blockingRiskCount === 0
        ? "生成后规则对比没有发现未解决、新增或源稿未检查问题，可以结合验收结果下载。"
      : blockingRiskCount > 0
        ? "生成后仍有未解决、新增或源稿未检查问题，下载前需要回到源论文、结构解析或规则检查继续处理。"
      : "生成后对比已完成。";

  useEffect(() => {
    if (!blockingRows.length) {
      setSelectedRowId("");
      return;
    }
    if (!selectedRowId || !blockingRows.some((item) => item.id === selectedRowId)) {
      setSelectedRowId(blockingRows[0].id);
    }
  }, [blockingRows, selectedRowId]);

  useEffect(() => {
    const firstBlock = selectedIssue?.blockIndexes[0];
    if (firstBlock === undefined) return;
    paperBlockRefs.current[String(firstBlock)]?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [selectedIssue]);

  return (
    <div className={embedded ? "generatedWorkflowPanel" : "panel"}>
      <div className="panelHeader">
        <div>
          {embedded ? <h3>复查与下载</h3> : <h2>{isDownloadView ? "下载论文" : "对比报告"}</h2>}
          <p className="panelLead">
            {embedded
              ? "生成后自动展示规则对比、在线预览状态和 DOCX 下载入口。"
              : isDownloadView
              ? "确认修复版 DOCX 的生成状态和下载状态，下载前可回到对比报告查看风险。"
              : "生成 DOCX 后优先查看已解决、仍未解决和新增问题，确认风险后再进入下载。"}
          </p>
        </div>
        {!embedded && (
          <div className="actions">
            {isDownloadView ? (
              <>
                <LoadingButton
                  type="button"
                  onClick={() => onGenerate()}
                  disabled={!canPreview}
                  loading={loadingActions["generate.document"]}
                  loadingLabel="生成中"
                >
                  {generatedReady ? "重新生成修复版" : "生成修复版论文"}
                </LoadingButton>
                <button type="button" onClick={onOpenCompare} disabled={!onOpenCompare}>
                  查看对比报告
                </button>
                <a className={canDownload ? "buttonLink" : "buttonLink disabled"} href={canDownload ? downloadUrl : undefined}>
                  下载 DOCX
                </a>
              </>
            ) : (
              <>
                <LoadingButton
                  type="button"
                  onClick={() => onGenerate()}
                  disabled={!canPreview}
                  loading={loadingActions["generate.document"]}
                  loadingLabel="生成中"
                >
                  {generatedReady ? "重新生成修复版" : "生成修复版论文"}
                </LoadingButton>
                <button type="button" onClick={onOpenDownload} disabled={!onOpenDownload || !generatedReady}>
                  进入下载论文
                </button>
              </>
            )}
          </div>
        )}
      </div>
      {embedded && (
        <section className={`deliveryActionBar ${blockingRiskCount > 0 || sourceReportMissing ? "hasRisk" : "ready"}`} aria-label="修复版论文交付状态">
          <div className="deliverySummary">
            <span>当前结论</span>
            <strong>{readinessHeadline}</strong>
            <p>{readinessText}</p>
          </div>
          <div className="deliveryCounters" aria-label="生成后风险统计">
            <span>未解决 <strong>{unresolvedRows.length}</strong></span>
            <span>新增 <strong>{newRows.length}</strong></span>
            <span>源稿未检查 <strong>{sourceUncheckedRows.length}</strong></span>
            <span>生成受阻 <strong>{generationBlockedRows.length}</strong></span>
            <span>可下载 <strong>{downloadReady ? "是" : "否"}</strong></span>
          </div>
          <div className="actions deliveryActions">
            <LoadingButton
              type="button"
              onClick={onPreview}
              disabled={!canPreview}
              loading={loadingActions["generate.preview.reload"]}
              loadingLabel="刷新中"
            >
              刷新预览
            </LoadingButton>
            <a className={canDownload ? "buttonLink" : "buttonLink disabled"} href={canDownload ? downloadUrl : undefined}>
              下载 DOCX
            </a>
          </div>
        </section>
      )}
      {showDownloadOnly ? (
        <DownloadReadinessPanel
          downloadReady={downloadReady}
          generationStatus={generationStatus}
          comparisonLabel={comparisonLabel}
        />
      ) : (
        <section className="subpanel priorityIssuePanel">
          <div className="panelHeader compactHeader">
            <div>
              <h3>未解决、新增与源稿未检查问题</h3>
              <p className="panelLead">选择问题后查看论文内容和高亮块，用于辅助定位发生位置。</p>
            </div>
            <span className={sourceReportMissing || blockingRiskCount > 0 ? "statusPill blocked" : "statusPill ok"}>
              {generationBlockedRows.length > 0 ? "生成受阻" : sourceReportMissing ? "源报告缺失" : blockingRiskCount > 0 ? `${blockingRiskCount} 个待处理` : "暂无待处理"}
            </span>
          </div>
          {sourceUncheckedRows.length > 0 && (
            <div className="notice warningNotice sourceUncheckedAdvice">
              <strong>源稿未检查不是生成稿新增问题。</strong>
              <span>这表示源论文检查报告没有覆盖这些规则。先回到规则检查报告重新检查源论文，补齐基线后再重新生成或复查修复版论文。</span>
              {onOpenRules && (
                <button type="button" onClick={onOpenRules}>
                  回到规则检查
                </button>
              )}
            </div>
          )}
          <div className={`generatedIssueLocatorLayout ${paperCollapsed ? "generatedPaperCollapsed" : ""}`}>
            {paperCollapsed ? (
              <button
                type="button"
                className="generatedPaperRestore"
                onClick={() => setPaperCollapsed(false)}
                aria-label="展开论文内容辅助定位"
                title="展开论文内容"
              >
                论文
              </button>
            ) : (
              <GeneratedPaperLocator>
                <PaperMarkdownPreview
                  nodes={structureTree}
                  activeNodeId=""
                  activeBlockIndexes={activeBlockIndexes}
                  nodeRefs={paperNodeRefs}
                  blockRefs={paperBlockRefs}
                  title="论文内容辅助定位"
                  headerActions={(
                    <button
                      type="button"
                      className="generatedPaperCollapse"
                      onClick={() => setPaperCollapsed(true)}
                      aria-label="收起论文内容辅助定位"
                    >
                      收起论文
                    </button>
                  )}
                  onSelectNode={() => undefined}
                />
              </GeneratedPaperLocator>
            )}
            <div className="generatedIssueList">
              <GeneratedIssueTable
                rows={blockingRows}
                emptyText={
                  sourceReportMissing
                    ? "源规则报告缺失，无法对比旧问题和新增问题。"
                    : "生成后规则对比没有发现仍未解决或新增问题。"
                }
                selectedRowId={selectedIssue?.id}
                onSelectRow={(row) => setSelectedRowId(row.id)}
              />
            </div>
          </div>
        </section>
      )}
      {embedded && (
        <DownloadReadinessPanel
          downloadReady={downloadReady}
          generationStatus={generationStatus}
          comparisonLabel={comparisonLabel}
        />
      )}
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

function DownloadReadinessPanel({
  downloadReady,
  generationStatus,
  comparisonLabel
}: {
  downloadReady: boolean;
  generationStatus: string;
  comparisonLabel: string;
}) {
  return (
    <section className="subpanel downloadReadinessPanel" aria-label="下载论文状态">
      <div className="panelHeader compactHeader">
        <div>
          <h3>下载状态</h3>
          <p className="panelLead">下载入口只展示修复版论文产物状态；风险判断以对比报告为准。</p>
        </div>
        <span className={downloadReady ? "statusPill ok" : "statusPill blocked"}>
          {downloadReady ? "可下载" : "等待生成"}
        </span>
      </div>
      <div className="metrics compactMetrics">
        <div className="metric">
          <span>生成状态</span>
          <strong>{generationStatus}</strong>
        </div>
        <div className="metric">
          <span>对比状态</span>
          <strong>{comparisonLabel}</strong>
        </div>
        <div className="metric">
          <span>下载状态</span>
          <strong>{downloadReady ? "可下载" : "不可下载"}</strong>
        </div>
      </div>
      <div className="notice">
        {downloadReady
          ? "修复版论文已生成。下载前如需确认风险，先查看未解决和新增问题。"
          : "还没有可下载的修复版论文，请先生成修复版论文并等待生成后复查。"}
      </div>
    </section>
  );
}

function defaultGeneratedPaperCollapsed(embedded = false) {
  if (embedded) return true;
  return typeof window !== "undefined" && window.matchMedia("(max-width: 760px)").matches;
}

function GeneratedPaperLocator({
  children
}: {
  children: ReactNode;
}) {
  return (
    <aside className="generatedPaperLocator">
      {children}
    </aside>
  );
}
