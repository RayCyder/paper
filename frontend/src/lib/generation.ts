import type { GeneratedRuleComparisonPayload } from "../types/workflow";

export type GeneratedVerificationStatus = "已自动解决" | "仍未解决" | "新增问题";

export type GeneratedVerificationRow = {
  id: string;
  status: GeneratedVerificationStatus;
  source: string;
  ruleId: string;
  failureCount: string;
  location: string;
  target: string;
  description: string;
};

export function buildGeneratedVerificationRows(comparison: GeneratedRuleComparisonPayload | null) {
  const rows: GeneratedVerificationRow[] = [];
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

export function labelComparisonStatus(status: string, blockingRiskCount: number) {
  if (!status || status === "未验证") return "未验证";
  if (blockingRiskCount > 0) return "有待处理";
  if (status.includes("new")) return "有新增问题";
  if (status.includes("unresolved")) return "仍有未解决";
  if (status.includes("compared") || status.includes("passed")) return "已完成";
  return status.length > 18 ? `${status.slice(0, 18)}...` : status;
}

function firstRecord(...values: unknown[]): Record<string, unknown> {
  return values.find((value): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value)) ?? {};
}

function toVerificationRow(status: GeneratedVerificationStatus, student: string, item: Record<string, unknown>) {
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
