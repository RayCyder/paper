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
  extractResolvedStructureReviewItems,
  extractStructureReviewItems,
  listBlockFromContentItem
} = await import(`file://${modulePath}?t=${Date.now()}`);

assertEqual(canAiReviewStructureTargetType("abstract_zh"), true, "expected Chinese abstract to support AI review");
assertEqual(canAiReviewStructureTargetType("abstract_en"), true, "expected English abstract to support AI review");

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
        },
      ],
    },
  },
};
const pendingOverlayItems = extractStructureReviewItems(overlayPayload);
assertEqual(pendingOverlayItems.length, 1, "expected no-change overlay review to be hidden from pending list");
assertIncludes(pendingOverlayItems[0].text, "1.2 问题");
const resolvedOverlayItems = extractResolvedStructureReviewItems(overlayPayload);
assertEqual(resolvedOverlayItems.length, 1, "expected historical no-change overlay to be resolved");
assertIncludes(resolvedOverlayItems[0].text, "1.1 背景");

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
