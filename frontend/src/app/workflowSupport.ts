import { apiGet } from "../api/client";
import type { DocumentHistoryItem, DocumentRecord, SessionState, Stage } from "../types/workflow";

export type StageDefinition = {
  id: Stage;
  label: string;
  group: "main" | "support";
  order: number;
  description: string;
  goal: string;
  nextAction: string;
  scope: string;
  outOfScope: string;
  handoff: string;
  actionOrder: string[];
};

export const stages: Array<StageDefinition> = [
  {
    id: "upload",
    label: "论文上传",
    group: "main",
    order: 1,
    description: "建立论文记录并选择或新建解析会话。",
    goal: "上传或恢复 Word 论文，进入以 session_id 表示的解析流程。",
    nextAction: "选择历史报告，或新建解析流程。",
    scope: "创建论文记录、恢复历史报告、发起解析任务。",
    outOfScope: "不在这里逐项确认结构或处理修复。",
    handoff: "解析任务完成后进入结构解析。",
    actionOrder: ["上传或恢复论文记录", "选择历史报告或新建解析流程", "等待解析完成后查看结构"]
  },
  {
    id: "structure",
    label: "结构解析",
    group: "main",
    order: 2,
    description: "先用正则解析章节骨架，再由 AI 复核最小三级单元并自动应用，随后基于复核后结构做章内内容复核。",
    goal: "保证章节边界先正确，再让列表、图表标题绑定、代码表等正文语义进入后续规则检查。",
    nextAction: "结构复核和内容复核都完成后，再进入规则检查报告。",
    scope: "章节骨架展示、结构 AI 自动复核应用、基于 AI 结构的正文内容复核与证据汇总。",
    outOfScope: "不在这里执行规则检查、修复 DOCX 或维护正式规则库。",
    handoff: "复核后的 paper_structure_tree 作为规则检查和修复链的唯一结构语义输入。",
    actionOrder: ["查看当前结构树和章节边界", "执行结构 AI 复核并自动落盘", "基于复核后结构执行正文内容复核"]
  },
  {
    id: "rules",
    label: "规则检查报告",
    group: "main",
    order: 3,
    description: "基于复核后的结构树执行规则检查，并区分结构问题、正文语义问题和格式问题。",
    goal: "在统一结构语义下区分自动修复、AI 建议修复和仍需人工处理的问题。",
    nextAction: "规则检查完成后自动进入论文修复。",
    scope: "运行规则、阅读论文检查报告、查看结构/内容复核证据和修复交接。",
    outOfScope: "不在这里逐项采用修复，也不维护正式规则库。",
    handoff: "从报告页携带问题分类自动交接到论文修复。",
    actionOrder: ["等待规则检查完成", "查看结构疑点、正文语义问题和格式问题", "自动进入论文修复并生成修复版论文"]
  },
  {
    id: "fixes",
    label: "修复论文",
    group: "main",
    order: 4,
    description: "以生成修复版论文为主，内容修复作为可选确认流程。",
    goal: "生成修复版论文，并把内容修复保持为可选确认项。",
    nextAction: "生成修复版论文后查看对比报告。",
    scope: "自动规则修复、自动格式修复、可选内容 before/after 确认。",
    outOfScope: "不逐项审批规则/格式修复，也不新增正式规则。",
    handoff: "生成后进入对比报告查看已解决、未解决和新增问题。",
    actionOrder: ["确认是否需要内容修复", "生成修复版论文", "等待生成后复查"]
  },
  {
    id: "generate",
    label: "对比报告",
    group: "main",
    order: 5,
    description: "已合并到修复论文页，仅保留为旧链接兼容 stage。",
    goal: "确认源论文问题是否已解决，是否存在未解决或新增问题。",
    nextAction: "确认对比风险后进入下载论文。",
    scope: "查看生成后验证、未解决问题、新增问题和已解决问题。",
    outOfScope: "不在这里重新审批修复或排查规则库定义。",
    handoff: "若无阻断风险，进入下载论文；若仍有问题，回到规则检查报告或修复论文。",
    actionOrder: ["查看未解决与新增问题", "定位风险块", "确认是否可下载"]
  },
  {
    id: "download",
    label: "下载论文",
    group: "main",
    order: 6,
    description: "已合并到修复论文页，仅保留为旧链接兼容 stage。",
    goal: "确认生成稿可交付并下载论文。",
    nextAction: "下载 DOCX。",
    scope: "展示下载状态、生成状态和 DOCX 下载入口。",
    outOfScope: "不在这里重新运行修复或维护规则库。",
    handoff: "下载后本次处理完成；若发现风险，回到对比报告或修复论文。",
    actionOrder: ["确认下载状态", "下载 DOCX", "必要时回到对比报告"]
  },
  {
    id: "ai",
    label: "AI 审计",
    group: "support",
    order: 1,
    description: "检查 AI 规则、证据包和修复车道是否具备执行条件。",
    goal: "让 AI 只作为受控建议或判定能力，不绕过人工确认。",
    nextAction: "处理缺失证据、provider 配置或 schema 问题后返回主流程。",
    scope: "审计 AI 规则 readiness、证据包和应用车道。",
    outOfScope: "不直接应用 AI 输出，也不修改正式规则库。",
    handoff: "审计问题处理完后回到规则检查或修复处理。",
    actionOrder: ["检查 AI 规则配置", "审计证据包和修复车道", "回到主流程处理对应问题"]
  },
  {
    id: "aiRepair",
    label: "AI 修复",
    group: "support",
    order: 2,
    description: "为内容理解型问题生成 AI 修复建议，并交回修复处理页确认。",
    goal: "让 AI 只生成可审阅建议，不进入主流程的直接应用路径。",
    nextAction: "先审计修复证据，再预览 AI 建议，最后回到修复处理页逐项采用。",
    scope: "AI 证据审计、AI 修复建议预览和回到修复处理的交接。",
    outOfScope: "不在这里应用修复、生成论文或编辑正式修复库。",
    handoff: "AI 建议生成后回到修复处理页确认采用并复跑。",
    actionOrder: ["确认规则页已生成待修复任务", "审计 AI 修复证据并预览建议", "返回修复处理页逐项确认采用"]
  },
  {
    id: "ruleCatalog",
    label: "规则库",
    group: "support",
    order: 3,
    description: "只读查看格式规则库摘要、分类和执行策略。",
    goal: "辅助排查规则定义，不打断论文检查主流程。",
    nextAction: "查看完规则定义后返回规则检查页处理论文问题。",
    scope: "只读查看规则定义、分类、执行策略和 AI 策略。",
    outOfScope: "不在 Web 前端编辑规则 JSON 或修复 DSL。",
    handoff: "排查完成后返回规则检查页处理当前论文。",
    actionOrder: ["查看规则数量和分类", "排查执行策略或 AI 策略", "返回规则检查页处理当前论文"]
  },
  {
    id: "ruleDetail",
    label: "规则详情",
    group: "support",
    order: 4,
    description: "查看并提交单条格式规则定义。",
    goal: "修改规则 JSON 后通过引擎契约校验再写入正式规则库。",
    nextAction: "保存通过后返回规则库刷新目录。",
    scope: "查看完整规则 JSON、提交规则定义修改、查看契约验证结果。",
    outOfScope: "不在前端解释规则语义，不运行当前论文检查。",
    handoff: "保存成功后返回规则库或论文检查页重新运行报告。",
    actionOrder: ["从规则库选择规则", "编辑完整规则 JSON", "保存并查看契约验证结果"]
  },
  {
    id: "marks",
    label: "主动标记",
    group: "support",
    order: 5,
    description: "把人工发现的问题转成候选规则和候选修复。",
    goal: "沉淀规则库或修复库未覆盖的问题，不直接修改正式库。",
    nextAction: "生成候选并通过回放、patch 预览和验收门治理。",
    scope: "提交用户问题、生成候选规则和候选修复、治理草案。",
    outOfScope: "不直接把候选写入正式规则库或生成稿。",
    handoff: "候选通过验收门后再进入规则/修复库维护流程。",
    actionOrder: ["先提交人工发现的问题", "审核候选规则和候选修复", "治理草案并通过验收门"]
  }
];

const WORKFLOW_CACHE_KEY = "paper-web-workflow-v1";
const DOCUMENT_HISTORY_CACHE_KEY = "paper-web-document-history-v1";
const MAX_DOCUMENT_HISTORY_ITEMS = 30;
const WORKFLOW_CACHE_MAX_CHARS = 120_000;

export type WorkflowCache = {
  stage?: Stage;
  documentRecord?: DocumentRecord | null;
  session?: SessionState | null;
  lastTaskId?: string;
};

export type SharedWorkflowLocation = {
  documentId: string;
  sessionId: string;
  token: string;
  stage: Stage | "";
  reviewId: string;
};

type SharedStageParam = Stage | "compare" | "";

export function readWorkflowCache(): WorkflowCache {
  try {
    const raw = window.localStorage.getItem(WORKFLOW_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as WorkflowCache;
    return {
      stage: isStage(parsed.stage) ? parsed.stage : "upload",
      documentRecord: parsed.documentRecord ?? null,
      session: parsed.session ?? null,
      lastTaskId: typeof parsed.lastTaskId === "string" ? parsed.lastTaskId : ""
    };
  } catch {
    return {};
  }
}

function compactWorkflowCache(cache: WorkflowCache): WorkflowCache {
  return {
    stage: cache.stage,
    documentRecord: compactDocumentRecord(cache.documentRecord),
    session: compactSession(cache.session),
    lastTaskId: cache.lastTaskId
  };
}

function minimalWorkflowCache(cache: WorkflowCache): WorkflowCache {
  const session = cache.session;
  return {
    stage: cache.stage,
    documentRecord: compactDocumentRecord(cache.documentRecord),
    session: session
      ? {
          session_id: session.session_id,
          status: session.status,
          document_id: session.document_id,
          workflow_stage_state: session.workflow_stage_state
        }
      : null,
    lastTaskId: cache.lastTaskId
  };
}

function compactDocumentRecord(documentRecord: DocumentRecord | null | undefined): DocumentRecord | null {
  if (!documentRecord) return null;
  return {
    document_id: documentRecord.document_id,
    filename: documentRecord.filename,
    sha256: documentRecord.sha256,
    share_token: documentRecord.share_token
  };
}

function compactSession(session: SessionState | null | undefined): SessionState | null {
  if (!session) return null;
  return {
    session_id: session.session_id,
    status: session.status,
    document_id: session.document_id,
    workflow_stage_state: session.workflow_stage_state,
    structure_ai_review_regex_summary: session.structure_ai_review_regex_summary,
    structure_ai_review_gate: compactStructureAiReviewGate(session.structure_ai_review_gate),
    structure_confirmation: session.structure_confirmation,
    structure_application: session.structure_application,
    parse: compactPathStatusRecord(session.parse),
    rules: compactPathStatusRecord(session.rules),
    generation: compactPathStatusRecord(session.generation),
    validation: compactPathStatusRecord(session.validation)
  };
}

function compactStructureAiReviewGate(gate: SessionState["structure_ai_review_gate"]): SessionState["structure_ai_review_gate"] {
  if (!gate) return undefined;
  return {
    status: gate.status,
    gate_status: gate.gate_status,
    summary: gate.summary
  };
}

function compactPathStatusRecord(value: Record<string, unknown> | null | undefined): Record<string, unknown> | undefined {
  if (!value) return undefined;
  const compact: Record<string, unknown> = {};
  for (const key of [
    "status",
    "paper_structure_tree_path",
    "format_check_batch_path",
    "generated_docx_batch_path",
    "validation_batch_path",
    "comparison_path",
    "fix_plan_preview_path"
  ]) {
    if (value[key] !== undefined) compact[key] = value[key];
  }
  return compact;
}

export function writeWorkflowCache(cache: WorkflowCache) {
  const compact = compactWorkflowCache(cache);
  try {
    const serialized = JSON.stringify(compact);
    if (serialized.length <= WORKFLOW_CACHE_MAX_CHARS) {
      window.localStorage.setItem(WORKFLOW_CACHE_KEY, serialized);
      return;
    }
    window.localStorage.setItem(WORKFLOW_CACHE_KEY, JSON.stringify(minimalWorkflowCache(compact)));
  } catch (error) {
    try {
      window.localStorage.setItem(WORKFLOW_CACHE_KEY, JSON.stringify(minimalWorkflowCache(compact)));
    } catch {
      try {
        window.localStorage.removeItem(WORKFLOW_CACHE_KEY);
      } catch {
        // Ignore storage failures; workflow can still be restored from the URL.
      }
    }
    if (!(error instanceof DOMException && error.name === "QuotaExceededError")) {
      console.warn("Failed to write workflow cache", error);
    }
  }
}

export function clearWorkflowCache() {
  window.localStorage.removeItem(WORKFLOW_CACHE_KEY);
}

export function readDocumentHistory(): DocumentHistoryItem[] {
  try {
    const raw = window.localStorage.getItem(DOCUMENT_HISTORY_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { documents?: unknown };
    const documents = Array.isArray(parsed.documents) ? parsed.documents : Array.isArray(parsed) ? parsed : [];
    return documents
      .map(normalizeDocumentHistoryItem)
      .filter((item): item is DocumentHistoryItem => Boolean(item))
      .sort(compareDocumentHistoryItems)
      .slice(0, MAX_DOCUMENT_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

export function writeDocumentHistory(items: DocumentHistoryItem[]) {
  const documents = items
    .map(normalizeDocumentHistoryItem)
    .filter((item): item is DocumentHistoryItem => Boolean(item))
    .sort(compareDocumentHistoryItems)
    .slice(0, MAX_DOCUMENT_HISTORY_ITEMS);
  try {
    window.localStorage.setItem(DOCUMENT_HISTORY_CACHE_KEY, JSON.stringify({ documents }));
  } catch {
    // Local history is a convenience cache; storage failures must not block uploads or restores.
  }
}

export function upsertDocumentHistoryItem(
  document: DocumentRecord,
  updates: Partial<DocumentHistoryItem> = {}
): DocumentHistoryItem[] {
  const now = new Date().toISOString();
  const current = readDocumentHistory();
  const existing = current.find((item) => item.document_id === document.document_id);
  const nextItem: DocumentHistoryItem = {
    ...existing,
    ...document,
    ...updates,
    uploaded_at: existing?.uploaded_at || updates.uploaded_at || now,
    last_opened_at: updates.last_opened_at || now,
    unavailable: updates.unavailable ?? false
  };
  const next = [nextItem, ...current.filter((item) => item.document_id !== document.document_id)];
  writeDocumentHistory(next);
  return readDocumentHistory();
}

export function markDocumentHistoryUnavailable(documentId: string): DocumentHistoryItem[] {
  const now = new Date().toISOString();
  const next = readDocumentHistory().map((item) =>
    item.document_id === documentId ? { ...item, unavailable: true, last_opened_at: now } : item
  );
  writeDocumentHistory(next);
  return readDocumentHistory();
}

export function removeDocumentHistoryItem(documentId: string): DocumentHistoryItem[] {
  const next = readDocumentHistory().filter((item) => item.document_id !== documentId);
  writeDocumentHistory(next);
  return readDocumentHistory();
}

export function readSharedWorkflowLocation(): SharedWorkflowLocation {
  const params = new URLSearchParams(window.location.search);
  const stage = params.get("stage") || "";
  return {
    documentId: params.get("document_id") || "",
    sessionId: params.get("session_id") || "",
    token: params.get("token") || "",
    stage: stageFromSharedParam(stage),
    reviewId: params.get("review_id") || "",
  };
}

export function writeSharedWorkflowLocation(
  documentId?: string,
  sessionId?: string,
  token?: string,
  stage?: Stage,
  reviewId?: string
) {
  const params = new URLSearchParams(window.location.search);
  if (documentId) {
    params.set("document_id", documentId);
  } else {
    params.delete("document_id");
  }
  if (sessionId) {
    params.set("session_id", sessionId);
  } else {
    params.delete("session_id");
  }
  if (token) {
    params.set("token", token);
  } else if (!documentId && !sessionId) {
    params.delete("token");
  }
  const sharedStage = stageToSharedParam(stage);
  if (sharedStage) {
    params.set("stage", sharedStage);
  } else {
    params.delete("stage");
  }
  if (reviewId) {
    params.set("review_id", reviewId);
  } else {
    params.delete("review_id");
  }
  const query = params.toString();
  const nextUrl = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
  window.history.replaceState(null, "", nextUrl);
}

export function workflowShareUrl(
  documentId?: string,
  sessionId?: string,
  token?: string,
  stage?: Stage,
  reviewId?: string
): string {
  const url = new URL(window.location.href);
  if (documentId) {
    url.searchParams.set("document_id", documentId);
  } else {
    url.searchParams.delete("document_id");
  }
  if (sessionId) {
    url.searchParams.set("session_id", sessionId);
  } else {
    url.searchParams.delete("session_id");
  }
  if (token) {
    url.searchParams.set("token", token);
  }
  const sharedStage = stageToSharedParam(stage);
  if (sharedStage) {
    url.searchParams.set("stage", sharedStage);
  } else {
    url.searchParams.delete("stage");
  }
  if (reviewId) {
    url.searchParams.set("review_id", reviewId);
  } else {
    url.searchParams.delete("review_id");
  }
  return url.toString();
}

function stageFromSharedParam(value: string): Stage | "" {
  const stage = value as SharedStageParam;
  if (stage === "compare" || stage === "generate" || stage === "download") return "fixes";
  if (isStage(stage)) return stage;
  return "";
}

function stageToSharedParam(stage?: Stage): SharedStageParam {
  if (!stage) return "";
  if (stage === "generate" || stage === "download") return "fixes";
  return stage;
}

export async function sha256File(file: File): Promise<string> {
  const digest = await window.crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function findExistingDocument(documentId: string, sha256: string): Promise<DocumentRecord | null> {
  try {
    const document = await apiGet<DocumentRecord>(`/api/documents/${documentId}`);
    return document.sha256 === sha256 ? document : null;
  } catch {
    return null;
  }
}

export function documentPathWithToken(documentId: string, token?: string): string {
  const params = new URLSearchParams();
  if (token) params.set("token", token);
  const query = params.toString();
  return `/api/documents/${documentId}${query ? `?${query}` : ""}`;
}

export function documentSessionsPathWithToken(documentId: string, token?: string): string {
  const params = new URLSearchParams();
  if (token) params.set("token", token);
  const query = params.toString();
  return `/api/documents/${documentId}/sessions${query ? `?${query}` : ""}`;
}

function isStage(value: unknown): value is Stage {
  return stages.some((item) => item.id === value);
}

function normalizeDocumentHistoryItem(value: unknown): DocumentHistoryItem | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<DocumentHistoryItem>;
  if (!raw.document_id || typeof raw.document_id !== "string") return null;
  if (!raw.filename || typeof raw.filename !== "string") return null;
  if (!raw.sha256 || typeof raw.sha256 !== "string") return null;
  return {
    document_id: raw.document_id,
    filename: raw.filename,
    sha256: raw.sha256,
    share_token: typeof raw.share_token === "string" ? raw.share_token : undefined,
    last_session_id: typeof raw.last_session_id === "string" ? raw.last_session_id : undefined,
    last_stage: isStage(raw.last_stage) ? raw.last_stage : undefined,
    uploaded_at: typeof raw.uploaded_at === "string" ? raw.uploaded_at : undefined,
    last_opened_at: typeof raw.last_opened_at === "string" ? raw.last_opened_at : undefined,
    latest_status: typeof raw.latest_status === "string" ? raw.latest_status : undefined,
    session_count: typeof raw.session_count === "number" ? raw.session_count : undefined,
    unavailable: Boolean(raw.unavailable)
  };
}

function compareDocumentHistoryItems(left: DocumentHistoryItem, right: DocumentHistoryItem) {
  return historyTime(right) - historyTime(left);
}

function historyTime(item: Pick<DocumentHistoryItem, "last_opened_at" | "uploaded_at">) {
  const value = item.last_opened_at || item.uploaded_at || "";
  const time = value ? new Date(value).getTime() : 0;
  return Number.isFinite(time) ? time : 0;
}
