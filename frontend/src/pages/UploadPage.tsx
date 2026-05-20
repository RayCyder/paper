import { useState } from "react";
import type { DocumentHistoryItem, DocumentRecord, SessionHistoryItem } from "../types/workflow";
import { LoadingButton } from "../components/common";

export function UploadPage({
  onUpload,
  onStartParse,
  onSelectDocument,
  onForgetDocument,
  onSelectSession,
  busy,
  documentRecord,
  documentHistory,
  sessions,
  documentShareUrl,
  sessionShareUrl,
  activeSessionId,
  uploadNotice,
  loadingActions
}: {
  onUpload: (file: File) => void;
  onStartParse: () => void;
  onSelectDocument: (item: DocumentHistoryItem) => void;
  onForgetDocument: (documentId: string) => void;
  onSelectSession: (sessionId: string) => void;
  busy: boolean;
  documentRecord: DocumentRecord | null;
  documentHistory: DocumentHistoryItem[];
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
      <section className="historySection documentHistorySection">
        <div className="panelHeader">
          <div>
            <h3>曾经上传的论文</h3>
            <p className="mutedText">仅保存在当前浏览器本地，不缓存 Word 文件本体。</p>
          </div>
          <span>{documentHistory.length} 篇</span>
        </div>
        {documentHistory.length === 0 ? (
          <div className="emptyPreview">暂无本地论文历史，上传后会自动记录。</div>
        ) : (
          <ul className="documentHistoryList">
            {documentHistory.map((item) => {
              const selected = item.document_id === documentRecord?.document_id;
              const restoreLoading = loadingActions[`upload.document.${item.document_id}`];
              return (
                <li key={item.document_id} className={selected ? "active" : item.unavailable ? "unavailable" : ""}>
                  <LoadingButton
                    type="button"
                    onClick={() => onSelectDocument(item)}
                    disabled={busy}
                    loading={restoreLoading}
                    loadingLabel={item.unavailable ? "重试中" : "恢复中"}
                  >
                    <strong title={item.filename}>{item.filename}</strong>
                    <span title={item.latest_status || "未生成报告"}>
                      {item.unavailable ? "记录失效" : item.latest_status || "本地记录"}
                    </span>
                    <time title={formatTime(item.last_opened_at || item.uploaded_at)}>
                      {formatTime(item.last_opened_at || item.uploaded_at)}
                    </time>
                  </LoadingButton>
                  <button
                    type="button"
                    className="ghostButton"
                    disabled={busy}
                    onClick={() => onForgetDocument(item.document_id)}
                    title="只从本地历史移除，不删除服务器文件"
                  >
                    移除
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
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
