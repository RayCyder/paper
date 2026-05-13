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
  const findings = suggestion?.content_segment_findings ?? [];
  const splitPoints = suggestion?.split_points ?? [];
  const proposedSegments = suggestion?.proposed_segments ?? [];
  const blockRoleUpdates = suggestion?.block_role_updates ?? [];
  const captionBindings = suggestion?.caption_bindings ?? [];
  const structureFindings = suggestion?.structure_findings ?? [];
  const structureCompare = suggestion?.structure_tree_compare;
  const structureDiffs = Array.isArray(structureCompare?.diffs) ? structureCompare.diffs : [];
  const actionableFindings = findings.filter(hasActionableFinding);
  const compareAction = deriveStructureCompareAction(structureCompare, suggestion);
  const reviewKind = String(suggestion?.review_kind || "");
  const isNavigationReview = reviewKind.includes("chapter_navigation_review") || reviewKind.includes("chaptermap_v2_structure_review");
  const hasSupportedReview = supportsTreeFirstReview(review);
  const adoptedNotes = suggestion
    ? `采用 AI 复核结果：${suggestion.verdict ?? "-"}；${suggestion.reason ?? ""}`.trim()
    : "人工接受该结构项。";
  const keepOriginalNotes = suggestion
    ? `忽略 AI 建议并保留原解析：${suggestion.reason ?? ""}`.trim()
    : "保留当前结构解析。";
  const canRunReview = canAiReviewStructureItem(item);
  const canApplyAiSuggestion = hasActionableSuggestion(suggestion);

  return (
    <div className="structureReviewOverlay">
      <section className="structureReviewModal" role="dialog" aria-modal="true" aria-label="结构复核">
        <header className="structureReviewModalHeader">
          <div>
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
          <main className="structureReviewMain">
            {review && !hasSupportedReview ? (
              <ReviewRerunNotice onRunReview={onRunReview} loading={loadingActions[`structure.aiReview.${item.review_id}`]} />
            ) : isNavigationReview ? (
              <NavigationReviewWorkspace
                review={review}
                item={item}
                compareAction={compareAction}
                structureCompare={structureCompare}
                structureDiffs={structureDiffs}
              />
            ) : (
              <>
                <ReviewContentPreview item={item} segments={proposedSegments} task={review?.task} />

                <section className="reviewFindingPanel structureProposalPanel" aria-label="结构树对比决策">
                  <div className="sectionHeader">
                    <h3>结构树对比建议</h3>
                    <span className="issueMeta">{compareAction.label}</span>
                  </div>
                  <StructureRecordCard
                    title="结构对比动作建议"
                    record={{
                      对比状态: structureCompare?.status || "unknown",
                      对比模式: structureCompare?.compare_mode || "unknown",
                      风险级别: structureCompare?.risk || "unknown",
                      同步段: structureCompare?.summary?.same || 0,
                      变更段: structureCompare?.summary?.changed || 0,
                      ai段: structureCompare?.summary?.ai_segment_count || 0,
                      原文段: structureCompare?.summary?.local_segment_count || 0,
                      差异项数: structureDiffs.length,
                      建议动作: compareAction.action
                    }}
                    preferredKeys={["对比状态", "对比模式", "风险级别", "同步段", "变更段", "ai段", "原文段", "差异项数", "建议动作"]}
                  />
                  <div className="structureProposalList">
                    <StructureRecordCard
                      title="结构对比摘要"
                      record={{
                        status: structureCompare?.status || "unknown",
                        compare_mode: structureCompare?.compare_mode || "unknown",
                        risk: structureCompare?.risk || "unknown",
                        same: structureCompare?.summary?.same,
                        changed: structureCompare?.summary?.changed,
                        local_segment_count: structureCompare?.summary?.local_segment_count,
                        ai_segment_count: structureCompare?.summary?.ai_segment_count,
                        diff_count: structureDiffs.length
                      }}
                      preferredKeys={["status", "compare_mode", "risk", "same", "changed", "local_segment_count", "ai_segment_count", "diff_count"]}
                    />
                  </div>
                </section>

                {splitPoints.length > 0 && (
                  <section className="reviewFindingPanel structureProposalPanel" aria-label="AI 复核分割点">
                    <div className="sectionHeader">
                      <h3>建议分割点</h3>
                      <span className="issueMeta">{splitPoints.length} 个候选边界，待确认</span>
                    </div>
                    <div className="structureProposalList">
                      {splitPoints.map((point, index) => (
                        <StructureRecordCard
                          key={`split-${point.segment_id ?? point.block_index ?? index}`}
                          title={`分割点 ${index + 1}`}
                          record={point}
                          preferredKeys={[
                            "segment_id",
                            "block_index",
                            "offset",
                            "before_text",
                            "after_text",
                            "left_role",
                            "right_role",
                            "right_heading_level",
                            "action",
                            "reason"
                          ]}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {(blockRoleUpdates.length > 0 || captionBindings.length > 0 || structureFindings.length > 0) && (
                  <section className="reviewFindingPanel structureProposalPanel" aria-label="结构调整与题注绑定建议">
                    <div className="sectionHeader">
                      <h3>结构调整建议</h3>
                      <span className="issueMeta">
                        {blockRoleUpdates.length} 个块角色，{captionBindings.length} 个题注绑定，{structureFindings.length} 条结构发现
                      </span>
                    </div>
                    <div className="structureProposalList">
                      {blockRoleUpdates.map((update, index) => (
                        <StructureRecordCard
                          key={`role-${update.block_index ?? index}`}
                          title={`块 ${String(update.block_index ?? index + 1)} 角色建议`}
                          record={update}
                          preferredKeys={["current_role", "suggested_role", "reason"]}
                        />
                      ))}
                      {captionBindings.map((binding, index) => (
                        <StructureRecordCard
                          key={`caption-${binding.caption_block ?? index}`}
                          title={`题注 ${String(binding.caption_block ?? index + 1)} 绑定建议`}
                          record={binding}
                          preferredKeys={["caption_type", "object_block", "binding_status", "reason"]}
                        />
                      ))}
                      {structureFindings.map((finding, index) => (
                        <StructureRecordCard
                          key={`finding-${finding.segment_id ?? index}`}
                          title={String(finding.segment_id ?? `结构发现 ${index + 1}`)}
                          record={finding}
                          preferredKeys={["issue_type", "severity", "suggested_action", "reason", "evidence_text"]}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {structureCompare && (
                  <section className="reviewFindingPanel structureProposalPanel" aria-label="结构树对比结果">
                    <div className="sectionHeader">
                      <h3>结构树对比</h3>
                      <span className="issueMeta">
                        {structureCompare.status === "same" ? "无结构差异" : "存在结构差异"}
                      </span>
                    </div>
                    <div className="structureProposalList">
                      <StructureRecordCard
                        title="对比摘要"
                        record={{
                          status: structureCompare.status,
                          same: structureCompare.summary?.same,
                          changed: structureCompare.summary?.changed,
                          local_segment_count: structureCompare.summary?.local_segment_count,
                          ai_segment_count: structureCompare.summary?.ai_segment_count,
                          compare_mode: structureCompare.compare_mode,
                          risk: structureCompare.risk,
                        }}
                        preferredKeys={[
                          "status",
                          "same",
                          "changed",
                          "local_segment_count",
                          "ai_segment_count",
                          "compare_mode",
                          "risk"
                        ]}
                      />
                      {structureDiffs.slice(0, 6).map((diff, index) => (
                        <StructureDiffCard key={`compare-diff-${index}`} diff={diff} index={index} />
                      ))}
                      {structureDiffs.length > 3 ? (
                        <div className="structureProposalPanelFooter">仅展示前 6 条差异，完整内容见高级信息。</div>
                      ) : null}
                    </div>
                  </section>
                )}
              </>
            )}

            <details className="reviewAdvancedPanel">
              <summary>高级信息</summary>
              <div className="metrics compactMetrics">
                <Metric label="分段数" value={findings.length} />
                <Metric label="分割点" value={splitPoints.length} />
                <Metric label="建议划分" value={proposedSegments.length} />
                <Metric label="角色调整" value={blockRoleUpdates.length} />
                <Metric label="题注绑定" value={captionBindings.length} />
                <Metric label="可处理发现" value={actionableFindings.length} />
                <Metric label="结构对比" value={structureCompare?.status || "unknown"} />
                <Metric label="保存后" value="后端合并并刷新结构" />
              </div>
              <ReviewAdvancedInfo item={item} review={review} decision={decision} />
            </details>
          </main>
        </div>

        <footer className="structureReviewModalFooter">
          <span>采用 AI 结果会提交后端合并，成功后刷新结构并继续后续检查。</span>
          <div className="actions">
            <button
              type="button"
              className={canApplyAiSuggestion ? "selectedAction" : ""}
              disabled={!canApplyAiSuggestion}
              onClick={() => onSaveDecision("accepted", adoptedNotes, true)}
            >
              采用AI结果
            </button>
            <button
              type="button"
              className={canApplyAiSuggestion ? "" : "selectedAction"}
              onClick={() => onSaveDecision("accepted", keepOriginalNotes, false)}
            >
              忽略并保留原解析
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}

function NavigationReviewWorkspace({
  review,
  item,
  compareAction,
  structureCompare,
  structureDiffs,
}: {
  review?: StructureAiReviewPayload;
  item: StructureReviewItem;
  compareAction: { action: string; label: string };
  structureCompare: StructureAiReviewPayload["suggestion"] extends infer T
    ? T extends { structure_tree_compare?: infer U }
      ? U
      : undefined
    : undefined;
  structureDiffs: Array<Record<string, unknown>>;
}) {
  return (
    <>
      <NavigationReviewPreview review={review} item={item} />

      <section className="reviewFindingPanel structureProposalPanel" aria-label="导航结构差异结论">
        <div className="sectionHeader">
          <h3>差异结论</h3>
          <span className="issueMeta">{compareAction.label}</span>
        </div>
        <StructureRecordCard
          title="采用建议"
          record={{
            对比状态: structureCompare?.status || "unknown",
            对比模式: structureCompare?.compare_mode || "unknown",
            风险级别: structureCompare?.risk || "unknown",
            共享正文: formatBlockRange(structureCompare?.shared_source_content?.block_range),
            共享段落数: structureCompare?.shared_source_content?.paragraph_count,
            差异项数: structureDiffs.length,
            建议动作: compareAction.action,
          }}
          preferredKeys={["对比状态", "对比模式", "风险级别", "共享正文", "共享段落数", "差异项数", "建议动作"]}
        />
        {structureDiffs.length > 0 ? (
          <div className="structureProposalList">
            {structureDiffs.slice(0, 4).map((diff, index) => (
              <StructureDiffCard key={`navigation-diff-${index}`} diff={diff} index={index} />
            ))}
            {structureDiffs.length > 4 ? (
              <div className="structureProposalPanelFooter">仅展示前 4 条差异，完整原始产物见高级信息。</div>
            ) : null}
          </div>
        ) : null}
      </section>
    </>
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
      <details open>
        <summary>AI 输入 task</summary>
        <JsonPreview value={review?.task ?? {}} />
      </details>
      <details open>
        <summary>AI 输出 suggestion</summary>
        <JsonPreview value={review?.suggestion ?? {}} />
      </details>
      <details>
        <summary>用户决策 decision</summary>
        <JsonPreview value={decision ?? {}} />
      </details>
      <details>
        <summary>复核对象 item</summary>
        <JsonPreview value={item} />
      </details>
    </div>
  );
}

function hasActionableFinding(finding: Record<string, unknown>) {
  return Boolean(finding.issue || finding.reason || finding.description || finding.evidence_text || finding.suggested_action);
}

function hasActionableSuggestion(suggestion: StructureAiReviewPayload["suggestion"] | undefined) {
  if (!suggestion || suggestion.status === "ai_unavailable") return false;
  if (!supportsTreeFirstSuggestion(suggestion)) return false;
  return (
    String(suggestion.structure_tree_compare?.status || "") === "changed" ||
    (suggestion.block_role_updates ?? []).length > 0 ||
    (suggestion.caption_bindings ?? []).length > 0 ||
    String(suggestion.verdict ?? "") === "suggest_change"
  );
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
  segments,
  task
}: {
  item: StructureReviewItem;
  segments: Array<Record<string, unknown>>;
  task?: Record<string, unknown>;
}) {
  const displaySegments = aiAppliedDisplaySegments(segments, task);
  const hasAiSegments = displaySegments.length > 0;
  const hasProposedSegments = segments.length > 0;
  return (
    <section className="reviewFindingPanel structureProposalPanel reviewContentPreview" aria-label="AI 复核内容预览">
      <div className="sectionHeader">
        <h3>复核内容对比</h3>
        <span className="issueMeta">
          {hasAiSegments
            ? hasProposedSegments
              ? "原文、正则划分和 AI 复核后结构并列对照"
              : "AI 未返回建议结构，右侧展示本次复核使用的分段证据"
            : "运行 AI 复核前先展示论文原文和正则划分"}
        </span>
      </div>
      <div className="reviewCompareStack">
        <div>
          <div className="reviewCompareLabel">论文原文</div>
          <OriginalReviewContentPreview item={item} />
        </div>
        <div>
          <div className="reviewCompareLabel">复核前（正则划分）</div>
          <CurrentReviewContentPreview item={item} />
        </div>
        <div>
          <div className="reviewCompareLabel">AI 复核后</div>
          {hasAiSegments ? (
            <AiAppliedStructurePreview segments={displaySegments} task={task} />
          ) : (
            <EmptyAiReviewResultTable />
          )}
        </div>
      </div>
    </section>
  );
}

function ReviewRerunNotice({
  onRunReview,
  loading,
}: {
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

function NavigationReviewPreview({
  review,
  item
}: {
  review?: StructureAiReviewPayload;
  item: StructureReviewItem;
}) {
  const task = review?.task;
  const suggestion = review?.suggestion;
  const compare = suggestion?.structure_tree_compare;
  const compareStatus = String(compare?.status || "");
  const scopeMismatch = compareStatus === "source_scope_mismatch";
  const sourceParagraphs = navigationCompareSourceParagraphs(compare);
  const currentOutline = structureTreeOutline(readCompareTree(compare?.before?.structure_tree));
  const aiOutline = structureTreeOutline(readCompareTree(compare?.after?.structure_tree) ?? suggestion?.structure_tree);
  return (
    <section className="reviewFindingPanel structureProposalPanel reviewContentPreview" aria-label="章节导航复核预览">
      <div className="sectionHeader">
        <h3>导航结构对比</h3>
        <span className="issueMeta">以本次发送给 AI 的正文范围作为唯一对比基线。</span>
      </div>
      <div className="structureCompareBaseline">
        <strong>{item.text || item.review_id}</strong>
        <span className={`structureDiffStatus tone-${scopeMismatch ? "attention" : "confirmed"}`}>
          {scopeMismatch ? "范围不一致" : "同一基线"}
        </span>
        <span>{sourceParagraphs[0]?.meta || "未返回对比基线"}</span>
      </div>
      {scopeMismatch ? (
        <div className="structureCompareWarning">
          当前旧树和 AI 树没有完全落在同一段 AI 输入正文范围内，先修正复核范围，再决定是否采用。
        </div>
      ) : null}
      <div>
        <div className="reviewCompareLabel">对比基线</div>
        <NavigationSourcePreview item={item} sourceParagraphs={sourceParagraphs} />
      </div>
      <div className="reviewCompareStack reviewCompareStackTwoPane">
        <div>
          <div className="reviewCompareLabel">当前结构</div>
          {scopeMismatch ? (
            <NavigationScopePreview
              title="当前树覆盖范围"
              blockRange={compare?.before?.block_range}
              withinSharedSource={compare?.before?.is_within_shared_source}
            />
          ) : (
            <NavigationTreePreview lines={currentOutline} emptyText="当前任务没有返回导航基线子树。" />
          )}
        </div>
        <div>
          <div className="reviewCompareLabel">AI 结构</div>
          {scopeMismatch ? (
            <NavigationScopePreview
              title="AI 树覆盖范围"
              blockRange={compare?.after?.block_range}
              withinSharedSource={compare?.after?.is_within_shared_source}
            />
          ) : (
            <NavigationTreePreview lines={aiOutline} emptyText="AI 没有返回新的导航子树。" />
          )}
        </div>
      </div>
    </section>
  );
}

function NavigationSourcePreview({
  item,
  sourceParagraphs
}: {
  item: StructureReviewItem;
  sourceParagraphs: Array<{ meta: string; text: string }>;
}) {
  return (
    <div className="aiAppliedPreview currentReviewPreview" aria-label="章节导航复核的局部原文">
      <article className="paperMarkdown aiAppliedPaperPreview">
        {sourceParagraphs.length > 0 ? sourceParagraphs.map((line, index) => (
          <div key={`${item.review_id}:nav-source:${index}`} className="paperBlock paperParagraph aiAppliedSegment">
            <span className="paperBlockMeta">{line.meta}</span>
            <p>{line.text}</p>
          </div>
        )) : (
          <div className="paperBlock paperParagraph aiAppliedSegment">
            <span className="paperBlockMeta">{currentReviewMeta(item)}</span>
            <p>{originalReviewText(item) || "当前复核对象没有可展示的局部原文。"}</p>
          </div>
        )}
      </article>
    </div>
  );
}

function NavigationTreePreview({
  lines,
  emptyText
}: {
  lines: Array<{ depth: number; text: string }>;
  emptyText: string;
}) {
  if (!lines.length) {
    return (
      <div className="aiAppliedPreview emptyAiReviewTable" aria-label="导航结构为空">
        <div className="table">
          <div className="row tableHeader">
            <span>节点</span>
          </div>
          <div className="row emptyAiReviewRow">
            <span>{emptyText}</span>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="aiAppliedPreview currentReviewPreview" aria-label="导航结构子树">
      <article className="paperMarkdown aiAppliedPaperPreview">
        {lines.map((line, index) => (
          <div
            key={`${line.depth}:${index}:${line.text}`}
            className="paperBlock paperParagraph aiAppliedSegment navigationTreeLine"
            style={{ paddingLeft: `${line.depth * 18}px` }}
          >
            <span>{line.text}</span>
          </div>
        ))}
      </article>
    </div>
  );
}

function NavigationScopePreview({
  title,
  blockRange,
  withinSharedSource
}: {
  title: string;
  blockRange: unknown;
  withinSharedSource: unknown;
}) {
  const isWithin = withinSharedSource === true;
  const isOutside = withinSharedSource === false;
  const verdict = isWithin ? "位于共享正文范围内" : isOutside ? "超出共享正文范围" : "未返回范围校验结果";
  return (
    <div className="aiAppliedPreview emptyAiReviewTable" aria-label={title}>
      <div className="table">
        <div className="row tableHeader">
          <span>范围</span>
          <span>状态</span>
        </div>
        <div className="row">
          <span>{formatBlockRange(blockRange)}</span>
          <span>{verdict}</span>
        </div>
      </div>
    </div>
  );
}

function StructureDiffCard({
  diff,
  index
}: {
  diff: Record<string, unknown>;
  index: number;
}) {
  const changedFields = Array.isArray(diff.changed_fields)
    ? diff.changed_fields.filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    : [];
  const before = diffValueSummary(diff.before);
  const after = diffValueSummary(diff.after);
  const summary = structureDiffSummary(diff, before, after, changedFields);
  return (
    <div className="structureRecordCard structureDiffSummaryCard">
      <div className="structureRecordHeader">
        <strong>{structureDiffTitle(diff, index)}</strong>
      </div>
      <div className="structureRecordBody">
        <div className="structureRecordRow">
          <span>差异类型</span>
          <strong>{String(diff.type || "structure_changed")}</strong>
        </div>
        <div className="structureRecordRow">
          <span>变化说明</span>
          <strong>{summary}</strong>
        </div>
        {typeof diff.message === "string" && diff.message.trim() ? (
          <div className="structureRecordRow">
            <span>补充说明</span>
            <strong>{diff.message}</strong>
          </div>
        ) : null}
        {changedFields.length > 0 ? (
          <div className="structureRecordRow">
            <span>变化字段</span>
            <strong>{changedFields.join("、")}</strong>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function OriginalReviewContentPreview({ item }: { item: StructureReviewItem }) {
  const text = originalReviewText(item);
  return (
    <div className="aiAppliedPreview originalReviewPreview" aria-label="当前被 AI 复核的论文原文">
      <article className="paperMarkdown aiAppliedPaperPreview">
        <div className="paperBlock paperParagraph aiAppliedSegment">
          <span className="paperBlockMeta">{currentReviewMeta(item)}</span>
          <pre className="reviewOriginalText">{text || "当前复核对象没有可展示的论文原文。"}</pre>
        </div>
      </article>
    </div>
  );
}

function CurrentReviewContentPreview({ item }: { item: StructureReviewItem }) {
  const text = currentReviewText(item);
  const listItems = currentReviewListItems(item);
  const ListTag = currentReviewListOrdered(item) ? "ol" : "ul";
  return (
    <div className="aiAppliedPreview currentReviewPreview" aria-label="当前被 AI 复核的论文内容">
      <article className="paperMarkdown aiAppliedPaperPreview">
        {listItems.length > 0 ? (
          <div className="paperBlock paperListBlock aiAppliedSegment">
            <div className="paperBlockMeta">{currentReviewMeta(item)}</div>
            <ListTag className="paperList">
              {listItems.map((line, index) => (
                <li key={`${item.review_id}:current-list:${index}`}>{line}</li>
              ))}
            </ListTag>
          </div>
        ) : (
          <div className="paperBlock paperParagraph aiAppliedSegment">
            <span className="paperBlockMeta">{currentReviewMeta(item)}</span>
            <p>{text || "当前复核对象没有可展示的正文片段，请运行 AI 复核查看建议划分。"}</p>
          </div>
        )}
      </article>
    </div>
  );
}

function AiAppliedStructurePreview({ segments, task }: { segments: Array<Record<string, unknown>>; task?: Record<string, unknown> }) {
  return (
    <div className="aiAppliedPreview" aria-label="采用 AI 后的局部结构预览">
      <article className="paperMarkdown aiAppliedPaperPreview">
        {segments.map((segment, index) => (
          <AiAppliedSegmentBlock
            key={`${segment.segment_id ?? segment.block_start ?? index}:preview`}
            segment={segment}
            index={index}
            task={task}
          />
        ))}
      </article>
    </div>
  );
}

function EmptyAiReviewResultTable() {
  return (
    <div className="aiAppliedPreview emptyAiReviewTable" aria-label="AI 复核后暂无内容">
      <div className="table">
        <div className="row tableHeader">
          <span>片段</span>
          <span>建议角色</span>
          <span>归属</span>
          <span>说明</span>
        </div>
        <div className="row emptyAiReviewRow">
          <span>-</span>
          <span>-</span>
          <span>-</span>
          <span>暂无 AI 复核结果。</span>
        </div>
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

function segmentBlockMeta(segment: Record<string, unknown>, index: number) {
  const start = segment.block_start ?? segment.block_index ?? "-";
  const end = segment.block_end;
  const range = end === undefined || end === start ? `#${String(start)}` : `#${String(start)}-${String(end)}`;
  const role = segment.role ? ` · ${String(segment.role)}` : "";
  const owner = segment.owner ? ` · ${String(segment.owner)}` : "";
  const listLevel = segment.list_level !== undefined ? ` · ${String(segment.list_level)}级列表` : "";
  return `${range}${role}${owner}${listLevel || "" || ` · segment-${index + 1}`}`;
}

function StructureRecordCard({
  title,
  record,
  preferredKeys
}: {
  title: string;
  record: Record<string, unknown>;
  preferredKeys: string[];
}) {
  const keys = [...preferredKeys, ...Object.keys(record).filter((key) => !preferredKeys.includes(key))];
  return (
    <div className="structureRecordCard">
      <strong>{title}</strong>
      <dl>
        {keys
          .filter((key) => record[key] !== undefined && record[key] !== null && record[key] !== "")
          .map((key) => (
            <div key={key}>
              <dt>{formatStructureKey(key)}</dt>
              <dd>{formatUnknownValue(record[key])}</dd>
            </div>
          ))}
      </dl>
    </div>
  );
}

function formatSegmentTitle(segment: Record<string, unknown>, index: number) {
  const segmentId = segment.segment_id ? String(segment.segment_id) : `segment-${index + 1}`;
  const role = segment.role ? ` · ${String(segment.role)}` : "";
  return `${segmentId}${role}`;
}

function navigationCompareSourceParagraphs(
  compare:
    | NonNullable<StructureAiReviewPayload["suggestion"]>["structure_tree_compare"]
    | undefined
) {
  const shared = compare?.shared_source_content;
  const sharedText = typeof shared?.shared_text === "string" ? shared.shared_text.trim() : "";
  const blockRange = Array.isArray(shared?.block_range) ? shared.block_range : [null, null];
  const paragraphCount = typeof shared?.paragraph_count === "number" ? shared.paragraph_count : 0;
  if (sharedText) {
    return [
      {
        meta: `共享正文 · blocks ${formatBlockRange(blockRange)} · paragraphs ${paragraphCount || "-"}`,
        text: sharedText,
      },
    ];
  }
  return [];
}

function supportsTreeFirstReview(review: StructureAiReviewPayload | undefined) {
  return supportsTreeFirstSuggestion(review?.suggestion);
}

function supportsTreeFirstSuggestion(suggestion: StructureAiReviewPayload["suggestion"] | undefined) {
  if (!suggestion) return false;
  const reviewKind = String(suggestion.review_kind || "").trim();
  const compare = suggestion.structure_tree_compare;
  const hasBeforeTree = Boolean(readCompareTree(compare?.before?.structure_tree));
  const hasAfterTree = Boolean(readCompareTree(compare?.after?.structure_tree) || readCompareTree(suggestion.structure_tree));
  const hasSharedSource = typeof compare?.shared_source_content?.shared_text === "string";
  return Boolean(reviewKind) && Boolean(compare?.status) && hasBeforeTree && hasAfterTree && hasSharedSource;
}

function readCompareTree(tree: unknown) {
  return unwrapTreeNode(recordValue(tree));
}

function structureTreeOutline(tree: Record<string, unknown> | undefined) {
  const node = unwrapTreeNode(tree);
  const lines: Array<{ depth: number; text: string }> = [];
  collectStructureOutline(node, 0, lines);
  return lines.slice(0, 16);
}

function unwrapTreeNode(tree: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!tree) return undefined;
  const unit = recordValue(tree.unit);
  if (unit) return unit;
  return tree;
}

function collectStructureOutline(
  node: Record<string, unknown> | undefined,
  depth: number,
  lines: Array<{ depth: number; text: string }>
) {
  if (!node) return;
  const label = structureNodeText(node);
  if (label) lines.push({ depth, text: label });
  const children = Array.isArray(node.children) ? node.children : [];
  for (const child of children) {
    collectStructureOutline(recordValue(child), depth + 1, lines);
  }
}

function structureNodeText(node: Record<string, unknown>) {
  const type = String(node.type || node.role || "").trim();
  const titleRecord = recordValue(node.title);
  const title = firstNonEmptyText(node.label, titleRecord?.text, node.text, node.name, node.id);
  const number = String(node.number || "").trim();
  const start = node.start_block ?? recordValue(node.range)?.start_block;
  const end = node.end_block ?? recordValue(node.range)?.end_block;
  const rangeText = start === undefined
    ? ""
    : end === undefined || end === start
    ? ` [${String(start)}]`
    : ` [${String(start)}-${String(end)}]`;
  return [number, title || type].filter(Boolean).join(" ").trim() + rangeText;
}

function structureDiffTitle(diff: Record<string, unknown>, index: number) {
  if (String(diff.type || "") === "source_scope_mismatch") return "正文范围不一致";
  const blockIndex = diff.block_index;
  if (blockIndex !== undefined && blockIndex !== null && blockIndex !== "") {
    return `块 ${String(blockIndex)}`;
  }
  return `差异 ${index + 1}`;
}

function structureDiffSummary(
  diff: Record<string, unknown>,
  before: string,
  after: string,
  changedFields: string[]
) {
  const diffType = String(diff.type || "structure_changed");
  if (diffType === "source_scope_mismatch") {
    return `共享正文范围 ${formatBlockRange(diff.source_block_range)}，当前树范围 ${formatBlockRange(diff.current_tree_block_range)}，AI 树范围 ${formatBlockRange(diff.ai_tree_block_range)}。`;
  }
  if (diffType === "child_count_changed") {
    return `子节点数量从 ${before || "0"} 变为 ${after || "0"}。`;
  }
  if (diffType === "field_changed") {
    const field = String(diff.field || changedFields[0] || "字段");
    return `${field} 从 ${before || "空"} 变为 ${after || "空"}。`;
  }
  return `${before || "空"} -> ${after || "空"}。`;
}

function diffValueSummary(value: unknown) {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (!Array.isArray(value)) {
    if (typeof value === "object") return JSON.stringify(value);
    return "";
  }
  return value
    .map((entry) => {
      const record = recordValue(entry) ?? {};
      const type = String(record.type || "").trim();
      const role = String(record.role || "").trim();
      const label = String(record.label || "").trim();
      return [label, role, type].filter(Boolean).join(" / ");
    })
    .filter(Boolean)
    .join(" | ");
}

function formatBlockRange(value: unknown) {
  if (!Array.isArray(value) || value.length < 2) return "-";
  const [start, end] = value;
  if (start == null && end == null) return "-";
  return `${String(start ?? "-")}..${String(end ?? "-")}`;
}

function formatStructureKey(key: string) {
  const labels: Record<string, string> = {
    block_start: "起始块",
    block_end: "结束块",
    block_index: "块号",
    role: "建议角色",
    owner: "归属",
    list_level: "列表层级",
    caption_target: "题注对象",
    current_role: "当前角色",
    suggested_role: "建议角色",
    caption_type: "题注类型",
    object_block: "对象块",
    binding_status: "绑定状态",
    issue_type: "疑点类型",
    severity: "等级",
    suggested_action: "建议动作",
    segment_id: "片段",
    offset: "偏移",
    before_text: "切分前",
    after_text: "切分后",
    left_role: "左侧角色",
    right_role: "右侧角色",
    right_heading_level: "右侧标题级别",
    action: "动作",
    reason: "原因",
    text: "文本",
    evidence_text: "证据"
  };
  return labels[key] ?? key;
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
