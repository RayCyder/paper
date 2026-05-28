import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const rulesLibPath = join(root, "src/lib/rules.ts");
const ruleDrilldown = read("src/components/rules/RuleReportDrilldown.tsx");

const source = readFileSync(rulesLibPath, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
    importsNotUsedAsValues: ts.ImportsNotUsedAsValues.Remove,
    verbatimModuleSyntax: false
  },
  fileName: rulesLibPath
}).outputText;

const moduleUrl = `data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`;
const { extractRuleIssues } = await import(moduleUrl);

const expectedText = "Keywords: movie recommendation; review community platform; Spring Boot framework; MySQL database; Java language";
const actualText = "Key Words: movie recommendation; review community platform; Spring Boot framework; MySQL database; Java language";

const report = {
  batch: { status: "completed" },
  reports: [],
  engine_contract: {
    format_rules: {
      rule_issue_view_structured_fields: {
        schema_version: "rule-issue-view-structured-fields.v1",
        contract_hash: "sha256:ab5f1181ed57cf5623bdfc50c162dc8eb9475f9fdde39c25204d0f7a828de70a",
        string_parsing_allowed: false
      }
    }
  },
  issue_view: {
    schema: "paper_formater.rule_issue_view.v1",
    issue_count: 2,
    workflow_counts: { "格式问题": 2 },
    severity_counts: { "较重": 2 },
    issues: [
      {
        issue_id: "2a12ac37:abstract_en.format.keyword_separator:block-73",
        student: "2a12ac37",
        rule_id: "abstract_en.format.keyword_separator",
        rule_description: "英文关键词格式",
        status: "failed",
        severity: "较重",
        severity_rank: 1,
        workflow_group: "格式问题",
        workflow_rank: 2,
        title: "英文关键词格式不符合要求",
        location: "英文摘要 / 块 73",
        block_indexes: [73],
        original_excerpt: actualText,
        expected: `应改为“${expectedText}”。`,
        actual: `当前为“${actualText}”。`,
        evidence: actualText,
        fixability: "规则修复",
        locator_quality: "精确定位",
        reason: "英文关键词前缀应使用 Keywords:。",
        suggested_action: "按结构化 expected/actual 调整关键词前缀。",
        raw_failure: `expected=${expectedText}:actual=${actualText}`,
        failure_details: [
          {
            block_index: 73,
            line_number: 73,
            expected: expectedText,
            actual: actualText,
            text: actualText
          }
        ]
      },
      {
        issue_id: "fixture:engine-owned-text:block-88",
        student: "fixture-student",
        rule_id: "fixture.unknown_engine_owned_text",
        rule_description: "未知规则结构化文案",
        status: "failed",
        severity: "较重",
        severity_rank: 1,
        workflow_group: "格式问题",
        workflow_rank: 2,
        title: "未知规则仍显示 engine 文案",
        location: "正文 / 块 88",
        block_indexes: [88],
        original_excerpt: "Result: old wording",
        expected: "期望使用 engine issue_view expected，不解释规则 ID。",
        actual: "当前使用 engine issue_view actual，不解析 DOCX fact。",
        evidence: "engine-owned evidence",
        fixability: "规则修复",
        locator_quality: "精确定位",
        reason: "engine already normalized this issue.",
        suggested_action: "render issue_view fields directly.",
        raw_failure: "expected=should not render:actual=should not render",
        failure_details: [
          {
            block_index: 88,
            expected: "structured expected detail",
            actual: "structured actual detail",
            docx_fact_path: "raw.blocks[88].runs[0]"
          }
        ]
      }
    ]
  }
};

const issues = extractRuleIssues(report);
assertEqual(issues.length, 2, "expected two issues from backend issue_view");
const issue = issues.find((item) => item.issue_id === "2a12ac37:abstract_en.format.keyword_separator:block-73");
const unknownRuleIssue = issues.find((item) => item.issue_id === "fixture:engine-owned-text:block-88");
assertTruthy(issue, "expected English keywords issue from backend issue_view");
assertTruthy(unknownRuleIssue, "expected unknown-rule fixture from backend issue_view");

assertEqual(issue.rule_id, "abstract_en.format.keyword_separator", "rule id should be preserved");
assertEqual(issue.expected, `应改为“${expectedText}”。`, "expected text should come from engine issue_view");
assertEqual(issue.actual, `当前为“${actualText}”。`, "actual text should come from engine issue_view");
assertEqual(issue.failure_details[0].expected, expectedText, "structured expected detail should survive normalization");
assertEqual(issue.failure_details[0].actual, actualText, "structured actual detail should survive normalization");
assertIncludes(issue.raw_failure, "expected=Keywords:", "fixture keeps the colon-bearing raw failure shape");
assertNotEqual(issue.expected, "期望：Keywords。", "frontend must not use the old punctuation fallback for issue_view payloads");
assertNotIncludes(issue.expected, "actual=", "frontend must not leak raw failure fragments into issue_view expected text");
assertNotIncludes(issue.actual, "expected=", "frontend must not leak raw failure fragments into issue_view actual text");
assertIncludes(ruleDrilldown, "期望：{issue.expected}", "rules page should render normalized expected text directly");
assertIncludes(ruleDrilldown, "当前：{issue.actual}", "rules page should render normalized actual text directly");
assertNotIncludes(ruleDrilldown, "raw_failure", "rules page should not render raw failure strings when issue_view is available");
assertEqual(
  unknownRuleIssue.expected,
  "期望使用 engine issue_view expected，不解释规则 ID。",
  "unknown rule expected text should come from engine issue_view"
);
assertEqual(
  unknownRuleIssue.actual,
  "当前使用 engine issue_view actual，不解析 DOCX fact。",
  "unknown rule actual text should come from engine issue_view"
);
assertNotIncludes(
  `${unknownRuleIssue.expected}\n${unknownRuleIssue.actual}`,
  "should not render",
  "issue_view display must hide raw failure fallback when structured text exists"
);
assertEqual(
  unknownRuleIssue.failure_details[0].docx_fact_path,
  "raw.blocks[88].runs[0]",
  "DOCX fact hints should stay in structured detail data, not drive display text"
);

console.log("ok - rules issue-view structured expected/actual smoke");

function read(path) {
  return readFileSync(join(root, path), "utf8");
}

function assertIncludes(value, expected, message) {
  if (!String(value).includes(expected)) {
    throw new Error(`${message}: missing ${expected}`);
  }
}

function assertNotIncludes(value, unexpected, message) {
  if (String(value).includes(unexpected)) {
    throw new Error(`${message}: found ${unexpected}`);
  }
}

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertNotEqual(actual, unexpected, message) {
  if (actual === unexpected) {
    throw new Error(`${message}: got ${JSON.stringify(actual)}`);
  }
}

function assertTruthy(value, message) {
  if (!value) {
    throw new Error(message);
  }
}
