import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

const files = {
  app: read("src/app/App.tsx"),
  controller: read("src/app/useWorkflowController.ts"),
  workflow: read("src/app/workflowSupport.ts"),
  structureLib: read("src/lib/structure.ts"),
  rulesLib: read("src/lib/rules.ts"),
  generationLib: read("src/lib/generation.ts"),
  taskStatusPanel: read("src/components/tasks/TaskStatusPanel.tsx"),
  uploadPage: read("src/pages/UploadPage.tsx"),
  structurePage: read("src/pages/StructurePage.tsx"),
  structureTree: read("src/components/structure/StructureTree.tsx"),
  rulesPage: read("src/pages/RulesPage.tsx"),
  ruleDrilldown: read("src/components/rules/RuleReportDrilldown.tsx"),
  paperPreview: read("src/components/structure/PaperMarkdownPreview.tsx"),
  fixesPage: read("src/pages/FixesPage.tsx"),
  generatePage: read("src/pages/GeneratePage.tsx"),
  generatedIssueTable: read("src/components/generation/GeneratedIssueTable.tsx"),
  ruleCatalogPage: read("src/pages/RuleCatalogPage.tsx"),
  ruleDetailPage: read("src/pages/RuleDetailPage.tsx"),
  structureReviewPage: read("src/pages/StructureReviewPage.tsx"),
  aiAuditPage: read("src/pages/AiAuditPage.tsx"),
  aiRepairPage: read("src/pages/AiRepairPage.tsx"),
  marksPage: read("src/pages/MarksPage.tsx"),
  candidateList: read("src/components/marks/CandidateList.tsx"),
  styles: read("src/styles.css"),
  readme: read("README.md")
};

const checks = [
  {
    name: "top task Gantt remains global",
    run: () => {
      assertIncludes(files.app, "<TaskStatusPanel");
      assertOrder(files.app, "<TaskStatusPanel", '<nav className="workflowNav"');
      assertIncludes(files.taskStatusPanel, '<details className="taskStatus"');
      assertIncludes(files.taskStatusPanel, '<summary className="taskStatusCurrent">');
      assertIncludes(files.taskStatusPanel, "taskStatusDetails");
      assertIncludes(files.taskStatusPanel, "任务甘特图");
      assertIncludes(files.taskStatusPanel, "buildTaskGanttRows");
      assertIncludes(files.taskStatusPanel, "任务内阶段甘特图");
      assertIncludes(files.taskStatusPanel, "progress_events");
      assertIncludes(files.taskStatusPanel, "buildPhaseGanttRows");
      assertIncludes(files.taskStatusPanel, "selectedGanttTaskId");
      assertIncludes(files.taskStatusPanel, "isRetryableStructureAiReviewTask");
      assertIncludes(files.taskStatusPanel, "taskRetryButton");
      assertIncludes(files.taskStatusPanel, "taskTitleLine");
      assertIncludes(files.taskStatusPanel, "<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\"");
      assertIncludes(files.taskStatusPanel, "taskSessionId(currentTask)");
      assertIncludes(files.taskStatusPanel, "onRetryStructureAiReview?.(retrySessionId || undefined)");
      assertIncludes(files.taskStatusPanel, 'task.status === "failed"');
      assertIncludes(files.taskStatusPanel, "重新执行结构 AI 批量复核");
      assertIncludes(files.app, "onRetryStructureAiReview={workflow.retryStructureAiReview}");
      assertIncludes(files.controller, "/structure/ai-review/retry");
      assertIncludes(files.controller, "taskContextSessionId(lastTask)");
      assertIncludes(files.controller, "lastTaskSessionId");
      assertOrder(files.taskStatusPanel, "const phaseRows = useMemo", "return null");
      assertIncludes(files.styles, ".taskGantt");
      assertIncludes(files.styles, ".taskPhaseGantt");
      assertIncludes(files.styles, ".taskRetryButton");
      assertIncludes(files.styles, ".taskRetryButton svg");
      assertIncludes(files.styles, ".taskRetryButton:focus-visible");
      assertIncludes(files.styles, ".taskTitleLine");
      assertIncludes(files.styles, ".taskStatus[open] .taskStatusCurrent::after");
      assertIncludes(files.readme, "顶部任务甘特图/任务看板保持全局不变");
    }
  },
  {
    name: "main navigation keeps structure as an explicit main step",
    run: () => {
      assertIncludes(files.app, "primaryFlowButtons");
      assertIncludes(files.app, "mainStages.map");
      assertIncludes(files.app, '!["generate", "download"].includes(item.id)');
      assertIncludes(files.app, "canOpenMainStage");
      assertIncludes(files.app, "disabledMainStageTitle");
      assertIncludes(files.app, 'if (stage === "structure") return Boolean(workflow.session || workflow.structure);');
      assertIncludes(files.app, "isStructureReadyForRules(workflow)");
      assertIncludes(files.app, 'hasUsableRuleReport(workflow)');
      assertNotIncludes(files.app, '!batchStatus || batchStatus === "missing_format_check_batch"');
      assertIncludes(files.app, 'hasStructureBlockers(workflow)');
      assertIncludes(files.app, 'workflow.setStage(fallback)');
      assertIncludes(files.app, 'workflow.isParseTaskRunning');
      assertIncludes(files.app, 'workflow.isStructureAiReviewTaskRunning');
      assertIncludes(files.app, "结构解析执行中，完成后才能检查规则。");
      assertIncludes(files.app, "结构 AI 复核执行中，完成后才能检查规则。");
      assertIncludes(files.app, "请先上传论文，并点击新建检查报告或选择历史检查报告。");
      assertIncludes(files.app, "请先完成整体章节结构复核、细粒度结构确认并应用。");
      assertNotIncludes(files.app, 'workflow.setStage("download")');
      assertIncludes(files.app, "请先上传论文并新建或选择解析流程。");
      assertNotIncludes(files.app, "返回上传");
      assertNotIncludes(files.app, "returnUploadButton");
      assertIncludes(files.workflow, 'label: "论文上传"');
      assertIncludes(files.workflow, 'label: "结构解析"');
      assertIncludes(files.workflow, 'label: "规则检查报告"');
      assertIncludes(files.workflow, 'label: "修复论文"');
      assertIncludes(files.workflow, 'label: "对比报告"');
      assertIncludes(files.workflow, 'label: "下载论文"');
      assertIncludes(files.workflow, 'id: "download"');
      assertIncludes(files.workflow, "已合并到修复论文页");
      assertIncludes(files.workflow, "先确认 chaptermap 骨架");
      assertIncludes(files.styles, ".primaryFlowButtons");
      assertNotIncludes(files.styles, ".returnUploadButton");
    }
  },
  {
    name: "upload page is historical report entry",
    run: () => {
      assertIncludes(files.uploadPage, "历史检查报告");
      assertIncludes(files.uploadPage, "每个报告对应一次 session_id");
      assertIncludes(files.uploadPage, "新建检查报告");
      assertIncludes(files.uploadPage, "检查报告");
      assertIncludes(files.uploadPage, "mobileUploadPicker");
      assertIncludes(files.uploadPage, "paper-docx-upload");
      assertIncludes(files.uploadPage, "仅支持 .docx");
      assertIncludes(files.styles, ".mobileUploadPicker");
      assertNotIncludes(files.uploadPage, "uploadWorkflowConsole");
      assertNotIncludes(files.uploadPage, "buildUploadWorkflowSteps");
      assertNotIncludes(files.uploadPage, "报告交接");
      assertNotIncludes(files.styles, ".uploadWorkflowConsole");
      assertNotIncludes(files.styles, ".uploadWorkflowStep");
      assertIncludes(files.controller, "cached.documentRecord?.share_token");
      assertIncludes(files.controller, "function latestSessionId");
      assertIncludes(files.controller, "autoSelectLatestSession");
      assertIncludes(files.controller, "const autoSelectLatestSession = !shared.documentId && Boolean(cached.documentRecord?.document_id);");
      assertIncludes(files.controller, "if (shared.documentId) setStage(shared.stage || \"upload\");");
      assertIncludes(files.controller, "skipDocumentRestore");
      assertIncludes(files.workflow, "stage: Stage | \"\"");
      assertIncludes(files.workflow, "params.get(\"stage\")");
      assertIncludes(files.workflow, "stage: stageFromSharedParam(stage)");
      assertIncludes(files.workflow, 'if (stage === "compare" || stage === "generate" || stage === "download") return "fixes";');
      assertIncludes(files.workflow, 'if (stage === "generate" || stage === "download") return "fixes";');
      assertIncludes(files.workflow, "stageToSharedParam(stage)");
      assertIncludes(files.workflow, "params.set(\"stage\", sharedStage)");
      assertIncludes(files.workflow, "params.delete(\"stage\")");
      assertIncludes(files.workflow, "workflowShareUrl(");
      assertIncludes(files.workflow, "reviewId?: string");
      assertIncludes(files.controller, "session?.session_id ? stage : undefined");
      assertIncludes(files.controller, "stage: shared.stage || \"structure\"");
      assertIncludes(files.controller, "stage: options.stage ?? \"structure\"");
      assertIncludes(files.controller, "cachedMatchesUrl && !shared.stage");
      assertIncludes(files.controller, "restoredTaskIds");
      assertIncludes(files.controller, "restoredTaskIds.current.add(latestTaskId)");
      assertIncludes(files.controller, "if (restoredTaskIds.current.has(lastTask.task_id)) return;");
      assertOrder(files.controller, "writeSharedWorkflowLocation(", "await restoreDocument(documentId");
      assertOrder(files.controller, "await loadDocumentSessions(documentId", "await restoreSession(targetSessionId");
      assertIncludes(files.controller, "const hasHistory = sessions.length > 0;");
      assertIncludes(files.controller, "已保留在上传页，请从历史检查报告中选择或新建检查报告。");
      assertIncludes(files.controller, "该论文已有历史检查报告，请从历史检查报告中选择或新建检查报告。");
      assertNotIncludes(files.controller, "已进入最近一次历史报告。");
      assertIncludes(files.controller, "autoRuleParseTasks");
      assertIncludes(files.controller, "autoRulesTaskIdFromParseTask");
      assertIncludes(files.controller, "autoStructureAiReviewTaskIdFromParseTask");
      assertIncludes(files.controller, "auto_structure_ai_review_task_id");
      assertIncludes(files.controller, "autoRuleStructureReviewTasks");
      assertIncludes(files.controller, "await loadTaskHistory(targetSessionId");
      assertNotIncludes(files.controller, 'await runRules(targetSessionId)');
      assertOrder(files.controller, "await loadStructure(targetSessionId", "await loadTaskHistory(targetSessionId");
      assertOrder(files.controller, "await loadTaskHistory(targetSessionId", "autoStructureAiReviewTaskIdFromParseTask(lastTask)");
      assertOrder(files.controller, "autoStructureAiReviewTaskIdFromParseTask(lastTask)", "autoRulesTaskIdFromParseTask(lastTask)");
      assertIncludes(files.controller, "await rememberTask(autoStructureTaskId, targetSessionId)");
      assertIncludes(files.controller, 'lastTask?.kind !== "run_structure_ai_review_batch"');
      assertIncludes(files.controller, 'lastTask?.kind !== "run_structure_ai_review"');
      assertIncludes(files.controller, "const autoRulesTaskId = autoRulesTaskIdFromResult(lastTask.result)");
      assertIncludes(files.controller, "await rememberTask(autoRulesTaskId, targetSessionId)");
      assertIncludes(files.controller, 'setStage("structure")');
      assertIncludes(files.controller, 'restoreSession(sessionId, { stage: "structure" })');
    }
  },
  {
    name: "rules page auto-hands off to repair generation",
    run: () => {
      assertIncludes(files.rulesPage, "规则检查报告");
      assertIncludes(files.rulesPage, "结构解析确认后生成规则检查报告");
      assertIncludes(files.rulesPage, "ruleRunLabel");
      assertIncludes(files.rulesPage, "开始检查");
      assertIncludes(files.rulesPage, "检查中");
      assertIncludes(files.rulesPage, "再次检查");
      assertIncludes(files.rulesPage, "onClick={() => onRun()}");
      assertNotIncludes(files.rulesPage, "运行AI检查");
      assertNotIncludes(files.rulesPage, "AI检查中");
      assertNotIncludes(files.rulesPage, "onClick={() => onRunAi()}");
      assertIncludes(files.controller, "runAiRules");
      assertIncludes(files.controller, "/rules/run-ai");
      assertIncludes(files.taskStatusPanel, "run_ai_rules");
      assertIncludes(files.controller, 'const isParseTaskRunning = hasActiveTaskKind("parse_document");');
      assertIncludes(files.controller, 'const isStructureAiReviewTaskRunning = hasActiveTaskKind("run_structure_ai_review_batch") || hasActiveTaskKind("run_structure_ai_review");');
      assertIncludes(files.rulesPage, "runDisabledReason");
      assertIncludes(files.rulesPage, 'title={!canRun ? runDisabledReason : undefined}');
      assertIncludes(files.rulesPage, "{runDisabledReason}");
      assertNotIncludes(files.rulesPage, "运行规则");
      assertNotIncludes(files.rulesPage, "规则检查中");
      assertNotIncludes(files.rulesPage, "进入论文修复");
      assertNotIncludes(files.rulesPage, "复核结构并刷新报告");
      assertNotIncludes(files.rulesPage, "onOpenFixes");
      assertNotIncludes(files.rulesPage, "onFixes");
      assertIncludes(files.controller, "autoGenerateRuleTasks");
      assertIncludes(files.controller, "await loadRuleReport(targetSessionId, { silent: true })");
      assertIncludes(files.controller, 'setStage("fixes")');
      assertIncludes(files.controller, "await generate(targetSessionId)");
      assertOrder(files.controller, "await loadRuleReport(targetSessionId, { silent: true })", 'setStage("fixes")');
      assertOrder(files.controller, 'setStage("fixes")', "await generate(targetSessionId)");
      assertNotIncludes(files.rulesPage, "ruleWorkflowConsole");
      assertNotIncludes(files.rulesPage, "buildRuleWorkflowSteps");
      assertNotIncludes(files.styles, ".ruleWorkflowConsole");
      assertNotIncludes(files.styles, ".ruleWorkflowStep");
      assertNotIncludes(files.rulesPage, "reportRepairSummary");
      assertNotIncludes(files.rulesPage, "需内容确认");
      assertNotIncludes(files.rulesPage, "自动规则修复");
      assertNotIncludes(files.rulesPage, "结构风险");
      assertNotIncludes(files.rulesPage, "开始自动修复并生成");
      assertNotIncludes(files.rulesPage, 'Metric label="通过"');
      assertNotIncludes(files.rulesPage, 'Metric label="待修复任务"');
      assertNotIncludes(files.rulesPage, 'Metric label="处理入口"');
      assertNotIncludes(files.rulesPage, "onSkipFixes");
      assertNotIncludes(files.rulesPage, "disabled={!structureApplied || !report}");
    }
  },
  {
    name: "report drilldown keeps paper left and issue list right",
    run: () => {
      assertIncludes(files.ruleDrilldown, "ruleReportLayout");
      assertIncludes(files.ruleDrilldown, "PaperMarkdownPreview");
      assertIncludes(files.ruleDrilldown, "paperCollapsed");
      assertIncludes(files.ruleDrilldown, "defaultPaperCollapsed");
      assertIncludes(files.ruleDrilldown, "window.matchMedia(\"(max-width: 760px)\")");
      assertIncludes(files.ruleDrilldown, "paperPaneRestore");
      assertIncludes(files.ruleDrilldown, "paperPaneRestoreInline");
      assertIncludes(files.ruleDrilldown, "展开论文");
      assertIncludes(files.ruleDrilldown, "收起论文");
      assertIncludes(files.ruleDrilldown, "issueBlockIndexes");
      assertIncludes(files.ruleDrilldown, "findFirstContentBlockForTarget");
      assertIncludes(files.ruleDrilldown, "item.role === target || item.owner === target || item.kind === target");
      assertIncludes(files.ruleDrilldown, "setPaperCollapsed(false)");
      assertIncludes(files.ruleDrilldown, "allPanesCollapsed");
      assertIncludes(files.ruleDrilldown, "reportRestorePanel");
      assertIncludes(files.ruleDrilldown, "论文内容已收起 · 问题列表已收起");
      assertIncludes(files.ruleDrilldown, "展开问题列表");
      assertIncludes(files.ruleDrilldown, "onAiReview={onAiReview}");
      assertIncludes(files.ruleDrilldown, "aiReviews={aiReviews}");
      assertIncludes(files.rulesPage, "onAiReview={onAiReview}");
      assertIncludes(files.rulesPage, "export const RulesPage = memo");
      assertIncludes(files.rulesPage, "areRulesPagePropsEqual");
      assertIncludes(files.rulesPage, "previous.structure === next.structure");
      assertIncludes(files.rulesPage, "previous.aiReviews === next.aiReviews");
      assertIncludes(files.app, "onAiReview={workflow.openStructureReviewItem}");
      assertIncludes(files.ruleDrilldown, "问题列表");
      assertIncludes(files.ruleDrilldown, "规则检查运行中，左侧论文全文和目录保持可见");
      assertIncludes(files.ruleDrilldown, "只读报告");
      assertNotIncludes(files.ruleDrilldown, "修复此问题");
      assertNotIncludes(files.ruleDrilldown, "AI复核结构");
      assertNotIncludes(files.ruleDrilldown, "复核结构");
      assertNotIncludes(files.ruleDrilldown, ">标记问题<");
      assertIncludes(files.ruleDrilldown, "reportHint");
      assertIncludes(files.ruleDrilldown, "groupOpen");
      assertIncludes(files.ruleDrilldown, "defaultIssueGroupOpen");
      assertIncludes(files.ruleDrilldown, "issuePaneCollapsed");
      assertIncludes(files.ruleDrilldown, "setIssuePaneCollapsed");
      assertIncludes(files.ruleDrilldown, "展开问题列表");
      assertIncludes(files.ruleDrilldown, "className=\"issuePaneRestore\"");
      assertIncludes(files.ruleDrilldown, "aria-label=\"展开右侧问题列表\"");
      assertOrder(files.ruleDrilldown, "headerActions", "className=\"issuePaneRestore\"");
      assertOrder(files.ruleDrilldown, "className=\"issuePaneRestore\"", "onSelectNode");
      assertIncludes(files.ruleDrilldown, 'label !== "内容风险"');
      assertIncludes(files.ruleDrilldown, "const nextOpen = event.currentTarget.open");
      assertIncludes(files.ruleDrilldown, "[group.label]: nextOpen");
      assertNotIncludes(files.ruleDrilldown, "[group.label]: event.currentTarget.open");
      assertIncludes(files.ruleDrilldown, "收起");
      assertIncludes(files.ruleDrilldown, "展开");
      assertIncludes(files.ruleDrilldown, "格式问题在修复页统一处理");
      assertNotIncludes(files.ruleDrilldown, "selectedIssueDetail");
      assertNotIncludes(files.ruleDrilldown, "处理建议");
      assertNotIncludes(files.ruleDrilldown, "KeywordCoverageEvidencePanel");
      assertIncludes(files.ruleDrilldown, "KeywordCoverageEvidence");
      assertIncludes(files.ruleDrilldown, "<details className=\"keywordCoverageEvidence\"");
      assertIncludes(files.ruleDrilldown, "AI 覆盖证据");
      assertNotIncludes(files.ruleDrilldown, "<details className=\"keywordCoverageEvidence\" open");
      assertIncludes(files.ruleDrilldown, "summaryParts");
      assertIncludes(files.ruleDrilldown, "缺少覆盖");
      assertIncludes(files.ruleDrilldown, "建议证据");
      assertIncludes(files.ruleDrilldown, "AiReviewEvidence");
      assertIncludes(files.ruleDrilldown, "AI 判定证据");
      assertIncludes(files.ruleDrilldown, "置信度");
      assertNotIncludes(files.ruleDrilldown, "建议动作");
      assertIncludes(files.rulesLib, "格式问题");
      assertIncludes(files.rulesLib, "coverage_evidence");
      assertIncludes(files.rulesLib, "ai_review_evidence");
      assertIncludes(files.rulesLib, "extractAiReviewEvidence");
      assertIncludes(files.rulesLib, "result.ai_review");
      assertNotIncludes(files.rulesLib, "可规则修复");
      assertIncludes(files.paperPreview, "headerActions");
      assertIncludes(files.paperPreview, "paperTitleActions");
      assertIncludes(files.styles, ".ruleReportLayout");
      assertIncludes(files.styles, ".ruleReportLayout.paperCollapsed");
      assertIncludes(files.styles, ".keywordCoverageEvidence li strong");
      assertIncludes(files.styles, ".aiReviewEvidence");
      assertIncludes(files.styles, ".paperPaneRestore");
      assertIncludes(files.styles, ".paperPaneCollapse");
      assertIncludes(files.styles, ".reportRestorePanel");
      assertIncludes(files.styles, ".ruleReportLayout.paperCollapsed.issuePaneCollapsed");
      assertIncludes(files.styles, ".ruleReportLayout.issuePaneCollapsed");
      assertIncludes(files.styles, ".issuePaneRestore");
      assertNotIncludes(files.styles, "z-index: 35");
      assertIncludes(files.styles, "minmax(620px, 1fr) minmax(320px, 420px)");
      assertIncludes(files.styles, ".ruleReportLayout .paperMarkdown");
      assertIncludes(files.styles, "max-height: none");
      assertIncludes(files.styles, "scroll-margin-top: 14px");
      assertIncludes(files.styles, ".ruleIssuePane");
      assertIncludes(files.styles, "position: sticky");
      assertIncludes(files.styles, ".issueGroup:not([open]) .issueGroupHeader");
      assertIncludes(files.styles, ".issueGroupHeader::-webkit-details-marker");
      assertIncludes(files.styles, ".keywordCoverageEvidence");
      assertIncludes(files.styles, ".keywordCoverageEvidence[open] .keywordCoverageHeader::before");
      assertIncludes(files.styles, ".paperTitleActions");
      assertIncludes(files.rulesPage, "structureTree.length > 0 || reportReady");
    }
  },
  {
    name: "generated comparison shows source report missing as blocked state",
    run: () => {
      assertIncludes(files.generationLib, "hasSourceReportMissing");
      assertIncludes(files.generationLib, "source_format_report_missing");
      assertIncludes(files.generationLib, 'return "对比受阻"');
      assertIncludes(files.generatePage, "sourceReportMissing");
      assertIncludes(files.generatePage, "源规则报告缺失，无法对比旧问题和新增问题。");
      assertIncludes(files.generatePage, "请先重新运行论文检查，再重新生成修复版论文");
      assertIncludes(files.generatePage, "源报告缺失");
      assertIncludes(files.generatePage, "sourceReportMissing || blockingRiskCount > 0");
      assertNotIncludes(files.generatePage, "sourceReportMissing ? \"暂无待处理\"");
    }
  },
  {
    name: "paper preview has collapsible outline navigation",
    run: () => {
      assertIncludes(files.paperPreview, "buildPaperOutline");
      assertIncludes(files.paperPreview, "formatPaperOutlineTitle");
      assertIncludes(files.paperPreview, "TECHNICAL_OUTLINE_TITLES");
      assertIncludes(files.paperPreview, "const title = formatPaperOutlineTitle(node);");
      assertOrder(files.paperPreview, "function formatPaperOutlineTitle", "function PaperMarkdownNode");
      assertIncludes(files.paperPreview, "maxLevel = 3");
      assertIncludes(files.paperPreview, "内容导航");
      assertIncludes(files.paperPreview, "默认收起 · 点击展开目录");
      assertIncludes(files.paperPreview, "outlineOpen");
      assertIncludes(files.paperPreview, "outlineClosed");
      assertIncludes(files.paperPreview, "outlinePanelToggle");
      assertIncludes(files.paperPreview, "展开内容导航");
      assertIncludes(files.paperPreview, "expandedOutlineIds");
      assertIncludes(files.paperPreview, "visibleOutlineItems");
      assertIncludes(files.paperPreview, "aria-expanded");
      assertIncludes(files.paperPreview, "paperReaderLayout");
      assertIncludes(files.paperPreview, "paperOutlineNav");
      assertIncludes(files.paperPreview, "outlineLevel");
      assertIncludes(files.paperPreview, "scrollIntoView");
      assertIncludes(files.structureLib, "function structureNodeLabel");
      assertIncludes(files.structureLib, "function visibleStructureNumber");
      assertIncludes(files.structureLib, "function isSyntheticUnnumberedNumber");
      assertIncludes(files.structureLib, "function normalizeVisibleStructureTitle");
      assertIncludes(files.structureLib, 'if (kind === "chapter" && /^第unnumbered:\\d+章$/i.test(trimmed)) return "";');
      assertIncludes(files.structureLib, 'if (kind === "chapter") return visibleNumber;');
      assertIncludes(files.structureLib, 'if (kind === "section" || kind === "subsection") return visibleNumber;');
      assertIncludes(files.structureLib, 'role === "references"');
      assertIncludes(files.structureLib, 'buildStructureNode(value, `back_matter[${index}]`, "references", 0, "后置")');
      assertIncludes(files.structureLib, 'role === "acknowledgements"');
      assertIncludes(files.structureLib, 'buildStructureNode(value, `back_matter[${index}]`, "acknowledgements", 0, "后置")');
      assertIncludes(files.styles, ".paperReaderLayout");
      assertIncludes(files.styles, ".paperReaderLayout.outlineClosed");
      assertIncludes(files.styles, "grid-template-columns: 44px minmax(0, 1fr)");
      assertIncludes(files.styles, ".paperOutlineNav");
      assertIncludes(files.styles, ".outlinePanelToggle");
      assertIncludes(files.styles, ".outlineToggleIcon");
      assertIncludes(files.styles, ".outlineLevel2");
      assertIncludes(files.styles, ".outlineLevel3");
      assertIncludes(files.styles, "max-height: 220px");
    }
  },
  {
    name: "repair page prioritizes fixed document generation",
    run: () => {
      assertIncludes(files.fixesPage, "论文修复");
      assertIncludes(files.fixesPage, "主流程聚焦生成修复版论文");
      assertIncludes(files.fixesPage, "规则修复和格式修复随生成流程执行");
      assertIncludes(files.fixesPage, "内容修复作为可选确认流程");
      assertIncludes(files.fixesPage, "repairHero");
      assertIncludes(files.fixesPage, "生成内容修复建议");
      assertIncludes(files.fixesPage, "应用已确认内容修复");
      assertIncludes(files.fixesPage, "生成修复版论文");
      assertIncludes(files.fixesPage, "<span>未能修复</span>");
      assertIncludes(files.fixesPage, "供人工判断或转为标记");
      assertIncludes(files.fixesPage, "内容修复建议");
      assertIncludes(files.fixesPage, "未能修复的问题");
      assertIncludes(files.fixesPage, 'className="subpanel optionalRepairPanel"');
      assertIncludes(files.fixesPage, 'className="subpanel repairStatusPanel"');
      assertIncludes(files.fixesPage, "<GeneratedWorkflowPanel");
      assertIncludes(files.fixesPage, "修复状态");
      assertNotIncludes(files.fixesPage, "修复上下文已生成");
      assertIncludes(files.app, '["fixes", "generate", "download"].includes(workflow.stage)');
      assertNotIncludes(files.app, "<GeneratePage");
      assertNotIncludes(files.app, 'workflow.stage === "download"');
      assertIncludes(files.generatePage, 'view?: "compare" | "download"');
      assertIncludes(files.generatePage, "对比报告");
      assertIncludes(files.generatePage, "下载论文");
      assertIncludes(files.generatePage, "进入下载论文");
      assertIncludes(files.generatePage, "查看对比报告");
      assertIncludes(files.generatePage, "下载 DOCX");
      assertIncludes(files.generatePage, "deliveryActionBar");
      assertIncludes(files.generatePage, "当前结论");
      assertIncludes(files.generatePage, "readinessHeadline");
      assertIncludes(files.generatePage, "deliveryCounters");
      assertCount(files.generatePage, 'loadingActions["generate.preview.reload"]', 1);
      assertIncludes(files.generatePage, "未解决、新增与源稿未检查问题");
      assertIncludes(files.generatePage, "源稿未检查不是生成稿新增问题");
      assertIncludes(files.generatePage, "回到规则检查");
      assertIncludes(files.generatePage, "sourceUncheckedAdvice");
      assertIncludes(files.fixesPage, "onOpenRules");
      assertIncludes(files.app, 'onOpenRules={() => workflow.setStage("rules")}');
      assertIncludes(files.generatePage, "下载入口只展示修复版论文产物状态");
      assertIncludes(files.generatePage, "defaultGeneratedPaperCollapsed");
      assertIncludes(files.generatePage, "defaultGeneratedPaperCollapsed(embedded)");
      assertIncludes(files.generatePage, "if (embedded) return true;");
      assertIncludes(files.generatePage, "generatedPaperCollapsed");
      assertIncludes(files.generatePage, "generatedPaperRestore");
      assertIncludes(files.generatePage, "generatedPaperCollapse");
      assertIncludes(files.styles, ".generatedIssueList");
      assertIncludes(files.styles, ".generatedIssueList .table");
      assertIncludes(files.generatedIssueTable, "generatedIssueEmptyTable");
      assertIncludes(files.generatedIssueTable, "generatedIssueEmptyState");
      assertIncludes(files.styles, ".generatedIssueEmptyState");
      assertIncludes(files.styles, ".sourceUncheckedAdvice");
      assertIncludes(files.styles, ".generatedPaperLocator .paperMarkdown");
      assertIncludes(files.styles, ".generatedIssueLocatorLayout.generatedPaperCollapsed");
      assertNotIncludes(files.generatePage, "GenerationStatusCards");
      assertNotIncludes(files.generatePage, "当前问题");
      assertNotIncludes(files.styles, ".selectedIssueDetail");
      assertNotIncludes(files.styles, ".issueDetailGrid");
      assertNotIncludes(files.generatePage, "模板生成契约");
      assertNotIncludes(files.generatePage, "TemplateGenerationContractPanel");
      assertIncludes(files.controller, 'setStage("fixes")');
      assertNotIncludes(files.controller, 'setStage("generate")');
      assertIncludes(files.controller, 'const targetSessionId = typeof sessionId === "string" ? sessionId : session?.session_id;');
      assertIncludes(files.controller, "`/api/sessions/${targetSessionId}/generate`");
      assertIncludes(files.controller, "await rememberTask(result.task_id, targetSessionId)");
      assertCount(files.fixesPage, "onClick={() => onGenerate()}", 1);
      assertCount(files.generatePage, "onClick={() => onGenerate()}", 2);
      assertNotIncludes(files.fixesPage, "onClick={onGenerate}");
      assertNotIncludes(files.generatePage, "onClick={onGenerate}");
      assertIncludes(files.fixesPage, 'className="repairProgress"');
      assertIncludes(files.fixesPage, 'generatedReady ? "重新生成修复版" : "生成修复版论文"');
      assertIncludes(files.styles, ".deliveryActionBar");
      assertIncludes(files.styles, ".deliveryCounters");
      assertIncludes(files.styles, ".generateRiskRow small");
      assertOrder(files.fixesPage, "生成修复版论文", "内容修复建议");
      assertNotIncludes(files.fixesPage, "生成一键修复预览");
    }
  },
  {
    name: "support workspaces stay separated",
    run: () => {
      assertIncludes(files.app, "<summary>辅助工作区</summary>");
      assertIncludes(files.ruleCatalogPage, "辅助工作区的只读目录");
      assertIncludes(files.ruleCatalogPage, "新增规则");
      assertIncludes(files.ruleCatalogPage, "ruleManagementFlow");
      assertIncludes(files.ruleCatalogPage, "搜索规则");
      assertIncludes(files.ruleCatalogPage, "自然语言描述");
      assertIncludes(files.ruleCatalogPage, "等级");
      assertIncludes(files.ruleCatalogPage, "AI辅助生成规则草案");
      assertIncludes(files.ruleCatalogPage, "<details className=\"engineContractPanel\"");
      assertIncludes(files.ruleCatalogPage, "查看/编辑规则详情");
      assertIncludes(files.app, "<RuleDetailPage");
      assertIncludes(files.app, "<StructureReviewPage");
      assertIncludes(files.app, "workflow.selectedStructureReviewItem &&");
      assertIncludes(files.app, "onBack={workflow.closeStructureReviewItem}");
      assertIncludes(files.app, "aiReviews={workflow.session?.structure_ai_reviews ?? {}}");
      assertNotIncludes(files.workflow, 'id: "structureReview"');
      assertNotIncludes(files.app, 'workflow.stage === "structureReview"');
      assertIncludes(files.controller, "openStructureReviewItem");
      assertIncludes(files.controller, "closeStructureReviewItem");
      assertIncludes(files.controller, "saveStructureReviewDecision");
      assertNotIncludes(files.controller, 'setStage("structureReview")');
      assertIncludes(files.structureLib, "canAiReviewStructureNode");
      assertIncludes(files.structureLib, "canAiReviewStructureTargetType");
      assertIncludes(files.structureLib, "canAiReviewStructureItem");
      assertIncludes(files.structureLib, 'node.kind === "references"');
      assertIncludes(files.structureLib, 'node.kind === "acknowledgements"');
      assertIncludes(files.structureLib, '"chapter"');
      assertIncludes(files.structureLib, '"back_matter"');
      assertIncludes(files.structureLib, '"acknowledgements"');
      assertIncludes(files.structureLib, '"image"');
      assertIncludes(files.structureLib, "markerCount < lines.length");
      assertIncludes(files.structureTree, "canAiReviewStructureNode(node)");
      assertIncludes(files.structureTree, "{canAiReview ? (");
      assertIncludes(files.controller, "canAiReviewStructureItem(item)");
      assertIncludes(files.controller, "const review = session?.structure_ai_reviews?.[item.review_id];");
      assertIncludes(files.controller, "decision.ai_review_suggestion = review.suggestion");
      assertIncludes(files.controller, "applyStructureAiReview");
      assertIncludes(files.controller, "/structure/ai-review/apply");
      assertIncludes(files.controller, 'actionId: "structure.aiReview.apply.persist"');
      assertIncludes(files.controller, 'setStage("structure")');
      assertIncludes(files.controller, "await loadStructure(session.session_id, { silent: true })");
      assertIncludes(files.controller, "generatedWorkflowFromSession");
      assertIncludes(files.controller, "mergeGeneratedWorkflowFromRestoredTask");
      assertIncludes(files.controller, "restoredGeneratedTaskIds");
      assertIncludes(files.controller, "if (restoredGenerated) setGenerated(restoredGenerated);");
      assertIncludes(files.controller, "if (restoredGenerated) restoredGeneratedTaskIds.current.add(latestTaskId);");
      assertIncludes(files.generationLib, "figure_asset.preservation.source_image_present");
      assertIncludes(files.generationLib, "failure_details: [singleDetail]");
      assertIncludes(files.controller, "structureDecisionsByReviewId");
      assertIncludes(files.controller, "submitStructureConfirmationDecisions");
      assertIncludes(files.controller, "await applyStructureAiReview(item);");
      assertNotIncludes(files.controller, 'actionId: "structure.aiReview.apply"');
      assertIncludes(files.controller, "暂不支持 AI 单条复核");
      assertIncludes(files.paperPreview, "paperHeadingRow");
      assertIncludes(files.paperPreview, "nodeReviewItem");
      assertIncludes(files.paperPreview, "isTextReviewableContent");
      assertIncludes(files.paperPreview, "canAiReviewStructureNode(node) ? structureNodeToReviewItem(node) : undefined");
      assertIncludes(files.paperPreview, "const review = nodeReviewItem && isTextReviewableContent(item) ? contentReviewItemFromNode(nodeReviewItem, item) : undefined;");
      assertIncludes(files.paperPreview, 'contentReviewItem(item, "references")');
      assertIncludes(files.paperPreview, 'role.endsWith("_title")');
      assertIncludes(files.paperPreview, "paperListBlock");
      assertIncludes(files.paperPreview, "<AiReviewInlineButton");
      assertIncludes(files.structureLib, "const hasImageSource = arrayValue(item.raw.image_sources).length > 0");
      assertIncludes(files.structureLib, 'if (role.includes("caption") && !hasImageSource) return false;');
      assertIncludes(files.paperPreview, "contentReviewItemFromNode");
      assertIncludes(files.paperPreview, "selected_text");
      assertIncludes(files.paperPreview, "text: nodeReviewItem.text");
      assertIncludes(files.paperPreview, "selected_original_lines");
      assertIncludes(files.paperPreview, "selected_list_items: listBlock?.items");
      assertIncludes(files.paperPreview, "selected_list_ordered: listBlock?.ordered");
      assertNotIncludes(files.structureReviewPage, "AI 单条复核");
      assertIncludes(files.structureReviewPage, "structureReviewOverlay");
      assertIncludes(files.structureReviewPage, "structureReviewModal");
      assertNotIncludes(files.structureReviewPage, "structureReviewSide");
      assertNotIncludes(files.structureReviewPage, "对象类型");
      assertNotIncludes(files.structureReviewPage, "AI状态");
      assertNotIncludes(files.structureReviewPage, "用户确认");
      assertNotIncludes(files.structureReviewPage, "reviewVerdictPanel");
      assertNotIncludes(files.structureReviewPage, "Provider");
      assertNotIncludes(files.structureReviewPage, "置信度");
      assertIncludes(files.styles, ".structureReviewOverlay");
      assertIncludes(files.styles, "position: fixed");
      assertIncludes(files.styles, "z-index: 80");
      assertIncludes(files.styles, "height: calc(100vh - 20px)");
      assertIncludes(files.styles, "width: calc(100vw - 20px)");
      assertIncludes(files.structureReviewPage, "actionableFindings");
      assertIncludes(files.structureReviewPage, "运行AI复核");
      assertIncludes(files.structureReviewPage, "canAiReviewStructureItem(item)");
      assertIncludes(files.structureReviewPage, "disabled={!canRunReview");
      assertNotIncludes(files.structureReviewPage, "当前对象类型不支持 AI 单条复核");
      assertNotIncludes(files.structureReviewPage, "AI 建议划分");
      assertNotIncludes(files.structureReviewPage, "结构分段发现");
      assertIncludes(files.structureReviewPage, "ReviewAdvancedInfo");
      assertIncludes(files.structureReviewPage, "AI 输入 task");
      assertIncludes(files.structureReviewPage, "AI 输出 suggestion");
      assertIncludes(files.structureReviewPage, "用户决策 decision");
      assertIncludes(files.structureReviewPage, "复核对象 item");
      assertIncludes(files.structureReviewPage, "ReviewContentPreview");
      assertIncludes(files.structureReviewPage, "复核内容对比");
      assertIncludes(files.structureReviewPage, "论文原文");
      assertIncludes(files.structureReviewPage, "复核前（正则划分）");
      assertIncludes(files.structureReviewPage, "AI 复核后");
      assertIncludes(files.structureReviewPage, "OriginalReviewContentPreview");
      assertIncludes(files.structureReviewPage, "originalReviewText");
      assertIncludes(files.structureReviewPage, "CurrentReviewContentPreview");
      assertIncludes(files.structureReviewPage, "currentReviewListItems");
      assertIncludes(files.structureReviewPage, "reviewOriginalText");
      assertIncludes(files.structureReviewPage, "paperListBlock aiAppliedSegment");
      assertIncludes(files.structureReviewPage, "selected_list_items");
      assertIncludes(files.structureReviewPage, "AiAppliedStructurePreview");
      assertIncludes(files.structureReviewPage, "EmptyAiReviewResultTable");
      assertIncludes(files.structureReviewPage, "暂无 AI 复核结果。");
      assertIncludes(files.structureReviewPage, "原文、正则划分和 AI 复核后结构并列对照");
      assertIncludes(files.structureReviewPage, "AI 未返回建议结构，右侧展示本次复核使用的分段证据");
      assertIncludes(files.structureReviewPage, "aiAppliedPaperPreview");
      assertIncludes(files.structureReviewPage, "aiAppliedDisplaySegments");
      assertIncludes(files.structureReviewPage, "taskContentSegments");
      assertIncludes(files.structureReviewPage, "taskContentSegmentText");
      assertIncludes(files.structureReviewPage, "isBodyListSegment");
      assertIncludes(files.structureReviewPage, "aiAppliedSegmentLines");
      assertIncludes(files.structureReviewPage, "建议分割点");
      assertIncludes(files.structureReviewPage, "split_points");
      assertIncludes(files.structureReviewPage, "proposed_segments");
      assertIncludes(files.structureReviewPage, "block_role_updates");
      assertIncludes(files.structureReviewPage, "caption_bindings");
      assertIncludes(files.structureReviewPage, "StructureRecordCard");
      assertIncludes(files.structureReviewPage, "NavigationScopePreview");
      assertIncludes(files.structureReviewPage, "当前旧树和 AI 树没有完全落在同一段 AI 输入正文范围内");
      assertIncludes(files.structureReviewPage, "以本次发送给 AI 的正文范围作为唯一对比基线。");
      assertIncludes(files.structureReviewPage, "当前树覆盖范围");
      assertIncludes(files.structureReviewPage, "AI 树覆盖范围");
      assertIncludes(files.structureReviewPage, "超出共享正文范围");
      assertIncludes(files.structureReviewPage, "需要重新运行结构复核");
      assertIncludes(files.structureReviewPage, "当前 session 仍是旧版结构复核产物");
      assertNotIncludes(files.structureReviewPage, "review?.task?.artifact ||");
      assertNotIncludes(files.structureReviewPage, "current_navigation_subtree");
      assertIncludes(files.structureReviewPage, 'onSaveDecision("accepted", adoptedNotes, true)');
      assertNotIncludes(files.structureReviewPage, "reviewStatusFromSuggestion");
      assertIncludes(files.app, "{ applyAiSuggestion }");
      assertIncludes(files.structureLib, "applyStructureReviewSuggestionToStructure");
      assertIncludes(files.structureLib, "content_item_refs");
      assertIncludes(files.structureLib, "refs.has(item.path)");
      assertIncludes(files.structureLib, 'node.kind === "references" || node.kind === "acknowledgements"');
      assertIncludes(files.structureLib, "item.owner === node.kind");
      assertIncludes(files.structureLib, "proposed_segments");
      assertIncludes(files.structureLib, "split_points");
      assertIncludes(files.structureLib, "reviewProposedSegments");
      assertIncludes(files.structureLib, "taskContentSegments");
      assertIncludes(files.structureLib, "taskContentSegmentText");
      assertIncludes(files.structureLib, "ai_review_evidence_fallback");
      assertIncludes(files.structureLib, "proposed_segment_source");
      assertIncludes(files.structureLib, "block_role_updates");
      assertIncludes(files.structureLib, "applyChapterMapReviewRange");
      assertIncludes(files.structureLib, "resolveChapterMapRecord");
      assertIncludes(files.structureLib, "extractChapterStructureGateItems");
      assertIncludes(files.structureLib, "buildChapterMapReviewTree");
      assertIncludes(files.structureLib, "chapter_map_updated");
      assertIncludes(files.structureLib, "item.evidence?.title_block ?? target.title_block");
      assertIncludes(files.structureLib, "applied_block_start");
      assertIncludes(files.structureLib, "ai_review_display_override");
      assertIncludes(files.styles, ".structureProposalPanel");
      assertIncludes(files.styles, ".reviewContentPreview");
      assertIncludes(files.styles, ".originalReviewPreview");
      assertIncludes(files.styles, "white-space: pre-wrap");
      assertIncludes(files.styles, ".currentReviewPreview");
      assertIncludes(files.styles, ".reviewCompareStack");
      assertIncludes(files.styles, "grid-template-columns: repeat(3, minmax(0, 1fr))");
      assertIncludes(files.styles, ".reviewCompareLabel");
      assertIncludes(files.styles, ".aiAppliedPreview");
      assertIncludes(files.styles, ".aiAppliedPaperPreview");
      assertIncludes(files.styles, ".aiAppliedSegmentLines");
      assertIncludes(files.styles, ".aiAppliedSegmentText");
      assertIncludes(files.styles, ".reviewAdvancedStack");
      assertIncludes(files.styles, ".structureRecordCard");
      assertIncludes(files.structureReviewPage, "采用AI结果");
      assertIncludes(files.structureReviewPage, "后端合并并刷新结构");
      assertIncludes(files.structureReviewPage, "采用 AI 结果会提交后端合并");
      assertNotIncludes(files.structureReviewPage, "标记为需修改");
      assertNotIncludes(files.structureReviewPage, "根据 AI 复核标记为需修改");
      assertIncludes(files.structureReviewPage, "高级信息");
      assertIncludes(files.styles, ".structureReviewModal");
      assertNotIncludes(files.styles, ".reviewVerdictPanel");
      assertIncludes(files.app, 'workflow.stage === "ruleDetail"');
      assertIncludes(files.workflow, 'id: "ruleDetail"');
      assertIncludes(files.workflow, 'label: "规则详情"');
      assertIncludes(files.controller, "openFormatRuleDetail");
      assertIncludes(files.controller, "draftFormatRule");
      assertIncludes(files.controller, "loadFormatRuleDetail");
      assertIncludes(files.controller, "saveFormatRuleDetail");
      assertIncludes(files.controller, "testFormatRuleDetail");
      assertIncludes(files.controller, "/api/rules/catalog/${encodedRuleId}");
      assertIncludes(files.controller, "/api/rules/draft");
      assertIncludes(files.controller, "/rules/test");
      assertIncludes(files.ruleDetailPage, "<h2>规则详情</h2>");
      assertIncludes(files.ruleDetailPage, "保存规则");
      assertIncludes(files.ruleDetailPage, "测试规则");
      assertIncludes(files.ruleDetailPage, "测试数据校验");
      assertIncludes(files.ruleDetailPage, "固定样例集");
      assertIncludes(files.ruleDetailPage, "当前检查报告");
      assertIncludes(files.ruleDetailPage, "selectedDatasetDescription");
      assertIncludes(files.ruleDetailPage, "编辑指引");
      assertIncludes(files.ruleDetailPage, "buildRuleEditorGuide");
      assertIncludes(files.ruleDetailPage, "定位目标");
      assertIncludes(files.ruleDetailPage, "契约校验");
      assertIncludes(files.ruleDetailPage, "规则 JSON");
      assertIncludes(files.ruleDetailPage, "前端不解释规则语义");
      assertIncludes(files.ruleDetailPage, "规则契约校验结果");
      assertIncludes(files.ruleDetailPage, "JSON.parse(editorText)");
      assertOrder(files.ruleDetailPage, "规则 JSON", "测试数据校验");
      assertIncludes(files.structurePage, "structureHeroPanel");
      assertIncludes(files.structurePage, "结构差异对比");
      assertIncludes(files.structurePage, "StructureScopeSummary");
      assertIncludes(files.structurePage, "当前旧树和 AI 树没有完全落在同一段 AI 输入正文范围内");
      assertIncludes(files.structurePage, "同一段基线正文下的当前解析结果。");
      assertIncludes(files.structurePage, "同一段基线正文下的 AI 候选结构。");
      assertIncludes(files.structurePage, "chaptermap 结构复核");
      assertIncludes(files.structurePage, "先处理整体章节结构、边界和前后置角色");
      assertIncludes(files.structurePage, "以本次发给 AI 的正文范围作为唯一对比基线。");
      assertIncludes(files.structurePage, "<PaperMarkdownPreview");
      assertIncludes(files.structurePage, 'title="论文全文"');
      assertIncludes(files.structurePage, "整篇论文保持可见，当前差异块位会同步高亮。");
      assertIncludes(files.structurePage, "blockIndexesFromRange");
      assertIncludes(files.structurePage, "findStructureNodeIdForBlock");
      assertIncludes(files.structurePage, "paperBlockRefs.current[String(firstHighlightedBlock)]?.scrollIntoView");
      assertIncludes(files.styles, ".ruleDetailPage");
      assertIncludes(files.styles, ".structureReviewPage");
      assertIncludes(files.styles, ".structureHeroPanel");
      assertIncludes(files.styles, ".structureHeroHeader");
      assertIncludes(files.styles, ".structureHeroBadge");
      assertIncludes(files.styles, ".paperHeadingRow");
      assertIncludes(files.styles, ".ruleCreateGrid");
      assertIncludes(files.styles, ".ruleManagementFlow");
      assertIncludes(files.styles, ".ruleGuideGrid");
      assertIncludes(files.styles, ".ruleDraftGuidance");
      assertIncludes(files.styles, ".ruleTestControls");
      assertIncludes(files.styles, ".ruleSearchBox");
      assertIncludes(files.styles, ".jsonEditor");
      assertIncludes(files.aiAuditPage, "<h2>AI 审计</h2>");
      assertIncludes(files.aiRepairPage, "<h2>AI 修复</h2>");
      assertIncludes(files.marksPage, "主动标记");
      assertIncludes(files.marksPage, "rule_type");
      assertIncludes(files.marksPage, "classification_reason");
      assertIncludes(files.marksPage, "fix_strategy");
      assertIncludes(files.marksPage, "post_checks");
      assertIncludes(files.marksPage, "supplement_packages");
      assertIncludes(files.marksPage, "supplement_summary");
      assertIncludes(files.marksPage, "增补解析结果");
      assertIncludes(files.marksPage, "规则类型分布");
      assertIncludes(files.marksPage, "修复策略分布");
      assertIncludes(files.marksPage, "最新标记");
      assertIncludes(files.marksPage, "governance_next_steps");
      assertIncludes(files.candidateList, "规则类型");
      assertIncludes(files.candidateList, "判定理由");
      assertIncludes(files.candidateList, "修复策略");
      assertIncludes(files.candidateList, "证据要求");
      assertIncludes(files.candidateList, "formatCandidateField");
      assertIncludes(files.styles, ".candidateFields");
      assertIncludes(files.styles, ".supplementPackagePanel");
      assertIncludes(files.styles, ".supplementSummaryGrid");
      assertIncludes(files.workflow, 'id: "ruleCatalog"');
      assertIncludes(files.workflow, 'id: "marks"');
    }
  },
  {
    name: "README documents six-step direction",
    run: () => {
      assertIncludes(files.readme, "结构解析 tab 暂时隐藏结果");
      assertIncludes(files.readme, "上传论文 -> 规则检查报告 -> 修复论文 -> 查看对比报告 -> 下载论文");
      assertIncludes(files.readme, "结构解析仍是后台事实阶段");
      assertIncludes(files.readme, "对比报告优先展示已解决、未解决和新增问题");
      assertIncludes(files.readme, "下载页优先展示下载状态");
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

function assertCount(content, needle, expectedCount) {
  const count = content.split(needle).length - 1;
  if (count !== expectedCount) {
    throw new Error(`expected ${expectedCount} occurrence(s) of "${needle}", got ${count}`);
  }
}
