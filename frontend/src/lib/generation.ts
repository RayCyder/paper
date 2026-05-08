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
  aiEvidence?: string;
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
      rows.push(...toVerificationRows("仍未解决", student, item));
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
  const displayItem = displayRecordForComparisonItem(item);
  if (displayItem.rule_id === "figure_asset.preservation.source_image_present" && Array.isArray(displayItem.failure_details)) {
    const failures = readFailures(displayItem);
    return displayItem.failure_details.map((detail, index) => {
      const singleDetail = detail && typeof detail === "object" && !Array.isArray(detail) ? detail as Record<string, unknown> : {};
      return toVerificationRow(status, student, {
        ...displayItem,
        failure_count: 1,
        failures: failures[index] ? [failures[index]] : [],
        failure_details: [singleDetail],
        caption_text: singleDetail.caption_text ?? displayItem.caption_text
      });
    });
  }
  return [toVerificationRow(status, student, displayItem)];
}

function displayRecordForComparisonItem(item: Record<string, unknown>) {
  const generated = firstRecord(item.generated);
  const source = firstRecord(item.source);
  if (!generated.rule_id && !source.rule_id) return item;
  return {
    ...source,
    ...generated,
    rule_id: generated.rule_id ?? source.rule_id ?? item.rule_id,
    source_failure_count: source.failure_count,
    generated_failure_count: generated.failure_count,
    source_failures: readFailures(source),
    generated_failures: readFailures(generated),
    source_failure_details: readFailureDetails(source),
    generated_failure_details: readFailureDetails(generated)
  };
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
    description,
    aiEvidence: buildAiEvidence(item)
  };
}

function readFailures(item: Record<string, unknown>) {
  return Array.isArray(item.failures) ? item.failures.map((value) => String(value)).filter(Boolean) : [];
}

function buildIssueLocation(student: string, item: Record<string, unknown>, failures: string[]) {
  const details = readFailureDetails(item);
  const firstDetail = details[0] ?? {};
  const chapterPath = buildIssueChapterPath(item, details, failures);
  const ruleId = firstString(item, ["rule_id"]);
  const parts = [
    student !== "论文" ? `论文：${student}` : "",
    ruleId === "reference_entries.content.cited_in_body" ? "参考文献" : "",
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
  const ruleId = firstString(item, ["rule_id"]);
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
  const fallbackChapter = ruleId === "reference_entries.content.cited_in_body" ? "" : "章节：未定位（需回到结构解析确认）";
  const objectParts = [
    ruleId === "reference_entries.content.cited_in_body" ? "参考文献引用关系" : "",
    chapterPath || fallbackChapter,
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
  const diagnosis = failureDiagnosis(item, failures);
  const aiEvidence = buildAiEvidence(item);
  const comparison = comparisonEvidence(item);
  const normalizedRuleDescription = ruleDescription.replace(/[。；;,\s]+$/g, "");
  return [normalizedRuleDescription, diagnosis, evidence, aiEvidence, comparison].filter(Boolean).join("。");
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
    database_table: "表格",
    blank: "空段落",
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
  const missingKeywords = failures.map(keywordMissingFromAbstractLabel).filter(Boolean);
  if (missingKeywords.length > 0) return `未被摘要正文支撑的关键词：${missingKeywords.join("、")}`;
  const figureBindings = failures.map(figureBindingLabel).filter(Boolean);
  if (figureBindings.length > 0) return `图文绑定失败：${figureBindings.join("；")}`;
  const captionFormats = failures.map(captionFormatLabel).filter(Boolean);
  if (captionFormats.length > 0) return `题注格式差异：${captionFormats.join("；")}`;
  const continuedCaptions = failures.map(continuedCaptionLabel).filter(Boolean);
  if (continuedCaptions.length > 0) return `续表题注格式差异：${continuedCaptions.join("；")}`;
  const samples = failures.slice(0, 2).map((failure) => humanizeFailure(failure)).filter(Boolean);
  return samples.length > 0 ? `示例：${samples.join("；")}` : "";
}

function failureDiagnosis(item: Record<string, unknown>, failures: string[]) {
  const ruleId = firstString(item, ["rule_id"]);
  if (ruleId.includes("keywords_in_abstract")) {
    return "原因：关键词列表中的部分词没有在摘要正文中逐字出现或被规则判定为缺少明确语义支撑";
  }
  if (ruleId === "figure_body.binding.nearby_figure_caption") {
    return "原因：被检查对象进入了图对象绑定规则，但相邻位置没有图标题，或只找到了表标题；若该块实际是表格/续表，应修正结构角色，若实际是图片，应补齐相邻图标题";
  }
  if (ruleId === "figure_caption.numbering.figure_prefix") {
    return "原因：图编号和标题正文之间缺少规则要求的空格";
  }
  if (ruleId === "reference_entries.content.cited_in_body") {
    return "原因：参考文献表中存在条目编号，但正文未出现对应引用编号";
  }
  if (failures.some((failure) => failure.includes("continued_caption_prefix_expected"))) {
    return "原因：续表题注没有使用规则要求的前缀格式";
  }
  return "";
}

function comparisonEvidence(item: Record<string, unknown>) {
  const source = firstString(item, ["source_failure_count"]);
  const generated = firstString(item, ["generated_failure_count"]);
  if (!source && !generated) return "";
  if (source && generated && source !== generated) return `对比：源稿失败 ${source} 项，生成稿仍失败 ${generated} 项`;
  return `对比：生成稿仍保留源稿中的 ${generated || source} 项失败`;
}

function buildAiEvidence(item: Record<string, unknown>) {
  const aiReview = firstRecord(item.ai_review);
  const used = String(aiReview.used ?? "").toLowerCase() === "true";
  const providers = Array.isArray(aiReview.providers) ? aiReview.providers.map((value) => String(value)).filter(Boolean) : [];
  const coverage = Array.isArray(item.ai_keyword_coverage) ? item.ai_keyword_coverage : [];
  const uncovered = coverage
    .flatMap((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
      const keywords = (entry as Record<string, unknown>).uncovered_keywords;
      return Array.isArray(keywords)
        ? keywords.map((keyword) => firstString(keyword && typeof keyword === "object" && !Array.isArray(keyword) ? keyword as Record<string, unknown> : {}, ["keyword"])).filter(Boolean)
        : [];
    });
  const resultIssues = Array.isArray(aiReview.results)
    ? aiReview.results.flatMap((entry) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
        const parsed = firstRecord((entry as Record<string, unknown>).parsed_json);
        const issues = parsed.issues;
        if (Array.isArray(issues)) return issues.map((value) => String(value)).filter(Boolean);
        const reason = firstString(parsed, ["reason", "diagnosis"]);
        return reason ? [reason] : [];
      })
    : [];
  const parts = [
    used ? `AI复核：${providers.length ? providers.join("、") : "已执行"}` : "",
    uncovered.length ? `AI未覆盖关键词：${unique(uncovered).slice(0, 4).join("、")}` : "",
    resultIssues.length ? `AI结论：${unique(resultIssues).slice(0, 2).join("；")}` : ""
  ].filter(Boolean);
  return parts.join("；");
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

function keywordMissingFromAbstractLabel(failure: string) {
  const keyword = firstMatch([failure], /(?:^|:)keyword_not_in_abstract:([^:]+)/);
  return keyword ? `「${keyword}」` : "";
}

function figureBindingLabel(failure: string) {
  if (!failure.includes("missing_caption_role=figure_caption")) return "";
  const block = firstMatch([failure], /(?:^|:)block:(\d+)(?::|$)/);
  const captionRole = firstMatch([failure], /nearby_caption_role=([^:]+)/);
  const captionBlock = firstMatch([failure], /caption_block=(\d+)/);
  const captionText = firstMatch([failure], /caption_text=([^:]+)/);
  if (captionText) {
    return `块 ${block || "?"} 附近只匹配到${humanRole(captionRole)}块 ${captionBlock || "?"}「${captionText}」`;
  }
  if (failure.includes("nearby_caption_not_found")) return `块 ${block || "?"} 附近未找到图标题`;
  return "";
}

function captionFormatLabel(failure: string) {
  if (!failure.includes("figure_caption_number_format_invalid")) return "";
  const actual = firstMatch([failure], /(?:^|:)actual=([^:]+)/);
  const expected = firstMatch([failure], /(?:^|:)expected=([^:]+)/);
  if (!actual && !expected) return "";
  return `当前「${actual || "未识别"}」，应为「${expected || "规则格式"}」`;
}

function continuedCaptionLabel(failure: string) {
  const expected = firstMatch([failure], /continued_caption_prefix_expected=([^:]+)/);
  const text = firstMatch([failure], /(?:^|:)text=([^:]+)/);
  if (!expected && !text) return "";
  return `当前「${text || "未识别"}」，应以前缀「${expected || "续表表"}」开头`;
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
