import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

const files = {
  app: read("src/app/App.tsx"),
  controller: read("src/app/useWorkflowController.ts"),
  workflow: read("src/app/workflowSupport.ts"),
  workflowTypes: read("src/types/workflow.ts"),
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
      assertIncludes(files.app, "isStaleRestoredSessionError(");
      assertIncludes(files.app, "Boolean(workflow.session?.session_id)");
      assertIncludes(files.app, "Boolean(workflow.preview)");
      assertIncludes(files.app, 'import { isStaleRestoredSessionError } from "./workflowSupport";');
      assertIncludes(files.workflow, 'error === "session not found or expired" || error.includes("artifact not found: session.json")');
      assertIncludes(files.workflow, "if (!hasSession || !hasPreview) return false;");
      assertIncludes(files.app, "{visibleError && <div className=\"error\">{visibleError}</div>}");
      assertNotIncludes(files.app, "{workflow.error && <div className=\"error\">{workflow.error}</div>}");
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
      assertIncludes(files.taskStatusPanel, "isStructureAiReviewRetryVisible");
      assertIncludes(files.taskStatusPanel, "activeTaskBlocksRetry");
      assertIncludes(files.taskStatusPanel, "structure_content_ai_review_progress");
      assertIncludes(files.taskStatusPanel, "content_review_completed_count");
      assertIncludes(files.taskStatusPanel, "内容复核");
      assertIncludes(files.taskStatusPanel, "taskRetryButton");
      assertIncludes(files.taskStatusPanel, "taskTitleLine");
      assertIncludes(files.taskStatusPanel, "<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\"");
      assertIncludes(files.taskStatusPanel, "taskSessionId(currentTask)");
      assertIncludes(files.taskStatusPanel, "onRetryStructureAiReview?.(retrySessionId || undefined)");
      assertIncludes(files.taskStatusPanel, 'task.status === "failed"');
      assertIncludes(files.taskStatusPanel, "重新执行结构 AI 批量复核");
      assertIncludes(files.taskStatusPanel, "buildTokenUsageDisplay(currentTask)");
      assertIncludes(files.taskStatusPanel, "buildTokenUsageDisplay(detailTask)");
      assertIncludes(files.taskStatusPanel, "task?.token_usage_summary");
      assertIncludes(files.taskStatusPanel, "Provider token");
      assertIncludes(files.taskStatusPanel, "估算 Token");
      assertIncludes(files.taskStatusPanel, "tokenUsage.compact");
      assertIncludes(files.taskStatusPanel, "summary.record_count");
      assertNotIncludes(files.taskStatusPanel, "result?.token_usage");
      assertIncludes(files.workflowTypes, "export type TokenUsageSummary");
      assertIncludes(files.workflowTypes, "provider_total_tokens?: number;");
      assertIncludes(files.workflowTypes, "estimated_total_tokens?: number;");
      assertIncludes(files.workflowTypes, "token_usage_summary?: TokenUsageSummary;");
      assertIncludes(files.app, "onRetryStructureAiReview={workflow.retryStructureAiReview}");
      assertIncludes(files.app, "retryStructureAiReviewDisabled={workflow.busy}");
      assertNotIncludes(files.app, "retryStructureAiReviewDisabled={workflow.busy || workflow.isStructureAiReviewTaskRunning}");
      assertIncludes(files.controller, "/structure/ai-review/retry");
      assertIncludes(files.controller, "taskContextSessionId(lastTask)");
      assertIncludes(files.controller, "lastTaskSessionId");
      assertOrder(files.taskStatusPanel, "const phaseRows = useMemo", "return null");
      assertIncludes(files.styles, ".taskGantt");
      assertIncludes(files.styles, ".taskPhaseGantt");
      assertIncludes(files.styles, ".taskTokenBadge");
      assertIncludes(files.styles, ".taskTokenFacts");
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
      assertNotIncludes(files.app, "isStructureReadyForRules(workflow)");
      assertNotIncludes(files.app, 'hasUsableRuleReport(workflow)');
      assertNotIncludes(files.app, 'hasStructureBlockers(workflow)');
      assertIncludes(files.app, 'workflow.setStage(fallback)');
      assertIncludes(files.app, 'workflow.isParseTaskRunning');
      assertIncludes(files.app, 'workflow.isStructureAiReviewTaskRunning');
      assertIncludes(files.app, "结构解析执行中，完成后才能检查规则。");
      assertIncludes(files.app, "结构 AI 复核执行中，完成后才能检查规则。");
      assertIncludes(files.app, "等待后端同步 workflow 阶段状态后再进入规则检查。");
      assertIncludes(files.app, "等待后端同步 workflow 阶段状态后再进入修复论文。");
      assertIncludes(files.app, "请先上传论文，并点击新建检查报告或选择历史检查报告。");
      assertIncludes(files.app, "请先在结构解析页完成前置门禁。");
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
      assertIncludes(files.structurePage, "结构解析页负责承接结构阻断、章节骨架复核和局部结构处理");
      assertIncludes(files.styles, ".primaryFlowButtons");
      assertNotIncludes(files.styles, ".returnUploadButton");
    }
  },
  {
    name: "structure helpers prefer tree review overlay over legacy confirmation payloads",
    run: () => {
      assertIncludes(files.structureLib, "structureReviewOverlay(structure)");
      assertIncludes(files.structureLib, "overlay?.content_review_items");
      assertIncludes(files.structureLib, "overlay?.chapter_review_items");
      assertIncludes(files.structureLib, "paper_structure_tree.review_overlay");
      assertIncludes(files.structureLib, "const overlayItems = dedupeReviewItems([");
      assertIncludes(files.structureLib, "extractResolvedStructureReviewItems");
      assertIncludes(files.structureLib, "overlayReviewItemToStructureReviewItem");
      assertIncludes(files.structureLib, 'review_kind: reviewKind');
      assertIncludes(files.structureLib, 'source: "paper_structure_tree.review_overlay"');
      assertNotIncludes(files.structurePage, "<strong>规则结构</strong>");
      assertIncludes(files.structurePage, "推荐 {workspaceItem.preferredCandidateLabel}");
      assertIncludes(files.structurePage, "共识 {workspaceItem.consensusLabel}");
      assertIncludes(files.structurePage, "最终采用：AI 结构");
      assertIncludes(files.structurePage, "最终采用：原结构（默认）");
      assertIncludes(files.structurePage, "decisionStatus === \"accepted\" && !currentDecision?.ai_review_suggestion");
      assertIncludes(files.structurePage, "decisionStatus === \"accepted\" && currentDecision?.ai_review_suggestion");
      assertNotIncludes(files.structurePage, "规则侧没有返回候选子结构");
      assertIncludes(files.controller, "restoredStructureAcceptance(loaded)");
      assertIncludes(files.controller, "hasStructureDecisions(detailed)");
      assertIncludes(files.controller, "structureReviewDecisionKeys(reviewId)");
      assertIncludes(files.controller, "extractChapterStructureGateItems");
      assertIncludes(files.controller, "preloadStructureReviewDetails(loaded, sessionId, options.token)");
      assertIncludes(files.controller, "preloadedStructureReviewDetails");
      assertIncludes(files.controller, "loadStructureReviewDetail(sessionId, item.review_id, token)");
      assertIncludes(files.controller, "slice(0, 12)");
      assertIncludes(files.controller, "sessionRequestToken(sessionId, token)");
      assertIncludes(files.structurePage, "[...reviewItems, ...resolvedReviewItems]");
      assertIncludes(files.structurePage, "sourceBlockTextByIndex(compare)");
      assertIncludes(files.structurePage, "diff.before ?? diff.local");
      assertIncludes(files.structurePage, "diff.after ?? diff.ai");
      assertIncludes(files.structurePage, "structureDiffSideValue(diff, compare, \"before\")");
      assertIncludes(files.structurePage, "structureDiffSideValue(diff, compare, \"after\")");
      assertIncludes(files.structurePage, "record.title");
      assertIncludes(files.structurePage, "Array.isArray(shared?.paragraphs)");
      assertIncludes(files.structurePage, "typeof shared?.shared_text === \"string\"");
      assertIncludes(files.structurePage, "record.display_line");
      assertIncludes(files.structurePage, "record.heading_number");
      assertIncludes(files.structurePage, "record.numbering_raw");
      assertIncludes(files.structurePage, "startsWithHeadingNumber");
      assertIncludes(files.structurePage, "isHeadingRole(role)");
      assertIncludes(files.structurePage, "shouldExposeStructureRoleInDiff(role)");
      assertIncludes(files.structurePage, "textAlreadyIncludesRoleLabel(baseText, roleLabel)");
      assertIncludes(files.structurePage, "formula_caption: \"公式标题\"");
      assertIncludes(files.structurePage, "figure_caption: \"图标题\"");
      assertIncludes(files.structurePage, "table_caption: \"表标题\"");
      assertIncludes(files.structurePage, "lineNumber?: string");
      assertIncludes(files.structurePage, "const lineNumber = blocks.length > 0 ? blocks.join(\",\") : \"\"");
      assertIncludes(files.structurePage, "className=\"structureCodeDiffLineNumber\"");
      assertIncludes(files.structurePage, "aria-label={line.lineNumber ? `块 ${line.lineNumber}` : \"无块号\"}");
      assertIncludes(files.structurePage, "const visibleDiffLines = structureDiffLines.some");
      assertIncludes(files.structurePage, "const compare = asRecord(evidence?.structure_tree_compare)");
      assertIncludes(files.structurePage, "hasCodeDiffLines ? compareDiffLines : overlayDiffLines");
      assertNotIncludes(files.structurePage, "AI 文字提示");
      assertNotIncludes(files.structurePage, "列表只保留可决策摘要");
      assertNotIncludes(files.structurePage, "查看详情");
      assertNotIncludes(files.structurePage, "structureReviewTextOnly");
      assertNotIncludes(files.structurePage, "structureDiffContextBlock");
      assertNotIncludes(files.structurePage, "当前差异块");
      assertNotIncludes(files.structurePage, "上一段");
      assertNotIncludes(files.structurePage, "下一段");
      assertNotIncludes(files.styles, ".structureReviewTextOnly");
      assertIncludes(files.structurePage, "section_body: \"正文\"");
      assertIncludes(files.structurePage, "section_heading: \"二级标题\"");
      assertIncludes(files.structurePage, "normalizedKey === \"blocks\"");
      assertIncludes(files.structurePage, "structureCodeDiffLineDelete");
      assertIncludes(files.structurePage, "structureCodeDiffLineAdd");
      assertIncludes(files.structurePage, "structureCodeDiffSign");
      assertIncludes(files.structurePage, "<code>{line.before || \"空\"}</code>");
      assertIncludes(files.structurePage, "<code>{line.after || \"空\"}</code>");
      assertNotIncludes(files.structurePage, "当前：{line.before || \"空\"}");
      assertNotIncludes(files.structurePage, "AI：{line.after || \"空\"}");
      assertNotIncludes(files.structurePage, "<code>{line.lineNumber");
      assertIncludes(files.styles, ".structureCodeDiffLineDelete");
      assertIncludes(files.styles, ".structureCodeDiffLineNumber");
      assertIncludes(files.styles, ".structureCodeDiffSign");
      assertIncludes(files.styles, "grid-template-columns: 44px 24px minmax(0, 1fr);");
      assertIncludes(files.styles, "font-variant-numeric: tabular-nums;");
      assertNotIncludes(files.styles, ".structureDiffContextBlock");
      assertNotIncludes(files.styles, ".structureDiffContextLine.current");
      assertIncludes(files.styles, "background: #fff1f1;");
      assertIncludes(files.styles, ".structureCodeDiffLineAdd");
      assertIncludes(files.styles, "background: #edf9f0;");
    }
  },
  {
    name: "upload page is historical report entry",
    run: () => {
      assertIncludes(files.uploadPage, "历史检查报告");
      assertIncludes(files.uploadPage, "曾经上传的论文");
      assertIncludes(files.uploadPage, "documentHistoryList");
      assertIncludes(files.uploadPage, "仅保存在当前浏览器本地，不缓存 Word 文件本体。");
      assertIncludes(files.uploadPage, "onSelectDocument(item)");
      assertIncludes(files.uploadPage, "onForgetDocument(item.document_id)");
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
      assertIncludes(files.controller, "documentHistoryShareToken");
      assertIncludes(files.controller, "function sessionRequestToken");
      assertIncludes(files.controller, "apiPathWithToken(`/api/sessions/${sessionId}/tasks?limit=12`, token)");
      assertIncludes(files.controller, "apiPathWithToken(`/api/tasks/${taskId}`, token)");
      assertIncludes(files.controller, "loadTaskHistory(sessionId, { silent: true, token: restoreToken })");
      assertIncludes(files.controller, "loadStructure(sessionId, { silent: true, token: restoreToken })");
      assertIncludes(files.controller, "apiPathWithToken(`/api/documents/${document.document_id}/parse`, token)");
      assertIncludes(files.controller, "loadDocumentSessions(document.document_id, { silent: true, token");
      assertIncludes(files.controller, "selectedOrLatestSessionId");
      assertIncludes(files.controller, "selectedSessionId: sessionId");
      assertIncludes(files.controller, "documentSessionsPathWithToken(documentId, options.token, options.selectedSessionId)");
      assertIncludes(files.controller, "const restoreToken =");
      assertIncludes(files.controller, "token: restoreToken");
      assertIncludes(files.controller, "apiPathWithToken(`/api/sessions/${sessionId}`, options.token)");
      assertIncludes(files.controller, "readDocumentHistory");
      assertIncludes(files.controller, "documentHistory");
      assertIncludes(files.controller, "selectDocumentFromHistory");
      assertIncludes(files.controller, "rememberDocumentHistory");
      assertIncludes(files.controller, "removeDocumentHistoryItem");
      assertIncludes(files.controller, "markDocumentHistoryUnavailable");
      assertIncludes(files.controller, "documentPathWithToken(item.document_id, item.share_token)");
      assertIncludes(files.workflow, "paper-web-document-history-v1");
      assertIncludes(files.workflow, "const WORKFLOW_CACHE_MAX_CHARS = 20_000;");
      assertIncludes(files.workflow, "upsertDocumentHistoryItem");
      assertIncludes(files.workflow, "readDocumentHistory");
      assertIncludes(files.workflow, "writeDocumentHistory");
      assertIncludes(files.workflow, "removeDocumentHistoryItem");
      assertIncludes(files.workflow, "documentSessionsPathWithToken");
      assertIncludes(files.workflow, "session_id: session.session_id");
      assertNotIncludes(files.workflow, "structure_ai_review_gate: compactStructureAiReviewGate");
      assertNotIncludes(files.workflow, "structure_confirmation: session.structure_confirmation");
      assertNotIncludes(files.workflow, "paper_structure_tree_path");
      assertIncludes(files.controller, "function latestSessionId");
      assertIncludes(files.controller, "autoSelectLatestSession");
      assertIncludes(files.controller, "restoreSession(cached.session.session_id");
      assertIncludes(files.controller, "const autoSelectLatestSession = !shared.documentId && Boolean(cached.documentRecord?.document_id);");
      assertIncludes(files.controller, "if (shared.documentId) setWorkflowStage(shared.stage || \"upload\", { manual: true });");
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
      assertIncludes(files.controller, "const initialStage = sharedWorkflow.stage ||");
      assertIncludes(files.controller, "sharedStage: sharedWorkflow.stage");
      assertIncludes(files.app, "workflow.sharedStage && workflow.stage === workflow.sharedStage && !backendStageState(workflow)");
      assertIncludes(files.controller, "cachedMatchesUrl && !shared.stage");
      assertIncludes(files.controller, "function isInvalidShareTokenError");
      assertIncludes(files.controller, "invalid or missing document share token");
      assertIncludes(files.controller, 'if (isInvalidShareTokenError(err)) {');
      assertIncludes(files.controller, "writeSharedWorkflowLocation();");
      assertIncludes(files.controller, 'setWorkflowStage("upload", { manual: true });');
      assertIncludes(files.controller, 'setError("");');
      assertIncludes(files.controller, "restoredTaskIds");
      assertIncludes(files.controller, "restoredTaskIds.current.add(latestTaskId)");
      assertIncludes(files.controller, "if (restoredTaskIds.current.has(lastTask.task_id)) return;");
      assertOrder(files.controller, "writeSharedWorkflowLocation(", "await restoreDocument(documentId");
      assertOrder(files.controller, "await loadDocumentSessions(documentId", "await restoreSession(targetSessionId");
      assertIncludes(files.controller, "已选择历史论文，请从历史检查报告中选择或新建检查报告。");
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
      assertIncludes(files.controller, 'setWorkflowStage("structure")');
      assertIncludes(files.controller, 'restoreSession(sessionId, { stage: "structure", token: documentRecord?.share_token })');
      assertIncludes(files.controller, "setWorkflowStage(options.stage ?? stage, { manual: true, sessionId });");
      assertIncludes(files.controller, "mainWorkflowStageState");
      assertIncludes(files.controller, "normalizeMainWorkflowStage");
      assertIncludes(files.controller, "workflowStageState?.recommended_stage");
      assertNotIncludes(files.controller, "synthesizeMainWorkflowStageState");
      assertIncludes(files.controller, 'if (stages.find((item) => item.id === stage)?.group !== "main") return;');
      assertIncludes(files.controller, 'if (sharedWorkflow.stage && !isTaskPolling) return;');
      assertIncludes(files.controller, 'setWorkflowStage(recommended);');
      assertIncludes(files.controller, 'const isGenerateTaskRunning = hasActiveTaskKind("generate_document");');
      assertIncludes(files.controller, 'const isReviewGeneratedTaskRunning = hasActiveTaskKind("review_generated_document");');
      assertIncludes(files.controller, 'const isValidateTaskRunning = hasActiveTaskKind("validate_document");');
      assertIncludes(files.controller, 'const isApplyPreviewRerunTaskRunning = hasActiveTaskKind("apply_preview_fixes_and_rerun");');
      assertNotIncludes(files.controller, "reconcileStageWithSession(");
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
      assertIncludes(files.controller, 'setWorkflowStage("fixes", { manual: true, sessionId: targetSessionId });');
      assertIncludes(files.controller, "await generate(targetSessionId)");
      assertOrder(files.controller, "await loadRuleReport(targetSessionId, { silent: true })", 'setWorkflowStage("fixes", { manual: true, sessionId: targetSessionId });');
      assertOrder(files.controller, 'setWorkflowStage("fixes", { manual: true, sessionId: targetSessionId });', "await generate(targetSessionId)");
      assertIncludes(files.controller, 'setWorkflowStage("fixes", { manual: true, sessionId: session.session_id });');
      assertIncludes(files.controller, "if (applied.result.gate_status === \"ready\") {\n        await runRules(session.session_id);\n      }");
      assertNotIncludes(files.controller, "if (applied.result.gate_status === \"ready\") {\n        setStage(\"rules\");");
      assertNotIncludes(files.controller, "await loadRuleReport(targetSessionId, { silent: true });\n      setStage(\"structure\");");
      assertNotIncludes(files.rulesPage, "ruleWorkflowConsole");
      assertNotIncludes(files.rulesPage, "buildRuleWorkflowSteps");
      assertNotIncludes(files.styles, ".ruleWorkflowConsole");
      assertNotIncludes(files.styles, ".ruleWorkflowStep");
      assertNotIncludes(files.rulesPage, "reportRepairSummary");
      assertNotIncludes(files.rulesPage, "需内容确认");
      assertNotIncludes(files.rulesPage, "自动规则修复");
      assertNotIncludes(files.rulesPage, "结构风险");
      assertNotIncludes(files.rulesPage, "开始自动修复并生成");
      assertNotIncludes(files.rulesPage, "前往结构解析");
      assertNotIncludes(files.rulesPage, "onOpenStructure");
      assertNotIncludes(files.rulesPage, "当前有");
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
      assertIncludes(files.ruleDrilldown, "return true;");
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
      assertIncludes(files.ruleDrilldown, "LocatorEvidence");
      assertIncludes(files.ruleDrilldown, "结构定位证据");
      assertIncludes(files.ruleDrilldown, "boundary_fact_ids");
      assertNotIncludes(files.ruleDrilldown, "建议动作");
      assertNotIncludes(files.ruleDrilldown, "StructureReviewHint");
      assertNotIncludes(files.ruleDrilldown, "StructureBlockerActions");
      assertIncludes(files.rulesLib, "格式问题");
      assertIncludes(files.rulesLib, "coverage_evidence");
      assertIncludes(files.rulesLib, "ai_review_evidence");
      assertIncludes(files.rulesLib, "locator_evidence");
      assertIncludes(files.rulesLib, "normalizeLocatorEvidence");
      assertIncludes(files.rulesLib, "extractAiReviewEvidence");
      assertIncludes(files.rulesLib, "result.ai_review");
      assertNotIncludes(files.rulesLib, "可规则修复");
      assertIncludes(files.paperPreview, "headerActions");
      assertIncludes(files.paperPreview, "paperTitleActions");
      assertIncludes(files.styles, ".ruleReportLayout");
      assertIncludes(files.styles, ".ruleReportLayout.paperCollapsed");
      assertIncludes(files.styles, ".keywordCoverageEvidence li strong");
      assertIncludes(files.styles, ".aiReviewEvidence");
      assertIncludes(files.styles, ".locatorEvidence");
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
      assertIncludes(files.structureLib, 'value === "references"');
      assertIncludes(files.structureLib, 'value === "acknowledgements"');
      assertIncludes(files.structureLib, 'return value;');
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
      assertIncludes(files.fixesPage, 'className="optionalRepairMeta"');
      assertIncludes(files.fixesPage, "可选流程，{repairableRows.length || previewReadyCount || 0} 项可确认，{selectedCount} 项已确认。");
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
      assertCount(files.generatePage, "<DownloadReadinessPanel", 1);
      assertIncludes(files.generatePage, "defaultGeneratedPaperCollapsed");
      assertIncludes(files.generatePage, "defaultGeneratedPaperCollapsed(embedded)");
      assertIncludes(files.generatePage, "<details open={blockingRiskCount === 0 && !sourceReportMissing}>");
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
      assertIncludes(files.controller, 'setWorkflowStage("fixes", { manual: true, sessionId: session.session_id });');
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
      assertIncludes(files.structurePage, "type StructureSummaryLine");
      assertIncludes(files.structurePage, "summarizeStructureTree");
      assertIncludes(files.structurePage, "changedBlockIndexesFromDiffs(diffs)");
      assertIncludes(files.structurePage, "const canFinalizeStructure = canConfirm");
      assertIncludes(files.structurePage, "&& allConfirmableItems.length > 0");
      assertIncludes(files.controller, "function structureAiSuggestionForItem");
      assertIncludes(files.controller, "rawRecord.ai_subtree");
      assertIncludes(files.styles, ".structureIssueSummaryLine.changed");
      assertIncludes(files.generatePage, "const hardBlockingRiskCount = generationBlockedRows.length + structureRows.length;");
      assertIncludes(files.generatePage, "const deliveryBlockingCount = Number(preview?.summary?.generated_comparison_blocking_count ?? 0);");
      assertIncludes(files.generatePage, "const deliveryBlockedByBackend = generatedReady && Boolean(preview?.summary) && !backendDownloadReady;");
      assertIncludes(files.generatePage, "const hasBlockingDeliveryRisk = hardBlockingRiskCount > 0 || sourceReportMissing || deliveryBlockingCount > 0 || deliveryBlockedByBackend;");
      assertIncludes(files.generatePage, "buildGeneratedManualResolutionPlan(comparison)");
      assertIncludes(files.generatePage, "buildManualResolutionFollowupSummary(generated?.manual_resolution_followup)");
      assertIncludes(files.generationLib, "manual_resolution_plan");
      assertIncludes(files.generationLib, "manualResolutionFollowupStatusLabel");
      assertIncludes(files.generatePage, "人工整改路径");
      assertIncludes(files.generatePage, "人工整改后验收");
      assertIncludes(files.generatePage, "后端按源会话人工整改规则号和 post-check 对照当前生成稿复检");
      assertIncludes(files.generatePage, "ManualResolutionFollowupList");
      assertIncludes(files.generatePage, "后端下载门禁会保持未就绪");
      assertIncludes(files.generatePage, "当前后端允许下载");
      assertNotIncludes(files.generatePage, "该提示不阻断下载");
      assertIncludes(files.generatePage, "打开源 DOCX，找到未被正文引用的参考文献编号");
      assertIncludes(files.generatePage, "如果该文献确实被论文使用");
      assertIncludes(files.generatePage, "AI 只能辅助建议引用放置位置");
      assertIncludes(files.generatePage, "查看规则与复核项");
      assertIncludes(files.generatePage, "manualResolutionTechnicalLabel(group.ruleIds)");
      assertIncludes(files.generatePage, "manualResolutionTechnicalLabel(group.postChecks)");
      assertIncludes(files.generatePage, "上传修正后的源 DOCX");
      assertIncludes(files.generatePage, "回到源规则检查");
      assertIncludes(files.generatePage, "manualResolutionActions");
      assertIncludes(files.styles, ".manualResolutionItem ol");
      assertIncludes(files.styles, ".manualResolutionItem details");
      assertIncludes(files.app, "onOpenUpload={workflow.openManualSourceUpload}");
      assertIncludes(files.controller, "function openManualSourceUpload()");
      assertIncludes(files.controller, "buildGeneratedManualResolutionPlan(comparison)");
      assertIncludes(files.controller, "manual_resolution_source_session_id");
      assertIncludes(files.controller, "manual_resolution_source_token");
      assertIncludes(files.controller, "setManualResolutionSource");
      assertIncludes(files.controller, "当前正在处理生成复检人工整改");
      assertIncludes(files.controller, "上传修正后的源 DOCX 后会新建检查报告");
      assertIncludes(files.controller, "if (isMissingSessionError(err)) {\n          return null;\n        }\n        setError");
      assertIncludes(files.controller, "if (isMissingSessionError(err)) {\n          return [];\n        }\n        setError");
      assertIncludes(files.app, "canDownload={Boolean(workflow.preview?.summary?.download_ready)}");
      assertNotIncludes(files.app, "workflow.preview?.summary?.download_ready || workflow.generated");
      assertIncludes(files.generatePage, "const backendDownloadReady = Boolean(preview?.summary?.download_ready);");
      assertIncludes(files.generatePage, "const manualResolutionBlocksDownload = manualResolutionGroups.length > 0 && !backendDownloadReady;");
      assertIncludes(files.generatePage, "const previewItemCount = Number(preview?.summary?.preview_item_count ?? 0);");
      assertIncludes(files.generatePage, "const canDownloadDocx = Boolean(backendDownloadReady && canDownload && downloadUrl);");
      assertNotIncludes(files.generatePage, "preview?.summary?.download_ready || canDownload");
      assertIncludes(files.controller, "setPreview(loaded.result);\n      setError(\"\");");
      assertIncludes(files.generatePage, "后端预览未授权下载");
      assertIncludes(files.generatePage, 'deliveryBlockReason={deliveryBlockReason}');
      assertIncludes(files.generatePage, 'deliveryBlockReason === "generated_docx_missing"');
      assertIncludes(files.generatePage, "生成产物缺失");
      assertIncludes(files.generatePage, "即使生成稿复检已清，也必须重新生成或恢复产物后才能下载");
      assertIncludes(files.generatePage, 'manualResolutionBlocksDownload ? "statusPill blocked" : "statusPill advisory"');
      assertIncludes(files.generatePage, 'manualResolutionBlocksDownload ? "待人工处理" : "建议人工核对"');
      assertNotIncludes(files.generatePage, "人工整改和规则风险作为提示继续展示");
      assertIncludes(files.generatePage, 'className={canDownloadDocx ? "buttonLink" : "buttonLink disabled"}');
      assertIncludes(files.generatePage, "在线预览 <strong>{previewItemCount}</strong>");
      assertIncludes(files.generatePage, "previewItemCount={previewItemCount}");
      assertIncludes(files.generatePage, "previewItemCount: number;");
      assertIncludes(files.generatePage, "generatedComparisonResults(comparison)");
      assertIncludes(files.generatePage, "Object.values(results).filter(isRecord)");
      assertIncludes(files.styles, ".manualResolutionPanel");
      assertIncludes(files.styles, ".manualResolutionGrid");
      assertIncludes(files.styles, ".manualResolutionActions");
      assertIncludes(files.styles, ".manualResolutionFollowupPanel");
      assertIncludes(files.styles, ".manualResolutionFollowupGrid");
      assertIncludes(files.styles, ".statusPill.advisory");
      assertIncludes(files.workflowTypes, "manual_resolution_plan");
      assertIncludes(files.workflowTypes, "manual_resolution_followup");
      assertIncludes(files.controller, "manual_resolution_followup: session.manual_resolution_followup");
      assertIncludes(files.controller, "setGenerated(generatedWorkflowFromSession(restored.session));");
      assertIncludes(files.controller, "setGenerated(generatedWorkflowFromSession(normalized.session));");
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
      assertIncludes(files.ruleCatalogPage, "自然段落拆分契约");
      assertIncludes(files.ruleCatalogPage, "engineContract?.structure?.paragraph_units?.split_model_schema_version");
      assertIncludes(files.ruleCatalogPage, "engineContract?.structure?.paragraph_units?.split_model_hash");
      assertIncludes(files.app, "engineContract={workflow.engineContract}");
      assertNotIncludes(files.structurePage, "自然段落证据");
      assertNotIncludes(files.structurePage, "engineContract?.structure?.paragraph_units");
      assertNotIncludes(files.structurePage, "paragraphUnitContract");
      assertIncludes(files.ruleCatalogPage, "结构树媒体拆分候选");
      assertIncludes(files.ruleCatalogPage, "engineContract?.structure?.paper_structure_tree?.media_split_candidates?.schema_version");
      assertIncludes(files.ruleCatalogPage, "engineContract?.structure?.paper_structure_tree?.media_split_candidates?.index_model_hash");
      assertIncludes(files.ruleCatalogPage, "结构树媒体绑定拆分来源");
      assertIncludes(files.ruleCatalogPage, "engineContract?.structure?.paper_structure_tree?.media_binding_split_summary?.schema_version");
      assertIncludes(files.ruleCatalogPage, "engineContract?.structure?.paper_structure_tree?.media_binding_split_summary?.index_model_hash");
      assertIncludes(files.ruleCatalogPage, "规则问题视图结构化字段");
      assertIncludes(files.ruleCatalogPage, "engineContract?.format_rules?.rule_issue_view_structured_fields?.schema_version");
      assertIncludes(files.ruleCatalogPage, "engineContract?.format_rules?.rule_issue_view_structured_fields?.string_parsing_allowed");
      assertIncludes(files.ruleCatalogPage, "engineContract?.format_rules?.rule_issue_view_structured_fields?.contract_hash");
      assertIncludes(files.ruleCatalogPage, "禁字符串解析");
      assertIncludes(files.rulesPage, "后端问题视图摘要");
      assertIncludes(files.rulesPage, "formatRuleIssueViewSummary(report)");
      assertIncludes(files.rulesPage, "issueView.structured_detail_count");
      assertIncludes(files.rulesPage, "issueView.structured_expected_actual_count");
      assertIncludes(files.ruleCatalogPage, "生成复检定位 Markdown 展示限制");
      assertIncludes(files.ruleCatalogPage, "engineContract?.generated_format?.locator_attribution_markdown_display?.schema_version");
      assertIncludes(files.ruleCatalogPage, "engineContract?.generated_format?.locator_attribution_markdown_display?.boundary_fact_id_max_visible");
      assertIncludes(files.ruleCatalogPage, "生成复检人工整改契约");
      assertIncludes(files.ruleCatalogPage, "engineContract?.generated_format?.manual_resolution_plan?.schema_version");
      assertIncludes(files.ruleCatalogPage, "engineContract?.generated_format?.manual_resolution_plan?.post_check_source");
      assertIncludes(files.workflowTypes, "paragraph_units?:");
      assertIncludes(files.workflowTypes, "paper_structure_tree?:");
      assertIncludes(files.workflowTypes, "media_split_candidates?:");
      assertIncludes(files.workflowTypes, "media_binding_split_summary?:");
      assertIncludes(files.workflowTypes, "generated_format?:");
      assertIncludes(files.workflowTypes, "locator_attribution_markdown_display?:");
      assertIncludes(files.workflowTypes, "manual_resolution_plan?:");
      assertIncludes(files.workflowTypes, "rule_issue_view_structured_fields?:");
      assertIncludes(files.workflowTypes, "structured_detail_count?: number;");
      assertIncludes(files.workflowTypes, "structured_expected_actual_count?: number;");
      assertIncludes(files.workflowTypes, "string_parsing_allowed?: boolean;");
      assertIncludes(files.workflowTypes, "split_model_hash?: string;");
      assertIncludes(files.workflowTypes, "index_model_hash?: string;");
      assertIncludes(files.workflowTypes, "boundary_fact_id_max_visible?: number;");
      assertIncludes(files.workflowTypes, "source_block_field_count?: number;");
      assertIncludes(files.workflowTypes, "summary_field?: string;");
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
      assertIncludes(files.controller, "const suggestion = structureAiSuggestionForItem(item);");
      assertIncludes(files.controller, "decision.ai_review_suggestion = suggestion");
      assertIncludes(files.controller, "applyStructureAiReview");
      assertIncludes(files.controller, "/structure/ai-review/apply");
      assertIncludes(files.controller, 'actionId: "structure.aiReview.apply.persist"');
      assertIncludes(files.controller, 'setWorkflowStage("structure")');
      assertIncludes(files.controller, "await loadStructure(session.session_id, { silent: true })");
      assertIncludes(files.structurePage, "const visibleNumber = humanReadableTargetNumber(path, firstText(target.number));");
      assertIncludes(files.structurePage, "const visibleText = mergeVisibleNumberAndTitle(visibleNumber, title) || path;");
      assertIncludes(files.structurePage, "onSelectAiItems");
      assertIncludes(files.structurePage, "确认结构并进入规则检查");
      assertIncludes(files.app, "onSelectKeepItems={workflow.confirmBulkKeepStructureAndRunRules}");
      assertIncludes(files.app, "onSelectAiItems={workflow.confirmBulkAiStructureAndRunRules}");
      assertIncludes(files.app, "workflow.saveStructureReviewDecision(item, status");
      assertIncludes(files.controller, "confirmBulkKeepStructureAndRunRules");
      assertIncludes(files.controller, "confirmBulkAiStructureAndRunRules");
      assertIncludes(files.controller, "await applyAcceptedStructureItems();");
      assertIncludes(files.controller, "autoRulesTaskId");
      assertIncludes(files.controller, "setWorkflowStage(\"rules\")");
      assertIncludes(files.controller, "confirmStructureAndRunRules");
      assertIncludes(files.controller, 'actionId: "structure.confirm.finalize"');
      assertIncludes(files.controller, 'actionId: "structure.confirm.keepAndRun"');
      assertIncludes(files.controller, 'actionId: "structure.confirm.aiAndRun"');
      assertIncludes(files.controller, "decision.notes = \"一键保留原结构\";");
      assertIncludes(files.structurePage, "structureAlreadyAdvanced");
      assertIncludes(files.structurePage, "结构已确认并进入后续阶段，结构决策按钮已锁定。");
      assertIncludes(files.controller, "options: { token?: string } = {}");
      assertIncludes(files.controller, "const task = await loadTask(taskId, { token: options.token });");
      assertIncludes(files.controller, "await loadTaskHistory(sessionId || contextSessionId, { token: options.token });");
      assertIncludes(files.controller, "await rememberTask(parsed.task_id, parsed.session_id, { token });");
      assertIncludes(files.controller, "await rememberTask(taskId, sessionId, { token: document.share_token });");
      assertIncludes(files.controller, "generatedWorkflowFromSession");
      assertIncludes(files.controller, "mergeGeneratedWorkflowFromRestoredTask");
      assertIncludes(files.controller, "restoredGeneratedTaskIds");
      assertIncludes(files.controller, "if (restoredGenerated) setGenerated(restoredGenerated);");
      assertIncludes(files.controller, "if (restoredGenerated) restoredGeneratedTaskIds.current.add(latestTaskId);");
      assertIncludes(files.generationLib, "figure_asset.preservation.source_image_present");
      assertIncludes(files.generationLib, "failure_details: [singleDetail]");
      assertIncludes(files.controller, "structureDecisionsByReviewId");
      assertIncludes(files.controller, "submitStructureAcceptanceDecisions");
      assertIncludes(files.controller, "await applyStructureAiReview(item);");
      assertNotIncludes(files.controller, 'actionId: "structure.aiReview.apply"');
      assertIncludes(files.structurePage, "结构复核列表");
      assertIncludes(files.structurePage, "结构复核阻断");
      assertIncludes(files.structurePage, "一键保留原结构");
      assertIncludes(files.structurePage, "一键采用 AI 结构");
      assertNotIncludes(files.structurePage, "这些问题来自规则检查前置门禁");
      assertNotIncludes(files.structurePage, "局部结构复核队列");
      assertNotIncludes(files.structurePage, "if (!issue) return null;");
      assertNotIncludes(files.structurePage, "const rawIssue = asRecord(issue.raw) ?? {};");
      assertNotIncludes(files.structurePage, "const rawTarget = asRecord(rawIssue.target) ?? {};");
      assertNotIncludes(files.structurePage, "const nestedTarget = asRecord(rawTarget.target) ?? {};");
      assertIncludes(files.structurePage, "function mergeVisibleNumberAndTitle(visibleNumber: string, title: string)");
      assertNotIncludes(files.structurePage, "const failureDetails = Array.isArray(issue.failure_details) ? issue.failure_details : [];");
      assertNotIncludes(files.structurePage, "const detailRecord = asRecord(detail) ?? {};");
      assertNotIncludes(files.structurePage, "return asRecord(detailRecord.target) ?? {};");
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
      assertIncludes(files.structureReviewPage, "运行AI复核");
      assertIncludes(files.structureReviewPage, "canAiReviewStructureItem(item)");
      assertIncludes(files.structureReviewPage, "const isOverlayReview = Boolean(overlayPreview);");
      assertIncludes(files.structureReviewPage, "const canRunReview = !isOverlayReview && canAiReviewStructureItem(item);");
      assertIncludes(files.structureReviewPage, "{!isOverlayReview ? (");
      assertIncludes(files.structureReviewPage, "disabled={!canRunReview");
      assertIncludes(files.structureReviewPage, "整体结构复核被阻断");
      assertIncludes(files.structureReviewPage, "AI 返回未形成可拆分的结构修改");
      assertIncludes(files.structureReviewPage, "holisticTaskParagraphSummary");
      assertIncludes(files.structureReviewPage, "AI 结果与本地结构存在差异。");
      assertIncludes(files.structureReviewPage, 'beforeTitle: "当前本地结构"');
      assertIncludes(files.structureReviewPage, 'afterTitle: "AI 候选结构"');
      assertNotIncludes(files.structureReviewPage, "当前对象类型不支持 AI 单条复核");
      assertNotIncludes(files.structureReviewPage, "AI 建议划分");
      assertNotIncludes(files.structureReviewPage, "结构分段发现");
      assertIncludes(files.structureReviewPage, "ReviewAdvancedInfo");
      assertIncludes(files.structureReviewPage, "AI 输入 task");
      assertIncludes(files.structureReviewPage, "AI 输出 suggestion");
      assertIncludes(files.structureReviewPage, "用户决策 decision");
      assertIncludes(files.structureReviewPage, "复核对象 item");
      assertIncludes(files.structureReviewPage, "ReviewContentPreview");
      assertIncludes(files.structureReviewPage, "章节结构复核");
      assertIncludes(files.structureReviewPage, "正文结构复核");
      assertNotIncludes(files.structureReviewPage, 'currentTitle="当前正文"');
      assertIncludes(files.structureReviewPage, "structureComparePreviewLines");
      assertNotIncludes(files.structureReviewPage, "默认采用结构（AI）");
      assertIncludes(files.structureReviewPage, "原结构");
      assertIncludes(files.structureReviewPage, "originalLines");
      assertIncludes(files.structureReviewPage, "structureTreeText(tree.title, tree.heading, tree.name, tree.text_hint)");
      assertIncludes(files.structureReviewPage, "推荐候选");
      assertIncludes(files.structureReviewPage, "AI 基线");
      assertIncludes(files.structureReviewPage, "ContentStructureDiffCards");
      assertIncludes(files.structureReviewPage, "StructureCompareSummary");
      assertIncludes(files.structureReviewPage, "const directBlockRange = Array.isArray(tree.block_range) ? tree.block_range : undefined;");
      assertIncludes(files.structureReviewPage, "? `${titleText} [${directRange}] + ${children} 个子节点`");
      assertIncludes(files.structureReviewPage, ": `${titleText} [${directRange}] · ${type}`;");
      assertIncludes(files.structureReviewPage, "StructureReviewDecisionBar");
      assertIncludes(files.structureReviewPage, "detailCurrentParagraphs");
      assertIncludes(files.structureReviewPage, "detailAiParagraphs");
      assertIncludes(files.structureReviewPage, "navigationCompareParagraphs");
      assertIncludes(files.structureReviewPage, "aiAppliedDisplaySegments");
      assertIncludes(files.structureReviewPage, "taskContentSegments");
      assertIncludes(files.structureReviewPage, "taskContentSegmentText");
      assertIncludes(files.structureReviewPage, "isBodyListSegment");
      assertIncludes(files.structureReviewPage, "aiAppliedSegmentLines");
      assertNotIncludes(files.structureReviewPage, "建议分割点");
      assertIncludes(files.structureReviewPage, "proposed_segments");
      assertIncludes(files.structureReviewPage, "block_role_updates");
      assertIncludes(files.structureReviewPage, "caption_bindings");
      assertNotIncludes(files.structureReviewPage, "StructureRecordCard");
      assertNotIncludes(files.structureReviewPage, "NavigationScopePreview");
      assertIncludes(files.structureReviewPage, "正文范围不一致，不能直接合并 chaptermap。");
      assertNotIncludes(files.structureReviewPage, "以本次发送给 AI 的正文范围作为唯一对比基线。");
      assertNotIncludes(files.structureReviewPage, "当前树覆盖范围");
      assertNotIncludes(files.structureReviewPage, "AI 树覆盖范围");
      assertNotIncludes(files.structureReviewPage, "超出共享正文范围");
      assertIncludes(files.structureReviewPage, "需要重新运行结构复核");
      assertIncludes(files.structureReviewPage, "当前 session 仍是旧版结构复核产物");
      assertIncludes(files.structureReviewPage, "当前复核还没有稳定结构 diff");
      assertIncludes(files.structureReviewPage, "UnsupportedReviewEvidencePreview");
      assertIncludes(files.structureReviewPage, "原始复核对象");
      assertIncludes(files.structureReviewPage, "原始 AI 建议");
      assertIncludes(files.structureReviewPage, "原始 AI 输入");
      assertNotIncludes(files.structureReviewPage, "review?.task?.artifact ||");
      assertNotIncludes(files.structureReviewPage, "current_navigation_subtree");
      assertIncludes(files.structureReviewPage, 'onSaveDecision("accepted", adoptedNotes, true)');
      assertIncludes(files.structureReviewPage, "看完当前证据后，直接在这里决定采用 AI 结构或保留原结构。");
      assertNotIncludes(files.structureReviewPage, "reviewStatusFromSuggestion");
      assertIncludes(files.app, "{ applyAiSuggestion }");
      assertIncludes(files.structureLib, "buildPaperStructureTreeFromArtifact");
      assertIncludes(files.structureLib, "treeArtifactChildrenToStructureNodes");
      assertIncludes(files.structureLib, "extractChapterStructureGateItems");
      assertIncludes(files.structureLib, "extractStructureReviewItems");
      assertIncludes(files.structureLib, "allStructureConfirmableItems");
      assertNotIncludes(files.structureLib, "normalizeServiceReviewItem");
      assertIncludes(files.structurePage, 'const [reviewListMode, setReviewListMode] = useState<"attention" | "all">("attention")');
      assertIncludes(files.structurePage, '() => structureWorkspaceCandidates.filter((item) => item.compareStatus !== "same")');
      assertIncludes(files.structurePage, 'if (reviewListMode === "all") return structureWorkspaceCandidates;');
      assertIncludes(files.structurePage, "return structureWorkspaceItems;");
      assertIncludes(files.structurePage, ": { ...aiReviews, ...chapterGateAiReviews }");
      assertIncludes(files.structurePage, "holisticBlockedWorkspaceItem");
      assertIncludes(files.structurePage, "整体结构复核未发现需要调整的问题");
      assertIncludes(files.structurePage, "holistic_no_change");
      assertIncludes(files.structurePage, "if (!currentTree && !ruleTree && !aiTree) return null;");
      assertIncludes(files.structurePage, "整体结构复核不使用规则子结构候选。");
      assertIncludes(files.structurePage, "AI 返回未通过校验");
      assertIncludes(files.structurePage, 'displayKind: "review_error"');
      assertIncludes(files.structurePage, "这不是结构差异，而是 AI 复核结果格式错误。");
      assertIncludes(files.structurePage, "结构复核阻断");
      assertIncludes(files.structurePage, "一键保留原结构");
      assertIncludes(files.structurePage, "一键采用 AI 结构");
      assertIncludes(files.structurePage, "保留原结构");
      assertIncludes(files.structurePage, "采用 AI 结构");
      assertNotIncludes(files.structurePage, "structureBlockerPanel");
      assertNotIncludes(files.structurePage, "结构阻断工作区");
      assertIncludes(files.structurePage, "仅显示需关注项");
      assertIncludes(files.structurePage, "显示全部 AI 结构复核（{structureWorkspaceCandidates.length}）");
      assertNotIncludes(files.structurePage, 'filter(([, review]) => String(review?.suggestion?.structure_tree_compare?.status ?? "") === "changed")');
      assertIncludes(files.paperPreview, 'review_id: `paper_structure_tree:${item.path}`');
      assertIncludes(files.controller, "const storedReview = structureAiReviewForItem(session?.structure_ai_reviews, item);");
      assertIncludes(files.controller, "loadStructureReviewDetail(session.session_id, item.review_id)");
      assertIncludes(files.structureLib, "structureAiReviewLookupKeys");
      assertIncludes(files.generationLib, 'paper_structure_tree_path: "paper-structure-tree.json"');
      assertIncludes(files.ruleDetailPage, "使用当前上传论文的结构树测试。");
      assertNotIncludes(files.structureLib, "applyStructureReviewSuggestionToStructure");
      assertNotIncludes(files.structureLib, "applyChapterMapReviewRange");
      assertNotIncludes(files.structureLib, "resolveChapterMapRecord");
      assertNotIncludes(files.structureLib, "buildChapterMapReviewTree");
      assertNotIncludes(files.structureLib, "chapter_map_updated");
      assertNotIncludes(files.structureLib, "ai_review_display_override");
      assertNotIncludes(files.ruleDetailPage, "content-map 与 chapter-map");
      assertNotIncludes(files.rulesPage, "legacy_content_chapter_maps");
      assertIncludes(files.styles, ".structureProposalPanel");
      assertIncludes(files.styles, ".reviewContentPreview");
      assertIncludes(files.styles, ".contentStructureDiffCards");
      assertIncludes(files.styles, ".contentStructureDiffCard");
      assertIncludes(files.styles, ".structureDiffPaperPreview");
      assertIncludes(files.styles, ".structureDiffPaperHeader");
      assertIncludes(files.styles, ".structureDiffEntry");
      assertIncludes(files.styles, ".structureDiffHighlight");
      assertIncludes(files.styles, "white-space: pre-wrap");
      assertIncludes(files.styles, ".aiAppliedPreview");
      assertIncludes(files.styles, ".aiAppliedPaperPreview");
      assertIncludes(files.styles, ".aiAppliedSegmentLines");
      assertIncludes(files.styles, ".aiAppliedSegmentText");
      assertIncludes(files.styles, ".reviewAdvancedStack");
      assertIncludes(files.styles, ".structureRecordCard");
      assertIncludes(files.structureReviewPage, "采用 AI 结构");
      assertIncludes(files.structureReviewPage, "保留原结构");
      assertIncludes(files.structureReviewPage, "接受当前候选后会提交后端应用");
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
      assertIncludes(files.structurePage, "结构复核列表");
      assertIncludes(files.structurePage, "structure_content_ai_review_progress");
      assertIncludes(files.structurePage, "content_review_completed_count");
      assertIncludes(files.structurePage, "内容复核");
      assertIncludes(files.structurePage, "保留原结构");
      assertIncludes(files.structurePage, "采用 AI 结构");
      assertNotIncludes(files.structurePage, "标记待回退");
      assertNotIncludes(files.structurePage, "默认采用 AI 结果，必要时再回退");
      assertIncludes(files.structurePage, "AI 候选调整了");
      assertIncludes(files.structurePage, "图/表/题注结构");
      assertIncludes(files.structurePage, "局部结构候选对比");
      assertIncludes(files.structurePage, "effectiveStructureCompareStatus");
      assertIncludes(files.structurePage, "AI 复核结论为保留原结构；当前仅存在序号范围、来源引用等非采用型差异，不需要采用 AI 结构。");
      assertIncludes(files.structurePage, "原结构");
      assertIncludes(files.structurePage, "AI 结构");
      assertIncludes(files.structurePage, "当前先处理章节骨架范围问题；范围异常也会在这里展开，方便直接看正文边界。");
      assertIncludes(files.structurePage, "summarizeStructureTree");
      assertIncludes(files.structurePage, "Array.isArray(content?.children)");
      assertIncludes(files.structurePage, "structureTreeText(tree.title, tree.heading, tree.name, tree.text_hint)");
      assertIncludes(files.structurePage, "const explicitBlockRange = Array.isArray(tree.block_range) ? tree.block_range : undefined;");
      assertIncludes(files.structurePage, "const rangeStart = numericValue(tree.start_block) ?? numericValue(range?.start_block) ?? numericValue(explicitBlockRange?.[0]);");
      assertIncludes(files.structurePage, "const rangeEnd = numericValue(tree.end_block) ?? numericValue(range?.end_block) ?? numericValue(explicitBlockRange?.[1]);");
      assertIncludes(files.structurePage, "const explicit = normalizeHeadingNumber(firstText(tree.number, tree.label));");
      assertIncludes(files.structurePage, "displayStructureHeadingNumber");
      assertIncludes(files.structurePage, "ordinalFromStructurePath");
      assertIncludes(files.structurePage, "normalizeHeadingNumber");
      assertNotIncludes(files.structurePage, "workspaceCurrentParagraphs");
      assertNotIncludes(files.structurePage, "workspaceAiParagraphs");
      assertNotIncludes(files.structurePage, "CurrentStructureContentPreview");
      assertNotIncludes(files.structurePage, "SourceParagraphPreview");
      assertNotIncludes(files.structurePage, "<PaperMarkdownPreview");
      assertNotIncludes(files.structurePage, "相关目录结构");
      assertIncludes(files.styles, ".ruleDetailPage");
      assertIncludes(files.styles, ".structureReviewPage");
      assertIncludes(files.styles, ".structureHeroPanel");
      assertIncludes(files.styles, ".structureHeroHeader");
      assertIncludes(files.styles, ".structureHeroBadge");
      assertIncludes(files.styles, ".structureIssueStack");
      assertIncludes(files.styles, ".structureIssueCard");
      assertIncludes(files.styles, ".structureIssueSummaryGrid");
      assertIncludes(files.styles, ".structureIssueSummaryLine");
      assertIncludes(files.styles, ".structureIssueActions");
      assertIncludes(files.styles, ".structureReviewErrorPanel");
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
