import { JsonPreview, LoadingButton } from "../components/common";
import type { StructurePreviewLine } from "../components/structure/StructureContentPreview";
import { canAiReviewStructureItem, isResolvedStructureAiReview } from "../lib/structure";
import { providerTokenUsageLabel } from "../lib/tokenUsage";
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
  onSaveDecision: (status: StructureDecision["review_status"], notes?: string, applyAiSuggestion?: boolean) => void;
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
  const structureCompare = suggestion?.structure_tree_compare;
  const reviewKind = String(suggestion?.review_kind || "");
  const isHolisticReview = reviewKind.includes("holistic");
  const isNavigationReview = reviewKind.includes("chapter_navigation_review") || reviewKind.includes("chaptermap_v2_structure_review");
  const hasSupportedReview = supportsTreeFirstReview(review);
  const overlayPreview = overlayReviewPreview(item);
  const compareAction = deriveStructureCompareAction(structureCompare, suggestion);
  const headerTitle = displayReviewTitle(item);
  const headerMeta = reviewHeaderMeta(item, reviewKind, structureCompare);
  const adoptedNotes = suggestion
    ? `采用 AI 复核结果：${suggestion.verdict ?? "-"}；${suggestion.reason ?? ""}`.trim()
    : "人工接受该结构项。";
  const keepOriginalNotes = suggestion
    ? `忽略 AI 建议并保留原解析：${suggestion.reason ?? ""}`.trim()
    : "保留当前结构解析。";
  const isOverlayReview = Boolean(overlayPreview);
  const canRunReview = !isOverlayReview && canAiReviewStructureItem(item);
  const canApplyAiSuggestion = hasActionableSuggestion(suggestion);

  return (
    <div className="structureReviewOverlay">
      <section className="structureReviewModal" role="dialog" aria-modal="true" aria-label="结构复核">
        <header className="structureReviewModalHeader">
          <div>
            <span className="modalEyebrow">{reviewTypeLabel(reviewKind)}</span>
            <h2>{headerTitle}</h2>
            <p>{headerMeta}</p>
          </div>
          <div className="actions">
            <button type="button" onClick={onBack}>关闭</button>
            {!isOverlayReview ? (
              <LoadingButton
                type="button"
                onClick={onRunReview}
                loading={loadingActions[`structure.aiReview.${item.review_id}`]}
                disabled={!canRunReview || loadingActions[`structure.aiReview.${item.review_id}`]}
                loadingLabel="复核中"
              >
                运行AI复核
              </LoadingButton>
            ) : null}
          </div>
        </header>

        <div className="structureReviewModalBody">
          <main className="structureReviewMain">
            {isHolisticReview ? (
              <HolisticReviewPreview
                review={review}
                item={item}
                decision={decision}
                onSaveDecision={onSaveDecision}
                keepOriginalNotes={keepOriginalNotes}
              />
            ) : isNavigationReview ? (
              <NavigationReviewWorkspace
                review={review}
                item={item}
                decision={decision}
                onSaveDecision={onSaveDecision}
                canApplyAiSuggestion={canApplyAiSuggestion}
                adoptedNotes={adoptedNotes}
                keepOriginalNotes={keepOriginalNotes}
              />
            ) : overlayPreview ? (
              <OverlayReviewPreview
                item={item}
                overlay={overlayPreview}
                decision={decision}
                onSaveDecision={onSaveDecision}
                canApplyAiSuggestion={overlayPreview.canApplyCandidate}
                adoptedNotes={adoptedNotes}
                keepOriginalNotes={keepOriginalNotes}
              />
            ) : review && isResolvedStructureAiReview(review) ? (
              <ReviewResolvedNotice item={item} review={review} />
            ) : review && !hasSupportedReview ? (
              <ReviewRerunNotice
                item={item}
                review={review}
                onRunReview={onRunReview}
                loading={loadingActions[`structure.aiReview.${item.review_id}`]}
              />
            ) : (
              <ReviewContentPreview
                item={item}
                review={review}
                decision={decision}
                onSaveDecision={onSaveDecision}
                canApplyAiSuggestion={canApplyAiSuggestion}
                adoptedNotes={adoptedNotes}
                keepOriginalNotes={keepOriginalNotes}
              />
            )}

            <details className="reviewAdvancedPanel">
              <summary>高级信息</summary>
              <ReviewAdvancedInfo item={item} review={review} decision={decision} />
            </details>
          </main>
        </div>

        <footer className="structureReviewModalFooter">
          <span>接受当前候选后会提交后端应用，成功后刷新结构并继续后续检查。</span>
        </footer>
      </section>
    </div>
  );
}

function OverlayReviewPreview({
  item,
  overlay,
  decision,
  onSaveDecision,
  canApplyAiSuggestion,
  adoptedNotes,
  keepOriginalNotes,
}: {
  item: StructureReviewItem;
  overlay: ReturnType<typeof overlayReviewPreview>;
  decision?: StructureDecision;
  onSaveDecision: (status: StructureDecision["review_status"], notes?: string, applyAiSuggestion?: boolean) => void;
  canApplyAiSuggestion: boolean;
  adoptedNotes: string;
  keepOriginalNotes: string;
}) {
  if (!overlay) return null;
  return (
    <section className="reviewFindingPanel structureProposalPanel reviewContentPreview" aria-label="结构树复核内容预览">
      <div className="sectionHeader">
        <h3>局部子结构复核</h3>
        <span className="issueMeta">{overlay.headerMeta}</span>
      </div>
      <div className="structureCompareSummaryStrip" aria-label="局部子结构摘要">
        <div>
          <span>推荐候选</span>
          <strong>{overlay.preferredLabel}</strong>
        </div>
        <div>
          <span>一致性</span>
          <strong>{overlay.consensusLabel}</strong>
        </div>
      </div>
      {overlay.reviewNotes.length > 0 || overlay.diffLines.length > 0 ? (
        <div className="structureCompareWarning">
          <strong>{overlay.headerMeta}</strong>
          {overlay.reviewNotes.map((note, index) => (
            <span key={`note:${index}`}>{note}</span>
          ))}
          {overlay.diffLines.map((line, index) => (
            <span key={`diff:${index}`}>{line}</span>
          ))}
        </div>
      ) : null}
      <AiTextSuggestionPanel
        title="AI 文字提示"
        lines={[
          { meta: "复核结论", text: overlay.headerMeta },
          ...overlay.reviewNotes.map((note, index) => ({ meta: `补充说明 ${index + 1}`, text: note })),
          ...overlay.diffLines.map((line, index) => ({ meta: `差异摘要 ${index + 1}`, text: line })),
        ]}
        emptyText="AI 未返回可展示的文字提示。"
      />
      <ContentStructureDiffCards
        title={overlay.candidateTitle}
        cards={structurePreviewCards(overlay.candidateLines)}
        emptyText="当前没有可展示的候选子结构。"
      />
      {overlay.secondaryLines.length > 0 ? (
        <div className="reviewAdvancedStack">
          <details>
            <summary>{overlay.secondaryTitle}</summary>
            <div className="structureIssueSummaryBody">
              {overlay.secondaryLines.map((line) => (
                <div key={`${line.meta}:${line.text}`} className="structureIssueSummaryLine">
                  <strong>{line.meta}</strong>
                  <span>{line.text}</span>
                </div>
              ))}
            </div>
          </details>
        </div>
      ) : null}
      <StructureReviewDecisionBar
        decision={decision}
        canApplyAiSuggestion={canApplyAiSuggestion}
        onSaveDecision={onSaveDecision}
        adoptedNotes={adoptedNotes}
        keepOriginalNotes={keepOriginalNotes}
      />
    </section>
  );
}

function NavigationReviewWorkspace({
  review,
  item,
  decision,
  onSaveDecision,
  canApplyAiSuggestion,
  adoptedNotes,
  keepOriginalNotes,
}: {
  review?: StructureAiReviewPayload;
  item: StructureReviewItem;
  decision?: StructureDecision;
  onSaveDecision: (status: StructureDecision["review_status"], notes?: string, applyAiSuggestion?: boolean) => void;
  canApplyAiSuggestion: boolean;
  adoptedNotes: string;
  keepOriginalNotes: string;
}) {
  return (
    <NavigationReviewPreview
      review={review}
      item={item}
      decision={decision}
      onSaveDecision={onSaveDecision}
      canApplyAiSuggestion={canApplyAiSuggestion}
      adoptedNotes={adoptedNotes}
      keepOriginalNotes={keepOriginalNotes}
    />
  );
}

function ReviewAdvancedInfo({
  item,
  review,
  decision
}: {
  item: StructureReviewItem;
  review?: StructureAiReviewPayload;
  decision?: StructureDecision;
}) {
  return (
    <div className="reviewAdvancedStack">
      <details>
        <summary>当前复核对象 item</summary>
        <JsonPreview value={item} />
      </details>
      <details>
        <summary>AI 输出 suggestion</summary>
        <JsonPreview value={review?.suggestion ?? {}} />
      </details>
      <details>
        <summary>AI 输入 task</summary>
        <JsonPreview value={review?.task ?? {}} />
      </details>
      <details>
        <summary>用户决策 decision</summary>
        <JsonPreview value={decision ?? {}} />
      </details>
    </div>
  );
}

function hasActionableSuggestion(suggestion: StructureAiReviewPayload["suggestion"] | undefined) {
  if (!suggestion || suggestion.status === "ai_unavailable") return false;
  if (String(suggestion.review_kind || "").includes("holistic")) return false;
  if (!supportsTreeFirstSuggestion(suggestion)) return false;
  return (
    String(suggestion.structure_tree_compare?.status || "") === "changed" ||
    (suggestion.block_role_updates ?? []).length > 0 ||
    (suggestion.caption_bindings ?? []).length > 0 ||
    String(suggestion.verdict ?? "") === "suggest_change"
  );
}

function overlayReviewPreview(item: StructureReviewItem) {
  const evidence = recordValue(item.evidence);
  if (firstNonEmptyText(evidence?.source) !== "paper_structure_tree.review_overlay") return null;
  const reviewKind = firstNonEmptyText(evidence?.review_kind);
  const compare = recordValue(evidence?.structure_tree_compare);
  const currentTree = readCompareTree(evidence?.current_subtree) ?? readCompareTree(recordValue(compare?.before)?.structure_tree);
  const ruleTree = readCompareTree(evidence?.rule_subtree);
  const aiTree = readCompareTree(evidence?.ai_subtree) ?? readCompareTree(recordValue(compare?.after)?.structure_tree);
  const preferredCandidate = firstNonEmptyText(evidence?.preferred_candidate).toLowerCase();
  const consensus = recordValue(evidence?.consensus);
  const candidateTree = preferredCandidate === "rule" ? ruleTree : aiTree ?? ruleTree;
  const secondaryTree = preferredCandidate === "rule" ? aiTree : ruleTree;
  const candidateTitle = preferredCandidate === "rule" ? "规则候选结构" : aiTree ? "AI 候选结构" : "候选结构";
  const secondaryTitle = preferredCandidate === "rule" ? "AI 结构" : "规则结构";
  const changedPaths = changedTreePathsFromDiffs(compare?.diffs);
  const reviewNotes = Array.isArray(evidence?.review_notes)
    ? evidence.review_notes.map(formatUnknownValue).filter(Boolean)
    : [];
  const headerMeta = overlayReviewHeaderText(consensus, preferredCandidate, firstNonEmptyText(item.reason));
  return {
    currentLines: summarizeOverlayTree(currentTree, "当前结构"),
    candidateLines: summarizeOverlayTree(candidateTree, candidateTitle, { changedPaths }),
    secondaryLines: summarizeOverlayTree(secondaryTree, secondaryTitle),
    reviewNotes,
    diffLines: summarizeCompareDiffs(compare?.diffs),
    candidateTitle,
    secondaryTitle,
    preferredLabel: overlayCandidateLabel(preferredCandidate),
    consensusLabel: overlayReviewConsensusLabel(consensus),
    headerMeta,
    canApplyCandidate: reviewKind === "chapter" && Boolean(candidateTree),
  };
}

function overlayReviewHeaderText(
  consensus: Record<string, unknown> | undefined,
  preferredCandidate: string,
  fallback: string
) {
  const currentVsAi = overlayCompareStatus(consensus?.current_vs_ai);
  const currentVsRule = overlayCompareStatus(consensus?.current_vs_regex);
  const ruleVsAi = overlayCompareStatus(consensus?.regex_vs_ai);
  const category = overlayClassificationLabel(consensus);
  if (currentVsAi === "changed" && currentVsRule === "same") {
    return `当前结构与规则候选一致，但 AI 候选提出${category}调整。请核对后决定是否采用 AI 候选。`;
  }
  if (currentVsRule === "changed" && currentVsAi === "same") {
    return `当前结构与 AI 候选一致，但规则候选提出${category}调整。请核对后决定是否采用规则候选。`;
  }
  if (currentVsAi === "changed" && currentVsRule === "changed" && ruleVsAi === "same") {
    return `规则候选与 AI 候选一致，均提出${category}调整。请核对后决定是否采用候选结构。`;
  }
  return fallback || `当前结构与候选局部子结构存在${category}差异。`;
}

function overlayReviewConsensusLabel(consensus: Record<string, unknown> | undefined) {
  const currentVsAi = overlayCompareStatus(consensus?.current_vs_ai);
  const currentVsRule = overlayCompareStatus(consensus?.current_vs_regex);
  const pattern = firstNonEmptyText(consensus?.agreement_pattern);
  if (currentVsAi === "changed" && currentVsRule === "same") return "AI 候选与当前结构不同";
  if (currentVsRule === "changed" && currentVsAi === "same") return "规则候选与当前结构不同";
  if (pattern === "regex_matches_ai") return "规则与 AI 候选一致";
  if (pattern === "all_same") return "三方一致";
  return "待人工确认";
}

function overlayCandidateLabel(candidate: string) {
  if (candidate === "ai") return "AI 候选结构";
  if (candidate === "rule") return "规则候选结构";
  return "待确认";
}

function overlayCompareStatus(value: unknown) {
  const record = recordValue(value);
  return firstNonEmptyText(record?.status, value).toLowerCase();
}

function overlayClassificationLabel(consensus: Record<string, unknown> | undefined) {
  const classification = recordValue(consensus?.regex_only_diff_classification);
  const category = firstNonEmptyText(classification?.category);
  if (category === "media_object_or_caption_structure") return "图/表/题注结构";
  if (category === "unnumbered_ai_list_item") return "无编号列表结构";
  if (category === "source_refs_or_anchor_shape") return "来源定位";
  if (category === "structure_role_or_shape") return "结构角色";
  if (category === "reference_or_back_matter_structure") return "参考文献或后置章节结构";
  if (category === "chapter_scope_or_owner") return "章节归属";
  return "局部结构";
}

function deriveStructureCompareAction(
  comparePayload: StructureAiReviewPayload["suggestion"] extends infer T
    ? T extends { structure_tree_compare?: infer U }
      ? U
      : undefined
    : undefined,
  suggestion?: StructureAiReviewPayload["suggestion"]
) {
  const compareStatus = String(comparePayload?.status || "unknown").trim();
  const verdict = String(suggestion?.verdict || comparePayload?.status || "").trim();
  const compareMode = String(comparePayload?.compare_mode || "unknown").trim();
  const risk = String(comparePayload?.risk || "unknown").trim();

  if (compareStatus === "same") {
    return {
      action: "建议保留当前结构",
      label: "结构一致：建议忽略复核差异"
    };
  }
  if (compareStatus === "changed") {
    if (verdict === "suggest_change") {
      return {
        action: "建议采用 AI 建议并提交结构决策，再继续规则检查",
        label: `结构变化：${compareMode} / 风险 ${risk}`
      };
    }
    return {
      action: "有结构变化：建议核对差异后决定是否采用",
      label: `结构变化（${compareMode}）`
    };
  }
  if (compareStatus === "source_scope_mismatch") {
    return {
      action: "当前旧树与 AI 树对应的正文范围不一致，请先修正复核范围，再决定是否采用",
      label: "正文范围不一致：不可直接对比"
    };
  }
  if (compareStatus === "blocked") {
    return {
      action: "当前对比被阻断，请先检查输入范围与证据后重试",
      label: "对比被阻断：需人工确认"
    };
  }
  return {
    action: "先运行 AI 复核以生成结构对比建议",
    label: "待生成结构对比"
  };
}

function ReviewContentPreview({
  item,
  review,
  decision,
  onSaveDecision,
  canApplyAiSuggestion,
  adoptedNotes,
  keepOriginalNotes,
}: {
  item: StructureReviewItem;
  review?: StructureAiReviewPayload;
  decision?: StructureDecision;
  onSaveDecision: (status: StructureDecision["review_status"], notes?: string, applyAiSuggestion?: boolean) => void;
  canApplyAiSuggestion: boolean;
  adoptedNotes: string;
  keepOriginalNotes: string;
}) {
  const suggestion = review?.suggestion;
  const compare = suggestion?.structure_tree_compare;
  const compareAction = deriveStructureCompareAction(compare, suggestion);
  const structureDiffPreview = contentStructureDiffPreviewLines(compare, item);
  const diffSummaryLines = summarizeContentCompareDiffs(compare?.diffs).slice(0, 5);
  const diffCards = contentStructureDiffCards(compare, structureDiffPreview, item);
  return (
    <section className="reviewFindingPanel structureProposalPanel reviewContentPreview" aria-label="AI 复核内容预览">
      <div className="sectionHeader">
        <h3>正文结构复核</h3>
        <span className="issueMeta">{compareAction.label}</span>
      </div>
      <AiTextSuggestionPanel
        title="AI 文字提示"
        lines={aiSuggestionTextLines(review, item, [
          { meta: "处理建议", text: compareAction.action },
          ...diffSummaryLines.map((line) => ({ meta: line.title, text: line.detail })),
        ])}
        emptyText="AI 尚未返回可展示的文字提示。"
      />
      <ContentStructureDiffCards
        cards={diffCards}
        emptyText="AI 结构没有可展示的正文片段。"
      />
      <StructureReviewDecisionBar
        decision={decision}
        canApplyAiSuggestion={canApplyAiSuggestion}
        onSaveDecision={onSaveDecision}
        adoptedNotes={adoptedNotes}
        keepOriginalNotes={keepOriginalNotes}
      />
    </section>
  );
}

function ReviewResolvedNotice({
  item,
  review,
}: {
  item: StructureReviewItem;
  review: StructureAiReviewPayload;
}) {
  const suggestion = review.suggestion;
  const suggestionRecord = recordValue(suggestion) ?? {};
  const regexCompare = recordValue(suggestionRecord.regex_structure_tree_compare);
  const sharedSource = recordValue(regexCompare?.shared_source_content);
  const sharedText = typeof sharedSource?.source_markdown === "string" ? sharedSource.source_markdown.trim() : "";
  const sourceLines = sharedText
    ? [{
      meta: `共享 Markdown 正文 · blocks ${formatBlockRange(sharedSource?.block_range)}`,
      text: sharedText,
    }]
    : detailCurrentParagraphs(item);
  return (
    <section className="reviewFindingPanel structureProposalPanel reviewContentPreview" aria-label="已通过结构复核">
      <div className="sectionHeader">
        <h3>正文结构复核</h3>
        <span className="issueMeta">结构一致：无需人工复核</span>
      </div>
      <p>
        当前 AI 复核结果为 {String(suggestionRecord.result || suggestion?.verdict || "no_change")}，
        未要求人工确认。该记录不属于旧版协议错误，也不需要重新运行单条复核。
      </p>
      <AiTextSuggestionPanel
        title="AI 文字提示"
        lines={[
          {
            meta: "AI 结论",
            text: String(suggestion?.reason || "当前结构与规则识别结果一致，保留当前结构。"),
          },
          ...sourceLines.slice(0, 2).map((line) => ({ meta: line.meta, text: line.text })),
        ]}
        emptyText="AI 未返回可展示的文字提示。"
      />
    </section>
  );
}

function ReviewRerunNotice({
  item,
  review,
  onRunReview,
  loading,
}: {
  item: StructureReviewItem;
  review?: StructureAiReviewPayload;
  onRunReview: () => void;
  loading: boolean;
}) {
  return (
    <section className="reviewFindingPanel structureProposalPanel" aria-label="旧版结构复核产物提示">
      <div className="sectionHeader">
        <h3>需要重新运行结构复核</h3>
        <span className="issueMeta">当前 session 仍是旧版结构复核产物</span>
      </div>
      <p>
        这个右侧弹窗现在只支持新的 tree-first 结构复核协议。当前记录缺少共享正文和前后结构树对比信息，
        不再继续兼容旧版展示。请重新运行一次 AI 结构复核，再查看差异。
      </p>
      <UnsupportedReviewEvidencePreview item={item} review={review} />
      <div className="actions">
        <LoadingButton
          type="button"
          onClick={onRunReview}
          loading={loading}
          disabled={loading}
          loadingLabel="复核中"
        >
          重新运行AI复核
        </LoadingButton>
      </div>
    </section>
  );
}

function UnsupportedReviewEvidencePreview({
  item,
  review,
}: {
  item: StructureReviewItem;
  review?: StructureAiReviewPayload;
}) {
  return (
    <div className="reviewAdvancedStack">
      <div className="structureCompareWarning">
        <strong>当前复核还没有稳定结构 diff。</strong>
        <span>这里直接展示原始任务和建议，避免详情页为空；可据此判断是否需要重新运行单条 AI 复核。</span>
      </div>
      <details open>
        <summary>原始复核对象</summary>
        <JsonPreview value={item} />
      </details>
      <details open>
        <summary>原始 AI 建议</summary>
        <JsonPreview value={review?.suggestion ?? {}} />
      </details>
      <details>
        <summary>原始 AI 输入</summary>
        <JsonPreview value={review?.task ?? {}} />
      </details>
    </div>
  );
}

function HolisticReviewPreview({
  review,
  item,
  decision,
  onSaveDecision,
  keepOriginalNotes,
}: {
  review?: StructureAiReviewPayload;
  item: StructureReviewItem;
  decision?: StructureDecision;
  onSaveDecision: (status: StructureDecision["review_status"], notes?: string, applyAiSuggestion?: boolean) => void;
  keepOriginalNotes: string;
}) {
  const suggestion = review?.suggestion;
  const modification = recordValue(recordValue(suggestion)?.holistic_modification);
  const compare = suggestion?.structure_tree_compare;
  const baselineLines = sharedBaselineParagraphs(compare, "结构基线", item.path);
  const structureDiffPreview = structureComparePreviewLines(compare, baselineLines, item, {
    beforeTitle: "当前本地结构",
    afterTitle: "AI 候选结构",
  });
  const diffLines = summarizeCompareDiffs(compare?.diffs);
  if (!modification) {
    return (
      <section className="reviewFindingPanel structureProposalPanel reviewContentPreview" aria-label="整体结构复核阻断详情">
        <div className="sectionHeader">
          <h3>整体结构复核被阻断</h3>
          <span className="issueMeta">AI 返回未形成可拆分的结构修改</span>
        </div>
        <div className="structureCompareWarning">
          <strong>{firstNonEmptyText(suggestion?.reason, item.reason) || "AI 整体结构复核结果未通过结构化校验。"}</strong>
          <span>目标 ID：{item.path || item.review_id}</span>
          <span>复核 ID：{item.review_id}</span>
          <span>处理：可查看高级信息中的 AI 输入/输出，必要时重新运行整体结构复核。</span>
        </div>
        <AiTextSuggestionPanel
          title="AI 文字提示"
          lines={[
            ...holisticBlockedAiLines(review, item),
            ...holisticTaskParagraphSummary(review, item).slice(0, 2),
          ]}
          emptyText="AI 没有返回可展示的文字提示。"
        />
        <StructureReviewDecisionBar
          decision={decision}
          canApplyAiSuggestion={false}
          onSaveDecision={onSaveDecision}
          adoptedNotes=""
          keepOriginalNotes={keepOriginalNotes}
        />
      </section>
    );
  }
  const afterRole = firstNonEmptyText(modification?.new_role) || "待确认";
  const afterTitle = firstNonEmptyText(modification?.new_title) || firstNonEmptyText(item.text) || "-";
  const aiLines: StructurePreviewLine[] = [
    {
      meta: `${afterRole}${modification?.new_level !== undefined && modification?.new_level !== null ? ` · level ${String(modification.new_level)}` : ""}`,
      text: afterTitle,
    },
  ];
  return (
    <section className="reviewFindingPanel structureProposalPanel reviewContentPreview" aria-label="整体结构复核修改建议">
      <div className="sectionHeader">
        <h3>整体结构复核建议</h3>
        <span className="issueMeta">一次整体 AI 复核拆分出的单条修改</span>
      </div>
      <div className="structureCompareWarning">
        <strong>{firstNonEmptyText(suggestion?.reason) || "AI 建议人工确认该自然段结构角色。"}</strong>
        <span>目标 ID：{firstNonEmptyText(modification?.target_id) || item.review_id}</span>
        <span>自然段 ID：{firstNonEmptyText(modification?.paragraph_id) || "-"}</span>
        <span>操作：{firstNonEmptyText(modification?.operation) || "-"}</span>
      </div>
      <AiTextSuggestionPanel
        title="AI 文字提示"
        lines={[
          { meta: "AI 建议结构角色", text: aiLines.map((line) => `${line.meta}：${line.text}`).join("；") },
          ...diffLines.map((line, index) => ({ meta: `结构差异 ${index + 1}`, text: line })),
          ...detailCurrentParagraphs(item).slice(0, 2),
        ]}
        emptyText="AI 没有返回可展示的文字提示。"
      />
      {diffLines.length > 0 ? (
        <div className="structureCompareWarning">
          <strong>AI 结果与本地结构存在差异。</strong>
          {diffLines.map((line, index) => (
            <span key={`holistic-diff:${index}`}>{line}</span>
          ))}
        </div>
      ) : null}
      <ContentStructureDiffCards
        title={structureDiffPreview.originalTitle}
        cards={structurePreviewCards(structureDiffPreview.originalLines)}
        emptyText="当前没有可展示的本地结构。"
      />
      <ContentStructureDiffCards
        title={structureDiffPreview.aiTitle}
        cards={structurePreviewCards(structureDiffPreview.aiLines)}
        emptyText="AI 没有返回可展示的结构结果。"
      />
      <StructureReviewDecisionBar
        decision={decision}
        canApplyAiSuggestion={false}
        onSaveDecision={onSaveDecision}
        adoptedNotes=""
        keepOriginalNotes={keepOriginalNotes}
      />
    </section>
  );
}

function holisticTaskParagraphSummary(review: StructureAiReviewPayload | undefined, item: StructureReviewItem): StructurePreviewLine[] {
  const task = recordValue(review?.task);
  const sourceParagraphs = Array.isArray(task?.source_paragraphs)
    ? task.source_paragraphs.filter((value): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value)))
    : [];
  const sample = sourceParagraphs
    .map((paragraph) => firstNonEmptyText(paragraph.text))
    .filter(Boolean)
    .slice(0, 3);
  if (sample.length === 0) {
    return detailCurrentParagraphs(item);
  }
  return [
    {
      meta: `整体输入 · ${sourceParagraphs.length} 个自然段`,
      text: sample.join(" / "),
    },
  ];
}

function holisticBlockedAiLines(review: StructureAiReviewPayload | undefined, item: StructureReviewItem): StructurePreviewLine[] {
  const suggestion = review?.suggestion;
  const providerResults = Array.isArray(suggestion?.provider_results) ? suggestion.provider_results : [];
  const providerText = providerResults
    .map((provider) => {
      const record = recordValue(provider) ?? {};
      const name = firstNonEmptyText(record.provider) || "provider";
      const ok = record.ok === true ? "已返回" : "未返回";
      const tokenUsage = providerTokenUsageLabel(record);
      return [`${name} ${ok}`, tokenUsage].filter(Boolean).join(" · ");
    })
    .join("；");
  return [
    {
      meta: "阻断原因",
      text: firstNonEmptyText(suggestion?.reason, item.reason) || "AI 返回未通过结构化校验。",
    },
    {
      meta: "AI 提供方",
      text: providerText || "没有可展示的 provider 摘要。",
    },
  ];
}

function aiSuggestionTextLines(
  review: StructureAiReviewPayload | undefined,
  item: StructureReviewItem,
  extraLines: StructurePreviewLine[] = []
): StructurePreviewLine[] {
  const suggestion = review?.suggestion;
  const suggestionRecord = recordValue(suggestion) ?? {};
  const notes = Array.isArray(suggestionRecord.review_notes)
    ? suggestionRecord.review_notes.map(formatUnknownValue).filter(Boolean)
    : [];
  const findings = Array.isArray(suggestionRecord.content_segment_findings)
    ? suggestionRecord.content_segment_findings.map(formatUnknownValue).filter(Boolean)
    : [];
  return [
    {
      meta: "AI 结论",
      text: firstNonEmptyText(suggestion?.reason, item.reason) || "AI 未返回结论文本。",
    },
    ...notes.slice(0, 3).map((text, index) => ({ meta: `AI 说明 ${index + 1}`, text })),
    ...findings.slice(0, 3).map((text, index) => ({ meta: `结构发现 ${index + 1}`, text })),
    ...extraLines,
  ];
}

function NavigationReviewPreview({
  review,
  item,
  decision,
  onSaveDecision,
  canApplyAiSuggestion,
  adoptedNotes,
  keepOriginalNotes,
}: {
  review?: StructureAiReviewPayload;
  item: StructureReviewItem;
  decision?: StructureDecision;
  onSaveDecision: (status: StructureDecision["review_status"], notes?: string, applyAiSuggestion?: boolean) => void;
  canApplyAiSuggestion: boolean;
  adoptedNotes: string;
  keepOriginalNotes: string;
}) {
  const task = review?.task;
  const suggestion = review?.suggestion;
  const compare = suggestion?.structure_tree_compare;
  const compareStatus = String(compare?.status || "");
  const scopeMismatch = compareStatus === "source_scope_mismatch";
  const isFullTreeCompare = String(compare?.compare_mode || "") === "chaptermap_v2_full_tree"
    || Boolean(recordValue(compare?.summary)?.full_tree_candidate);
  const compareAction = deriveStructureCompareAction(compare, suggestion);
  const baselineLines = sharedBaselineParagraphs(compare, "结构基线", item.path);
  const structureDiffPreview = structureComparePreviewLines(compare, baselineLines, item, {
    beforeTitle: isFullTreeCompare ? "原完整结构" : "原结构",
    afterTitle: isFullTreeCompare ? "AI 完整候选结构" : "AI 候选结构",
  });
  const aiLines = structureDiffPreview.aiLines.length > 0
    ? structureDiffPreview.aiLines
    : navigationCompareParagraphs(compare);
  return (
    <section className="reviewFindingPanel structureProposalPanel reviewContentPreview" aria-label="章节导航复核预览">
      <div className="sectionHeader">
        <h3>章节结构复核</h3>
        <span className="issueMeta">{compareAction.label}</span>
      </div>
      {scopeMismatch ? (
        <ScopeMismatchNotice compare={compare} />
      ) : null}
      <AiTextSuggestionPanel
        title="AI 文字提示"
        lines={aiSuggestionTextLines(review, item, [
          { meta: "处理建议", text: compareAction.action },
          { meta: "复核范围", text: isFullTreeCompare ? "完整 chaptermap 候选结构" : "局部章节候选结构" },
          ...navigationCompareParagraphs(compare).slice(0, 3),
        ])}
        emptyText="AI 没有返回可展示的文字提示。"
      />
      <ContentStructureDiffCards
        title={structureDiffPreview.aiTitle}
        cards={structurePreviewCards(aiLines)}
        emptyText="AI 没有返回可展示的结构结果。"
      />
      <StructureReviewDecisionBar
        decision={decision}
        canApplyAiSuggestion={canApplyAiSuggestion}
        onSaveDecision={onSaveDecision}
        adoptedNotes={adoptedNotes}
        keepOriginalNotes={keepOriginalNotes}
      />
    </section>
  );
}

function ScopeMismatchNotice({
  compare,
}: {
  compare:
    | NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"]
    | undefined;
}) {
  const scope = recordValue(recordValue(compare)?.scope);
  const sharedRange = formatDetailRange(scope?.source_block_range)
    || formatDetailRange(compare?.shared_source_content?.block_range)
    || "-";
  const currentRange = formatDetailRange(scope?.current_tree_block_range)
    || formatDetailRange(compare?.before?.block_range)
    || "-";
  const aiRange = formatDetailRange(scope?.ai_tree_block_range)
    || formatDetailRange(compare?.after?.block_range)
    || "-";
  return (
    <div className="structureCompareWarning">
      <strong>正文范围不一致，不能直接合并 chaptermap。</strong>
      <span>AI 输入范围：{sharedRange}</span>
      <span>当前树范围：{currentRange}</span>
      <span>AI 候选范围：{aiRange}</span>
      <span>处理方式：保留当前解析，或重新按正确范围运行复核；只有范围一致后才允许生成/应用 chaptermap 合并。</span>
    </div>
  );
}

function AiTextSuggestionPanel({
  title,
  lines,
  emptyText,
}: {
  title: string;
  lines: StructurePreviewLine[];
  emptyText: string;
}) {
  const displayLines = lines.filter((line) => String(line.text || "").trim());
  return (
    <div className="aiTextSuggestionPanel" aria-label={title}>
      <strong>{title}</strong>
      {displayLines.length > 0 ? (
        <div className="structureIssueDiffFacts">
          {displayLines.map((line, index) => (
            <div key={`${title}:${line.meta}:${index}`} className="structureIssueFact">
              <strong>{line.meta}</strong>
              <span>{line.text}</span>
            </div>
          ))}
        </div>
      ) : (
        <p>{emptyText}</p>
      )}
    </div>
  );
}

type ContentStructureDiffCard = StructurePreviewLine & {
  changed: boolean;
};

function ContentStructureDiffCards({
  title = "AI 结构",
  cards,
  emptyText,
}: {
  title?: string;
  cards: ContentStructureDiffCard[];
  emptyText: string;
}) {
  return (
    <div className="contentStructureDiffCards" aria-label="AI 结构变化高亮">
      <div className="structureDiffPaperHeader">{title}</div>
      <div className="contentStructureDiffCardList">
        {cards.length > 0 ? cards.map((card, index) => (
          <article
            key={`${card.meta}:${index}`}
            className={`contentStructureDiffCard${card.changed ? " changed" : ""}`}
          >
            <span className="paperBlockMeta">{card.meta}</span>
            <p>{card.text}</p>
          </article>
        )) : (
          <article className="contentStructureDiffCard empty">
            <span className="paperBlockMeta">—</span>
            <p>{emptyText}</p>
          </article>
        )}
      </div>
    </div>
  );
}

function StructureReviewDecisionBar({
  decision,
  canApplyAiSuggestion,
  onSaveDecision,
  adoptedNotes,
  keepOriginalNotes,
}: {
  decision?: StructureDecision;
  canApplyAiSuggestion: boolean;
  onSaveDecision: (status: StructureDecision["review_status"], notes?: string, applyAiSuggestion?: boolean) => void;
  adoptedNotes: string;
  keepOriginalNotes: string;
}) {
  const current = decision?.review_status ?? "pending";
  return (
    <div className="structureReviewDecisionBar">
      <span>{canApplyAiSuggestion ? "看完当前证据后，直接在这里决定采用 AI 结构或保留原结构。" : "当前候选结构不可直接应用；可以保留原结构。"}</span>
      <div className="actions">
        {canApplyAiSuggestion ? (
          <button
            type="button"
            className={current === "accepted" ? "selectedAction" : ""}
            onClick={() => onSaveDecision("accepted", adoptedNotes, true)}
          >
            采用 AI 结构
          </button>
        ) : null}
        <button
          type="button"
          className={!canApplyAiSuggestion || current === "accepted" ? "selectedAction" : ""}
          onClick={() => onSaveDecision("accepted", keepOriginalNotes, false)}
        >
          保留原结构
        </button>
      </div>
    </div>
  );
}

function StructureCompareSummary({
  compare,
}: {
  compare:
    | NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"]
    | undefined;
}) {
  const beforeTree = readCompareTree(compare?.before?.structure_tree);
  const afterTree = readCompareTree(compare?.after?.structure_tree);
  if (!beforeTree && !afterTree) return null;
  return (
    <div className="structureCompareSummaryStrip" aria-label="结构摘要">
      <div>
        <span>当前结构</span>
        <strong>{compareTreeSummary(beforeTree)}</strong>
      </div>
      <div>
        <span>AI 结构</span>
        <strong>{compareTreeSummary(afterTree)}</strong>
      </div>
    </div>
  );
}

function originalReviewText(item: StructureReviewItem) {
  const originalLines = item.evidence?.selected_original_lines;
  if (Array.isArray(originalLines) && originalLines.length > 0) return originalLines.map(formatUnknownValue).join("\n");
  const paragraphs = item.evidence?.selected_paragraph_texts;
  if (Array.isArray(paragraphs) && paragraphs.length > 0) return paragraphs.map(formatUnknownValue).join("\n");
  const selectedText = item.evidence?.selected_text;
  if (typeof selectedText === "string" && selectedText) return selectedText;
  return item.text ?? "";
}

function displayReviewTitle(item: StructureReviewItem) {
  return item.text?.trim() || item.review_id;
}

function reviewTypeLabel(reviewKind: string) {
  if (reviewKind.includes("chapter_navigation_review") || reviewKind.includes("chaptermap_v2_structure_review")) {
    return "章节结构复核";
  }
  if (reviewKind) {
    return "正文结构复核";
  }
  return "结构复核";
}

function reviewHeaderMeta(
  item: StructureReviewItem,
  reviewKind: string,
  compare:
    | NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"]
    | undefined
) {
  const targetType = item.object_type || (reviewKind.includes("chapter_navigation_review") ? "section" : "structure");
  const blockRange = formatDetailRange(compare?.shared_source_content?.block_range)
    || formatEvidenceRange(item.evidence)
    || "-";
  return `${targetType} · blocks ${blockRange}`;
}

function summarizeOverlayTree(
  tree: Record<string, unknown> | undefined,
  fallbackLabel: string,
  options: { changedPaths?: Set<string> } = {}
): ContentStructureDiffCard[] {
  if (!tree) return [];
  return flattenOverlayTree(tree, fallbackLabel, 0, [], options);
}

function flattenOverlayTree(
  tree: Record<string, unknown>,
  fallbackLabel: string,
  depth: number,
  path: number[],
  options: { changedPaths?: Set<string> }
): ContentStructureDiffCard[] {
  const label = [firstNonEmptyText(tree.number), truncateStructureTreeText(structureTreeText(tree.title, tree.heading, tree.name, tree.text_hint))].filter(Boolean).join(" ").trim() || fallbackLabel;
  const role = firstNonEmptyText(tree.type, tree.role, tree.kind) || "node";
  const blockRange = formatDetailRange(tree.block_range ?? recordValue(tree.range)?.block_range ?? [tree.start_block, tree.end_block]);
  const meta = `${"#".repeat(Math.min(depth + 1, 4))} ${label}`.trim();
  const pathKey = path.join(".");
  const line: ContentStructureDiffCard = {
    meta: blockRange ? `${meta} [${blockRange}]` : meta,
    text: role,
    changed: Boolean(pathKey && options.changedPaths?.has(pathKey)),
  };
  const content = recordValue(tree.content);
  const rawChildren = Array.isArray(tree.children)
    ? tree.children
    : Array.isArray(content?.children)
      ? content.children
      : [];
  const children = rawChildren.filter(
    (value): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value))
  );
  return [line, ...children.flatMap((child, index) => flattenOverlayTree(child, "子节点", depth + 1, [...path, index], options))];
}

function summarizeCompareDiffs(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object" && !Array.isArray(item)))
    .slice(0, 8)
    .map((item) => {
      const field = firstNonEmptyText(item.field, item.changed_fields) || "差异";
      const path = firstNonEmptyText(item.path, item.blocks);
      const before = firstNonEmptyText(item.before);
      const after = firstNonEmptyText(item.after);
      return [path, field, before || after ? `${before || "-"} -> ${after || "-"}` : ""].filter(Boolean).join(" · ");
    })
    .filter(Boolean);
}

function summarizeContentCompareDiffs(value: unknown): Array<{ title: string; detail: string }> {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object" && !Array.isArray(item)))
    .slice(0, 8)
    .map((item, index) => {
      if (String(item.type || "") === "source_scope_mismatch") {
        return {
          title: "正文范围不一致",
          detail: `共享正文 ${formatBlockRange(item.source_block_range)}；当前树 ${formatBlockRange(item.current_tree_block_range)}；AI 树 ${formatBlockRange(item.ai_tree_block_range)}`,
        };
      }
      const field = firstNonEmptyText(item.field, item.changed_fields) || "结构差异";
      const path = firstNonEmptyText(item.path, item.blocks);
      const before = diffValueSummary(item.before);
      const after = diffValueSummary(item.after);
      return {
        title: path ? `差异 ${index + 1} · ${path}` : `差异 ${index + 1}`,
        detail: [field, before || after ? `${before || "-"} -> ${after || "-"}` : ""].filter(Boolean).join("："),
      };
    });
}

function diffValueSummary(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    const compact: string[] = value.map((item) => diffValueSummary(item)).filter(Boolean);
    return compact.length > 0 ? compact.join(", ") : "";
  }
  const record = recordValue(value);
  if (!record) return "";
  const type = firstNonEmptyText(record.type, record.role, record.kind);
  const text = truncateStructureTreeText(structureTreeText(record.text_hint, record.text, record.title, record.heading));
  const range = formatBlockRange(record.block_range) !== "-"
    ? formatBlockRange(record.block_range)
    : formatDetailRange([record.start, record.end]);
  return [type, range, text].filter(Boolean).join(" · ");
}

function changedAiLineIndexesFromDiffs(value: unknown): Set<number> {
  const indexes = new Set<number>();
  if (!Array.isArray(value)) return indexes;
  value.forEach((item) => {
    const record = recordValue(item);
    const path = firstNonEmptyText(record?.path);
    const matched = /\.children\[(\d+)\]/.exec(path);
    if (matched) indexes.add(Number(matched[1]));
  });
  return indexes;
}

function changedTreePathsFromDiffs(value: unknown): Set<string> {
  const paths = new Set<string>();
  if (!Array.isArray(value)) return paths;
  value.forEach((item) => {
    const record = recordValue(item);
    const path = firstNonEmptyText(record?.path, record?.field);
    const indexes: string[] = [];
    const matcher = /\.children\[(\d+)\]|\$\.children\[(\d+)\]|children\[(\d+)\]/g;
    let matched: RegExpExecArray | null;
    while ((matched = matcher.exec(path))) {
      indexes.push(matched[1] ?? matched[2] ?? matched[3]);
    }
    if (indexes.length > 0) paths.add(indexes.join("."));
  });
  return paths;
}

function changedBlockIndexesFromDiffs(value: unknown): Set<number> {
  const blocks = new Set<number>();
  collectChangedBlockIndexes(value, blocks);
  return blocks;
}

function collectChangedBlockIndexes(value: unknown, blocks: Set<number>) {
  if (Array.isArray(value)) {
    value.forEach((item) => collectChangedBlockIndexes(item, blocks));
    return;
  }
  const record = recordValue(value);
  if (!record) return;
  const directCandidates = [
    record.block_index,
    record.block,
    record.block_start,
    record.block_end,
  ];
  directCandidates.forEach((candidate) => {
    const parsed = numericValue(candidate);
    if (parsed !== undefined) blocks.add(parsed);
  });
  [record.blocks, record.block_indexes, record.left_blocks, record.right_blocks].forEach((candidate) => {
    if (Array.isArray(candidate)) {
      candidate.forEach((item) => {
        const parsed = numericValue(item);
        if (parsed !== undefined) blocks.add(parsed);
      });
    }
  });
  collectChangedBlockIndexes(record.before, blocks);
  collectChangedBlockIndexes(record.after, blocks);
  collectChangedBlockIndexes(record.local, blocks);
  collectChangedBlockIndexes(record.ai, blocks);
}

function formatEvidenceRange(evidence: Record<string, unknown> | undefined) {
  if (!evidence) return "";
  const start = numericValue(evidence.start_block ?? evidence.title_block ?? evidence.selected_block_index);
  const end = numericValue(evidence.end_block ?? evidence.selected_block_index);
  if (start === undefined && end === undefined) return "";
  return `${String(start ?? end ?? "-")}..${String(end ?? start ?? "-")}`;
}

function formatDetailRange(value: unknown) {
  if (!Array.isArray(value) || value.length < 2) return "";
  const [start, end] = value;
  if (start == null && end == null) return "";
  return `${String(start ?? "-")}..${String(end ?? "-")}`;
}

function currentReviewText(item: StructureReviewItem) {
  const selectedText = item.evidence?.selected_text;
  if (typeof selectedText === "string" && selectedText.trim()) return selectedText.trim();
  const paragraphs = item.evidence?.selected_paragraph_texts;
  if (Array.isArray(paragraphs) && paragraphs.length > 0) return paragraphs.map(formatUnknownValue).join("\n").trim();
  return item.text?.trim() ?? "";
}

function currentReviewListItems(item: StructureReviewItem) {
  const listItems = item.evidence?.selected_list_items;
  if (!Array.isArray(listItems)) return [];
  return listItems.map(formatUnknownValue).map((line) => line.trim()).filter(Boolean);
}

function currentReviewListOrdered(item: StructureReviewItem) {
  return item.evidence?.selected_list_ordered !== false;
}

function currentReviewMeta(item: StructureReviewItem) {
  const blockIndex = item.evidence?.selected_block_index ?? item.index ?? "-";
  const role = item.evidence?.selected_block_role ?? item.object_type ?? "structure";
  return `#${String(blockIndex)} · ${String(role)} · 当前解析`;
}

function AiAppliedSegmentBlock({ segment, index, task }: { segment: Record<string, unknown>; index: number; task?: Record<string, unknown> }) {
  const role = String(segment.role ?? "");
  const text = segmentPreviewText(segment, task);
  const headingLevel = previewHeadingLevel(role);
  const meta = segmentBlockMeta(segment, index);
  const lines = segmentPreviewLines(text);
  const listLike = isBodyListSegment(role, lines);
  if (headingLevel) {
    const HeadingTag = `h${headingLevel}` as "h2" | "h3";
    return (
      <section className={`paperMarkdownSection level${headingLevel} aiAppliedSegment`} data-ai-segment-id={String(segment.segment_id ?? index + 1)}>
        <span className="paperBlockMeta">{meta}</span>
        <HeadingTag>{text || formatSegmentTitle(segment, index)}</HeadingTag>
      </section>
    );
  }
  if (listLike) {
    return (
      <div className="paperBlock paperListBlock aiAppliedSegment" data-ai-segment-id={String(segment.segment_id ?? index + 1)}>
        <div className="paperBlockMeta">{meta}</div>
        <div className="aiAppliedSegmentLines">
          {lines.length > 0 ? lines.map((line, lineIndex) => <p key={`${segment.segment_id ?? index}:line:${lineIndex}`}>{line}</p>) : <p>{formatUnknownValue(segment.reason ?? "AI 未返回该片段文本")}</p>}
        </div>
      </div>
    );
  }
  return (
    <div className="paperBlock paperParagraph aiAppliedSegment" data-ai-segment-id={String(segment.segment_id ?? index + 1)}>
      <span className="paperBlockMeta">{meta}</span>
      {lines.length > 1 ? (
        <pre className="reviewOriginalText aiAppliedSegmentText">{text}</pre>
      ) : (
        <p>{text || formatUnknownValue(segment.reason ?? "AI 未返回该片段文本")}</p>
      )}
    </div>
  );
}

function previewHeadingLevel(role: string) {
  const normalized = role.toLowerCase();
  if (normalized.includes("section_heading")) return 2;
  if (normalized.includes("subsection_heading")) return 3;
  if (normalized === "section" || normalized === "heading") return 2;
  if (normalized === "subsection") return 3;
  return null;
}

function segmentPreviewText(segment: Record<string, unknown>, task?: Record<string, unknown>) {
  const direct = segment.text ?? segment.evidence_text ?? segment.title ?? segment.heading;
  if (typeof direct === "string") return direct.trim();
  if (Array.isArray(direct)) return direct.map(formatUnknownValue).join("\n").trim();
  const matched = taskContentSegmentText(task, segment);
  if (matched) return matched;
  return "";
}

function segmentPreviewLines(text: string) {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function isBodyListSegment(role: string, lines: string[]) {
  const normalized = role.toLowerCase();
  if (normalized.includes("body_list_group") || normalized.includes("list")) return true;
  return lines.length > 1 && lines.some((line) => /^（[一二三四五六七八九十\d]+）|^\d+[）)]/.test(line));
}

function aiAppliedDisplaySegments(segments: Array<Record<string, unknown>>, task?: Record<string, unknown>) {
  if (segments.length > 0) return segments;
  return taskContentSegments(task).map((segment) => ({
    ...segment,
    role: segment.marker ? "body_list_group" : "subsection_body",
    owner: segment.owner ?? "ai_review_evidence",
    reason: "AI 复核未返回 proposed_segments，展示本次复核使用的分段证据。"
  }));
}

function taskContentSegmentText(task: Record<string, unknown> | undefined, segment: Record<string, unknown>) {
  const segmentId = String(segment.segment_id ?? "");
  const byId = segmentId ? taskContentSegments(task).find((item) => String(item.segment_id ?? "") === segmentId) : undefined;
  if (byId) return formatUnknownValue(byId.text ?? "").trim();
  const blockStart = Number(segment.block_start ?? segment.block_index);
  const blockEnd = Number(segment.block_end ?? segment.block_start ?? segment.block_index);
  if (!Number.isFinite(blockStart)) return "";
  const lines = taskContentSegments(task)
    .filter((item) => {
      const blockIndex = Number(item.block_index);
      return Number.isFinite(blockIndex) && blockIndex >= blockStart && blockIndex <= (Number.isFinite(blockEnd) ? blockEnd : blockStart);
    })
    .map((item) => formatUnknownValue(item.text ?? "").trim())
    .filter(Boolean);
  return lines.join("\n").trim();
}

function taskContentSegments(task: Record<string, unknown> | undefined) {
  const packet = recordValue(task?.evidence_packet);
  const segments = packet?.content_segments;
  if (!Array.isArray(segments)) return [];
  return segments.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object" && !Array.isArray(item)));
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function numericValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function segmentBlockMeta(segment: Record<string, unknown>, index: number) {
  const start = segment.block_start ?? segment.block_index ?? "-";
  const end = segment.block_end;
  const range = end === undefined || end === start ? `#${String(start)}` : `#${String(start)}-${String(end)}`;
  const role = segment.role ? ` · ${String(segment.role)}` : "";
  const owner = segment.owner ? ` · ${String(segment.owner)}` : "";
  const listLevel = segment.list_level !== undefined ? ` · ${String(segment.list_level)}级列表` : "";
  return `${range}${role}${owner}${listLevel || "" || ` · segment-${index + 1}`}`;
}

function formatSegmentTitle(segment: Record<string, unknown>, index: number) {
  const segmentId = segment.segment_id ? String(segment.segment_id) : `segment-${index + 1}`;
  const role = segment.role ? ` · ${String(segment.role)}` : "";
  return `${segmentId}${role}`;
}

function supportsTreeFirstReview(review: StructureAiReviewPayload | undefined) {
  return supportsTreeFirstSuggestion(review?.suggestion);
}

function supportsTreeFirstSuggestion(suggestion: StructureAiReviewPayload["suggestion"] | undefined) {
  if (!suggestion) return false;
  const reviewKind = String(suggestion.review_kind || "").trim();
  if (reviewKind.includes("holistic") && recordValue(recordValue(suggestion)?.holistic_modification)) return true;
  const compare = suggestion.structure_tree_compare;
  const hasBeforeTree = Boolean(readCompareTree(compare?.before?.structure_tree));
  const hasAfterTree = Boolean(readCompareTree(compare?.after?.structure_tree) || readCompareTree(suggestion.structure_tree));
  const hasSharedSource = typeof compare?.shared_source_content?.source_markdown === "string";
  const isFullTreeCandidate = Boolean(recordValue(compare?.summary)?.full_tree_candidate)
    || String(compare?.compare_mode || "") === "chaptermap_v2_full_tree";
  return Boolean(reviewKind) && Boolean(compare?.status) && hasBeforeTree && hasAfterTree && (hasSharedSource || isFullTreeCandidate);
}

function readCompareTree(tree: unknown) {
  return unwrapTreeNode(recordValue(tree));
}

function unwrapTreeNode(tree: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!tree) return undefined;
  const unit = recordValue(tree.unit);
  if (unit) return unit;
  return tree;
}

function compareTreeSummary(tree: Record<string, unknown> | undefined) {
  if (!tree) return "未返回结构摘要";
  const title = truncateStructureTreeText(structureTreeText(tree.title, tree.heading, tree.name, tree.text_hint)) || "未命名结构";
  const number = normalizeHeadingText(firstNonEmptyText(tree.number, tree.label));
  const type = firstNonEmptyText(tree.type, tree.role, tree.kind) || "node";
  const directBlockRange = Array.isArray(tree.block_range) ? tree.block_range : undefined;
  const directRange = `${String(
    numericValue(tree.start_block)
      ?? numericValue(recordValue(tree.range)?.start_block)
      ?? numericValue(directBlockRange?.[0])
      ?? "-"
  )}..${String(
    numericValue(tree.end_block)
      ?? numericValue(recordValue(tree.range)?.end_block)
      ?? numericValue(directBlockRange?.[1])
      ?? "-"
  )}`;
  const children = Array.isArray(tree.children)
    ? tree.children.filter((value) => Boolean(recordValue(value))).length
    : 0;
  const titleText = [number, title].filter(Boolean).join(" ").trim() || title;
  return children > 0
    ? `${titleText} [${directRange}] + ${children} 个子节点`
    : `${titleText} [${directRange}] · ${type}`;
}

function normalizeHeadingText(value: string) {
  return value.trim().replace(/\s+/g, " ");
}
function detailCurrentParagraphs(item: StructureReviewItem): StructurePreviewLine[] {
  const raw = recordValue(item.evidence?.raw);
  const target = recordValue(raw?.target);
  const sourceParagraphs = Array.isArray(target?.source_paragraphs)
    ? target.source_paragraphs.filter((value): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value)))
    : [];
  const lines = sourceParagraphs
    .map((paragraph) => {
      const text = firstNonEmptyText(paragraph.text);
      if (!text) return null;
      const blockIndex = numericValue(paragraph.block_index);
      const role = firstNonEmptyText(paragraph.role, paragraph.kind) || "paragraph";
      return {
        meta: `#${String(blockIndex ?? "-")} · ${role} · 当前解析`,
        text,
      };
    })
    .filter((line): line is StructurePreviewLine => Boolean(line));
  if (lines.length > 0) return lines;
  const fallback = currentReviewText(item);
  return fallback ? [{ meta: currentReviewMeta(item), text: fallback }] : [];
}

function detailAiParagraphs(segments: Array<Record<string, unknown>>, task?: Record<string, unknown>): StructurePreviewLine[] {
  return segments
    .map((segment, index) => {
      const text = segmentPreviewText(segment, task);
      if (!text) return null;
      return {
        meta: segmentBlockMeta(segment, index),
        text,
      };
    })
    .filter((line): line is StructurePreviewLine => Boolean(line));
}

function navigationCompareParagraphs(
  compare:
    | NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"]
    | undefined
): StructurePreviewLine[] {
  const lines = sharedBaselineParagraphs(compare, "AI 基线");
  if (lines.length > 0) return lines;

  return [];
}

function structureComparePreviewLines(
  compare:
    | NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"]
    | undefined,
  baselineLines: StructurePreviewLine[],
  item: StructureReviewItem,
  labels: {
    beforeTitle?: string;
    afterTitle?: string;
  } = {}
) {
  const beforeTree = readCompareTree(compare?.before?.structure_tree);
  const afterTree = readCompareTree(compare?.after?.structure_tree);
  const changedPaths = changedTreePathsFromDiffs(compare?.diffs);
  const beforeLines = beforeTree ? summarizeOverlayTree(beforeTree, labels.beforeTitle ?? "原结构") : [];
  const afterLines = afterTree ? summarizeOverlayTree(afterTree, labels.afterTitle ?? "AI 候选结构", { changedPaths }) : [];
  if (beforeLines.length > 0 || afterLines.length > 0) {
    return {
      aiTitle: labels.afterTitle ?? "AI 候选结构",
      aiLines: afterLines,
      originalTitle: labels.beforeTitle ?? "原结构",
      originalLines: beforeLines.length > 0 ? beforeLines : baselineLines,
    };
  }
  return {
    aiTitle: "AI 正文",
    aiLines: baselineLines,
    originalTitle: "原正文",
    originalLines: baselineLines.length > 0 ? baselineLines : detailCurrentParagraphs(item),
  };
}

function contentStructureDiffPreviewLines(
  compare:
    | NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"]
    | undefined,
  item: StructureReviewItem
) {
  const beforeTree = readCompareTree(compare?.before?.structure_tree);
  const afterTree = readCompareTree(compare?.after?.structure_tree);
  const originalLines = beforeTree ? contentTreePreviewLines(beforeTree, "原结构") : [];
  const diffLineIndexes = changedAiLineIndexesFromDiffs(compare?.diffs);
  const diffBlocks = changedBlockIndexesFromDiffs(compare?.diffs);
  const aiLines = afterTree ? contentTreePreviewLines(afterTree, "AI 结构", {
    changedLineIndexes: diffLineIndexes,
    changedBlocks: diffBlocks,
  }) : [];
  const baselineLines = sharedBaselineParagraphs(compare, "结构基线", item.path);
  return {
    originalLines: originalLines.length > 0 ? originalLines : baselineLines.length > 0 ? baselineLines : detailCurrentParagraphs(item),
    aiLines,
  };
}

function contentStructureDiffCards(
  compare:
    | NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"]
    | undefined,
  preview: ReturnType<typeof contentStructureDiffPreviewLines>,
  item: StructureReviewItem
): ContentStructureDiffCard[] {
  const aiLines = preview.aiLines.length > 0 ? preview.aiLines : sharedBaselineParagraphs(compare, "AI 结构", item.path);
  return aiLines.map((line) => ({
    ...line,
    changed: Boolean((line as ContentStructureDiffCard).changed),
  }));
}

function structurePreviewCards(lines: StructurePreviewLine[]): ContentStructureDiffCard[] {
  return lines.map((line) => ({
    ...line,
    changed: Boolean((line as ContentStructureDiffCard).changed),
  }));
}

function contentTreePreviewLines(
  tree: Record<string, unknown>,
  sideLabel: string,
  options: {
    changedLineIndexes?: Set<number>;
    changedBlocks?: Set<number>;
  } = {}
): ContentStructureDiffCard[] {
  return flattenContentTreeLeaves(tree, sideLabel, 0, [], options);
}

function flattenContentTreeLeaves(
  tree: Record<string, unknown>,
  sideLabel: string,
  depth: number,
  path: number[],
  options: {
    changedLineIndexes?: Set<number>;
    changedBlocks?: Set<number>;
  }
): ContentStructureDiffCard[] {
  const content = recordValue(tree.content);
  const rawChildren = Array.isArray(tree.children)
    ? tree.children
    : Array.isArray(content?.children)
      ? content.children
      : [];
  const children = rawChildren.filter(
    (value): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value))
  );
  if (children.length > 0) {
    return children.flatMap((child, index) => flattenContentTreeLeaves(child, sideLabel, depth + 1, [...path, index], options));
  }

  const text = structureNodeDisplayText(tree);
  if (!text) return [];
  const role = firstNonEmptyText(tree.type, tree.role, tree.kind) || "node";
  const sourceRef = firstStructureSourceRef(tree);
  const blockIndex = firstNonEmptyText(sourceRef?.block_index, tree.block_index, tree.start_block);
  const numericBlock = numericValue(blockIndex);
  const paragraphId = firstNonEmptyText(sourceRef?.paragraph_id, tree.paragraph_id);
  const range = structureNodeRangeLabel(tree);
  const leafIndex = path[path.length - 1];
  const changed = (leafIndex !== undefined && options.changedLineIndexes?.has(leafIndex))
    || (numericBlock !== undefined && options.changedBlocks?.has(numericBlock))
    || false;
  const metaParts = [
    blockIndex ? `#${blockIndex}` : range,
    role,
    paragraphId,
    sideLabel,
  ].filter(Boolean);
  const indent = depth > 1 ? `${"  ".repeat(Math.min(depth - 1, 3))}` : "";
  return [{
    meta: metaParts.join(" · "),
    text: `${indent}${role}：${text}`,
    changed,
  }];
}

function firstStructureSourceRef(tree: Record<string, unknown>) {
  const refs = Array.isArray(tree.source_refs)
    ? tree.source_refs.filter((value): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value)))
    : [];
  return refs[0];
}

function structureNodeDisplayText(tree: Record<string, unknown>) {
  const objectRef = recordValue(tree.object_ref);
  const rawObject = firstNonEmptyText(objectRef?.raw);
  return truncateStructureTreeText(
    structureTreeText(tree.text_hint, tree.text, tree.title, tree.heading, tree.name)
      || rawObject
  );
}

function structureNodeRangeLabel(tree: Record<string, unknown>) {
  const start = numericValue(tree.start);
  const end = numericValue(tree.end);
  if (start === undefined && end === undefined) return "";
  return `${String(start ?? "-")}..${String(end ?? "-")}`;
}

function sharedBaselineParagraphs(
  compare:
    | NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"]
    | undefined,
  label: string,
  rootPath = ""
): StructurePreviewLine[] {
  const shared = compare?.shared_source_content;
  const sharedRecord = recordValue(shared);
  const paragraphs = Array.isArray(sharedRecord?.paragraphs)
    ? sharedRecord.paragraphs.filter((value): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value)))
    : [];
  const targetStartBlock = numericValue(recordValue(compare?.before?.structure_tree?.unit ?? compare?.before?.structure_tree)?.start_block);
  const sortedParagraphs = [...paragraphs].sort((left, right) => {
    const leftBlock = numericValue(left.block_index) ?? Number.MAX_SAFE_INTEGER;
    const rightBlock = numericValue(right.block_index) ?? Number.MAX_SAFE_INTEGER;
    return leftBlock - rightBlock;
  });
  let currentSectionNumber = parentSectionNumber(rootPath);
  const lines = sortedParagraphs
    .map((paragraph) => {
      const blockIndex = numericValue(paragraph.block_index);
      const role = firstNonEmptyText(paragraph.role, paragraph.kind) || "paragraph";
      const visibleNumber = visibleParagraphNumber(
        paragraph,
        role,
        blockIndex,
        currentSectionNumber,
        rootPath,
        targetStartBlock
      );
      if (role === "section_heading" && visibleNumber) {
        currentSectionNumber = visibleNumber;
      }
      const text = prefixVisibleNumber(firstNonEmptyText(paragraph.text), visibleNumber);
      if (!text) return null;
      return {
        meta: `#${String(blockIndex ?? "-")} · ${role} · ${label}`,
        text,
      };
    })
    .filter((line): line is StructurePreviewLine => Boolean(line));
  if (lines.length > 0) return lines;

  const sharedText = typeof shared?.source_markdown === "string" ? shared.source_markdown.trim() : "";
  if (!sharedText) return [];
  const blockRange = Array.isArray(shared?.block_range) ? shared.block_range : [null, null];
  const paragraphCount = typeof shared?.paragraph_count === "number" ? shared.paragraph_count : 0;
  return [{
    meta: `${label} Markdown · blocks ${formatBlockRange(blockRange)} · paragraphs ${paragraphCount || "-"}`,
    text: sharedText,
  }];
}

function visibleParagraphNumber(
  paragraph: Record<string, unknown>,
  role: string,
  blockIndex: number | undefined,
  currentSectionNumber: string,
  rootPath: string,
  targetStartBlock: number | undefined
) {
  const label = firstNonEmptyText(paragraph.heading_number, paragraph.list_label);
  if (role === "section_heading") {
    if (label) {
      const chapterPrefix = chapterNumberFromPath(rootPath);
      return label.includes(".") || !chapterPrefix ? label : `${chapterPrefix}.${label}`;
    }
    if (blockIndex !== undefined && blockIndex === targetStartBlock) {
      return ordinalFromStructurePath(rootPath);
    }
    return "";
  }
  if (role === "subsection_heading") {
    if (label && currentSectionNumber) return `${currentSectionNumber}.${label}`;
    return label;
  }
  if (label && isListLikeRole(role)) return label;
  return "";
}

function prefixVisibleNumber(text: string, visibleNumber: string) {
  const body = text.trim();
  if (!visibleNumber) return body;
  if (body.startsWith(`${visibleNumber} `) || body.startsWith(`${visibleNumber}、`) || body.startsWith(`${visibleNumber}.`)) {
    return body;
  }
  return body ? `${visibleNumber} ${body}` : visibleNumber;
}

function chapterNumberFromPath(path: string) {
  const matched = /chapters\[(\d+)\]/.exec(path);
  if (!matched) return "";
  return String(Number(matched[1]) + 1);
}

function parentSectionNumber(path: string) {
  const ordinal = ordinalFromStructurePath(path);
  if (!ordinal) return "";
  const parts = ordinal.split(".");
  if (parts.length <= 1) return ordinal;
  return parts.slice(0, -1).join(".");
}

function ordinalFromStructurePath(path: string) {
  if (!path) return "";
  const matches = Array.from(path.matchAll(/(chapters|sections|subsections)\[(\d+)\]/g));
  if (!matches.length) return "";
  return matches.map((matched) => String(Number(matched[2]) + 1)).join(".");
}

function isListLikeRole(role: string) {
  const normalized = role.toLowerCase();
  return normalized.includes("list");
}

function formatBlockRange(value: unknown) {
  if (!Array.isArray(value) || value.length < 2) return "-";
  const [start, end] = value;
  if (start == null && end == null) return "-";
  return `${String(start ?? "-")}..${String(end ?? "-")}`;
}

function formatUnknownValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(formatUnknownValue).join("；");
  if (value && typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function firstNonEmptyText(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function structureTreeText(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    const record = recordValue(value);
    const text = firstNonEmptyText(record?.text, record?.text_hint, record?.name, record?.value);
    if (text) return text;
  }
  return "";
}

function truncateStructureTreeText(value: string) {
  const trimmed = value.trim();
  return trimmed.length > 80 ? `${trimmed.slice(0, 80)}...` : trimmed;
}
