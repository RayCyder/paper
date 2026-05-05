import { JsonPreview } from "../components/common";
import { RuleCatalogSummary } from "../components/rules/RuleCatalogSummary";
import type { FormatRuleCatalogPayload } from "../types/workflow";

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

  return (
    <div className="panel">
      <div className="panelHeader">
        <div>
          <h2>格式规则库</h2>
          <p className="panelLead">只读参考页。规则维护不属于论文检查主流程。</p>
        </div>
        <div className="actions">
          <button type="button" onClick={onBack}>返回规则检查</button>
          <button type="button" onClick={onReload}>刷新规则库</button>
        </div>
      </div>
      <RuleCatalogSummary catalog={catalog} />
      <div className="table">
        {items.slice(0, 60).map((item, index) => (
          <div className="row ruleCatalogRow" key={`${item.rule_id ?? item.node_id ?? index}`}>
            <span>{String(item.rule_id ?? "")}</span>
            <span>{String(item.category ?? "")}</span>
            <span>{String(item.level ?? "")}</span>
            <span>{String(item.check_method_type ?? "")}</span>
            <span>{String(item.execution_policy?.ai_usage ?? "")}</span>
            <span>{String(item.description ?? "")}</span>
          </div>
        ))}
      </div>
      <details className="rawStructure">
        <summary>规则库原始摘要 JSON</summary>
        <JsonPreview value={catalog?.summary ?? {}} />
      </details>
    </div>
  );
}
