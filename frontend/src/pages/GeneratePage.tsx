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

export function GeneratePage({
  generated,
  preview,
  structure,
  downloadUrl,
  canDownload,
  canPreview,
  onGenerate,
  loadingActions
}: {
  generated: GeneratedWorkflowPayload | null;
  preview: PreviewPayload | null;
  structure: StructurePayload | null;
  downloadUrl: string;
  canDownload: boolean;
  canPreview: boolean;
  onGenerate: () => void;
  onPreview: () => void;
  loadingActions: Record<string, boolean>;
}) {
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
    <div className="panel">
      <div className="panelHeader">
        <div>
          <h2>生成下载</h2>
          <p className="panelLead">生成 DOCX 后优先查看仍未解决和新增问题，确认风险后再下载。</p>
        </div>
        <div className="actions">
          <LoadingButton
            type="button"
            onClick={onGenerate}
            disabled={!canPreview}
            loading={loadingActions["generate.document"]}
            loadingLabel="生成中"
          >
            生成论文
          </LoadingButton>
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
          <span>定位块</span>
          <p>{blockLabel}</p>
          <span>提示</span>
          <p>{structureTreeLength > 0 ? "论文内容来自结构解析结果；高亮仅辅助定位，正式结论以规则报告为准。" : "等待结构解析结果后显示论文内容。"}</p>
        </div>
      </div>
      {children}
    </aside>
  );
}
