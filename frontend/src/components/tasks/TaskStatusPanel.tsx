import type { TaskRecord } from "../../types/workflow";

type Props = {
  task: TaskRecord | null;
  taskId: string;
  history: TaskRecord[];
  busy: boolean;
  autoRefresh: boolean;
  onRefresh: () => void;
  onRefreshHistory: () => void;
};

export function TaskStatusPanel({ task, taskId, history, busy, autoRefresh, onRefresh, onRefreshHistory }: Props) {
  if (!taskId && history.length === 0) return null;

  return (
    <section className="taskStatus" aria-label="最近任务状态">
      <div className="taskStatusCurrent">
        <div className="taskStatusMain">
          <span className={`taskBadge ${task?.status ?? "unknown"}`}>{task?.status ?? "未知"}</span>
          <div>
            <strong>{task?.kind ?? "最近任务"}</strong>
            <span>{task?.progress?.phase ?? "等待任务记录"}</span>
          </div>
        </div>
        <div className="taskStatusMeta">
          {task?.execution?.mode && <span>执行：{task.execution.mode}</span>}
          {autoRefresh && <span className="taskPolling">自动刷新中</span>}
          <span>{task?.updated_at ?? taskId}</span>
          {task?.error?.message && <span className="taskError">{task.error.message}</span>}
          <button type="button" onClick={onRefresh} disabled={busy || !taskId}>
            刷新任务
          </button>
          <button type="button" onClick={onRefreshHistory} disabled={busy}>
            刷新时间线
          </button>
        </div>
      </div>
      {history.length > 0 && (
        <ol className="taskTimeline" aria-label="会话任务时间线">
          {history.slice(0, 8).map((item) => (
            <li key={item.task_id}>
              <span className={`taskDot ${item.status ?? "unknown"}`} />
              <strong>{item.kind ?? item.task_id}</strong>
              <span>{item.progress?.phase ?? item.status ?? "unknown"}</span>
              {item.has_result && <span>有结果</span>}
              <time>{item.updated_at ?? item.created_at ?? ""}</time>
              {item.error?.message && <em>{item.error.message}</em>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
