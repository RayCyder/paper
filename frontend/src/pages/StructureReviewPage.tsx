import { JsonPreview, LoadingButton, Metric } from "../components/common";
import { canAiReviewStructureItem } from "../lib/structure";
import type { StructureAiReviewPayload, StructureDecision, StructureReviewItem } from "../types/workflow";

export function StructureReviewPage({
  item,
  review,
  decision,
  onBack,
  onRunReview,
  onSaveDecision,
  loadingActions
}: {
  item: StructureReviewItem | null;
  review?: StructureAiReviewPayload;
  decision?: StructureDecision;
  onBack: () => void;
  onRunReview: () => void;
  onSaveDecision: (status: StructureDecision["review_status"], notes?: string) => void;
  loadingActions: Record<string, boolean>;
}) {
  if (!item) {
    return (
      <div className="panel structureReviewPage">
        <div className="panelHeader">
          <div>
            <h2>单条复核</h2>
            <p className="panelLead">请先从论文内容旁选择一个复核对象。</p>
          </div>
          <button type="button" onClick={onBack}>返回结构页</button>
        </div>
      </div>
    );
  }

  const suggestion = review?.suggestion;
  const findings = suggestion?.content_segment_findings ?? [];
  const actionableFindings = findings.filter(hasActionableFinding);
  const adoptedNotes = suggestion
    ? `采用 AI 复核结果：${suggestion.verdict ?? "-"}；${suggestion.reason ?? ""}`.trim()
    : "人工接受该结构项。";
  const revisionNotes = suggestion
    ? `根据 AI 复核标记为需修改：${suggestion.reason ?? ""}`.trim()
    : "该结构项需要退修或补充规则。";
  const canRunReview = canAiReviewStructureItem(item);

  return (
    <div className="structureReviewOverlay">
      <section className="structureReviewModal" role="dialog" aria-modal="true" aria-label="AI 单条复核">
        <header className="structureReviewModalHeader">
          <div>
            <span className="modalEyebrow">AI 单条复核</span>
            <h2>{item.text || item.review_id}</h2>
            <p>{item.source} / {item.path}</p>
          </div>
          <div className="actions">
            <button type="button" onClick={onBack}>关闭</button>
            <LoadingButton
              type="button"
              onClick={onRunReview}
              loading={loadingActions[`structure.aiReview.${item.review_id}`]}
              disabled={!canRunReview || loadingActions[`structure.aiReview.${item.review_id}`]}
              loadingLabel="复核中"
            >
              运行AI复核
            </LoadingButton>
          </div>
        </header>

        <div className="structureReviewModalBody">
          <aside className="structureReviewSide">
            <Metric label="对象类型" value={item.object_type ?? "-"} />
            <Metric label="块号" value={item.index ?? "-"} />
            <Metric label="AI状态" value={review?.status ?? "未复核"} />
            <Metric label="用户确认" value={decision?.review_status ?? "未保存"} />
          </aside>

          <main className="structureReviewMain">
            <section className="reviewVerdictPanel">
              <div className="reviewVerdictHeader">
                <div>
                  <span>AI 建议</span>
                  <strong>{suggestion?.verdict ?? "尚未复核"}</strong>
                </div>
                <div>
                  <span>置信度</span>
                  <strong>{suggestion?.confidence ?? "-"}</strong>
                </div>
                <div>
                  <span>Provider</span>
                  <strong>{suggestion?.selected_provider ?? "-"}</strong>
                </div>
              </div>
              <p>
                {suggestion?.reason ||
                  (canRunReview
                    ? "点击“运行AI复核”后，在这里查看段落边界、标题层级、列表层级、图题/表题和对象归属建议。"
                    : "当前对象类型不支持 AI 单条复核，请从正文标题、表格或图片旁进入复核。")}
              </p>
            </section>

            {findings.length > 0 && (
              <section className="reviewFindingPanel" aria-label="结构分段复核发现">
                <div className="sectionHeader">
                  <h3>结构分段发现</h3>
                  <span className="issueMeta">
                    {actionableFindings.length > 0
                      ? `${actionableFindings.length} 条结构疑点，${findings.length} 个分段已检查`
                      : `AI 返回 ${findings.length} 个分段，但未给出结构疑点`}
                  </span>
                </div>
                {actionableFindings.length > 0 ? (
                  <div className="segmentFindingList compact">
                    {actionableFindings.map((finding, index) => (
                      <div key={`${finding.segment_id ?? index}`}>
                        <strong>{String(finding.segment_id ?? `segment-${index + 1}`)}</strong>
                        <p>{findingText(finding)}</p>
                        <span>{String(finding.severity ?? finding.issue_type ?? finding.suggested_action ?? "需确认")}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="emptyPreview">没有可展开的结构疑点。请以 AI 建议正文为主进行确认。</div>
                )}
              </section>
            )}

            <details className="reviewAdvancedPanel">
              <summary>高级信息</summary>
              <div className="metrics compactMetrics">
                <Metric label="分段数" value={findings.length} />
                <Metric label="可处理发现" value={actionableFindings.length} />
                <Metric label="保存后" value="返回结构页后统一提交" />
              </div>
              <JsonPreview value={{ item, review, decision }} />
            </details>
          </main>
        </div>

        <footer className="structureReviewModalFooter">
          <span>AI 只给建议，保存后仍需提交结构确认并复跑规则。</span>
          <div className="actions">
            <button type="button" className="selectedAction" onClick={() => onSaveDecision(reviewStatusFromSuggestion(suggestion), adoptedNotes)}>
              采用AI结果
            </button>
            <button type="button" onClick={() => onSaveDecision("needs_revision", revisionNotes)}>
              标记为需修改
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}

function reviewStatusFromSuggestion(suggestion: StructureAiReviewPayload["suggestion"]): StructureDecision["review_status"] {
  return suggestion?.verdict === "keep_current" ? "accepted" : "needs_revision";
}

function hasActionableFinding(finding: Record<string, unknown>) {
  return Boolean(finding.issue || finding.reason || finding.description || finding.evidence_text || finding.suggested_action);
}

function findingText(finding: Record<string, unknown>) {
  return String(finding.issue ?? finding.reason ?? finding.description ?? finding.evidence_text ?? "需要人工复核");
}
