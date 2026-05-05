import { JsonPreview } from "../components/common";

export function GeneratePage({
  generated,
  downloadUrl,
  canDownload
}: {
  generated: Record<string, unknown> | null;
  downloadUrl: string;
  canDownload: boolean;
}) {
  return (
    <div className="panel">
      <div className="panelHeader">
        <h2>生成结果</h2>
        <a className={canDownload ? "buttonLink" : "buttonLink disabled"} href={canDownload ? downloadUrl : undefined}>
          下载 DOCX
        </a>
      </div>
      <JsonPreview value={generated ?? {}} />
    </div>
  );
}
