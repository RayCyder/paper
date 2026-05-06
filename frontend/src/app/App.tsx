import { useEffect, useState, type MouseEvent } from "react";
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

type WorkflowController = ReturnType<typeof useWorkflowController>;

type HandoffReadiness = {
  tone: "waiting" | "ready" | "attention";
  label: string;
  detail: string;
};

export default function App() {
  const workflow = useWorkflowController();
  const currentStage = stages.find((item) => item.id === workflow.stage) ?? stages[0];
  const [supportOpen, setSupportOpen] = useState(currentStage.group === "support");
  const handoffReadiness = buildHandoffReadiness(workflow, currentStage);

  useEffect(() => {
    if (currentStage.group === "support") {
      setSupportOpen(true);
    }
  }, [currentStage.group]);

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
        currentStage={workflow.stage}
        autoRefresh={workflow.isTaskPolling}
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
            onConfirm={workflow.confirmStructure}
            onApplyConfirmation={workflow.applyStructureConfirmation}
            onExportRevisionMarks={workflow.exportStructureRevisionMarks}
            onDraftMark={workflow.draftRuleUserMark}
            decisions={workflow.structureDecisions}
            confirmation={workflow.structureConfirmation}
            application={workflow.structureApplication}
            revisionMarks={workflow.structureRevisionMarks}
            lastTask={workflow.lastTask}
            taskHistory={workflow.taskHistory}
            autoRefresh={workflow.isTaskPolling}
            onDecisionChange={workflow.updateStructureDecision}
            onAcceptAll={workflow.acceptAllStructureReviewItems}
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
            structureApplied={Boolean(workflow.structureApplication)}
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
            loadingActions={workflow.loadingActions}
          />
        )}
        {workflow.stage === "ruleCatalog" && (
          <RuleCatalogPage
            engineContract={workflow.engineContract}
            catalog={workflow.formatRuleCatalog}
            onReloadEngineContract={workflow.loadEngineContract}
            onReload={workflow.loadFormatRuleCatalog}
            loadingActions={workflow.loadingActions}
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

      {currentStage.group === "main" && (
        <WorkflowHandoff
          currentStage={currentStage}
          readiness={handoffReadiness}
          onSelectStage={workflow.setStage}
        />
      )}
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

function WorkflowHandoff({
  currentStage,
  readiness,
  onSelectStage
}: {
  currentStage: StageDefinition;
  readiness: HandoffReadiness;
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
        <div className={`handoffReadiness ${readiness.tone}`}>
          <span>交接条件</span>
          <strong>{readiness.label}</strong>
          <p>{readiness.detail}</p>
        </div>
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

function buildHandoffReadiness(workflow: WorkflowController, currentStage: StageDefinition): HandoffReadiness {
  switch (currentStage.id) {
    case "upload":
      if (hasActiveTaskKind(workflow, "parse_document")) {
        return {
          tone: "waiting",
          label: "等待解析完成",
          detail: "解析任务仍在运行，完成后再进入结构解析页审阅结果。"
        };
      }
      if (workflow.structure) {
        return {
          tone: "ready",
          label: "可进入结构解析",
          detail: "当前会话已有解析结果，可以继续审阅结构。"
        };
      }
      if (workflow.session) {
        return {
          tone: "attention",
          label: "需要等待或刷新解析",
          detail: "当前已有解析流程，但还没有读取到结构结果。"
        };
      }
      if (workflow.documentRecord) {
        return {
          tone: "attention",
          label: "需要选择解析流程",
          detail: "先选择历史解析流程，或发起新的解析任务。"
        };
      }
      return {
        tone: "attention",
        label: "需要上传论文",
        detail: "先上传 Word 论文或用分享链接恢复论文记录。"
      };
    case "structure":
      if (!workflow.structure) {
        return {
          tone: "waiting",
          label: "等待解析结果",
          detail: "结构数据尚未加载，先等待解析任务完成或刷新解析。"
        };
      }
      if (workflow.structureApplication) {
        return {
          tone: "ready",
          label: "可进入规则检查",
          detail: "结构确认结果已应用，规则检查可基于确认后的结构运行。"
        };
      }
      if (workflow.structureConfirmation) {
        return {
          tone: "attention",
          label: "需要应用确认结果",
          detail: "已提交结构确认，继续应用确认结果后再运行规则。"
        };
      }
      return {
        tone: "attention",
        label: "需要提交结构确认",
        detail: "先审阅论文阅读区和结构树，再提交结构确认。"
      };
    case "rules":
      if (!workflow.structureApplication) {
        return {
          tone: "attention",
          label: "先完成结构确认",
          detail: "规则检查应基于已应用的结构确认结果。"
        };
      }
      if (workflow.isRulesTaskRunning) {
        return {
          tone: "waiting",
          label: "规则检查中",
          detail: "等待任务完成后再阅读报告或生成待修复任务。"
        };
      }
      if (!workflow.ruleReport) {
        return {
          tone: "attention",
          label: "需要运行规则",
          detail: "先运行格式规则，生成当前论文检查报告。"
        };
      }
      if (!workflow.fixQueue) {
        return {
          tone: "attention",
          label: "需要生成待修复任务",
          detail: "报告已存在，进入修复处理前先生成修复队列。"
        };
      }
      return {
        tone: "ready",
        label: "可进入修复处理",
        detail: "当前会话已有待修复任务，可以逐项预览和确认。"
      };
    case "fixes": {
      const previewCount = workflow.fixPreview?.result?.summary?.preview_count ?? 0;
      const selectedCount = workflow.selectedPreviewIds.length;
      if (!workflow.fixQueue) {
        return {
          tone: "attention",
          label: "先生成修复队列",
          detail: "请回到规则检查页生成待修复任务。"
        };
      }
      if (!workflow.fixPreview || previewCount === 0) {
        return {
          tone: "attention",
          label: "需要生成修复预览",
          detail: "先生成 before/after 预览，再决定采用哪些修复。"
        };
      }
      if (selectedCount > 0 && !workflow.repairRerun) {
        return {
          tone: "attention",
          label: "需要应用并复跑",
          detail: `已有 ${selectedCount} 项确认采用，继续应用修复并复跑规则。`
        };
      }
      if (workflow.repairRerun) {
        return {
          tone: "ready",
          label: "可进入生成下载",
          detail: "修复复跑结果已返回，可以生成论文并查看下载前风险。"
        };
      }
      return {
        tone: "attention",
        label: "需要确认采用项",
        detail: "先逐项勾选要采用的修复，或确认无需修复后进入生成。"
      };
    }
    case "generate":
      if (workflow.preview?.summary?.download_ready) {
        return {
          tone: "ready",
          label: "可下载 DOCX",
          detail: "下载前仍应查看未解决与新增问题。"
        };
      }
      if (workflow.generated) {
        return {
          tone: "attention",
          label: "查看生成后验证",
          detail: "生成结果已返回，先阅读验证摘要和问题表格再下载。"
        };
      }
      return {
        tone: "attention",
        label: "需要生成论文",
        detail: "先触发生成任务，等待生成后验证和预览结果。"
      };
    default:
      return {
        tone: "attention",
        label: "返回主流程",
        detail: "辅助工作区不参与主流程交接条件。"
      };
  }
}

function hasActiveTaskKind(workflow: WorkflowController, kind: string): boolean {
  const tasks = [workflow.lastTask, ...workflow.taskHistory];
  return tasks.some((task) => task?.kind === kind && (task.status === "queued" || task.status === "running"));
}
