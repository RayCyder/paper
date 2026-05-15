import { useEffect, useState, type MouseEvent } from "react";
import { AiAuditPage } from "../pages/AiAuditPage";
import { AiRepairPage } from "../pages/AiRepairPage";
import { TaskStatusPanel } from "../components/tasks/TaskStatusPanel";
import { FixesPage } from "../pages/FixesPage";
import { MarksPage } from "../pages/MarksPage";
import { RuleCatalogPage } from "../pages/RuleCatalogPage";
import { RuleDetailPage } from "../pages/RuleDetailPage";
import { RulesPage } from "../pages/RulesPage";
import { StructurePage } from "../pages/StructurePage";
import { StructureReviewPage } from "../pages/StructureReviewPage";
import { UploadPage } from "../pages/UploadPage";
import { stages, useWorkflowController } from "./useWorkflowController";

const mainStages = stages
  .filter((item) => item.group === "main" && !["generate", "download"].includes(item.id))
  .sort((a, b) => a.order - b.order);
const supportStages = stages.filter((item) => item.group === "support").sort((a, b) => a.order - b.order);

export default function App() {
  const workflow = useWorkflowController();
  const currentStage = stages.find((item) => item.id === workflow.stage) ?? stages[0];
  const [supportOpen, setSupportOpen] = useState(currentStage.group === "support");

  useEffect(() => {
    if (currentStage.group === "support") {
      setSupportOpen(true);
    }
  }, [currentStage.group]);

  useEffect(() => {
    if (currentStage.group !== "main") return;
    if (canStayOnMainStage(workflow.stage, workflow)) return;
    const fallback = fallbackMainStage(workflow.stage, workflow);
    if (workflow.stage !== fallback) workflow.setStage(fallback);
  }, [
    currentStage.group,
    workflow.stage,
    workflow.session?.session_id,
    workflow.session?.status,
    workflow.session?.structure_application?.gate_status,
    workflow.structureApplication?.gate_status,
    workflow.structureConfirmation?.gate_status,
    workflow.ruleReport,
    workflow.generated,
    workflow.preview,
    workflow.repairRerun,
    workflow.fixQueue,
    workflow.fixPreview,
    workflow.isRulesTaskRunning,
    workflow.isGenerateTaskRunning,
    workflow.isReviewGeneratedTaskRunning,
    workflow.isValidateTaskRunning,
    workflow.isApplyPreviewRerunTaskRunning,
    workflow.isParseTaskRunning,
    workflow.isStructureAiReviewTaskRunning
  ]);

  return (
    <main className="shell" onClickCapture={markClickedButton}>
      <header className="topbar">
        <div>
          <h1>论文格式化工作台</h1>
          <p>{workflow.documentRecord?.filename ?? "等待上传 Word 论文"}</p>
        </div>
        <div className="status">
          <span>{workflow.session?.status ?? "未开始"}</span>
          {workflow.busy && <span className="activeActionStatus">{workflow.activeActionLabel || "处理中"}</span>}
        </div>
      </header>
      {workflow.busy && (
        <div className="loadingBar" aria-label={workflow.activeActionLabel || "处理中"}>
          <span />
        </div>
      )}

      <TaskStatusPanel
        task={workflow.lastTask}
        taskId={workflow.lastTaskId}
        history={workflow.taskHistory}
        autoRefresh={workflow.isTaskPolling}
        onRetryStructureAiReview={workflow.retryStructureAiReview}
        retryStructureAiReviewDisabled={workflow.busy || workflow.isStructureAiReviewTaskRunning}
      />

      <nav className="workflowNav" aria-label="工作台流程">
        <div className="stageGroup mainStageGroup">
          <span>主流程</span>
          <div className="stageButtons primaryFlowButtons">
            {mainStages.map((item, index) => {
              const disabled = !canOpenMainStage(item.id, workflow);
              const visibleOrder = index + 1;
              return (
                <button
                  key={item.id}
                  className={workflow.stage === item.id ? "active" : ""}
                  disabled={disabled}
                  onClick={() => workflow.setStage(item.id)}
                  title={disabled ? disabledMainStageTitle(item.id, workflow) : item.description}
                  type="button"
                >
                  <strong>{visibleOrder}</strong>
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
        <details
          className="stageGroup supportStageGroup"
          open={supportOpen}
          onToggle={(event) => setSupportOpen(event.currentTarget.open)}
        >
          <summary>辅助工作区</summary>
          <div className="stageButtons supportStageButtons">
            {supportStages.map((item) => (
              <button
                key={item.id}
                className={workflow.stage === item.id ? "active" : ""}
                onClick={() => workflow.setStage(item.id)}
                type="button"
              >
                {item.label}
              </button>
            ))}
          </div>
        </details>
      </nav>

      {workflow.error && <div className="error">{workflow.error}</div>}

      <section className="workspace">
        {workflow.stage === "upload" && (
          <UploadPage
            onUpload={workflow.upload}
            onStartParse={workflow.startParse}
            onSelectSession={workflow.selectSession}
            busy={workflow.busy}
            loadingActions={workflow.loadingActions}
            documentRecord={workflow.documentRecord}
            sessions={workflow.documentSessions}
            documentShareUrl={workflow.documentShareUrl}
            sessionShareUrl={workflow.sessionShareUrl}
            activeSessionId={workflow.session?.session_id}
            uploadNotice={workflow.uploadNotice}
          />
        )}
        {workflow.stage === "structure" && (
          <StructurePage
            structure={workflow.structure}
            report={workflow.ruleReport}
            canConfirm={workflow.canUseSession}
            onReload={() => workflow.loadStructure()}
            onResumeParse={workflow.resumeParse}
            onConfirm={workflow.confirmStructure}
            onApplyConfirmation={workflow.applyStructureConfirmation}
            onExportRevisionMarks={workflow.exportStructureRevisionMarks}
            onDraftMark={workflow.draftRuleUserMark}
            onAiReview={workflow.openStructureReviewItem}
            decisions={workflow.structureDecisions}
            aiReviews={workflow.session?.structure_ai_reviews ?? {}}
            confirmation={workflow.structureConfirmation}
            application={workflow.structureApplication}
            revisionMarks={workflow.structureRevisionMarks}
            lastTask={workflow.lastTask}
            taskHistory={workflow.taskHistory}
            autoRefresh={workflow.isTaskPolling}
            onDecisionChange={workflow.updateStructureDecision}
            loadingActions={workflow.loadingActions}
          />
        )}
        {workflow.stage === "rules" && (
          <RulesPage
            catalog={workflow.formatRuleCatalog}
            report={workflow.ruleReport}
            structure={workflow.structure}
            aiRuleReadiness={workflow.aiRuleReadiness}
            onRun={workflow.runRules}
            onAuditAiRuleReadiness={workflow.auditAiRuleReadiness}
            onOpenCatalog={() => workflow.setStage("ruleCatalog")}
            onOpenStructure={() => workflow.setStage("structure")}
            onAiReview={workflow.openStructureReviewItem}
            aiReviews={workflow.session?.structure_ai_reviews ?? {}}
            canRun={workflow.canUseSession && !workflow.isParseTaskRunning && !workflow.isStructureAiReviewTaskRunning}
            runDisabledReason={rulesRunDisabledReason(workflow)}
            busy={workflow.busy}
            rulesRunning={workflow.isRulesTaskRunning}
            aiRuleReadinessRunning={workflow.isAiRuleReadinessTaskRunning}
            loadingActions={workflow.loadingActions}
          />
        )}
        {workflow.stage === "ruleCatalog" && (
          <RuleCatalogPage
            engineContract={workflow.engineContract}
            catalog={workflow.formatRuleCatalog}
            onReloadEngineContract={workflow.loadEngineContract}
            onReload={workflow.loadFormatRuleCatalog}
            onOpenRule={workflow.openFormatRuleDetail}
            onDraftRule={workflow.draftFormatRule}
            loadingActions={workflow.loadingActions}
            onBack={() => workflow.setStage("rules")}
          />
        )}
        {workflow.stage === "ruleDetail" && (
          <RuleDetailPage
            detail={workflow.formatRuleDetail}
            selectedRuleId={workflow.selectedRuleId}
            onBack={() => workflow.setStage("ruleCatalog")}
            onReload={() => workflow.loadFormatRuleDetail()}
            onSave={workflow.saveFormatRuleDetail}
            onTest={workflow.testFormatRuleDetail}
            testResult={workflow.formatRuleTest}
            testDatasets={workflow.formatRuleTestDatasets}
            canTest={Boolean(workflow.session)}
            loadingActions={workflow.loadingActions}
          />
        )}
        {workflow.stage === "ai" && (
          <AiAuditPage
            aiRuleReadiness={workflow.aiRuleReadiness}
            aiEvidenceAudit={workflow.aiEvidenceAudit}
            aiLaneAudit={workflow.aiLaneAudit}
            onAuditAiRuleReadiness={workflow.auditAiRuleReadiness}
            onAuditAiEvidence={workflow.auditAiEvidence}
            onAuditAiLanes={workflow.auditAiLanes}
            canAuditEvidence={Boolean(workflow.fixQueue)}
            canAuditLanes={workflow.canUseSession}
            loadingActions={workflow.loadingActions}
          />
        )}
        {workflow.stage === "aiRepair" && (
          <AiRepairPage
            queue={workflow.fixQueue}
            preview={workflow.fixPreview}
            aiEvidenceAudit={workflow.aiEvidenceAudit}
            onAiPreview={workflow.previewAiFixes}
            onAuditAiEvidence={workflow.auditAiEvidence}
            onOpenFixes={() => workflow.setStage("fixes")}
            loadingActions={workflow.loadingActions}
          />
        )}
        {["fixes", "generate", "download"].includes(workflow.stage) && (
          <FixesPage
            engineContract={workflow.engineContract}
            catalog={workflow.fixDefinitionCatalog}
            executionAudit={workflow.fixExecutionAudit}
            queue={workflow.fixQueue}
            preview={workflow.fixPreview}
            selectedPreviewIds={workflow.selectedPreviewIds}
            postCheckPlan={workflow.session?.fix_post_check_plan ?? workflow.repairRerun?.application?.post_check_plan ?? null}
            repairRerun={workflow.repairRerun}
            generated={workflow.generated}
            generatedPreview={workflow.preview}
            structure={workflow.structure}
            downloadUrl={workflow.downloadUrl}
            canDownload={Boolean(workflow.preview?.summary?.download_ready || workflow.generated)}
            onPreview={workflow.previewFixes}
            onGeneratedPreview={workflow.loadPreview}
            onReloadCatalog={() => {
              void workflow.loadFixDefinitionCatalog();
              void workflow.loadFixExecutionAudit();
            }}
            onApplyPreview={workflow.applyPreviewFixes}
            onTogglePreview={workflow.togglePreview}
            onGenerate={workflow.generate}
            onOpenRules={() => workflow.setStage("rules")}
            canGenerate={canOpenMainStage("fixes", workflow)}
            loadingActions={workflow.loadingActions}
          />
        )}
        {workflow.stage === "marks" && (
          <MarksPage
            candidates={workflow.userMarks}
            draftExport={workflow.candidateDraftExport}
            draftReplay={workflow.candidateDraftReplay}
            patchPreview={workflow.candidatePatchPreview}
            reviewPackage={workflow.candidateReviewPackage}
            promotionPlan={workflow.candidatePromotionPlan}
            mergePackage={workflow.candidateMergePackage}
            mergeAcceptance={workflow.candidateMergeAcceptance}
            draft={workflow.userMarkDraft}
            canCreate={workflow.canUseSession}
            onCreate={workflow.createUserMark}
            onReload={workflow.loadUserMarks}
            onReview={workflow.reviewUserMarkCandidate}
            onExportDrafts={workflow.exportUserMarkDrafts}
            onReplayDrafts={workflow.replayUserMarkDrafts}
            onPreviewPatches={workflow.previewUserMarkPatches}
            onExportReviewPackage={workflow.exportUserMarkReviewPackage}
            onPlanPromotion={workflow.planUserMarkPromotion}
            onBuildMergePackage={workflow.buildUserMarkMergePackage}
            onGateMergeAcceptance={workflow.gateUserMarkMergeAcceptance}
            loadingActions={workflow.loadingActions}
          />
        )}
      </section>
      {workflow.selectedStructureReviewItem && (
        <StructureReviewPage
          item={workflow.selectedStructureReviewItem}
          review={workflow.session?.structure_ai_reviews?.[workflow.selectedStructureReviewItem.review_id]}
          decision={workflow.structureDecisions[workflow.selectedStructureReviewItem.review_id]}
          onBack={workflow.closeStructureReviewItem}
          onRunReview={() => workflow.reviewStructureItem()}
          onSaveDecision={(status, notes, applyAiSuggestion) => {
            if (workflow.selectedStructureReviewItem) {
              workflow.saveStructureReviewDecision(workflow.selectedStructureReviewItem, status, notes, { applyAiSuggestion });
            }
          }}
          loadingActions={workflow.loadingActions}
        />
      )}
    </main>
  );
}

function canOpenMainStage(stage: string, workflow: ReturnType<typeof useWorkflowController>) {
  const backendOpen = canUseBackendStageState(stage, workflow);
  if (backendOpen !== null) return backendOpen;
  if (stage === "upload") return true;
  if (stage === "structure") return Boolean(workflow.session || workflow.structure);
  if (stage === "rules") {
    return (
      Boolean(workflow.session) &&
      !workflow.isParseTaskRunning &&
      !workflow.isStructureAiReviewTaskRunning &&
      isStructureReadyForRules(workflow)
    );
  }
  if (stage === "fixes") {
    return (
      Boolean(workflow.session) &&
      !workflow.isParseTaskRunning &&
      !workflow.isStructureAiReviewTaskRunning &&
      (hasUsableRuleReport(workflow) || hasFixesWorkspace(workflow)) &&
      !hasStructureBlockers(workflow)
    );
  }
  return true;
}

function canStayOnMainStage(stage: string, workflow: ReturnType<typeof useWorkflowController>) {
  const backendStay = canStayWithBackendStageState(stage, workflow);
  if (backendStay !== null) return backendStay;
  if (stage === "upload") return true;
  if (stage === "structure") return canOpenMainStage("structure", workflow);
  if (stage === "rules") {
    if (!workflow.session) return false;
    if (workflow.isParseTaskRunning || workflow.isStructureAiReviewTaskRunning) return false;
    if (canStayOnMainStage("fixes", workflow)) return false;
    return (
      isStructureReadyForRules(workflow)
      || workflow.isRulesTaskRunning
      || isRulesOrLaterStatus(String(workflow.session?.status ?? ""))
    );
  }
  if (["fixes", "generate", "download"].includes(stage)) {
    if (!workflow.session) return false;
    if (workflow.isParseTaskRunning || workflow.isStructureAiReviewTaskRunning) return false;
    return (
      canOpenMainStage("fixes", workflow)
      || Boolean(workflow.fixQueue || workflow.fixPreview)
      || Boolean(workflow.generated || workflow.preview || workflow.repairRerun)
      || workflow.isGenerateTaskRunning
      || workflow.isReviewGeneratedTaskRunning
      || workflow.isValidateTaskRunning
      || workflow.isApplyPreviewRerunTaskRunning
      || isFixesOrLaterStatus(String(workflow.session?.status ?? ""))
    );
  }
  return true;
}

function fallbackMainStage(stage: string, workflow: ReturnType<typeof useWorkflowController>): "upload" | "structure" | "rules" | "fixes" {
  const backendFallback = backendRecommendedMainStage(workflow);
  if (backendFallback) return backendFallback;
  if (!workflow.session?.session_id) return "upload";
  if (canStayOnMainStage("fixes", workflow)) {
    return "fixes";
  }
  if (["fixes", "generate", "download", "rules"].includes(stage) && canStayOnMainStage("rules", workflow)) {
    return "rules";
  }
  if ((stage === "rules" || stage === "fixes" || stage === "generate" || stage === "download") && canOpenMainStage("structure", workflow)) {
    return "structure";
  }
  return "upload";
}

function backendStageState(workflow: ReturnType<typeof useWorkflowController>) {
  return workflow.workflowStageState ?? workflow.session?.workflow_stage_state ?? workflow.structure?.workflow_stage_state ?? null;
}

function normalizeBackendMainStage(stage: string | undefined, workflow: ReturnType<typeof useWorkflowController>) {
  if (!stage) return "";
  if (stage === "generate" || stage === "download") return "fixes";
  const aliases = backendStageState(workflow)?.aliases ?? {};
  return String(aliases[stage as keyof typeof aliases] || stage);
}

function canUseBackendStageState(stage: string, workflow: ReturnType<typeof useWorkflowController>) {
  const state = backendStageState(workflow);
  if (!state) return null;
  if (stage === "upload") return true;
  const normalized = normalizeBackendMainStage(stage, workflow);
  const allowed = new Set((state.allowed_stages ?? []).map((item) => normalizeBackendMainStage(item, workflow)));
  const recommended = normalizeBackendMainStage(state.recommended_stage, workflow);
  const current = normalizeBackendMainStage(state.current_stage, workflow);
  return allowed.has(normalized) || recommended === normalized || current === normalized;
}

function canStayWithBackendStageState(stage: string, workflow: ReturnType<typeof useWorkflowController>) {
  const state = backendStageState(workflow);
  if (!state) return null;
  if (stage === "upload") return true;
  const normalized = normalizeBackendMainStage(stage, workflow);
  const allowed = new Set((state.allowed_stages ?? []).map((item) => normalizeBackendMainStage(item, workflow)));
  return allowed.has(normalized) || normalizeBackendMainStage(state.current_stage, workflow) === normalized;
}

function backendRecommendedMainStage(
  workflow: ReturnType<typeof useWorkflowController>
): "" | "structure" | "rules" | "fixes" {
  const state = backendStageState(workflow);
  if (!state) return "";
  const recommended = normalizeBackendMainStage(state.recommended_stage, workflow);
  if (recommended === "structure" || recommended === "rules" || recommended === "fixes") return recommended;
  return "";
}

function disabledMainStageTitle(stage: string, workflow?: ReturnType<typeof useWorkflowController>) {
  if (stage === "structure") return "请先上传论文并新建或选择解析流程。";
  if (stage === "rules" && !workflow?.session) return "请先上传论文，并点击新建检查报告或选择历史检查报告。";
  if (stage === "rules" && workflow?.isParseTaskRunning) return "结构解析执行中，请等待 chaptermap 生成。";
  if (stage === "rules" && workflow?.isStructureAiReviewTaskRunning) return "结构 AI 自动复核执行中，请先等待当前结构复核完成。";
  if (stage === "rules") return "请先完成结构 AI 自动复核，并基于复核后结构完成正文内容复核。";
  if (stage === "fixes" && !workflow?.session) return "请先进入一个检查报告。";
  if (stage === "fixes" && workflow?.isParseTaskRunning) return "结构解析执行中，完成规则检查后才能修复论文。";
  if (stage === "fixes" && workflow?.isStructureAiReviewTaskRunning) return "结构 AI 复核执行中，完成规则检查后才能修复论文。";
  if (stage === "fixes" && workflow && hasStructureBlockers(workflow)) return "结构复核仍有阻断项，确认后才能修复论文。";
  if (stage === "fixes") return "请先完成规则检查报告。";
  return "请先完成前置流程。";
}

function rulesRunDisabledReason(workflow: ReturnType<typeof useWorkflowController>) {
  if (workflow.isParseTaskRunning) return "结构解析执行中，完成后才能检查规则。";
  if (workflow.isStructureAiReviewTaskRunning) return "结构 AI 复核执行中，完成后才能检查规则。";
  if (!workflow.canUseSession) return "请先上传论文并新建或选择解析流程。";
  if (!isStructureReadyForRules(workflow)) return "请先完成结构 AI 自动复核，并基于复核后结构完成正文内容复核。";
  return "";
}

function isStructureReadyForRules(workflow: ReturnType<typeof useWorkflowController>) {
  const applicationStatus = String(workflow.structureApplication?.gate_status ?? "");
  if (applicationStatus === "ready" || applicationStatus === "applied") return true;
  const sessionApplicationStatus = String(workflow.session?.structure_application?.gate_status ?? "");
  if (sessionApplicationStatus === "ready" || sessionApplicationStatus === "applied") return true;
  const confirmationStatus = String(workflow.structureConfirmation?.gate_status ?? "");
  if (confirmationStatus === "ready") return true;
  return hasUsableRuleReport(workflow);
}

function hasUsableRuleReport(workflow: ReturnType<typeof useWorkflowController>) {
  const report = workflow.ruleReport;
  if (!report) return false;
  const batchStatus = String(report.batch?.status ?? "");
  if (batchStatus === "missing_format_check_batch") return false;
  if (batchStatus.includes("blocked_by_structure_ai_review")) return false;
  if (Array.isArray(report.reports) && report.reports.length > 0) return true;
  return Boolean(report.issue_view?.issue_count || Object.keys(report.issue_view?.workflow_counts ?? {}).length > 0);
}

function hasStructureBlockers(workflow: ReturnType<typeof useWorkflowController>) {
  const workflowCounts = workflow.ruleReport?.issue_view?.workflow_counts ?? {};
  const structureCount = Number(workflowCounts["结构阻断"] ?? 0);
  return Number.isFinite(structureCount) && structureCount > 0;
}

function hasFixesWorkspace(workflow: ReturnType<typeof useWorkflowController>) {
  return Boolean(
    workflow.fixQueue
    || workflow.fixPreview
    || workflow.generated
    || workflow.preview
    || workflow.repairRerun
    || workflow.session?.generation
    || workflow.session?.validation
    || workflow.session?.generated_rule_comparison
  );
}

function isRulesOrLaterStatus(status: string) {
  if (status.startsWith("generated_rules_") || status.startsWith("generated_structure_")) return true;
  return [
    "rules_running",
    "rules_completed",
    "fixes_ready",
    "generation_running",
    "generated",
    "generation_failed",
    "validation_running",
    "validated",
    "validation_failed",
  ].includes(status);
}

function isFixesOrLaterStatus(status: string) {
  if (status.startsWith("generated_rules_") || status.startsWith("generated_structure_")) return true;
  return [
    "fixes_ready",
    "generation_running",
    "generated",
    "generation_failed",
    "validation_running",
    "validated",
    "validation_failed",
  ].includes(status);
}

function markClickedButton(event: MouseEvent<HTMLElement>) {
  const target = event.target instanceof Element ? event.target : null;
  const button = target?.closest("button");
  if (!button || button.disabled) return;
  if (button.classList.contains("isLoading")) return;
  button.classList.remove("clickSpinning");
  window.requestAnimationFrame(() => {
    button.classList.add("clickSpinning");
    window.setTimeout(() => button.classList.remove("clickSpinning"), 560);
  });
}
