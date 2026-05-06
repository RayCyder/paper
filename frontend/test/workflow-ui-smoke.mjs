import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

const files = {
  app: read("src/app/App.tsx"),
  controller: read("src/app/useWorkflowController.ts"),
  workflow: read("src/app/workflowSupport.ts"),
  common: read("src/components/common.tsx"),
  taskStatusPanel: read("src/components/tasks/TaskStatusPanel.tsx"),
  uploadPage: read("src/pages/UploadPage.tsx"),
  styles: read("src/styles.css"),
  structurePage: read("src/pages/StructurePage.tsx"),
  rulesPage: read("src/pages/RulesPage.tsx"),
  ruleCatalogPage: read("src/pages/RuleCatalogPage.tsx"),
  ruleDrilldown: read("src/components/rules/RuleReportDrilldown.tsx"),
  aiAuditPage: read("src/pages/AiAuditPage.tsx"),
  rulesLib: read("src/lib/rules.ts"),
  fixesPage: read("src/pages/FixesPage.tsx"),
  aiRepairPage: read("src/pages/AiRepairPage.tsx"),
  marksPage: read("src/pages/MarksPage.tsx"),
  candidateList: read("src/components/marks/CandidateList.tsx"),
  generatePage: read("src/pages/GeneratePage.tsx"),
  generationLib: read("src/lib/generation.ts"),
  generationStatusCards: read("src/components/generation/GenerationStatusCards.tsx"),
  generatedIssueTable: read("src/components/generation/GeneratedIssueTable.tsx"),
  readme: read("README.md")
};

const checks = [
  {
    name: "workflow actions expose unified loading feedback",
    run: () => {
      assertIncludes(files.common, "LoadingButton");
      assertIncludes(files.common, "Spinner");
      assertIncludes(files.common, 'aria-busy={loading || undefined}');
      assertIncludes(files.app, "onClickCapture={markClickedButton}");
      assertIncludes(files.app, "markClickedButton");
      assertIncludes(files.app, "clickSpinning");
      assertIncludes(files.controller, "activeActions");
      assertIncludes(files.controller, "activeActionLabel");
      assertIncludes(files.controller, "loadingActions");
      assertIncludes(files.controller, "actionId:");
      assertIncludes(files.app, "activeActionStatus");
      assertIncludes(files.app, "loadingBar");
      assertIncludes(files.styles, ".spinner");
      assertIncludes(files.styles, "button.clickSpinning:not(:disabled)::before");
      assertIncludes(files.styles, "button.clickSpinning:not(:disabled)::after");
      assertIncludes(files.styles, "clickShadowFade");
      assertIncludes(files.styles, "box-shadow:");
      assertIncludes(files.styles, "@keyframes spin");
      assertIncludes(files.styles, ".loadingBar");
      assertIncludes(files.styles, "@keyframes loadingBarSlide");
      assertIncludes(files.styles, "pulseDot");
      assertIncludes(files.uploadPage, "loadingActions[\"upload.parse\"]");
      assertIncludes(files.structurePage, "loadingActions[\"structure.confirm\"]");
      assertIncludes(files.rulesPage, "loadingActions[\"rules.run\"]");
      assertIncludes(files.rulesPage, "loadingActions[\"rules.proposeFixes\"]");
      assertIncludes(files.fixesPage, "loadingActions[\"fixes.preview\"]");
      assertIncludes(files.fixesPage, "loadingActions[\"fixes.applyPreview\"]");
      assertIncludes(files.generatePage, "loadingActions[\"generate.document\"]");
      assertIncludes(files.aiAuditPage, "loadingActions[\"ai.laneAudit\"]");
      assertIncludes(files.aiRepairPage, "loadingActions[\"ai.previewFixes\"]");
      assertIncludes(files.marksPage, "loadingActions[\"marks.create\"]");
      assertIncludes(files.candidateList, "loadingActions[`marks.review.${candidateId}`]");
    }
  },
  {
    name: "upload page explains document and parse handoff",
    run: () => {
      assertIncludes(files.uploadPage, "上传解析处理台");
      assertIncludes(files.uploadPage, "buildUploadWorkflowSteps");
      assertIncludes(files.uploadPage, "论文记录");
      assertIncludes(files.uploadPage, "解析流程");
      assertIncludes(files.uploadPage, "结构交接");
      assertIncludes(files.uploadPage, "等待上传论文");
      assertIncludes(files.uploadPage, "需要选择历史流程");
      assertIncludes(files.uploadPage, "尚未发起解析");
      assertIncludes(files.uploadPage, "可交接结构解析");
      assertIncludes(files.uploadPage, "先建立论文记录，再选择历史解析流程或发起新的解析任务");
      assertIncludes(files.uploadPage, "uploadDocumentMeta");
      assertIncludes(files.uploadPage, "breakableValue");
      assertIncludes(files.uploadPage, "breakableLink");
      assertIncludes(files.uploadPage, "title={documentRecord.filename}");
      assertIncludes(files.uploadPage, "title={sessionLabel}");
      assertIncludes(files.styles, ".breakableValue");
      assertIncludes(files.styles, ".breakableLink");
      assertIncludes(files.styles, "word-break: break-word");
      assertIncludes(files.styles, ".sessionHistory button");
      assertIncludes(files.styles, "grid-template-columns: 1fr");
      assertIncludes(files.readme, "上传页解析入口处理台");
    }
  },
  {
    name: "main workflow keeps repair as standalone step",
    run: () => {
      const fixesStage = stageBlock("fixes");
      assertIncludes(fixesStage, 'group: "main"');
      assertIncludes(fixesStage, 'label: "修复处理"');
      assertIncludes(fixesStage, 'order: 4');
      assertIncludes(files.workflow, 'id: "generate"');
      assertIncludes(files.workflow, 'label: "生成下载"');
      assertIncludes(files.workflow, 'order: 5');
      assertIncludes(files.workflow, "scope:");
      assertIncludes(files.workflow, "outOfScope:");
      assertIncludes(files.workflow, "handoff:");
      assertIncludes(files.workflow, "actionOrder:");
      for (const removedWidget of ["stepBoundary", "当前步骤边界", "WorkflowEntryReadiness", "主流程进入条件", "stageGuide", "actionOrder", "推荐操作顺序"]) {
        if (files.app.includes(removedWidget)) {
          throw new Error(`removed top workflow widget returned: ${removedWidget}`);
        }
      }
      for (const removedHandoff of ["WorkflowHandoff", "workflowHandoff", "主流程交接", "handoffReadiness", "buildHandoffReadiness"]) {
        if (files.app.includes(removedHandoff)) {
          throw new Error(`bottom workflow handoff returned: ${removedHandoff}`);
        }
      }
      assertIncludes(files.readme, "结构页 UI 简化");
    }
  },
  {
    name: "support workspaces are folded behind main workflow",
    run: () => {
      assertIncludes(files.app, 'className="stageGroup supportStageGroup"');
      assertIncludes(files.app, "open={supportOpen}");
      assertIncludes(files.app, "supportOpen");
      assertIncludes(files.app, 'currentStage.group === "support"');
      assertIncludes(files.app, "<summary>辅助工作区</summary>");
      assertIncludes(files.app, "supportStageButtons");
      assertIncludes(files.workflow, 'id: "aiRepair"');
      assertIncludes(files.workflow, 'label: "AI 修复"');
      assertIncludes(files.app, "AiRepairPage");
    }
  },
  {
    name: "task status emphasizes current workflow state",
    run: () => {
      assertIncludes(files.taskStatusPanel, "当前执行：");
      assertIncludes(files.taskStatusPanel, "历史任务记录");
      assertIncludes(files.taskStatusPanel, "review_generated_document");
      assertIncludes(files.taskStatusPanel, "taskProgressFacts");
      assertIncludes(files.taskStatusPanel, "buildProgressFacts");
      assertIncludes(files.taskStatusPanel, "当前任务进度详情");
      assertIncludes(files.taskStatusPanel, "AI provider");
      assertIncludes(files.taskStatusPanel, "Prompt 类型");
      assertIncludes(files.taskStatusPanel, "timed_out_after_seconds");
      assertIncludes(files.taskStatusPanel, "content_block_count");
      assertIncludes(files.taskStatusPanel, "content_item_count");
      assertIncludes(files.taskStatusPanel, "chapter_count");
      assertIncludes(files.taskStatusPanel, "non_body_item_count");
      assertIncludes(files.taskStatusPanel, "progressFacts.map");
      assertIncludes(files.taskStatusPanel, "buildTaskGanttRows");
      assertIncludes(files.taskStatusPanel, "任务甘特图");
      assertIncludes(files.taskStatusPanel, "taskGanttRows");
      assertIncludes(files.taskStatusPanel, "selectedGanttTaskId");
      assertIncludes(files.taskStatusPanel, "onFocus={() => setSelectedGanttTaskId");
      assertIncludes(files.taskStatusPanel, "created_at");
      assertIncludes(files.taskStatusPanel, "completed_at");
      assertIncludes(files.taskStatusPanel, "formatDuration");
      assertIncludes(files.styles, ".taskProgressFacts");
      assertIncludes(files.styles, ".taskGantt");
      assertIncludes(files.styles, ".taskGanttScroller");
      assertIncludes(files.styles, ".taskGanttBar.running");
      assertIncludes(files.styles, ".taskTimeline small");
      for (const removedWorkflowProgress of ["workflowSteps", "workflowProgress", "describeWorkflowStep", "currentStage={workflow.stage}"]) {
        if (files.taskStatusPanel.includes(removedWorkflowProgress) || files.app.includes(removedWorkflowProgress)) {
          throw new Error(`duplicated task workflow progress returned: ${removedWorkflowProgress}`);
        }
      }
      for (const removedRefreshControl of ["刷新任务", "刷新时间线", "onRefreshHistory", "onRefresh={() => workflow.loadTask()}"]) {
        if (files.taskStatusPanel.includes(removedRefreshControl) || files.app.includes(removedRefreshControl)) {
          throw new Error(`manual task refresh control returned: ${removedRefreshControl}`);
        }
      }
    }
  },
  {
    name: "structure step reads as parsing review",
    run: () => {
      const structureStage = stageBlock("structure");
      assertIncludes(structureStage, 'label: "结构解析"');
      assertIncludes(structureStage, "先看解析概览和结构树");
      assertIncludes(structureStage, "确认章节和图表归属");
      assertIncludes(files.structurePage, "<h2>结构解析</h2>");
      assertIncludes(files.structurePage, "刷新解析");
      assertIncludes(files.structurePage, "继续解析");
      assertIncludes(files.structurePage, "structure.resumeParse");
      assertIncludes(files.controller, "/parse/resume");
      assertIncludes(files.controller, "session not found or expired");
      assertIncludes(files.controller, "当前解析会话不存在或已过期");
      assertIncludes(files.app, "onResumeParse={workflow.resumeParse}");
      assertIncludes(files.app, "const structureApplied = Boolean(workflow.structureApplication)");
      assertIncludes(files.app, "disabled={!canOpenMainStage(item.id, structureApplied)}");
      assertIncludes(files.app, "请先在结构解析页点击确认无误，再点击下一步。");
      assertIncludes(files.structurePage, "确认无误");
      assertIncludes(files.structurePage, "下一步");
      assertIncludes(files.structurePage, "confirmation?.gate_status !== \"ready\"");
      if (files.controller.includes('(confirmed.result as Record<string, unknown>).gate_status === "ready"')) {
        throw new Error("structure confirmation should not jump to rules before apply");
      }
      assertIncludes(files.controller, "if (!structureApplication)");
      assertIncludes(files.rulesPage, "disabled={!structureApplied || !report}");
      assertIncludes(files.rulesPage, "disabled={!canUseSession || !structureApplied}");
      assertIncludes(files.structurePage, "structureMaintenanceActions");
      assertIncludes(files.structurePage, "structureGovernanceAction");
      assertIncludes(files.structurePage, "退修项转标记");
      assertIncludes(files.structurePage, "onAiReview");
      assertIncludes(files.structurePage, "AI 结构复核摘要");
      assertIncludes(files.structurePage, "AI复核");
      assertIncludes(files.controller, "structure.aiReview");
      assertIncludes(files.controller, "/structure/ai-review");
      assertIncludes(files.controller, "reviewStructureItem");
      assertIncludes(files.taskStatusPanel, "AI 复核结构项");
      assertIncludes(files.common, "LoadingButton");
      assertIncludes(files.structurePage, "structureOverview");
      assertIncludes(files.structurePage, "论文阅读区和结构树");
      assertIncludes(files.structurePage, "parseTaskStatus?.title");
      assertIncludes(files.structurePage, "latestTaskByKind(\"parse_document\"");
      assertIncludes(files.structurePage, "解析任务仍在运行");
      assertIncludes(files.structurePage, "content_map_running");
      assertIncludes(files.structurePage, "chapter_map_running");
      assertIncludes(files.structurePage, "ai_provider_call_start");
      assertIncludes(files.structurePage, "buildParseProgressCountFacts");
      assertIncludes(files.structurePage, "content_block_count");
      assertIncludes(files.structurePage, "content_item_count");
      assertIncludes(files.structurePage, "chapter_count");
      assertIncludes(files.structurePage, "non_body_item_count");
      assertIncludes(files.structurePage, "解析任务长时间无更新");
      assertIncludes(files.structurePage, "activeTaskStaleMinutes");
      assertIncludes(files.structurePage, "这不是正常短暂等待");
      assertIncludes(files.structurePage, "解析任务失败");
      assertIncludes(files.structurePage, "autoRefresh");
      assertIncludes(files.app, "lastTask={workflow.lastTask}");
      assertIncludes(files.app, "taskHistory={workflow.taskHistory}");
      assertIncludes(files.app, "autoRefresh={workflow.isTaskPolling}");
      assertIncludes(files.structurePage, "先审阅论文阅读区和结构树，再确认结构是否可用于规则检查和生成下载");
      if (files.structurePage.includes("StructureReviewList") || files.structurePage.includes("待复核解析项")) {
        throw new Error("structure page still renders the review-item list");
      }
      for (const removedSummary of ["确认摘要", "确认阻断", "派生摘要", "派生产物"]) {
        if (files.structurePage.includes(removedSummary)) {
          throw new Error(`structure page still renders bottom summary: ${removedSummary}`);
        }
      }
      if (files.structurePage.includes("原始结构 JSON") || files.structurePage.includes("<JsonPreview value={structure?.chapter_map")) {
        throw new Error("structure page still renders raw structure JSON");
      }
      if (files.structurePage.includes('aria-label="解析任务状态"') || files.structurePage.includes('className={`parseTaskStatus')) {
        throw new Error("structure page still renders a duplicate parse task status panel");
      }
    }
  },
  {
    name: "rules page stays focused on report and handoff",
    run: () => {
      assertIncludes(files.rulesPage, "fixQueue");
      assertIncludes(files.rulesPage, "onOpenFixes");
      assertIncludes(files.rulesPage, "onSkipFixes");
      assertIncludes(files.rulesPage, "生成待修复任务");
      assertIncludes(files.rulesPage, "进入修复处理");
      assertIncludes(files.rulesPage, "进入生成");
      assertIncludes(files.rulesPage, "规则检查处理台");
      assertIncludes(files.rulesPage, "buildRuleWorkflowSteps");
      assertIncludes(files.rulesPage, "检查输入");
      assertIncludes(files.rulesPage, "报告结果");
      assertIncludes(files.rulesPage, "修复交接");
      assertIncludes(files.rulesPage, "先完成结构确认");
      assertIncludes(files.rulesPage, "尚未运行规则");
      assertIncludes(files.rulesPage, "待修复任务未生成");
      assertIncludes(files.rulesPage, "诊断与高级操作");
      assertIncludes(files.rulesPage, "AiRuleReadinessSummary");
      assertIncludes(files.rulesPage, "逐项修复交给修复处理页");
      assertOrder(files.rulesPage, "诊断与高级操作", "<AiRuleReadinessSummary readiness={aiRuleReadiness} />");
    }
  },
  {
    name: "AI audit only flags actionable rule readiness",
    run: () => {
      assertIncludes(files.aiAuditPage, "filterActionableAiRuleReadinessItems");
      assertIncludes(files.aiAuditPage, "actionableRules");
      assertIncludes(files.aiAuditPage, "需处理的 AI 规则");
      assertIncludes(files.rulesLib, "filterActionableAiRuleReadinessItems");
      assertIncludes(files.rulesLib, 'readiness === "needs_rule_design_repair"');
      assertIncludes(files.rulesLib, "issueCount > 0 || warningCount > 0");
      if (files.aiAuditPage.includes('readiness !== "ready"')) {
        throw new Error("AI audit page should not treat every ready_for_* readiness as not ready");
      }
    }
  },
  {
    name: "rule catalog stays read-only and scannable",
    run: () => {
      assertIncludes(files.ruleCatalogPage, "辅助工作区的只读目录");
      assertIncludes(files.ruleCatalogPage, "规则库页面边界");
      assertIncludes(files.ruleCatalogPage, "本页只做");
      assertIncludes(files.ruleCatalogPage, "本页不做");
      assertIncludes(files.ruleCatalogPage, "不检查当前论文");
      assertIncludes(files.ruleCatalogPage, "不生成修复队列");
      assertIncludes(files.ruleCatalogPage, "不写入正式规则库");
      assertIncludes(files.ruleCatalogPage, "规则库目录分布");
      assertIncludes(files.ruleCatalogPage, "引擎契约健康检查");
      assertIncludes(files.ruleCatalogPage, "只读展示后端汇总的模板、格式规则、修复 DSL 和执行器状态");
      assertIncludes(files.ruleCatalogPage, "刷新引擎契约");
      assertIncludes(files.ruleCatalogPage, "engineContract?.checks?.template_exists");
      assertIncludes(files.ruleCatalogPage, "结构解析契约");
      assertIncludes(files.ruleCatalogPage, "engineContract?.structure?.artifact_count");
      assertIncludes(files.ruleCatalogPage, "engineContract?.structure?.evidence_artifact_count");
      assertIncludes(files.ruleCatalogPage, "engineContract?.structure?.parse_phase_count");
      assertIncludes(files.ruleCatalogPage, "engineContract?.structure?.review_gate_count");
      assertIncludes(files.ruleCatalogPage, "结构产物阶段");
      assertIncludes(files.ruleCatalogPage, "engineContract?.structure?.artifact_phase_counts");
      assertIncludes(files.ruleCatalogPage, "模板填充契约");
      assertIncludes(files.ruleCatalogPage, "AI 能力契约");
      assertIncludes(files.ruleCatalogPage, "engineContract?.template?.fixed_cover_field_count");
      assertIncludes(files.ruleCatalogPage, "engineContract?.template?.required_signature_slot_count");
      assertIncludes(files.ruleCatalogPage, "engineContract?.template?.delivery_gate_count");
      assertIncludes(files.ruleCatalogPage, "engineContract?.template?.output_artifact_count");
      assertIncludes(files.ruleCatalogPage, "engineContract?.ai_capability?.structure_lane_count");
      assertIncludes(files.ruleCatalogPage, "engineContract?.ai_capability?.ai_primary_rule_count");
      assertIncludes(files.ruleCatalogPage, "模板填充车道");
      assertIncludes(files.ruleCatalogPage, "模板生成门禁");
      assertIncludes(files.ruleCatalogPage, "AI 能力判定车道");
      assertIncludes(files.ruleCatalogPage, "AI 能力使用方式");
      assertIncludes(files.ruleCatalogPage, "AI 能力就绪状态");
      assertIncludes(files.ruleCatalogPage, "engineContract?.template?.fill_lane_counts");
      assertIncludes(files.ruleCatalogPage, "engineContract?.template?.gate_policy_counts");
      assertIncludes(files.ruleCatalogPage, "engineContract?.ai_capability?.analysis_lane_counts");
      assertIncludes(files.ruleCatalogPage, "engineContract?.ai_capability?.ai_usage_counts");
      assertIncludes(files.ruleCatalogPage, "AI 规则入库门禁");
      assertIncludes(files.ruleCatalogPage, "engineContract?.ai_rule_readiness?.status");
      assertIncludes(files.ruleCatalogPage, "engineContract?.ai_rule_readiness?.rule_count");
      assertIncludes(files.ruleCatalogPage, "engineContract?.ai_rule_readiness?.issue_counts");
      assertIncludes(files.ruleCatalogPage, "engineContract?.ai_rule_readiness?.warning_counts");
      assertIncludes(files.ruleCatalogPage, "AI 规则执行引擎");
      assertIncludes(files.ruleCatalogPage, "AI 规则治理告警");
      assertIncludes(files.ruleCatalogPage, "engineContract?.checks?.format_rules_valid");
      assertIncludes(files.ruleCatalogPage, "engineContract?.checks?.fix_definition_valid");
      assertIncludes(files.ruleCatalogPage, "engineContract?.checks?.fix_execution_supported");
      assertIncludes(files.ruleCatalogPage, "修复 DSL 执行契约");
      assertIncludes(files.ruleCatalogPage, "engineContract?.fix_dsl_contract?.status");
      assertIncludes(files.ruleCatalogPage, "修复审批门禁");
      assertIncludes(files.ruleCatalogPage, "修复后置复查");
      assertIncludes(files.controller, "loadEngineContract");
      assertIncludes(files.controller, 'apiGet<EngineContractPayload>("/api/engine-contract")');
      assertIncludes(files.app, "engineContract={workflow.engineContract}");
      assertIncludes(files.app, "onReloadEngineContract={workflow.loadEngineContract}");
      assertIncludes(files.ruleCatalogPage, "规则判定车道");
      assertIncludes(files.ruleCatalogPage, "规则修复意图");
      assertIncludes(files.ruleCatalogPage, "engineContract?.format_rules?.analysis_lane_counts");
      assertIncludes(files.ruleCatalogPage, "engineContract?.format_rules?.fix_intent_lane_counts");
      assertIncludes(files.ruleCatalogPage, "分类目录");
      assertIncludes(files.ruleCatalogPage, "执行方式");
      assertIncludes(files.ruleCatalogPage, "AI 使用方式");
      assertIncludes(files.ruleCatalogPage, "AI 就绪状态");
      assertIncludes(files.ruleCatalogPage, "判定车道");
      assertIncludes(files.ruleCatalogPage, "修复意图");
      assertIncludes(files.ruleCatalogPage, "后置复查");
      assertIncludes(files.ruleCatalogPage, "规则条目只读目录");
      assertIncludes(files.ruleCatalogPage, "ruleCatalogCards");
      assertIncludes(files.ruleCatalogPage, "repairCoverageLabel");
      assertIncludes(files.ruleCatalogPage, "返回规则检查");
      if (files.ruleCatalogPage.includes("运行规则") || files.ruleCatalogPage.includes("生成待修复任务")) {
        throw new Error("rule catalog page contains current-paper workflow actions");
      }
      assertIncludes(files.readme, "规则库只读页目录化体验");
      assertIncludes(files.readme, "规则库页只展示正式格式规则库");
    }
  },
  {
    name: "rule report issue cards hand off to repair page",
    run: () => {
      assertIncludes(files.ruleDrilldown, "onOpenFixes");
      assertIncludes(files.ruleDrilldown, "进入修复处理页预览并确认");
      assertIncludes(files.ruleDrilldown, "生成待修复任务");
      assertIncludes(files.ruleDrilldown, "进入修复处理");
    }
  },
  {
    name: "workflow controller routes repair work to repair step",
    run: () => {
      assertIncludes(files.app, "onSkipFixes");
      assertIncludes(files.app, "onGenerate={workflow.generate}");
      assertIncludes(files.app, "generated={workflow.generated}");
      assertIncludes(files.app, "preview={workflow.preview}");
      assertIncludes(files.controller, 'setStage("fixes")');
      assertIncludes(files.workflow, 'id: "generate"');
      assertIncludes(files.taskStatusPanel, "复核生成稿");
    }
  },
  {
    name: "fixes page keeps AI repair outside the main repair page",
    run: () => {
      assertIncludes(files.fixesPage, "repairPrimaryActions");
      assertIncludes(files.fixesPage, "修复处理主动作");
      assertIncludes(files.fixesPage, "repairProgress");
      assertIncludes(files.fixesPage, "修复处理进度");
      assertIncludes(files.fixesPage, "待处理");
      assertIncludes(files.fixesPage, "可预览修复");
      assertIncludes(files.fixesPage, "已确认采用");
      assertIncludes(files.fixesPage, "生成一键修复预览");
      assertIncludes(files.fixesPage, "应用已确认修复并复跑");
      assertIncludes(files.fixesPage, "生成论文");
      assertIncludes(files.fixesPage, "后置复跑计划");
      assertIncludes(files.fixesPage, "post_checks");
      assertIncludes(files.fixesPage, "规则复查项");
      assertIncludes(files.fixesPage, "审计复查项");
      assertIncludes(files.fixesPage, "skipped_post_check_sources");
      assertIncludes(files.fixesPage, "修复 DSL 执行契约");
      assertIncludes(files.fixesPage, "修复 DSL 执行契约诊断");
      assertIncludes(files.fixesPage, "来自后端引擎契约");
      assertIncludes(files.fixesPage, "fixDslContract?.approval_policy_counts");
      assertIncludes(files.fixesPage, "fixDslContract?.post_check_counts");
      assertIncludes(files.fixesPage, "fixDslContract?.execution_lane_counts");
      assertIncludes(files.app, "engineContract={workflow.engineContract}");
      assertIncludes(files.app, "fix_post_check_plan");
      assertIncludes(files.styles, ".postCheckPlanPanel");
      assertIncludes(files.styles, ".postCheckGrid");
      if (files.fixesPage.includes("AI 证据审计") || files.fixesPage.includes("预览 AI 建议")) {
        throw new Error("AI repair controls returned to the main repair page");
      }
    }
  },
  {
    name: "AI repair support page owns AI suggestions",
    run: () => {
      assertIncludes(files.aiRepairPage, "<h2>AI 修复</h2>");
      assertIncludes(files.aiRepairPage, "辅助工作区");
      assertIncludes(files.aiRepairPage, "AI 证据审计");
      assertIncludes(files.aiRepairPage, "预览 AI 建议");
      assertIncludes(files.aiRepairPage, "回到修复处理");
      assertIncludes(files.aiRepairPage, "AI 修复支撑状态");
      assertIncludes(files.aiRepairPage, "待 AI 建议");
      assertIncludes(files.aiRepairPage, "不能直接应用");
      assertIncludes(files.aiRepairPage, "逐项确认");
      assertIncludes(files.workflow, "AI 建议生成后回到修复处理页确认采用并复跑");
      assertIncludes(files.readme, "AI 辅助修复拆流");
      assertIncludes(files.readme, "AI 修复");
    }
  },
  {
    name: "active mark governance uses a staged lane",
    run: () => {
      assertIncludes(files.marksPage, "governanceFlow");
      assertIncludes(files.marksPage, "规则治理阶段条");
      assertIncludes(files.marksPage, "当前治理阶段");
      assertIncludes(files.marksPage, "buildGovernanceSteps");
      assertIncludes(files.marksPage, "governanceStepStatus");
      assertIncludes(files.marksPage, "导出草案库");
      assertIncludes(files.marksPage, "样本回放");
      assertIncludes(files.marksPage, "patch 预览");
      assertIncludes(files.marksPage, "导出审阅包");
      assertIncludes(files.marksPage, "晋级计划");
      assertIncludes(files.marksPage, "合并包");
      assertIncludes(files.marksPage, "验收门");
      assertIncludes(files.marksPage, "当前可执行");
      assertIncludes(files.marksPage, "等待前置产物");
      assertIncludes(files.readme, "规则治理模式");
      assertIncludes(files.readme, "阶段条");
    }
  },
  {
    name: "generation page focuses on generated issues and download",
    run: () => {
      assertIncludes(files.generatePage, "生成论文");
      assertIncludes(files.generatePage, "下载 DOCX");
      assertIncludes(files.generatePage, "GenerationStatusCards");
      assertIncludes(files.generatePage, "GeneratedIssueTable");
      assertIncludes(files.generatePage, "PaperMarkdownPreview");
      assertIncludes(files.generatePage, "buildPaperStructureTree");
      assertIncludes(files.generatePage, "TemplateGenerationContractPanel");
      assertIncludes(files.generatePage, "模板生成契约");
      assertIncludes(files.generatePage, "engineContract?.template");
      assertIncludes(files.generatePage, "template?.required_generation_input_count");
      assertIncludes(files.generatePage, "template?.fill_object_count");
      assertIncludes(files.generatePage, "template?.output_artifact_count");
      assertIncludes(files.generatePage, "template?.delivery_gate_count");
      assertIncludes(files.generatePage, "template?.preview_download_boundary_count");
      assertIncludes(files.generatePage, "template?.ai_repair_boundary_count");
      assertIncludes(files.generatePage, "template?.gate_policy_counts");
      assertIncludes(files.generatePage, "template?.fill_lane_counts");
      assertIncludes(files.generatePage, "aiCapability?.template_fill_lane_counts");
      assertIncludes(files.generatePage, "生成页不解释模板规则或直接修改 DOCX");
      assertIncludes(files.app, "engineContract={workflow.engineContract}");
      assertIncludes(files.generatePage, "generatedIssueLocatorLayout");
      assertIncludes(files.generatePage, "论文内容辅助定位");
      assertIncludes(files.generatePage, "左侧选择问题，右侧查看论文内容和高亮块");
      assertIncludes(files.generatePage, "activeBlockIndexes");
      assertIncludes(files.generatePage, "paperBlockRefs");
      assertIncludes(files.generatePage, "仍未解决");
      assertIncludes(files.generatePage, "新增问题");
      assertIncludes(files.generatePage, "未解决与新增问题");
      assertIncludes(files.generatePage, "生成诊断 JSON");
      assertIncludes(files.generatePage, "GeneratedWorkflowPayload");
      assertIncludes(files.generationStatusCards, "生成后验证");
      assertIncludes(files.generationStatusCards, "产物状态");
      assertIncludes(files.generationStatusCards, "生成后问题与产物状态");
      assertIncludes(files.generationStatusCards, "在线预览暂时隐藏");
      assertIncludes(files.generationStatusCards, "暂不展示");
      assertIncludes(files.generatePage, "已自动解决");
      assertNotIncludes(files.generatedIssueTable, "定位信息");
      assertNotIncludes(files.generatedIssueTable, "规则</span>");
      assertIncludes(files.generatedIssueTable, "问题对象（含章节）");
      assertIncludes(files.generatedIssueTable, "selectedIssueRow");
      assertIncludes(files.generatedIssueTable, "onSelectRow");
      assertIncludes(files.generationLib, "buildIssueLocation");
      assertIncludes(files.generationLib, "buildIssueTarget");
      assertIncludes(files.generationLib, "buildIssueChapterPath");
      assertIncludes(files.generationLib, "buildIssueBlockIndexes");
      assertIncludes(files.generationLib, "firstStringFromRecords");
      assertIncludes(files.generationLib, "章节：未定位");
      assertIncludes(files.styles, ".generatedIssueLocatorLayout");
      assertIncludes(files.styles, ".generatedPaperLocator");
      assertIncludes(files.styles, ".templateContractGrid");
      assertIncludes(files.styles, ".contractDistribution");
      assertIncludes(files.generationLib, "readFailureDetails");
      assertIncludes(files.generationLib, "humanRole");
      assertIncludes(files.generationLib, "需要回到结构解析确认定位");
      assertIncludes(files.generationLib, "caption_text");
      assertIncludes(files.generationLib, "chapter_title");
      assertIncludes(files.generationLib, "buildGeneratedVerificationRows");
      assertIncludes(files.readme, "review_generated_document");
      assertIncludes(files.readme, "src/lib/generation.ts");
      assertIncludes(files.readme, "src/components/generation/");
    }
  },
  {
    name: "README documents the current workflow",
    run: () => {
      assertIncludes(files.readme, "辅助入口折叠");
      assertIncludes(files.readme, "辅助工作区改为折叠入口");
      assertIncludes(files.readme, "五步主流程取代早期四步方案");
      assertIncludes(files.readme, "普通生成后验证契约");
      assertIncludes(files.readme, "结构页状态展示去重");
      assertIncludes(files.readme, "移除顶部流程说明小部件");
      assertIncludes(files.readme, "规则与修复主流程拆页计划");
      assertIncludes(files.readme, "上传 -> 等待解析 -> 确认结构 -> 运行规则 -> 生成待修复任务 -> 修复处理");
      assertIncludes(files.readme, "逐项采用修复");
      assertIncludes(files.readme, "未解决与新增问题");
      assertIncludes(files.readme, "章节、小节、块号、题注和文本片段");
    }
  }
];

const failures = [];
for (const check of checks) {
  try {
    check.run();
    console.log(`ok - ${check.name}`);
  } catch (error) {
    failures.push(`${check.name}: ${error.message}`);
    console.error(`not ok - ${check.name}`);
    console.error(`  ${error.message}`);
  }
}

if (failures.length > 0) {
  console.error(`\n${failures.length} workflow smoke check(s) failed.`);
  process.exit(1);
}

console.log(`\n${checks.length} workflow smoke checks passed.`);

function read(path) {
  return readFileSync(join(root, path), "utf8");
}

function assertIncludes(content, expected) {
  if (!content.includes(expected)) {
    throw new Error(`missing expected text: ${expected}`);
  }
}

function assertNotIncludes(content, unexpected) {
  if (content.includes(unexpected)) {
    throw new Error(`unexpected text present: ${unexpected}`);
  }
}

function assertOrder(content, first, second) {
  const firstIndex = content.indexOf(first);
  const secondIndex = content.indexOf(second);
  if (firstIndex === -1 || secondIndex === -1 || firstIndex > secondIndex) {
    throw new Error(`expected "${first}" before "${second}"`);
  }
}

function stageBlock(stageId) {
  const marker = `id: "${stageId}"`;
  const start = files.workflow.indexOf(marker);
  if (start < 0) {
    throw new Error(`missing stage ${stageId}`);
  }
  const next = files.workflow.indexOf("\n  {", start + marker.length);
  return files.workflow.slice(start, next < 0 ? undefined : next);
}
