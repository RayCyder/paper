import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";

const root = new URL("..", import.meta.url);
const sourcePath = new URL("src/lib/generation.ts", root);
const source = readFileSync(sourcePath, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
    verbatimModuleSyntax: false
  }
}).outputText;

const outDir = join(tmpdir(), "paper-web-frontend-generation-smoke");
mkdirSync(outDir, { recursive: true });
const modulePath = join(outDir, "generation.mjs");
writeFileSync(modulePath, compiled);

const { buildGeneratedVerificationRows, buildGenerationBlockedRows, labelComparisonStatus } = await import(`file://${modulePath}?t=${Date.now()}`);

const rows = buildGeneratedVerificationRows({
  status: "generated_rules_new_failures",
  summary: {
    results: [
      {
        student: "张三",
        comparison: {
          unresolved_rules: [
            {
              rule_id: "table.caption.font",
              source: {
                rule_id: "table.caption.font",
                failure_count: 1,
                failures: ["rule:table.caption.font:block:18:actual=小四:expected=五号"]
              },
              generated: {
                rule_id: "table.caption.font",
                rule_description: "表标题字体应符合模板要求。",
                failure_count: 2,
                failure_details: [
                  {
                    block_index: 18,
                    chapter_title: "第三章 系统设计",
                    section_title: "3.2 数据表设计",
                    caption_text: "表3-1 用户信息表",
                    text: "表3-1 用户信息表",
                    role: "table_caption"
                  }
                ],
                failures: ["rule:table.caption.font:block:18:actual=小四:expected=五号"]
              }
            },
            {
              rule_id: "reference_entries.content.cited_in_body",
              generated: {
                rule_id: "reference_entries.content.cited_in_body",
                rule_description: "每条参考文献都必须在正文中有对应引用，且正文引用编号不能超出参考文献范围。",
                failure_count: 1,
                failures: ["missing_body_citation:[4]"]
              }
            }
          ],
          new_failed_rules: [
            {
              rule_id: "figure.reference",
              failure_count: 1,
              chapter_title: "第四章 系统实现",
              failure_details: [
                {
                  block_index: 27,
                  section_title: "4.1 登录实现",
                  caption_text: "图4-1 登录流程图",
                  text: "图4-1 登录流程图",
                  role: "figure_caption"
                }
              ],
              failures: ["rule:figure.reference:block:27:text=缺少正文引用"]
            },
            {
              rule_id: "abstract_zh.content.keywords_in_abstract",
              rule_description: "中文摘要应概括主要技术与主要业务。",
              failure_count: 1,
              failures: [
                "block:43:ai_provider=deepseek-api:missing_keywords:教研室管理:reason:缺少直接表述"
              ],
              ai_review: {
                used: true,
                providers: ["deepseek-api"],
                results: [
                  {
                    parsed_json: {
                      issues: ["摘要缺少教研室管理的直接表述"]
                    }
                  }
                ]
              },
              ai_keyword_coverage: [
                {
                  uncovered_keywords: [
                    { keyword: "教研室管理", reason: "缺少直接表述" }
                  ]
                }
              ],
              failure_details: [
                {
                  block_index: 43,
                  chapter_title: "中文摘要",
                  text: "关键词：教研室管理",
                  role: "abstract_zh_keywords"
                }
              ]
            }
          ],
          source_unchecked_failed_rules: [
            {
              rule_id: "abstract.keyword.coverage",
              failure_count: 1,
              chapter_title: "英文摘要",
              failure_details: [
                {
                  block_index: 31,
                  chapter_title: "英文摘要",
                  text: "Key words: Online payment",
                  role: "abstract_en_keywords"
                }
              ],
              failures: ["rule:abstract.keyword.coverage:block:31:text=源报告未检查"]
            }
          ],
          resolved_rules: [
            {
              rule_id: "abstract.keyword.count",
              failure_count: 1,
              failure_details: [
                {
                  line_number: 6,
                  chapter_title: "摘要",
                  text: "关键词数量不足",
                  role: "section_body"
                }
              ]
            }
          ]
        }
      }
    ]
  }
});

assert(rows.length === 6, `expected 6 verification rows, got ${rows.length}`);

const unresolved = rows.find((item) => item.status === "仍未解决");
assert(unresolved, "missing unresolved row");
assertIncludes(unresolved.target, "章节：第三章 系统设计");
assertIncludes(unresolved.target, "小节：3.2 数据表设计");
assertIncludes(unresolved.target, "题注：表3-1 用户信息表");
assertIncludes(unresolved.target, "角色：表标题");
assertIncludes(unresolved.description, "实际「小四」");
assertIncludes(unresolved.description, "期望「五号」");
assertIncludes(unresolved.description, "对比：源稿失败 1 项，生成稿仍失败 2 项");
assert(unresolved.blockIndexes.includes(18), "unresolved row should keep block index 18");

const citationIssue = rows.find((item) => item.ruleId === "reference_entries.content.cited_in_body");
assert(citationIssue, "missing reference citation row");
assertIncludes(citationIssue.description, "未引用序号：参考文献 [4]");
assertIncludes(citationIssue.description, "原因：参考文献表中存在条目编号，但正文未出现对应引用编号");
assertIncludes(citationIssue.target, "参考文献引用关系");
assert(!citationIssue.target.includes("章节：未定位"), "reference citation target should not show fake missing chapter location");
assert(!citationIssue.description.includes("。。"), "reference citation row should not duplicate punctuation");
assert(!citationIssue.description.includes("missing body citation"), "reference citation row should not expose raw failure text");

const created = rows.find((item) => item.status === "新增问题");
assert(created, "missing new failure row");
assertIncludes(created.target, "章节：第四章 系统实现");
assertIncludes(created.target, "小节：4.1 登录实现");
assertIncludes(created.target, "题注：图4-1 登录流程图");
assertIncludes(created.target, "角色：图标题");
assert(created.blockIndexes.includes(27), "new failure row should keep block index 27");

const aiIssue = rows.find((item) => item.ruleId === "abstract_zh.content.keywords_in_abstract");
assert(aiIssue, "missing AI assisted comparison row");
assertIncludes(aiIssue.description, "AI复核：deepseek-api");
assertIncludes(aiIssue.description, "AI未覆盖关键词：教研室管理");
assertIncludes(aiIssue.description, "AI结论：摘要缺少教研室管理的直接表述");
assert(aiIssue.blockIndexes.includes(43), "AI row should keep block index 43");

const sourceUnchecked = rows.find((item) => item.status === "源稿未检查");
assert(sourceUnchecked, "missing source unchecked row");
assertIncludes(sourceUnchecked.target, "章节：英文摘要");
assertIncludes(sourceUnchecked.target, "角色：英文关键词");
assert(sourceUnchecked.blockIndexes.includes(31), "source unchecked row should keep block index 31");

const resolved = rows.find((item) => item.status === "已自动解决");
assert(resolved, "missing resolved row");
assertIncludes(resolved.target, "章节：摘要");
assertIncludes(resolved.target, "角色：正文段落");

assert(labelComparisonStatus("generated_rules_compared", 0) === "已完成", "expected compared status to be complete");
assert(labelComparisonStatus("generated_rules_new_failures", 1) === "有待处理", "expected blocking risk to take precedence");

const blockedRows = buildGenerationBlockedRows({
  status: "generation_blocked_by_missing_parse",
  generation: {
    status: "generation_blocked_by_missing_parse",
    summary: {
      reason: "parse_artifacts_missing",
      missing: ["content_map_path", "chapter_map_path"]
    }
  }
});
assert(blockedRows.length === 1, `expected one blocked generation row, got ${blockedRows.length}`);
assert(blockedRows[0].status === "生成受阻", "blocked row should be visible as a blocking issue");
assertIncludes(blockedRows[0].target, "content-map.json");
assertIncludes(blockedRows[0].target, "chapter-map.json");
assertIncludes(blockedRows[0].description, "重新解析");

console.log("generation lib smoke passed");

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function assertIncludes(value, expected) {
  assert(String(value).includes(expected), `expected ${JSON.stringify(value)} to include ${JSON.stringify(expected)}`);
}
