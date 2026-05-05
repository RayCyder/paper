import { apiGet } from "../api/client";
import type { DocumentRecord, Stage } from "../types/workflow";

export type StageDefinition = {
  id: Stage;
  label: string;
  group: "main" | "support";
  order: number;
  description: string;
  goal: string;
  nextAction: string;
};

export const stages: Array<StageDefinition> = [
  {
    id: "upload",
    label: "上传",
    group: "main",
    order: 1,
    description: "建立论文记录并选择一次解析流程。",
    goal: "上传或恢复 Word 论文，进入可追踪的解析会话。",
    nextAction: "选择历史解析流程，或发起新的解析。"
  },
  {
    id: "structure",
    label: "结构解析",
    group: "main",
    order: 2,
    description: "审阅封面、摘要、目录、章节、图表和签名页等解析结果。",
    goal: "让后续规则检查基于已确认的论文结构事实。",
    nextAction: "提交结构确认后运行格式规则。"
  },
  {
    id: "rules",
    label: "规则检查",
    group: "main",
    order: 3,
    description: "聚焦当前论文的问题报告和处理路径。",
    goal: "区分格式不合格、结构阻断、AI 配置问题和人工处理项。",
    nextAction: "根据报告生成待修复任务，或把未覆盖问题提交为候选。"
  },
  {
    id: "fixes",
    label: "修复审批",
    group: "support",
    order: 3,
    description: "保留为修复诊断入口，主修复流程已并入规则检查。",
    goal: "排查修复 preview、AI 证据和执行车道，不作为主流程步骤。",
    nextAction: "普通修复确认回到规则检查页完成。"
  },
  {
    id: "generate",
    label: "生成下载",
    group: "main",
    order: 4,
    description: "查看生成稿、验收摘要、在线预览和下载入口。",
    goal: "确认生成稿可下载，并结合复跑结果判断是否可交付。",
    nextAction: "刷新预览，确认无阻断后下载。"
  },
  {
    id: "ai",
    label: "AI 审计",
    group: "support",
    order: 1,
    description: "检查 AI 规则、证据包和修复车道是否具备执行条件。",
    goal: "让 AI 只作为受控建议或判定能力，不绕过人工确认。",
    nextAction: "处理缺失证据、provider 配置或 schema 问题后返回主流程。"
  },
  {
    id: "ruleCatalog",
    label: "规则库",
    group: "support",
    order: 2,
    description: "只读查看格式规则库摘要、分类和执行策略。",
    goal: "辅助排查规则定义，不打断论文检查主流程。",
    nextAction: "查看完规则定义后返回规则检查页处理论文问题。"
  },
  {
    id: "marks",
    label: "主动标记",
    group: "support",
    order: 4,
    description: "把人工发现的问题转成候选规则和候选修复。",
    goal: "沉淀规则库或修复库未覆盖的问题，不直接修改正式库。",
    nextAction: "生成候选并通过回放、patch 预览和验收门治理。"
  }
];

const WORKFLOW_CACHE_KEY = "paper-web-workflow-v1";

export type WorkflowCache = {
  stage?: Stage;
  documentRecord?: DocumentRecord | null;
  session?: {
    session_id: string;
    status?: string;
    document_id?: string;
  } | null;
  lastTaskId?: string;
};

export type SharedWorkflowLocation = {
  documentId: string;
  sessionId: string;
  token: string;
};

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

export function writeWorkflowCache(cache: WorkflowCache) {
  window.localStorage.setItem(WORKFLOW_CACHE_KEY, JSON.stringify(cache));
}

export function clearWorkflowCache() {
  window.localStorage.removeItem(WORKFLOW_CACHE_KEY);
}

export function readSharedWorkflowLocation(): SharedWorkflowLocation {
  const params = new URLSearchParams(window.location.search);
  return {
    documentId: params.get("document_id") || "",
    sessionId: params.get("session_id") || "",
    token: params.get("token") || ""
  };
}

export function writeSharedWorkflowLocation(documentId?: string, sessionId?: string, token?: string) {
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
  const query = params.toString();
  const nextUrl = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
  window.history.replaceState(null, "", nextUrl);
}

export function workflowShareUrl(documentId?: string, sessionId?: string, token?: string): string {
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
  return url.toString();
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

function isStage(value: unknown): value is Stage {
  return stages.some((item) => item.id === value);
}
