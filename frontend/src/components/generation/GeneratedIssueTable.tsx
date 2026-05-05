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
    return <div className="emptyPreview">{emptyText}</div>;
  }

  return (
    <div className="table">
      <div className="row generateRiskRow tableHeader">
        <span>状态</span>
        <span>定位信息</span>
        <span>规则</span>
        <span>问题对象（含章节）</span>
        <span>说明</span>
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
          <span>{item.status}</span>
          <span>{item.location}</span>
          <span>{item.ruleId}</span>
          <span>{item.target}</span>
          <span>{item.description}</span>
        </div>
      ))}
    </div>
  );
}

function rowClassName(status: GeneratedVerificationRow["status"]) {
  if (status === "新增问题") return "newIssueRow";
  if (status === "仍未解决") return "unresolvedIssueRow";
  return "resolvedIssueRow";
}
