import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { JsonPreview, LoadingButton } from "../components/common";
import { GeneratedIssueTable } from "../components/generation/GeneratedIssueTable";
import { GenerationStatusCards } from "../components/generation/GenerationStatusCards";
import { PaperMarkdownPreview } from "../components/structure/PaperMarkdownPreview";
import { buildGeneratedVerificationRows, hasSourceReportMissing, labelComparisonStatus } from "../lib/generation";
import { buildPaperStructureTree } from "../lib/structure";
import type { GeneratedVerificationRow } from "../lib/generation";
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
  loadingActions,
  embedded = false
}: GeneratePageProps & { embedded?: boolean }) {
  const comparison = generated?.comparison ?? null;
  const verificationRows = buildGeneratedVerificationRows(comparison);
  const unresolvedRows = verificationRows.filter((item) => item.status === "仍未解决");
  const newRows = verificationRows.filter((item) => item.status === "新增问题");
  const resolvedRows = verificationRows.filter((item) => item.status === "已自动解决");
  const blockingRows = [...unresolvedRows, ...newRows];
  const [selectedRowId, setSelectedRowId] = useState("");
  const selectedIssue = blockingRows.find((item) => item.id === selectedRowId) ?? blockingRows[0] ?? null;
  const structureTree = useMemo(() => buildPaperStructureTree(structure), [structure]);
  const activeBlockIndexes = useMemo(() => new Set(selectedIssue?.blockIndexes ?? []), [selectedIssue]);
  const paperNodeRefs = useRef<Record<string, HTMLElement | null>>({});
  const paperBlockRefs = useRef<Record<string, HTMLElement | null>>({});
  const blockingRiskCount = unresolvedRows.length + newRows.length;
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
      : blockingRiskCount > 0
        ? `已生成，仍有 ${blockingRiskCount} 个风险`
        : "已生成，未发现新增风险";
  const readinessText =
    !comparison
      ? "生成后会自动重新解析和检查生成稿，用对比结果确认格式问题是否被模板生成消除。"
    : sourceReportMissing
      ? "源规则报告缺失，无法对比旧问题和新增问题。请先重新运行论文检查，再重新生成修复版论文。"
    : blockingRiskCount === 0
        ? "生成后规则对比没有发现未解决或新增问题，可以结合验收结果下载。"
      : blockingRiskCount > 0
        ? "生成后仍有未解决或新增问题，下载前需要回到源论文、结构解析或规则检查继续处理。"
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
        <div className="actions">
          {embedded ? (
            <>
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
            </>
          ) : isDownloadView ? (
            <>
              <LoadingButton
                type="button"
                onClick={onGenerate}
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
                onClick={onGenerate}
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
              <h3>未解决与新增问题</h3>
              <p className="panelLead">左侧选择问题，右侧查看论文内容和高亮块，用于辅助定位发生位置。</p>
            </div>
            <span className={sourceReportMissing || blockingRiskCount > 0 ? "statusPill blocked" : "statusPill ok"}>
              {sourceReportMissing ? "源报告缺失" : blockingRiskCount > 0 ? `${blockingRiskCount} 个待处理` : "暂无待处理"}
            </span>
          </div>
          <div className="generatedIssueLocatorLayout">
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
            <GeneratedPaperLocator
              selectedIssue={selectedIssue}
              structureTreeLength={structureTree.length}
            >
              <PaperMarkdownPreview
                nodes={structureTree}
                activeNodeId=""
                activeBlockIndexes={activeBlockIndexes}
                nodeRefs={paperNodeRefs}
                blockRefs={paperBlockRefs}
                title="论文内容辅助定位"
                onSelectNode={() => undefined}
              />
            </GeneratedPaperLocator>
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

function GeneratedPaperLocator({
  selectedIssue,
  structureTreeLength,
  children
}: {
  selectedIssue: GeneratedVerificationRow | null;
  structureTreeLength: number;
  children: ReactNode;
}) {
  const blockLabel = selectedIssue?.blockIndexes.length
    ? `高亮块：${selectedIssue.blockIndexes.map((item) => `#${item}`).join("、")}`
    : "暂无块号证据";
  return (
    <aside className="generatedPaperLocator">
      <div className="selectedIssueDetail">
        <div className="issueDetailGrid">
          <span>当前问题</span>
          <strong>{selectedIssue ? `${selectedIssue.status} · ${selectedIssue.ruleId}` : "暂无待处理问题"}</strong>
          <span>位置</span>
          <p>{selectedIssue?.location || "未定位"}</p>
          <span>定位块</span>
          <p>{blockLabel}</p>
          <span>摘要</span>
          <p>{selectedIssue?.description || "暂无摘要"}</p>
          <span>提示</span>
          <p>{structureTreeLength > 0 ? "论文内容来自结构解析结果；高亮仅辅助定位，正式结论以规则报告为准。" : "等待结构解析结果后显示论文内容。"}</p>
        </div>
      </div>
      {children}
    </aside>
  );
}
