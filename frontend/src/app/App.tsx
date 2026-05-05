import { useEffect, useState } from "react";
import { AiAuditPage } from "../pages/AiAuditPage";
import { AiRepairPage } from "../pages/AiRepairPage";
import { TaskStatusPanel } from "../components/tasks/TaskStatusPanel";
import { FixesPage } from "../pages/FixesPage";
import { GeneratePage } from "../pages/GeneratePage";
import { MarksPage } from "../pages/MarksPage";
import { RuleCatalogPage } from "../pages/RuleCatalogPage";
import { RulesPage } from "../pages/RulesPage";
import { StructurePage } from "../pages/StructurePage";
import { UploadPage } from "../pages/UploadPage";
import type { Stage } from "../types/workflow";
import type { StageDefinition } from "./workflowSupport";
import { stages, useWorkflowController } from "./useWorkflowController";

const mainStages = stages.filter((item) => item.group === "main").sort((a, b) => a.order - b.order);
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
        currentStage={workflow.stage}
        busy={workflow.busy}
        autoRefresh={workflow.isTaskPolling}
        onRefresh={() => workflow.loadTask()}
        onRefreshHistory={() => workflow.loadTaskHistory()}
      />

      <nav className="workflowNav" aria-label="工作台流程">
        <div className="stageGroup mainStageGroup">
          <span>主流程</span>
          <div className="stageButtons">
            {mainStages.map((item) => (
              <button
                key={item.id}
                className={workflow.stage === item.id ? "active" : ""}
                onClick={() => workflow.setStage(item.id)}
                type="button"
              >
                <strong>{item.order}</strong>
                {item.label}
              </button>
            ))}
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

      <section className="stageGuide" aria-label="当前阶段说明">
        <div>
          <span>{currentStage.group === "main" ? "主流程阶段" : "辅助工作区"}</span>
          <h2>{currentStage.label}</h2>
          <p>{currentStage.description}</p>
        </div>
        <dl>
          <div>
            <dt>当前目标</dt>
            <dd>{currentStage.goal}</dd>
          </div>
          <div>
            <dt>建议下一步</dt>
            <dd>{currentStage.nextAction}</dd>
          </div>
        </dl>
      </section>

      <section className="stepBoundary" aria-label="当前步骤边界">
        <div>
          <span>本页只处理</span>
          <strong>{currentStage.scope}</strong>
        </div>
        <div>
          <span>本页不处理</span>
          <strong>{currentStage.outOfScope}</strong>
        </div>
        <div>
          <span>完成后交接</span>
          <strong>{currentStage.handoff}</strong>
        </div>
      </section>

      <section className="actionOrder" aria-label="推荐操作顺序">
        <span>推荐操作顺序</span>
        <ol>
          {currentStage.actionOrder.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      </section>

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
            fixQueue={workflow.fixQueue}
            onRun={workflow.runRules}
            onAuditAiRuleReadiness={workflow.auditAiRuleReadiness}
            onOpenCatalog={() => workflow.setStage("ruleCatalog")}
            onFixes={workflow.proposeFixes}
            onOpenFixes={() => workflow.setStage("fixes")}
            onSkipFixes={() => workflow.setStage("generate")}
            onDraftMark={workflow.draftRuleUserMark}
            canRun={workflow.canUseSession}
            canUseSession={workflow.canUseSession}
            busy={workflow.busy}
            rulesRunning={workflow.isRulesTaskRunning}
            aiRuleReadinessRunning={workflow.isAiRuleReadinessTaskRunning}
          />
        )}
        {workflow.stage === "ruleCatalog" && (
          <RuleCatalogPage
            catalog={workflow.formatRuleCatalog}
            onReload={workflow.loadFormatRuleCatalog}
            onBack={() => workflow.setStage("rules")}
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
        {workflow.stage === "aiRepair" && (
          <AiRepairPage
            queue={workflow.fixQueue}
            preview={workflow.fixPreview}
            aiEvidenceAudit={workflow.aiEvidenceAudit}
            onAiPreview={workflow.previewAiFixes}
            onAuditAiEvidence={workflow.auditAiEvidence}
            onOpenFixes={() => workflow.setStage("fixes")}
          />
        )}
        {workflow.stage === "fixes" && (
          <FixesPage
            catalog={workflow.fixDefinitionCatalog}
            executionAudit={workflow.fixExecutionAudit}
            queue={workflow.fixQueue}
            preview={workflow.fixPreview}
            selectedPreviewIds={workflow.selectedPreviewIds}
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
            onGenerate={workflow.generate}
            onPreview={workflow.loadPreview}
            canPreview={workflow.canUseSession}
          />
        )}
      </section>

      {currentStage.group === "main" && (
        <WorkflowHandoff
          currentStage={currentStage}
          onSelectStage={workflow.setStage}
        />
      )}
    </main>
  );
}

function WorkflowHandoff({
  currentStage,
  onSelectStage
}: {
  currentStage: StageDefinition;
  onSelectStage: (stage: Stage) => void;
}) {
  const currentIndex = mainStages.findIndex((item) => item.id === currentStage.id);
  const previousStage = currentIndex > 0 ? mainStages[currentIndex - 1] : null;
  const nextStage = currentIndex >= 0 && currentIndex < mainStages.length - 1 ? mainStages[currentIndex + 1] : null;

  return (
    <nav className="workflowHandoff" aria-label="主流程交接">
      <div className="handoffSlot">
        <span>上一步</span>
        {previousStage ? (
          <button type="button" onClick={() => onSelectStage(previousStage.id)}>
            {previousStage.order}. {previousStage.label}
          </button>
        ) : (
          <strong>当前是第一步</strong>
        )}
      </div>
      <div className="handoffCurrent">
        <span>当前步骤</span>
        <strong>
          {currentStage.order}. {currentStage.label}
        </strong>
        <p>{currentStage.handoff}</p>
      </div>
      <div className="handoffSlot">
        <span>下一步</span>
        {nextStage ? (
          <button type="button" onClick={() => onSelectStage(nextStage.id)}>
            {nextStage.order}. {nextStage.label}
          </button>
        ) : (
          <strong>主流程已到最后一步</strong>
        )}
      </div>
    </nav>
  );
}
