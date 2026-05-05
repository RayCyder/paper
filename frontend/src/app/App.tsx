import { useMemo, useState } from "react";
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
} from "../api/client";
import { JsonPreview } from "../components/common";
import { buildStructureDecision } from "../lib/structure";
import { FixesPage } from "../pages/FixesPage";
import { MarksPage } from "../pages/MarksPage";
import { RulesPage } from "../pages/RulesPage";
import { StructurePage } from "../pages/StructurePage";
import { UploadPage } from "../pages/UploadPage";
import type {
  AiEvidenceAuditPayload,
  AiRuleReadinessPayload,
  CandidateDraftExportPayload,
  CandidateDraftReplayPayload,
  CandidateMergeAcceptancePayload,
  CandidateMergePackagePayload,
  CandidatePatchPreviewPayload,
  CandidatePromotionPlanPayload,
  CandidateReviewPackagePayload,
  DocumentRecord,
  FixPreviewPayload,
  FixQueuePayload,
  RepairRerunPayload,
  RuleReportPayload,
  SessionState,
  Stage,
  StructureApplicationPayload,
  StructureConfirmationPayload,
  StructureDecision,
  StructurePayload,
  StructureRevisionMarksPayload,
  StructureReviewItem,
  UserMarkCandidatesPayload,
  UserMarkDraft
} from "../types/workflow";

const stages: Array<{ id: Stage; label: string }> = [
  { id: "upload", label: "上传" },
  { id: "structure", label: "结构" },
  { id: "rules", label: "规则" },
  { id: "fixes", label: "修复" },
  { id: "marks", label: "标记" },
  { id: "generate", label: "生成" }
];

export default function App() {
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
        {stage === "upload" && <UploadPage onUpload={upload} busy={busy} documentRecord={documentRecord} />}
        {stage === "structure" && (
          <StructurePage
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
          <RulesPage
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
          <FixesPage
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
          <MarksPage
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
