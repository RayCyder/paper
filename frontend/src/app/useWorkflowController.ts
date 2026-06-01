import { useEffect, useMemo, useRef, useState } from "react";
import {
  apiGet,
  apiPost,
  apiPut,
  withShareToken,
  type AiEvidenceAuditRequest,
  type AiPreviewRequest,
  type ApiResult,
  type ApplyPreviewAndRerunRequest,
  type GenerationRequest,
  type StructureAiReviewRequest,
  type StructureConfirmationRequest,
  type StructureRevisionMarksRequest,
  type UserMarkCreateRequest,
  type UserMarkDraftExportRequest,
  type UserMarkDraftReplayRequest,
  type UserMarkMergeGateRequest,
  type UserMarkMergePackageRequest,
  type UserMarkPatchPreviewRequest,
  type UserMarkPromotionPlanRequest,
  type UserMarkReviewPackageRequest,
  type UserMarkReviewRequest
} from "../api/client";
import {
  allStructureConfirmableItems,
  buildStructureDecision,
  canAiReviewStructureItem,
  extractChapterStructureGateItems,
  extractStructureReviewItems,
  structureAiReviewForItem
} from "../lib/structure";
import { buildGeneratedManualResolutionPlan } from "../lib/generation";
import {
  clearWorkflowCache,
  documentPathWithToken,
  documentSessionsPathWithToken,
  findExistingDocument,
  markDocumentHistoryUnavailable,
  readDocumentHistory,
  readSharedWorkflowLocation,
  readWorkflowCache,
  removeDocumentHistoryItem,
  sha256File,
  stages,
  upsertDocumentHistoryItem,
  workflowShareUrl,
  writeSharedWorkflowLocation,
  writeWorkflowCache
} from "./workflowSupport";
import type {
  AiAuditRestorePayload,
  AiEvidenceAuditPayload,
  AiLaneAuditPayload,
  AiRuleReadinessPayload,
  CandidateDraftExportPayload,
  CandidateDraftReplayPayload,
  CandidateMergeAcceptancePayload,
  CandidateMergePackagePayload,
  CandidatePatchPreviewPayload,
  CandidatePromotionPlanPayload,
  CandidateReviewPackagePayload,
  DocumentHistoryItem,
  DocumentRecord,
  DocumentSessionsPayload,
  EngineContractPayload,
  FixDefinitionCatalogPayload,
  FixExecutionAuditPayload,
  FixPreviewPayload,
  FixQueuePayload,
  FormatRuleDetailPayload,
  FormatRuleCatalogPayload,
  FormatRuleTestDatasetCatalogPayload,
  FormatRuleTestPayload,
  GeneratedRuleComparisonPayload,
  GeneratedWorkflowPayload,
  PreviewPayload,
  RepairRerunPayload,
  RuleReportPayload,
  SessionHistoryItem,
  SessionRestorePayload,
  SessionState,
  Stage,
  StructureAcceptancePayload,
  StructureAiReviewPayload,
  StructureApplicationPayload,
  StructureDecision,
  StructurePayload,
  StructureRevisionMarksPayload,
  StructureReviewItem,
  TaskHistoryPayload,
  TaskRecord,
  WorkflowStageState,
  UserMarkCandidatesPayload,
  UserMarkDraft
} from "../types/workflow";

export { stages } from "./workflowSupport";

function readTaskSummary<T>(task: TaskRecord | null, fallback: { result?: { summary?: T } }): T | undefined {
  if (task?.result && typeof task.result === "object" && !Array.isArray(task.result)) {
    const summary = (task.result as { summary?: unknown }).summary;
    if (summary && typeof summary === "object" && !Array.isArray(summary)) return summary as T;
  }
  return fallback.result?.summary;
}

function taskContextSessionId(task: TaskRecord | null): string {
  const contextSessionId = task?.context?.session_id;
  if (typeof contextSessionId === "string" && contextSessionId.trim()) return contextSessionId.trim();
  if (task?.result && typeof task.result === "object" && !Array.isArray(task.result)) {
    const resultSessionId = (task.result as { session_id?: unknown }).session_id;
    if (typeof resultSessionId === "string" && resultSessionId.trim()) return resultSessionId.trim();
  }
  return "";
}

function generatedWorkflowFromSession(session: SessionState): GeneratedWorkflowPayload | null {
  if (!session.generation && !session.validation && !session.generated_rule_comparison) return null;
  return {
    status: session.generated_rule_comparison?.status ?? session.status,
    generation: session.generation,
    validation: session.validation,
    comparison: session.generated_rule_comparison,
    manual_resolution_followup: session.manual_resolution_followup
  };
}

function mergeGeneratedWorkflowFromRestoredTask(
  current: GeneratedWorkflowPayload | null,
  incoming: GeneratedWorkflowPayload | RepairRerunPayload
): GeneratedWorkflowPayload {
  const comparison = current?.comparison ?? incoming.comparison;
  return {
    ...current,
    ...incoming,
    status: comparison?.status ?? (incoming as GeneratedWorkflowPayload).status ?? current?.status,
    comparison
  };
}

function autoRulesTaskIdFromParseTask(task: TaskRecord): string {
  if (!task.result || typeof task.result !== "object" || Array.isArray(task.result)) return "";
  return autoRulesTaskIdFromResult(task.result);
}

function autoStructureAiReviewTaskIdFromParseTask(task: TaskRecord): string {
  if (!task.result || typeof task.result !== "object" || Array.isArray(task.result)) return "";
  const payload = task.result as {
    auto_structure_ai_review_task_id?: unknown;
    auto_structure_ai_review_task?: { task_id?: unknown };
  };
  if (typeof payload.auto_structure_ai_review_task_id === "string") return payload.auto_structure_ai_review_task_id;
  if (typeof payload.auto_structure_ai_review_task?.task_id === "string") {
    return payload.auto_structure_ai_review_task.task_id;
  }
  return "";
}

function autoRulesTaskIdFromResult(result: unknown): string {
  if (!result || typeof result !== "object" || Array.isArray(result)) return "";
  const payload = result as { auto_rules_task_id?: unknown; auto_rules_task?: { task_id?: unknown } };
  if (typeof payload.auto_rules_task_id === "string") return payload.auto_rules_task_id;
  if (typeof payload.auto_rules_task?.task_id === "string") return payload.auto_rules_task.task_id;
  return "";
}

function autoContentReviewTaskIdFromResult(result: unknown): string {
  if (!result || typeof result !== "object" || Array.isArray(result)) return "";
  const payload = result as {
    auto_content_review_task_id?: unknown;
    auto_content_review_task?: { task_id?: unknown };
  };
  if (typeof payload.auto_content_review_task_id === "string") return payload.auto_content_review_task_id;
  if (typeof payload.auto_content_review_task?.task_id === "string") return payload.auto_content_review_task.task_id;
  return "";
}

function autoGenerateTaskIdFromResult(result: unknown): string {
  if (!result || typeof result !== "object" || Array.isArray(result)) return "";
  const payload = result as { auto_generate_task_id?: unknown; auto_generate_task?: { task_id?: unknown } };
  if (typeof payload.auto_generate_task_id === "string") return payload.auto_generate_task_id;
  if (typeof payload.auto_generate_task?.task_id === "string") return payload.auto_generate_task.task_id;
  return "";
}

function autoRulesTaskIdFromAppliedResult(result: unknown): string {
  return autoRulesTaskIdFromResult(result);
}

function structureDecisionsByReviewId(
  acceptance: StructureAcceptancePayload | null | undefined
): Record<string, StructureDecision> {
  const decisions: Record<string, StructureDecision> = {};
  for (const decision of acceptance?.decisions ?? []) {
    const reviewId = String(decision.target?.review_id ?? "");
    for (const key of structureReviewDecisionKeys(reviewId)) {
      decisions[key] = decision;
    }
  }
  return decisions;
}

function restoredStructureAcceptance(loaded: StructurePayload): StructureAcceptancePayload | null {
  const detailed = loaded.structure_confirmation ?? null;
  const sessionSummary = loaded.session.structure_confirmation ?? null;
  if (hasStructureDecisions(detailed)) return detailed;
  if (hasStructureDecisions(sessionSummary)) return sessionSummary;
  return detailed ?? sessionSummary ?? null;
}

function hasStructureDecisions(acceptance: StructureAcceptancePayload | null | undefined): boolean {
  return Array.isArray(acceptance?.decisions) && acceptance.decisions.length > 0;
}

function structureReviewDecisionKeys(reviewId: string): string[] {
  if (!reviewId) return [];
  const normalized = reviewId.startsWith("content:") ? reviewId.slice("content:".length) : reviewId;
  return Array.from(new Set([reviewId, normalized, `content:${normalized}`]));
}

function isTaskActive(task: TaskRecord | null): boolean {
  return task?.status === "queued" || task?.status === "running";
}

function isActiveTaskKind(task: TaskRecord | null, kind: string): boolean {
  return isTaskActive(task) && task?.kind === kind;
}

function isMissingSessionError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("session not found or expired") || message.includes("artifact not found: session.json");
}

function isMissingTaskError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("task not found or expired")
    || /artifact not found:\s*[0-9a-f-]+\.json/i.test(message);
}

function isInvalidShareTokenError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("invalid or missing document share token");
}

function isMissingDocumentError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("404") || message.toLowerCase().includes("not found");
}

function sessionTimeValue(item: SessionHistoryItem): number {
  const value = item.updated_at || item.created_at || "";
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function latestSessionId(sessions: SessionHistoryItem[]): string {
  return [...sessions].sort((left, right) => sessionTimeValue(right) - sessionTimeValue(left))[0]?.session_id ?? "";
}

function selectedOrLatestSessionId(sessions: SessionHistoryItem[], selectedSessionId?: string): string {
  if (selectedSessionId && sessions.some((item) => item.session_id === selectedSessionId)) return selectedSessionId;
  return latestSessionId(sessions);
}

function documentHistoryShareToken(documentId: string): string {
  if (!documentId) return "";
  return readDocumentHistory().find((item) => item.document_id === documentId)?.share_token ?? "";
}

function apiPathWithToken(path: string, token?: string): string {
  if (!token) return path;
  const url = new URL(path, window.location.origin);
  if (!url.searchParams.has("token")) url.searchParams.set("token", token);
  return `${url.pathname}${url.search}`;
}

function allStructureAiReviewsSame(session: SessionState | null): boolean {
  const reviews = session?.structure_ai_reviews;
  if (!reviews || typeof reviews !== "object") return false;
  const values = Object.values(reviews).filter((item): item is StructureAiReviewPayload => Boolean(item));
  if (values.length === 0) return false;
  return values.every((review) => {
    const compare = review?.structure_review_adjustment?.compare_status
      ?? review?.suggestion?.structure_tree_compare?.status
      ?? "missing";
    return String(compare) === "same";
  });
}

function mainWorkflowStageState(session: SessionState | null, structure: StructurePayload | null): WorkflowStageState | null {
  return session?.workflow_stage_state ?? structure?.workflow_stage_state ?? null;
}

function mergeWorkflowStageStateIntoSession<T extends { session: SessionState; workflow_stage_state?: WorkflowStageState }>(
  payload: T
): T {
  const sessionState = payload.session?.workflow_stage_state;
  const topLevel = payload.workflow_stage_state;
  if (sessionState || !topLevel) return payload;
  return {
    ...payload,
    session: {
      ...payload.session,
      workflow_stage_state: topLevel,
    },
  };
}

function hasArtifactPath(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function shouldRestoreStructureSurface(session: SessionState | null, state: WorkflowStageState | null): boolean {
  if (!session?.session_id) return false;
  if (state?.facts?.parse_ready === false) return false;
  return hasArtifactPath(state?.artifacts?.active_paper_structure_tree_path) || hasArtifactPath(session.parse?.paper_structure_tree_path);
}

function shouldRestoreRuleSurface(session: SessionState | null, state: WorkflowStageState | null): boolean {
  if (!session?.session_id) return false;
  if (state?.facts?.rules_ready === false && !hasArtifactPath(state?.artifacts?.format_check_batch_path)) return false;
  return hasArtifactPath(state?.artifacts?.format_check_batch_path) || hasArtifactPath(session.rules?.format_check_batch_path) || Boolean(state?.facts?.rules_ready);
}

function shouldRestoreFixesSurface(session: SessionState | null, state: WorkflowStageState | null): boolean {
  if (!session?.session_id) return false;
  if (state?.facts?.fixes_ready) return true;
  if (hasArtifactPath(state?.artifacts?.fix_plan_preview_path)) return true;
  return Boolean(session.generation || session.validation || session.generated_rule_comparison);
}

function shouldRestorePreviewSurface(session: SessionState | null, state: WorkflowStageState | null): boolean {
  if (!session?.session_id) return false;
  if (
    hasArtifactPath(state?.artifacts?.generated_docx_batch_path)
    || hasArtifactPath(state?.artifacts?.docx_validation_batch_path)
    || hasArtifactPath(state?.artifacts?.generated_format_comparison_path)
  ) {
    return true;
  }
  return Boolean(session.generation || session.validation || session.generated_rule_comparison);
}

function normalizeMainWorkflowStage(stage: string | undefined, state: WorkflowStageState | null): Stage | "" {
  if (!stage) return "";
  if (stage === "generate" || stage === "download") return "fixes";
  const alias = state?.aliases?.[stage as Stage];
  return (alias as Stage | undefined) ?? (stage as Stage);
}

export function useWorkflowController() {
  const cachedWorkflow = useMemo(() => readWorkflowCache(), []);
  const sharedWorkflow = useMemo(() => readSharedWorkflowLocation(), []);
  const shouldHydrateFromCacheInitially = useMemo(() => {
    if (!sharedWorkflow.documentId && !sharedWorkflow.sessionId) return true;
    const cachedDocumentId = cachedWorkflow.documentRecord?.document_id ?? "";
    const cachedSessionId = cachedWorkflow.session?.session_id ?? "";
    if (sharedWorkflow.documentId && cachedDocumentId !== sharedWorkflow.documentId) return false;
    if (sharedWorkflow.sessionId && cachedSessionId !== sharedWorkflow.sessionId) return false;
    return true;
  }, [cachedWorkflow.documentRecord?.document_id, cachedWorkflow.session?.session_id, sharedWorkflow.documentId, sharedWorkflow.sessionId]);
  const initialWorkflow = shouldHydrateFromCacheInitially ? cachedWorkflow : {};
  const initialStage = sharedWorkflow.stage || (initialWorkflow as { stage?: Stage }).stage || "upload";
  const [stage, setStageState] = useState<Stage>(initialStage);
  const [documentRecord, setDocumentRecord] = useState<DocumentRecord | null>(
    (initialWorkflow as { documentRecord?: DocumentRecord | null }).documentRecord ?? null
  );
  const [documentSessions, setDocumentSessions] = useState<SessionHistoryItem[]>([]);
  const [documentHistory, setDocumentHistory] = useState<DocumentHistoryItem[]>(() => readDocumentHistory());
  const [session, setSession] = useState<SessionState | null>(
    (initialWorkflow as { session?: SessionState | null }).session ?? null
  );
  const [structure, setStructure] = useState<StructurePayload | null>(null);
  const [structureDecisions, setStructureDecisions] = useState<Record<string, StructureDecision>>({});
  const [selectedStructureReviewItem, setSelectedStructureReviewItem] = useState<StructureReviewItem | null>(null);
  const [structureAcceptance, setStructureAcceptance] = useState<StructureAcceptancePayload | null>(null);
  const [structureApplication, setStructureApplication] = useState<StructureApplicationPayload | null>(null);
  const [structureRevisionMarks, setStructureRevisionMarks] = useState<StructureRevisionMarksPayload | null>(null);
  const [ruleReport, setRuleReport] = useState<RuleReportPayload | null>(null);
  const [engineContract, setEngineContract] = useState<EngineContractPayload | null>(null);
  const [formatRuleCatalog, setFormatRuleCatalog] = useState<FormatRuleCatalogPayload | null>(null);
  const [formatRuleDetail, setFormatRuleDetail] = useState<FormatRuleDetailPayload | null>(null);
  const [formatRuleTest, setFormatRuleTest] = useState<FormatRuleTestPayload | null>(null);
  const [formatRuleTestDatasets, setFormatRuleTestDatasets] = useState<FormatRuleTestDatasetCatalogPayload | null>(null);
  const [selectedRuleId, setSelectedRuleId] = useState<string>("");
  const [aiRuleReadiness, setAiRuleReadiness] = useState<AiRuleReadinessPayload | null>(null);
  const [fixDefinitionCatalog, setFixDefinitionCatalog] = useState<FixDefinitionCatalogPayload | null>(null);
  const [fixExecutionAudit, setFixExecutionAudit] = useState<FixExecutionAuditPayload | null>(null);
  const [fixQueue, setFixQueue] = useState<FixQueuePayload | null>(null);
  const [fixPreview, setFixPreview] = useState<FixPreviewPayload | null>(null);
  const [aiEvidenceAudit, setAiEvidenceAudit] = useState<AiEvidenceAuditPayload | null>(null);
  const [aiLaneAudit, setAiLaneAudit] = useState<AiLaneAuditPayload | null>(null);
  const [selectedPreviewIds, setSelectedPreviewIds] = useState<string[]>([]);
  const [repairRerun, setRepairRerun] = useState<RepairRerunPayload | null>(null);
  const [userMarks, setUserMarks] = useState<UserMarkCandidatesPayload | null>(null);
  const [candidateDraftExport, setCandidateDraftExport] = useState<CandidateDraftExportPayload | null>(null);
  const [candidateDraftReplay, setCandidateDraftReplay] = useState<CandidateDraftReplayPayload | null>(null);
  const [candidatePatchPreview, setCandidatePatchPreview] = useState<CandidatePatchPreviewPayload | null>(null);
  const [candidateReviewPackage, setCandidateReviewPackage] = useState<CandidateReviewPackagePayload | null>(null);
  const [candidatePromotionPlan, setCandidatePromotionPlan] = useState<CandidatePromotionPlanPayload | null>(null);
  const [candidateMergePackage, setCandidateMergePackage] = useState<CandidateMergePackagePayload | null>(null);
  const [candidateMergeAcceptance, setCandidateMergeAcceptance] = useState<CandidateMergeAcceptancePayload | null>(null);
  const [userMarkDraft, setUserMarkDraft] = useState<UserMarkDraft | null>(null);
  const [generated, setGenerated] = useState<GeneratedWorkflowPayload | null>(null);
  const [preview, setPreview] = useState<PreviewPayload | null>(null);
  const [lastTaskId, setLastTaskId] = useState((initialWorkflow as { lastTaskId?: string }).lastTaskId ?? "");
  const [lastTask, setLastTask] = useState<TaskRecord | null>(null);
  const [taskHistory, setTaskHistory] = useState<TaskRecord[]>([]);
  const [activeActions, setActiveActions] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [uploadNotice, setUploadNotice] = useState("");
  const [manualResolutionSource, setManualResolutionSource] = useState<{ sessionId: string; token: string } | null>(null);
  const runningActions = useRef<Set<string>>(new Set());
  const autoRuleParseTasks = useRef<Set<string>>(new Set());
  const autoRuleStructureReviewTasks = useRef<Set<string>>(new Set());
  const autoRuleStructureContentReviewTasks = useRef<Set<string>>(new Set());
  const autoAdvanceStructureSessions = useRef<Set<string>>(new Set());
  const restoredTaskIds = useRef<Set<string>>(new Set());
  const restoredGeneratedTaskIds = useRef<Set<string>>(new Set());
  const preloadedStructureReviewDetails = useRef<Set<string>>(new Set());
  const restoringWorkflow = useRef(true);
  const manualStageSelection = useRef<{ sessionId: string; stage: Stage } | null>(null);

  function setWorkflowStage(nextStage: Stage, options: { manual?: boolean; sessionId?: string } = {}) {
    if (options.manual) {
      manualStageSelection.current = {
        sessionId: options.sessionId ?? session?.session_id ?? "",
        stage: nextStage,
      };
    } else {
      manualStageSelection.current = null;
    }
    setStageState(nextStage);
  }

  function setStage(nextStage: Stage) {
    setWorkflowStage(nextStage, { manual: true });
  }

  function openManualSourceUpload() {
    const comparison = generated?.comparison ?? session?.generated_rule_comparison ?? null;
    const plan = comparison ? buildGeneratedManualResolutionPlan(comparison) : null;
    if (plan && plan.groups.length > 0) {
      const groupSummary = plan.groups.map((group) => `${group.actionLabel} ${group.actionCount} 项`).join("；");
      setUploadNotice(
        `当前正在处理生成复检人工整改：${plan.manualActionCount} 项；${groupSummary}。上传修正后的源 DOCX 后会新建检查报告，并重新进入解析、规则检查、生成和复检。`
      );
    } else {
      setUploadNotice("上传修正后的源 DOCX 后会新建检查报告，并重新进入解析、规则检查、生成和复检。");
    }
    if (session?.session_id) {
      setManualResolutionSource({
        sessionId: session.session_id,
        token: sessionRequestToken(session.session_id),
      });
    } else {
      setManualResolutionSource(null);
    }
    setWorkflowStage("upload", { manual: true, sessionId: session?.session_id ?? "" });
  }

  function sessionRequestToken(sessionId = session?.session_id, explicitToken?: string): string {
    if (explicitToken) return explicitToken;
    const documentId =
      documentRecord?.document_id
      || (sessionId && session?.session_id === sessionId ? session.document_id ?? "" : "")
      || sharedWorkflow.documentId
      || "";
    if (documentRecord?.share_token && (!documentId || documentRecord.document_id === documentId)) {
      return documentRecord.share_token;
    }
    if (sharedWorkflow.token && (!sessionId || sharedWorkflow.sessionId === sessionId || sharedWorkflow.documentId === documentId)) {
      return sharedWorkflow.token;
    }
    return documentHistoryShareToken(documentId);
  }

  const canUseSession = Boolean(session?.session_id);
  const downloadUrl = useMemo(
    () => (session ? withShareToken(`/api/sessions/${session.session_id}/download`) : ""),
    [session]
  );
  const documentShareUrl = useMemo(
    () => workflowShareUrl(documentRecord?.document_id, undefined, documentRecord?.share_token),
    [documentRecord?.document_id, documentRecord?.share_token]
  );
  const sessionShareUrl = useMemo(
    () => workflowShareUrl(
      documentRecord?.document_id || session?.document_id,
      session?.session_id,
      documentRecord?.share_token,
      stage
    ),
    [documentRecord?.document_id, documentRecord?.share_token, session?.document_id, session?.session_id, stage]
  );

  const activeActionEntries = Object.entries(activeActions);
  const busy = activeActionEntries.length > 0;
  const activeActionLabel = activeActionEntries[activeActionEntries.length - 1]?.[1] ?? "";
  const isActionLoading = (actionId: string) => Boolean(activeActions[actionId]);
  const loadingActions = Object.fromEntries(activeActionEntries.map(([key]) => [key, true]));

  async function run<T>(
    action: () => Promise<T>,
    options: { actionId?: string; label?: string; onError?: (error: unknown) => void } = {}
  ): Promise<T | null> {
    const actionId = options.actionId ?? "workspace";
    const label = options.label ?? "处理中";
    setActiveActions((current) => ({ ...current, [actionId]: label }));
    setError("");
    try {
      return await action();
    } catch (err) {
      if (options.onError) {
        options.onError(err);
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
      return null;
    } finally {
      setActiveActions((current) => {
        const next = { ...current };
        delete next[actionId];
        return next;
      });
    }
  }

  async function withStructureApplyLock<T>(action: () => Promise<T | null>): Promise<T | null> {
    const lockId = "structure.apply.sequence";
    if (runningActions.current.has(lockId) || runningActions.current.has("run_rules")) return null;
    runningActions.current.add(lockId);
    setActiveActions((current) => ({ ...current, [lockId]: "正在应用结构选择" }));
    try {
      return await action();
    } finally {
      runningActions.current.delete(lockId);
      setActiveActions((current) => {
        const next = { ...current };
        delete next[lockId];
        return next;
      });
    }
  }

  async function loadTask(taskId = lastTaskId, options: { silent?: boolean; token?: string } = {}): Promise<TaskRecord | null> {
    if (!taskId) return null;
    const token = sessionRequestToken(undefined, options.token);
    const taskPath = apiPathWithToken(`/api/tasks/${taskId}`, token);
    if (options.silent) {
      try {
        const task = await apiGet<TaskRecord>(taskPath);
        setLastTask(task);
        if (taskId !== lastTaskId) setLastTaskId(taskId);
        const contextSessionId = taskContextSessionId(task) || session?.session_id || "";
        if (contextSessionId) {
          await restoreOptional(() => loadSessionSummary(contextSessionId, { silent: true, token }));
        }
        return task;
      } catch (err) {
        if (isMissingTaskError(err)) {
          setLastTask((current) => (current?.task_id === taskId ? null : current));
          setLastTaskId((current) => (current === taskId ? "" : current));
          return null;
        }
        if (isMissingSessionError(err)) {
          return null;
        }
        setError(err instanceof Error ? err.message : String(err));
        return null;
      }
    }
    const task = await run(() => apiGet<TaskRecord>(taskPath), {
      onError: (err) => {
        if (isMissingTaskError(err)) {
          setLastTask((current) => (current?.task_id === taskId ? null : current));
          setLastTaskId((current) => (current === taskId ? "" : current));
          return;
        }
        setError(err instanceof Error ? err.message : String(err));
      }
    });
    if (task) {
      setLastTask(task);
      if (taskId !== lastTaskId) setLastTaskId(taskId);
      const contextSessionId = taskContextSessionId(task) || session?.session_id || "";
      if (contextSessionId) {
        await restoreOptional(() => loadSessionSummary(contextSessionId, { silent: true, token }));
      }
    }
    return task;
  }

  async function loadTaskHistory(sessionId = session?.session_id, options: { silent?: boolean; token?: string } = {}) {
    if (!sessionId) return [];
    const token = sessionRequestToken(sessionId, options.token);
    const historyPath = apiPathWithToken(`/api/sessions/${sessionId}/tasks?limit=12`, token);
    if (options.silent) {
      try {
        const history = await apiGet<TaskHistoryPayload>(historyPath);
        setTaskHistory(history.tasks ?? []);
        return history.tasks ?? [];
      } catch (err) {
        if (isMissingSessionError(err)) {
          return [];
        }
        setError(err instanceof Error ? err.message : String(err));
        return [];
      }
    }
    const history = await run(() => apiGet<TaskHistoryPayload>(historyPath));
    if (history) {
      setTaskHistory(history.tasks ?? []);
      return history.tasks ?? [];
    }
    return [];
  }

  async function rememberTask(
    taskId?: string,
    sessionId = session?.session_id,
    options: { token?: string } = {}
  ): Promise<TaskRecord | null> {
    if (!taskId) return null;
    setLastTaskId(taskId);
    const task = await loadTask(taskId, { token: options.token });
    const contextSessionId = typeof task?.context?.session_id === "string" ? task.context.session_id : "";
    await loadTaskHistory(sessionId || contextSessionId, { token: options.token });
    return task;
  }

  async function loadSessionSummary(sessionId = session?.session_id, options: { silent?: boolean; token?: string } = {}) {
    if (!sessionId) return null;
    const summaryPath = apiPathWithToken(`/api/sessions/${sessionId}`, sessionRequestToken(sessionId, options.token));
    if (options.silent) {
      try {
        const restored = mergeWorkflowStageStateIntoSession(await apiGet<SessionRestorePayload>(summaryPath));
        setSession(restored.session);
        setGenerated(generatedWorkflowFromSession(restored.session));
        return restored;
      } catch {
        return null;
      }
    }
    const restored = await run(() => apiGet<SessionRestorePayload>(summaryPath), {
      actionId: "session.summary.reload",
      label: "正在刷新会话状态"
    });
    const normalized = restored ? mergeWorkflowStageStateIntoSession(restored) : null;
    if (normalized) {
      setSession(normalized.session);
      setGenerated(generatedWorkflowFromSession(normalized.session));
    }
    return normalized;
  }

  const activeHistoryTask = taskHistory.find((task) => task.task_id !== lastTask?.task_id && isTaskActive(task));
  const pollingTaskId = isTaskActive(lastTask) ? lastTaskId : activeHistoryTask?.task_id ?? "";

  useEffect(() => {
    if (!pollingTaskId) return undefined;

    const timer = window.setInterval(() => {
      void (async () => {
        const task = await loadTask(pollingTaskId, { silent: true });
        const contextSessionId = typeof task?.context?.session_id === "string" ? task.context.session_id : "";
        const pollingSessionId = session?.session_id || contextSessionId;
        await loadTaskHistory(pollingSessionId, { silent: true, token: sessionRequestToken(pollingSessionId) });
      })();
    }, 2500);

    return () => window.clearInterval(timer);
  }, [pollingTaskId, session?.session_id]);

  useEffect(() => {
    if (lastTask?.kind !== "run_rules" || lastTask.status !== "completed") return;
    if (restoredTaskIds.current.has(lastTask.task_id)) return;
    const contextSessionId = typeof lastTask.context?.session_id === "string" ? lastTask.context.session_id : "";
    const targetSessionId = contextSessionId || session?.session_id || "";
    if (!targetSessionId) return;
    void (async () => {
      await loadRuleReport(targetSessionId, { silent: true });
      const autoGenerateTaskId = autoGenerateTaskIdFromResult(lastTask.result);
      if (autoGenerateTaskId) {
        await rememberTask(autoGenerateTaskId, targetSessionId);
      }
      setWorkflowStage("fixes", { sessionId: targetSessionId });
    })();
  }, [lastTask?.task_id, lastTask?.kind, lastTask?.status, session?.session_id]);

  useEffect(() => {
    if (lastTask?.kind !== "parse_document" || lastTask.status !== "completed") return;
    if (restoredTaskIds.current.has(lastTask.task_id)) return;
    const contextSessionId = typeof lastTask.context?.session_id === "string" ? lastTask.context.session_id : "";
    const targetSessionId = contextSessionId || session?.session_id || "";
    if (!targetSessionId || autoRuleParseTasks.current.has(lastTask.task_id)) return;
    autoRuleParseTasks.current.add(lastTask.task_id);
    void (async () => {
      await loadStructure(targetSessionId, { silent: true });
      await loadTaskHistory(targetSessionId, { silent: true });
      const autoStructureTaskId = autoStructureAiReviewTaskIdFromParseTask(lastTask);
      if (autoStructureTaskId) {
        await rememberTask(autoStructureTaskId, targetSessionId);
      } else {
        const autoRulesTaskId = autoRulesTaskIdFromParseTask(lastTask);
        if (autoRulesTaskId) await rememberTask(autoRulesTaskId, targetSessionId);
      }
      setWorkflowStage("structure");
    })();
  }, [lastTask?.task_id, lastTask?.kind, lastTask?.status, session?.session_id]);

  useEffect(() => {
    if (
      lastTask?.kind !== "run_structure_ai_review_batch" &&
      lastTask?.kind !== "run_structure_ai_review"
    ) {
      return;
    }
    if (lastTask.status !== "completed") return;
    if (restoredTaskIds.current.has(lastTask.task_id)) return;
    const contextSessionId = typeof lastTask.context?.session_id === "string" ? lastTask.context.session_id : "";
    const targetSessionId = contextSessionId || session?.session_id || "";
    if (!targetSessionId || autoRuleStructureReviewTasks.current.has(lastTask.task_id)) return;
    autoRuleStructureReviewTasks.current.add(lastTask.task_id);
    void (async () => {
      await loadStructure(targetSessionId, { silent: true });
      await loadTaskHistory(targetSessionId, { silent: true });
      const autoRulesTaskId = autoRulesTaskIdFromResult(lastTask.result);
      if (autoRulesTaskId) await rememberTask(autoRulesTaskId, targetSessionId);
      await loadRuleReport(targetSessionId, { silent: true });
    })();
  }, [lastTask?.task_id, lastTask?.kind, lastTask?.status, session?.session_id]);

  useEffect(() => {
    if (lastTask?.kind !== "run_structure_content_ai_review_batch") return;
    if (lastTask.status !== "completed") return;
    if (restoredTaskIds.current.has(lastTask.task_id)) return;
    const contextSessionId = typeof lastTask.context?.session_id === "string" ? lastTask.context.session_id : "";
    const targetSessionId = contextSessionId || session?.session_id || "";
    if (!targetSessionId || autoRuleStructureContentReviewTasks.current.has(lastTask.task_id)) return;
    autoRuleStructureContentReviewTasks.current.add(lastTask.task_id);
    void (async () => {
      await loadStructure(targetSessionId, { silent: true });
      await loadTaskHistory(targetSessionId, { silent: true });
      const autoRulesTaskId = autoRulesTaskIdFromResult(lastTask.result);
      if (autoRulesTaskId) await rememberTask(autoRulesTaskId, targetSessionId);
      await loadRuleReport(targetSessionId, { silent: true });
    })();
  }, [lastTask?.task_id, lastTask?.kind, lastTask?.status, session?.session_id]);

  useEffect(() => {
    const sessionId = session?.session_id || "";
    if (!sessionId || !structure) return;
    if (stage !== "structure") return;
    if (manualStageSelection.current?.sessionId === sessionId && manualStageSelection.current?.stage === "structure") return;
    if (autoAdvanceStructureSessions.current.has(sessionId)) return;
    if (runningActions.current.has("structure.apply.sequence") || runningActions.current.has("run_rules")) return;
    if (structure.chapter_structure_phase?.ready !== true) return;
    if (session?.structure_ai_review_gate?.gate_status !== "ready") return;
    if (!allStructureAiReviewsSame(session)) return;
    if (structureApplication?.gate_status === "ready" || structureApplication?.gate_status === "applied") {
      return;
    }
    autoAdvanceStructureSessions.current.add(sessionId);
    void (async () => {
      const applied = await withStructureApplyLock(async () => {
        const accepted = structureAcceptance?.gate_status === "ready"
          ? structureAcceptance
          : await acceptStructureItems(allStructureConfirmableItems(structure));
        if (!accepted || accepted.gate_status !== "ready") {
          return null;
        }
        return applyAcceptedStructureItems();
      });
      if (!applied || (applied.gate_status !== "ready" && applied.gate_status !== "applied")) {
        autoAdvanceStructureSessions.current.delete(sessionId);
      }
    })();
  }, [
    stage,
    structure,
    structureApplication?.gate_status,
    structureAcceptance?.gate_status,
    session?.session_id,
    session?.structure_ai_review_gate?.gate_status,
    session?.structure_ai_reviews,
  ]);

  useEffect(() => {
    if (lastTask?.kind !== "generate_document" || lastTask.status !== "completed") return;
    if (restoredTaskIds.current.has(lastTask.task_id)) return;
    const contextSessionId = typeof lastTask.context?.session_id === "string" ? lastTask.context.session_id : "";
    const targetSessionId = contextSessionId || session?.session_id || "";
    let reviewTaskId = "";
    if (lastTask.result && typeof lastTask.result === "object") {
      const generatedResult = lastTask.result as GeneratedWorkflowPayload;
      if (restoredGeneratedTaskIds.current.has(lastTask.task_id)) {
        setGenerated((current) => mergeGeneratedWorkflowFromRestoredTask(current, generatedResult));
        restoredGeneratedTaskIds.current.delete(lastTask.task_id);
      } else {
        setGenerated(generatedResult);
      }
      reviewTaskId = generatedResult.review_task_id ?? "";
    }
    void loadPreview(undefined, { silent: true });
    if (targetSessionId) setWorkflowStage("fixes", { manual: true, sessionId: targetSessionId });
    if (reviewTaskId) {
      void rememberTask(reviewTaskId, targetSessionId || undefined);
    }
  }, [lastTask?.task_id, lastTask?.kind, lastTask?.status, session?.session_id]);

  useEffect(() => {
    if (lastTask?.kind !== "review_generated_document" || lastTask.status !== "completed") return;
    if (restoredTaskIds.current.has(lastTask.task_id)) return;
    const contextSessionId = typeof lastTask.context?.session_id === "string" ? lastTask.context.session_id : "";
    const targetSessionId = contextSessionId || session?.session_id || "";
    if (lastTask.result && typeof lastTask.result === "object") {
      const generatedResult = lastTask.result as GeneratedWorkflowPayload;
      if (restoredGeneratedTaskIds.current.has(lastTask.task_id)) {
        setGenerated((current) => mergeGeneratedWorkflowFromRestoredTask(current, generatedResult));
        restoredGeneratedTaskIds.current.delete(lastTask.task_id);
      } else {
        setGenerated(generatedResult);
      }
    }
    void loadPreview(undefined, { silent: true });
    if (targetSessionId) setWorkflowStage("fixes", { manual: true, sessionId: targetSessionId });
  }, [lastTask?.task_id, lastTask?.kind, lastTask?.status, session?.session_id]);

  useEffect(() => {
    if (lastTask?.kind !== "validate_document" || lastTask.status !== "completed") return;
    if (restoredTaskIds.current.has(lastTask.task_id)) return;
    const contextSessionId = typeof lastTask.context?.session_id === "string" ? lastTask.context.session_id : "";
    const targetSessionId = contextSessionId || session?.session_id || "";
    void loadPreview(undefined, { silent: true });
    if (targetSessionId) setWorkflowStage("fixes", { manual: true, sessionId: targetSessionId });
  }, [lastTask?.task_id, lastTask?.kind, lastTask?.status, session?.session_id]);

  useEffect(() => {
    if (lastTask?.kind !== "apply_preview_fixes_and_rerun" || lastTask.status !== "completed") return;
    if (restoredTaskIds.current.has(lastTask.task_id)) return;
    const contextSessionId = typeof lastTask.context?.session_id === "string" ? lastTask.context.session_id : "";
    const targetSessionId = contextSessionId || session?.session_id || "";
    if (lastTask.result && typeof lastTask.result === "object") {
      const result = lastTask.result as RepairRerunPayload;
      setRepairRerun(result);
      if (restoredGeneratedTaskIds.current.has(lastTask.task_id)) {
        setGenerated((current) => mergeGeneratedWorkflowFromRestoredTask(current, result));
        restoredGeneratedTaskIds.current.delete(lastTask.task_id);
      } else {
        setGenerated(result);
      }
    }
    void loadPreview(undefined, { silent: true });
    if (targetSessionId) setWorkflowStage("fixes", { manual: true, sessionId: targetSessionId });
  }, [lastTask?.task_id, lastTask?.kind, lastTask?.status, session?.session_id]);

  const isTaskPolling = Boolean(pollingTaskId);
  const hasActiveTaskKind = (kind: string) =>
    isActiveTaskKind(lastTask, kind) || taskHistory.some((task) => task.task_id !== lastTask?.task_id && isActiveTaskKind(task, kind));
  const isParseTaskRunning = hasActiveTaskKind("parse_document");
  const isStructureAiReviewTaskRunning =
    hasActiveTaskKind("run_structure_ai_review_batch")
    || hasActiveTaskKind("run_structure_ai_review")
    || hasActiveTaskKind("run_structure_content_ai_review_batch");
  const isRulesTaskRunning = hasActiveTaskKind("run_rules");
  const isAiRulesTaskRunning = hasActiveTaskKind("run_ai_rules");
  const isAiRuleReadinessTaskRunning = hasActiveTaskKind("audit_ai_rule_readiness");
  const isGenerateTaskRunning = hasActiveTaskKind("generate_document");
  const isReviewGeneratedTaskRunning = hasActiveTaskKind("review_generated_document");
  const isValidateTaskRunning = hasActiveTaskKind("validate_document");
  const isApplyPreviewRerunTaskRunning = hasActiveTaskKind("apply_preview_fixes_and_rerun");

  const workflowStageState = mainWorkflowStageState(session, structure);

  useEffect(() => {
    const sessionId = session?.session_id || "";
    if (!sessionId) return;
    if (stage === "upload") return;
    if (stages.find((item) => item.id === stage)?.group !== "main") return;
    if (sharedWorkflow.stage && !isTaskPolling) return;
    if (manualStageSelection.current?.sessionId === sessionId) return;
    const recommended = normalizeMainWorkflowStage(workflowStageState?.recommended_stage, workflowStageState);
    if (!recommended || recommended === stage) return;
    setWorkflowStage(recommended);
  }, [
    isTaskPolling,
    stage,
    sharedWorkflow.stage,
    session?.session_id,
    workflowStageState,
  ]);

  useEffect(() => {
    if (restoringWorkflow.current) return;
    const lastTaskSessionId = taskContextSessionId(lastTask);
    const shared = readSharedWorkflowLocation();
    if (!documentRecord && !session && !lastTaskId && stage === "upload") {
      clearWorkflowCache();
      writeSharedWorkflowLocation();
      return;
    }
    writeWorkflowCache({ stage, documentRecord, session, lastTaskId });
    if (!session?.session_id && lastTaskSessionId) {
      writeSharedWorkflowLocation(
        documentRecord?.document_id || shared.documentId,
        lastTaskSessionId,
        documentRecord?.share_token || shared.token,
        stage,
        selectedStructureReviewItem?.review_id || shared.reviewId
      );
      return;
    }
    writeSharedWorkflowLocation(
      documentRecord?.document_id || session?.document_id,
      session?.session_id,
      documentRecord?.share_token,
      session?.session_id ? stage : undefined,
      selectedStructureReviewItem?.review_id
    );
  }, [stage, documentRecord, session, lastTaskId, lastTask, selectedStructureReviewItem?.review_id]);

  useEffect(() => {
    void loadEngineContract({ silent: true });
    void loadFormatRuleCatalog({ silent: true });
    void loadFixDefinitionCatalog({ silent: true });
    void loadFixExecutionAudit({ silent: true });
  }, []);

  useEffect(() => {
    void restoreCachedWorkflow();
  }, []);

  async function restoreCachedWorkflow() {
    const shared = readSharedWorkflowLocation();
    const cached = readWorkflowCache();
    const sharedDocumentId =
      shared.documentId
      || (shared.sessionId && cached.session?.session_id === shared.sessionId ? cached.session.document_id ?? "" : "")
      || cached.documentRecord?.document_id
      || "";
    const restoreToken =
      shared.token
      || (sharedDocumentId && cached.documentRecord?.document_id === sharedDocumentId ? cached.documentRecord.share_token ?? "" : "")
      || documentHistoryShareToken(sharedDocumentId);
    const cachedMatchesUrl =
      (!shared.documentId || cached.documentRecord?.document_id === shared.documentId) &&
      (!shared.sessionId || cached.session?.session_id === shared.sessionId);
    if (!shared.token && cachedMatchesUrl && restoreToken) {
      writeSharedWorkflowLocation(
        shared.documentId || cached.documentRecord?.document_id,
        shared.sessionId || cached.session?.session_id,
        restoreToken,
        shared.stage || cached.stage,
        shared.reviewId
      );
    }
    if (!shared.documentId && !shared.sessionId) {
      if (cached.documentRecord) setDocumentRecord(cached.documentRecord);
      if (cached.session) setSession(cached.session);
      if (cached.stage) setWorkflowStage(cached.stage, { manual: true, sessionId: cached.session?.session_id ?? "" });
      if (cached.lastTaskId) setLastTaskId(cached.lastTaskId);
    } else if (cachedMatchesUrl && !shared.stage) {
      if (cached.documentRecord) setDocumentRecord(cached.documentRecord);
      if (cached.session) setSession(cached.session);
      if (cached.stage) setWorkflowStage(cached.stage, { manual: true, sessionId: cached.session?.session_id ?? "" });
      if (cached.lastTaskId) setLastTaskId(cached.lastTaskId);
    }
    try {
      if (shared.sessionId) {
        await restoreSession(shared.sessionId, { stage: shared.stage || "structure", reviewId: shared.reviewId, token: restoreToken });
        return;
      }
      if (!shared.documentId && cached.session?.session_id) {
        await restoreSession(cached.session.session_id, {
          stage: cached.stage || "structure",
          reviewId: shared.reviewId,
          token: restoreToken
        });
        return;
      }
      const documentId = shared.documentId || cached.documentRecord?.document_id || "";
      if (documentId) {
        const autoSelectLatestSession = !shared.documentId && Boolean(cached.documentRecord?.document_id);
        const restoredSessionId = await restoreDocument(documentId, {
          autoSelectLatestSession,
          stage: shared.stage || "structure",
          reviewId: shared.reviewId,
          token: restoreToken
        });
        if (restoredSessionId) return;
        if (shared.documentId) setWorkflowStage(shared.stage || "upload", { manual: true });
      }
      if (!shared.documentId && !shared.sessionId && cached.lastTaskId) {
        await restoreOptional(() => loadTask(cached.lastTaskId, { silent: true }));
      }
      if (!shared.documentId && !shared.sessionId && cached.session?.session_id) {
        const cachedStageState = cached.session.workflow_stage_state ?? null;
        if (shouldRestoreStructureSurface(cached.session, cachedStageState)) {
          await restoreOptional(() => loadStructure(cached.session!.session_id, { silent: true }));
        }
        await restoreOptional(() => loadTaskHistory(cached.session!.session_id, { silent: true }));
        if (shouldRestoreRuleSurface(cached.session, cachedStageState)) {
          await restoreOptional(() => loadRuleReport(cached.session!.session_id, { silent: true }));
        }
        if (shouldRestoreFixesSurface(cached.session, cachedStageState)) {
          await restoreOptional(() => loadFixQueue(cached.session!.session_id, { silent: true }));
        }
        await restoreOptional(() => loadAiAudits(cached.session!.session_id, { silent: true }));
        await restoreOptional(() => loadUserMarks(cached.session!.session_id, { silent: true }));
        if (shouldRestorePreviewSurface(cached.session, cachedStageState)) {
          await restoreOptional(() => loadPreview(cached.session!.session_id, { silent: true }));
        }
      }
    } catch (err) {
      if (isInvalidShareTokenError(err)) {
        clearWorkflowCache();
        writeSharedWorkflowLocation();
        setDocumentRecord(null);
        setSession(null);
        setWorkflowStage("upload", { manual: true });
        setError("");
        return;
      }
      clearWorkflowCache();
      setDocumentRecord(null);
      setSession(null);
      setWorkflowStage("upload");
      setError(err instanceof Error ? `缓存会话恢复失败：${err.message}` : "缓存会话恢复失败");
    } finally {
      restoringWorkflow.current = false;
    }
  }

  async function restoreDocument(
    documentId: string,
    options: { autoSelectLatestSession?: boolean; stage?: Stage; reviewId?: string; selectedSessionId?: string; token?: string } = {}
  ) {
    const restoreToken = options.token || documentHistoryShareToken(documentId);
    const restoredDocument = await apiGet<DocumentRecord>(documentPathWithToken(documentId, restoreToken));
    setDocumentRecord(restoredDocument);
    const sessions = await loadDocumentSessions(documentId, {
      silent: true,
      selectedSessionId: options.selectedSessionId,
      token: restoreToken
    });
    const historySessionId = selectedOrLatestSessionId(sessions, options.selectedSessionId);
    rememberDocumentHistory(restoredDocument, {
      last_session_id: historySessionId,
      last_stage: options.stage,
      latest_status: sessions[0]?.status,
      session_count: sessions.length
    });
    if (options.autoSelectLatestSession) {
      const targetSessionId = latestSessionId(sessions);
      if (targetSessionId) {
        await restoreSession(targetSessionId, {
          stage: options.stage ?? "structure",
          skipDocumentRestore: true,
          reviewId: options.reviewId,
          token: restoredDocument.share_token || restoreToken
        });
        return targetSessionId;
      }
    }
    return "";
  }

  async function selectDocumentFromHistory(item: DocumentHistoryItem) {
    const loaded = await run(
      async () => {
        const document = await apiGet<DocumentRecord>(documentPathWithToken(item.document_id, item.share_token));
        const sessions = await loadDocumentSessions(document.document_id, {
          silent: true,
          token: item.share_token,
          throwOnError: true
        });
        return { document, sessions };
      },
      {
        actionId: `upload.document.${item.document_id}`,
        label: "正在恢复历史论文",
        onError: (err) => {
          const message = err instanceof Error ? err.message : String(err);
          if (isInvalidShareTokenError(err) || isMissingDocumentError(err)) {
            setDocumentHistory(markDocumentHistoryUnavailable(item.document_id));
            setError("本地论文记录已失效，请重新上传该论文。");
            return;
          }
          setError(message);
        }
      }
    );
    if (!loaded) return;
    clearSessionArtifacts();
    setDocumentRecord(loaded.document);
    setDocumentSessions(loaded.sessions);
    writeSharedWorkflowLocation(loaded.document.document_id, undefined, loaded.document.share_token);
    rememberDocumentHistory(loaded.document, {
      last_session_id: latestSessionId(loaded.sessions),
      last_stage: "upload",
      latest_status: loaded.sessions[0]?.status,
      session_count: loaded.sessions.length
    });
    setUploadNotice("已选择历史论文，请从历史检查报告中选择或新建检查报告。");
    setWorkflowStage("upload", { manual: true });
  }

  function clearSessionArtifacts() {
    setStructure(null);
    setStructureDecisions({});
    setSelectedStructureReviewItem(null);
    setStructureAcceptance(null);
    setStructureApplication(null);
    setStructureRevisionMarks(null);
    setRuleReport(null);
    setFixQueue(null);
    setFixPreview(null);
    setAiEvidenceAudit(null);
    setAiLaneAudit(null);
    setSelectedPreviewIds([]);
    setRepairRerun(null);
    setUserMarks(null);
    setGenerated(null);
    setPreview(null);
    setLastTaskId("");
    setLastTask(null);
    setTaskHistory([]);
  }

  async function restoreSession(
    sessionId: string,
    options: { stage?: Stage; skipDocumentRestore?: boolean; reviewId?: string; token?: string } = {}
  ) {
    const restored = mergeWorkflowStageStateIntoSession(await apiGet<SessionRestorePayload>(apiPathWithToken(`/api/sessions/${sessionId}`, options.token)));
    const restoredSession = restored.session;
    const restoredStageState = restoredSession.workflow_stage_state ?? restored.workflow_stage_state ?? null;
    const documentId = restoredSession.document_id;
    const restoreToken = options.token || documentHistoryShareToken(documentId || "");
    clearSessionArtifacts();
    setSession(restoredSession);
    const restoredGenerated = generatedWorkflowFromSession(restoredSession);
    if (restoredGenerated) setGenerated(restoredGenerated);
    if (documentId || sessionId) {
      writeSharedWorkflowLocation(documentId, sessionId, restoreToken, options.stage ?? stage, options.reviewId);
    }
    if (documentId && !options.skipDocumentRestore) {
      await restoreDocument(documentId, { selectedSessionId: sessionId, token: restoreToken });
    }
    const history = await loadTaskHistory(sessionId, { silent: true, token: restoreToken });
    const latestTaskId = history?.[0]?.task_id || "";
    if (latestTaskId) {
      restoredTaskIds.current.add(latestTaskId);
      if (restoredGenerated) restoredGeneratedTaskIds.current.add(latestTaskId);
      setLastTaskId(latestTaskId);
      await loadTask(latestTaskId, { silent: true, token: restoreToken });
    }
    if (restoredGenerated) setGenerated(restoredGenerated);
    if (shouldRestoreStructureSurface(restoredSession, restoredStageState)) {
      await restoreOptional(() => loadStructure(sessionId, { silent: true, token: restoreToken }));
    }
    if (shouldRestoreRuleSurface(restoredSession, restoredStageState)) {
      await restoreOptional(() => loadRuleReport(sessionId, { silent: true, token: restoreToken }));
    }
    if (shouldRestoreFixesSurface(restoredSession, restoredStageState)) {
      await restoreOptional(() => loadFixQueue(sessionId, { silent: true, token: restoreToken }));
    }
    if (shouldRestorePreviewSurface(restoredSession, restoredStageState)) {
      await restoreOptional(() => loadGeneratedComparison(sessionId, { token: restoreToken }));
    }
    await restoreOptional(() => loadAiAudits(sessionId, { silent: true, token: restoreToken }));
    await restoreOptional(() => loadUserMarks(sessionId, { silent: true, token: restoreToken }));
    if (shouldRestorePreviewSurface(restoredSession, restoredStageState)) {
      await restoreOptional(() => loadPreview(sessionId, { silent: true, token: restoreToken }));
    }
    setWorkflowStage(options.stage ?? stage, { manual: true, sessionId });
    const reviewId = typeof options.reviewId === "string" ? options.reviewId : "";
    if (reviewId) {
      await restoreOptional(() => reopenStructureReviewItem(sessionId, reviewId));
    }
  }

  async function reopenStructureReviewItem(sessionId: string, reviewId: string) {
    if (!reviewId) return;
    const structurePayload = structure ?? await loadStructure(sessionId, { silent: true, token: sessionRequestToken(sessionId) });
    const items = structurePayload ? extractStructureReviewItems(structurePayload) : [];
    const matched = items.find((item) => item.review_id === reviewId);
    if (matched) {
      setSelectedStructureReviewItem(matched);
      await restoreOptional(() => loadStructureReviewDetail(sessionId, matched.review_id));
    }
  }

  async function restoreOptional(action: () => Promise<unknown>) {
    try {
      await action();
    } catch {
      // Cached sessions may point to optional artifacts that have not been generated yet.
    }
  }

  async function loadFormatRuleCatalog(options: { silent?: boolean } = {}) {
    if (options.silent) {
      try {
        const catalog = await apiGet<FormatRuleCatalogPayload>("/api/rules/catalog");
        setFormatRuleCatalog(catalog);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
      return;
    }
    const catalog = await run(() => apiGet<FormatRuleCatalogPayload>("/api/rules/catalog"), {
      actionId: "rules.catalog.reload",
      label: "正在刷新规则库"
    });
    if (catalog) setFormatRuleCatalog(catalog);
  }

  async function loadFormatRuleTestDatasets(options: { silent?: boolean } = {}) {
    if (options.silent) {
      try {
        const catalog = await apiGet<FormatRuleTestDatasetCatalogPayload>("/api/rules/test-datasets");
        setFormatRuleTestDatasets(catalog);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
      return;
    }
    const catalog = await run(() => apiGet<FormatRuleTestDatasetCatalogPayload>("/api/rules/test-datasets"), {
      actionId: "rules.testDatasets.load",
      label: "正在加载规则测试数据"
    });
    if (catalog) setFormatRuleTestDatasets(catalog);
  }

  async function openFormatRuleDetail(ruleId: string) {
    const cleanRuleId = ruleId.trim();
    if (!cleanRuleId) return;
    setSelectedRuleId(cleanRuleId);
    setWorkflowStage("ruleDetail");
    void loadFormatRuleTestDatasets({ silent: true });
    await loadFormatRuleDetail(cleanRuleId);
  }

  async function draftFormatRule(description: string, options: { nodeId?: string; category?: string; level?: string } = {}) {
    const detail = await run(
      () => apiPost<FormatRuleDetailPayload>("/api/rules/draft", {
        description,
        node_id: options.nodeId || "section_body",
        category: options.category || "content",
        level: options.level || "required"
      }),
      {
        actionId: "rules.draft.create",
        label: "正在生成规则草案"
      }
    );
    if (detail) {
      setFormatRuleDetail(detail);
      setFormatRuleTest(null);
      setSelectedRuleId(detail.rule_id || String(detail.rule?.id ?? ""));
      setWorkflowStage("ruleDetail");
      void loadFormatRuleTestDatasets({ silent: true });
    }
    return detail;
  }

  async function loadFormatRuleDetail(ruleId = selectedRuleId, options: { silent?: boolean } = {}) {
    const cleanRuleId = ruleId.trim();
    if (!cleanRuleId) return null;
    const encodedRuleId = encodeURIComponent(cleanRuleId);
    if (options.silent) {
      try {
        const detail = await apiGet<FormatRuleDetailPayload>(`/api/rules/catalog/${encodedRuleId}`);
        setFormatRuleDetail(detail);
        setFormatRuleTest(null);
        setSelectedRuleId(cleanRuleId);
        return detail;
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        return null;
      }
    }
    const detail = await run(() => apiGet<FormatRuleDetailPayload>(`/api/rules/catalog/${encodedRuleId}`), {
      actionId: "rules.detail.load",
      label: "正在加载规则详情"
    });
    if (detail) {
      setFormatRuleDetail(detail);
      setFormatRuleTest(null);
      setSelectedRuleId(cleanRuleId);
    }
    return detail;
  }

  async function saveFormatRuleDetail(ruleId: string, rule: Record<string, unknown>) {
    const cleanRuleId = ruleId.trim();
    if (!cleanRuleId) return null;
    const encodedRuleId = encodeURIComponent(cleanRuleId);
    const creating = formatRuleDetail?.artifact === "format_rule_draft" || !formatRuleDetail?.catalog_item;
    const detail = await run(
      () => creating
        ? apiPost<FormatRuleDetailPayload>("/api/rules/catalog", { rule })
        : apiPut<FormatRuleDetailPayload>(`/api/rules/catalog/${encodedRuleId}`, { rule }),
      {
        actionId: "rules.detail.save",
        label: "正在保存规则"
      }
    );
    if (detail) {
      setFormatRuleDetail(detail);
      setFormatRuleTest(null);
      setSelectedRuleId(cleanRuleId);
      await loadFormatRuleCatalog({ silent: true });
      await loadEngineContract({ silent: true });
    }
    return detail;
  }

  async function testFormatRuleDetail(rule: Record<string, unknown>, options: { datasetId?: string; source?: "session" | "dataset" } = {}) {
    if (options.source === "dataset") {
      const datasetId = String(options.datasetId || "").trim();
      if (!datasetId) {
        setError("请选择规则测试数据。");
        return null;
      }
      const result = await run(
        () => apiPost<FormatRuleTestPayload>("/api/rules/test", { rule, dataset_id: datasetId }),
        {
          actionId: "rules.detail.test",
          label: "正在测试规则"
        }
      );
      if (result) setFormatRuleTest(result);
      return result;
    }
    if (!session?.session_id) {
      setError("请先上传论文并生成检查报告，再用当前解析数据测试规则。");
      return null;
    }
    const result = await run(
      () => apiPost<FormatRuleTestPayload>(`/api/sessions/${session.session_id}/rules/test`, { rule }),
      {
        actionId: "rules.detail.test",
        label: "正在测试规则"
      }
    );
    if (result) setFormatRuleTest(result);
    return result;
  }

  async function loadEngineContract(options: { silent?: boolean } = {}) {
    if (options.silent) {
      try {
        const contract = await apiGet<EngineContractPayload>("/api/engine-contract");
        setEngineContract(contract);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
      return;
    }
    const contract = await run(() => apiGet<EngineContractPayload>("/api/engine-contract"), {
      actionId: "rules.engineContract.reload",
      label: "正在刷新引擎契约"
    });
    if (contract) setEngineContract(contract);
  }

  async function loadFixDefinitionCatalog(options: { silent?: boolean } = {}) {
    if (options.silent) {
      try {
        const catalog = await apiGet<FixDefinitionCatalogPayload>("/api/fix-definition/catalog");
        setFixDefinitionCatalog(catalog);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
      return;
    }
    const catalog = await run(() => apiGet<FixDefinitionCatalogPayload>("/api/fix-definition/catalog"), {
      actionId: "fixes.catalog.reload",
      label: "正在刷新修复库"
    });
    if (catalog) setFixDefinitionCatalog(catalog);
  }

  async function loadFixExecutionAudit(options: { silent?: boolean } = {}) {
    if (options.silent) {
      try {
        const audit = await apiGet<FixExecutionAuditPayload>("/api/fix-definition/execution-audit");
        setFixExecutionAudit(audit);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
      return;
    }
    const audit = await run(() => apiGet<FixExecutionAuditPayload>("/api/fix-definition/execution-audit"), {
      actionId: "fixes.executionAudit.reload",
      label: "正在刷新执行审计"
    });
    if (audit) setFixExecutionAudit(audit);
  }

  async function loadDocumentSessions(
    documentId = documentRecord?.document_id,
    options: { silent?: boolean; selectedSessionId?: string; token?: string; throwOnError?: boolean } = {}
  ) {
    if (!documentId) return [];
    if (options.silent) {
      try {
        const payload = await apiGet<DocumentSessionsPayload>(
          documentSessionsPathWithToken(documentId, options.token, options.selectedSessionId)
        );
        setDocumentRecord(payload.document);
        setDocumentSessions(payload.sessions ?? []);
        const historySessionId = selectedOrLatestSessionId(payload.sessions ?? [], payload.selected_session_id || options.selectedSessionId);
        rememberDocumentHistory(payload.document, {
          last_session_id: historySessionId,
          latest_status: payload.sessions?.[0]?.status,
          session_count: payload.sessions?.length ?? 0
        });
        return payload.sessions ?? [];
      } catch (err) {
        if (options.throwOnError) throw err;
        setError(err instanceof Error ? err.message : String(err));
        return [];
      }
    }
    const payload = await run(
      () => apiGet<DocumentSessionsPayload>(documentSessionsPathWithToken(documentId, options.token, options.selectedSessionId)),
      {
        actionId: "upload.history.reload",
        label: "正在刷新解析历史"
      }
    );
    if (payload) {
      setDocumentRecord(payload.document);
      setDocumentSessions(payload.sessions ?? []);
      const historySessionId = selectedOrLatestSessionId(payload.sessions ?? [], payload.selected_session_id || options.selectedSessionId);
      rememberDocumentHistory(payload.document, {
        last_session_id: historySessionId,
        latest_status: payload.sessions?.[0]?.status,
        session_count: payload.sessions?.length ?? 0
      });
      return payload.sessions ?? [];
    }
    return [];
  }

  function manualResolutionUploadPayload(source = manualResolutionSource) {
    if (!source?.sessionId) return {};
    return {
      manual_resolution_source_session_id: source.sessionId,
      manual_resolution_source_token: source.token,
    };
  }

  async function startParseForDocument(
    document: DocumentRecord,
    actionId: string,
    label: string,
    options: { manualSource?: { sessionId: string; token: string } | null } = {}
  ) {
    const token = document.share_token || documentHistoryShareToken(document.document_id);
    const parsed = await run(
      () => apiPost<ApiResult<Record<string, unknown>>>(
        apiPathWithToken(`/api/documents/${document.document_id}/parse`, token),
        manualResolutionUploadPayload(options.manualSource ?? null)
      ),
      {
        actionId,
        label
      }
    );
    if (parsed?.session_id) {
      setSession({ session_id: parsed.session_id, document_id: document.document_id });
      writeSharedWorkflowLocation(document.document_id, parsed.session_id, document.share_token);
      rememberDocumentHistory(document, { last_session_id: parsed.session_id, last_stage: "structure", latest_status: "parse_queued" });
      setWorkflowStage("structure");
      const task = await rememberTask(parsed.task_id, parsed.session_id, { token });
      await loadDocumentSessions(document.document_id, { silent: true, token });
      if (!isTaskActive(task) && task?.status === "completed") {
        await loadStructure(parsed.session_id, { token });
      }
    }
    return parsed;
  }

  async function adoptAutoReport(document: DocumentRecord, payload: unknown) {
    const topLevel = payload as { session_id?: unknown; task_id?: unknown };
    const nested = (payload as { auto_report?: { session_id?: unknown; task_id?: unknown } }).auto_report;
    const sessionId = typeof topLevel.session_id === "string" ? topLevel.session_id : typeof nested?.session_id === "string" ? nested.session_id : "";
    const taskId = typeof topLevel.task_id === "string" ? topLevel.task_id : typeof nested?.task_id === "string" ? nested.task_id : "";
    if (!sessionId) return false;
    setSession({ session_id: sessionId, document_id: document.document_id });
    writeSharedWorkflowLocation(document.document_id, sessionId, document.share_token);
    rememberDocumentHistory(document, { last_session_id: sessionId, last_stage: "structure", latest_status: "parse_queued" });
    setWorkflowStage("structure");
    if (taskId) {
      const task = await rememberTask(taskId, sessionId, { token: document.share_token });
      await loadDocumentSessions(document.document_id, { silent: true, token: document.share_token });
      if (!isTaskActive(task) && task?.status === "completed") {
        await loadStructure(sessionId, { token: document.share_token });
      }
    } else {
      await loadDocumentSessions(document.document_id, { silent: true, token: document.share_token });
    }
    return true;
  }

  async function upload(file: File) {
    setUploadNotice("");
    const uploadResult = await run(async () => {
      const digest = await sha256File(file);
      const documentId = digest.slice(0, 16);
      const existing = await findExistingDocument(documentId, digest);
      if (existing) {
        return { document: existing, duplicate: true, autoReport: null };
      }
      const body = new FormData();
      body.append("file", file);
      if (manualResolutionSource?.sessionId) {
        body.append("manual_resolution_source_session_id", manualResolutionSource.sessionId);
        body.append("manual_resolution_source_token", manualResolutionSource.token);
      }
      const document = await apiPost<DocumentRecord>("/api/documents", body);
      return { document, duplicate: false, autoReport: document };
    }, {
      actionId: "upload.file",
      label: "正在上传论文"
    });
    if (uploadResult) {
      const uploaded = uploadResult.document;
      setDocumentRecord(uploaded);
      writeSharedWorkflowLocation(uploaded.document_id, undefined, uploaded.share_token);
      rememberDocumentHistory(uploaded, { last_stage: "upload", latest_status: uploadResult.duplicate ? "duplicate" : "uploaded" });
      clearSessionArtifacts();
      const adopted = uploadResult.autoReport ? await adoptAutoReport(uploaded, uploadResult.autoReport) : false;
      if (!adopted) {
        await startParseForDocument(
          uploaded,
          uploadResult.duplicate ? "upload.duplicate.auto_parse" : "upload.auto_parse",
          uploadResult.duplicate ? "检测到重复文件，正在新建检查报告" : "正在新建检查报告",
          { manualSource: manualResolutionSource }
        );
      }
      setManualResolutionSource(null);
    }
  }

  async function startParse() {
    if (!documentRecord?.document_id) return;
    setUploadNotice("");
    setManualResolutionSource(null);
    clearSessionArtifacts();
    await startParseForDocument(documentRecord, "upload.parse", "正在发起解析");
  }

  async function selectSession(sessionId: string) {
    if (!sessionId) return;
    await run(() => restoreSession(sessionId, { stage: "structure", token: documentRecord?.share_token }), {
      actionId: `upload.session.${sessionId}`,
      label: "正在恢复检查报告"
    });
    if (documentRecord) {
      rememberDocumentHistory(documentRecord, { last_session_id: sessionId, last_stage: "structure" });
    }
  }

  function forgetDocumentHistory(documentId: string) {
    setDocumentHistory(removeDocumentHistoryItem(documentId));
  }

  function rememberDocumentHistory(document: DocumentRecord, updates: Partial<DocumentHistoryItem> = {}) {
    setDocumentHistory(upsertDocumentHistoryItem(document, updates));
  }

  async function loadStructure(sessionId = session?.session_id, options: { silent?: boolean; token?: string } = {}) {
    if (!sessionId) return;
    const structurePath = apiPathWithToken(`/api/sessions/${sessionId}/structure`, sessionRequestToken(sessionId, options.token));
    const loaded = options.silent
      ? await apiGet<StructurePayload>(structurePath)
      : await run(() => apiGet<StructurePayload>(structurePath), {
          actionId: "structure.reload",
          label: "正在刷新解析"
        });
    if (loaded) {
      const preloadedReviews = {
        ...(loaded.structure_ai_review_previews ?? {}),
        ...(await preloadStructureReviewDetails(loaded, sessionId, options.token))
      };
      const loadedWithPreviews = mergeStructurePayloadReviews(loaded, preloadedReviews);
      setStructure(loadedWithPreviews);
      setSession(
        loadedWithPreviews.workflow_stage_state && !loadedWithPreviews.session.workflow_stage_state
          ? { ...loadedWithPreviews.session, workflow_stage_state: loadedWithPreviews.workflow_stage_state }
          : loadedWithPreviews.session
      );
      const sessionAcceptance = restoredStructureAcceptance(loadedWithPreviews);
      setStructureAcceptance(sessionAcceptance);
      setStructureDecisions(structureDecisionsByReviewId(sessionAcceptance));
      setStructureApplication(loadedWithPreviews.session.structure_application ?? null);
      reconcileSelectedStructureReviewItem(loadedWithPreviews, sessionId);
      await loadTaskHistory(sessionId, options);
    }
    return loaded ?? null;
  }

  async function preloadStructureReviewDetails(structurePayload: StructurePayload, sessionId: string, token?: string) {
    const items = extractChapterStructureGateItems(structurePayload);
    const preloaded: Record<string, StructureAiReviewPayload> = {};
    const missingItems = items
      .filter((item) => item.needs_review !== false)
      .filter((item) => !structureAiReviewForItem(structurePayload.session.structure_ai_reviews, item))
      .filter((item) => !preloadedStructureReviewDetails.current.has(`${sessionId}:${item.review_id}`))
      .slice(0, 12);
    if (!missingItems.length) return preloaded;
    await Promise.all(missingItems.map(async (item) => {
      const key = `${sessionId}:${item.review_id}`;
      const detail = await fetchStructureReviewDetail(sessionId, item.review_id, token);
      if (detail?.review) {
        preloaded[detail.review_id || item.review_id] = detail.review;
        preloadedStructureReviewDetails.current.add(key);
      }
    }));
    return preloaded;
  }

  function mergeStructurePayloadReviews(
    structurePayload: StructurePayload,
    reviews: Record<string, StructureAiReviewPayload>
  ): StructurePayload {
    if (!Object.keys(reviews).length) return structurePayload;
    return {
      ...structurePayload,
      session: {
        ...structurePayload.session,
        structure_ai_reviews: {
          ...(structurePayload.session.structure_ai_reviews ?? {}),
          ...reviews
        }
      }
    };
  }

  function reconcileSelectedStructureReviewItem(structurePayload: StructurePayload, sessionId: string) {
    if (!selectedStructureReviewItem) return;
    const items = extractStructureReviewItems(structurePayload);
    const matched = items.find((item) => item.review_id === selectedStructureReviewItem.review_id);
    if (matched) {
      setSelectedStructureReviewItem(matched);
      return;
    }
    setSelectedStructureReviewItem(null);
    writeSharedWorkflowLocation(
      documentRecord?.document_id || structurePayload.session.document_id,
      sessionId,
      documentRecord?.share_token,
      stage,
      ""
    );
  }

  async function resumeParse(sessionId = session?.session_id) {
    if (!sessionId) return;
    clearSessionArtifacts();
    const parsed = await run(
      () => apiPost<ApiResult<Record<string, unknown>>>(`/api/sessions/${sessionId}/parse/resume`),
      {
        actionId: "structure.resumeParse",
        label: "正在继续解析",
        onError: (err) => {
          if (!isMissingSessionError(err)) {
            setError(err instanceof Error ? err.message : String(err));
            return;
          }
          setSession(null);
          setWorkflowStage("upload");
          clearWorkflowCache();
          writeSharedWorkflowLocation(documentRecord?.document_id, undefined, documentRecord?.share_token);
          if (documentRecord?.document_id) {
            void loadDocumentSessions(documentRecord.document_id, { silent: true });
          }
          setError("当前解析会话不存在或已过期，请从解析历史选择可用会话，或重新发起结构解析。");
        }
      }
    );
    if (parsed?.task_id) {
      setWorkflowStage("structure");
      const task = await rememberTask(parsed.task_id, sessionId);
      if (!isTaskActive(task) && task?.status === "completed") {
        await loadStructure(sessionId);
      }
    }
  }

  async function submitStructureAcceptanceDecisions(
    decisions: Record<string, StructureDecision>,
    options: { actionId?: string; label?: string } = {}
  ): Promise<StructureAcceptancePayload | null> {
    if (!session) return null;
    const confirmed = await run(
      () =>
        apiPost<ApiResult<Record<string, unknown>>, StructureConfirmationRequest>(
          `/api/sessions/${session.session_id}/structure-confirmations`,
          {
            decisions: Object.values(decisions),
            notes: "confirmed in web workspace"
          }
        ),
      {
        actionId: options.actionId ?? "structure.confirm",
        label: options.label ?? "正在确认结构选择"
      }
    );
    if (!confirmed) return null;
    await rememberTask(confirmed.task_id);
    const result = confirmed.result as StructureAcceptancePayload;
    setStructureAcceptance(result);
    setSession((current) => current ? { ...current, status: String((confirmed.result as Record<string, unknown>).status ?? current.status) } : current);
    return result;
  }

  async function acceptStructureItems(itemsToAccept: StructureReviewItem[] = []) {
    if (!session) return null;
    const mergedDecisions = { ...structureDecisions };
    for (const item of itemsToAccept) {
      const decision = buildStructureDecision(item, "accepted");
      decision.notes = "一键保留原结构";
      mergedDecisions[item.review_id] = decision;
    }
    setStructureDecisions(mergedDecisions);
    return submitStructureAcceptanceDecisions(mergedDecisions);
  }

  function selectStructureItems(itemsToAccept: StructureReviewItem[] = []) {
    const mergedDecisions = { ...structureDecisions };
    for (const item of itemsToAccept) {
      const decision = buildStructureDecision(item, "accepted");
      decision.notes = "一键保留原结构";
      mergedDecisions[item.review_id] = decision;
    }
    setStructureDecisions(mergedDecisions);
  }

  async function acceptStructureAiItems(itemsToAccept: StructureReviewItem[] = []) {
    if (!session) return null;
    const mergedDecisions = { ...structureDecisions };
    for (const item of itemsToAccept) {
      const decision = buildStructureDecision(item, "accepted");
      const suggestion = structureAiSuggestionForItem(item);
      if (suggestion) {
        decision.ai_review_suggestion = suggestion;
        decision.notes = `采用 AI 复核结果：${suggestion.verdict ?? "-"}；${suggestion.reason ?? ""}`.trim();
      }
      mergedDecisions[item.review_id] = decision;
    }
    setStructureDecisions(mergedDecisions);
    return submitStructureAcceptanceDecisions(mergedDecisions, {
      actionId: "structure.confirm.ai",
      label: "正在一键采用 AI 结构"
    });
  }

  function selectStructureAiItems(itemsToAccept: StructureReviewItem[] = []) {
    const mergedDecisions = { ...structureDecisions };
    for (const item of itemsToAccept) {
      const decision = buildStructureDecision(item, "accepted");
      const suggestion = structureAiSuggestionForItem(item);
      if (suggestion) {
        decision.ai_review_suggestion = suggestion;
        decision.notes = `采用 AI 复核结果：${suggestion.verdict ?? "-"}；${suggestion.reason ?? ""}`.trim();
      }
      mergedDecisions[item.review_id] = decision;
    }
    setStructureDecisions(mergedDecisions);
  }

  async function confirmBulkKeepStructureAndRunRules(itemsToKeep: StructureReviewItem[] = []) {
    return withStructureApplyLock(async () => {
      if (!session || !structure) return null;
      const mergedDecisions = { ...structureDecisions };
      for (const item of itemsToKeep) {
        const decision = buildStructureDecision(item, "accepted");
        decision.notes = "一键保留原结构";
        mergedDecisions[item.review_id] = decision;
      }
      for (const item of allStructureConfirmableItems(structure)) {
        if (!mergedDecisions[item.review_id]) {
          const decision = buildStructureDecision(item, "accepted");
          decision.notes = "未单独选择，默认保留原结构";
          mergedDecisions[item.review_id] = decision;
        }
      }
      setStructureDecisions(mergedDecisions);
      const accepted = await submitStructureAcceptanceDecisions(mergedDecisions, {
        actionId: "structure.confirm.keepAndRun",
        label: "正在保留原结构并进入规则检查"
      });
      if (!accepted || accepted.gate_status !== "ready") return accepted;
      return applyAcceptedStructureItems();
    });
  }

  async function confirmBulkAiStructureAndRunRules(itemsToAccept: StructureReviewItem[] = []) {
    return withStructureApplyLock(async () => {
      if (!session || !structure) return null;
      const mergedDecisions = { ...structureDecisions };
      for (const item of itemsToAccept) {
        const decision = buildStructureDecision(item, "accepted");
        const suggestion = structureAiSuggestionForItem(item);
        if (suggestion) {
          decision.ai_review_suggestion = suggestion;
          decision.notes = `采用 AI 复核结果：${suggestion.verdict ?? "-"}；${suggestion.reason ?? ""}`.trim();
        } else {
          decision.notes = "一键采用 AI 结构";
        }
        mergedDecisions[item.review_id] = decision;
      }
      for (const item of allStructureConfirmableItems(structure)) {
        if (!mergedDecisions[item.review_id]) {
          const decision = buildStructureDecision(item, "accepted");
          decision.notes = "未单独选择，默认保留原结构";
          mergedDecisions[item.review_id] = decision;
        }
      }
      setStructureDecisions(mergedDecisions);
      const accepted = await submitStructureAcceptanceDecisions(mergedDecisions, {
        actionId: "structure.confirm.aiAndRun",
        label: "正在采用 AI 结构并进入规则检查"
      });
      if (!accepted || accepted.gate_status !== "ready") return accepted;
      return applyAcceptedStructureItems();
    });
  }

  async function confirmStructureAndRunRules(itemsToConfirm: StructureReviewItem[] = []) {
    return withStructureApplyLock(async () => {
      if (!session) return null;
      const mergedDecisions = { ...structureDecisions };
      for (const item of itemsToConfirm) {
        if (!mergedDecisions[item.review_id]) {
          const decision = buildStructureDecision(item, "accepted");
          decision.notes = "未单独选择，默认保留原结构";
          mergedDecisions[item.review_id] = decision;
        }
      }
      setStructureDecisions(mergedDecisions);
      const accepted = await submitStructureAcceptanceDecisions(mergedDecisions, {
        actionId: "structure.confirm.finalize",
        label: "正在确认结构选择"
      });
      if (!accepted || accepted.gate_status !== "ready") return accepted;
      return applyAcceptedStructureItems();
    });
  }

  async function applyAcceptedStructureItems(options: { reloadStructure?: boolean } = {}) {
    if (!session) return null;
    const applied = await run(
      () =>
        apiPost<ApiResult<StructureApplicationPayload>>(
          `/api/sessions/${session.session_id}/structure-confirmations/apply`
        ),
      {
        actionId: "structure.apply",
        label: "正在应用确认并进入规则检查"
      }
    );
    if (applied) {
      await rememberTask(applied.task_id);
      setStructureApplication(applied.result);
      setSession((current) =>
        current ? { ...current, status: String(applied.result.status ?? current.status) } : current
      );
      if (options.reloadStructure !== false) {
        await loadStructure(session.session_id, { silent: true });
      }
      if (applied.result.gate_status === "ready") {
        const autoContentReviewTaskId = autoContentReviewTaskIdFromResult(applied.result);
        const autoRulesTaskId = autoRulesTaskIdFromAppliedResult(applied.result);
        if (autoContentReviewTaskId) {
          await rememberTask(autoContentReviewTaskId, session.session_id);
        } else if (autoRulesTaskId) {
          await rememberTask(autoRulesTaskId, session.session_id);
        } else {
          await runRules(session.session_id);
        }
      }
      return applied.result;
    }
    return null;
  }

  async function exportStructureRevisionMarks() {
    if (!session) return;
    const exported = await run(
      () =>
        apiPost<ApiResult<StructureRevisionMarksPayload>, StructureRevisionMarksRequest>(
          `/api/sessions/${session.session_id}/structure-confirmations/export-revision-marks`,
          {}
        ),
      {
        actionId: "structure.exportMarks",
        label: "正在转为标记"
      }
    );
    if (exported) {
      await rememberTask(exported.task_id);
      setStructureRevisionMarks(exported.result);
      await loadUserMarks();
      setWorkflowStage("structure");
    }
  }

  function openStructureReviewItem(item: StructureReviewItem) {
    const storedReview = structureAiReviewForItem(session?.structure_ai_reviews, item);
    if (!storedReview && session?.session_id) {
      void loadStructureReviewDetail(session.session_id, item.review_id);
    }
    setSelectedStructureReviewItem(item);
    writeSharedWorkflowLocation(
      documentRecord?.document_id || session?.document_id,
      session?.session_id,
      documentRecord?.share_token,
      "structure",
      item.review_id
    );
  }

  async function loadStructureReviewDetail(sessionId: string, reviewId: string, token?: string) {
    if (!sessionId || !reviewId) return null;
    try {
      const detail = await fetchStructureReviewDetail(sessionId, reviewId, token);
      const review = detail.review;
      if (!review) return null;
      setSession((current) => {
        if (!current) return current;
        return {
          ...current,
          structure_ai_reviews: {
            ...(current.structure_ai_reviews ?? {}),
            [detail.review_id || reviewId]: review
          }
        };
      });
      setStructure((current) => {
        if (!current || current.session.session_id !== sessionId) return current;
        return {
          ...current,
          session: {
            ...current.session,
            structure_ai_reviews: {
              ...(current.session.structure_ai_reviews ?? {}),
              [detail.review_id || reviewId]: review
            }
          }
        };
      });
      return review;
    } catch {
      return null;
    }
  }

  async function fetchStructureReviewDetail(sessionId: string, reviewId: string, token?: string) {
    return apiGet<{ review_id?: string; review?: StructureAiReviewPayload }>(
      apiPathWithToken(
        `/api/sessions/${sessionId}/structure/reviews/${encodeURIComponent(reviewId)}`,
        sessionRequestToken(sessionId, token)
      )
    );
  }

  async function loadGeneratedComparison(sessionId: string, options: { token?: string } = {}) {
    if (!sessionId) return null;
    try {
      const payload = await apiGet<{ comparison?: GeneratedRuleComparisonPayload }>(
        apiPathWithToken(`/api/sessions/${sessionId}/generated-comparison`, sessionRequestToken(sessionId, options.token))
      );
      const comparison = payload.comparison;
      if (!comparison) return null;
      setGenerated((current) => ({
        ...current,
        status: comparison.status ?? current?.status,
        comparison
      }));
      setSession((current) => current ? { ...current, generated_rule_comparison: comparison } : current);
      return comparison;
    } catch {
      return null;
    }
  }

  function closeStructureReviewItem() {
    setSelectedStructureReviewItem(null);
    writeSharedWorkflowLocation(
      documentRecord?.document_id || session?.document_id,
      session?.session_id,
      documentRecord?.share_token,
      stage,
      ""
    );
  }

  async function reviewStructureItem(item = selectedStructureReviewItem) {
    if (!item || !session) return null;
    if (!canAiReviewStructureItem(item)) {
      setError(`当前对象类型 ${item.object_type ?? "-"} 暂不支持 AI 单条复核，请选择二级/三级标题正文、表格、图片、中文摘要或英文摘要。`);
      return null;
    }
    const target = {
      source: item.source,
      path: item.path,
      review_id: item.review_id,
      target_type: item.object_type,
      index: item.index,
      evidence: item.evidence
    };
    const reviewed = await run(
      () =>
        apiPost<ApiResult<StructureAiReviewPayload>, StructureAiReviewRequest>(
          `/api/sessions/${session.session_id}/structure/ai-review`,
          { target }
        ),
      {
        actionId: `structure.aiReview.${item.review_id}`,
        label: "正在 AI 复核结构"
      }
    );
    if (reviewed) {
      await rememberTask(reviewed.task_id);
      setSession((current) => {
        if (!current) return current;
        return {
          ...current,
          status: "structure_ai_reviewed",
          structure_ai_reviews: {
            ...(current.structure_ai_reviews ?? {}),
            [item.review_id]: reviewed.result
          }
        };
      });
      setSelectedStructureReviewItem(item);
    }
    return reviewed?.result ?? null;
  }

  async function saveStructureReviewDecision(
    item: StructureReviewItem,
    reviewStatus: StructureDecision["review_status"],
    notes?: string,
    options: { applyAiSuggestion?: boolean; aiReview?: StructureAiReviewPayload } = {}
  ) {
    await withStructureApplyLock(async () => {
      const decision = buildStructureDecision(item, reviewStatus);
      if (notes) decision.notes = notes;
      if (options.applyAiSuggestion) {
        const suggestion = structureAiSuggestionForItem(item, options.aiReview);
        if (suggestion) {
          decision.ai_review_suggestion = suggestion;
        }
      }
      const nextDecisions = {
        ...structureDecisionsByReviewId(structureAcceptance),
        ...structureDecisions,
        [item.review_id]: decision
      };
      setStructureDecisions(nextDecisions);
      if (reviewStatus === "accepted") {
        const sessionId = session?.session_id;
        const confirmed = await submitStructureAcceptanceDecisions(nextDecisions, {
          actionId: options.applyAiSuggestion ? "structure.confirm.aiAndRun" : "structure.aiReview.keepOriginal",
          label: options.applyAiSuggestion ? "正在采用 AI 结构并进入规则检查" : "正在保存保留原解析"
        });
        if (confirmed?.gate_status === "ready") {
          await applyAcceptedStructureItems();
        } else if (sessionId) {
          await loadStructure(sessionId, { silent: true });
        }
      }
      return null;
    });
  }

  function structureAiSuggestionForItem(
    item: StructureReviewItem,
    review?: StructureAiReviewPayload
  ): Record<string, unknown> | undefined {
    const storedReview = review ?? structureAiReviewForItem(session?.structure_ai_reviews, item);
    if (storedReview?.suggestion) return storedReview.suggestion as Record<string, unknown>;
    const raw = item.evidence?.raw;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
    const rawRecord = raw as Record<string, unknown>;
    const aiSubtree = rawRecord.ai_subtree;
    const structureTree = rawRecord.structure_tree;
    const tree = structureTree && typeof structureTree === "object" && !Array.isArray(structureTree)
      ? structureTree as Record<string, unknown>
      : aiSubtree && typeof aiSubtree === "object" && !Array.isArray(aiSubtree)
        ? aiSubtree as Record<string, unknown>
        : undefined;
    if (!tree) return undefined;
    return {
      ...rawRecord,
      review_id: String(rawRecord.review_id || item.review_id),
      target: rawRecord.target && typeof rawRecord.target === "object" && !Array.isArray(rawRecord.target)
        ? rawRecord.target
        : {
          source: item.source,
          path: item.path,
          target_type: item.object_type,
        },
      structure_tree: tree,
    };
  }

  async function runRules(sessionId = session?.session_id) {
    if (!sessionId) return;
    const actionKey = `run_rules:${sessionId}`;
    if (runningActions.current.has(actionKey)) return;
    runningActions.current.add("run_rules");
    runningActions.current.add(actionKey);
    const result = await run(
      () => apiPost<ApiResult<Record<string, unknown>>>(`/api/sessions/${sessionId}/rules/run`),
      {
        actionId: "rules.run",
        label: "正在运行规则"
      }
    );
    try {
      if (result) {
        await rememberTask(result.task_id, sessionId);
      }
    } finally {
      runningActions.current.delete("run_rules");
      runningActions.current.delete(actionKey);
    }
  }

  async function retryStructureAiReview(sessionId = session?.session_id) {
    if (!sessionId) return;
    const actionKey = `retry_structure_ai_review:${sessionId}`;
    if (runningActions.current.has(actionKey)) return;
    runningActions.current.add(actionKey);
    const result = await run(
      () => apiPost<ApiResult<Record<string, unknown>>>(`/api/sessions/${sessionId}/structure/ai-review/retry`),
      {
        actionId: "structure.aiReview.retry",
        label: "正在重跑结构复核"
      }
    );
    try {
      if (result) {
        await rememberTask(result.task_id, sessionId);
      }
    } finally {
      runningActions.current.delete(actionKey);
    }
  }

  async function recoverWorkflow(sessionId = taskContextSessionId(lastTask) || session?.session_id) {
    if (!sessionId) return;
    const actionKey = `recover_workflow:${sessionId}`;
    if (runningActions.current.has(actionKey)) return;
    runningActions.current.add(actionKey);
    try {
      const recovered = await run(
        () => apiPost<ApiResult<Record<string, unknown>>>(`/api/sessions/${sessionId}/recover`),
        {
          actionId: "workflow.recover",
          label: "正在从失败处继续"
        }
      );
      if (recovered?.task_id) {
        await rememberTask(recovered.task_id, sessionId);
      }
      const action = recovered?.result && typeof recovered.result === "object"
        ? (recovered.result.recovery_action as { id?: string } | undefined)
        : undefined;
      const actionId = String(action?.id || "");
      if (actionId === "resume_parse" || actionId === "retry_structure_ai_review") {
        setWorkflowStage("structure", { manual: true, sessionId });
      } else if (actionId === "run_rules") {
        setWorkflowStage("rules", { manual: true, sessionId });
      } else if (
        actionId === "generate_document"
        || actionId === "review_generated_document"
        || actionId === "validate_document"
        || actionId === "apply_preview_fixes_and_rerun"
      ) {
        setWorkflowStage("fixes", { manual: true, sessionId });
      }
      await loadTaskHistory(sessionId, { silent: true });
    } finally {
      runningActions.current.delete(actionKey);
    }
  }

  async function runAiRules(sessionId = session?.session_id) {
    if (!sessionId) return;
    const actionKey = `run_ai_rules:${sessionId}`;
    if (runningActions.current.has(actionKey)) return;
    runningActions.current.add("run_ai_rules");
    runningActions.current.add(actionKey);
    const result = await run(
      () => apiPost<ApiResult<Record<string, unknown>>>(`/api/sessions/${sessionId}/rules/run-ai`),
      {
        actionId: "rules.runAi",
        label: "正在运行AI规则"
      }
    );
    try {
      if (result) {
        await rememberTask(result.task_id, sessionId);
      }
    } finally {
      runningActions.current.delete("run_ai_rules");
      runningActions.current.delete(actionKey);
    }
  }

  async function loadRuleReport(sessionId = session?.session_id, options: { silent?: boolean; token?: string } = {}) {
    if (!sessionId) return;
    const reportPath = apiPathWithToken(`/api/sessions/${sessionId}/rule-report`, sessionRequestToken(sessionId, options.token));
    if (options.silent) {
      try {
        const report = await apiGet<RuleReportPayload>(reportPath);
        setRuleReport(report);
      } catch {
        // Rule reports are optional while restoring an early-stage session.
      }
      return;
    }
    const report = await run(() => apiGet<RuleReportPayload>(reportPath), {
      actionId: "rules.report.reload",
      label: "正在刷新规则报告"
    });
    if (report) setRuleReport(report);
  }

  async function auditAiRuleReadiness() {
    const audit = await run(() => apiGet<ApiResult<AiRuleReadinessPayload>>("/api/rules/ai-readiness"), {
      actionId: "ai.ruleReadiness",
      label: "正在审计 AI 规则"
    });
    if (audit) {
      await rememberTask(audit.task_id);
      setAiRuleReadiness(audit.result);
      setWorkflowStage("ai");
    }
  }

  async function proposeFixes() {
    if (!session) return;
    const proposed = await run(
      () => apiPost<ApiResult<Record<string, unknown>>>(`/api/sessions/${session.session_id}/fixes/propose`),
      {
        actionId: "rules.proposeFixes",
        label: "正在生成修复队列"
      }
    );
    if (proposed) {
      await rememberTask(proposed.task_id);
      const loadedQueue = await loadFixQueue(session.session_id);
      if (loadedQueue) {
        setWorkflowStage("fixes", { manual: true, sessionId: session.session_id });
      }
    }
  }

  async function loadFixQueue(sessionId = session?.session_id, options: { silent?: boolean; token?: string } = {}) {
    if (!sessionId) return null;
    const queuePath = apiPathWithToken(`/api/sessions/${sessionId}/fixes`, sessionRequestToken(sessionId, options.token));
    if (options.silent) {
      try {
        const queue = await apiGet<FixQueuePayload>(queuePath);
        setFixQueue(queue);
        if (queue.session) {
          setSession(queue.session);
          setGenerated(generatedWorkflowFromSession(queue.session));
        }
        return queue;
      } catch {
        return null;
      }
    }
    const queue = await run(() => apiGet<FixQueuePayload>(queuePath), {
      actionId: "fixes.queue.reload",
      label: "正在刷新修复队列"
    });
    if (queue) {
      setFixQueue(queue);
      if (queue.session) {
        setSession(queue.session);
        setGenerated(generatedWorkflowFromSession(queue.session));
      }
    }
    return queue;
  }

  async function previewFixes() {
    if (!session) return;
    const preview = await run(
      () => apiPost<ApiResult<FixPreviewPayload["result"]>>(`/api/sessions/${session.session_id}/fixes/preview`),
      {
        actionId: "fixes.preview",
        label: "正在生成修复预览"
      }
    );
    if (preview) {
      await rememberTask(preview.task_id);
      setFixPreview({ result: preview.result });
      setSelectedPreviewIds([]);
      setRepairRerun(null);
    }
  }

  async function previewAiFixes() {
    if (!session) return;
    const preview = await run(
      () =>
        apiPost<ApiResult<FixPreviewPayload["result"]>, AiPreviewRequest>(
          `/api/sessions/${session.session_id}/fixes/ai-preview`,
          {}
        ),
      {
        actionId: "ai.previewFixes",
        label: "正在预览 AI 建议"
      }
    );
    if (preview) {
      await rememberTask(preview.task_id);
      setFixPreview({ result: preview.result });
      setSelectedPreviewIds([]);
      setRepairRerun(null);
    }
  }

  async function auditAiEvidence() {
    if (!session) return;
    const audit = await run(
      () =>
        apiPost<ApiResult<AiEvidenceAuditPayload>, AiEvidenceAuditRequest>(
          `/api/sessions/${session.session_id}/ai/evidence-audit`,
          {}
        ),
      {
        actionId: "ai.evidenceAudit",
        label: "正在审计 AI 证据"
      }
    );
    if (audit) {
      await rememberTask(audit.task_id);
      setAiEvidenceAudit(audit.result);
      setWorkflowStage("ai");
    }
  }

  async function loadAiAudits(sessionId = session?.session_id, options: { silent?: boolean; token?: string } = {}) {
    if (!sessionId) return;
    const auditsPath = apiPathWithToken(`/api/sessions/${sessionId}/ai-audits`, sessionRequestToken(sessionId, options.token));
    if (options.silent) {
      try {
        const audits = await apiGet<AiAuditRestorePayload>(auditsPath);
        setAiEvidenceAudit(audits.ai_evidence_audit ?? null);
        setAiLaneAudit(audits.ai_lane_audit ?? null);
      } catch {
        // AI audits are optional until the user runs the audit actions.
      }
      return;
    }
    const audits = await run(() => apiGet<AiAuditRestorePayload>(auditsPath), {
      actionId: "ai.audits.reload",
      label: "正在恢复 AI 审计"
    });
    if (audits) {
      setAiEvidenceAudit(audits.ai_evidence_audit ?? null);
      setAiLaneAudit(audits.ai_lane_audit ?? null);
    }
  }

  async function auditAiLanes() {
    if (!session) return;
    const audit = await run(
      () => apiPost<ApiResult<AiLaneAuditPayload>>(`/api/sessions/${session.session_id}/ai/lane-audit`),
      {
        actionId: "ai.laneAudit",
        label: "正在审计 AI 分层"
      }
    );
    if (audit) {
      await rememberTask(audit.task_id);
      setAiLaneAudit(audit.result);
      setWorkflowStage("ai");
    }
  }

  async function applyPreviewFixes() {
    if (!session) return;
    if (runningActions.current.has("apply_preview_fixes_and_rerun")) return;
    runningActions.current.add("apply_preview_fixes_and_rerun");
    const result = await run(
      () =>
        apiPost<ApiResult<Record<string, unknown>>, ApplyPreviewAndRerunRequest>(
          `/api/sessions/${session.session_id}/fixes/apply-preview-and-rerun`,
          {
            approved_preview_ids: selectedPreviewIds,
            table_fill_mode: "structured-cells"
          }
        ),
      {
        actionId: "fixes.applyPreview",
        label: "正在应用修复并复跑"
      }
    );
    try {
      if (result) {
        setRepairRerun(null);
        setGenerated(null);
        setPreview(null);
        const task = await rememberTask(result.task_id);
        if (task?.status === "completed" && task.result && typeof task.result === "object") {
          const rerun = task.result as RepairRerunPayload;
          setRepairRerun(rerun);
          setGenerated(rerun);
          await loadPreview();
        }
    setWorkflowStage("fixes", { manual: true, sessionId: session.session_id });
      }
    } finally {
      runningActions.current.delete("apply_preview_fixes_and_rerun");
    }
  }

  async function generate(sessionId?: string) {
    const targetSessionId = typeof sessionId === "string" ? sessionId : session?.session_id;
    if (!targetSessionId) return;
    if (runningActions.current.has("generate_document")) return;
    runningActions.current.add("generate_document");
    const result = await run(
      () =>
        apiPost<ApiResult<Record<string, unknown>>, GenerationRequest>(`/api/sessions/${targetSessionId}/generate`, {
          table_fill_mode: "structured-cells"
        }),
      {
        actionId: "generate.document",
        label: "正在生成论文"
      }
    );
    try {
      if (result) {
        setGenerated(null);
        setPreview(null);
        await rememberTask(result.task_id, targetSessionId);
        setWorkflowStage("fixes", { manual: true, sessionId: targetSessionId });
      }
    } finally {
      runningActions.current.delete("generate_document");
    }
  }

  async function validateGeneratedDocument() {
    if (!session) return;
    if (runningActions.current.has("validate_document")) return;
    runningActions.current.add("validate_document");
    const validation = await run(
      () => apiPost<ApiResult<Record<string, unknown>>>(`/api/sessions/${session.session_id}/validate`),
      {
        actionId: "generate.validate",
        label: "正在验收生成稿"
      }
    );
    try {
      if (validation) {
        await rememberTask(validation.task_id);
        setWorkflowStage("fixes", { manual: true, sessionId: session.session_id });
      }
    } finally {
      runningActions.current.delete("validate_document");
    }
  }

  async function loadPreview(sessionId = session?.session_id, options: { silent?: boolean; token?: string } = {}) {
    if (!sessionId) return;
    const previewPath = apiPathWithToken(`/api/sessions/${sessionId}/preview`, sessionRequestToken(sessionId, options.token));
    const loaded = options.silent
      ? await apiGet<ApiResult<PreviewPayload>>(previewPath)
      : await run(() => apiGet<ApiResult<PreviewPayload>>(previewPath), {
          actionId: "generate.preview.reload",
          label: "正在刷新预览"
        });
    if (loaded) {
      setPreview(loaded.result);
      setError("");
    }
  }

  async function createUserMark(payload: UserMarkCreateRequest) {
    if (!session) return;
    const created = await run(
      () =>
        apiPost<ApiResult<Record<string, unknown>>, UserMarkCreateRequest>(
          `/api/sessions/${session.session_id}/user-marks`,
          payload
        ),
      {
        actionId: "marks.create",
        label: "正在生成候选"
      }
    );
    if (created) {
      await rememberTask(created.task_id);
      await loadUserMarks();
      setWorkflowStage("marks");
    }
  }

  async function loadUserMarks(sessionId = session?.session_id, options: { silent?: boolean; token?: string } = {}) {
    if (!sessionId) return;
    const userMarksPath = apiPathWithToken(`/api/sessions/${sessionId}/user-marks`, sessionRequestToken(sessionId, options.token));
    const loaded = options.silent
      ? await apiGet<UserMarkCandidatesPayload>(userMarksPath)
      : await run(() => apiGet<UserMarkCandidatesPayload>(userMarksPath), {
          actionId: "marks.reload",
          label: "正在刷新标记"
        });
    if (loaded) setUserMarks(loaded);
  }

  async function reviewUserMarkCandidate(candidateType: "rule" | "fix", candidateId: string, reviewStatus: string) {
    if (!session) return;
    const reviewed = await run(
      () =>
        apiPost<ApiResult<Record<string, unknown>>, UserMarkReviewRequest>(
          `/api/sessions/${session.session_id}/user-marks/${candidateType}/${candidateId}/review`,
          { review_status: reviewStatus, notes: "reviewed in web workspace" }
        ),
      {
        actionId: `marks.review.${candidateId}`,
        label: "正在审核候选"
      }
    );
    if (reviewed) {
      await rememberTask(reviewed.task_id);
      await loadUserMarks();
    }
  }

  async function exportUserMarkDrafts() {
    if (!session) return;
    const exported = await run(
      () =>
        apiPost<ApiResult<{ summary?: CandidateDraftExportPayload }>, UserMarkDraftExportRequest>(
          `/api/sessions/${session.session_id}/user-marks/export-drafts`,
          { include_statuses: ["accepted"] }
        ),
      {
        actionId: "marks.exportDrafts",
        label: "正在导出草案"
      }
    );
    if (exported) {
      const task = await rememberTask(exported.task_id);
      const summary = readTaskSummary<CandidateDraftExportPayload>(task, exported);
      if (summary) setCandidateDraftExport(summary);
    }
  }

  async function replayUserMarkDrafts() {
    if (!session) return;
    const replayed = await run(
      () =>
        apiPost<ApiResult<{ summary?: CandidateDraftReplayPayload }>, UserMarkDraftReplayRequest>(
          `/api/sessions/${session.session_id}/user-marks/replay-drafts`,
          {}
        ),
      {
        actionId: "marks.replayDrafts",
        label: "正在回放样本"
      }
    );
    if (replayed) {
      const task = await rememberTask(replayed.task_id);
      const summary = readTaskSummary<CandidateDraftReplayPayload>(task, replayed);
      if (summary) setCandidateDraftReplay(summary);
    }
  }

  async function previewUserMarkPatches() {
    if (!session) return;
    const preview = await run(
      () =>
        apiPost<ApiResult<{ summary?: CandidatePatchPreviewPayload }>, UserMarkPatchPreviewRequest>(
          `/api/sessions/${session.session_id}/user-marks/preview-patches`,
          {}
        ),
      {
        actionId: "marks.previewPatches",
        label: "正在预览 patch"
      }
    );
    if (preview) {
      const task = await rememberTask(preview.task_id);
      const summary = readTaskSummary<CandidatePatchPreviewPayload>(task, preview);
      if (summary) setCandidatePatchPreview(summary);
    }
  }

  async function exportUserMarkReviewPackage() {
    if (!session) return;
    const exported = await run(
      () =>
        apiPost<ApiResult<{ summary?: CandidateReviewPackagePayload }>, UserMarkReviewPackageRequest>(
          `/api/sessions/${session.session_id}/user-marks/export-review-package`,
          {}
        ),
      {
        actionId: "marks.exportReviewPackage",
        label: "正在导出审阅包"
      }
    );
    if (exported) {
      const task = await rememberTask(exported.task_id);
      const summary = readTaskSummary<CandidateReviewPackagePayload>(task, exported);
      if (summary) setCandidateReviewPackage(summary);
    }
  }

  async function planUserMarkPromotion() {
    if (!session) return;
    const planned = await run(
      () =>
        apiPost<ApiResult<{ summary?: CandidatePromotionPlanPayload }>, UserMarkPromotionPlanRequest>(
          `/api/sessions/${session.session_id}/user-marks/plan-promotion`,
          {}
        ),
      {
        actionId: "marks.planPromotion",
        label: "正在生成晋级计划"
      }
    );
    if (planned) {
      const task = await rememberTask(planned.task_id);
      const summary = readTaskSummary<CandidatePromotionPlanPayload>(task, planned);
      if (summary) setCandidatePromotionPlan(summary);
    }
  }

  async function buildUserMarkMergePackage() {
    if (!session) return;
    const built = await run(
      () =>
        apiPost<ApiResult<{ summary?: CandidateMergePackagePayload }>, UserMarkMergePackageRequest>(
          `/api/sessions/${session.session_id}/user-marks/build-merge-package`,
          {}
        ),
      {
        actionId: "marks.buildMergePackage",
        label: "正在构建合并包"
      }
    );
    if (built) {
      const task = await rememberTask(built.task_id);
      const summary = readTaskSummary<CandidateMergePackagePayload>(task, built);
      if (summary) setCandidateMergePackage(summary);
    }
  }

  async function gateUserMarkMergeAcceptance() {
    if (!session) return;
    const gated = await run(
      () =>
        apiPost<ApiResult<{ summary?: CandidateMergeAcceptancePayload }>, UserMarkMergeGateRequest>(
          `/api/sessions/${session.session_id}/user-marks/gate-merge`,
          {}
        ),
      {
        actionId: "marks.gateMerge",
        label: "正在运行验收门"
      }
    );
    if (gated) {
      const task = await rememberTask(gated.task_id);
      const summary = readTaskSummary<CandidateMergeAcceptancePayload>(task, gated);
      if (summary) setCandidateMergeAcceptance(summary);
    }
  }

  function draftRuleUserMark(draft: UserMarkDraft) {
    setUserMarkDraft(draft);
    setWorkflowStage("marks");
  }

  function togglePreview(previewId: string) {
    setSelectedPreviewIds((current) =>
      current.includes(previewId)
        ? current.filter((item) => item !== previewId)
        : [...current, previewId]
    );
  }

  return {
    aiEvidenceAudit,
    aiLaneAudit,
    aiRuleReadiness,
    applyPreviewFixes,
    applyAcceptedStructureItems,
    auditAiEvidence,
    auditAiLanes,
    auditAiRuleReadiness,
    activeActionLabel,
    busy,
    buildUserMarkMergePackage,
    canUseSession,
    candidateDraftExport,
    candidateDraftReplay,
    candidateMergeAcceptance,
    candidateMergePackage,
    candidatePatchPreview,
    candidatePromotionPlan,
    candidateReviewPackage,
    acceptStructureItems,
    acceptStructureAiItems,
    confirmStructureAndRunRules,
    createUserMark,
    documentRecord,
    documentHistory,
    documentSessions,
    documentShareUrl,
    downloadUrl,
    draftFormatRule,
    draftRuleUserMark,
    error,
    engineContract,
    exportStructureRevisionMarks,
    exportUserMarkDrafts,
    exportUserMarkReviewPackage,
    fixDefinitionCatalog,
    fixExecutionAudit,
    fixPreview,
    fixQueue,
    formatRuleCatalog,
    formatRuleDetail,
    formatRuleTest,
    formatRuleTestDatasets,
    gateUserMarkMergeAcceptance,
    generate,
    generated,
    lastTask,
    lastTaskId,
    taskHistory,
    isTaskPolling,
    isParseTaskRunning,
    isStructureAiReviewTaskRunning,
    isRulesTaskRunning,
    isAiRulesTaskRunning,
    isAiRuleReadinessTaskRunning,
    isGenerateTaskRunning,
    isReviewGeneratedTaskRunning,
    isValidateTaskRunning,
    isApplyPreviewRerunTaskRunning,
    isActionLoading,
    loadingActions,
    uploadNotice,
    loadStructure,
    confirmBulkAiStructureAndRunRules,
    confirmBulkKeepStructureAndRunRules,
    selectStructureAiItems,
    selectStructureItems,
    loadDocumentSessions,
    loadEngineContract,
    loadFormatRuleCatalog,
    loadFormatRuleTestDatasets,
    loadFormatRuleDetail,
    loadFixDefinitionCatalog,
    loadFixExecutionAudit,
    loadTask,
    loadTaskHistory,
    loadUserMarks,
    openFormatRuleDetail,
    openStructureReviewItem,
    closeStructureReviewItem,
    planUserMarkPromotion,
    preview,
    previewAiFixes,
    previewFixes,
    loadPreview,
    previewUserMarkPatches,
    proposeFixes,
    repairRerun,
    replayUserMarkDrafts,
    resumeParse,
    recoverWorkflow,
    retryStructureAiReview,
    reviewUserMarkCandidate,
    ruleReport,
    saveFormatRuleDetail,
    saveStructureReviewDecision,
    selectedRuleId,
    selectedStructureReviewItem,
    testFormatRuleDetail,
    runRules,
    runAiRules,
    selectedPreviewIds,
    selectDocumentFromHistory,
    selectSession,
    session,
    sessionShareUrl,
    setStage,
    openManualSourceUpload,
    sharedStage: sharedWorkflow.stage,
    stage,
    structure,
    structureApplication,
    structureAcceptance,
    structureDecisions,
    structureRevisionMarks,
    togglePreview,
    reviewStructureItem,
    upload,
    forgetDocumentHistory,
    startParse,
    userMarkDraft,
    userMarks,
    workflowStageState
  };
}
