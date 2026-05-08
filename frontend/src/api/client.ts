export type ApiResult<T> = {
  session_id?: string;
  task_id?: string;
  result: T;
};

export type JsonValue = unknown;
export type JsonObject = Record<string, unknown>;

export type StructureConfirmationRequest = {
  decisions?: JsonObject[];
  notes?: string;
  confirmed_by?: string;
};

export type StructureRevisionMarksRequest = {
  confirmation_path?: string | null;
  created_by?: string;
};

export type StructureAiReviewRequest = {
  target: JsonObject;
};

export type StructureAiReviewApplyRequest = {
  review_id: string;
  target?: JsonObject;
};

export type GenerationRequest = {
  template_docx?: string | null;
  strict?: boolean;
  strict_level?: string | null;
  table_fill_mode?: string;
};

export type AiEvidenceAuditRequest = {
  tasks_path?: string | null;
};

export type AiPreviewRequest = {
  tasks_path?: string | null;
};

export type ApplyPreviewFixesRequest = {
  approved_preview_ids?: string[];
  approve_all_preview_ready?: boolean;
};

export type ApplyPreviewAndRerunRequest = ApplyPreviewFixesRequest & GenerationRequest;

export type FixApprovalRequest = {
  action: string;
  approved_by?: string;
  human_notes?: string;
  suggested_fix?: JsonValue;
};

export type UserMarkCreateRequest = {
  surface: string;
  target: JsonObject;
  issue_type: string;
  description: string;
  expected?: JsonValue;
  actual?: JsonValue;
  evidence?: JsonObject;
  created_by?: string;
};

export type UserMarkReviewRequest = {
  review_status: string;
  reviewer?: string;
  notes?: string;
};

export type UserMarkDraftExportRequest = {
  include_statuses?: string[];
};

export type UserMarkDraftReplayRequest = {
  drafts_dir?: string | null;
};

export type UserMarkPatchPreviewRequest = UserMarkDraftReplayRequest & {
  replay_path?: string | null;
};

export type UserMarkReviewPackageRequest = UserMarkPatchPreviewRequest & {
  preview_path?: string | null;
};

export type UserMarkPromotionPlanRequest = UserMarkReviewPackageRequest & {
  package_path?: string | null;
};

export type UserMarkMergePackageRequest = UserMarkPromotionPlanRequest & {
  plan_path?: string | null;
};

export type UserMarkMergeGateRequest = UserMarkDraftReplayRequest & {
  plan_path?: string | null;
  merge_package_path?: string | null;
};

export async function apiGet<T>(path: string): Promise<T> {
  const response = await fetch(withShareToken(path));
  return readResponse<T>(response);
}

export async function apiPost<T, TBody = unknown>(path: string, body?: TBody | FormData): Promise<T> {
  const response = await fetch(withShareToken(path), {
    method: "POST",
    headers: body instanceof FormData ? undefined : { "Content-Type": "application/json" },
    body: body instanceof FormData ? body : JSON.stringify(body ?? {})
  });
  return readResponse<T>(response);
}

export async function apiPut<T, TBody = unknown>(path: string, body?: TBody): Promise<T> {
  const response = await fetch(withShareToken(path), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {})
  });
  return readResponse<T>(response);
}

export function withShareToken(path: string): string {
  if (!path.startsWith("/api/")) return path;
  const token = new URLSearchParams(window.location.search).get("token");
  if (!token) return path;
  const url = new URL(path, window.location.origin);
  if (!url.searchParams.has("token")) {
    url.searchParams.set("token", token);
  }
  return `${url.pathname}${url.search}`;
}

async function readResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const text = await response.text();
    let detail = text;
    if (text) {
      try {
        const parsed = JSON.parse(text) as { detail?: unknown };
        if (typeof parsed.detail === "string") {
          detail = parsed.detail;
        } else if (parsed.detail) {
          detail = JSON.stringify(parsed.detail);
        }
      } catch {
        detail = text;
      }
    }
    throw new Error(detail || `HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}
