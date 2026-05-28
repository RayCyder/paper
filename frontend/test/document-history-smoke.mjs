import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";

const root = new URL("..", import.meta.url);
const sourcePath = new URL("src/app/workflowSupport.ts", root);
const source = readFileSync(sourcePath, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
    verbatimModuleSyntax: false
  }
}).outputText.replace(
  'import { apiGet } from "../api/client";',
  'const apiGet = async () => { throw new Error("apiGet is not used in this smoke"); };'
);

const outDir = join(tmpdir(), "paper-web-frontend-document-history-smoke");
mkdirSync(outDir, { recursive: true });
const modulePath = join(outDir, "workflowSupport.mjs");
writeFileSync(modulePath, compiled);

const storage = new Map();
globalThis.window = {
  localStorage: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => {
      storage.set(key, String(value));
    },
    removeItem: (key) => {
      storage.delete(key);
    }
  },
  location: { search: "", origin: "http://127.0.0.1:5173" },
  history: { replaceState: () => undefined }
};

const {
  documentSessionsPathWithToken,
  isStaleRestoredSessionError,
  markDocumentHistoryUnavailable,
  readDocumentHistory,
  removeDocumentHistoryItem,
  upsertDocumentHistoryItem,
  writeDocumentHistory
} = await import(`file://${modulePath}?t=${Date.now()}`);

upsertDocumentHistoryItem(
  { document_id: "doc-a", filename: "A.docx", sha256: "a".repeat(64), share_token: "token-a" },
  { uploaded_at: "2026-05-20T01:00:00.000Z", latest_status: "uploaded" }
);
upsertDocumentHistoryItem(
  { document_id: "doc-b", filename: "B.docx", sha256: "b".repeat(64), share_token: "token-b" },
  { uploaded_at: "2026-05-20T02:00:00.000Z", latest_status: "rules_ready" }
);
let history = readDocumentHistory();
assertEqual(history.length, 2, "expected two history entries");
assertEqual(history[0].document_id, "doc-b", "expected newest document first");

upsertDocumentHistoryItem(
  { document_id: "doc-a", filename: "A-renamed.docx", sha256: "a".repeat(64), share_token: "token-a" },
  { last_session_id: "session-a", latest_status: "generated" }
);
history = readDocumentHistory();
assertEqual(history.length, 2, "expected upsert to dedupe by document_id");
assertEqual(history[0].document_id, "doc-a", "expected updated document to move first");
assertEqual(history[0].filename, "A-renamed.docx", "expected upsert to refresh metadata");
assertEqual(history[0].last_session_id, "session-a", "expected session metadata to persist");

markDocumentHistoryUnavailable("doc-a");
history = readDocumentHistory();
assertEqual(history[0].unavailable, true, "expected unavailable marker");

removeDocumentHistoryItem("doc-a");
history = readDocumentHistory();
assertEqual(history.length, 1, "expected removal to update cache");
assertEqual(history[0].document_id, "doc-b", "expected remaining document");

const failingStorage = {
  getItem: () => null,
  setItem: () => {
    throw new Error("quota exceeded");
  },
  removeItem: () => undefined
};
globalThis.window.localStorage = failingStorage;
writeDocumentHistory([{ document_id: "doc-c", filename: "C.docx", sha256: "c".repeat(64) }]);

assertEqual(
  documentSessionsPathWithToken("doc-share", "tok-share", "session-share"),
  "/api/documents/doc-share/sessions?token=tok-share&selected_session_id=session-share",
  "expected selected share session to stay in document history request"
);

assertEqual(
  isStaleRestoredSessionError("session not found or expired", true, false),
  false,
  "expected missing-session errors to stay visible until preview is restored"
);
assertEqual(
  isStaleRestoredSessionError("artifact not found: session.json", true, true),
  true,
  "expected stale session artifact errors to hide after session and preview are restored"
);
assertEqual(
  isStaleRestoredSessionError("artifact not found: generated.docx", true, true),
  false,
  "expected non-session artifact errors to stay visible"
);

console.log("document history smoke checks passed");

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}
