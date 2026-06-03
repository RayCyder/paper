import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const root = new URL("..", import.meta.url);

function transpile(path) {
  return ts.transpileModule(readFileSync(new URL(path, root), "utf8"), {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
      verbatimModuleSyntax: false
    }
  }).outputText;
}

const outDir = join(fileURLToPath(root), ".tmp-structure-page-gate-smoke");
mkdirSync(outDir, { recursive: true });

const structureLib = transpile("src/lib/structure.ts");
const common = transpile("src/components/common.tsx");
const tokenUsage = transpile("src/lib/tokenUsage.ts");
const structurePage = transpile("src/pages/StructurePage.tsx")
  .replace("../components/common", "./common.mjs")
  .replace("../lib/structure", "./structure.mjs")
  .replace("../lib/tokenUsage", "./tokenUsage.mjs");

writeFileSync(join(outDir, "structure.mjs"), structureLib);
writeFileSync(join(outDir, "common.mjs"), common);
writeFileSync(join(outDir, "tokenUsage.mjs"), tokenUsage);
writeFileSync(join(outDir, "StructurePage.mjs"), structurePage);

const { StructurePage } = await import(`file://${join(outDir, "StructurePage.mjs")}?t=${Date.now()}`);

const decisions = [];
const structurePayload = {
  session: {
    session_id: "84cae8f3-042b-47b7-a4ab-3e5269b7f4dc",
    workflow_stage_state: {
      current_stage: "structure",
      recommended_stage: "structure",
      gates: {
        structure: {
          status: "blocked",
          ready: false,
          blockers: ["structure_review_pending"]
        }
      }
    }
  },
  structure_tree: {
    review_overlay: {
      chapter_review_items: [
        {
          review_id: "holistic:para-0105",
          target: { path: "ch-2-3-3", target_type: "subsection_heading", title: "2.3.3 软件总体设计" },
          status: "needs_confirmation",
          verdict: "suggest_change",
          requires_user_confirmation: true,
          reason: "历史整体结构复核项不应覆盖当前 gate issue。",
          current_subtree: { unit: { type: "subsection", title: "2.3.3 软件总体设计" } },
          ai_subtree: { unit: { type: "subsection", title: "2.3.3 软件总体设计" } },
          structure_tree_compare: { status: "changed", diffs: [] }
        }
      ]
    }
  },
  chapter_structure_phase: {
    stage: "detailed_structure_review",
    ready: true,
    gate_status: "blocked",
    issue_count: 1,
    gate: {
      gate_status: "blocked",
      issue_count: 1,
      issues: [
        {
          issue_id: "structure-content-ai-review:paper_structure_tree:chapters[1].sections[2].subsections[1]",
          review_id: "paper_structure_tree:chapters[1].sections[2].subsections[1]",
          path: "chapters[1].sections[2].subsections[1]",
          title: "章节内容复核需确认：成绩统计分析模块实现",
          status: "blocked_by_structure_ai_review",
          block_indexes: []
        }
      ]
    }
  },
  structure_ai_review_previews: {
    "content:paper_structure_tree:chapters[1].sections[2].subsections[1]": {
      status: "suggested",
      suggestion: {
        review_id: "paper_structure_tree:chapters[1].sections[2].subsections[1]",
        review_kind: "chapter_content_node_role_review_v3",
        verdict: "suggest_change",
        result: "needs_change",
        reason: "AI 返回结构区间树，已转换为本地结构段。",
        target: {
          source: "paper_structure_tree",
          path: "chapters[1].sections[2].subsections[1]",
          target_type: "subsection",
          title: "成绩统计分析模块实现"
        },
        structure_tree_compare: {
          status: "changed",
          compare_mode: "tree_diff",
          shared_source_content: {
            block_range: [264, 272],
            source_blocks: [
              { block_index: 268, role: "body", visible_text: "成绩分析实现代码如下：" },
              {
                block_index: 269,
                role: "body",
                object_kind: "TABLE",
                visible_text: "def get_exam_stats(exam_id): records = ExamRecord.query.filter_by(exam_id=exam_id).all()"
              },
              { block_index: 271, role: "figure_body", visible_text: "[image:obj-0271-001]" }
            ]
          },
          before: {
            structure_tree: {
              unit: {
                type: "subsection",
                content: {
                  children: [
                    { type: "paragraph", source_refs: [{ block_index: 268, paragraph_id: "para-0268" }], text_hint: "成绩分析实现代码如下：" },
                    {
                      type: "table",
                      source_refs: [{ block_index: 269, paragraph_id: "para-0269" }],
                      text_hint: "def get_exam_stats(exam_id): records = ExamRecord.query.filter_by(exam_id=exam_id).all()"
                    }
                  ]
                }
              }
            }
          },
          after: {
            structure_tree: {
              unit: {
                type: "subsection",
                content: {
                  children: [
                    { type: "paragraph", source_refs: [{ block_index: 268, paragraph_id: "para-0268" }], text_hint: "成绩分析实现代码如下：" },
                    {
                      type: "code_table",
                      source_refs: [{ block_index: 269, paragraph_id: "para-0269" }],
                      text_hint: "def get_exam_stats(exam_id): records = ExamRecord.query.filter_by(exam_id=exam_id).all()"
                    }
                  ]
                }
              }
            }
          },
          diffs: [{ type: "field_changed", path: "$.children[1]", field: "type", before: "table", after: "code_table" }]
        },
        structure_tree: {
          unit: {
            type: "subsection",
            content: {
              children: [
                { type: "paragraph", source_refs: [{ block_index: 268, paragraph_id: "para-0268" }], text_hint: "成绩分析实现代码如下：" },
                {
                  type: "code_table",
                  source_refs: [{ block_index: 269, paragraph_id: "para-0269" }],
                  text_hint: "def get_exam_stats(exam_id): records = ExamRecord.query.filter_by(exam_id=exam_id).all()"
                }
              ]
            }
          }
        }
      }
    }
  }
};

const html = renderToStaticMarkup(
  React.createElement(StructurePage, {
    structure: structurePayload,
    engineContract: null,
    canConfirm: true,
    onReload: () => undefined,
    onSelectKeepItems: (items) => decisions.push(["bulk_keep", items.map((item) => item.review_id)]),
    onSelectAiItems: (items) => decisions.push(["bulk_ai", items.map((item) => item.review_id)]),
    onConfirmStructure: (items) => decisions.push(["confirm", items.map((item) => item.review_id)]),
    onOpenNextStage: () => undefined,
    onExportRevisionMarks: () => undefined,
    onDraftMark: () => undefined,
    onAiReview: () => undefined,
    decisions: {},
    aiReviews: {
      ...(structurePayload.structure_ai_review_previews ?? {})
    },
    acceptance: null,
    application: {
      status: "structure_confirmation_applied",
      gate_status: "ready"
    },
    revisionMarks: null,
    lastTask: null,
    taskHistory: [],
    autoRefresh: false,
    onDecisionChange: (item, status, options) => decisions.push(["single", item.review_id, status, options]),
    loadingActions: {}
  })
);

try {
  assertIncludes(html, "章节内容复核需确认：成绩统计分析模块实现");
  assertIncludes(html, "成绩统计分析模块实现");
  assertIncludes(html, "结构复核阻断：1 条");
  assertIncludes(html, "块 269");
  assertIncludes(html, "当前：表");
  assertIncludes(html, "AI：代码表");
  assertIncludes(html, "def get_exam_stats");
  assertNotIncludes(html, "2.3.3 软件总体设计");
  assertNotIncludes(html, "结构已确认并进入后续阶段，结构决策按钮已锁定。");
  console.log("structure page gate smoke passed.");
} finally {
  rmSync(outDir, { recursive: true, force: true });
}

function assertIncludes(haystack, needle) {
  if (!haystack.includes(needle)) {
    throw new Error(`expected rendered structure page to include ${JSON.stringify(needle)}`);
  }
}

function assertNotIncludes(haystack, needle) {
  if (haystack.includes(needle)) {
    throw new Error(`expected rendered structure page to omit ${JSON.stringify(needle)}`);
  }
}
