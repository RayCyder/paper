import { JsonPreview, Metric } from "../components/common";
import type { GeneratedRuleComparisonPayload, GeneratedWorkflowPayload, PreviewPayload } from "../types/workflow";

export function GeneratePage({
  generated,
  preview,
  downloadUrl,
  canDownload,
  canPreview,
  onGenerate
}: {
  generated: GeneratedWorkflowPayload | null;
  preview: PreviewPayload | null;
  downloadUrl: string;
  canDownload: boolean;
  canPreview: boolean;
  onGenerate: () => void;
  onPreview: () => void;
}) {
  const comparison = generated?.comparison ?? null;
  const verificationRows = buildGeneratedVerificationRows(comparison);
  const unresolvedRows = verificationRows.filter((item) => item.status === "仍未解决");
  const newRows = verificationRows.filter((item) => item.status === "新增问题");
  const resolvedRows = verificationRows.filter((item) => item.status === "已自动解决");
  const blockingRows = [...unresolvedRows, ...newRows];
  const blockingRiskCount = unresolvedRows.length + newRows.length;
  const generatedReady = Boolean(generated);
  const downloadReady = Boolean(preview?.summary?.download_ready || canDownload);
  const generationStatus = String(generated?.status ?? (generatedReady ? "已生成" : "未生成"));
  const comparisonStatus = String(comparison?.status ?? "未验证");
  const comparisonLabel = labelComparisonStatus(comparisonStatus, blockingRiskCount);
  const readinessText =
    !comparison
      ? "生成后会自动重新解析和检查生成稿，用对比结果确认格式问题是否被模板生成消除。"
    : blockingRiskCount === 0
        ? "生成后规则对比没有发现未解决或新增问题，可以结合验收结果下载。"
      : blockingRiskCount > 0
        ? "生成后仍有未解决或新增问题，下载前需要回到源论文、结构解析或规则检查继续处理。"
        : "生成后对比已完成。";

  return (
    <div className="panel">
      <div className="panelHeader">
        <div>
          <h2>生成下载</h2>
          <p className="panelLead">生成 DOCX 后优先查看仍未解决和新增问题，确认风险后再下载。</p>
        </div>
        <div className="actions">
          <button type="button" onClick={onGenerate} disabled={!canPreview}>
            生成论文
          </button>
          <a className={canDownload ? "buttonLink" : "buttonLink disabled"} href={canDownload ? downloadUrl : undefined}>
            下载 DOCX
          </a>
        </div>
      </div>
      <section className="generateStatusGrid issueFirstGrid" aria-label="生成后问题与产物状态">
        <div className={blockingRiskCount > 0 ? "generateReadiness blocked" : "generateReadiness"}>
          <span className="eyebrow">生成后验证</span>
          <strong>{comparison ? `${blockingRiskCount} 个需处理问题` : "等待生成后验证"}</strong>
          <p>{readinessText}</p>
          <div className="metrics compactMetrics">
            <Metric label="仍未解决" value={unresolvedRows.length || "-"} />
            <Metric label="新增问题" value={newRows.length || "-"} />
            <Metric label="已自动解决" value={resolvedRows.length || "-"} />
            <Metric label="对比状态" value={comparisonLabel} />
          </div>
        </div>
        <div className="generateReadiness">
          <span className="eyebrow">产物状态</span>
          <strong>{downloadReady ? "可下载" : generatedReady ? "已生成，待确认风险" : "等待生成"}</strong>
          <p>在线预览暂时隐藏；下载前以生成后规则对比、验收摘要和未解决/新增问题清单为准。</p>
          <div className="metrics compactMetrics">
            <Metric label="生成记录" value={generationStatus} />
            <Metric label="下载状态" value={downloadReady ? "可下载" : "不可下载"} />
            <Metric label="问题总数" value={blockingRiskCount || "-"} />
            <Metric label="预览状态" value="暂不展示" />
          </div>
        </div>
      </section>
      <section className="subpanel priorityIssuePanel">
        <div className="panelHeader compactHeader">
          <div>
            <h3>未解决与新增问题</h3>
            <p className="panelLead">下载前优先处理这些问题；已自动解决的问题折叠在下方诊断区。</p>
          </div>
          <span className={blockingRiskCount > 0 ? "statusPill blocked" : "statusPill ok"}>
            {blockingRiskCount > 0 ? `${blockingRiskCount} 个待处理` : "暂无待处理"}
          </span>
        </div>
        {blockingRows.length > 0 ? (
          <div className="table">
            <div className="row generateRiskRow tableHeader">
              <span>状态</span>
              <span>定位信息</span>
              <span>规则</span>
              <span>问题对象</span>
              <span>说明</span>
            </div>
            {blockingRows.slice(0, 40).map((item) => (
              <div className={`row generateRiskRow ${item.status === "新增问题" ? "newIssueRow" : "unresolvedIssueRow"}`} key={item.id}>
                <span>{item.status}</span>
                <span>{item.location}</span>
                <span>{item.ruleId}</span>
                <span>{item.target}</span>
                <span>{item.description}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="emptyPreview">生成后规则对比没有发现仍未解决或新增问题。</div>
        )}
      </section>
      {resolvedRows.length > 0 && (
        <section className="subpanel">
          <details>
            <summary>已自动解决问题</summary>
            <div className="table">
              <div className="row generateRiskRow tableHeader">
                <span>状态</span>
                <span>定位信息</span>
                <span>规则</span>
                <span>问题对象</span>
                <span>说明</span>
              </div>
              {resolvedRows.slice(0, 40).map((item) => (
                <div className="row generateRiskRow resolvedIssueRow" key={item.id}>
                  <span>{item.status}</span>
                  <span>{item.location}</span>
                  <span>{item.ruleId}</span>
                  <span>{item.target}</span>
                  <span>{item.description}</span>
                </div>
              ))}
            </div>
          </details>
        </section>
      )}
      <details className="rawStructure">
        <summary>生成诊断 JSON</summary>
        <JsonPreview value={generated ?? {}} />
      </details>
    </div>
  );
}

function labelComparisonStatus(status: string, blockingRiskCount: number) {
  if (!status || status === "未验证") return "未验证";
  if (blockingRiskCount > 0) return "有待处理";
  if (status.includes("new")) return "有新增问题";
  if (status.includes("unresolved")) return "仍有未解决";
  if (status.includes("compared") || status.includes("passed")) return "已完成";
  return status.length > 18 ? `${status.slice(0, 18)}...` : status;
}

function buildGeneratedVerificationRows(comparison: GeneratedRuleComparisonPayload | null) {
  const rows: Array<{
    id: string;
    status: "已自动解决" | "仍未解决" | "新增问题";
    source: string;
    ruleId: string;
    failureCount: string;
    location: string;
    target: string;
    description: string;
  }> = [];
  for (const result of comparison?.summary?.results ?? []) {
    const student = String(result.student ?? "论文");
    const itemComparison = result.comparison ?? {};
    for (const item of itemComparison.resolved_rules ?? []) {
      rows.push(toVerificationRow("已自动解决", student, item));
    }
    for (const item of itemComparison.unresolved_rules ?? []) {
      rows.push(toVerificationRow("仍未解决", student, firstRecord(item.generated, item.source, item)));
    }
    for (const item of itemComparison.new_failed_rules ?? []) {
      rows.push(toVerificationRow("新增问题", student, item));
    }
  }
  return rows;
}

function firstRecord(...values: unknown[]): Record<string, unknown> {
  return values.find((value): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value)) ?? {};
}

function toVerificationRow(status: "已自动解决" | "仍未解决" | "新增问题", student: string, item: Record<string, unknown>) {
  const ruleId = String(item.rule_id ?? "");
  const failures = readFailures(item);
  const description = buildIssueDescription(item, failures);
  const failureCount = String(item.failure_count ?? (failures.length ? failures.length : "-"));
  const location = buildIssueLocation(student, item, failures);
  const target = buildIssueTarget(item, failures, failureCount);
  return {
    id: `${status}:${student}:${ruleId}:${location}:${target}:${description}:${failureCount}`,
    status,
    source: student,
    ruleId,
    failureCount,
    location,
    target,
    description
  };
}

function readFailures(item: Record<string, unknown>) {
  return Array.isArray(item.failures) ? item.failures.map((value) => String(value)).filter(Boolean) : [];
}

function buildIssueLocation(student: string, item: Record<string, unknown>, failures: string[]) {
  const details = readFailureDetails(item);
  const firstDetail = details[0] ?? {};
  const parts = [
    student !== "论文" ? `论文：${student}` : "",
    firstString(firstDetail, ["region_label"]),
    firstString(item, ["chapter_title", "chapterTitle", "chapter_name", "chapter", "parent_chapter_title"]) ||
      firstString(firstDetail, ["chapter_title", "chapter"]),
    firstString(item, ["section_title", "sectionTitle", "section_name", "section", "parent_section_title", "heading_title", "heading"]) ||
      firstString(firstDetail, ["section_title", "section"]),
    firstString(firstDetail, ["caption_text"]) ? `题注：${firstString(firstDetail, ["caption_text"])}` : "",
    readableLocationFromFailures(failures)
  ].filter(Boolean);
  return unique(parts).join(" / ") || "未提供章节定位";
}

function buildIssueTarget(item: Record<string, unknown>, failures: string[], failureCount: string) {
  const details = readFailureDetails(item);
  const firstDetail = details[0] ?? {};
  const caption = firstString(item, [
    "caption_text",
    "caption",
    "table_caption",
    "table_title",
    "figure_caption",
    "figure_title",
    "object_title",
    "title"
  ]) || firstString(firstDetail, ["caption_text"]);
  const role = humanRole(firstString(item, ["role", "content_role", "caption_role"]) || firstString(firstDetail, ["role"]));
  const text = firstString(firstDetail, ["text"]) || textFromFailures(failures);
  const objectParts = [
    caption ? `题注：${caption}` : "",
    text && text !== caption ? `片段：${text}` : "",
    role ? `角色：${role}` : "",
    `失败对象：${failureCount}`
  ].filter(Boolean);
  return unique(objectParts).join("；") || "需要回到结构解析确认定位";
}

function buildIssueDescription(item: Record<string, unknown>, failures: string[]) {
  const ruleDescription = firstString(item, ["rule_description", "description"]) || firstString(item, ["node_id"]) || "规则检查问题";
  const evidence = failureEvidence(failures);
  return evidence ? `${ruleDescription}。${evidence}` : ruleDescription;
}

function firstString(item: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = item[key];
    if (value === undefined || value === null) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return "";
}

function readFailureDetails(item: Record<string, unknown>) {
  return Array.isArray(item.failure_details)
    ? item.failure_details.filter((value): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value))
    : [];
}

function humanRole(role: string) {
  const cleaned = role.trim();
  if (!cleaned) return "";
  const tokens = cleaned.split(/\s+/);
  const lastToken = tokens[tokens.length - 1] ?? cleaned;
  const labels: Record<string, string> = {
    table_caption: "表标题",
    figure_caption: "图标题",
    table_body: "表格",
    figure_body: "图片",
    code_table: "代码框",
    section_body: "正文段落",
    subsection_body: "正文段落",
    chapter_lead_text: "章节正文"
  };
  return labels[lastToken] ?? cleaned;
}

function readableLocationFromFailures(failures: string[]) {
  const chapter = firstMatch(failures, /(?:^|:)chapter:([^:]+)/);
  const section = firstMatch(failures, /(?:^|:)section:([^:]+)/);
  const parts = [
    chapter ? `章节 ${chapter}` : "",
    section ? `小节 ${section}` : ""
  ].filter(Boolean);
  return parts.join(" / ");
}

function textFromFailures(failures: string[]) {
  return firstMatch(failures, /(?:^|:)text=([^:]+)/) || firstMatch(failures, /(?:^|:)actual=([^:]+)/) || "";
}

function failureEvidence(failures: string[]) {
  const samples = failures.slice(0, 2).map((failure) => humanizeFailure(failure)).filter(Boolean);
  return samples.length > 0 ? `示例：${samples.join("；")}` : "";
}

function humanizeFailure(failure: string) {
  const text = firstMatch([failure], /(?:^|:)text=([^:]+)/);
  const actual = firstMatch([failure], /(?:^|:)actual=([^:]+)/);
  const expected = firstMatch([failure], /(?:^|:)expected=([^:]+)/);
  const reason = failure
    .split(":")
    .find((part) => part && !part.startsWith("block") && !part.includes("=") && !/^\d+$/.test(part));
  const parts = [
    reason ? reason.replace(/_/g, " ") : "",
    text ? `文本「${text}」` : "",
    actual ? `实际「${actual}」` : "",
    expected ? `期望「${expected}」` : ""
  ].filter(Boolean);
  return parts.join("，") || failure.slice(0, 120);
}

function firstMatch(values: string[], pattern: RegExp) {
  for (const value of values) {
    const match = value.match(pattern);
    if (match?.[1]) return match[1].trim().slice(0, 120);
  }
  return "";
}

function unique(values: string[]) {
  return Array.from(new Set(values));
}
