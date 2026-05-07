import { useEffect, useState } from "react";
import type { UserMarkCreateRequest } from "../api/client";
import { CandidateList } from "../components/marks/CandidateList";
import {
  MergeAcceptanceSummary,
  MergePackageSummary,
  PromotionPlanSummary,
  SkippedIssuesList
} from "../components/marks/CandidateFlowSummaries";
import { LoadingButton, Metric } from "../components/common";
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
type GovernanceStatus = "completed" | "current" | "blocked" | "pending";
type GovernanceStep = {
  id: string;
  label: string;
  actionLabel: string;
  dependency: string;
  artifact: string;
  completed: boolean;
  available: boolean;
  actionId: string;
  onRun: () => void;
};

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
  onGateMergeAcceptance,
  loadingActions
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
  loadingActions: Record<string, boolean>;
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
  const supplementPackages = store.supplement_packages ?? [];
  const supplementSummary = store.supplement_summary ?? candidates?.candidates.summary ?? {};
  const latestSupplementPackage = supplementPackages[supplementPackages.length - 1];
  const governanceSteps = buildGovernanceSteps({
    canCreate,
    draftExport,
    draftReplay,
    patchPreview,
    reviewPackage,
    promotionPlan,
    mergePackage,
    mergeAcceptance,
    onExportDrafts,
    onReplayDrafts,
    onPreviewPatches,
    onExportReviewPackage,
    onPlanPromotion,
    onBuildMergePackage,
    onGateMergeAcceptance
  });
  const currentGovernanceStep =
    governanceSteps.find((step) => !step.completed && step.available) ??
    governanceSteps.find((step) => !step.completed) ??
    governanceSteps[governanceSteps.length - 1];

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
          <LoadingButton
            type="button"
            onClick={onReload}
            disabled={!canCreate}
            loading={loadingActions["marks.reload"]}
            loadingLabel="刷新中"
          >
            刷新
          </LoadingButton>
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
            <Metric label="增补包" value={summary.supplement_package_count} />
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
            <LoadingButton
              type="submit"
              disabled={!canCreate || !description.trim()}
              loading={loadingActions["marks.create"]}
              loadingLabel="生成中"
            >
              生成候选
            </LoadingButton>
          </form>
          <SupplementPackagePanel summary={supplementSummary} latestPackage={latestSupplementPackage} />
          <div className="split">
            <CandidateList
              title="规则候选"
              candidateType="rule"
              items={ruleCandidates}
              fields={["proposed_rule_id", "rule_type", "classification_reason", "fix_strategy", "review_status"]}
              onReview={onReview}
              loadingActions={loadingActions}
            />
            <CandidateList
              title="修复候选"
              candidateType="fix"
              items={fixCandidates}
              fields={["fix_strategy", "risk", "classification_reason", "post_checks", "review_status"]}
              onReview={onReview}
              loadingActions={loadingActions}
            />
          </div>
        </>
      )}

      {mode === "governance" && (
        <>
          <section className="governanceFlow" aria-label="规则治理阶段条">
            <div className="governanceCurrent">
              <span>当前治理阶段</span>
              <strong>{currentGovernanceStep.label}</strong>
              <p>下一步：{currentGovernanceStep.actionLabel}</p>
              <p>依赖：{currentGovernanceStep.dependency}</p>
              <p>产物：{currentGovernanceStep.artifact}</p>
              <LoadingButton
                type="button"
                onClick={currentGovernanceStep.onRun}
                disabled={!currentGovernanceStep.available || currentGovernanceStep.completed}
                loading={loadingActions[currentGovernanceStep.actionId]}
                loadingLabel="执行中"
              >
                {currentGovernanceStep.completed ? "治理链路已完成" : currentGovernanceStep.actionLabel}
              </LoadingButton>
            </div>
            <ol className="governanceSteps">
              {governanceSteps.map((step, index) => {
                const status = governanceStepStatus(step, currentGovernanceStep);
                return (
                  <li key={step.id} className={status}>
                    <span>{index + 1}</span>
                    <div>
                      <strong>{step.label}</strong>
                      <p>{step.dependency}</p>
                      <em>{statusLabel(status)}</em>
                    </div>
                    <LoadingButton
                      type="button"
                      onClick={step.onRun}
                      disabled={!step.available}
                      loading={loadingActions[step.actionId]}
                      loadingLabel="执行中"
                    >
                      {step.actionLabel}
                    </LoadingButton>
                  </li>
                );
              })}
            </ol>
          </section>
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

function SupplementPackagePanel({
  summary,
  latestPackage
}: {
  summary: Record<string, unknown>;
  latestPackage?: Record<string, unknown>;
}) {
  const classification = objectField(latestPackage?.classification);
  const repair = objectField(latestPackage?.repair);
  const issue = objectField(latestPackage?.issue);
  return (
    <section className="supplementPackagePanel">
      <div className="sectionTitleRow">
        <div>
          <h3>增补解析结果</h3>
          <p>展示引擎对用户标记的规则类型、证据要求和修复策略判定。</p>
        </div>
      </div>
      <div className="supplementSummaryGrid">
        <CountMap title="规则类型分布" counts={objectField(summary.rule_type_counts)} />
        <CountMap title="修复策略分布" counts={objectField(summary.fix_strategy_counts)} />
        <CountMap title="风险分布" counts={objectField(summary.risk_counts)} />
      </div>
      {latestPackage ? (
        <div className="supplementPackageCard">
          <div>
            <span>最新标记</span>
            <strong>{stringField(issue.description) || stringField(issue.issue_type) || stringField(latestPackage.package_id)}</strong>
          </div>
          <dl>
            <div>
              <dt>规则类型</dt>
              <dd>{stringField(classification.rule_type)}</dd>
            </div>
            <div>
              <dt>判定理由</dt>
              <dd>{stringField(classification.reason)}</dd>
            </div>
            <div>
              <dt>修复策略</dt>
              <dd>{stringField(repair.fix_strategy)}</dd>
            </div>
            <div>
              <dt>需要证据</dt>
              <dd>{listField(classification.required_evidence)}</dd>
            </div>
            <div>
              <dt>后置检查</dt>
              <dd>{listField(repair.post_checks)}</dd>
            </div>
            <div>
              <dt>下一步</dt>
              <dd>{listField(latestPackage.governance_next_steps)}</dd>
            </div>
          </dl>
        </div>
      ) : (
        <p className="emptyState">提交标记后生成增补解析结果。</p>
      )}
    </section>
  );
}

function CountMap({ title, counts }: { title: string; counts: Record<string, unknown> }) {
  const entries = Object.entries(counts);
  return (
    <div className="supplementCountMap">
      <span>{title}</span>
      {entries.length > 0 ? (
        entries.map(([key, value]) => (
          <strong key={key}>
            {key}：{String(value)}
          </strong>
        ))
      ) : (
        <strong>-</strong>
      )}
    </div>
  );
}

function objectField(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function stringField(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function listField(value: unknown): string {
  if (Array.isArray(value)) return value.map((item) => String(item)).join("、");
  return stringField(value);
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

function buildGovernanceSteps({
  canCreate,
  draftExport,
  draftReplay,
  patchPreview,
  reviewPackage,
  promotionPlan,
  mergePackage,
  mergeAcceptance,
  onExportDrafts,
  onReplayDrafts,
  onPreviewPatches,
  onExportReviewPackage,
  onPlanPromotion,
  onBuildMergePackage,
  onGateMergeAcceptance
}: {
  canCreate: boolean;
  draftExport: CandidateDraftExportPayload | null;
  draftReplay: CandidateDraftReplayPayload | null;
  patchPreview: CandidatePatchPreviewPayload | null;
  reviewPackage: CandidateReviewPackagePayload | null;
  promotionPlan: CandidatePromotionPlanPayload | null;
  mergePackage: CandidateMergePackagePayload | null;
  mergeAcceptance: CandidateMergeAcceptancePayload | null;
  onExportDrafts: () => void;
  onReplayDrafts: () => void;
  onPreviewPatches: () => void;
  onExportReviewPackage: () => void;
  onPlanPromotion: () => void;
  onBuildMergePackage: () => void;
  onGateMergeAcceptance: () => void;
}): GovernanceStep[] {
  return [
    {
      id: "export",
      label: "导出草案库",
      actionLabel: "导出草案库",
      dependency: "已提交用户标记并生成候选",
      artifact: "规则草案与修复草案",
      completed: Boolean(draftExport),
      available: canCreate,
      actionId: "marks.exportDrafts",
      onRun: onExportDrafts
    },
    {
      id: "replay",
      label: "样本回放",
      actionLabel: "样本回放",
      dependency: "需要先导出草案库",
      artifact: "回放结果和可生成 patch 清单",
      completed: Boolean(draftReplay),
      available: canCreate && Boolean(draftExport),
      actionId: "marks.replayDrafts",
      onRun: onReplayDrafts
    },
    {
      id: "patch",
      label: "patch 预览",
      actionLabel: "patch 预览",
      dependency: "需要样本回放通过",
      artifact: "规则与修复定义 patch 预览",
      completed: Boolean(patchPreview),
      available: canCreate && Boolean(draftReplay),
      actionId: "marks.previewPatches",
      onRun: onPreviewPatches
    },
    {
      id: "review",
      label: "导出审阅包",
      actionLabel: "导出审阅包",
      dependency: "需要 patch 预览可审阅",
      artifact: "人工审阅包",
      completed: Boolean(reviewPackage),
      available: canCreate && Boolean(patchPreview),
      actionId: "marks.exportReviewPackage",
      onRun: onExportReviewPackage
    },
    {
      id: "promotion",
      label: "晋级计划",
      actionLabel: "晋级计划",
      dependency: "需要审阅包完成",
      artifact: "候选晋级计划",
      completed: Boolean(promotionPlan),
      available: canCreate && Boolean(reviewPackage),
      actionId: "marks.planPromotion",
      onRun: onPlanPromotion
    },
    {
      id: "merge",
      label: "合并包",
      actionLabel: "合并包",
      dependency: "需要晋级计划允许合并",
      artifact: "待入库合并包",
      completed: Boolean(mergePackage),
      available: canCreate && Boolean(promotionPlan),
      actionId: "marks.buildMergePackage",
      onRun: onBuildMergePackage
    },
    {
      id: "acceptance",
      label: "验收门",
      actionLabel: "验收门",
      dependency: "需要合并包完成",
      artifact: "候选入库验收结果",
      completed: Boolean(mergeAcceptance),
      available: canCreate && Boolean(mergePackage),
      actionId: "marks.gateMerge",
      onRun: onGateMergeAcceptance
    }
  ];
}

function governanceStepStatus(step: GovernanceStep, currentStep: GovernanceStep): GovernanceStatus {
  if (step.completed) return "completed";
  if (step.id === currentStep.id && step.available) return "current";
  if (!step.available) return "blocked";
  return "pending";
}

function statusLabel(status: GovernanceStatus): string {
  if (status === "completed") return "已完成";
  if (status === "current") return "当前可执行";
  if (status === "blocked") return "等待前置产物";
  return "待处理";
}
