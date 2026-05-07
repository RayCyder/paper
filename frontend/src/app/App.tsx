import { useEffect, useState, type MouseEvent } from "react";
import { AiAuditPage } from "../pages/AiAuditPage";
import { AiRepairPage } from "../pages/AiRepairPage";
import { TaskStatusPanel } from "../components/tasks/TaskStatusPanel";
import { FixesPage } from "../pages/FixesPage";
import { GeneratePage } from "../pages/GeneratePage";
import { MarksPage } from "../pages/MarksPage";
import { RuleCatalogPage } from "../pages/RuleCatalogPage";
import { RuleDetailPage } from "../pages/RuleDetailPage";
import { RulesPage } from "../pages/RulesPage";
import { StructurePage } from "../pages/StructurePage";
import { StructureReviewPage } from "../pages/StructureReviewPage";
import { UploadPage } from "../pages/UploadPage";
import { stages, useWorkflowController } from "./useWorkflowController";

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

  const uploadActive = workflow.stage === "upload";
  const checkActive = workflow.stage === "structure" || workflow.stage === "structureReview" || workflow.stage === "rules";
  const repairActive = workflow.stage === "fixes" || workflow.stage === "generate";
  const canOpenCheck = Boolean(workflow.ruleReport || workflow.session);
  const canOpenRepair = Boolean(workflow.session);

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
      />

      <nav className="workflowNav" aria-label="工作台流程">
        <div className="stageGroup mainStageGroup">
          <span>主流程</span>
          <div className="stageButtons primaryFlowButtons">
            <button
              className={uploadActive ? "active" : ""}
              onClick={() => workflow.setStage("upload")}
              title="进入论文上传和历史检查报告页面，当前解析结果会保留。"
              type="button"
            >
              <strong>1</strong>
              论文上传
            </button>
            <button
              className={checkActive ? "active" : ""}
              disabled={!canOpenCheck}
              onClick={() => workflow.setStage("rules")}
              title={!canOpenCheck ? "请先上传论文并新建或选择检查报告。" : undefined}
              type="button"
            >
              <strong>2</strong>
              论文检查
            </button>
            <button
              className={repairActive ? "active" : ""}
              disabled={!canOpenRepair}
              onClick={() => workflow.setStage("fixes")}
              title={!canOpenRepair ? "请先上传论文并生成检查报告。" : undefined}
              type="button"
            >
              <strong>3</strong>
              论文修复
            </button>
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
        {workflow.stage === "structureReview" && (
          <StructureReviewPage
            item={workflow.selectedStructureReviewItem}
            review={workflow.selectedStructureReviewItem ? workflow.session?.structure_ai_reviews?.[workflow.selectedStructureReviewItem.review_id] : undefined}
            decision={workflow.selectedStructureReviewItem ? workflow.structureDecisions[workflow.selectedStructureReviewItem.review_id] : undefined}
            onBack={() => workflow.setStage("structure")}
            onRunReview={() => workflow.reviewStructureItem()}
            onSaveDecision={(status, notes, applyAiSuggestion) => {
              if (workflow.selectedStructureReviewItem) {
                workflow.saveStructureReviewDecision(workflow.selectedStructureReviewItem, status, notes, { applyAiSuggestion });
              }
            }}
            loadingActions={workflow.loadingActions}
          />
        )}
        {workflow.stage === "rules" && (
          <RulesPage
            catalog={workflow.formatRuleCatalog}
            report={workflow.ruleReport}
            structure={workflow.structure}
            aiRuleReadiness={workflow.aiRuleReadiness}
            aiEvidenceAudit={workflow.aiEvidenceAudit}
            fixQueue={workflow.fixQueue}
            onRun={workflow.runRules}
            onRunAi={workflow.runAiRules}
            onAuditAiRuleReadiness={workflow.auditAiRuleReadiness}
            onOpenCatalog={() => workflow.setStage("ruleCatalog")}
            onFixes={workflow.proposeFixes}
            onOpenFixes={() => workflow.setStage("fixes")}
            onOpenStructureReview={() => workflow.setStage("structure")}
            onAiReview={workflow.openStructureReviewItem}
            aiReviews={workflow.session?.structure_ai_reviews ?? {}}
            onDraftMark={workflow.draftRuleUserMark}
            canRun={workflow.canUseSession}
            busy={workflow.busy}
            rulesRunning={workflow.isRulesTaskRunning}
            aiRulesRunning={workflow.isAiRulesTaskRunning}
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
        {workflow.stage === "fixes" && (
          <>
            <FixesPage
              engineContract={workflow.engineContract}
              catalog={workflow.fixDefinitionCatalog}
              executionAudit={workflow.fixExecutionAudit}
              queue={workflow.fixQueue}
              preview={workflow.fixPreview}
              selectedPreviewIds={workflow.selectedPreviewIds}
              postCheckPlan={workflow.session?.fix_post_check_plan ?? workflow.repairRerun?.application?.post_check_plan ?? null}
              repairRerun={workflow.repairRerun}
              onPreview={workflow.previewFixes}
              onReloadCatalog={() => {
                void workflow.loadFixDefinitionCatalog();
                void workflow.loadFixExecutionAudit();
              }}
              onApplyPreview={workflow.applyPreviewFixes}
              onTogglePreview={workflow.togglePreview}
              onGenerate={workflow.generate}
              canGenerate={workflow.canUseSession}
              loadingActions={workflow.loadingActions}
            />
            <GeneratePage
              engineContract={workflow.engineContract}
              generated={workflow.generated}
              preview={workflow.preview}
              structure={workflow.structure}
              downloadUrl={workflow.downloadUrl}
              canDownload={Boolean(workflow.preview?.summary?.download_ready || workflow.generated)}
              onGenerate={workflow.generate}
              onPreview={workflow.loadPreview}
              canPreview={workflow.canUseSession}
              loadingActions={workflow.loadingActions}
            />
          </>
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
        {workflow.stage === "generate" && (
          <GeneratePage
            engineContract={workflow.engineContract}
            generated={workflow.generated}
            preview={workflow.preview}
            structure={workflow.structure}
            downloadUrl={workflow.downloadUrl}
            canDownload={Boolean(workflow.preview?.summary?.download_ready || workflow.generated)}
            onGenerate={workflow.generate}
            onPreview={workflow.loadPreview}
            canPreview={workflow.canUseSession}
            loadingActions={workflow.loadingActions}
          />
        )}
      </section>
    </main>
  );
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
