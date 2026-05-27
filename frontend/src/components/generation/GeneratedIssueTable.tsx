import type { GeneratedVerificationRow } from "../../lib/generation";

export function GeneratedIssueTable({
  rows,
  emptyText,
  selectedRowId,
  onSelectRow
}: {
  rows: GeneratedVerificationRow[];
  emptyText: string;
  selectedRowId?: string;
  onSelectRow?: (row: GeneratedVerificationRow) => void;
}) {
  if (rows.length === 0) {
    return (
      <div className="table generatedIssueTable generatedIssueEmptyTable">
        <div className="row generateRiskRow tableHeader">
          <span>状态</span>
          <span>位置</span>
          <span>对象</span>
          <span>规则与说明</span>
        </div>
        <div className="generatedIssueEmptyState">
          <strong>暂无问题</strong>
          <span>{emptyText}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="table generatedIssueTable">
      <div className="row generateRiskRow tableHeader">
        <span>状态</span>
        <span>位置</span>
        <span>对象</span>
        <span>规则与说明</span>
      </div>
      {rows.slice(0, 40).map((item) => (
        <div
          className={`row generateRiskRow ${rowClassName(item.status)} ${selectedRowId === item.id ? "selectedIssueRow" : ""}`}
          key={item.id}
          role={onSelectRow ? "button" : undefined}
          tabIndex={onSelectRow ? 0 : undefined}
          onClick={() => onSelectRow?.(item)}
          onKeyDown={(event) => {
            if (!onSelectRow) return;
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onSelectRow(item);
            }
          }}
        >
          <span className="issueStatusText">
            {item.status}
            {item.fixGateLabel ? <small className="issueGateText">{item.fixGateLabel}</small> : null}
          </span>
          <span>{item.location}</span>
          <span>{item.target}</span>
          <span>
            <strong>{item.ruleId || "规则问题"}</strong>
            <small>{item.description}</small>
          </span>
        </div>
      ))}
    </div>
  );
}

function rowClassName(status: GeneratedVerificationRow["status"]) {
  if (status === "新增问题") return "newIssueRow";
  if (status === "结构未对齐") return "unresolvedIssueRow";
  if (status === "生成受阻") return "unresolvedIssueRow";
  if (status === "源稿未检查") return "uncheckedIssueRow";
  if (status === "仍未解决") return "unresolvedIssueRow";
  return "resolvedIssueRow";
}
