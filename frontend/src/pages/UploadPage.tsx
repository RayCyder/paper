import type { DocumentRecord } from "../types/workflow";

export function UploadPage({
  onUpload,
  busy,
  documentRecord
}: {
  onUpload: (file: File) => void;
  busy: boolean;
  documentRecord: DocumentRecord | null;
}) {
  return (
    <div className="panel">
      <h2>上传论文</h2>
      <input
        type="file"
        accept=".docx"
        disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onUpload(file);
        }}
      />
      {documentRecord && (
        <dl className="meta">
          <dt>文件</dt>
          <dd>{documentRecord.filename}</dd>
          <dt>编号</dt>
          <dd>{documentRecord.document_id}</dd>
        </dl>
      )}
    </div>
  );
}
