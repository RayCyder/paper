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
    description: "建立论文记录并选择历史检查报告。",
    goal: "上传或恢复 Word 论文，进入以 session_id 表示的检查报告。",
    nextAction: "选择历史报告，或新建检查报告。",
    scope: "创建论文记录、恢复历史报告、发起解析任务。",
    outOfScope: "不在这里逐项确认结构或处理修复。",
    handoff: "解析和规则检查完成后进入报告工作台。",
    actionOrder: ["上传或恢复论文记录", "选择历史报告或新建检查报告", "等待解析和规则检查后阅读报告"]
  },
  {
    id: "structure",
    label: "结构解析",
    group: "main",
    order: 2,
    description: "作为报告页的结构复核回退视图。",
    goal: "修正章节、图表、摘要、签名页等结构疑点后刷新报告。",
    nextAction: "保存结构复核结果后重新运行规则检查。",
    scope: "复核解析结果、阅读结构树、生成确认记录并应用到后续流程。",
    outOfScope: "不再作为检查主流程的必经阻断步骤。",
    handoff: "结构复核后返回论文检查报告刷新问题列表。",
    actionOrder: ["从报告页进入结构复核", "确认结构疑点", "应用确认后重新运行规则"]
  },
  {
    id: "structureReview",
    label: "单条复核",
    group: "support",
    order: 1,
    description: "针对论文内容旁的一处结构或正文边界运行 AI 复核。",
    goal: "查看 AI 建议和正文分段发现，由用户确认采用或退修。",
    nextAction: "运行 AI 复核后保存确认结果并返回结构页。",
    scope: "单个章节、小节、正文范围、表格或图片的复核建议展示与确认。",
    outOfScope: "不自动改正文，不绕过结构确认和规则复跑。",
    handoff: "保存后回到结构页，再统一提交结构确认并刷新报告。",
    actionOrder: ["从论文内容旁进入", "运行 AI 单条复核", "采用或驳回后返回结构页"]
  },
  {
    id: "rules",
    label: "论文检查",
    group: "main",
    order: 3,
    description: "聚焦当前论文的问题报告和处理路径。",
    goal: "区分格式不合格、结构阻断、AI 配置问题和人工处理项。",
    nextAction: "根据报告入口进入论文修复。",
    scope: "运行规则、阅读论文检查报告、问题归类和修复交接。",
    outOfScope: "不在这里逐项采用修复，也不维护正式规则库。",
    handoff: "从报告页携带问题分类进入论文修复。",
    actionOrder: ["运行规则并等待报告完成", "查看结构疑点、内容问题和规则/格式问题", "点击进入论文修复"]
  },
  {
    id: "fixes",
    label: "论文修复",
    group: "main",
    order: 4,
    description: "以内容修复确认为主，规则和格式修复自动分阶段执行。",
    goal: "用户只确认语义改动，生成后验收未修复和新增问题。",
    nextAction: "确认内容修复后生成修复版论文并复查。",
    scope: "内容 before/after 确认、自动规则修复、自动格式修复、预览下载。",
    outOfScope: "不逐项审批规则/格式修复，也不新增正式规则。",
    handoff: "生成复查完成后在预览下载区确认下载状态。",
    actionOrder: ["逐项确认内容问题", "自动执行规则修复", "自动执行格式修复", "复查生成稿并下载"]
  },
  {
    id: "generate",
    label: "生成下载",
    group: "main",
    order: 5,
    description: "查看生成稿、验收摘要、在线预览和下载入口。",
    goal: "确认生成稿可下载，并结合复跑结果判断是否可交付。",
    nextAction: "刷新预览，确认无阻断后下载。",
    scope: "生成论文、查看生成后验证、在线预览和下载 DOCX。",
    outOfScope: "不在这里重新审批修复或排查规则库定义。",
    handoff: "若仍有问题，回到规则检查或修复处理页定位处理。",
    actionOrder: ["生成论文并等待生成后验证", "优先查看未解决与新增问题", "确认无阻断风险后下载 DOCX"]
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
