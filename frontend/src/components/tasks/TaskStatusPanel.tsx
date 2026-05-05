import type { TaskRecord } from "../../types/workflow";

type Props = {
  task: TaskRecord | null;
  taskId: string;
  busy: boolean;
  onRefresh: () => void;
};

export function TaskStatusPanel({ task, taskId, busy, onRefresh }: Props) {
  if (!taskId) return null;

  return (
    <section className="taskStatus" aria-label="最近任务状态">
      <div className="taskStatusMain">
        <span className={`taskBadge ${task?.status ?? "unknown"}`}>{task?.status ?? "未知"}</span>
        <div>
          <strong>{task?.kind ?? "最近任务"}</strong>
          <span>{task?.progress?.phase ?? "等待任务记录"}</span>
        </div>
      </div>
      <div className="taskStatusMeta">
        <span>{task?.updated_at ?? taskId}</span>
        {task?.error?.message && <span className="taskError">{task.error.message}</span>}
        <button type="button" onClick={onRefresh} disabled={busy}>
          刷新任务
        </button>
      </div>
    </section>
  );
}
