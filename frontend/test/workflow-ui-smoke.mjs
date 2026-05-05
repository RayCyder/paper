import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

const files = {
  app: read("src/app/App.tsx"),
  workflow: read("src/app/workflowSupport.ts"),
  taskStatusPanel: read("src/components/tasks/TaskStatusPanel.tsx"),
  structurePage: read("src/pages/StructurePage.tsx"),
  structureReviewList: read("src/components/structure/StructureReviewList.tsx"),
  rulesPage: read("src/pages/RulesPage.tsx"),
  ruleDrilldown: read("src/components/rules/RuleReportDrilldown.tsx"),
  generatePage: read("src/pages/GeneratePage.tsx"),
  readme: read("README.md")
};

const checks = [
  {
    name: "main workflow excludes standalone fixes step",
    run: () => {
      const fixesStage = stageBlock("fixes");
      assertIncludes(fixesStage, 'group: "support"');
      assertIncludes(files.workflow, 'id: "generate"');
      assertIncludes(files.workflow, 'label: "生成下载"');
      assertIncludes(files.workflow, 'order: 4');
    }
  },
  {
    name: "support workspaces are folded behind main workflow",
    run: () => {
      assertIncludes(files.app, '<details className="stageGroup supportStageGroup">');
      assertIncludes(files.app, "<summary>辅助工作区</summary>");
      assertIncludes(files.app, "supportStageButtons");
      assertIncludes(files.taskStatusPanel, "workflowSteps");
    }
  },
  {
    name: "task status emphasizes current workflow state",
    run: () => {
      assertIncludes(files.taskStatusPanel, "workflowSteps");
      assertIncludes(files.taskStatusPanel, "当前执行：");
      assertIncludes(files.taskStatusPanel, "workflowProgress");
      assertIncludes(files.taskStatusPanel, "历史任务记录");
      assertIncludes(files.taskStatusPanel, "describeWorkflowStep");
      assertIncludes(files.app, "currentStage={workflow.stage}");
    }
  },
  {
    name: "structure step reads as parsing review",
    run: () => {
      const structureStage = stageBlock("structure");
      assertIncludes(structureStage, 'label: "结构解析"');
      assertIncludes(files.structurePage, "<h2>结构解析</h2>");
      assertIncludes(files.structurePage, "刷新解析");
      assertIncludes(files.structurePage, "接受全部可确认项");
      assertIncludes(files.structurePage, "提交结构确认");
      assertIncludes(files.structurePage, "structureOverview");
      assertIncludes(files.structureReviewList, "待复核解析项");
      assertIncludes(files.structureReviewList, "当前没有需要逐项复核的解析项");
    }
  },
  {
    name: "rules page owns repair preview and adoption flow",
    run: () => {
      assertIncludes(files.rulesPage, "fixQueue");
      assertIncludes(files.rulesPage, "fixPreview");
      assertIncludes(files.rulesPage, "selectedPreviewIds");
      assertIncludes(files.rulesPage, "onPreviewFixes");
      assertIncludes(files.rulesPage, "onApplyPreviewFixes");
      assertIncludes(files.rulesPage, "onSkipFixes");
      assertIncludes(files.rulesPage, "生成修复预览");
      assertIncludes(files.rulesPage, "应用已确认修复并复跑");
      assertIncludes(files.rulesPage, "进入生成");
      assertIncludes(files.rulesPage, "诊断与高级操作");
    }
  },
  {
    name: "rule report issue cards expose per-issue repair actions",
    run: () => {
      assertIncludes(files.ruleDrilldown, "matchIssueRepair");
      assertIncludes(files.ruleDrilldown, "采用此修复");
      assertIncludes(files.ruleDrilldown, "已采用");
      assertIncludes(files.ruleDrilldown, "不可自动修复");
      assertIncludes(files.ruleDrilldown, "尚未生成该问题的修复预览");
    }
  },
  {
    name: "workflow controller returns to rules after repair queue and apply",
    run: () => {
      assertIncludes(files.app, "onSkipFixes");
      assertIncludes(files.app, "onGenerate={workflow.generate}");
      assertIncludes(files.app, "ruleReport={workflow.ruleReport}");
      assertIncludes(files.app, "fixPreview={workflow.fixPreview}");
    }
  },
  {
    name: "generation page focuses on generate, preview, unresolved issues, and download",
    run: () => {
      assertIncludes(files.generatePage, "生成论文");
      assertIncludes(files.generatePage, "刷新预览");
      assertIncludes(files.generatePage, "下载 DOCX");
      assertIncludes(files.generatePage, "生成前检查");
      assertIncludes(files.generatePage, "产物状态");
      assertIncludes(files.generatePage, "下载前风险列表");
      assertIncludes(files.generatePage, "暂时复用论文内容预览");
      assertIncludes(files.generatePage, "生成诊断 JSON");
      assertIncludes(files.generatePage, "buildDownloadRiskIssues");
    }
  },
  {
    name: "README documents the current workflow",
    run: () => {
      assertIncludes(files.readme, "辅助入口折叠");
      assertIncludes(files.readme, "辅助工作区改为折叠入口");
      assertIncludes(files.readme, "规则检查合并修复结果");
      assertIncludes(files.readme, "上传 -> 等待解析 -> 确认结构 -> 运行规则 -> 生成修复预览");
      assertIncludes(files.readme, "逐项采用修复");
      assertIncludes(files.readme, "跳过修复，进入生成");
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
  console.error(`\n${failures.length} workflow smoke check(s) failed.`);
  process.exit(1);
}

console.log(`\n${checks.length} workflow smoke checks passed.`);

function read(path) {
  return readFileSync(join(root, path), "utf8");
}

function assertIncludes(content, expected) {
  if (!content.includes(expected)) {
    throw new Error(`missing expected text: ${expected}`);
  }
}

function stageBlock(stageId) {
  const marker = `id: "${stageId}"`;
  const start = files.workflow.indexOf(marker);
  if (start < 0) {
    throw new Error(`missing stage ${stageId}`);
  }
  const next = files.workflow.indexOf("\n  {", start + marker.length);
  return files.workflow.slice(start, next < 0 ? undefined : next);
}
