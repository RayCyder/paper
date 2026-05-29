import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { JsonPreview, LoadingButton } from "../components/common";
import { GeneratedIssueTable } from "../components/generation/GeneratedIssueTable";
import { PaperMarkdownPreview } from "../components/structure/PaperMarkdownPreview";
import {
  buildGeneratedVerificationRows,
  buildGenerationBlockedRows,
  buildGeneratedManualResolutionPlan,
  buildManualResolutionFollowupSummary,
  hasSourceReportMissing,
  labelComparisonStatus
} from "../lib/generation";
import type { ManualResolutionGroup } from "../lib/generation";
import { buildPaperStructureTree, buildPaperStructureTreeFromArtifactTree } from "../lib/structure";
import type { GeneratedRuleComparisonPayload, GeneratedWorkflowPayload, PreviewPayload, StructurePayload } from "../types/workflow";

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
  onOpenUpload?: () => void;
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
  onOpenUpload,
  loadingActions,
  embedded = false
}: GeneratePageProps & { embedded?: boolean }) {
  const comparison = generated?.comparison ?? null;
  const verificationRows = buildGeneratedVerificationRows(comparison);
  const generationBlockedRows = buildGenerationBlockedRows(generated);
  const structureRows = verificationRows.filter((item) => item.status === "结构未对齐");
  const structureBuckets = useMemo(() => {
    const counts = {
      missing: 0,
      unexpected: 0,
      parent: 0,
      order: 0,
      field: 0,
      content: 0,
      caption: 0,
    };
    for (const item of structureRows) {
      if (item.ruleId.endsWith(".missing_unit")) counts.missing += 1;
      else if (item.ruleId.endsWith(".unexpected_unit")) counts.unexpected += 1;
      else if (item.ruleId.endsWith(".parent_mismatch")) counts.parent += 1;
      else if (item.ruleId.endsWith(".order_mismatch")) counts.order += 1;
      else if (item.ruleId.endsWith(".field_mismatch")) counts.field += 1;
      else if (item.ruleId.endsWith(".content_children_mismatch")) counts.content += 1;
      else if (item.ruleId.endsWith(".caption_binding_mismatch")) counts.caption += 1;
    }
    return counts;
  }, [structureRows]);
  const unresolvedRows = verificationRows.filter((item) => item.status === "仍未解决");
  const newRows = verificationRows.filter((item) => item.status === "新增问题");
  const sourceUncheckedRows = verificationRows.filter((item) => item.status === "源稿未检查");
  const resolvedRows = verificationRows.filter((item) => item.status === "已自动解决");
  const blockingRows = [...generationBlockedRows, ...structureRows, ...unresolvedRows, ...newRows, ...sourceUncheckedRows];
  const [selectedRowId, setSelectedRowId] = useState("");
  const [paperCollapsed, setPaperCollapsed] = useState(() => defaultGeneratedPaperCollapsed(embedded));
  const selectedIssue = blockingRows.find((item) => item.id === selectedRowId) ?? blockingRows[0] ?? null;
  const activeStructureNodeId = selectedIssue?.structureNodeId ?? "";
  const structureTree = useMemo(() => {
    const generatedTree = generatedPaperStructureTree(comparison);
    if (generatedTree) return buildPaperStructureTreeFromArtifactTree(generatedTree);
    return buildPaperStructureTree(structure);
  }, [comparison, structure]);
  const activeBlockIndexes = useMemo(() => new Set(selectedIssue?.blockIndexes ?? []), [selectedIssue]);
  const paperNodeRefs = useRef<Record<string, HTMLElement | null>>({});
  const paperBlockRefs = useRef<Record<string, HTMLElement | null>>({});
  const blockingRiskCount = generationBlockedRows.length + structureRows.length + unresolvedRows.length + newRows.length + sourceUncheckedRows.length;
  const sourceReportMissing = hasSourceReportMissing(comparison);
  const hardBlockingRiskCount = generationBlockedRows.length + structureRows.length;
  const manualResolutionPlan = buildGeneratedManualResolutionPlan(comparison);
  const manualResolutionGroups = manualResolutionPlan.groups;
  const manualResolutionFollowup = buildManualResolutionFollowupSummary(generated?.manual_resolution_followup);
  const generatedReady = Boolean(generated);
  const backendDownloadReady = Boolean(preview?.summary?.download_ready);
  const manualResolutionBlocksDownload = manualResolutionGroups.length > 0 && !backendDownloadReady;
  const previewItemCount = Number(preview?.summary?.preview_item_count ?? 0);
  const deliveryBlockingCount = Number(preview?.summary?.generated_comparison_blocking_count ?? 0);
  const deliveryBlockReason = String(preview?.summary?.download_block_reason ?? "");
  const deliveryBlockedByBackend = generatedReady && Boolean(preview?.summary) && !backendDownloadReady;
  const hasBlockingDeliveryRisk = hardBlockingRiskCount > 0 || sourceReportMissing || deliveryBlockingCount > 0 || deliveryBlockedByBackend;
  const downloadReady = backendDownloadReady;
  const canDownloadDocx = Boolean(backendDownloadReady && canDownload && downloadUrl);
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
      : hasBlockingDeliveryRisk
        ? `已生成，下载未就绪${deliveryBlockingCount > 0 ? `：${deliveryBlockingCount} 个门禁项` : ""}`
      : blockingRiskCount > 0
        ? `已生成，仍有 ${blockingRiskCount} 个提示`
        : "已生成，未发现新增风险";
  const readinessText =
    generationBlockedRows.length > 0
      ? generationBlockedRows[0].description
    : !comparison
      ? "生成后会自动重新解析和检查生成稿，用对比结果确认格式问题是否被模板生成消除。"
    : sourceReportMissing
      ? "源规则报告缺失，无法对比旧问题和新增问题。请先重新运行论文检查，再重新生成修复版论文。"
    : deliveryBlockedByBackend
      ? deliveryBlockingCount > 0
        ? `后端预览未授权下载，生成稿复检仍有 ${deliveryBlockingCount} 个交付门禁项。请按人工整改路径或规则报告处理后重新解析、规则检查、生成和复检。`
        : `后端预览未授权下载${deliveryBlockReason ? `（${deliveryBlockReason}）` : ""}。请先刷新预览并按后端交付门禁继续处理。`
    : !hasBlockingDeliveryRisk && blockingRiskCount === 0
        ? "生成后规则对比没有发现未解决、新增或源稿未检查问题，可以结合验收结果下载。"
    : !hasBlockingDeliveryRisk && blockingRiskCount > 0
      ? "生成后仍有未解决、新增或源稿未检查提示；这些项不再阻断下载，下载后仍建议按提示继续核对。"
      : blockingRiskCount > 0
        ? "生成后仍有结构错位等阻断风险，下载前需要回到源论文、结构解析或规则检查继续处理。"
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
    if (activeStructureNodeId) {
      paperNodeRefs.current[activeStructureNodeId]?.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    const firstBlock = selectedIssue?.blockIndexes[0];
    if (firstBlock === undefined) return;
    paperBlockRefs.current[String(firstBlock)]?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [activeStructureNodeId, selectedIssue]);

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
                <a className={canDownloadDocx ? "buttonLink" : "buttonLink disabled"} href={canDownloadDocx ? downloadUrl : undefined}>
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
            <span>结构错位 <strong>{structureRows.length}</strong></span>
            <span>新增 <strong>{newRows.length}</strong></span>
            <span>源稿未检查 <strong>{sourceUncheckedRows.length}</strong></span>
            <span>生成受阻 <strong>{generationBlockedRows.length}</strong></span>
            <span>在线预览 <strong>{previewItemCount}</strong></span>
            <span>交付下载 <strong>{canDownloadDocx ? "可下载" : "未就绪"}</strong></span>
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
            <a className={canDownloadDocx ? "buttonLink" : "buttonLink disabled"} href={canDownloadDocx ? downloadUrl : undefined}>
              下载 DOCX
            </a>
          </div>
        </section>
      )}
      {manualResolutionGroups.length > 0 && (
        <section className="subpanel manualResolutionPanel" aria-label="人工整改路径">
          <div className="panelHeader compactHeader">
            <div>
              <h3>人工整改路径</h3>
              <p className="panelLead">
                {backendDownloadReady
                  ? `剩余 ${manualResolutionPlan.manualActionCount} 项建议人工输入；当前后端允许下载，处理后仍建议重新解析、规则检查、生成和复检。`
                  : `剩余 ${manualResolutionPlan.manualActionCount} 项需要人工输入；后端下载门禁会保持未就绪，处理后需重新解析、规则检查、生成和复检。`}
              </p>
            </div>
            <span className={manualResolutionBlocksDownload ? "statusPill blocked" : "statusPill advisory"}>
              {manualResolutionBlocksDownload ? "待人工处理" : "建议人工核对"}
            </span>
          </div>
          <div className="manualResolutionGrid">
            {manualResolutionGroups.map((group) => (
              <div className="manualResolutionItem" key={group.resolutionType}>
                <span>{group.actionLabel}</span>
                <strong>{group.actionCount} 项</strong>
                <ol>
                  {manualResolutionSteps(group).map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
                {manualResolutionAiNote(group) ? <p className="manualResolutionNote">{manualResolutionAiNote(group)}</p> : null}
                {group.issues.length > 0 && (
                  <ul className="manualResolutionIssueList" aria-label="具体人工整改项">
                    {group.issues.map((issue) => (
                      <li key={`${issue.ruleId}:${issue.location}:${issue.target}`}>
                        <span>{issue.ruleId || "人工整改项"}</span>
                        {issue.location && <p>{issue.location}</p>}
                        {issue.target && <p>{issue.target}</p>}
                        {issue.expected && <p>应满足：{issue.expected}</p>}
                        {issue.actual && <p>当前情况：{issue.actual}</p>}
                        {issue.recommendation && <p>{issue.recommendation}</p>}
                      </li>
                    ))}
                  </ul>
                )}
                {(group.ruleIds.length > 0 || group.postChecks.length > 0) && (
                  <details>
                    <summary>查看规则与复核项</summary>
                    <small>规则：{manualResolutionTechnicalLabel(group.ruleIds)}</small>
                    <small>复核：{manualResolutionTechnicalLabel(group.postChecks)}</small>
                  </details>
                )}
              </div>
            ))}
          </div>
          {(onOpenUpload || onOpenRules) && (
            <div className="manualResolutionActions" aria-label="人工整改后续动作">
              {onOpenUpload && (
                <button type="button" onClick={onOpenUpload}>
                  上传修正后的源 DOCX
                </button>
              )}
              {onOpenRules && (
                <button type="button" onClick={onOpenRules}>
                  回到源规则检查
                </button>
              )}
            </div>
          )}
        </section>
      )}
      {manualResolutionFollowup && (
        <section className="subpanel manualResolutionFollowupPanel" aria-label="人工整改后验收">
          <div className="panelHeader compactHeader">
            <div>
              <h3>人工整改后验收</h3>
              <p className="panelLead">
                后端按源会话人工整改规则号和 post-check 对照当前生成稿复检；前端只展示结果，不判断规则语义。
              </p>
            </div>
            <span className={manualResolutionFollowup.status === "clear" ? "statusPill ok" : "statusPill advisory"}>
              {manualResolutionFollowup.statusLabel}
            </span>
          </div>
          <div className="manualResolutionFollowupSummary" aria-label="人工整改后验收摘要">
            <span>源人工项 <strong>{manualResolutionFollowup.sourceManualActionCount}</strong></span>
            <span>已清理 <strong>{manualResolutionFollowup.clearedSourceRuleIds.length}</strong></span>
            <span>仍剩余 <strong>{manualResolutionFollowup.remainingSourceRuleIds.length}</strong></span>
            <span>新增规则 <strong>{manualResolutionFollowup.generatedNewFailedRuleCount}</strong></span>
            <span>结构问题 <strong>{manualResolutionFollowup.generatedStructureIssueCount}</strong></span>
          </div>
          <div className="manualResolutionFollowupGrid">
            <ManualResolutionFollowupList title="源整改规则" items={manualResolutionFollowup.sourceRuleIds} />
            <ManualResolutionFollowupList title="已清理规则" items={manualResolutionFollowup.clearedSourceRuleIds} />
            <ManualResolutionFollowupList title="仍需处理规则" items={manualResolutionFollowup.remainingSourceRuleIds} />
            <ManualResolutionFollowupList title="后验收检查" items={manualResolutionFollowup.postChecks} />
          </div>
        </section>
      )}
      {showDownloadOnly ? (
        <DownloadReadinessPanel
          downloadReady={downloadReady}
          canDownload={canDownloadDocx}
          hasBlockingDeliveryRisk={hasBlockingDeliveryRisk}
          deliveryBlockReason={deliveryBlockReason}
          generationStatus={generationStatus}
          comparisonLabel={comparisonLabel}
          previewItemCount={previewItemCount}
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
          {structureRows.length > 0 && (
            <div className="notice warningNotice sourceUncheckedAdvice">
              <strong>结构未对齐优先于规则问题处理。</strong>
              <span>这表示生成稿的章节树与源论文不一致。应先回到规则检查/结构证据，处理结构错位，再继续判断格式规则是否真正被解决。</span>
              <div className="deliveryCounters" aria-label="结构错位分类统计">
                <span>缺失 <strong>{structureBuckets.missing}</strong></span>
                <span>多出 <strong>{structureBuckets.unexpected}</strong></span>
                <span>父子错位 <strong>{structureBuckets.parent}</strong></span>
                <span>顺序错位 <strong>{structureBuckets.order}</strong></span>
                <span>字段变化 <strong>{structureBuckets.field}</strong></span>
                <span>内容漂移 <strong>{structureBuckets.content}</strong></span>
              </div>
              {onOpenRules && (
                <button type="button" onClick={onOpenRules}>
                  回到规则检查
                </button>
              )}
            </div>
          )}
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
                  activeNodeId={activeStructureNodeId}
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
      {resolvedRows.length > 0 && (
        <section className="subpanel">
          <details open={blockingRiskCount === 0 && !sourceReportMissing}>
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
  canDownload,
  hasBlockingDeliveryRisk,
  deliveryBlockReason,
  generationStatus,
  comparisonLabel,
  previewItemCount
}: {
  downloadReady: boolean;
  canDownload: boolean;
  hasBlockingDeliveryRisk: boolean;
  deliveryBlockReason: string;
  generationStatus: string;
  comparisonLabel: string;
  previewItemCount: number;
}) {
  const downloadStatus = canDownload
    ? "可下载"
    : deliveryBlockReason === "generated_docx_missing"
      ? "生成产物缺失"
    : hasBlockingDeliveryRisk
      ? "阻断风险未清"
    : !downloadReady
      ? "等待生成"
    : "未就绪";
  const downloadNotice = canDownload
    ? hasBlockingDeliveryRisk
      ? "修复版论文已生成，但生成后对比仍有结构或生成阻断风险。请先处理阻断项。"
      : "修复版论文已生成，可以下载；人工整改项会继续展示为后续核对提示。"
    : deliveryBlockReason === "generated_docx_missing"
      ? "后端未找到可下载的修复版 DOCX 产物；即使生成稿复检已清，也必须重新生成或恢复产物后才能下载。"
    : downloadReady && hasBlockingDeliveryRisk
      ? "修复版论文已生成，但生成后对比仍有待处理风险。请先处理未解决、新增或源稿未检查问题。"
    : hasBlockingDeliveryRisk
      ? "后端预览未授权下载，请按交付门禁处理后再下载。"
    : "还没有可下载的修复版论文，请先生成修复版论文并等待生成后复查。";
  return (
    <section className="subpanel downloadReadinessPanel" aria-label="下载论文状态">
      <div className="panelHeader compactHeader">
        <div>
          <h3>下载状态</h3>
          <p className="panelLead">下载入口只展示修复版论文产物状态；风险判断以对比报告为准。</p>
        </div>
        <span className={canDownload ? "statusPill ok" : "statusPill blocked"}>
          {downloadStatus}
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
          <span>在线预览</span>
          <strong>{previewItemCount}</strong>
        </div>
        <div className="metric">
          <span>下载状态</span>
          <strong>{downloadStatus}</strong>
        </div>
      </div>
      <div className="notice">
        {downloadNotice}
      </div>
    </section>
  );
}

function ManualResolutionFollowupList({
  title,
  items
}: {
  title: string;
  items: string[];
}) {
  return (
    <div className="manualResolutionFollowupList">
      <span>{title}</span>
      {items.length > 0 ? (
        <ul>
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      ) : (
        <p>无</p>
      )}
    </div>
  );
}

function manualResolutionSteps(group: ManualResolutionGroup) {
  if (group.resolutionType === "manual_reference_citation_update") {
    return [
      "打开源 DOCX，找到未被正文引用的参考文献编号。",
      "如果该文献确实被论文使用，在对应正文位置补上相同的 [n] 引用。",
      "如果论文未使用该文献，从参考文献列表删除该条目。",
      "上传修正后的源 DOCX，系统会重新解析、复跑规则并做生成稿复检。"
    ];
  }
  if (group.resolutionType === "source_docx_heading_content_update" || group.ruleIds.includes("body.structure.no_empty_heading_content")) {
    return [
      "确认列出的标题下是否确实缺少正文内容。",
      "如果缺少正文，在源 DOCX 中补写正文、删除该空标题或并入相邻小节。",
      "如果源稿已有正文，回到结构解析证据修正标题/正文归属后复跑。",
      "上传修正后的源 DOCX，系统会重新解析、复跑规则并做生成稿复检。"
    ];
  }
  return [
    group.nextAction,
    "上传修正后的源 DOCX，系统会重新解析、复跑规则并做生成稿复检。"
  ].filter((step, index, steps) => Boolean(step) && steps.indexOf(step) === index);
}

function manualResolutionAiNote(group: ManualResolutionGroup) {
  if (!group.allowAiSuggestion) return "";
  if (group.resolutionType === "manual_reference_citation_update") {
    return "AI 只能辅助建议引用放置位置；真正写入源 DOCX 仍需人工确认。";
  }
  return "可先生成 AI 建议，最终写入必须人工批准。";
}

function manualResolutionTechnicalLabel(items: string[]) {
  return items.length > 0 ? items.join("、") : "无";
}

function defaultGeneratedPaperCollapsed(embedded = false) {
  void embedded;
  return true;
}

function generatedPaperStructureTree(comparison: GeneratedRuleComparisonPayload | null): Record<string, unknown> | null {
  for (const result of generatedComparisonResults(comparison)) {
    const tree = result.paper_structure_tree;
    if (isRecord(tree)) return tree;
  }
  return null;
}

function generatedComparisonResults(comparison: GeneratedRuleComparisonPayload | null): Array<Record<string, unknown>> {
  const results = comparison?.summary?.results;
  if (Array.isArray(results)) {
    return results.filter(isRecord);
  }
  if (isRecord(results)) {
    return Object.values(results).filter(isRecord);
  }
  return [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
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
