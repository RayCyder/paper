import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { JsonPreview, LoadingButton } from "../components/common";
import { GeneratedIssueTable } from "../components/generation/GeneratedIssueTable";
import { GenerationStatusCards } from "../components/generation/GenerationStatusCards";
import { PaperMarkdownPreview } from "../components/structure/PaperMarkdownPreview";
import { buildGeneratedVerificationRows, labelComparisonStatus } from "../lib/generation";
import { buildPaperStructureTree } from "../lib/structure";
import type { GeneratedVerificationRow } from "../lib/generation";
import type { EngineContractPayload, GeneratedWorkflowPayload, PreviewPayload, StructurePayload } from "../types/workflow";

export function GeneratePage({
  engineContract,
  generated,
  preview,
  structure,
  downloadUrl,
  canDownload,
  canPreview,
  onGenerate,
  loadingActions
}: {
  engineContract: EngineContractPayload | null;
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
      <TemplateGenerationContractPanel engineContract={engineContract} />
      <section className="subpanel priorityIssuePanel">
        <div className="panelHeader compactHeader">
          <div>
            <h3>未解决与新增问题</h3>
            <p className="panelLead">左侧选择问题，右侧查看论文内容和高亮块，用于辅助定位发生位置。</p>
          </div>
          <span className={blockingRiskCount > 0 ? "statusPill blocked" : "statusPill ok"}>
            {blockingRiskCount > 0 ? `${blockingRiskCount} 个待处理` : "暂无待处理"}
          </span>
        </div>
        <div className="generatedIssueLocatorLayout">
          <div className="generatedIssueList">
            <GeneratedIssueTable
              rows={blockingRows}
              emptyText="生成后规则对比没有发现仍未解决或新增问题。"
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

function TemplateGenerationContractPanel({ engineContract }: { engineContract: EngineContractPayload | null }) {
  const template = engineContract?.template;
  const aiCapability = engineContract?.ai_capability;
  return (
    <section className="subpanel templateGenerationContract" aria-label="模板生成契约">
      <div className="sectionHeader compactHeader">
        <div>
          <h3>模板生成契约</h3>
          <p>只读展示引擎定义的生成门禁和填充车道；生成页不解释模板规则或直接修改 DOCX。</p>
        </div>
        <span className={`statusPill ${template?.status === "ready" ? "ok" : "blocked"}`}>
          {template?.status === "ready" ? "契约可用" : "等待契约"}
        </span>
      </div>
      <div className="templateContractGrid">
        <div className="contractMetric">
          <span>封面字段</span>
          <strong>{metricValue(template?.fixed_cover_field_count)}</strong>
        </div>
        <div className="contractMetric">
          <span>签名槽位</span>
          <strong>{metricValue(template?.required_signature_slot_count)}</strong>
        </div>
        <div className="contractMetric">
          <span>保留对象</span>
          <strong>{metricValue(template?.preserved_native_object_count)}</strong>
        </div>
        <div className="contractMetric">
          <span>AI 填充修复</span>
          <strong>{metricValue(aiCapability?.ai_template_fill_lane_count)}</strong>
        </div>
        <div className="contractMetric">
          <span>生成输入</span>
          <strong>{metricValue(template?.required_generation_input_count)}</strong>
        </div>
        <div className="contractMetric">
          <span>填充对象</span>
          <strong>{metricValue(template?.fill_object_count)}</strong>
        </div>
        <div className="contractMetric">
          <span>输出产物</span>
          <strong>{metricValue(template?.output_artifact_count)}</strong>
        </div>
        <div className="contractMetric">
          <span>交付门禁</span>
          <strong>{metricValue(template?.delivery_gate_count)}</strong>
        </div>
        <div className="contractMetric">
          <span>预览下载边界</span>
          <strong>{metricValue(template?.preview_download_boundary_count)}</strong>
        </div>
        <div className="contractMetric">
          <span>AI 修复边界</span>
          <strong>{metricValue(template?.ai_repair_boundary_count)}</strong>
        </div>
        <ContractDistribution title="模板生成门禁" items={contractEntries(template?.gate_policy_counts)} />
        <ContractDistribution title="模板填充车道" items={contractEntries(template?.fill_lane_counts)} />
        <ContractDistribution title="AI 填充就绪" items={contractEntries(aiCapability?.template_fill_lane_counts)} />
      </div>
    </section>
  );
}

function ContractDistribution({ title, items }: { title: string; items: Array<[string, unknown]> }) {
  return (
    <div className="contractDistribution">
      <h4>{title}</h4>
      {items.slice(0, 6).map(([label, count]) => (
        <p key={label}>
          <span>{label}</span>
          <strong>{String(count ?? 0)}</strong>
        </p>
      ))}
      {!items.length && (
        <p>
          <span>暂无数据</span>
          <strong>-</strong>
        </p>
      )}
    </div>
  );
}

function contractEntries(counts: Record<string, unknown> | undefined): Array<[string, unknown]> {
  return Object.entries(counts ?? {}).sort((left, right) => Number(right[1] ?? 0) - Number(left[1] ?? 0));
}

function metricValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "-";
  return String(value);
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
