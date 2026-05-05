import { apiGet } from "../api/client";
import type { DocumentRecord, Stage } from "../types/workflow";

export const stages: Array<{ id: Stage; label: string }> = [
  { id: "upload", label: "上传" },
  { id: "structure", label: "结构" },
  { id: "rules", label: "规则" },
  { id: "ai", label: "AI 审计" },
  { id: "fixes", label: "修复" },
  { id: "marks", label: "标记" },
  { id: "generate", label: "生成" }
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
