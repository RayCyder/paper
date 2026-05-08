import type { GeneratedRuleComparisonPayload, GeneratedWorkflowPayload } from "../types/workflow";

export type GeneratedVerificationStatus = "已自动解决" | "仍未解决" | "新增问题" | "源稿未检查" | "生成受阻";

export type GeneratedVerificationRow = {
  id: string;
  status: GeneratedVerificationStatus;
  source: string;
  ruleId: string;
  failureCount: string;
  blockIndexes: number[];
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
      rows.push(...toVerificationRows("已自动解决", student, item));
    }
    for (const item of itemComparison.unresolved_rules ?? []) {
      rows.push(...toVerificationRows("仍未解决", student, firstRecord(item.generated, item.source, item)));
    }
    for (const item of itemComparison.new_failed_rules ?? []) {
      rows.push(...toVerificationRows("新增问题", student, item));
    }
    for (const item of itemComparison.source_unchecked_failed_rules ?? []) {
      rows.push(...toVerificationRows("源稿未检查", student, item));
    }
  }
  return rows;
}

export function buildGenerationBlockedRows(generated: GeneratedWorkflowPayload | null) {
  const generation = firstRecord(generated?.generation);
  const status = String(generation.status ?? generated?.status ?? "");
  if (!status.includes("blocked")) return [];
  const summary = firstRecord(generation.summary);
  const reason = String(summary.reason ?? "");
  const missing = Array.isArray(summary.missing) ? summary.missing.map((item) => String(item)).filter(Boolean) : [];
  if (status.includes("missing_parse") || reason === "parse_artifacts_missing") {
    return [
      {
        id: `生成受阻:${status}:parse_artifacts_missing:${missing.join(",")}`,
        status: "生成受阻" as const,
        source: "生成前置检查",
        ruleId: "parse_artifacts_missing",
        failureCount: String(missing.length || 1),
        blockIndexes: [],
        location: "结构解析产物缺失",
        target: missing.length
          ? `缺失：${missing.map(labelMissingParseField).join("、")}`
          : "缺失：content-map / chapter-map",
        description: "生成修复版论文前必须先完成论文结构解析。请返回论文上传/解析流程重新解析，再运行规则检查和生成。"
      }
    ];
  }
  if (status.includes("structure_ai_review")) {
    const issueCount = Number(summary.blocking_structure_issue_count ?? 0);
    return [
      {
        id: `生成受阻:${status}:structure_ai_review:${issueCount}`,
        status: "生成受阻" as const,
        source: "结构复核门",
        ruleId: "structure_ai_review_blocked",
        failureCount: String(issueCount || 1),
        blockIndexes: [],
        location: "结构 AI 复核未通过",
        target: issueCount > 0 ? `待处理结构问题：${issueCount} 项` : "存在未处理结构问题",
        description: "生成修复版论文前必须先处理结构复核问题。请回到论文检查报告中的结构阻断问题，采用 AI 建议或保留原解析。"
      }
    ];
  }
  return [
    {
      id: `生成受阻:${status}`,
      status: "生成受阻" as const,
      source: "生成前置检查",
      ruleId: status || "generation_blocked",
      failureCount: "1",
      blockIndexes: [],
      location: "生成流程受阻",
      target: "需要查看生成诊断 JSON",
      description: "生成任务被后端前置门禁阻断，请根据诊断 JSON 处理后重新生成。"
    }
  ];
}

export function labelComparisonStatus(status: string, blockingRiskCount: number) {
  if (!status || status === "未验证") return "未验证";
  if (status.includes("blocked")) return "对比受阻";
  if (blockingRiskCount > 0) return "有待处理";
  if (status.includes("new")) return "有新增问题";
  if (status.includes("unresolved")) return "仍有未解决";
  if (status.includes("compared") || status.includes("passed")) return "已完成";
  return status.length > 18 ? `${status.slice(0, 18)}...` : status;
}

export function hasSourceReportMissing(comparison: GeneratedRuleComparisonPayload | null) {
  return Boolean(
    comparison?.summary?.results?.some((result) => result.skipped && result.reason === "source_format_report_missing")
  );
}

function firstRecord(...values: unknown[]): Record<string, unknown> {
  return values.find((value): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value)) ?? {};
}

function labelMissingParseField(value: string) {
  const labels: Record<string, string> = {
    content_map_path: "content-map.json",
    chapter_map_path: "chapter-map.json"
  };
  return labels[value] ?? value;
}

function toVerificationRows(status: GeneratedVerificationStatus, student: string, item: Record<string, unknown>) {
  if (item.rule_id === "figure_asset.preservation.source_image_present" && Array.isArray(item.failure_details)) {
    const failures = readFailures(item);
    return item.failure_details.map((detail, index) => {
      const singleDetail = detail && typeof detail === "object" && !Array.isArray(detail) ? detail as Record<string, unknown> : {};
      return toVerificationRow(status, student, {
        ...item,
        failure_count: 1,
        failures: failures[index] ? [failures[index]] : [],
        failure_details: [singleDetail],
        caption_text: singleDetail.caption_text ?? item.caption_text
      });
    });
  }
  return [toVerificationRow(status, student, item)];
}

function toVerificationRow(status: GeneratedVerificationStatus, student: string, item: Record<string, unknown>) {
  const ruleId = String(item.rule_id ?? "");
  const failures = readFailures(item);
  const description = buildIssueDescription(item, failures);
  const failureCount = String(item.failure_count ?? (failures.length ? failures.length : "-"));
  const blockIndexes = buildIssueBlockIndexes(item, failures);
  const location = buildIssueLocation(student, item, failures);
  const target = buildIssueTarget(item, failures, failureCount);
  return {
    id: `${status}:${student}:${ruleId}:${blockIndexes.join(",")}:${location}:${target}:${description}:${failureCount}`,
    status,
    source: student,
    ruleId,
    failureCount,
    blockIndexes,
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
  const chapterPath = buildIssueChapterPath(item, details, failures);
  const parts = [
    student !== "论文" ? `论文：${student}` : "",
    firstString(firstDetail, ["region_label"]),
    chapterPath,
    firstStringFromRecords(details, ["caption_text"]) ? `题注：${firstStringFromRecords(details, ["caption_text"])}` : "",
    readableLocationFromFailures(failures)
  ].filter(Boolean);
  return unique(parts).join(" / ") || "未提供章节定位";
}

function buildIssueTarget(item: Record<string, unknown>, failures: string[], failureCount: string) {
  const details = readFailureDetails(item);
  const chapterPath = buildIssueChapterPath(item, details, failures);
  const caption = firstString(item, [
    "caption_text",
    "caption",
    "table_caption",
    "table_title",
    "figure_caption",
    "figure_title",
    "object_title",
    "title"
  ]) || firstStringFromRecords(details, ["caption_text"]);
  const role = humanRole(firstString(item, ["role", "content_role", "caption_role"]) || firstStringFromRecords(details, ["role"]));
  const text = firstStringFromRecords(details, ["text"]) || textFromFailures(failures);
  const objectParts = [
    chapterPath || "章节：未定位（需回到结构解析确认）",
    caption ? `题注：${caption}` : "",
    text && text !== caption ? `片段：${text}` : "",
    role ? `角色：${role}` : "",
    `失败对象：${failureCount}`
  ].filter(Boolean);
  return unique(objectParts).join("；") || "需要回到结构解析确认定位";
}

function buildIssueChapterPath(item: Record<string, unknown>, details: Array<Record<string, unknown>>, failures: string[]) {
  const chapter = firstString(item, ["chapter_title", "chapterTitle", "chapter_name", "chapter", "parent_chapter_title"]) ||
    firstStringFromRecords(details, ["chapter_title", "chapter"]) ||
    firstMatch(failures, /(?:^|:)chapter(?:_title)?:([^:]+)/);
  const section = firstString(item, ["section_title", "sectionTitle", "section_name", "section", "parent_section_title", "heading_title", "heading"]) ||
    firstStringFromRecords(details, ["section_title", "section"]) ||
    firstMatch(failures, /(?:^|:)section(?:_title)?:([^:]+)/);
  const parts = [
    chapter ? `章节：${chapter}` : "",
    section ? `小节：${section}` : ""
  ].filter(Boolean);
  return parts.join(" / ");
}

function buildIssueDescription(item: Record<string, unknown>, failures: string[]) {
  const ruleDescription = firstString(item, ["rule_description", "description"]) || firstString(item, ["node_id"]) || "规则检查问题";
  const evidence = failureEvidence(failures);
  const normalizedRuleDescription = ruleDescription.replace(/[。；;,\s]+$/g, "");
  return evidence ? `${normalizedRuleDescription}。${evidence}` : normalizedRuleDescription;
}

function buildIssueBlockIndexes(item: Record<string, unknown>, failures: string[]) {
  const details = readFailureDetails(item);
  const values = [
    ...details.map((detail) => detail.block_index),
    ...details.map((detail) => detail.line_number),
    ...failures.map((failure) => firstMatch([failure], /(?:^|:)block:(\d+)(?::|$)/))
  ];
  return uniqueNumbers(values);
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

function firstStringFromRecords(items: Array<Record<string, unknown>>, keys: string[]) {
  for (const item of items) {
    const value = firstString(item, keys);
    if (value) return value;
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
    abstract_zh_keywords: "中文关键词",
    abstract_en_keywords: "英文关键词",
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
  const missingCitations = failures.map(missingBodyCitationLabel).filter(Boolean);
  if (missingCitations.length > 0) return `未引用序号：${missingCitations.join("、")}`;
  const outOfRangeCitations = failures.map(citationWithoutReferenceLabel).filter(Boolean);
  if (outOfRangeCitations.length > 0) return `越界引用：${outOfRangeCitations.join("、")}`;
  const samples = failures.slice(0, 2).map((failure) => humanizeFailure(failure)).filter(Boolean);
  return samples.length > 0 ? `示例：${samples.join("；")}` : "";
}

function citationLabel(value: string) {
  return value.startsWith("[") ? value : `[${value}]`;
}

function missingBodyCitationLabel(failure: string) {
  const match = failure.match(/^missing_body_citation:(\[[^\]]+\]|\d+)$/);
  return match ? `参考文献 ${citationLabel(match[1])}` : "";
}

function citationWithoutReferenceLabel(failure: string) {
  const match = failure.match(/^citation_without_reference:(\[[^\]]+\]|\d+)$/);
  return match ? `正文引用 ${citationLabel(match[1])}` : "";
}

function humanizeFailure(failure: string) {
  const missingCitation = missingBodyCitationLabel(failure);
  if (missingCitation) return `${missingCitation} 未在正文引用`;
  const outOfRangeCitation = citationWithoutReferenceLabel(failure);
  if (outOfRangeCitation) return `${outOfRangeCitation} 没有对应参考文献条目`;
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

function uniqueNumbers(values: unknown[]) {
  const numbers = values
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value >= 0);
  return Array.from(new Set(numbers));
}
