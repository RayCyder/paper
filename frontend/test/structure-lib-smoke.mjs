import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";

const root = new URL("..", import.meta.url);
const sourcePath = new URL("src/lib/structure.ts", root);
const source = readFileSync(sourcePath, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
    verbatimModuleSyntax: false
  }
}).outputText;

const outDir = join(tmpdir(), "paper-web-frontend-structure-smoke");
mkdirSync(outDir, { recursive: true });
const modulePath = join(outDir, "structure.mjs");
writeFileSync(modulePath, compiled);

const {
  buildPaperStructureTreeFromArtifactTree,
  canAiReviewStructureTargetType,
  extractChapterStructureGateItems,
  extractResolvedStructureReviewItems,
  extractStructureReviewItems,
  isChapterStructureGateReady,
  isResolvedStructureAiReview,
  listBlockFromContentItem,
  structureAiReviewForItem,
  structureAiReviewForReviewId,
  structureAiReviewLookupKeys
} = await import(`file://${modulePath}?t=${Date.now()}`);

assertEqual(canAiReviewStructureTargetType("abstract_zh"), true, "expected Chinese abstract to support AI review");
assertEqual(canAiReviewStructureTargetType("abstract_en"), true, "expected English abstract to support AI review");
assertEqual(
  JSON.stringify(structureAiReviewLookupKeys("paper_structure_tree:chapters[4].sections[1].subsections[1]")),
  JSON.stringify([
    "paper_structure_tree:chapters[4].sections[1].subsections[1]",
    "content:paper_structure_tree:chapters[4].sections[1].subsections[1]"
  ]),
  "expected content review lookup keys"
);
const prefixedReview = { suggestion: { verdict: "suggest_change", reason: "列表结构应采用 AI 结果。" } };
assertEqual(
  structureAiReviewForReviewId(
    { "content:paper_structure_tree:chapters[4].sections[1].subsections[1]": prefixedReview },
    "paper_structure_tree:chapters[4].sections[1].subsections[1]"
  ),
  prefixedReview,
  "expected unprefixed overlay review id to resolve stored content review"
);
assertEqual(
  structureAiReviewForItem(
    { "content:paper_structure_tree:chapters[4].sections[1].subsections[1]": prefixedReview },
    {
      review_id: "paper_structure_tree:chapters[4].sections[1].subsections[1]",
      source: "paper_structure_tree",
      path: "chapters[4].sections[1].subsections[1]",
      object_type: "subsection",
      text: "4.1.1 用户管理"
    }
  ),
  prefixedReview,
  "expected single-item adopt path to resolve content-prefixed AI review from overlay item"
);
assertEqual(
  isResolvedStructureAiReview({ suggestion: { result: "no_change", verdict: "keep_current", requires_user_confirmation: false } }),
  true,
  "expected no-change AI review to be treated as resolved"
);
assertEqual(
  isResolvedStructureAiReview({ suggestion: { result: "needs_change", verdict: "suggest_change", requires_user_confirmation: true } }),
  false,
  "expected changed AI review to remain actionable"
);

const [chapter] = buildPaperStructureTreeFromArtifactTree({
  root: {
    type: "document",
    children: [
      {
        id: "ch-4",
        type: "chapter",
        role: "chapter_heading",
        number: "4",
        title: "系统实现",
        range: { start_block: 280, end_block: 306 },
        children: [
          {
            id: "list-para-0285-para-0288",
            type: "list",
            role: "body_list",
            list_type: "ordered",
            range: { start_block: 285, end_block: 288 },
            items: [
              {
                id: "li-para-0285",
                type: "list_item",
                label: "1.",
                text: "构建用户-物品矩阵： 扫描数据库中用户的收藏行为，将每个用户的兴趣量化。"
              },
              {
                id: "li-para-0286",
                type: "list_item",
                label: "2.",
                text: "计算用户相似度： 引入皮尔逊相关系数公式。"
              },
              {
                id: "li-para-0287",
                type: "list_item",
                label: "3.",
                text: "邻居召回与预测： 寻找与当前用户兴趣最接近的前 K 个邻居用户。"
              },
              {
                id: "li-para-0288",
                type: "list_item",
                label: "4.",
                text: "排序输出： 按照相似度权重对这些电影进行排序。"
              }
            ]
          }
        ]
      }
    ]
  }
});

assert(chapter, "expected chapter node");
assertEqual(chapter.items.length, 1, "expected list content item");
const [listItem] = chapter.items;
assertIncludes(listItem.text, "构建用户-物品矩阵");
assertIncludes(listItem.text, "排序输出");
assertEqual(listItem.paragraphTexts.length, 4, "expected list paragraph lines");

const listBlock = listBlockFromContentItem(listItem);
assert(listBlock, "expected rendered list block");
assertEqual(listBlock.ordered, true, "expected ordered list");
assertEqual(listBlock.items.length, 4, "expected four rendered list entries");
assertIncludes(listBlock.items[2], "邻居召回与预测");

const overlayPayload = {
  structure_tree: {
    review_overlay: {
      content_review_items: [
        {
          review_id: "paper_structure_tree:chapters[0].sections[0]",
          target: { path: "chapters[0].sections[0]", target_type: "section", title: "1.1 背景" },
          status: "needs_confirmation",
          verdict: "keep_current",
          requires_user_confirmation: true,
          reason: "当前结构正确",
        },
        {
          review_id: "paper_structure_tree:chapters[0].sections[1]",
          target: { path: "chapters[0].sections[1]", target_type: "section", title: "1.2 问题" },
          status: "needs_confirmation",
          verdict: "suggest_change",
          requires_user_confirmation: true,
          reason: "需要拆出表格结构",
          review_notes: ["block-20 表格被误标为 paragraph，应改为 table。"],
          current_subtree: { unit: { type: "section", content: { children: [{ type: "paragraph" }, { type: "paragraph" }] } } },
          ai_subtree: { unit: { type: "section", content: { children: [{ type: "paragraph" }, { type: "table" }] } } },
          structure_tree_compare: {
            status: "changed",
            diffs: [{ type: "field_changed", field: "type", before: "paragraph", after: "table" }]
          },
        },
        {
          review_id: "paper_structure_tree:chapters[0].sections[2]",
          target: { path: "chapters[0].sections[2]", target_type: "section", title: "1.3 旧产物" },
          status: "needs_confirmation",
          verdict: "suggest_change",
          requires_user_confirmation: true,
          reason: "旧 overlay 缺少 current_subtree，但 consensus 中有可恢复的 compare。",
          current_subtree: {},
          ai_subtree: { unit: { type: "section", content: { children: [{ type: "table" }] } } },
          consensus: {
            regex_vs_ai_compare: {
              status: "changed",
              before: { structure_tree: { unit: { type: "section", content: { children: [{ type: "paragraph" }] } } } },
              after: { structure_tree: { unit: { type: "section", content: { children: [{ type: "table" }] } } } },
              diffs: [{ type: "field_changed", field: "type", before: "paragraph", after: "table" }]
            }
          },
        },
      ],
    },
  },
};
const pendingOverlayItems = extractStructureReviewItems(overlayPayload);
assertEqual(pendingOverlayItems.length, 2, "expected no-change overlay review to be hidden from pending list");
assertIncludes(pendingOverlayItems[0].text, "1.2 问题");
assertEqual(pendingOverlayItems[0].evidence.review_notes[0], "block-20 表格被误标为 paragraph，应改为 table。", "expected overlay review notes");
assertEqual(pendingOverlayItems[0].evidence.structure_tree_compare.status, "changed", "expected overlay compare status");
assertEqual(pendingOverlayItems[0].evidence.current_subtree.unit.content.children[1].type, "paragraph", "expected current subtree");
assertEqual(pendingOverlayItems[0].evidence.ai_subtree.unit.content.children[1].type, "table", "expected ai subtree");
assertEqual(pendingOverlayItems[1].evidence.structure_tree_compare.before.structure_tree.unit.content.children[0].type, "paragraph", "expected legacy compare before tree");
const resolvedOverlayItems = extractResolvedStructureReviewItems(overlayPayload);
assertEqual(resolvedOverlayItems.length, 1, "expected historical no-change overlay to be resolved");
assertIncludes(resolvedOverlayItems[0].text, "1.1 背景");

const compactGatePayload = {
  session: {
    structure_ai_review_gate: {
      gate_status: "blocked",
      issue_count: 2,
    },
  },
  chapter_structure_phase: {
    ready: false,
    gate_status: "blocked",
    issue_count: 2,
    gate: {
      issues: [
        {
          issue_id: "structure-ai-review:holistic:para-0332",
          review_id: "holistic:para-0332",
          path: "ch-4-1-4",
          title: "结构复核需确认：subsection_heading 4.1.4 电影资讯管理 - 结构角色识别不一致",
          status: "blocked_by_structure_ai_review",
          block_indexes: [332, 332],
        },
        {
          issue_id: "structure-ai-review:holistic:para-0338",
          review_id: "holistic:para-0338",
          path: "ch-4-1-5",
          title: "结构复核需确认：subsection_heading 4.1.5 电影助手管理 - 结构角色识别不一致",
          status: "blocked_by_structure_ai_review",
          block_indexes: [338, 338],
        },
      ],
    },
  },
};
assertEqual(
  isChapterStructureGateReady(compactGatePayload),
  false,
  "expected blocked gate to stay in chapter gate review even when payload has phase data"
);
const compactGateItems = extractChapterStructureGateItems(compactGatePayload);
assertEqual(compactGateItems.length, 2, "expected compact chapter gate issues to remain visible");
assertEqual(compactGateItems[0].review_id, "holistic:para-0332", "expected compact review id");
assertEqual(compactGateItems[0].path, "ch-4-1-4", "expected compact issue path");
assertEqual(compactGateItems[0].index, 332, "expected compact issue block index");
assertIncludes(compactGateItems[0].text, "4.1.4 电影资讯管理");

const detailedContentBlockedPayload = {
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
          structure_tree_compare: { status: "changed", diffs: [] },
        },
      ],
    },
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
          title: "章节内容复核需确认：模块硬件选型",
          status: "blocked_by_structure_ai_review",
          block_indexes: [101, 104],
        },
      ],
    },
  },
};
assertEqual(
  isChapterStructureGateReady(detailedContentBlockedPayload),
  false,
  "expected detailed content review issue to keep structure gate actionable"
);
const detailedContentGateItems = extractChapterStructureGateItems(detailedContentBlockedPayload);
assertEqual(detailedContentGateItems.length, 1, "expected blocked detailed content issue to be visible");
assertEqual(
  detailedContentGateItems[0].review_id,
  "paper_structure_tree:chapters[1].sections[2].subsections[1]",
  "expected current content gate review id to take precedence over stale overlay item"
);
assertIncludes(detailedContentGateItems[0].text, "模块硬件选型");

assertEqual(
  isChapterStructureGateReady({ chapter_structure_phase: { ready: true, gate_status: "ready", issue_count: 0 } }),
  true,
  "expected ready zero-issue phase to enter detailed structure workspace"
);

const realTreePath = new URL(
  "../backend/.data/sessions/8c2d37c4-9238-4202-a323-88c71296e7ee/artifacts/协同过滤推荐算法的电影推荐与评论社区平台-202604122124/paper-structure-tree.json",
  root
);
if (existsSync(realTreePath)) {
  const realTree = JSON.parse(readFileSync(realTreePath, "utf8"));
  const realNodes = buildPaperStructureTreeFromArtifactTree(realTree);
  const realHits = [];
  collectItems(realNodes, (item) => {
    const text = `${item.text}\n${item.paragraphTexts.join("\n")}`;
    if (text.includes("构建用户-物品矩阵") || text.includes("排序输出")) {
      realHits.push({ item, listBlock: listBlockFromContentItem(item) });
    }
  });
  assertEqual(realHits.length, 1, "expected real session list node to be visible");
  assertEqual(realHits[0].listBlock?.items.length, 4, "expected real session list entries");
  assertIncludes(realHits[0].listBlock?.items[0], "构建用户-物品矩阵");
  assertIncludes(realHits[0].listBlock?.items[3], "排序输出");
}

console.log("structure lib smoke checks passed");

function collectItems(nodes, visit) {
  nodes.forEach((node) => {
    node.items.forEach(visit);
    collectItems(node.children, visit);
  });
}

function assert(value, message) {
  if (!value) throw new Error(message);
}

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertIncludes(value, expected) {
  if (!String(value).includes(expected)) {
    throw new Error(`expected ${JSON.stringify(value)} to include ${JSON.stringify(expected)}`);
  }
}
