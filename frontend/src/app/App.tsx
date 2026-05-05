import { AiAuditPage } from "../pages/AiAuditPage";
import { TaskStatusPanel } from "../components/tasks/TaskStatusPanel";
import { FixesPage } from "../pages/FixesPage";
import { GeneratePage } from "../pages/GeneratePage";
import { MarksPage } from "../pages/MarksPage";
import { RulesPage } from "../pages/RulesPage";
import { StructurePage } from "../pages/StructurePage";
import { UploadPage } from "../pages/UploadPage";
import { stages, useWorkflowController } from "./useWorkflowController";

export default function App() {
  const workflow = useWorkflowController();

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <h1>论文格式化工作台</h1>
          <p>{workflow.documentRecord?.filename ?? "等待上传 Word 论文"}</p>
        </div>
        <div className="status">
          <span>{workflow.session?.status ?? "未开始"}</span>
          {workflow.busy && <span>处理中</span>}
        </div>
      </header>

      <TaskStatusPanel
        task={workflow.lastTask}
        taskId={workflow.lastTaskId}
        history={workflow.taskHistory}
        busy={workflow.busy}
        autoRefresh={workflow.isTaskPolling}
        onRefresh={() => workflow.loadTask()}
        onRefreshHistory={() => workflow.loadTaskHistory()}
      />

      <nav className="tabs" aria-label="工作流阶段">
        {stages.map((item) => (
          <button
            key={item.id}
            className={workflow.stage === item.id ? "active" : ""}
            onClick={() => workflow.setStage(item.id)}
            type="button"
          >
            {item.label}
          </button>
        ))}
      </nav>

      {workflow.error && <div className="error">{workflow.error}</div>}

      <section className="workspace">
        {workflow.stage === "upload" && (
          <UploadPage
            onUpload={workflow.upload}
            onStartParse={workflow.startParse}
            onSelectSession={workflow.selectSession}
            busy={workflow.busy}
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
            onConfirm={workflow.confirmStructure}
            onApplyConfirmation={workflow.applyStructureConfirmation}
            onExportRevisionMarks={workflow.exportStructureRevisionMarks}
            onDraftMark={workflow.draftRuleUserMark}
            decisions={workflow.structureDecisions}
            confirmation={workflow.structureConfirmation}
            application={workflow.structureApplication}
            revisionMarks={workflow.structureRevisionMarks}
            onDecisionChange={workflow.updateStructureDecision}
            onAcceptAll={workflow.acceptAllStructureReviewItems}
          />
        )}
        {workflow.stage === "rules" && (
          <RulesPage
            catalog={workflow.formatRuleCatalog}
            report={workflow.ruleReport}
            structure={workflow.structure}
            aiRuleReadiness={workflow.aiRuleReadiness}
            aiEvidenceAudit={workflow.aiEvidenceAudit}
            onRun={workflow.runRules}
            onReloadCatalog={workflow.loadFormatRuleCatalog}
            onAuditAiRuleReadiness={workflow.auditAiRuleReadiness}
            onFixes={workflow.proposeFixes}
            onDraftMark={workflow.draftRuleUserMark}
            canRun={workflow.canUseSession}
            busy={workflow.busy}
            rulesRunning={workflow.isRulesTaskRunning}
            aiRuleReadinessRunning={workflow.isAiRuleReadinessTaskRunning}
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
          />
        )}
        {workflow.stage === "fixes" && (
          <FixesPage
            catalog={workflow.fixDefinitionCatalog}
            executionAudit={workflow.fixExecutionAudit}
            queue={workflow.fixQueue}
            preview={workflow.fixPreview}
            aiEvidenceAudit={workflow.aiEvidenceAudit}
            selectedPreviewIds={workflow.selectedPreviewIds}
            repairRerun={workflow.repairRerun}
            onPreview={workflow.previewFixes}
            onReloadCatalog={() => {
              void workflow.loadFixDefinitionCatalog();
              void workflow.loadFixExecutionAudit();
            }}
            onAiPreview={workflow.previewAiFixes}
            onAuditAiEvidence={workflow.auditAiEvidence}
            onApplyPreview={workflow.applyPreviewFixes}
            onTogglePreview={workflow.togglePreview}
            onGenerate={workflow.generate}
            canGenerate={workflow.canUseSession}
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
          />
        )}
        {workflow.stage === "generate" && (
          <GeneratePage
            generated={workflow.generated}
            preview={workflow.preview}
            downloadUrl={workflow.downloadUrl}
            canDownload={Boolean(workflow.preview?.summary?.download_ready || workflow.generated)}
            onPreview={workflow.loadPreview}
            canPreview={workflow.canUseSession}
          />
        )}
      </section>
    </main>
  );
}
