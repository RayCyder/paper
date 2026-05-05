import { JsonPreview, Metric } from "../components/common";
import type { FormatRuleCatalogItem, FormatRuleCatalogPayload } from "../types/workflow";

export function RuleCatalogPage({
  catalog,
  onReload,
  onBack
}: {
  catalog: FormatRuleCatalogPayload | null;
  onReload: () => void;
  onBack: () => void;
}) {
  const items = catalog?.items ?? [];
  const visibleItems = items.slice(0, 80);

  return (
    <div className="panel">
      <div className="panelHeader">
        <div>
          <h2>格式规则库</h2>
          <p className="panelLead">辅助工作区的只读目录。这里帮助理解正式规则覆盖，不运行当前论文检查。</p>
        </div>
        <div className="actions">
          <button type="button" onClick={onBack}>返回规则检查</button>
          <button type="button" onClick={onReload}>刷新规则库</button>
        </div>
      </div>

      <section className="catalogBoundary" aria-label="规则库页面边界">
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
      </section>

      <section className="ruleCatalogList" aria-label="规则条目只读目录">
        <div className="sectionHeader">
          <h3>规则条目</h3>
          <span className="issueMeta">展示前 {visibleItems.length} 条；用于浏览覆盖范围，不用于编辑规则。</span>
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
