import type { DocumentRecord, SessionHistoryItem } from "../types/workflow";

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
  uploadNotice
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
}) {
  return (
    <div className="panel">
      <div className="panelHeader">
        <h2>上传论文</h2>
        {documentRecord && (
          <button type="button" disabled={busy} onClick={onStartParse}>
            发起解析
          </button>
        )}
      </div>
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
        <dl className="meta">
          <dt>文件</dt>
          <dd>{documentRecord.filename}</dd>
          <dt>编号</dt>
          <dd>{documentRecord.document_id}</dd>
          <dt>论文链接</dt>
          <dd>
            <a href={documentShareUrl}>{documentShareUrl}</a>
          </dd>
          {activeSessionId && (
            <>
              <dt>流程链接</dt>
              <dd>
                <a href={sessionShareUrl}>{sessionShareUrl}</a>
              </dd>
            </>
          )}
        </dl>
      )}
      {documentRecord && (
        <section className="historySection">
          <div className="panelHeader">
            <h3>解析历史</h3>
            <span>{sessions.length} 条</span>
          </div>
          {sessions.length === 0 ? (
            <div className="emptyPreview">暂无解析历史</div>
          ) : (
            <ul className="sessionHistory">
              {sessions.map((item) => (
                <li key={item.session_id} className={item.session_id === activeSessionId ? "active" : ""}>
                  <button type="button" onClick={() => onSelectSession(item.session_id)} disabled={busy}>
                    <strong>{describeSession(item)}</strong>
                    <span>{item.status || "unknown"}</span>
                    <time>{formatTime(item.updated_at || item.created_at)}</time>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function describeSession(item: SessionHistoryItem): string {
  const parts = [
    item.has_structure ? "结构" : "",
    item.has_rule_report ? "规则" : "",
    item.has_fix_queue ? "修复" : "",
    item.has_generation ? "生成" : ""
  ].filter(Boolean);
  return parts.length ? parts.join(" / ") : "解析流程";
}

function formatTime(value?: string): string {
  if (!value) return "未记录时间";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}
