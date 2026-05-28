import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

const files = {
  packageJson: read("package.json"),
  app: read("src/app/App.tsx"),
  styles: read("src/styles.css"),
  taskStatusPanel: read("src/components/tasks/TaskStatusPanel.tsx"),
  structurePage: read("src/pages/StructurePage.tsx"),
  ruleCatalogPage: read("src/pages/RuleCatalogPage.tsx"),
  ruleDrilldown: read("src/components/rules/RuleReportDrilldown.tsx"),
  structureReviewPage: read("src/pages/StructureReviewPage.tsx"),
  uploadPage: read("src/pages/UploadPage.tsx"),
  fixesPage: read("src/pages/FixesPage.tsx"),
  marksPage: read("src/pages/MarksPage.tsx"),
  generatePage: read("src/pages/GeneratePage.tsx"),
  generatedIssueTable: read("src/components/generation/GeneratedIssueTable.tsx"),
  readme: read("README.md")
};

const mobileCss = mediaBlock(files.styles, "@media (max-width: 760px) {\n  .topbar");

const checks = [
  {
    name: "mobile smoke has an npm entry",
    run: () => {
      assertIncludes(files.packageJson, '"smoke:mobile-layout": "node test/mobile-layout-smoke.mjs"');
      assertIncludes(files.readme, "移动布局契约 Smoke");
    }
  },
  {
    name: "upload picker is mobile friendly",
    run: () => {
      assertIncludes(files.uploadPage, "mobileUploadPicker");
      assertIncludes(files.uploadPage, "paper-docx-upload");
      assertIncludes(files.uploadPage, "accept=\".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document\"");
      assertIncludes(files.uploadPage, "formatFileSize");
      assertIncludes(files.uploadPage, "仅支持 .docx");
      assertIncludes(files.uploadPage, "文件”App");
      assertIncludes(files.styles, ".mobileUploadPicker");
      assertIncludes(files.styles, ".mobileUploadInput");
      assertIncludes(files.styles, "min-width: min(100%, 360px)");
    }
  },
  {
    name: "visible main flow uses continuous numbering",
    run: () => {
      assertIncludes(files.app, "mainStages.map((item, index)");
      assertIncludes(files.app, "const visibleOrder = index + 1");
      assertIncludes(files.app, "<strong>{visibleOrder}</strong>");
      assertIncludes(files.app, '!["generate", "download"].includes(item.id)');
      assertNotIncludes(files.app, "<strong>{item.order}</strong>");
    }
  },
  {
    name: "task progress facts wrap on mobile",
    run: () => {
      assertIncludes(files.taskStatusPanel, "taskProgressFacts");
      assertIncludes(files.taskStatusPanel, "content_block_count");
      assertIncludes(files.taskStatusPanel, "chapter_heading_reconciliation_restored_heading_count");
      assertIncludes(files.taskStatusPanel, "non_body_item_count");
      assertIncludes(mobileCss, ".taskStatusCurrent");
      assertIncludes(mobileCss, ".taskStatusMeta");
      assertIncludes(mobileCss, ".taskError");
      assertIncludes(mobileCss, "white-space: normal");
      assertIncludes(files.styles, ".taskProgressFacts div");
      assertIncludes(files.styles, "overflow-wrap: anywhere");
    }
  },
  {
    name: "structure and rule contract grids collapse",
    run: () => {
      assertIncludes(files.structurePage, "structureOverview");
      assertIncludes(files.structurePage, "structureIssueStack");
      assertIncludes(files.structurePage, "structureReviewToolbar");
      assertIncludes(files.ruleCatalogPage, "ruleCatalogCards");
      assertIncludes(files.ruleCatalogPage, "catalogBoundary");
      assertIncludes(files.ruleCatalogPage, "catalogOverview");
      assertIncludes(mobileCss, ".structureReaderLayout");
      assertIncludes(mobileCss, ".structureOverview");
      assertIncludes(mobileCss, ".ruleCatalogCards");
      assertIncludes(mobileCss, ".catalogBoundary");
      assertIncludes(mobileCss, ".catalogOverview");
    }
  },
  {
    name: "fix and governance panels collapse",
    run: () => {
      assertIncludes(files.styles, ".repairHero");
      assertIncludes(files.styles, ".optionalRepairIntro");
      assertIncludes(files.fixesPage, "postCheckGrid");
      assertIncludes(files.fixesPage, "修复 DSL 执行契约诊断");
      assertIncludes(files.marksPage, "governanceFlow");
      assertNotIncludes(files.generatePage, "模板生成契约");
      assertNotIncludes(files.generatePage, "templateContractGrid");
      assertIncludes(mobileCss, ".postCheckGrid");
      assertIncludes(mobileCss, ".governanceFlow");
      assertIncludes(mobileCss, ".repairHero");
      assertIncludes(mobileCss, "flex-direction: column");
    }
  },
  {
    name: "generated report and raw diagnostics stay scrollable",
    run: () => {
      assertIncludes(files.generatePage, "generatedIssueLocatorLayout");
      assertIncludes(files.generatePage, "defaultGeneratedPaperCollapsed");
      assertIncludes(files.generatePage, "<details open={blockingRiskCount === 0 && !sourceReportMissing}>");
      assertIncludes(files.generatePage, "generatedPaperRestore");
      assertIncludes(files.generatedIssueTable, "generateRiskRow");
      assertIncludes(files.generatePage, "生成诊断 JSON");
      assertIncludes(files.generatedIssueTable, "generatedIssueEmptyTable");
      assertIncludes(files.styles, ".table");
      assertIncludes(files.styles, "overflow: hidden");
      assertIncludes(files.styles, ".json");
      assertIncludes(files.styles, "overflow: auto");
      assertIncludes(mobileCss, ".generatedIssueLocatorLayout");
      assertIncludes(mobileCss, ".generatedIssueLocatorLayout.generatedPaperCollapsed");
      assertIncludes(mobileCss, ".generatedIssueList");
      assertIncludes(mobileCss, "max-height: 48vh");
      assertIncludes(mobileCss, ".generatedPaperRestore");
      assertIncludes(mobileCss, "writing-mode: horizontal-tb");
      assertIncludes(mobileCss, ".previewHeader");
    }
  },
  {
    name: "rule report defaults to issue-first mobile layout",
    run: () => {
      assertIncludes(files.ruleDrilldown, "ruleReportLayout");
      assertIncludes(files.ruleDrilldown, "defaultPaperCollapsed");
      assertIncludes(files.ruleDrilldown, "return true;");
      assertIncludes(files.ruleDrilldown, "paperPaneRestore");
      assertIncludes(files.ruleDrilldown, "paperPaneRestoreInline");
      assertIncludes(files.ruleDrilldown, "展开论文");
      assertIncludes(files.ruleDrilldown, "收起论文");
      assertIncludes(files.ruleDrilldown, "allPanesCollapsed");
      assertIncludes(files.ruleDrilldown, "reportRestorePanel");
      assertIncludes(files.ruleDrilldown, "展开问题列表");
      assertIncludes(files.styles, ".ruleReportLayout .paperMarkdown");
      assertIncludes(files.styles, ".ruleReportLayout.paperCollapsed");
      assertIncludes(files.styles, ".ruleReportLayout.paperCollapsed.issuePaneCollapsed");
      assertIncludes(files.styles, ".reportRestorePanel");
      assertIncludes(files.styles, ".paperPaneRestore");
      assertIncludes(mobileCss, ".ruleReportLayout.paperCollapsed");
      assertIncludes(mobileCss, "grid-template-columns: 1fr");
      assertIncludes(mobileCss, ".paperPaneRestore");
      assertIncludes(mobileCss, "display: none");
      assertIncludes(mobileCss, ".paperPaneRestoreInline");
      assertIncludes(mobileCss, "display: inline-flex");
      assertIncludes(files.styles, ".ruleIssuePane");
      assertIncludes(mobileCss, ".ruleIssuePane");
      assertIncludes(mobileCss, "position: static");
      assertIncludes(mobileCss, "max-height: none");
      assertIncludes(mobileCss, "overflow: visible");
    }
  },
  {
    name: "structure review comparison stays readable on mobile",
    run: () => {
      assertIncludes(files.structureReviewPage, "正文结构复核");
      assertIncludes(files.structureReviewPage, "AI 结构变化高亮");
      assertIncludes(files.structureReviewPage, "contentStructureDiffCards");
      assertIncludes(files.structureReviewPage, "reviewOriginalText");
      assertIncludes(mobileCss, ".structureReviewModalBody");
      assertIncludes(mobileCss, ".reviewCompareStack");
      assertIncludes(mobileCss, "grid-template-columns: 1fr");
      assertIncludes(mobileCss, ".aiAppliedPaperPreview");
      assertIncludes(mobileCss, "max-height: 48vh");
      assertIncludes(mobileCss, ".reviewOriginalText");
      assertIncludes(mobileCss, "line-height: 1.65");
    }
  },
  {
    name: "structure diffs stay natural on mobile",
    run: () => {
      assertIncludes(files.structurePage, "naturalStructureDiffText(structureDiffSideValue(diff, compare, \"before\"), sourceText, \"before\")");
      assertIncludes(files.structurePage, "naturalStructureDiffText(structureDiffSideValue(diff, compare, \"after\"), sourceText, \"after\")");
      assertIncludes(files.structurePage, "structureDiffSideValue(diff, compare, \"before\")");
      assertIncludes(files.structurePage, "structureDiffSideValue(diff, compare, \"after\")");
      assertIncludes(files.structurePage, "Array.isArray(shared?.paragraphs)");
      assertIncludes(files.structurePage, "record.numbering_raw");
      assertIncludes(files.structurePage, "stripLeadingHeadingNumber(baseText)");
      assertIncludes(files.structurePage, "shouldExposeStructureRoleInDiff(role)");
      assertIncludes(files.structurePage, "formula_caption: \"公式标题\"");
      assertIncludes(files.structurePage, "figure_caption: \"图标题\"");
      assertIncludes(files.structurePage, "lineNumber?: string");
      assertIncludes(files.structurePage, "className=\"structureCodeDiffLineNumber\"");
      assertIncludes(files.structurePage, "structureCodeDiffSign");
      assertIncludes(files.structurePage, "<code>{line.before || \"空\"}</code>");
      assertIncludes(files.structurePage, "<code>{line.after || \"空\"}</code>");
      assertIncludes(files.styles, "grid-template-columns: 44px 24px minmax(0, 1fr);");
      assertIncludes(files.styles, "font-variant-numeric: tabular-nums;");
      assertNotIncludes(files.structurePage, "查看详情");
      assertNotIncludes(files.structurePage, "当前：{line.before || \"空\"}");
      assertNotIncludes(files.structurePage, "AI：{line.after || \"空\"}");
      assertNotIncludes(files.structurePage, "<code>{line.lineNumber");
      assertNotIncludes(files.structurePage, "当前差异块");
      assertNotIncludes(files.structurePage, "上一段");
      assertNotIncludes(files.structurePage, "下一段");
      assertNotIncludes(files.styles, ".structureDiffContextBlock");
      assertNotIncludes(files.styles, ".structureDiffContextLine.current");
      assertIncludes(mobileCss, "grid-template-columns: 1fr");
    }
  }
];

const failures = [];
for (const check of checks) {
  try {
    check.run();
    console.log(`ok - ${check.name}`);
  } catch (error) {
    failures.push(`${check.name}: ${error.message}`);
    console.error(`not ok - ${check.name}`);
    console.error(`  ${error.message}`);
  }
}

if (failures.length > 0) {
  console.error(`\n${failures.length} mobile layout smoke check(s) failed.`);
  process.exit(1);
}

console.log(`\n${checks.length} mobile layout smoke checks passed.`);

function read(path) {
  return readFileSync(join(root, path), "utf8");
}

function mediaBlock(content, marker) {
  const start = content.indexOf(marker);
  if (start < 0) {
    throw new Error(`missing media block: ${marker}`);
  }
  let depth = 0;
  let opened = false;
  for (let index = start; index < content.length; index += 1) {
    const char = content[index];
    if (char === "{") {
      depth += 1;
      opened = true;
    }
    if (char === "}") {
      depth -= 1;
      if (opened && depth === 0) {
        return content.slice(start, index + 1);
      }
    }
  }
  throw new Error(`unterminated media block: ${marker}`);
}

function assertIncludes(content, expected) {
  if (!content.includes(expected)) {
    throw new Error(`missing expected text: ${expected}`);
  }
}

function assertNotIncludes(content, unexpected) {
  if (content.includes(unexpected)) {
    throw new Error(`unexpected text found: ${unexpected}`);
  }
}
