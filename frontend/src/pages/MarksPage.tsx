import { useEffect, useState } from "react";
import type { UserMarkCreateRequest } from "../api/client";
import { CandidateList } from "../components/marks/CandidateList";
import {
  MergeAcceptanceSummary,
  MergePackageSummary,
  PromotionPlanSummary,
  SkippedIssuesList
} from "../components/marks/CandidateFlowSummaries";
import { Metric } from "../components/common";
import type {
  CandidateDraftExportPayload,
  CandidateDraftReplayPayload,
  CandidateMergeAcceptancePayload,
  CandidateMergePackagePayload,
  CandidatePatchPreviewPayload,
  CandidatePromotionPlanPayload,
  CandidateReviewPackagePayload,
  UserMarkCandidatesPayload,
  UserMarkDraft
} from "../types/workflow";

type MarkPageMode = "submit" | "governance";

export function MarksPage({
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
  const [mode, setMode] = useState<MarkPageMode>("submit");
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
        <div>
          <h2>主动标记</h2>
          <p className="panelLead">
            {mode === "submit"
              ? "提交规则未覆盖的问题，生成候选规则和候选修复。"
              : "维护候选入库链路，执行回放、patch、晋级和验收门。"}
          </p>
        </div>
        <div className="actions">
          <button type="button" onClick={onReload} disabled={!canCreate}>刷新</button>
        </div>
      </div>
      <div className="modeSwitch" role="tablist" aria-label="主动标记工作模式">
        <button
          type="button"
          className={mode === "submit" ? "active" : ""}
          onClick={() => setMode("submit")}
          role="tab"
          aria-selected={mode === "submit"}
        >
          提交问题
        </button>
        <button
          type="button"
          className={mode === "governance" ? "active" : ""}
          onClick={() => setMode("governance")}
          role="tab"
          aria-selected={mode === "governance"}
        >
          规则治理
        </button>
      </div>

      {mode === "submit" && (
        <>
          <div className="metrics compactMetrics">
            <Metric label="标记" value={summary.source_mark_count} />
            <Metric label="规则候选" value={summary.rule_candidate_count} />
            <Metric label="修复候选" value={summary.fix_candidate_count} />
            <Metric label="状态" value={candidates?.candidates.store ? "ready" : "-"} />
          </div>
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
        </>
      )}

      {mode === "governance" && (
        <>
          <div className="actions governanceActions">
            <button type="button" onClick={onExportDrafts} disabled={!canCreate}>导出草案库</button>
            <button type="button" onClick={onReplayDrafts} disabled={!canCreate || !draftExport}>样本回放</button>
            <button type="button" onClick={onPreviewPatches} disabled={!canCreate || !draftReplay}>patch 预览</button>
            <button type="button" onClick={onExportReviewPackage} disabled={!canCreate || !patchPreview}>导出审阅包</button>
            <button type="button" onClick={onPlanPromotion} disabled={!canCreate || !reviewPackage}>晋级计划</button>
            <button type="button" onClick={onBuildMergePackage} disabled={!canCreate || !promotionPlan}>合并包</button>
            <button type="button" onClick={onGateMergeAcceptance} disabled={!canCreate || !mergePackage}>验收门</button>
          </div>
          <div className="metrics">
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
        </>
      )}
    </div>
  );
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
