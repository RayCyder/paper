import type { SessionState, TaskRecord } from "../types/workflow";

export function latestRecoverableWorkflowTask(lastTask: TaskRecord | null, history: TaskRecord[]): TaskRecord | null {
  const tasks = [lastTask, ...history].filter((task): task is TaskRecord => Boolean(task?.task_id));
  const matches = tasks.filter(isRecoverableWorkflowTask);
  matches.sort((left, right) => taskTime(right) - taskTime(left));
  return matches[0] ?? null;
}

export function isRecoverableWorkflowState(session: SessionState | undefined, task: TaskRecord | null = null) {
  if (task) return true;
  const status = String(session?.status ?? "");
  return [
    "parse_failed",
    "parse_timeout",
    "structure_ai_review_failed",
    "structure_ai_review_blocked",
    "rules_failed",
    "rules_blocked_by_structure_ai_review",
    "generate_failed",
    "generation_failed",
    "generated_review_failed",
    "validate_failed",
    "fix_rerun_failed"
  ].includes(status);
}

export function isRecoverableWorkflowTask(task: TaskRecord | null) {
  if (!task) return false;
  const result = asRecord(task.result);
  const businessStatus = String(result?.status ?? task.progress?.status ?? "");
  const gateStatus = String(result?.gate_status ?? "");
  return task.status === "failed" || (task.status === "completed" && (businessStatus.includes("blocked") || gateStatus === "blocked"));
}

export function taskSessionId(task: TaskRecord | null) {
  const context = asRecord(task?.context);
  const result = asRecord(task?.result);
  const contextSessionId = context?.session_id;
  if (typeof contextSessionId === "string" && contextSessionId.trim()) return contextSessionId.trim();
  const resultSessionId = result?.session_id;
  if (typeof resultSessionId === "string" && resultSessionId.trim()) return resultSessionId.trim();
  return "";
}

function taskTime(task: TaskRecord) {
  const value = task.updated_at ?? task.completed_at ?? task.created_at ?? "";
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
