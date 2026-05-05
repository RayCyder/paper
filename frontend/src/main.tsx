import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  apiGet,
  apiPost,
  type AiEvidenceAuditRequest,
  type AiPreviewRequest,
  type ApiResult,
  type ApplyPreviewAndRerunRequest,
  type GenerationRequest,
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
} from "./api/client";
import "./styles.css";

type Stage = "upload" | "structure" | "rules" | "fixes" | "marks" | "generate";

type DocumentRecord = {
  document_id: string;
  filename: string;
  sha256: string;
};

type SessionState = {
  session_id: string;
  status?: string;
  document_id?: string;
  structure_application?: StructureApplicationPayload;
};

type StructurePayload = {
  session: SessionState;
  content_map: Record<string, unknown>;
  chapter_map: Record<string, unknown>;
  structure_confirmation?: {
    result?: StructureConfirmationPayload;
  };
};

type RuleReportPayload = {
  batch: Record<string, unknown>;
  reports: Array<Record<string, unknown>>;
};

type FixQueuePayload = {
  queue: {
    queue_count?: number;
    pending_ai_suggestion_count?: number;
    pending_human_approval_count?: number;
    approved_count?: number;
    items?: Array<Record<string, unknown>>;
  };
};

type FixPreviewPayload = {
  result?: {
    summary?: {
      definition_valid?: boolean;
      preview_count?: number;
      status_counts?: Record<string, unknown>;
      validation_issue_count?: number;
    };
    previews?: Array<Record<string, unknown>>;
  };
};

type RepairRerunPayload = {
  application?: Record<string, unknown>;
  generation?: Record<string, unknown>;
  validation?: Record<string, unknown>;
  comparison?: Record<string, unknown>;
};

type AiEvidenceAuditPayload = {
  summary?: {
    overall_status?: string;
    task_count?: number;
    readiness_counts?: Record<string, unknown>;
    issue_counts?: Record<string, unknown>;
    warning_counts?: Record<string, unknown>;
    target_locator_counts?: Record<string, unknown>;
    application_lane_counts?: Record<string, unknown>;
    structure_review_candidate_count?: number;
    structure_risk_counts?: Record<string, unknown>;
  };
  audit_path?: string;
  audit_markdown_path?: string;
  report?: Record<string, unknown>;
};

type AiRuleReadinessItem = {
  rule_id?: string;
  node_id?: string;
  category?: string;
  level?: string;
  check_method_type?: string;
  engine?: string;
  ai_usage?: string;
  fallback?: string;
  readiness?: string;
  issues?: Array<string>;
  warnings?: Array<string>;
  requires_human_approval?: boolean;
  auto_apply_fix?: boolean;
  ai_contract?: Record<string, unknown>;
  fix_policy?: Record<string, unknown>;
};

type AiRuleReadinessPayload = {
  summary?: {
    overall_status?: string;
    rule_count?: number;
    engine_counts?: Record<string, unknown>;
    ai_usage_counts?: Record<string, unknown>;
    readiness_counts?: Record<string, unknown>;
    issue_counts?: Record<string, unknown>;
    warning_counts?: Record<string, unknown>;
  };
  rules?: Array<AiRuleReadinessItem>;
  audit_path?: string;
  audit_markdown_path?: string;
};

type UserMarkCandidatesPayload = {
  candidates: {
    summary?: Record<string, unknown>;
    store?: {
      source_marks?: Array<Record<string, unknown>>;
      rule_candidates?: Array<Record<string, unknown>>;
      fix_candidates?: Array<Record<string, unknown>>;
    };
  };
};

type CandidateDraftExportPayload = {
  rule_draft_count?: number;
  fix_draft_count?: number;
  included_statuses?: Array<string>;
};

type CandidateDraftReplayPayload = {
  rule_draft_count?: number;
  fix_draft_count?: number;
  replay_count?: number;
  status_counts?: Record<string, unknown>;
  kind_counts?: Record<string, unknown>;
};

type CandidateSkippedItem = {
  kind?: string;
  id?: string;
  candidate_id?: string;
  status?: string;
  issues?: Array<string>;
  warnings?: Array<string>;
};

type CandidatePatchPreviewPayload = {
  rule_patch_count?: number;
  fix_patch_count?: number;
  skipped_count?: number;
  replay_status_counts?: Record<string, unknown>;
  skipped?: Array<CandidateSkippedItem>;
};

type CandidateReviewPackagePayload = {
  rule_patch_count?: number;
  fix_patch_count?: number;
  skipped_count?: number;
  blocked_count?: number;
  needs_revision_count?: number;
  replay_status_counts?: Record<string, unknown>;
  skipped?: Array<CandidateSkippedItem>;
};

type CandidatePromotionPlanPayload = {
  item_count?: number;
  ready_for_manual_merge_count?: number;
  blocked_count?: number;
  skipped_count?: number;
  status_counts?: Record<string, unknown>;
  blocker_counts?: Record<string, unknown>;
  skipped?: Array<CandidateSkippedItem>;
};

type CandidateMergePackagePayload = {
  item_count?: number;
  added_count?: number;
  blocked_count?: number;
  blocked_by_plan_count?: number;
  skipped_count?: number;
  status_counts?: Record<string, unknown>;
  kind_counts?: Record<string, unknown>;
  issue_counts?: Record<string, unknown>;
};

type CandidateMergeAcceptancePayload = {
  gate_status?: string;
  blocker_count?: number;
  warning_count?: number;
  blockers?: Array<string>;
  warnings?: Array<string>;
  merge_summary?: Record<string, unknown>;
  definition_counts?: Record<string, unknown>;
  fix_definition_valid?: boolean;
  coverage_regressions?: Record<string, unknown>;
  coverage_summary?: Record<string, unknown>;
};

type UserMarkDraft = {
  surface: string;
  target: Record<string, unknown>;
  issueType: string;
  description: string;
  expected: string;
  actual: string;
  evidence: Record<string, unknown>;
};

type StructureReviewItem = {
  review_id: string;
  source: "content_map" | "chapter_map";
  path: string;
  index?: number;
  object_type?: string;
  confidence?: number;
  needs_review?: boolean;
  rule_guess?: unknown;
  reason?: string;
  text?: string;
  evidence: Record<string, unknown>;
};

type PaperContentItem = {
  block_index?: number;
  kind?: string;
  role?: string;
  owner?: string;
  text?: string;
  paragraphTexts: string[];
  needs_review?: boolean;
  confidence?: number;
  path: string;
  raw: Record<string, unknown>;
};

type PaperStructureNode = {
  node_id: string;
  source: "chapter_map";
  path: string;
  level: number;
  label: string;
  title: string;
  start_block?: number;
  end_block?: number;
  title_block?: number;
  kind: "front_matter" | "chapter" | "section" | "subsection" | "back_matter";
  children: PaperStructureNode[];
  items: PaperContentItem[];
};

type StructureDecision = {
  decision_id?: string;
  target: Record<string, unknown>;
  action: string;
  review_status: "accepted" | "needs_revision";
  confidence?: number;
  notes?: string;
};

type StructureConfirmationPayload = {
  gate_status?: string;
  summary?: {
    decision_count?: number;
    review_item_count?: number;
    covered_review_item_count?: number;
    uncovered_review_item_count?: number;
    decision_status_counts?: Record<string, unknown>;
  };
  blockers?: Array<string>;
  review_items?: Array<StructureReviewItem>;
  uncovered_review_items?: Array<StructureReviewItem>;
  decisions?: Array<StructureDecision>;
};

type StructureApplicationPayload = {
  status?: string;
  gate_status?: string;
  summary?: {
    decision_count?: number;
    application_count?: number;
    blocked_decision_count?: number;
    skipped_decision_count?: number;
  };
  blockers?: Array<string>;
  content_map_overrides?: Record<string, string>;
  chapter_map_overrides?: Record<string, string>;
};

type StructureRevisionMarksPayload = {
  status?: string;
  report_path?: string;
  markdown_path?: string;
  summary?: {
    revision_decision_count?: number;
    created_count?: number;
    skipped_count?: number;
  };
  blockers?: Array<string>;
  created_marks?: Array<Record<string, unknown>>;
  skipped_decisions?: Array<Record<string, unknown>>;
};

const stages: Array<{ id: Stage; label: string }> = [
  { id: "upload", label: "上传" },
  { id: "structure", label: "结构" },
  { id: "rules", label: "规则" },
  { id: "fixes", label: "修复" },
  { id: "marks", label: "标记" },
  { id: "generate", label: "生成" }
];

function App() {
  const [stage, setStage] = useState<Stage>("upload");
  const [documentRecord, setDocumentRecord] = useState<DocumentRecord | null>(null);
  const [session, setSession] = useState<SessionState | null>(null);
  const [structure, setStructure] = useState<StructurePayload | null>(null);
  const [structureDecisions, setStructureDecisions] = useState<Record<string, StructureDecision>>({});
  const [structureConfirmation, setStructureConfirmation] = useState<StructureConfirmationPayload | null>(null);
  const [structureApplication, setStructureApplication] = useState<StructureApplicationPayload | null>(null);
  const [structureRevisionMarks, setStructureRevisionMarks] = useState<StructureRevisionMarksPayload | null>(null);
  const [ruleReport, setRuleReport] = useState<RuleReportPayload | null>(null);
  const [aiRuleReadiness, setAiRuleReadiness] = useState<AiRuleReadinessPayload | null>(null);
  const [fixQueue, setFixQueue] = useState<FixQueuePayload | null>(null);
  const [fixPreview, setFixPreview] = useState<FixPreviewPayload | null>(null);
  const [aiEvidenceAudit, setAiEvidenceAudit] = useState<AiEvidenceAuditPayload | null>(null);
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
  const [generated, setGenerated] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const canUseSession = Boolean(session?.session_id);
  const downloadUrl = useMemo(
    () => (session ? `/api/sessions/${session.session_id}/download` : ""),
    [session]
  );

  async function run<T>(action: () => Promise<T>): Promise<T | null> {
    setBusy(true);
    setError("");
    try {
      return await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    const body = new FormData();
    body.append("file", file);
    const uploaded = await run(() => apiPost<DocumentRecord>("/api/documents", body));
    if (uploaded) {
      setDocumentRecord(uploaded);
      const parsed = await run(() =>
        apiPost<ApiResult<Record<string, unknown>>>(`/api/documents/${uploaded.document_id}/parse`)
      );
      if (parsed?.session_id) {
        setSession({ session_id: parsed.session_id, document_id: uploaded.document_id });
        setStage("structure");
        await loadStructure(parsed.session_id);
      }
    }
  }

  async function loadStructure(sessionId = session?.session_id) {
    if (!sessionId) return;
    const loaded = await run(() => apiGet<StructurePayload>(`/api/sessions/${sessionId}/structure`));
    if (loaded) {
      setStructure(loaded);
      setSession(loaded.session);
      setStructureConfirmation(loaded.structure_confirmation?.result ?? null);
      setStructureApplication(loaded.session.structure_application ?? null);
    }
  }

  async function confirmStructure() {
    if (!session) return;
    const confirmed = await run(() =>
      apiPost<ApiResult<Record<string, unknown>>, StructureConfirmationRequest>(
        `/api/sessions/${session.session_id}/structure-confirmations`,
        {
          decisions: Object.values(structureDecisions),
          notes: "confirmed in web workspace"
        }
      )
    );
    if (confirmed) {
      setStructureConfirmation(confirmed.result as StructureConfirmationPayload);
      setSession((current) => current ? { ...current, status: String((confirmed.result as Record<string, unknown>).status ?? current.status) } : current);
      if ((confirmed.result as Record<string, unknown>).gate_status === "ready") {
        setStage("rules");
      }
    }
  }

  async function applyStructureConfirmation() {
    if (!session) return;
    const applied = await run(() =>
      apiPost<ApiResult<StructureApplicationPayload>>(
        `/api/sessions/${session.session_id}/structure-confirmations/apply`
      )
    );
    if (applied) {
      setStructureApplication(applied.result);
      setSession((current) =>
        current ? { ...current, status: String(applied.result.status ?? current.status) } : current
      );
      if (applied.result.gate_status === "ready") {
        setStage("rules");
      }
    }
  }

  async function exportStructureRevisionMarks() {
    if (!session) return;
    const exported = await run(() =>
      apiPost<ApiResult<StructureRevisionMarksPayload>, StructureRevisionMarksRequest>(
        `/api/sessions/${session.session_id}/structure-confirmations/export-revision-marks`,
        {}
      )
    );
    if (exported) {
      setStructureRevisionMarks(exported.result);
      await loadUserMarks();
      setStage("structure");
    }
  }

  function updateStructureDecision(item: StructureReviewItem, reviewStatus: StructureDecision["review_status"]) {
    setStructureDecisions((current) => {
      const next = { ...current };
      next[item.review_id] = buildStructureDecision(item, reviewStatus);
      return next;
    });
  }

  function acceptAllStructureReviewItems(items: StructureReviewItem[]) {
    setStructureDecisions((current) => {
      const next = { ...current };
      for (const item of items) {
        next[item.review_id] = buildStructureDecision(item, "accepted");
      }
      return next;
    });
  }

  async function runRules() {
    if (!session) return;
    const result = await run(() =>
      apiPost<ApiResult<Record<string, unknown>>>(`/api/sessions/${session.session_id}/rules/run`)
    );
    if (result) {
      const report = await run(() =>
        apiGet<RuleReportPayload>(`/api/sessions/${session.session_id}/rule-report`)
      );
      if (report) setRuleReport(report);
    }
  }

  async function auditAiRuleReadiness() {
    const audit = await run(() => apiGet<ApiResult<AiRuleReadinessPayload>>("/api/rules/ai-readiness"));
    if (audit) {
      setAiRuleReadiness(audit.result);
      setStage("rules");
    }
  }

  async function proposeFixes() {
    if (!session) return;
    const proposed = await run(() =>
      apiPost<ApiResult<Record<string, unknown>>>(`/api/sessions/${session.session_id}/fixes/propose`)
    );
    if (proposed) {
      const queue = await run(() => apiGet<FixQueuePayload>(`/api/sessions/${session.session_id}/fixes`));
      if (queue) {
        setFixQueue(queue);
        setStage("fixes");
      }
    }
  }

  async function previewFixes() {
    if (!session) return;
    const preview = await run(() =>
      apiPost<FixPreviewPayload>(`/api/sessions/${session.session_id}/fixes/preview`)
    );
    if (preview) {
      setFixPreview(preview);
      setSelectedPreviewIds([]);
      setRepairRerun(null);
    }
  }

  async function previewAiFixes() {
    if (!session) return;
    const preview = await run(() =>
      apiPost<FixPreviewPayload, AiPreviewRequest>(`/api/sessions/${session.session_id}/fixes/ai-preview`, {})
    );
    if (preview) {
      setFixPreview(preview);
      setSelectedPreviewIds([]);
      setRepairRerun(null);
    }
  }

  async function auditAiEvidence() {
    if (!session) return;
    const audit = await run(() =>
      apiPost<ApiResult<AiEvidenceAuditPayload>, AiEvidenceAuditRequest>(
        `/api/sessions/${session.session_id}/ai/evidence-audit`,
        {}
      )
    );
    if (audit) {
      setAiEvidenceAudit(audit.result);
      setStage("fixes");
    }
  }

  async function applyPreviewFixes() {
    if (!session) return;
    const result = await run(() =>
      apiPost<ApiResult<RepairRerunPayload>, ApplyPreviewAndRerunRequest>(
        `/api/sessions/${session.session_id}/fixes/apply-preview-and-rerun`,
        {
          approved_preview_ids: selectedPreviewIds,
          table_fill_mode: "structured-cells"
        }
      )
    );
    if (result) {
      setRepairRerun(result.result);
      setGenerated(result.result);
      setStage("fixes");
    }
  }

  async function generate() {
    if (!session) return;
    const result = await run(() =>
      apiPost<ApiResult<Record<string, unknown>>, GenerationRequest>(`/api/sessions/${session.session_id}/generate`, {
        table_fill_mode: "structured-cells"
      })
    );
    if (result) {
      setGenerated(result.result);
      await run(() => apiPost<ApiResult<Record<string, unknown>>>(`/api/sessions/${session.session_id}/validate`));
      setStage("generate");
    }
  }

  async function createUserMark(payload: UserMarkCreateRequest) {
    if (!session) return;
    const created = await run(() =>
      apiPost<ApiResult<Record<string, unknown>>, UserMarkCreateRequest>(
        `/api/sessions/${session.session_id}/user-marks`,
        payload
      )
    );
    if (created) {
      await loadUserMarks();
      setStage("marks");
    }
  }

  async function loadUserMarks() {
    if (!session) return;
    const loaded = await run(() =>
      apiGet<UserMarkCandidatesPayload>(`/api/sessions/${session.session_id}/user-marks`)
    );
    if (loaded) setUserMarks(loaded);
  }

  async function reviewUserMarkCandidate(candidateType: "rule" | "fix", candidateId: string, reviewStatus: string) {
    if (!session) return;
    const reviewed = await run(() =>
      apiPost<ApiResult<Record<string, unknown>>, UserMarkReviewRequest>(
        `/api/sessions/${session.session_id}/user-marks/${candidateType}/${candidateId}/review`,
        { review_status: reviewStatus, notes: "reviewed in web workspace" }
      )
    );
    if (reviewed) await loadUserMarks();
  }

  async function exportUserMarkDrafts() {
    if (!session) return;
    const exported = await run(() =>
      apiPost<ApiResult<{ summary?: CandidateDraftExportPayload }>, UserMarkDraftExportRequest>(
        `/api/sessions/${session.session_id}/user-marks/export-drafts`,
        { include_statuses: ["accepted"] }
      )
    );
    if (exported?.result.summary) setCandidateDraftExport(exported.result.summary);
  }

  async function replayUserMarkDrafts() {
    if (!session) return;
    const replayed = await run(() =>
      apiPost<ApiResult<{ summary?: CandidateDraftReplayPayload }>, UserMarkDraftReplayRequest>(
        `/api/sessions/${session.session_id}/user-marks/replay-drafts`,
        {}
      )
    );
    if (replayed?.result.summary) setCandidateDraftReplay(replayed.result.summary);
  }

  async function previewUserMarkPatches() {
    if (!session) return;
    const preview = await run(() =>
      apiPost<ApiResult<{ summary?: CandidatePatchPreviewPayload }>, UserMarkPatchPreviewRequest>(
        `/api/sessions/${session.session_id}/user-marks/preview-patches`,
        {}
      )
    );
    if (preview?.result.summary) setCandidatePatchPreview(preview.result.summary);
  }

  async function exportUserMarkReviewPackage() {
    if (!session) return;
    const exported = await run(() =>
      apiPost<ApiResult<{ summary?: CandidateReviewPackagePayload }>, UserMarkReviewPackageRequest>(
        `/api/sessions/${session.session_id}/user-marks/export-review-package`,
        {}
      )
    );
    if (exported?.result.summary) setCandidateReviewPackage(exported.result.summary);
  }

  async function planUserMarkPromotion() {
    if (!session) return;
    const planned = await run(() =>
      apiPost<ApiResult<{ summary?: CandidatePromotionPlanPayload }>, UserMarkPromotionPlanRequest>(
        `/api/sessions/${session.session_id}/user-marks/plan-promotion`,
        {}
      )
    );
    if (planned?.result.summary) setCandidatePromotionPlan(planned.result.summary);
  }

  async function buildUserMarkMergePackage() {
    if (!session) return;
    const built = await run(() =>
      apiPost<ApiResult<{ summary?: CandidateMergePackagePayload }>, UserMarkMergePackageRequest>(
        `/api/sessions/${session.session_id}/user-marks/build-merge-package`,
        {}
      )
    );
    if (built?.result.summary) setCandidateMergePackage(built.result.summary);
  }

  async function gateUserMarkMergeAcceptance() {
    if (!session) return;
    const gated = await run(() =>
      apiPost<ApiResult<{ summary?: CandidateMergeAcceptancePayload }>, UserMarkMergeGateRequest>(
        `/api/sessions/${session.session_id}/user-marks/gate-merge`,
        {}
      )
    );
    if (gated?.result.summary) setCandidateMergeAcceptance(gated.result.summary);
  }

  function draftRuleUserMark(draft: UserMarkDraft) {
    setUserMarkDraft(draft);
    setStage("marks");
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <h1>论文格式化工作台</h1>
          <p>{documentRecord?.filename ?? "等待上传 Word 论文"}</p>
        </div>
        <div className="status">
          <span>{session?.status ?? "未开始"}</span>
          {busy && <span>处理中</span>}
        </div>
      </header>

      <nav className="tabs" aria-label="工作流阶段">
        {stages.map((item) => (
          <button
            key={item.id}
            className={stage === item.id ? "active" : ""}
            onClick={() => setStage(item.id)}
            type="button"
          >
            {item.label}
          </button>
        ))}
      </nav>

      {error && <div className="error">{error}</div>}

      <section className="workspace">
        {stage === "upload" && <UploadPanel onUpload={upload} busy={busy} documentRecord={documentRecord} />}
        {stage === "structure" && (
          <StructurePanel
            structure={structure}
            canConfirm={canUseSession}
            onReload={() => loadStructure()}
            onConfirm={confirmStructure}
            onApplyConfirmation={applyStructureConfirmation}
            onExportRevisionMarks={exportStructureRevisionMarks}
            onDraftMark={draftRuleUserMark}
            decisions={structureDecisions}
            confirmation={structureConfirmation}
            application={structureApplication}
            revisionMarks={structureRevisionMarks}
            onDecisionChange={updateStructureDecision}
            onAcceptAll={acceptAllStructureReviewItems}
          />
        )}
        {stage === "rules" && (
            <RulesPanel
              report={ruleReport}
              aiRuleReadiness={aiRuleReadiness}
              aiEvidenceAudit={aiEvidenceAudit}
              onRun={runRules}
              onAuditAiRuleReadiness={auditAiRuleReadiness}
              onFixes={proposeFixes}
              onDraftMark={draftRuleUserMark}
              canRun={canUseSession}
          />
        )}
        {stage === "fixes" && (
          <FixesPanel
            queue={fixQueue}
            preview={fixPreview}
            aiEvidenceAudit={aiEvidenceAudit}
            selectedPreviewIds={selectedPreviewIds}
            repairRerun={repairRerun}
            onPreview={previewFixes}
            onAiPreview={previewAiFixes}
            onAuditAiEvidence={auditAiEvidence}
            onApplyPreview={applyPreviewFixes}
            onTogglePreview={(previewId) => {
              setSelectedPreviewIds((current) =>
                current.includes(previewId)
                  ? current.filter((item) => item !== previewId)
                  : [...current, previewId]
              );
            }}
            onGenerate={generate}
            canGenerate={canUseSession}
          />
        )}
        {stage === "marks" && (
          <UserMarksPanel
            candidates={userMarks}
            draftExport={candidateDraftExport}
            draftReplay={candidateDraftReplay}
            patchPreview={candidatePatchPreview}
            reviewPackage={candidateReviewPackage}
            promotionPlan={candidatePromotionPlan}
            mergePackage={candidateMergePackage}
            mergeAcceptance={candidateMergeAcceptance}
            draft={userMarkDraft}
            canCreate={canUseSession}
            onCreate={createUserMark}
            onReload={loadUserMarks}
            onReview={reviewUserMarkCandidate}
            onExportDrafts={exportUserMarkDrafts}
            onReplayDrafts={replayUserMarkDrafts}
            onPreviewPatches={previewUserMarkPatches}
            onExportReviewPackage={exportUserMarkReviewPackage}
            onPlanPromotion={planUserMarkPromotion}
            onBuildMergePackage={buildUserMarkMergePackage}
            onGateMergeAcceptance={gateUserMarkMergeAcceptance}
          />
        )}
        {stage === "generate" && (
          <GeneratePanel generated={generated} downloadUrl={downloadUrl} canDownload={Boolean(generated)} />
        )}
      </section>
    </main>
  );
}

function UserMarksPanel({
  candidates,
  draftExport,
  draftReplay,
  patchPreview,
  reviewPackage,
  promotionPlan,
  mergePackage,
  mergeAcceptance,
  draft,
  canCreate,
  onCreate,
  onReload,
  onReview,
  onExportDrafts,
  onReplayDrafts,
  onPreviewPatches,
  onExportReviewPackage,
  onPlanPromotion,
  onBuildMergePackage,
  onGateMergeAcceptance
}: {
  candidates: UserMarkCandidatesPayload | null;
  draftExport: CandidateDraftExportPayload | null;
  draftReplay: CandidateDraftReplayPayload | null;
  patchPreview: CandidatePatchPreviewPayload | null;
  reviewPackage: CandidateReviewPackagePayload | null;
  promotionPlan: CandidatePromotionPlanPayload | null;
  mergePackage: CandidateMergePackagePayload | null;
  mergeAcceptance: CandidateMergeAcceptancePayload | null;
  draft: UserMarkDraft | null;
  canCreate: boolean;
  onCreate: (payload: UserMarkCreateRequest) => void;
  onReload: () => void;
  onReview: (candidateType: "rule" | "fix", candidateId: string, reviewStatus: string) => void;
  onExportDrafts: () => void;
  onReplayDrafts: () => void;
  onPreviewPatches: () => void;
  onExportReviewPackage: () => void;
  onPlanPromotion: () => void;
  onBuildMergePackage: () => void;
  onGateMergeAcceptance: () => void;
}) {
  const [surface, setSurface] = useState("structure_view");
  const [target, setTarget] = useState("abstract_zh");
  const [issueType, setIssueType] = useState("摘要关键词覆盖不足");
  const [description, setDescription] = useState("");
  const [expected, setExpected] = useState("");
  const [actual, setActual] = useState("");
  const [evidence, setEvidence] = useState("{}");
  const summary = candidates?.candidates.summary ?? {};
  const store = candidates?.candidates.store ?? {};
  const ruleCandidates = store.rule_candidates ?? [];
  const fixCandidates = store.fix_candidates ?? [];

  useEffect(() => {
    if (!draft) return;
    setSurface(draft.surface);
    setTarget(JSON.stringify(draft.target, null, 2));
    setIssueType(draft.issueType);
    setDescription(draft.description);
    setExpected(draft.expected);
    setActual(draft.actual);
    setEvidence(JSON.stringify(draft.evidence, null, 2));
  }, [draft]);

  return (
    <div className="panel">
      <div className="panelHeader">
        <h2>主动标记</h2>
        <div className="actions">
          <button type="button" onClick={onReload} disabled={!canCreate}>刷新</button>
          <button type="button" onClick={onExportDrafts} disabled={!canCreate}>导出草案库</button>
          <button type="button" onClick={onReplayDrafts} disabled={!canCreate || !draftExport}>样本回放</button>
          <button type="button" onClick={onPreviewPatches} disabled={!canCreate || !draftReplay}>patch 预览</button>
          <button type="button" onClick={onExportReviewPackage} disabled={!canCreate || !patchPreview}>导出审阅包</button>
          <button type="button" onClick={onPlanPromotion} disabled={!canCreate || !reviewPackage}>晋级计划</button>
          <button type="button" onClick={onBuildMergePackage} disabled={!canCreate || !promotionPlan}>合并包</button>
          <button type="button" onClick={onGateMergeAcceptance} disabled={!canCreate || !mergePackage}>验收门</button>
        </div>
      </div>
      <div className="metrics">
        <Metric label="标记" value={summary.source_mark_count} />
        <Metric label="规则候选" value={summary.rule_candidate_count} />
        <Metric label="修复候选" value={summary.fix_candidate_count} />
        <Metric label="状态" value={candidates?.candidates.store ? "ready" : "-"} />
        <Metric label="规则草案" value={draftExport?.rule_draft_count} />
        <Metric label="修复草案" value={draftExport?.fix_draft_count} />
        <Metric label="回放项" value={draftReplay?.replay_count} />
        <Metric label="可生成 patch" value={draftReplay?.status_counts?.ready_for_patch} />
        <Metric label="需修订" value={draftReplay?.status_counts?.needs_revision} />
        <Metric label="阻断" value={draftReplay?.status_counts?.blocked} />
        <Metric label="规则 patch" value={patchPreview?.rule_patch_count} />
        <Metric label="修复 patch" value={patchPreview?.fix_patch_count} />
        <Metric label="跳过 patch" value={patchPreview?.skipped_count} />
        <Metric label="审阅规则" value={reviewPackage?.rule_patch_count} />
        <Metric label="审阅修复" value={reviewPackage?.fix_patch_count} />
        <Metric label="审阅阻断" value={reviewPackage?.blocked_count} />
        <Metric label="审阅退修" value={reviewPackage?.needs_revision_count} />
        <Metric label="晋级可合并" value={promotionPlan?.ready_for_manual_merge_count} />
        <Metric label="晋级阻断" value={promotionPlan?.blocked_count} />
        <Metric label="合并加入" value={mergePackage?.added_count} />
        <Metric label="合并阻断" value={mergePackage?.blocked_count} />
        <Metric label="计划阻断" value={mergePackage?.blocked_by_plan_count} />
        <Metric label="验收状态" value={mergeAcceptance?.gate_status} />
        <Metric label="验收阻断" value={mergeAcceptance?.blocker_count} />
      </div>
      <SkippedIssuesList
        title="patch 跳过详情"
        items={patchPreview?.skipped ?? reviewPackage?.skipped ?? promotionPlan?.skipped ?? []}
      />
      <PromotionPlanSummary plan={promotionPlan} />
      <MergePackageSummary mergePackage={mergePackage} />
      <MergeAcceptanceSummary acceptance={mergeAcceptance} />
      <form
        className="markForm"
        onSubmit={(event) => {
          event.preventDefault();
          onCreate({
            surface,
            target: parseStructuredInput(target),
            issue_type: issueType,
            description,
            expected,
            actual,
            evidence: parseStructuredInput(evidence)
          });
        }}
      >
        <label>
          来源
          <select value={surface} onChange={(event) => setSurface(event.target.value)} disabled={!canCreate}>
            <option value="structure_view">结构视图</option>
            <option value="rule_report">规则报告</option>
            <option value="preview">预览</option>
          </select>
        </label>
        <label>
          对象
          <textarea value={target} onChange={(event) => setTarget(event.target.value)} disabled={!canCreate} />
        </label>
        <label>
          类型
          <input value={issueType} onChange={(event) => setIssueType(event.target.value)} disabled={!canCreate} />
        </label>
        <label>
          问题
          <textarea value={description} onChange={(event) => setDescription(event.target.value)} disabled={!canCreate} />
        </label>
        <label>
          期望
          <textarea value={expected} onChange={(event) => setExpected(event.target.value)} disabled={!canCreate} />
        </label>
        <label>
          当前
          <textarea value={actual} onChange={(event) => setActual(event.target.value)} disabled={!canCreate} />
        </label>
        <label>
          证据
          <textarea value={evidence} onChange={(event) => setEvidence(event.target.value)} disabled={!canCreate} />
        </label>
        <button type="submit" disabled={!canCreate || !description.trim()}>生成候选</button>
      </form>
      <div className="split">
        <CandidateList
          title="规则候选"
          candidateType="rule"
          items={ruleCandidates}
          fields={["proposed_rule_id", "candidate_kind", "review_status"]}
          onReview={onReview}
        />
        <CandidateList
          title="修复候选"
          candidateType="fix"
          items={fixCandidates}
          fields={["fix_kind", "risk", "review_status"]}
          onReview={onReview}
        />
      </div>
    </div>
  );
}

function CandidateList({
  title,
  candidateType,
  items,
  fields,
  onReview
}: {
  title: string;
  candidateType: "rule" | "fix";
  items: Array<Record<string, unknown>>;
  fields: string[];
  onReview: (candidateType: "rule" | "fix", candidateId: string, reviewStatus: string) => void;
}) {
  return (
    <section className="candidateList">
      <h3>{title}</h3>
      <div className="table">
        {items.slice(-10).map((item) => (
          <div className="row" key={String(item.candidate_id)}>
            {fields.map((field) => (
              <span key={field}>{String(item[field] ?? "")}</span>
            ))}
            <span className="inlineActions">
              <button type="button" onClick={() => onReview(candidateType, String(item.candidate_id), "accepted")}>通过</button>
              <button type="button" onClick={() => onReview(candidateType, String(item.candidate_id), "needs_revision")}>退修</button>
              <button type="button" onClick={() => onReview(candidateType, String(item.candidate_id), "rejected")}>拒绝</button>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function SkippedIssuesList({ title, items }: { title: string; items: Array<CandidateSkippedItem> }) {
  if (!items.length) return null;
  return (
    <section className="candidateList">
      <h3>{title}</h3>
      <div className="table">
        {items.slice(0, 12).map((item) => {
          const reasons = [...(item.issues ?? []), ...(item.warnings ?? [])].join("；");
          return (
            <div className="row issueRow" key={`${item.kind}-${item.id}-${item.candidate_id}`}>
              <span>{item.status ?? ""}</span>
              <span>{item.kind ?? ""}</span>
              <span>{item.id ?? ""}</span>
              <span>{item.candidate_id ?? ""}</span>
              <span>{reasons}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function PromotionPlanSummary({ plan }: { plan: CandidatePromotionPlanPayload | null }) {
  if (!plan) return null;
  return (
    <section className="candidateList">
      <h3>晋级计划</h3>
      <div className="metrics compactMetrics">
        <Metric label="patch 项" value={plan.item_count} />
        <Metric label="可人工合并" value={plan.ready_for_manual_merge_count} />
        <Metric label="阻断" value={plan.blocked_count} />
        <Metric label="skipped" value={plan.skipped_count} />
      </div>
      <JsonPreview value={{ status_counts: plan.status_counts, blocker_counts: plan.blocker_counts }} />
    </section>
  );
}

function MergePackageSummary({ mergePackage }: { mergePackage: CandidateMergePackagePayload | null }) {
  if (!mergePackage) return null;
  return (
    <section className="candidateList">
      <h3>合并包</h3>
      <div className="metrics compactMetrics">
        <Metric label="处理项" value={mergePackage.item_count} />
        <Metric label="写入 next" value={mergePackage.added_count} />
        <Metric label="合并阻断" value={mergePackage.blocked_count} />
        <Metric label="计划阻断" value={mergePackage.blocked_by_plan_count} />
      </div>
      <JsonPreview
        value={{
          status_counts: mergePackage.status_counts,
          kind_counts: mergePackage.kind_counts,
          issue_counts: mergePackage.issue_counts
        }}
      />
    </section>
  );
}

function MergeAcceptanceSummary({ acceptance }: { acceptance: CandidateMergeAcceptancePayload | null }) {
  if (!acceptance) return null;
  return (
    <section className="candidateList">
      <h3>合并验收门</h3>
      <div className="metrics compactMetrics">
        <Metric label="状态" value={acceptance.gate_status} />
        <Metric label="阻断" value={acceptance.blocker_count} />
        <Metric label="警告" value={acceptance.warning_count} />
        <Metric label="修复 DSL" value={acceptance.fix_definition_valid ? "valid" : "invalid"} />
      </div>
      <JsonPreview
        value={{
          blockers: acceptance.blockers,
          warnings: acceptance.warnings,
          definition_counts: acceptance.definition_counts,
          coverage_regressions: acceptance.coverage_regressions,
          coverage_summary: acceptance.coverage_summary
        }}
      />
    </section>
  );
}

function UploadPanel({
  onUpload,
  busy,
  documentRecord
}: {
  onUpload: (file: File) => void;
  busy: boolean;
  documentRecord: DocumentRecord | null;
}) {
  return (
    <div className="panel">
      <h2>上传论文</h2>
      <input
        type="file"
        accept=".docx"
        disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onUpload(file);
        }}
      />
      {documentRecord && (
        <dl className="meta">
          <dt>文件</dt>
          <dd>{documentRecord.filename}</dd>
          <dt>编号</dt>
          <dd>{documentRecord.document_id}</dd>
        </dl>
      )}
    </div>
  );
}

function StructurePanel({
  structure,
  canConfirm,
  onReload,
  onConfirm,
  onApplyConfirmation,
  onExportRevisionMarks,
  onDraftMark,
  decisions,
  confirmation,
  application,
  revisionMarks,
  onDecisionChange,
  onAcceptAll
}: {
  structure: StructurePayload | null;
  canConfirm: boolean;
  onReload: () => void;
  onConfirm: () => void;
  onApplyConfirmation: () => void;
  onExportRevisionMarks: () => void;
  onDraftMark: (draft: UserMarkDraft) => void;
  decisions: Record<string, StructureDecision>;
  confirmation: StructureConfirmationPayload | null;
  application: StructureApplicationPayload | null;
  revisionMarks: StructureRevisionMarksPayload | null;
  onDecisionChange: (item: StructureReviewItem, reviewStatus: StructureDecision["review_status"]) => void;
  onAcceptAll: (items: StructureReviewItem[]) => void;
}) {
  const contentSummary = (structure?.content_map.summary ?? {}) as Record<string, unknown>;
  const chapterSummary = (structure?.chapter_map.summary ?? {}) as Record<string, unknown>;
  const reviewItems = useMemo(() => extractStructureReviewItems(structure), [structure]);
  const structureTree = useMemo(() => buildPaperStructureTree(structure), [structure]);
  const [activeNodeId, setActiveNodeId] = useState("");
  const treeNodeRefs = useRef<Record<string, HTMLElement | null>>({});
  const paperNodeRefs = useRef<Record<string, HTMLElement | null>>({});
  const confirmationSummary = confirmation?.summary ?? {};
  const acceptedCount = Object.values(decisions).filter((item) => item.review_status === "accepted").length;
  const needsRevisionCount = Object.values(decisions).filter((item) => item.review_status === "needs_revision").length;
  const confirmedSeparatorCount = Object.values(decisions).filter(
    (item) => item.review_status === "accepted" && item.target?.source === "chapter_map"
  ).length;
  function focusTreeNode(nodeId: string) {
    setActiveNodeId(nodeId);
    treeNodeRefs.current[nodeId]?.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  function focusPaperNode(nodeId: string) {
    setActiveNodeId(nodeId);
    paperNodeRefs.current[nodeId]?.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  return (
    <div className="panel">
      <div className="panelHeader">
        <h2>结构确认</h2>
        <div className="actions">
          <button type="button" onClick={onReload} disabled={!canConfirm}>刷新</button>
          <button type="button" onClick={() => onAcceptAll(reviewItems)} disabled={!canConfirm || reviewItems.length === 0}>
            全部接受
          </button>
          <button type="button" onClick={onConfirm} disabled={!canConfirm}>确认结构</button>
          <button
            type="button"
            onClick={onApplyConfirmation}
            disabled={!canConfirm || confirmation?.gate_status !== "ready"}
          >
            应用确认层
          </button>
          <button
            type="button"
            onClick={onExportRevisionMarks}
            disabled={!canConfirm || !confirmation || needsRevisionCount === 0}
          >
            退修转标记
          </button>
        </div>
      </div>
      <div className="metrics">
        <Metric label="内容块" value={contentSummary.block_count} />
        <Metric label="待复核" value={contentSummary.needs_review_count} />
        <Metric label="章节数" value={chapterSummary.chapter_count} />
        <Metric label="章节复核" value={chapterSummary.needs_review_count} />
        <Metric label="已接受" value={acceptedCount} />
        <Metric label="标题确认" value={confirmedSeparatorCount} />
        <Metric label="需退修" value={needsRevisionCount} />
        <Metric label="确认门" value={confirmation?.gate_status} />
        <Metric label="未覆盖" value={confirmationSummary.uncovered_review_item_count} />
        <Metric label="派生层" value={application?.gate_status} />
      </div>
      <div className="structureReaderLayout">
        <PaperMarkdownPreview
          nodes={structureTree}
          activeNodeId={activeNodeId}
          nodeRefs={paperNodeRefs}
          onSelectNode={focusTreeNode}
        />
        <section className="paperTree">
          <div className="sectionHeader">
            <h3>论文结构树</h3>
            <span>{structureTree.length} 个顶层分区</span>
          </div>
          {structureTree.length > 0 ? (
            <div className="treeList">
              {structureTree.map((node) => (
                <PaperStructureNodeView
                  key={node.node_id}
                  node={node}
                  decisions={decisions}
                  activeNodeId={activeNodeId}
                  nodeRefs={treeNodeRefs}
                  onFocusPaperNode={focusPaperNode}
                  onDecisionChange={onDecisionChange}
                  onDraftMark={onDraftMark}
                />
              ))}
            </div>
          ) : (
            <div className="emptyState">上传并解析后显示论文切分结构。</div>
          )}
        </section>
      </div>
      {reviewItems.length > 0 && (
        <section className="candidateList">
          <h3>待复核结构项</h3>
          <div className="table">
            {reviewItems.slice(0, 30).map((item) => (
              <div className="row structureReviewRow" key={item.review_id}>
                <span>{item.source}</span>
                <span>{item.object_type ?? item.path}</span>
                <span>{item.confidence ?? "-"}</span>
                <span className="diffText">{item.text ?? item.reason ?? ""}</span>
                <span>{item.reason ?? ""}</span>
                <span className="inlineActions">
                  <button
                    className={decisions[item.review_id]?.review_status === "accepted" ? "selectedAction" : ""}
                    type="button"
                    onClick={() => onDecisionChange(item, "accepted")}
                  >
                    接受
                  </button>
                  <button
                    className={decisions[item.review_id]?.review_status === "needs_revision" ? "selectedAction" : ""}
                    type="button"
                    onClick={() => onDecisionChange(item, "needs_revision")}
                  >
                    退修
                  </button>
                  <button type="button" onClick={() => onDraftMark(buildStructureMarkDraft(item))}>
                    标记
                  </button>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
      {confirmation && (
        <div className="split">
          <SummaryCard title="确认摘要" value={confirmation.summary} />
          <SummaryCard
            title="确认阻断"
            value={{ blockers: confirmation.blockers, uncovered_review_items: confirmation.uncovered_review_items?.slice(0, 10) }}
          />
        </div>
      )}
      {application && (
        <div className="split">
          <SummaryCard title="派生摘要" value={application.summary} />
          <SummaryCard
            title="派生产物"
            value={{
              gate_status: application.gate_status,
              blockers: application.blockers,
              content_map_overrides: application.content_map_overrides,
              chapter_map_overrides: application.chapter_map_overrides
            }}
          />
        </div>
      )}
      {revisionMarks && (
        <div className="split">
          <SummaryCard title="退修标记摘要" value={revisionMarks.summary} />
          <SummaryCard
            title="退修标记结果"
            value={{
              status: revisionMarks.status,
              blockers: revisionMarks.blockers,
              created_marks: revisionMarks.created_marks,
              skipped_decisions: revisionMarks.skipped_decisions
            }}
          />
        </div>
      )}
      <details className="rawStructure">
        <summary>原始结构 JSON</summary>
        <JsonPreview value={structure?.chapter_map ?? {}} />
      </details>
    </div>
  );
}

function PaperStructureNodeView({
  node,
  decisions,
  activeNodeId,
  nodeRefs,
  onFocusPaperNode,
  onDecisionChange,
  onDraftMark
}: {
  node: PaperStructureNode;
  decisions: Record<string, StructureDecision>;
  activeNodeId: string;
  nodeRefs: React.MutableRefObject<Record<string, HTMLElement | null>>;
  onFocusPaperNode: (nodeId: string) => void;
  onDecisionChange: (item: StructureReviewItem, reviewStatus: StructureDecision["review_status"]) => void;
  onDraftMark: (draft: UserMarkDraft) => void;
}) {
  const reviewItem = structureNodeToReviewItem(node);
  const decision = decisions[reviewItem.review_id];
  return (
    <article
      className={`treeNode level${Math.min(node.level, 3)} ${activeNodeId === node.node_id ? "activeTreeNode" : ""}`}
      ref={(element) => {
        nodeRefs.current[node.node_id] = element;
      }}
    >
      <header className="treeNodeHeader">
        <button type="button" className="treeNodeTitle treeNodeJump" onClick={() => onFocusPaperNode(node.node_id)}>
          <strong>{node.label}</strong>
          <span>{node.title || "未命名分隔点"}</span>
          <small>
            块 {node.start_block ?? "-"}-{node.end_block ?? "-"} · 内容 {countNodeItems(node)}
          </small>
        </button>
        <div className="treeNodeActions">
          <button
            className={decision?.review_status === "accepted" ? "selectedAction" : ""}
            type="button"
            onClick={() => onDecisionChange(reviewItem, "accepted")}
          >
            确认
          </button>
          <button
            className={decision?.review_status === "needs_revision" ? "selectedAction" : ""}
            type="button"
            onClick={() => onDecisionChange(reviewItem, "needs_revision")}
          >
            退修
          </button>
          <button type="button" onClick={() => onDraftMark(buildStructureMarkDraft(reviewItem))}>
            标记
          </button>
        </div>
      </header>
      {node.children.length > 0 && (
        <div className="treeNodeBody">
          <div className="treeChildren">
            {node.children.map((child) => (
              <PaperStructureNodeView
                key={child.node_id}
                node={child}
                decisions={decisions}
                activeNodeId={activeNodeId}
                nodeRefs={nodeRefs}
                onFocusPaperNode={onFocusPaperNode}
                onDecisionChange={onDecisionChange}
                onDraftMark={onDraftMark}
              />
            ))}
          </div>
        </div>
      )}
    </article>
  );
}

function PaperMarkdownPreview({
  nodes,
  activeNodeId,
  nodeRefs,
  onSelectNode
}: {
  nodes: PaperStructureNode[];
  activeNodeId: string;
  nodeRefs: React.MutableRefObject<Record<string, HTMLElement | null>>;
  onSelectNode: (nodeId: string) => void;
}) {
  return (
    <section className="paperMarkdownPane">
      <div className="sectionHeader">
        <h3>论文渲染</h3>
        <span>只读 · 可选择文本</span>
      </div>
      <article className="paperMarkdown">
        {nodes.length > 0 ? (
          nodes.map((node) => (
            <PaperMarkdownNode
              key={node.node_id}
              node={node}
              activeNodeId={activeNodeId}
              nodeRefs={nodeRefs}
              onSelectNode={onSelectNode}
            />
          ))
        ) : (
          <div className="emptyState">上传并解析后显示整篇论文。</div>
        )}
      </article>
    </section>
  );
}

function PaperMarkdownNode({
  node,
  activeNodeId,
  nodeRefs,
  onSelectNode
}: {
  node: PaperStructureNode;
  activeNodeId: string;
  nodeRefs: React.MutableRefObject<Record<string, HTMLElement | null>>;
  onSelectNode: (nodeId: string) => void;
}) {
  const headingLevel = Math.min(node.level + 1, 3);
  const title = formatStructureHeading(node);
  const HeadingTag = `h${headingLevel}` as "h1" | "h2" | "h3";
  return (
    <section
      className={`paperMarkdownSection level${headingLevel} ${activeNodeId === node.node_id ? "activePaperSection" : ""}`}
      ref={(element) => {
        nodeRefs.current[node.node_id] = element;
      }}
      onClick={(event) => {
        event.stopPropagation();
        onSelectNode(node.node_id);
      }}
      onMouseUp={(event) => {
        event.stopPropagation();
        onSelectNode(node.node_id);
      }}
    >
      <HeadingTag>{title}</HeadingTag>
      {node.items.map((item) => (
        <PaperMarkdownBlock key={`${node.node_id}:${item.path}`} item={item} />
      ))}
      {node.children.map((child) => (
        <PaperMarkdownNode
          key={child.node_id}
          node={child}
          activeNodeId={activeNodeId}
          nodeRefs={nodeRefs}
          onSelectNode={onSelectNode}
        />
      ))}
    </section>
  );
}

function PaperMarkdownBlock({ item }: { item: PaperContentItem }) {
  const tableRows = tableRowsFromContentItem(item);
  if (tableRows.length > 0) {
    return (
      <div className="paperBlock paperTableBlock" data-block-index={item.block_index}>
        <div className="paperBlockMeta">#{item.block_index ?? "-"} · {item.role || item.kind || "table"}</div>
        <div className="paperTableScroll">
          <table>
            <tbody>
              {tableRows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, cellIndex) => (
                    rowIndex === 0 ? <th key={cellIndex}>{cell}</th> : <td key={cellIndex}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }
  const tocLines = tocLinesFromContentItem(item);
  if (tocLines.length > 0) {
    return (
      <div className="paperBlock paperTocBlock" data-block-index={item.block_index}>
        <span className="paperBlockMeta">#{item.block_index ?? "-"} · {item.role || item.kind || "toc"}</span>
        <div className="paperTocLines">
          {tocLines.map((line, index) => (
            <div className={index === 0 && isTocTitleLine(line) ? "paperTocTitleLine" : "paperTocLine"} key={`${item.path}:toc:${index}`}>
              {line}
            </div>
          ))}
        </div>
      </div>
    );
  }
  const listBlock = listBlockFromContentItem(item);
  if (listBlock) {
    const ListTag = listBlock.ordered ? "ol" : "ul";
    return (
      <div className="paperBlock paperListBlock" data-block-index={item.block_index}>
        <span className="paperBlockMeta">#{item.block_index ?? "-"} · {item.role || item.kind || "list"}</span>
        <ListTag className="paperList">
          {listBlock.items.map((line, index) => (
            <li key={`${item.path}:list:${index}`}>{line}</li>
          ))}
        </ListTag>
      </div>
    );
  }
  if (isFigureLikeContent(item)) {
    return (
      <figure className="paperBlock paperFigureBlock" data-block-index={item.block_index}>
        <div className="figurePlaceholder">图</div>
        <figcaption>{item.text || summarizeStructureText(item.raw) || "图片或图注"}</figcaption>
      </figure>
    );
  }
  if (isSignatureLikeContent(item)) {
    return (
      <div className="paperBlock paperSignatureBlock" data-block-index={item.block_index}>
        <span className="paperBlockMeta">#{item.block_index ?? "-"} · {item.role || item.kind || "signature"}</span>
        <div className="signatureLine">
          {signatureSlots(item).map((slot, index) => (
            <span className="signatureSlot" key={`${slot}-${index}`}>
              <span>{slot}</span>
              <strong aria-label={`${slot}占位`} />
            </span>
          ))}
        </div>
      </div>
    );
  }
  const text = item.text || fullStructureText(item.raw);
  if (!text) return null;
  return (
    <p className="paperBlock paperParagraph" data-block-index={item.block_index}>
      <span className="paperBlockMeta">#{item.block_index ?? "-"} · {item.role || item.kind || "text"}</span>
      {text}
    </p>
  );
}

function RulesPanel({
  report,
  aiRuleReadiness,
  aiEvidenceAudit,
  onRun,
  onAuditAiRuleReadiness,
  onFixes,
  onDraftMark,
  canRun
}: {
  report: RuleReportPayload | null;
  aiRuleReadiness: AiRuleReadinessPayload | null;
  aiEvidenceAudit: AiEvidenceAuditPayload | null;
  onRun: () => void;
  onAuditAiRuleReadiness: () => void;
  onFixes: () => void;
  onDraftMark: (draft: UserMarkDraft) => void;
  canRun: boolean;
}) {
  const [selectedRuleId, setSelectedRuleId] = useState("");
  const counts = (report?.batch.status_counts ?? {}) as Record<string, unknown>;
  const readinessSummary = aiRuleReadiness?.summary ?? {};
  const ruleRows = useMemo(() => extractRuleRows(report), [report]);
  const readinessByRuleId = useMemo(() => {
    return new Map((aiRuleReadiness?.rules ?? []).map((item) => [String(item.rule_id ?? ""), item]));
  }, [aiRuleReadiness]);
  const selectedRule = selectedRuleId
    ? readinessByRuleId.get(selectedRuleId) ?? null
    : null;
  const selectedRuleRow = selectedRuleId
    ? ruleRows.find((item) => String(item.rule_id ?? "") === selectedRuleId) ?? null
    : null;
  const evidenceSummary = aiEvidenceAudit?.summary ?? {};
  return (
    <div className="panel">
      <div className="panelHeader">
        <h2>规则报告</h2>
        <div className="actions">
          <button type="button" onClick={onAuditAiRuleReadiness}>AI 规则审计</button>
          <button type="button" onClick={onRun} disabled={!canRun}>运行规则</button>
          <button type="button" onClick={onFixes} disabled={!report}>生成修复队列</button>
        </div>
      </div>
      <div className="metrics">
        <Metric label="通过" value={counts.passed} />
        <Metric label="失败" value={counts.failed} />
        <Metric label="阻断" value={blockedCount(counts)} />
        <Metric label="不适用" value={counts.not_applicable_no_target} />
      </div>
      {aiRuleReadiness && (
        <div className="subpanel">
          <h3>AI 规则判定就绪</h3>
          <div className="metrics compactMetrics">
            <Metric label="状态" value={readinessSummary.overall_status} />
            <Metric label="规则数" value={readinessSummary.rule_count} />
            <Metric label="AI 引擎" value={JSON.stringify(readinessSummary.engine_counts ?? {})} />
            <Metric label="就绪分布" value={JSON.stringify(readinessSummary.readiness_counts ?? {})} />
          </div>
          <JsonPreview
            value={{
              issue_counts: readinessSummary.issue_counts,
              warning_counts: readinessSummary.warning_counts,
              ai_usage_counts: readinessSummary.ai_usage_counts,
              audit_path: aiRuleReadiness.audit_path
            }}
          />
        </div>
      )}
      {ruleRows.length > 0 && (
        <div className="split ruleDrilldown">
          <section className="summaryCard">
            <h3>失败与阻断规则</h3>
            <div className="table compactTable">
              {ruleRows.slice(0, 30).map((item) => {
                const ruleId = String(item.rule_id ?? "");
                const readiness = readinessByRuleId.get(ruleId);
                return (
                  <button
                    className={selectedRuleId === ruleId ? "ruleButton active" : "ruleButton"}
                    key={`${String(item.student ?? "")}-${ruleId}-${String(item.status ?? "")}`}
                    type="button"
                    onClick={() => setSelectedRuleId(ruleId)}
                  >
                    <span>{String(item.status ?? "")}</span>
                    <strong>{ruleId}</strong>
                    <span>{String(readiness?.readiness ?? "未审计")}</span>
                  </button>
                );
              })}
            </div>
          </section>
          <section className="summaryCard">
            <div className="sectionHeader">
              <h3>规则详情</h3>
              <button
                type="button"
                onClick={() => {
                  if (!selectedRuleId) return;
                  onDraftMark(buildRuleMarkDraft(selectedRuleRow, selectedRule, evidenceSummary));
                }}
                disabled={!selectedRuleId}
              >
                转为标记
              </button>
            </div>
            <JsonPreview
              value={
                selectedRule
                  ? {
                      rule_id: selectedRule.rule_id,
                      node_id: selectedRule.node_id,
                      category: selectedRule.category,
                      level: selectedRule.level,
                      check_method_type: selectedRule.check_method_type,
                      execution_policy: {
                        engine: selectedRule.engine,
                        ai_usage: selectedRule.ai_usage,
                        fallback: selectedRule.fallback,
                        requires_human_approval: selectedRule.requires_human_approval,
                        auto_apply_fix: selectedRule.auto_apply_fix
                      },
                      ai_readiness: {
                        readiness: selectedRule.readiness,
                        issues: selectedRule.issues,
                        warnings: selectedRule.warnings,
                        ai_contract: selectedRule.ai_contract
                      },
                      fix_policy: selectedRule.fix_policy,
                      evidence_packet_audit: aiEvidenceAudit
                        ? {
                            overall_status: evidenceSummary.overall_status,
                            readiness_counts: evidenceSummary.readiness_counts,
                            issue_counts: evidenceSummary.issue_counts,
                            target_locator_counts: evidenceSummary.target_locator_counts
                          }
                        : "未运行 AI 证据审计"
                    }
                  : { hint: "选择左侧失败或阻断规则查看详情" }
              }
            />
          </section>
        </div>
      )}
      <JsonPreview value={report?.batch ?? {}} />
    </div>
  );
}

function FixesPanel({
  queue,
  preview,
  aiEvidenceAudit,
  selectedPreviewIds,
  repairRerun,
  onPreview,
  onAiPreview,
  onAuditAiEvidence,
  onApplyPreview,
  onTogglePreview,
  onGenerate,
  canGenerate
}: {
  queue: FixQueuePayload | null;
  preview: FixPreviewPayload | null;
  aiEvidenceAudit: AiEvidenceAuditPayload | null;
  selectedPreviewIds: string[];
  repairRerun: RepairRerunPayload | null;
  onPreview: () => void;
  onAiPreview: () => void;
  onAuditAiEvidence: () => void;
  onApplyPreview: () => void;
  onTogglePreview: (previewId: string) => void;
  onGenerate: () => void;
  canGenerate: boolean;
}) {
  const summary = preview?.result?.summary ?? {};
  const auditSummary = aiEvidenceAudit?.summary ?? {};
  const previews = preview?.result?.previews ?? [];
  const selectedCount = selectedPreviewIds.length;
  return (
    <div className="panel">
      <div className="panelHeader">
        <h2>修复审批</h2>
        <div className="actions">
          <button type="button" onClick={onPreview} disabled={!queue}>预览 DSL 修复</button>
          <button type="button" onClick={onAuditAiEvidence} disabled={!queue}>AI 证据审计</button>
          <button type="button" onClick={onAiPreview} disabled={!queue}>预览 AI 建议</button>
          <button type="button" onClick={onApplyPreview} disabled={selectedCount === 0}>
            应用并复跑
          </button>
          <button type="button" onClick={onGenerate} disabled={!canGenerate}>生成论文</button>
        </div>
      </div>
      <div className="metrics">
        <Metric label="队列" value={queue?.queue.queue_count} />
        <Metric label="待 AI" value={queue?.queue.pending_ai_suggestion_count} />
        <Metric label="待确认" value={queue?.queue.pending_human_approval_count} />
        <Metric label="已批准" value={queue?.queue.approved_count} />
        <Metric label="AI 审计" value={auditSummary.overall_status} />
        <Metric label="AI 任务" value={auditSummary.task_count} />
        <Metric label="DSL 预览" value={summary.preview_count} />
        <Metric label="定义有效" value={summary.definition_valid} />
        <Metric label="已选择" value={selectedCount} />
        <Metric label="复跑状态" value={repairRerun?.comparison?.status} />
      </div>
      {aiEvidenceAudit && (
        <div className="split">
          <SummaryCard title="证据 readiness" value={auditSummary.readiness_counts} />
          <SummaryCard title="证据问题" value={auditSummary.issue_counts} />
          <SummaryCard title="目标定位" value={auditSummary.target_locator_counts} />
          <SummaryCard title="应用车道" value={auditSummary.application_lane_counts} />
        </div>
      )}
      <div className="table">
        {(queue?.queue.items ?? []).slice(0, 20).map((item) => (
          <div className="row" key={String(item.task_id)}>
            <span>{String(item.approval_status ?? "")}</span>
            <span>{String(item.rule_id ?? "")}</span>
            <span>{String(item.risk ?? "")}</span>
          </div>
        ))}
      </div>
      <div className="table">
        {previews.slice(0, 20).map((item) => (
          <div className="row previewRow" key={String(item.preview_id)}>
            <label className="checkCell">
              <input
                type="checkbox"
                checked={selectedPreviewIds.includes(String(item.preview_id))}
                disabled={item.status !== "preview_ready"}
                onChange={() => onTogglePreview(String(item.preview_id))}
              />
              {String(item.status ?? "")}
            </label>
            <span>{String(item.preview_kind ?? "dsl")}</span>
            <span>{String(item.risk ?? "")}</span>
            <span>{String(item.fix_rule_id ?? "")}</span>
            <span>{String(item.block_index ?? item.field ?? "")}</span>
            <span className="diffText">{String(item.before ?? "")}</span>
            <span className="diffText">{String(item.after ?? item.reason ?? "")}</span>
          </div>
        ))}
      </div>
      {repairRerun && (
        <div className="split">
          <SummaryCard title="应用" value={repairRerun.application} />
          <SummaryCard title="生成" value={repairRerun.generation} />
          <SummaryCard title="验收" value={repairRerun.validation} />
          <SummaryCard title="复跑" value={repairRerun.comparison} />
        </div>
      )}
    </div>
  );
}

function SummaryCard({ title, value }: { title: string; value: unknown }) {
  return (
    <section className="summaryCard">
      <h3>{title}</h3>
      <JsonPreview value={(value as Record<string, unknown>)?.summary ?? value ?? {}} />
    </section>
  );
}

function GeneratePanel({
  generated,
  downloadUrl,
  canDownload
}: {
  generated: Record<string, unknown> | null;
  downloadUrl: string;
  canDownload: boolean;
}) {
  return (
    <div className="panel">
      <div className="panelHeader">
        <h2>生成结果</h2>
        <a className={canDownload ? "buttonLink" : "buttonLink disabled"} href={canDownload ? downloadUrl : undefined}>
          下载 DOCX
        </a>
      </div>
      <JsonPreview value={generated ?? {}} />
    </div>
  );
}

function Metric({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value === undefined || value === null ? "-" : String(value)}</strong>
    </div>
  );
}

function JsonPreview({ value }: { value: unknown }) {
  return <pre className="json">{JSON.stringify(value, null, 2)}</pre>;
}

function blockedCount(counts: Record<string, unknown>) {
  return Object.entries(counts)
    .filter(([key]) => key.startsWith("blocked_"))
    .reduce((total, [, value]) => total + Number(value || 0), 0);
}

function parseStructuredInput(value: string): Record<string, unknown> {
  const trimmed = value.trim();
  if (!trimmed) return {};
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return { selector: trimmed };
  }
  return { selector: trimmed };
}

function buildRuleMarkDraft(
  row: Record<string, unknown> | null,
  readiness: AiRuleReadinessItem | null,
  evidenceSummary: Record<string, unknown>
): UserMarkDraft {
  const ruleId = String(row?.rule_id ?? readiness?.rule_id ?? "");
  const status = String(row?.status ?? "");
  return {
    surface: "rule_report",
    target: {
      rule_id: ruleId,
      node_id: readiness?.node_id ?? row?.node_id,
      category: readiness?.category ?? row?.category,
      level: readiness?.level ?? row?.level,
      status,
      student: row?.student,
      check_method_type: readiness?.check_method_type
    },
    issueType: `规则失败：${ruleId || "未命名规则"}`,
    description: `规则报告中 ${ruleId || "所选规则"} 状态为 ${status || "待复核"}，需要确认是否应转为规则候选或修复候选。`,
    expected: "规则失败对象有明确结构定位、证据和可复跑的修复后置检查。",
    actual: "来自规则 drilldown 的失败/阻断项，需要用户补充问题描述和期望结果。",
    evidence: {
      source: "rule_drilldown",
      rule_status: status,
      ai_readiness: readiness
        ? {
            readiness: readiness.readiness,
            engine: readiness.engine,
            ai_usage: readiness.ai_usage,
            issues: readiness.issues,
            warnings: readiness.warnings
          }
        : null,
      evidence_packet_audit: evidenceSummary
        ? {
            overall_status: evidenceSummary.overall_status,
            readiness_counts: evidenceSummary.readiness_counts,
            issue_counts: evidenceSummary.issue_counts,
            target_locator_counts: evidenceSummary.target_locator_counts
          }
        : null
    }
  };
}

function buildStructureMarkDraft(item: StructureReviewItem): UserMarkDraft {
  const label = item.object_type || item.path;
  return {
    surface: "structure_view",
    target: {
      review_id: item.review_id,
      source: item.source,
      path: item.path,
      index: item.index,
      object_type: item.object_type,
      confidence: item.confidence,
      needs_review: item.needs_review,
      rule_guess: item.rule_guess
    },
    issueType: `结构复核：${label}`,
    description: `${label} 需要人工确认结构解析是否正确。`,
    expected: "结构对象应有明确类型、章节归属、文本边界和可复跑的解析证据。",
    actual: item.reason || "解析器输出低置信度、待复核或 rule_guess 证据，需要用户补充判断。",
    evidence: {
      source: "structure_review",
      text: item.text,
      reason: item.reason,
      confidence: item.confidence,
      needs_review: item.needs_review,
      rule_guess: item.rule_guess,
      raw: item.evidence
    }
  };
}

function buildStructureDecision(
  item: StructureReviewItem,
  reviewStatus: StructureDecision["review_status"]
): StructureDecision {
  return {
    target: {
      review_id: item.review_id,
      source: item.source,
      path: item.path,
      object_type: item.object_type,
      confidence: item.confidence
    },
    action: reviewStatus === "accepted" ? "accept" : "request_revision",
    review_status: reviewStatus,
    confidence: reviewStatus === "accepted" ? 1 : 0.4,
    notes: reviewStatus === "accepted" ? "结构项已人工接受" : "结构项需要退修或补充规则"
  };
}

function buildPaperStructureTree(structure: StructurePayload | null): PaperStructureNode[] {
  if (!structure) return [];
  const contentItems = extractContentItems(structure.content_map);
  const chapterMap = structure.chapter_map;
  const roots: PaperStructureNode[] = [];

  for (const [index, value] of arrayValue(chapterMap.front_matter).entries()) {
    if (!isRecord(value)) continue;
    roots.push(buildStructureNode(value, `front_matter[${index}]`, "front_matter", 0, "前置"));
  }

  for (const [chapterIndex, chapterValue] of arrayValue(chapterMap.chapters).entries()) {
    if (!isRecord(chapterValue)) continue;
    const chapter = buildStructureNode(chapterValue, `chapters[${chapterIndex}]`, "chapter", 0, "章");
    chapter.children = arrayValue(chapterValue.sections).flatMap((sectionValue, sectionIndex) => {
      if (!isRecord(sectionValue)) return [];
      const section = buildStructureNode(
        sectionValue,
        `chapters[${chapterIndex}].sections[${sectionIndex}]`,
        "section",
        1,
        "节"
      );
      section.children = arrayValue(sectionValue.subsections).flatMap((subsectionValue, subsectionIndex) => {
        if (!isRecord(subsectionValue)) return [];
        return [
          buildStructureNode(
            subsectionValue,
            `chapters[${chapterIndex}].sections[${sectionIndex}].subsections[${subsectionIndex}]`,
            "subsection",
            2,
            "小节"
          )
        ];
      });
      return [section];
    });
    roots.push(chapter);
  }

  for (const [index, value] of arrayValue(chapterMap.back_matter).entries()) {
    if (!isRecord(value)) continue;
    roots.push(buildStructureNode(value, `back_matter[${index}]`, "back_matter", 0, "后置"));
  }

  for (const node of roots) {
    attachContentItems(node, contentItems);
  }
  return roots;
}

function buildStructureNode(
  value: Record<string, unknown>,
  path: string,
  kind: PaperStructureNode["kind"],
  level: number,
  labelPrefix: string
): PaperStructureNode {
  const number = firstText(value.number);
  const role = firstText(value.role);
  const title = firstText(value.title, value.text, value.name, role);
  const roleLabel = displayRoleLabel(role);
  const label = number ? `${labelPrefix} ${number}` : roleLabel || labelPrefix;
  return {
    node_id: `chapter_map:${path}`,
    source: "chapter_map",
    path,
    level,
    label,
    title,
    start_block: numericValue(value.start_block),
    end_block: numericValue(value.end_block),
    title_block: numericValue(value.title_block),
    kind,
    children: [],
    items: []
  };
}

function attachContentItems(node: PaperStructureNode, contentItems: PaperContentItem[]) {
  const childRanges = node.children.map((child) => ({
    start: child.start_block,
    end: child.end_block
  }));
  node.items = contentItems.filter((item) => {
    if (!isBlockInRange(item.block_index, node.start_block, node.end_block)) return false;
    return !childRanges.some((range) => isBlockInRange(item.block_index, range.start, range.end));
  });
  for (const child of node.children) {
    attachContentItems(child, contentItems);
  }
}

function extractContentItems(contentMap: Record<string, unknown>): PaperContentItem[] {
  return arrayValue(contentMap.items)
    .flatMap((value, index) => {
      if (!isRecord(value)) return [];
      return [
        {
          block_index: numericValue(value.block_index),
          kind: firstText(value.kind),
          role: firstText(value.role),
          owner: firstText(value.owner),
          text: fullStructureText(value),
          paragraphTexts: paragraphTextsFromContentItem(value),
          needs_review: value.needs_review === true,
          confidence: numericValue(value.confidence),
          path: `items[${index}]`,
          raw: value
        }
      ];
    })
    .sort((left, right) => (left.block_index ?? 0) - (right.block_index ?? 0));
}

function isBlockInRange(blockIndex: number | undefined, start: number | undefined, end: number | undefined) {
  if (blockIndex === undefined || start === undefined || end === undefined) return false;
  return blockIndex >= start && blockIndex <= end;
}

function countNodeItems(node: PaperStructureNode): number {
  return node.items.length + node.children.reduce((sum, child) => sum + countNodeItems(child), 0);
}

function structureNodeToReviewItem(node: PaperStructureNode): StructureReviewItem {
  return {
    review_id: node.node_id,
    source: "chapter_map",
    path: node.path,
    index: node.title_block ?? node.start_block,
    object_type: node.kind,
    confidence: undefined,
    needs_review: false,
    reason: "用户确认论文分隔点标题与内容范围。",
    text: `${node.label} ${node.title}`.trim(),
    evidence: {
      source: "paper_structure_tree",
      title_block: node.title_block,
      start_block: node.start_block,
      end_block: node.end_block,
      item_count: countNodeItems(node),
      edit_extension: {
        can_edit_boundary_later: true,
        fields: ["title_block", "start_block", "end_block", "kind", "title"]
      }
    }
  };
}

function extractStructureReviewItems(structure: StructurePayload | null): StructureReviewItem[] {
  if (!structure) return [];
  const serviceItems = structure.structure_confirmation?.result?.review_items;
  if (serviceItems?.length) return serviceItems.map(normalizeServiceReviewItem).slice(0, 80);
  const items: StructureReviewItem[] = [];
  collectReviewItems(structure.content_map, "content_map", "content_map", items);
  collectReviewItems(structure.chapter_map, "chapter_map", "chapter_map", items);
  return dedupeReviewItems(items).slice(0, 80);
}

function normalizeServiceReviewItem(item: StructureReviewItem): StructureReviewItem {
  return {
    ...item,
    review_id: String(item.review_id),
    source: item.source === "chapter_map" ? "chapter_map" : "content_map",
    path: String(item.path ?? ""),
    evidence: item.evidence ?? {}
  };
}

function collectReviewItems(
  value: unknown,
  source: StructureReviewItem["source"],
  path: string,
  items: StructureReviewItem[]
) {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => collectReviewItems(entry, source, `${path}.${index}`, items));
    return;
  }
  if (!isRecord(value)) return;

  const confidence = numericValue(value.confidence);
  const needsReview = value.needs_review === true || value.needsReview === true;
  const ruleGuess = value.rule_guess ?? value.ruleGuess;
  const reason = firstText(value.review_reason, value.reason, value.note, value.issue, value.status_reason);
  const shouldShow =
    needsReview ||
    confidence !== undefined && confidence < 0.82 ||
    ruleGuess !== undefined ||
    Boolean(reason && /review|复核|uncertain|ambiguous|low/i.test(reason));

  if (shouldShow && path !== source) {
    items.push({
      review_id: `${source}:${path}`,
      source,
      path,
      index: numericValue(value.index) ?? numericValue(value.block_index) ?? numericValue(value.paragraph_index),
      object_type: firstText(value.type, value.kind, value.block_type, value.content_type, value.role, value.node_type),
      confidence,
      needs_review: needsReview,
      rule_guess: ruleGuess,
      reason,
      text: summarizeStructureText(value),
      evidence: compactEvidence(value)
    });
  }

  for (const [key, child] of Object.entries(value)) {
    if (key === "raw_xml" || key === "xml") continue;
    if (Array.isArray(child) || isRecord(child)) {
      collectReviewItems(child, source, `${path}.${key}`, items);
    }
  }
}

function dedupeReviewItems(items: StructureReviewItem[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.source}:${item.path}:${item.text ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function compactEvidence(value: Record<string, unknown>) {
  const evidence: Record<string, unknown> = {};
  for (const key of [
    "id",
    "index",
    "block_index",
    "paragraph_index",
    "type",
    "kind",
    "block_type",
    "content_type",
    "role",
    "node_type",
    "confidence",
    "needs_review",
    "rule_guess",
    "review_reason",
    "chapter_id",
    "parent_id",
    "heading_level"
  ]) {
    if (value[key] !== undefined) evidence[key] = value[key];
  }
  const text = summarizeStructureText(value);
  if (text) evidence.text = text;
  return evidence;
}

function summarizeStructureText(value: Record<string, unknown>) {
  const text = firstText(value.text, value.normalized_text, value.title, value.caption, value.heading, value.name);
  if (!text) return "";
  return text.length > 160 ? `${text.slice(0, 157)}...` : text;
}

function formatStructureHeading(node: PaperStructureNode) {
  const label = node.label.trim();
  const title = node.title.trim();
  if (!label && !title) return "未命名分隔点";
  if (!title || title === label) return label || title;
  if (normalizeHeadingText(title) === normalizeHeadingText(label)) return label;
  return `${label} ${title}`;
}

function normalizeHeadingText(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function displayRoleLabel(role: string) {
  const labels: Record<string, string> = {
    cover: "封面",
    originality_commitment: "独创性承诺",
    copyright_authorization: "版权使用授权书",
    abstract_zh: "中文摘要",
    abstract_en: "英文摘要",
    toc: "目录",
    references: "参考文献",
    acknowledgements: "致谢",
    appendix: "附录"
  };
  return labels[role] ?? role;
}

function fullStructureText(value: Record<string, unknown>) {
  return firstText(value.text, value.normalized_text, value.title, value.caption, value.heading, value.name);
}

function isTocLikeContent(item: PaperContentItem) {
  const role = String(item.role ?? "").toLowerCase();
  const kind = String(item.kind ?? "").toLowerCase();
  const evidence = firstText(item.raw.evidence).toLowerCase();
  return role === "toc" || role === "toc_entries" || kind === "toc" || evidence.includes("region_hint=toc");
}

function tocLinesFromContentItem(item: PaperContentItem) {
  if (!isTocLikeContent(item)) return [];
  const explicitLines = item.paragraphTexts.length > 1 ? item.paragraphTexts : [];
  const sourceLines = explicitLines.length ? explicitLines : splitCompressedTocText(item.text || fullStructureText(item.raw));
  return sourceLines.map((line) => normalizeTocLine(line)).filter(Boolean);
}

function splitCompressedTocText(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.includes("\n")) return trimmed.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const normalized = trimmed.replace(/\s+/g, " ");
  return insertTocSectionBreaks(normalized
    .replace(/^(目\s*录|目录)\s*/, "$1\n")
    .replace(/(?=第[一二三四五六七八九十\d]+章\s*)/g, "\n")
    .replace(/(?=参考文献|致谢|附录)/g, "\n"))
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function insertTocSectionBreaks(text: string) {
  let output = "";
  for (let index = 0; index < text.length; index += 1) {
    const previous = text[index - 1] ?? "";
    const current = text[index];
    const rest = text.slice(index);
    const isSectionStart = /^[1-9](?:\.\d+){1,3}\s+/.test(rest);
    if (isSectionStart && previous !== "." && output && !output.endsWith("\n")) {
      output += "\n";
    }
    output += current;
  }
  return output;
}

function normalizeTocLine(line: string) {
  return line.replace(/^目\s*录$/, "目录").trim();
}

function isTocTitleLine(line: string) {
  return /^目\s*录$|^目录$/.test(line.trim());
}

function paragraphTextsFromContentItem(value: Record<string, unknown>) {
  const paragraphTexts = arrayValue(value.paragraph_texts)
    .map((line) => (typeof line === "string" ? line.trim() : ""))
    .filter(Boolean);
  if (paragraphTexts.length) return paragraphTexts;
  const text = fullStructureText(value);
  if (!text.includes("\n")) return [];
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

type PaperListBlock = {
  ordered: boolean;
  items: string[];
};

function listBlockFromContentItem(item: PaperContentItem): PaperListBlock | null {
  const lines = listCandidateLines(item);
  if (lines.length < 2) return null;
  const explicitKind = firstText(item.raw.body_list_group_kind).toLowerCase();
  const explicitList =
    item.raw.is_list_group === true ||
    explicitKind.includes("list") ||
    arrayValue(item.raw.list_levels).length > 0 ||
    arrayValue(item.raw.list_num_ids).length > 0;
  const markerCount = lines.filter((line) => listMarkerKind(line)).length;
  if (!explicitList && markerCount < 2) return null;
  const ordered = explicitKind.includes("ordered") || lines.filter((line) => listMarkerKind(line) === "ordered").length >= markerCount;
  return {
    ordered,
    items: lines.map(stripListMarker).filter(Boolean)
  };
}

function listCandidateLines(item: PaperContentItem) {
  if (item.paragraphTexts.length > 1) return item.paragraphTexts;
  const text = item.text || fullStructureText(item.raw);
  if (!text) return [];
  const newlineLines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (newlineLines.length > 1) return newlineLines;
  return [];
}

function listMarkerKind(line: string): "ordered" | "unordered" | "" {
  if (/^\s*(?:\d+|[A-Za-z]|[一二三四五六七八九十]+)[.)、]\s+/.test(line)) return "ordered";
  if (/^\s*[（(]\s*(?:\d+|[A-Za-z]|[一二三四五六七八九十]+)\s*[）)]\s*/.test(line)) return "ordered";
  if (/^\s*[①②③④⑤⑥⑦⑧⑨⑩]\s*/.test(line)) return "ordered";
  if (/^\s*(?:[-*+]|[•·])\s+/.test(line)) return "unordered";
  return "";
}

function stripListMarker(line: string) {
  return line
    .replace(/^\s*(?:\d+|[A-Za-z]|[一二三四五六七八九十]+)[.)、]\s+/, "")
    .replace(/^\s*[（(]\s*(?:\d+|[A-Za-z]|[一二三四五六七八九十]+)\s*[）)]\s*/, "")
    .replace(/^\s*[①②③④⑤⑥⑦⑧⑨⑩]\s*/, "")
    .replace(/^\s*(?:[-*+]|[•·])\s+/, "")
    .trim();
}

function tableRowsFromContentItem(item: PaperContentItem): string[][] {
  const cells = arrayValue(item.raw.source_cells).filter(isRecord);
  if (!cells.length && item.kind !== "table" && item.role !== "cover_info_table") return [];
  if (!cells.length) return textToTableRows(item.text || "");
  const rowNumbers = cells.map((cell) => numericValue(cell.row) ?? 0);
  const colNumbers = cells.map((cell) => numericValue(cell.col) ?? 0);
  const minRow = Math.min(...rowNumbers);
  const minCol = Math.min(...colNumbers);
  const rowCount = Math.max(...rowNumbers) - minRow + 1;
  const colCount = Math.max(...colNumbers) - minCol + 1;
  const rows = Array.from({ length: rowCount }, () => Array.from({ length: colCount }, () => ""));
  for (const cell of cells) {
    const row = (numericValue(cell.row) ?? minRow) - minRow;
    const col = (numericValue(cell.col) ?? minCol) - minCol;
    rows[row][col] = firstText(cell.text, cell.normalized_text);
  }
  return rows.filter((row) => row.some((cell) => cell.trim()));
}

function textToTableRows(text: string): string[][] {
  const parts = text.split("|").map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return [];
  const width = parts.length % 5 === 0 ? 5 : parts.length % 4 === 0 ? 4 : Math.min(parts.length, 4);
  const rows: string[][] = [];
  for (let index = 0; index < parts.length; index += width) {
    rows.push(parts.slice(index, index + width));
  }
  return rows;
}

function isFigureLikeContent(item: PaperContentItem) {
  const kind = String(item.kind ?? "").toLowerCase();
  const role = String(item.role ?? "").toLowerCase();
  return kind.includes("image") || kind.includes("figure") || role.includes("figure") || role.includes("caption");
}

function isSignatureLikeContent(item: PaperContentItem) {
  const text = String(item.text ?? "");
  const kind = String(item.kind ?? "").toLowerCase();
  const role = String(item.role ?? "").toLowerCase();
  const hasSignatureLabel = /签\s*名|签字|签署/.test(text);
  return (
    hasSignatureLabel &&
    (role.includes("signature") || kind.includes("signature") || text.includes("作者") || text.includes("指导教师"))
  );
}

function signatureSlots(item: PaperContentItem) {
  const text = item.text || "";
  const slots: string[] = [];
  if (text.includes("作者")) slots.push("作者签名");
  if (text.includes("学生")) slots.push("学生签名");
  if (text.includes("指导教师")) slots.push("指导教师签名");
  if (!slots.length) slots.push("签名");
  return slots;
}

function firstText(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function numericValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function extractRuleRows(report: RuleReportPayload | null) {
  const rows: Array<Record<string, unknown>> = [];
  for (const studentReport of report?.reports ?? []) {
    const student = studentReport.student;
    for (const result of (studentReport.rule_results as Array<Record<string, unknown>> | undefined) ?? []) {
      const status = String(result.status ?? "");
      if (status === "passed" || status.startsWith("not_applicable")) continue;
      rows.push({
        student,
        rule_id: result.rule_id,
        status: result.status,
        category: result.category,
        level: result.level
      });
    }
  }
  return rows;
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
