import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";

const root = new URL("..", import.meta.url);
const sourcePath = new URL("src/lib/tokenUsage.ts", root);
const source = readFileSync(sourcePath, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
    verbatimModuleSyntax: false
  }
}).outputText;

const outDir = join(tmpdir(), "paper-web-frontend-token-usage-smoke");
mkdirSync(outDir, { recursive: true });
const modulePath = join(outDir, "tokenUsage.mjs");
writeFileSync(modulePath, compiled);

const { providerTokenUsageLabel } = await import(`file://${modulePath}?t=${Date.now()}`);

assertEqual(
  providerTokenUsageLabel({
    token_usage: {
      provider_total_tokens: 10718,
      estimated_total_tokens: 8729,
      elapsed_seconds: 7.693
    }
  }),
  "Token 10,718，耗时 7.7 秒",
  "expected provider tokens to win over estimates"
);

assertEqual(
  providerTokenUsageLabel({
    token_usage: {
      provider_usage: { total_tokens: 2339 },
      elapsed_seconds: 12.2
    }
  }),
  "Token 2,339，耗时 12 秒",
  "expected nested provider_usage total_tokens fallback"
);

assertEqual(
  providerTokenUsageLabel({
    token_usage: {
      estimated_total_tokens: 1464
    }
  }),
  "估算 Token 1,464",
  "expected estimated tokens when provider usage is absent"
);

assertEqual(providerTokenUsageLabel({ token_usage: {} }), "", "expected empty usage to stay hidden");
assertEqual(providerTokenUsageLabel(null), "", "expected non-record usage to stay hidden");

console.log("5 token usage smoke checks passed.");

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}
