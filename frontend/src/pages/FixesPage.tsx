import { useMemo } from "react";
import { LoadingButton, Metric, SummaryCard } from "../components/common";
import { GeneratedWorkflowPanel } from "./GeneratePage";
import type {
  EngineContractPayload,
  FixDefinitionCatalogItem,
  FixDefinitionCatalogPayload,
  FixExecutionAuditPayload,
  FixPostCheckPlanPayload,
  FixPreviewPayload,
  FixQueuePayload,
  GeneratedWorkflowPayload,
  PreviewPayload,
  RepairRerunPayload,
  StructurePayload
} from "../types/workflow";

export function FixesPage({
  engineContract,
  catalog,
  executionAudit,
  queue,
  preview,
  selectedPreviewIds,
  postCheckPlan,
  repairRerun,
  generated,
  generatedPreview,
  structure,
  downloadUrl,
  canDownload,
  onPreview,
  onGeneratedPreview,
  onReloadCatalog,
  onApplyPreview,
  onTogglePreview,
  onGenerate,
  onOpenRules,
  onOpenUpload,
  canGenerate,
  isGenerateTaskRunning,
  isReviewGeneratedTaskRunning,
  isValidateTaskRunning,
  isApplyPreviewRerunTaskRunning,
  loadingActions
}: {
  engineContract: EngineContractPayload | null;
  catalog: FixDefinitionCatalogPayload | null;
  executionAudit: FixExecutionAuditPayload | null;
  queue: FixQueuePayload | null;
  preview: FixPreviewPayload | null;
  selectedPreviewIds: string[];
  postCheckPlan: FixPostCheckPlanPayload | null;
  repairRerun: RepairRerunPayload | null;
  generated: GeneratedWorkflowPayload | null;
  generatedPreview: PreviewPayload | null;
  structure: StructurePayload | null;
  downloadUrl: string;
  canDownload: boolean;
  onPreview: () => void;
  onGeneratedPreview: () => void;
  onReloadCatalog: () => void;
  onApplyPreview: () => void;
  onTogglePreview: (previewId: string) => void;
  onGenerate: () => void;
  onOpenRules?: () => void;
  onOpenUpload?: () => void;
  canGenerate: boolean;
  isGenerateTaskRunning: boolean;
  isReviewGeneratedTaskRunning: boolean;
  isValidateTaskRunning: boolean;
  isApplyPreviewRerunTaskRunning: boolean;
  loadingActions: Record<string, boolean>;
}) {
  const catalogSummary = catalog?.summary ?? {};
  const executionSummary = executionAudit?.summary ?? {};
  const fixDslContract = engineContract?.fix_dsl_contract;
  const summary = preview?.result?.summary ?? {};
  const previews = preview?.result?.previews ?? [];
  const selectedCount = selectedPreviewIds.length;
  const queueItems = queue?.queue.items ?? [];
  const statusCounts = summary.status_counts as Record<string, unknown> | undefined;
  const previewReadyCount = readNumber(statusCounts?.preview_ready);
  const skippedCount = readNumber(statusCounts?.skipped);
  const fixRows = useMemo(
    () => buildFixRows(queueItems, previews, catalog?.items ?? []),
    [queueItems, previews, catalog?.items]
  );
  const repairableRows = fixRows.filter((item) => item.repairable);
  const generationOnlyRows = fixRows.filter((item) => item.generationOnly);
  const blockedRows = fixRows.filter((item) => !item.repairable && !item.generationOnly);
  const queueCount = fixRows.length || Number(queue?.queue.queue_count ?? 0);
  const visiblePostCheckPlan = postCheckPlan ?? repairRerun?.application?.post_check_plan ?? null;
  const generatedReady = Boolean(generated);
  const runningState = buildRepairRunningState({
    isGenerateTaskRunning: isGenerateTaskRunning || Boolean(loadingActions["generate.document"]),
    isReviewGeneratedTaskRunning,
    isValidateTaskRunning,
    isApplyPreviewRerunTaskRunning: isApplyPreviewRerunTaskRunning || Boolean(loadingActions["fixes.applyPreview"]),
    isPreviewReloading: Boolean(loadingActions["generate.preview.reload"])
  });

  return (
    <div className="panel">
      <div className="panelHeader">
        <div>
          <h2>论文修复</h2>
          <p className="panelLead">主流程聚焦生成修复版论文；规则修复和格式修复随生成流程执行，内容修复作为可选确认流程。</p>
        </div>
        <div className="actions repairPrimaryActions" aria-label="修复处理主动作">
          <LoadingButton
            type="button"
            onClick={() => onGenerate()}
            disabled={!canGenerate}
            loading={loadingActions["generate.document"]}
            loadingLabel="生成中"
          >
            {generatedReady ? "重新生成修复版" : "生成修复版论文"}
          </LoadingButton>
        </div>
      </div>

      <section className="repairHero" aria-label="论文修复主流程">
        <div>
          <span>当前重点</span>
          <strong>生成修复版论文</strong>
          <p>先生成 DOCX，再查看生成后规则对比、在线预览和下载状态；内容语义改动只在用户展开并确认后写入。</p>
        </div>
        <div className="repairHeroSteps">
          <p>1. 自动应用规则与格式修复</p>
          <p>2. 生成修复版论文</p>
          <p>3. 复跑检查并展示新增/未解决问题</p>
        </div>
      </section>

      {runningState && (
        <section className="repairRunningNotice" role="status" aria-live="polite">
          <span className="repairRunningSpinner" aria-hidden="true" />
          <div>
            <strong>{runningState.title}</strong>
            <p>{runningState.detail}</p>
          </div>
        </section>
      )}

      <details className="subpanel repairStatusPanel">
        <summary>
          <div>
            <strong>修复状态</strong>
            <span>{queueCount || 0} 项待处理，{repairableRows.length || previewReadyCount || 0} 项可选内容建议</span>
          </div>
        </summary>
        <section className="repairProgress" aria-label="修复处理进度">
          <div>
            <span>待处理问题</span>
            <strong>{queueCount || "-"}</strong>
            <p>来自检查报告，生成时进入规则/格式修复流程。</p>
          </div>
          <div>
            <span>可选内容建议</span>
            <strong>{repairableRows.length || previewReadyCount || "-"}</strong>
            <p>展开内容修复后逐项确认，未确认则不改语义内容。</p>
          </div>
          <div>
            <span>生成稿修复</span>
            <strong>{generationOnlyRows.length || "-"}</strong>
            <p>仅在生成 DOCX 时处理，不回写源稿或结构事实。</p>
          </div>
          <div>
            <span>未能修复</span>
            <strong>{blockedRows.length || skippedCount || "-"}</strong>
            <p>保留在下方列表，供人工判断或转为标记。</p>
          </div>
          <div>
            <span>已确认内容</span>
            <strong>{selectedCount || "-"}</strong>
            <p>需要执行应用后才会写入内容 overlay 并复查。</p>
          </div>
        </section>
      </details>

      {!queue && !generatedReady && (
        <div className="notice warningNotice">请先从检查报告页点击进入论文修复，再在这里逐项确认内容问题。</div>
      )}
      {!queue && generatedReady && (
        <div className="notice">修复版论文已生成；当前没有可选内容修复队列，请优先查看下方复查风险和下载状态。</div>
      )}
      <GeneratedWorkflowPanel
        embedded
        view="compare"
        generated={generated}
        preview={generatedPreview}
        structure={structure}
        downloadUrl={downloadUrl}
        canDownload={canDownload}
        canPreview={canGenerate}
        onGenerate={onGenerate}
        onPreview={onGeneratedPreview}
        onOpenRules={onOpenRules}
        onOpenUpload={onOpenUpload}
        loadingActions={loadingActions}
      />

      <details className="subpanel optionalRepairPanel">
        <summary>
          <div>
            <strong>内容修复建议</strong>
          </div>
        </summary>
        <div className="optionalRepairIntro">
          <p className="optionalRepairMeta">
            可选流程，{repairableRows.length || previewReadyCount || 0} 项可确认，{selectedCount} 项已确认。
          </p>
          <p>内容修复只处理语义改写或 AI/规则建议内容。默认不执行，用户确认后才会被应用到后续生成。</p>
          <div className="actions">
            <LoadingButton
              type="button"
              onClick={onPreview}
              disabled={!queue}
              loading={loadingActions["fixes.preview"]}
              loadingLabel="建议生成中"
            >
              生成内容修复建议
            </LoadingButton>
            <LoadingButton
              type="button"
              onClick={onApplyPreview}
              disabled={selectedCount === 0}
              loading={loadingActions["fixes.applyPreview"]}
              loadingLabel="应用中"
            >
              应用已确认内容修复
            </LoadingButton>
          </div>
        </div>
        <div className="fixIssueList">
          {repairableRows.length === 0 && <div className="emptyPreview">暂无可确认的内容修复建议</div>}
          {repairableRows.slice(0, 30).map((item) => (
            <FixIssueCard
              key={item.id}
              item={item}
              selected={selectedPreviewIds.includes(item.previewId)}
              onToggle={() => onTogglePreview(item.previewId)}
            />
          ))}
        </div>
      </details>

      {blockedRows.length > 0 && (
        <details className="subpanel optionalRepairPanel">
          <summary>
            <div>
              <strong>未能修复的问题</strong>
              <span>{blockedRows.length} 项需要人工判断或转为主动标记</span>
            </div>
          </summary>
          <div className="fixIssueList">
            {blockedRows.slice(0, 30).map((item) => (
              <FixIssueCard key={item.id} item={item} selected={false} onToggle={() => undefined} />
            ))}
          </div>
        </details>
      )}

      <details className="rawStructure">
        <summary>后置复跑计划</summary>
        <PostCheckPlanPanel plan={visiblePostCheckPlan} />
      </details>

      <details className="rawStructure">
        <summary>修复能力诊断</summary>
        <LoadingButton
          type="button"
          onClick={onReloadCatalog}
          loading={loadingActions["fixes.catalog.reload"] || loadingActions["fixes.executionAudit.reload"]}
          loadingLabel="刷新中"
        >
          刷新修复库诊断
        </LoadingButton>
        <div className="metrics">
          <Metric label="修复规则" value={catalogSummary.rule_count} />
          <Metric label="覆盖规则" value={catalogSummary.format_rule_count} />
          <Metric label="定义有效" value={catalogSummary.definition_valid} />
          <Metric label="自动应用" value={catalogSummary.auto_apply_count} />
          <Metric label="AI 候选" value={catalogSummary.ai_fix_candidate_count} />
          <Metric label="需确认" value={catalogSummary.human_approval_required_count} />
        </div>
        <section className="subpanel fixDslDiagnostic" aria-label="修复 DSL 执行契约诊断">
          <div className="panelHeader">
            <div>
              <h3>修复 DSL 执行契约</h3>
              <p className="panelLead">来自后端引擎契约；本页只展示审批门禁和后置复查来源，不解释 Markdown 修复表格。</p>
            </div>
          </div>
          <div className="metrics compactMetrics">
            <Metric label="契约状态" value={fixDslContract?.status ?? "-"} />
            <Metric label="预览后应用" value={fixDslContract?.auto_apply_after_preview_count ?? 0} />
            <Metric label="AI 审批" value={fixDslContract?.ai_approval_required_count ?? 0} />
            <Metric label="人工审批" value={fixDslContract?.human_approval_required_count ?? 0} />
          </div>
          <div className="catalogOverview">
            <FixDslDistribution title="修复审批门禁" items={contractEntries(fixDslContract?.approval_policy_counts)} />
            <FixDslDistribution title="修复后置复查" items={contractEntries(fixDslContract?.post_check_counts)} />
            <FixDslDistribution title="修复执行车道" items={contractEntries(fixDslContract?.execution_lane_counts)} />
          </div>
        </section>
        {(catalog || executionAudit) && (
          <div className="split">
            <SummaryCard title="修复库风险" value={catalogSummary.risk_counts} />
            <SummaryCard title="操作类型" value={catalogSummary.operation_type_counts} />
            <SummaryCard title="策略分布" value={catalogSummary.strategy_counts} />
            <SummaryCard title="执行车道" value={executionSummary.execution_lane_counts} />
          </div>
        )}
      </details>

      {repairRerun && (
        <div className="split">
          <SummaryCard title="应用" value={repairRerun.application} />
          <SummaryCard title="生成" value={repairRerun.generation} />
          <SummaryCard title="验收" value={repairRerun.validation} />
          <SummaryCard title="复跑" value={repairRerun.comparison} />
        </div>
      )}
    </div>
  );
}

function buildRepairRunningState({
  isGenerateTaskRunning,
  isReviewGeneratedTaskRunning,
  isValidateTaskRunning,
  isApplyPreviewRerunTaskRunning,
  isPreviewReloading
}: {
  isGenerateTaskRunning: boolean;
  isReviewGeneratedTaskRunning: boolean;
  isValidateTaskRunning: boolean;
  isApplyPreviewRerunTaskRunning: boolean;
  isPreviewReloading: boolean;
}): { title: string; detail: string } | null {
  if (isApplyPreviewRerunTaskRunning) {
    return {
      title: "正在应用内容修复并复跑",
      detail: "正在写入已确认内容修复、重新生成修复版论文，并复核生成稿。"
    };
  }
  if (isGenerateTaskRunning) {
    return {
      title: "正在生成修复版论文",
      detail: "正在应用规则/格式修复并生成 DOCX，完成后会继续进入生成稿复核。"
    };
  }
  if (isReviewGeneratedTaskRunning) {
    return {
      title: "正在复核生成稿",
      detail: "正在执行生成后规则对比与结构差异检查；这一步耗时较长时请保持当前页面等待。"
    };
  }
  if (isValidateTaskRunning || isPreviewReloading) {
    return {
      title: "正在刷新生成稿状态",
      detail: "正在检查生成稿预览、下载入口和交付状态。"
    };
  }
  return null;
}

function FixDslDistribution({ title, items }: { title: string; items: Array<[string, unknown]> }) {
  return (
    <div className="catalogDistribution">
      <h3>{title}</h3>
      <div>
        {items.slice(0, 8).map(([label, count]) => (
          <p key={label}>
            <span>{label}</span>
            <strong>{String(count ?? 0)}</strong>
          </p>
        ))}
        {!items.length && <p><span>暂无数据</span><strong>-</strong></p>}
      </div>
    </div>
  );
}

function contractEntries(counts: Record<string, unknown> | undefined): Array<[string, unknown]> {
  return Object.entries(counts ?? {}).sort((left, right) => Number(right[1] ?? 0) - Number(left[1] ?? 0));
}

function PostCheckPlanPanel({ plan }: { plan: FixPostCheckPlanPayload | null }) {
  if (!plan) {
    return (
      <section className="subpanel postCheckPlanPanel">
        <div className="panelHeader">
          <div>
            <h3>后置复跑计划</h3>
            <p className="panelLead">应用修复并复跑后，这里展示由修复 DSL 生成的规则复查和审计复查范围。</p>
          </div>
        </div>
        <div className="notice">尚未生成后置复跑计划。生成修复版论文或应用已确认内容修复后，这里会展示复跑范围。</div>
      </section>
    );
  }

  const ruleChecks = plan.rule_checks ?? [];
  const auditChecks = plan.audit_checks ?? [];
  const students = plan.students ?? [];
  const skipped = plan.skipped_post_check_sources ?? [];

  return (
    <section className="subpanel postCheckPlanPanel">
      <div className="panelHeader">
        <div>
          <h3>后置复跑计划</h3>
          <p className="panelLead">复跑范围来自引擎修复 DSL 的 post_checks；前端只展示计划，不自行判断规则。</p>
        </div>
      </div>
      <div className="metrics compactMetrics">
        <Metric label="计划状态" value={plan.status ?? "-"} />
        <Metric label="涉及学生" value={plan.student_count ?? students.length} />
        <Metric label="规则复查" value={ruleChecks.length} />
        <Metric label="审计复查" value={auditChecks.length} />
      </div>
      <div className="postCheckGrid">
        <PostCheckList title="规则复查项" items={ruleChecks} emptyText="暂无规则复查项" />
        <PostCheckList title="审计复查项" items={auditChecks} emptyText="暂无审计复查项" />
      </div>
      {students.length > 0 && (
        <div className="postCheckStudents" aria-label="后置复跑学生范围">
          {students.slice(0, 6).map((item, index) => (
            <article key={`${item.student ?? "student"}-${index}`}>
              <strong>{item.student || "未命名学生"}</strong>
              <span>修复预览：{(item.preview_ids ?? []).join(", ") || "-"}</span>
              <span>关联规则：{(item.format_rule_ids ?? []).join(", ") || "-"}</span>
            </article>
          ))}
        </div>
      )}
      {skipped.length > 0 && (
        <div className="notice warningNotice">有 {skipped.length} 个修复来源未进入复跑计划，请查看应用诊断。</div>
      )}
    </section>
  );
}

function PostCheckList({ title, items, emptyText }: { title: string; items: string[]; emptyText: string }) {
  return (
    <div className="postCheckList">
      <span>{title}</span>
      {items.length === 0 ? (
        <p>{emptyText}</p>
      ) : (
        <ul>
          {items.slice(0, 12).map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

type FixIssueRow = {
  id: string;
  previewId: string;
  ruleId: string;
  fixRuleId: string;
  status: string;
  risk: string;
  location: string;
  before: string;
  after: string;
  reason: string;
  description: string;
  repairable: boolean;
  generationOnly: boolean;
};

function FixIssueCard({
  item,
  selected,
  onToggle
}: {
  item: FixIssueRow;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <article className={`fixIssueCard ${item.repairable ? "" : "disabled"}`}>
      <div className="fixIssueHeader">
        <div>
          <strong>{item.description || item.ruleId || "未命名违规问题"}</strong>
          <span>{item.ruleId}</span>
        </div>
        <button
          type="button"
          className={selected ? "selectedAction" : ""}
          disabled={!item.repairable}
          onClick={onToggle}
        >
          {item.repairable ? (selected ? "已确认" : "确认此内容") : "未能修复"}
        </button>
      </div>
      <dl className="fixIssueMeta">
        <div>
          <dt>位置</dt>
          <dd>{item.location || "-"}</dd>
        </div>
        <div>
          <dt>风险</dt>
          <dd>{item.risk || "-"}</dd>
        </div>
        <div>
          <dt>状态</dt>
          <dd>{item.status || "-"}</dd>
        </div>
        <div>
          <dt>修复方案</dt>
          <dd>{item.fixRuleId || "-"}</dd>
        </div>
      </dl>
      <div className="fixDiffGrid">
        <div>
          <span>当前内容</span>
          <p>{item.before || "-"}</p>
        </div>
        <div>
          <span>{item.repairable ? "建议内容" : "未能修复原因"}</span>
          <p>{item.repairable ? item.after || "-" : item.reason || item.after || "-"}</p>
        </div>
      </div>
    </article>
  );
}

function buildFixRows(
  queueItems: Array<Record<string, unknown>>,
  previews: Array<Record<string, unknown>>,
  catalogItems: Array<FixDefinitionCatalogItem>
): Array<FixIssueRow> {
  const descriptions = new Map(
    catalogItems.map((item) => [String(item.format_rule_id ?? item.id ?? ""), String(item.notes?.[0] ?? item.strategy ?? "")])
  );
  const previewRows = previews.map((item, index) => {
    const status = readString(item.status);
    const ruleId = readString(item.format_rule_id ?? item.rule_id);
    return {
      id: readString(item.preview_id) || `preview-${index}`,
      previewId: readString(item.preview_id),
      ruleId,
      fixRuleId: readString(item.fix_rule_id),
      status,
      risk: readString(item.risk),
      location: readString(item.block_index ?? item.field ?? item.owner ?? item.role),
      before: readString(item.before),
      after: readString(item.after),
      reason: readString(item.reason),
      description: descriptions.get(ruleId) ?? readString(item.strategy),
      repairable: status === "preview_ready" && Boolean(readString(item.preview_id)),
      generationOnly: status === "generation_only"
    };
  });
  if (previewRows.length > 0) return previewRows;

  return queueItems.map((item, index) => {
    const ruleId = readString(item.rule_id ?? item.format_rule_id);
    return {
      id: readString(item.task_id ?? item.fix_id ?? item.rule_id) || `queue-${index}`,
      previewId: "",
      ruleId,
      fixRuleId: readString(item.fix_rule_id),
      status: "待生成预览",
      risk: readString(item.risk),
      location: readString(item.block_index ?? item.field ?? item.target),
      before: readString(item.current ?? item.before ?? item.actual),
      after: "",
      reason: "尚未生成可确认的修复预览",
      description: descriptions.get(ruleId) ?? readString(item.issue_type ?? item.description),
      repairable: false,
      generationOnly: false
    };
  });
}

function readString(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function readNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}
