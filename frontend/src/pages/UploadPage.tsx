import { useState } from "react";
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
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState("");

  function handleFileChange(file: File | undefined) {
    setUploadError("");
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".docx")) {
      setSelectedFile(null);
      setUploadError("仅支持 .docx 格式的 Word 论文。请先另存为 .docx 后再上传。");
      return;
    }
    setSelectedFile(file);
    onUpload(file);
  }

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
      <div className="uploadControls">
        <label className={busy ? "mobileUploadPicker disabled" : "mobileUploadPicker"} htmlFor="paper-docx-upload">
          <span className="mobileUploadAction">{busy ? "上传处理中" : "选择 Word 论文"}</span>
          <strong>{selectedFile ? selectedFile.name : "从手机文件中选择 .docx"}</strong>
          <small>
            {selectedFile
              ? `${formatFileSize(selectedFile.size)} · 已选择`
              : "iPhone 可从“文件”App 选择；Android 可从文件管理器选择。"}
          </small>
        </label>
        <input
          id="paper-docx-upload"
          className="mobileUploadInput"
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          disabled={busy}
          onChange={(event) => {
            handleFileChange(event.target.files?.[0]);
            event.currentTarget.value = "";
          }}
        />
      </div>
      {uploadError && <div className="notice warningNotice">{uploadError}</div>}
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

function formatFileSize(size: number) {
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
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
