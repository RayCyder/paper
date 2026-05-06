import type { DocumentRecord, SessionHistoryItem } from "../types/workflow";
import { LoadingButton } from "../components/common";

export function UploadPage({
  onUpload,
  onStartParse,
  onSelectSession,
  busy,
  documentRecord,
  sessions,
  documentShareUrl,
  sessionShareUrl,
  activeSessionId,
  uploadNotice,
  loadingActions
}: {
  onUpload: (file: File) => void;
  onStartParse: () => void;
  onSelectSession: (sessionId: string) => void;
  busy: boolean;
  documentRecord: DocumentRecord | null;
  sessions: SessionHistoryItem[];
  documentShareUrl: string;
  sessionShareUrl: string;
  activeSessionId?: string;
  uploadNotice: string;
  loadingActions: Record<string, boolean>;
}) {
  const workflowSteps = buildUploadWorkflowSteps({
    hasDocument: Boolean(documentRecord),
    hasActiveSession: Boolean(activeSessionId),
    hasSessions: sessions.length > 0,
    busy
  });

  return (
    <div className="panel">
      <div className="panelHeader">
        <div>
          <h2>上传论文</h2>
          <p className="panelLead">上传后先查看历史检查报告；每个报告对应一次 session_id。</p>
        </div>
        {documentRecord && (
          <LoadingButton
            type="button"
            disabled={busy}
            loading={loadingActions["upload.parse"]}
            loadingLabel="发起中"
            onClick={onStartParse}
          >
            新建检查报告
          </LoadingButton>
        )}
      </div>
      <section className="uploadWorkflowConsole" aria-label="上传解析处理台">
        {workflowSteps.map((item) => (
          <article key={item.title} className={`uploadWorkflowStep ${item.tone}`}>
            <span>{item.kicker}</span>
            <strong>{item.title}</strong>
            <p>{item.detail}</p>
            <em>{item.nextAction}</em>
          </article>
        ))}
      </section>
      <div className="uploadControls">
        <input
          type="file"
          accept=".docx"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onUpload(file);
          }}
        />
      </div>
      {uploadNotice && <div className="notice">{uploadNotice}</div>}
      {documentRecord && (
        <dl className="meta uploadDocumentMeta">
          <dt>文件</dt>
          <dd className="breakableValue" title={documentRecord.filename}>
            {documentRecord.filename}
          </dd>
          <dt>编号</dt>
          <dd className="breakableValue" title={documentRecord.document_id}>
            {documentRecord.document_id}
          </dd>
          <dt>论文链接</dt>
          <dd className="breakableValue">
            <a className="breakableLink" href={documentShareUrl}>
              {documentShareUrl}
            </a>
          </dd>
          {activeSessionId && (
            <>
              <dt>流程链接</dt>
              <dd className="breakableValue">
                <a className="breakableLink" href={sessionShareUrl}>
                  {sessionShareUrl}
                </a>
              </dd>
            </>
          )}
        </dl>
      )}
      {documentRecord && (
        <section className="historySection">
          <div className="panelHeader">
            <h3>历史检查报告</h3>
            <span>{sessions.length} 条</span>
          </div>
          {sessions.length === 0 ? (
            <div className="emptyPreview">暂无历史检查报告</div>
          ) : (
            <ul className="sessionHistory">
              {sessions.map((item) => {
                const sessionLabel = describeSession(item);
                const sessionStatus = item.status || "unknown";
                const sessionTime = formatTime(item.updated_at || item.created_at);
                const restoreLoading = loadingActions[`upload.session.${item.session_id}`];
                return (
                  <li key={item.session_id} className={item.session_id === activeSessionId ? "active" : ""}>
                    <LoadingButton
                      type="button"
                      onClick={() => onSelectSession(item.session_id)}
                      disabled={busy}
                      loading={restoreLoading}
                      loadingLabel="恢复中"
                    >
                      <strong title={sessionLabel}>{sessionLabel}</strong>
                      <span title={sessionStatus}>{sessionStatus}</span>
                      <time title={sessionTime}>{sessionTime}</time>
                    </LoadingButton>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

type UploadWorkflowStep = {
  kicker: string;
  title: string;
  detail: string;
  nextAction: string;
  tone: "ready" | "waiting" | "attention";
};

function buildUploadWorkflowSteps({
  hasDocument,
  hasActiveSession,
  hasSessions,
  busy
}: {
  hasDocument: boolean;
  hasActiveSession: boolean;
  hasSessions: boolean;
  busy: boolean;
}): Array<UploadWorkflowStep> {
  const documentStep: UploadWorkflowStep = hasDocument
    ? {
        kicker: "论文记录",
        title: "已建立论文记录",
        detail: "当前文件已有 document_id，可复用历史报告或新建检查报告。",
        nextAction: "查看历史检查报告。",
        tone: "ready"
      }
    : busy
      ? {
          kicker: "论文记录",
          title: "上传处理中",
          detail: "等待上传、查重或恢复论文记录完成。",
          nextAction: "先查看顶部任务状态。",
          tone: "waiting"
        }
      : {
          kicker: "论文记录",
          title: "等待上传论文",
          detail: "选择 .docx 文件后，系统会创建或恢复论文记录。",
          nextAction: "上传 Word 论文。",
          tone: "attention"
        };

  const sessionStep: UploadWorkflowStep = hasActiveSession
    ? {
        kicker: "解析流程",
        title: "已选择解析流程",
        detail: "当前流程链接可恢复本次解析、规则检查、修复和生成上下文。",
        nextAction: "等待解析结果或进入结构解析。",
        tone: "ready"
      }
    : hasSessions
      ? {
          kicker: "解析流程",
        title: "需要选择历史报告",
        detail: "当前论文已有检查历史，但尚未选择要继续处理的报告。",
        nextAction: "从历史报告中选择一条，或新建检查报告。",
          tone: "attention"
        }
      : hasDocument
        ? {
            kicker: "解析流程",
            title: "尚未生成报告",
            detail: "论文记录已准备好，但还没有可打开的检查报告。",
            nextAction: "点击新建检查报告。",
            tone: "attention"
          }
        : {
            kicker: "解析流程",
            title: "等待论文记录",
            detail: "解析流程依赖先上传或恢复论文记录。",
            nextAction: "先完成上传。",
            tone: "waiting"
          };

  const handoffStep: UploadWorkflowStep = hasActiveSession
    ? {
        kicker: "报告交接",
        title: "可打开检查报告",
        detail: "解析和规则检查完成后，报告页会按左论文、右问题列表展示。",
        nextAction: "进入论文检查报告。",
        tone: "ready"
      }
    : {
        kicker: "报告交接",
        title: "等待检查报告",
        detail: "没有 active session 时，无法确认当前要打开哪份报告。",
        nextAction: "先选择历史报告或新建检查报告。",
        tone: hasDocument ? "attention" : "waiting"
      };

  return [documentStep, sessionStep, handoffStep];
}

function describeSession(item: SessionHistoryItem): string {
  const parts = [
    item.has_structure ? "结构" : "",
    item.has_rule_report ? "规则" : "",
    item.has_fix_queue ? "修复" : "",
    item.has_generation ? "生成" : ""
  ].filter(Boolean);
  return parts.length ? parts.join(" / ") : "检查报告";
}

function formatTime(value?: string): string {
  if (!value) return "未记录时间";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}
