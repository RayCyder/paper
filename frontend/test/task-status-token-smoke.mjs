import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const root = new URL("..", import.meta.url);
const sourcePath = new URL("src/components/tasks/TaskStatusPanel.tsx", root);
const recoverySourcePath = new URL("src/lib/workflowRecovery.ts", root);

function transpile(source) {
  return ts.transpileModule(source, {
  compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX,
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
    verbatimModuleSyntax: false
  }
}).outputText;
}

const compiledRecovery = transpile(readFileSync(recoverySourcePath, "utf8"));
const compiledPanel = transpile(readFileSync(sourcePath, "utf8"))
  .replace("../../lib/workflowRecovery", "./workflowRecovery.mjs");

const outDir = join(fileURLToPath(root), ".tmp-task-status-smoke");
mkdirSync(outDir, { recursive: true });
const modulePath = join(outDir, "TaskStatusPanel.mjs");
writeFileSync(modulePath, compiledPanel);
writeFileSync(join(dirname(modulePath), "workflowRecovery.mjs"), compiledRecovery);

const { TaskStatusPanel } = await import(`file://${modulePath}?t=${Date.now()}`);

const html = renderToStaticMarkup(
  React.createElement(TaskStatusPanel, {
    task: {
      task_id: "rules-latest",
      kind: "run_rules",
      status: "completed",
      created_at: "2026-05-30T01:00:00Z",
      updated_at: "2026-05-30T01:01:00Z",
      completed_at: "2026-05-30T01:01:00Z",
      progress: {
        phase: "content_semantics_done",
        provider: "deepseek-api",
        prompt_type: "single_structure_review:subsection",
        timeout: 180,
        content_block_count: 42
      },
      progress_events: [
        {
          at: "2026-05-30T01:00:00Z",
          phase: "content_semantics_running"
        },
        {
          at: "2026-05-30T01:00:08Z",
          phase: "ai_provider_call_start",
          provider: "deepseek-api",
          prompt_type: "single_structure_review:subsection",
          timeout: 180
        },
        {
          at: "2026-05-30T01:00:31Z",
          phase: "ai_provider_call_end",
          provider: "deepseek-api",
          prompt_type: "single_structure_review:subsection",
          timeout: 180
        },
        {
          at: "2026-05-30T01:00:40Z",
          phase: "content_semantics_done",
          content_block_count: 42
        }
      ],
      token_usage_summary: { record_count: 0 }
    },
    taskId: "rules-latest",
    history: [
      {
        task_id: "structure-ai",
        kind: "run_structure_ai_review_batch",
        status: "completed",
        created_at: "2026-05-30T00:50:00Z",
        updated_at: "2026-05-30T00:59:00Z",
        completed_at: "2026-05-30T00:59:00Z",
        token_usage_summary: {
          record_count: 134,
          provider_total_tokens: 181500,
          estimated_total_tokens: 104280,
          elapsed_seconds: 198.624,
          providers: { "deepseek-api": 134 },
          prompt_types: { "single_structure_review:subsection": 98 }
        }
      }
    ],
    sessionTokenUsage: {
      task_count: 4,
      token_task_count: 2,
      record_count: 135,
      provider_total_tokens: 276849,
      estimated_total_tokens: 199629,
      elapsed_seconds: 296.124,
      providers: { "deepseek-api": 135 },
      prompt_types: { "single_structure_review:subsection": 98, generated_format_review: 1 }
    },
    autoRefresh: false
  })
);

const recoveryHtml = renderToStaticMarkup(
  React.createElement(TaskStatusPanel, {
    session: {
      session_id: "recover-session",
      status: "structure_ai_review_failed"
    },
    task: null,
    taskId: "",
    history: [],
    autoRefresh: false,
    onRecoverWorkflow: () => undefined
  })
);

const failedHistoryRecoveryHtml = renderToStaticMarkup(
  React.createElement(TaskStatusPanel, {
    session: {
      session_id: "latest-session",
      status: "generated_rules_unresolved"
    },
    task: {
      task_id: "generated-review",
      kind: "review_generated_document",
      status: "completed",
      created_at: "2026-06-01T01:33:14Z",
      updated_at: "2026-06-01T01:33:28Z",
      completed_at: "2026-06-01T01:33:28Z"
    },
    taskId: "generated-review",
    history: [
      {
        task_id: "failed-rules",
        kind: "run_rules",
        status: "failed",
        created_at: "2026-06-01T01:23:09Z",
        updated_at: "2026-06-01T01:33:09Z",
        context: { session_id: "failed-rules-session" },
        error: { type: "TaskTimeoutError" }
      }
    ],
    autoRefresh: false,
    onRecoverWorkflow: () => undefined
  })
);

try {
  assertNotIncludes(html, "最近 AI 消耗");
  assertIncludes(html, "本报告 Token 消耗：Token 276,849");
  assertIncludes(html, "本报告 Token 276,849");
  assertIncludes(html, "Token 181,500");
  assertIncludes(html, "正在解析正文语义");
  assertIncludes(html, "正文语义解析完成");
  assertIncludes(html, "2 个阶段");
  assertIncludes(html, "内容块");
  assertNotIncludes(html, "正在调用 AI provider");
  assertNotIncludes(html, "AI provider 调用结束");
  assertNotIncludes(html, "AI 耗时");
  assertNotIncludes(html, "AI provider");
  assertNotIncludes(html, "Prompt 类型");
  assertNotIncludes(html, "<dt>任务</dt><dd>2/4</dd>");
  assertIncludes(recoveryHtml, "从失败处继续");
  assertIncludes(recoveryHtml, "尚未读取到任务状态");
  assertIncludes(failedHistoryRecoveryHtml, "从失败处继续");
  assertIncludes(failedHistoryRecoveryHtml, "最近任务：复核生成稿");
  console.log("task status token summary smoke passed.");
} finally {
  rmSync(outDir, { recursive: true, force: true });
}

function assertIncludes(haystack, needle) {
  if (!haystack.includes(needle)) {
    throw new Error(`expected rendered task status to include ${JSON.stringify(needle)}`);
  }
}

function assertNotIncludes(haystack, needle) {
  if (haystack.includes(needle)) {
    throw new Error(`expected rendered task status to omit ${JSON.stringify(needle)}`);
  }
}
