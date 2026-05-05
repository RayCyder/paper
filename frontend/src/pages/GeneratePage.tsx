import { JsonPreview } from "../components/common";
import type { PreviewPayload } from "../types/workflow";

export function GeneratePage({
  generated,
  preview,
  downloadUrl,
  canDownload,
  canPreview,
  onPreview
}: {
  generated: Record<string, unknown> | null;
  preview: PreviewPayload | null;
  downloadUrl: string;
  canDownload: boolean;
  canPreview: boolean;
  onPreview: () => void;
}) {
  return (
    <div className="panel">
      <div className="panelHeader">
        <h2>生成结果</h2>
        <div className="actions">
          <button type="button" onClick={onPreview} disabled={!canPreview}>
            刷新预览
          </button>
          <a className={canDownload ? "buttonLink" : "buttonLink disabled"} href={canDownload ? downloadUrl : undefined}>
            下载 DOCX
          </a>
        </div>
      </div>
      <div className="previewShell">
        <div className="previewHeader">
          <strong>在线预览</strong>
          <span>
            {preview?.summary?.download_ready ? "生成稿可下载" : "生成稿未就绪"}
            {preview?.summary?.preview_item_count ? ` · ${preview.summary.preview_item_count} 个内容块` : ""}
          </span>
        </div>
        {preview?.html ? (
          <iframe className="previewFrame" title="论文在线预览" srcDoc={preview.html} />
        ) : (
          <div className="emptyPreview">生成或刷新后显示只读审阅预览。</div>
        )}
      </div>
      <JsonPreview value={generated ?? {}} />
    </div>
  );
}
