import { JsonPreview, LoadingButton, Metric } from "../components/common";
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
  const adoptedNotes = suggestion
    ? `采用 AI 复核结果：${suggestion.verdict ?? "-"}；${suggestion.reason ?? ""}`.trim()
    : "人工接受该结构项。";
  const revisionNotes = suggestion
    ? `根据 AI 复核标记为需修改：${suggestion.reason ?? ""}`.trim()
    : "该结构项需要退修或补充规则。";

  return (
    <div className="panel structureReviewPage">
      <div className="panelHeader">
        <div>
          <h2>单条复核</h2>
          <p className="panelLead">围绕论文内容中的一个标题、正文范围、表格或图片运行 AI 复核；结果由用户确认后才写入结构确认。</p>
        </div>
        <div className="actions">
          <button type="button" onClick={onBack}>返回结构页</button>
          <LoadingButton
            type="button"
            onClick={onRunReview}
            loading={loadingActions[`structure.aiReview.${item.review_id}`]}
            loadingLabel="复核中"
          >
            运行AI复核
          </LoadingButton>
        </div>
      </div>

      <section className="catalogBoundary">
        <div>
          <span>复核对象</span>
          <strong>{item.text || item.review_id}</strong>
        </div>
        <div>
          <span>来源</span>
          <strong>{item.source} / {item.path}</strong>
        </div>
        <div>
          <span>保存后</span>
          <strong>只保存用户确认结果，后续仍需提交结构确认并复跑规则。</strong>
        </div>
      </section>

      <section className="subpanel">
        <div className="metrics compactMetrics">
          <Metric label="对象类型" value={item.object_type ?? "-"} />
          <Metric label="块号" value={item.index ?? "-"} />
          <Metric label="AI状态" value={review?.status ?? "未复核"} />
          <Metric label="用户确认" value={decision?.review_status ?? "未保存"} />
        </div>
      </section>

      <section className="subpanel structureReviewSuggestion">
        <div className="sectionHeader">
          <h3>AI 复核结果</h3>
          <span className="issueMeta">AI 只给建议；是否采用由用户确认。</span>
        </div>
        {suggestion ? (
          <>
            <div className="metrics compactMetrics">
              <Metric label="结论" value={suggestion.verdict ?? "-"} />
              <Metric label="置信度" value={suggestion.confidence ?? "-"} />
              <Metric label="Provider" value={suggestion.selected_provider ?? "-"} />
              <Metric label="分段发现" value={findings.length} />
            </div>
            <p>{suggestion.reason || "AI 未返回说明。"}</p>
          </>
        ) : (
          <div className="emptyPreview">尚未运行 AI 复核。</div>
        )}
      </section>

      {findings.length > 0 && (
        <section className="subpanel contentSegmentFindings" aria-label="正文分段复核发现">
          <div className="sectionHeader">
            <h3>正文分段复核发现</h3>
            <span className="issueMeta">针对当前正文范围逐段输出。</span>
          </div>
          <div className="segmentFindingList">
            {findings.map((finding, index) => (
              <div key={`${finding.segment_id ?? index}`}>
                <strong>{String(finding.segment_id ?? `segment-${index + 1}`)}</strong>
                <p>{String(finding.issue ?? finding.reason ?? finding.description ?? "需要人工复核")}</p>
                {Boolean(finding.severity) && <span>{String(finding.severity)}</span>}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="subpanel structureReviewActions">
        <div className="sectionHeader">
          <h3>用户确认</h3>
          <span className="issueMeta">保存后返回结构页，统一提交结构确认。</span>
        </div>
        <div className="actions">
          <button type="button" className="selectedAction" onClick={() => onSaveDecision(reviewStatusFromSuggestion(suggestion), adoptedNotes)}>
            采用AI结果
          </button>
          <button type="button" onClick={() => onSaveDecision("needs_revision", revisionNotes)}>
            标记为需修改
          </button>
        </div>
      </section>

      <details className="rawStructure">
        <summary>复核原始数据</summary>
        <JsonPreview value={{ item, review, decision }} />
      </details>
    </div>
  );
}

function reviewStatusFromSuggestion(suggestion: StructureAiReviewPayload["suggestion"]): StructureDecision["review_status"] {
  return suggestion?.verdict === "keep_current" ? "accepted" : "needs_revision";
}
