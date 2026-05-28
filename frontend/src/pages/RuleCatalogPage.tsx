import { useState } from "react";
import { JsonPreview, LoadingButton, Metric } from "../components/common";
import type { EngineContractPayload, FormatRuleCatalogItem, FormatRuleCatalogPayload } from "../types/workflow";

export function RuleCatalogPage({
  engineContract,
  catalog,
  onReloadEngineContract,
  onReload,
  onOpenRule,
  onDraftRule,
  onBack,
  loadingActions
}: {
  engineContract: EngineContractPayload | null;
  catalog: FormatRuleCatalogPayload | null;
  onReloadEngineContract: () => void;
  onReload: () => void;
  onOpenRule: (ruleId: string) => void;
  onDraftRule: (description: string, options: { nodeId?: string; category?: string; level?: string }) => void;
  onBack: () => void;
  loadingActions: Record<string, boolean>;
}) {
  const items = catalog?.items ?? [];
  const [query, setQuery] = useState("");
  const [description, setDescription] = useState("");
  const [nodeId, setNodeId] = useState("section_body");
  const [category, setCategory] = useState("content");
  const [level, setLevel] = useState("required");
  const normalizedQuery = query.trim().toLowerCase();
  const visibleItems = items
    .filter((item) => {
      if (!normalizedQuery) return true;
      return [
        item.rule_id,
        item.node_id,
        item.category,
        item.level,
        item.description,
        item.check_method_type,
        item.execution_policy?.ai_usage,
        item.ai_readiness?.readiness
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(normalizedQuery));
    })
    .slice(0, 80);

  return (
    <div className="panel">
      <div className="panelHeader">
        <div>
          <h2>格式规则库</h2>
          <p className="panelLead">辅助工作区的只读目录。这里帮助理解正式规则覆盖，不运行当前论文检查。</p>
        </div>
        <div className="actions">
          <button type="button" onClick={onBack}>返回规则检查</button>
          <LoadingButton
            type="button"
            onClick={onReloadEngineContract}
            loading={loadingActions["rules.engineContract.reload"]}
            loadingLabel="刷新中"
          >
            刷新引擎契约
          </LoadingButton>
          <LoadingButton
            type="button"
            onClick={onReload}
            loading={loadingActions["rules.catalog.reload"]}
            loadingLabel="刷新中"
          >
            刷新规则库
          </LoadingButton>
        </div>
      </div>

      <section className="ruleManagementFlow" aria-label="规则管理主流程">
        <div>
          <span>1</span>
          <strong>搜索规则</strong>
          <p>先在规则列表定位规则，查看覆盖范围和执行方式。</p>
        </div>
        <div>
          <span>2</span>
          <strong>编辑详情</strong>
          <p>进入规则详情页修改完整 JSON，由引擎校验后保存。</p>
        </div>
        <div>
          <span>3</span>
          <strong>新增草案</strong>
          <p>用自然语言生成草案，再进入详情页补齐规则字段。</p>
        </div>
        <div>
          <span>4</span>
          <strong>测试规则</strong>
          <p>在当前检查报告解析数据上运行单条规则。</p>
        </div>
      </section>

      <section className="catalogBoundary compactBoundary" aria-label="规则库页面边界">
        <div>
          <span>本页只做</span>
          <strong>查看正式规则覆盖、执行方式、AI 使用方式和修复覆盖。</strong>
        </div>
        <div>
          <span>本页不做</span>
          <strong>不检查当前论文、不生成修复队列、不写入正式规则库。</strong>
        </div>
        <div>
          <span>完成后</span>
          <strong>返回规则检查页运行当前论文报告，或进入主动标记治理候选。</strong>
        </div>
      </section>

      <section className="subpanel ruleCreatePanel" aria-label="规则新增">
        <div className="sectionHeader">
          <div>
            <h3>新增规则</h3>
            <p>用自然语言描述规则，系统会辅助生成可编辑 JSON 草案；保存前仍必须通过引擎契约校验。</p>
          </div>
        </div>
        <div className="ruleCreateGrid">
          <label>
            <span>自然语言描述</span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="例如：中文摘要正文中的英文和数字最终应使用 Times New Roman。"
              rows={4}
            />
          </label>
          <label>
            <span>目标节点</span>
            <input value={nodeId} onChange={(event) => setNodeId(event.target.value)} />
          </label>
          <label>
            <span>分类</span>
            <input value={category} onChange={(event) => setCategory(event.target.value)} />
          </label>
          <label>
            <span>等级</span>
            <select value={level} onChange={(event) => setLevel(event.target.value)}>
              <option value="required">required</option>
              <option value="recommended">recommended</option>
              <option value="warning">warning</option>
            </select>
          </label>
          <LoadingButton
            type="button"
            onClick={() => onDraftRule(description, { nodeId, category, level })}
            disabled={!description.trim()}
            loading={loadingActions["rules.draft.create"]}
            loadingLabel="生成中"
          >
            AI辅助生成规则草案
          </LoadingButton>
        </div>
      </section>

      <details className="engineContractPanel" aria-label="引擎契约健康检查">
        <summary>
          <span>规则库诊断</span>
          <strong>{engineContract?.status === "ok" ? "可用" : "待检查"}</strong>
        </summary>
        <div className="sectionHeader compactHeader">
          <div>
            <h3>引擎契约健康检查</h3>
            <p>只读展示后端汇总的模板、格式规则、修复 DSL 和执行器状态；本页不解释规则定义。</p>
          </div>
          <span className={`statusPill ${engineContract?.status === "ok" ? "ok" : "blocked"}`}>
            {engineContract?.status === "ok" ? "可用" : "待检查"}
          </span>
        </div>
        <div className="catalogOverview">
          <div className="subpanel">
            <h3>前置条件</h3>
            <div className="metrics compactMetrics">
              <Metric label="模板" value={checkLabel(engineContract?.checks?.template_exists)} />
              <Metric label="格式规则" value={checkLabel(engineContract?.checks?.format_rules_valid)} />
              <Metric label="修复 DSL" value={checkLabel(engineContract?.checks?.fix_definition_valid)} />
              <Metric label="修复执行器" value={checkLabel(engineContract?.checks?.fix_execution_supported)} />
            </div>
          </div>
          <div className="subpanel">
            <h3>规则与修复摘要</h3>
            <div className="metrics compactMetrics">
              <Metric label="规则数" value={engineContract?.format_rules?.rule_count} />
              <Metric label="规则问题" value={engineContract?.format_rules?.validation?.issue_count} />
              <Metric label="修复方案" value={engineContract?.fix_catalog?.rule_count} />
              <Metric label="不支持修复" value={engineContract?.fix_execution?.unsupported_count} />
            </div>
          </div>
          <div className="subpanel">
            <h3>规则问题视图结构化字段</h3>
            <div className="metrics compactMetrics">
              <Metric label="定义" value={engineContract?.format_rules?.rule_issue_view_structured_fields?.definition_id} />
              <Metric label="schema" value={engineContract?.format_rules?.rule_issue_view_structured_fields?.schema_version} />
              <Metric label="状态" value={engineContract?.format_rules?.rule_issue_view_structured_fields?.status} />
              <Metric label="来源字段" value={engineContract?.format_rules?.rule_issue_view_structured_fields?.source} />
              <Metric label="issue schema" value={engineContract?.format_rules?.rule_issue_view_structured_fields?.issue_view_schema} />
              <Metric label="结构化字段" value={engineContract?.format_rules?.rule_issue_view_structured_fields?.structured_field_count} />
              <Metric label="显示必需字段" value={engineContract?.format_rules?.rule_issue_view_structured_fields?.required_display_field_count} />
              <Metric label="明细优先级" value={engineContract?.format_rules?.rule_issue_view_structured_fields?.detail_priority_count} />
              <Metric label="种子规则" value={engineContract?.format_rules?.rule_issue_view_structured_fields?.seed_rule_id_count} />
              <Metric label="禁字符串解析" value={checkLabel(engineContract?.format_rules?.rule_issue_view_structured_fields?.string_parsing_allowed === false)} />
              <Metric label="契约指纹" value={engineContract?.format_rules?.rule_issue_view_structured_fields?.contract_hash} />
              <Metric label="校验算法" value={engineContract?.format_rules?.rule_issue_view_structured_fields?.checksum_algorithm} />
            </div>
          </div>
          <div className="subpanel">
            <h3>修复 DSL 执行契约</h3>
            <div className="metrics compactMetrics">
              <Metric label="状态" value={engineContract?.fix_dsl_contract?.status} />
              <Metric label="预览后应用" value={engineContract?.fix_dsl_contract?.auto_apply_after_preview_count} />
              <Metric label="AI 审批" value={engineContract?.fix_dsl_contract?.ai_approval_required_count} />
              <Metric label="人工审批" value={engineContract?.fix_dsl_contract?.human_approval_required_count} />
            </div>
          </div>
          <div className="subpanel">
            <h3>结构解析契约</h3>
            <div className="metrics compactMetrics">
              <Metric label="结构产物" value={engineContract?.structure?.artifact_count} />
              <Metric label="证据产物" value={engineContract?.structure?.evidence_artifact_count} />
              <Metric label="解析阶段" value={engineContract?.structure?.parse_phase_count} />
              <Metric label="确认门禁" value={engineContract?.structure?.review_gate_count} />
            </div>
          </div>
          <div className="subpanel">
            <h3>自然段落拆分契约</h3>
            <div className="metrics compactMetrics">
              <Metric label="schema" value={engineContract?.structure?.paragraph_units?.schema_version} />
              <Metric label="拆分模型" value={engineContract?.structure?.paragraph_units?.split_model_schema_version} />
              <Metric label="模型指纹" value={engineContract?.structure?.paragraph_units?.split_model_hash} />
              <Metric label="边界源" value={engineContract?.structure?.paragraph_units?.split_boundary_source_count} />
              <Metric label="独立对象" value={engineContract?.structure?.paragraph_units?.independent_object_kind_count} />
              <Metric label="禁止项" value={engineContract?.structure?.paragraph_units?.split_forbidden_count} />
              <Metric label="计数字段" value={engineContract?.structure?.paragraph_units?.summary_field} />
            </div>
          </div>
          <div className="subpanel">
            <h3>结构树媒体拆分候选</h3>
            <div className="metrics compactMetrics">
              <Metric label="schema" value={engineContract?.structure?.paper_structure_tree?.media_split_candidates?.schema_version} />
              <Metric label="索引" value={engineContract?.structure?.paper_structure_tree?.media_split_candidates?.index_name} />
              <Metric label="候选来源" value={engineContract?.structure?.paper_structure_tree?.media_split_candidates?.candidate_source} />
              <Metric label="稳定字段" value={engineContract?.structure?.paper_structure_tree?.media_split_candidates?.stable_field_count} />
              <Metric label="禁正文段" value={engineContract?.structure?.paper_structure_tree?.media_split_candidates?.forbidden_body_text_field_count} />
              <Metric label="状态值" value={engineContract?.structure?.paper_structure_tree?.media_split_candidates?.status_value_count} />
              <Metric label="索引指纹" value={engineContract?.structure?.paper_structure_tree?.media_split_candidates?.index_model_hash} />
              <Metric label="校验算法" value={engineContract?.structure?.paper_structure_tree?.media_split_candidates?.checksum_algorithm} />
            </div>
          </div>
          <div className="subpanel">
            <h3>结构树媒体绑定拆分来源</h3>
            <div className="metrics compactMetrics">
              <Metric label="schema" value={engineContract?.structure?.paper_structure_tree?.media_binding_split_summary?.schema_version} />
              <Metric label="索引" value={engineContract?.structure?.paper_structure_tree?.media_binding_split_summary?.index_name} />
              <Metric label="来源路径" value={engineContract?.structure?.paper_structure_tree?.media_binding_split_summary?.source_path} />
              <Metric label="拆分来源" value={engineContract?.structure?.paper_structure_tree?.media_binding_split_summary?.split_source} />
              <Metric label="稳定字段" value={engineContract?.structure?.paper_structure_tree?.media_binding_split_summary?.stable_field_count} />
              <Metric label="source block" value={engineContract?.structure?.paper_structure_tree?.media_binding_split_summary?.source_block_field_count} />
              <Metric label="禁正文段" value={engineContract?.structure?.paper_structure_tree?.media_binding_split_summary?.forbidden_body_text_field_count} />
              <Metric label="索引指纹" value={engineContract?.structure?.paper_structure_tree?.media_binding_split_summary?.index_model_hash} />
              <Metric label="校验算法" value={engineContract?.structure?.paper_structure_tree?.media_binding_split_summary?.checksum_algorithm} />
            </div>
          </div>
          <div className="subpanel">
            <h3>生成复检定位 Markdown 展示限制</h3>
            <div className="metrics compactMetrics">
              <Metric label="定义" value={engineContract?.generated_format?.locator_attribution_markdown_display?.definition_id} />
              <Metric label="schema" value={engineContract?.generated_format?.locator_attribution_markdown_display?.schema_version} />
              <Metric label="状态" value={engineContract?.generated_format?.locator_attribution_markdown_display?.status} />
              <Metric label="来源字段" value={engineContract?.generated_format?.locator_attribution_markdown_display?.source} />
              <Metric label="Markdown 输出" value={engineContract?.generated_format?.locator_attribution_markdown_display?.markdown_output_count} />
              <Metric label="boundary 上限" value={engineContract?.generated_format?.locator_attribution_markdown_display?.boundary_fact_id_max_visible} />
              <Metric label="溢出标记" value={engineContract?.generated_format?.locator_attribution_markdown_display?.overflow_indicator} />
              <Metric label="原始 JSON" value={engineContract?.generated_format?.locator_attribution_markdown_display?.raw_json_field} />
            </div>
          </div>
          <div className="subpanel">
            <h3>生成复检人工整改契约</h3>
            <div className="metrics compactMetrics">
              <Metric label="定义" value={engineContract?.generated_format?.manual_resolution_plan?.definition_id} />
              <Metric label="schema" value={engineContract?.generated_format?.manual_resolution_plan?.schema_version} />
              <Metric label="状态" value={engineContract?.generated_format?.manual_resolution_plan?.status} />
              <Metric label="来源字段" value={engineContract?.generated_format?.manual_resolution_plan?.source} />
              <Metric label="JSON 输出" value={engineContract?.generated_format?.manual_resolution_plan?.json_output_count} />
              <Metric label="Markdown 输出" value={engineContract?.generated_format?.manual_resolution_plan?.markdown_output_count} />
              <Metric label="分组字段" value={engineContract?.generated_format?.manual_resolution_plan?.group_field_count} />
              <Metric label="必需分组字段" value={engineContract?.generated_format?.manual_resolution_plan?.required_group_field_count} />
              <Metric label="后验收来源" value={engineContract?.generated_format?.manual_resolution_plan?.post_check_source} />
              <Metric label="契约指纹" value={engineContract?.generated_format?.manual_resolution_plan?.plan_contract_hash} />
            </div>
          </div>
          <div className="subpanel">
            <h3>模板填充契约</h3>
            <div className="metrics compactMetrics">
              <Metric label="封面字段" value={engineContract?.template?.fixed_cover_field_count} />
              <Metric label="签名槽位" value={engineContract?.template?.required_signature_slot_count} />
              <Metric label="保留对象" value={engineContract?.template?.preserved_native_object_count} />
              <Metric label="构建步骤" value={engineContract?.template?.construction_step_count} />
              <Metric label="交付门禁" value={engineContract?.template?.delivery_gate_count} />
              <Metric label="输出产物" value={engineContract?.template?.output_artifact_count} />
            </div>
          </div>
          <div className="subpanel">
            <h3>AI 能力契约</h3>
            <div className="metrics compactMetrics">
              <Metric label="结构车道" value={engineContract?.ai_capability?.structure_lane_count} />
              <Metric label="AI 规则" value={engineContract?.ai_capability?.ai_rule_count} />
              <Metric label="AI 主判定" value={engineContract?.ai_capability?.ai_primary_rule_count} />
              <Metric label="AI 填充修复" value={engineContract?.ai_capability?.ai_template_fill_lane_count} />
            </div>
          </div>
          <div className="subpanel">
            <h3>AI 规则入库门禁</h3>
            <div className="metrics compactMetrics">
              <Metric label="状态" value={engineContract?.ai_rule_readiness?.status} />
              <Metric label="规则数" value={engineContract?.ai_rule_readiness?.rule_count} />
              <Metric label="设计问题" value={sumCatalogCounts(engineContract?.ai_rule_readiness?.issue_counts)} />
              <Metric label="治理告警" value={sumCatalogCounts(engineContract?.ai_rule_readiness?.warning_counts)} />
            </div>
          </div>
          <CatalogDistribution title="修复风险分布" items={catalogEntries(engineContract?.fix_catalog?.risk_counts)} />
          <CatalogDistribution title="修复执行车道" items={catalogEntries(engineContract?.fix_execution?.execution_lane_counts)} />
          <CatalogDistribution title="修复审批门禁" items={catalogEntries(engineContract?.fix_dsl_contract?.approval_policy_counts)} />
          <CatalogDistribution title="修复后置复查" items={catalogEntries(engineContract?.fix_dsl_contract?.post_check_counts)} />
          <CatalogDistribution title="规则判定车道" items={catalogEntries(engineContract?.format_rules?.analysis_lane_counts)} />
          <CatalogDistribution title="规则修复意图" items={catalogEntries(engineContract?.format_rules?.fix_intent_lane_counts)} />
          <CatalogDistribution title="结构产物阶段" items={catalogEntries(engineContract?.structure?.artifact_phase_counts)} />
          <CatalogDistribution title="AI 能力判定车道" items={catalogEntries(engineContract?.ai_capability?.analysis_lane_counts)} />
          <CatalogDistribution title="AI 能力使用方式" items={catalogEntries(engineContract?.ai_capability?.ai_usage_counts)} />
          <CatalogDistribution title="AI 能力就绪状态" items={catalogEntries(engineContract?.ai_capability?.readiness_counts)} />
          <CatalogDistribution title="AI 规则执行引擎" items={catalogEntries(engineContract?.ai_rule_readiness?.engine_counts)} />
          <CatalogDistribution title="AI 规则治理告警" items={catalogEntries(engineContract?.ai_rule_readiness?.warning_counts)} />
          <CatalogDistribution title="模板填充车道" items={catalogEntries(engineContract?.template?.fill_lane_counts)} />
          <CatalogDistribution title="模板生成门禁" items={catalogEntries(engineContract?.template?.gate_policy_counts)} />
        </div>
      </details>

      <section className="catalogOverview" aria-label="规则库目录分布">
        <div className="subpanel">
          <h3>规则库概览</h3>
          <div className="metrics compactMetrics">
            <Metric label="规则数" value={catalog?.summary?.rule_count ?? catalog?.rule_count} />
            <Metric label="节点数" value={catalog?.summary?.node_count} />
            <Metric label="修复覆盖" value={catalog?.summary?.repair_covered_rule_count} />
            <Metric label="未覆盖" value={catalog?.summary?.repair_uncovered_rule_count} />
          </div>
        </div>
        <CatalogDistribution title="分类目录" items={catalogEntries(catalog?.summary?.category_counts)} />
        <CatalogDistribution title="执行方式" items={catalogEntries(catalog?.summary?.check_method_counts)} />
        <CatalogDistribution title="AI 使用方式" items={catalogEntries(catalog?.summary?.ai_usage_counts)} />
        <CatalogDistribution title="AI 就绪状态" items={catalogEntries(catalog?.summary?.readiness_counts)} />
        <CatalogDistribution title="判定车道" items={catalogEntries(catalog?.summary?.analysis_lane_counts)} />
        <CatalogDistribution title="修复意图" items={catalogEntries(catalog?.summary?.fix_intent_lane_counts)} />
        <CatalogDistribution title="后置复查" items={catalogEntries(catalog?.summary?.post_check_policy_counts)} />
      </section>

      <section className="ruleCatalogList" aria-label="规则条目只读目录">
        <div className="sectionHeader">
          <div>
            <h3>规则条目</h3>
            <span className="issueMeta">展示 {visibleItems.length} / {items.length} 条；用于浏览覆盖范围，编辑需进入详情页。</span>
          </div>
          <label className="ruleSearchBox">
            <span>搜索规则</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="输入 rule_id、节点、分类、描述或执行方式"
            />
          </label>
        </div>
        <div className="ruleCatalogCards">
          {visibleItems.map((item, index) => (
            <article className="ruleCatalogCard" key={`${item.rule_id ?? item.node_id ?? index}`}>
              <div className="ruleCatalogCardHeader">
                <strong>{String(item.rule_id ?? "未命名规则")}</strong>
                <span>{repairCoverageLabel(item)}</span>
              </div>
              <p>{String(item.description ?? "暂无描述")}</p>
              <dl>
                <div>
                  <dt>分类</dt>
                  <dd>{String(item.category ?? "-")}</dd>
                </div>
                <div>
                  <dt>等级</dt>
                  <dd>{String(item.level ?? "-")}</dd>
                </div>
                <div>
                  <dt>结构节点</dt>
                  <dd>{String(item.node_id ?? "-")}</dd>
                </div>
                <div>
                  <dt>执行策略</dt>
                  <dd>{executionLabel(item)}</dd>
                </div>
                <div>
                  <dt>AI 使用</dt>
                  <dd>{String(item.execution_policy?.ai_usage ?? "-")}</dd>
                </div>
                <div>
                  <dt>就绪状态</dt>
                  <dd>{String(item.ai_readiness?.readiness ?? "-")}</dd>
                </div>
              </dl>
              <button
                type="button"
                className="secondaryAction"
                disabled={!item.rule_id}
                onClick={() => item.rule_id && onOpenRule(item.rule_id)}
              >
                查看/编辑规则详情
              </button>
            </article>
          ))}
          {!visibleItems.length && (
            <div className="emptyState">规则库尚未加载。点击刷新规则库读取正式定义。</div>
          )}
        </div>
      </section>

      <details className="rawStructure">
        <summary>规则库原始摘要 JSON</summary>
        <JsonPreview value={catalog?.summary ?? {}} />
      </details>
    </div>
  );
}

function CatalogDistribution({ title, items }: { title: string; items: Array<[string, unknown]> }) {
  return (
    <div className="catalogDistribution">
      <h3>{title}</h3>
      <div>
        {items.slice(0, 8).map(([label, count]) => (
          <p key={label}>
            <span>{label}</span>
            <strong>{String(count ?? 0)}</strong>
          </p>
        ))}
        {!items.length && <p><span>暂无数据</span><strong>-</strong></p>}
      </div>
    </div>
  );
}

function catalogEntries(counts: Record<string, unknown> | undefined): Array<[string, unknown]> {
  return Object.entries(counts ?? {}).sort((left, right) => Number(right[1] ?? 0) - Number(left[1] ?? 0));
}

function checkLabel(value: boolean | undefined): string {
  if (value === true) return "通过";
  if (value === false) return "失败";
  return "-";
}

function sumCatalogCounts(counts: Record<string, unknown> | undefined): number {
  return Object.values(counts ?? {}).reduce<number>((total, value) => total + Number(value ?? 0), 0);
}

function executionLabel(item: FormatRuleCatalogItem): string {
  const method = String(item.check_method_type ?? "-");
  const engine = String(item.execution_policy?.engine ?? "");
  if (!engine) return method;
  return `${method} / ${engine}`;
}

function repairCoverageLabel(item: FormatRuleCatalogItem): string {
  if (item.repair_coverage?.covered) {
    const count = item.repair_coverage.fix_rule_count ?? item.repair_coverage.fix_rules?.length ?? 0;
    return `已覆盖 ${count} 个修复方案`;
  }
  return "暂无正式修复";
}
