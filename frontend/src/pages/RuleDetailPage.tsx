import { useEffect, useMemo, useState } from "react";
import { JsonPreview, LoadingButton, Metric } from "../components/common";
import type { FormatRuleDetailPayload, FormatRuleTestDatasetCatalogPayload, FormatRuleTestPayload } from "../types/workflow";

export function RuleDetailPage({
  detail,
  selectedRuleId,
  onBack,
  onReload,
  onSave,
  onTest,
  testResult,
  testDatasets,
  canTest,
  loadingActions
}: {
  detail: FormatRuleDetailPayload | null;
  selectedRuleId: string;
  onBack: () => void;
  onReload: () => void;
  onSave: (ruleId: string, rule: Record<string, unknown>) => Promise<FormatRuleDetailPayload | null>;
  onTest: (rule: Record<string, unknown>, options?: { datasetId?: string; source?: "session" | "dataset" }) => Promise<FormatRuleTestPayload | null>;
  testResult: FormatRuleTestPayload | null;
  testDatasets: FormatRuleTestDatasetCatalogPayload | null;
  canTest: boolean;
  loadingActions: Record<string, boolean>;
}) {
  const rule = detail?.rule ?? null;
  const ruleId = detail?.rule_id || selectedRuleId;
  const catalogItem = detail?.catalog_item;
  const [editorText, setEditorText] = useState("");
  const [localError, setLocalError] = useState("");
  const [saveResult, setSaveResult] = useState<FormatRuleDetailPayload | null>(null);
  const datasets = testDatasets?.items ?? [];
  const [testSource, setTestSource] = useState<"dataset" | "session">("dataset");
  const [selectedDatasetId, setSelectedDatasetId] = useState("");

  useEffect(() => {
    setEditorText(rule ? JSON.stringify(rule, null, 2) : "");
    setLocalError("");
    setSaveResult(null);
  }, [rule]);

  useEffect(() => {
    if (!selectedDatasetId && datasets.length > 0) {
      setSelectedDatasetId(String(datasets[0]?.dataset_id ?? ""));
    }
  }, [datasets, selectedDatasetId]);

  const ruleIssueCount = detail?.rule_validation_issues?.length ?? 0;
  const parsedEditorRule = useMemo(() => parseRuleText(editorText), [editorText]);
  const editorGuideItems = useMemo(
    () => buildRuleEditorGuide(parsedEditorRule, detail, testResult, canTest),
    [canTest, detail, parsedEditorRule, testResult]
  );
  const validationStatus = useMemo(() => {
    if (saveResult?.updated) return "已保存";
    if (ruleIssueCount > 0) return "有问题";
    if (detail?.validation?.valid === true) return "通过";
    return "待检查";
  }, [detail?.validation?.valid, ruleIssueCount, saveResult?.updated]);

  async function handleSave() {
    setLocalError("");
    let parsed: unknown;
    try {
      parsed = JSON.parse(editorText);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
      return;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      setLocalError("规则定义必须是 JSON object。");
      return;
    }
    const payload = parsed as Record<string, unknown>;
    if (String(payload.id ?? "") !== ruleId) {
      setLocalError("规则 JSON 的 id 必须与当前规则 ID 一致。");
      return;
    }
    const result = await onSave(ruleId, payload);
    if (result) {
      setSaveResult(result);
    }
  }

  async function handleTest() {
    const parsed = parseEditorRule();
    if (!parsed) return;
    await onTest(parsed, { source: testSource, datasetId: selectedDatasetId });
  }

  function parseEditorRule(): Record<string, unknown> | null {
    setLocalError("");
    let parsed: unknown;
    try {
      parsed = JSON.parse(editorText);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
      return null;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      setLocalError("规则定义必须是 JSON object。");
      return null;
    }
    const payload = parsed as Record<string, unknown>;
    if (String(payload.id ?? "") !== ruleId) {
      setLocalError("规则 JSON 的 id 必须与当前规则 ID 一致。");
      return null;
    }
    return payload;
  }

  return (
    <div className="panel ruleDetailPage">
      <div className="panelHeader">
        <div>
          <h2>规则详情</h2>
          <p className="panelLead">查看并修改正式规则 JSON；保存时由后端调用引擎契约校验，前端不解释规则语义。</p>
        </div>
        <div className="actions">
          <button type="button" onClick={onBack}>返回规则库</button>
          <LoadingButton
            type="button"
            onClick={onReload}
            disabled={!ruleId}
            loading={loadingActions["rules.detail.load"]}
            loadingLabel="加载中"
          >
            重新加载
          </LoadingButton>
          <LoadingButton
            type="button"
            onClick={handleSave}
            disabled={!ruleId || !editorText}
            loading={loadingActions["rules.detail.save"]}
            loadingLabel="保存中"
          >
            保存规则
          </LoadingButton>
          <LoadingButton
            type="button"
            onClick={handleTest}
            disabled={(testSource === "session" && !canTest) || (testSource === "dataset" && !selectedDatasetId) || !ruleId || !editorText}
            loading={loadingActions["rules.detail.test"]}
            loadingLabel="测试中"
          >
            测试规则
          </LoadingButton>
        </div>
      </div>

      <section className="catalogBoundary" aria-label="规则详情编辑边界">
        <div>
          <span>本页只做</span>
          <strong>编辑单条规则 JSON，并提交给引擎契约校验。</strong>
        </div>
        <div>
          <span>本页不做</span>
          <strong>不运行当前论文检查，不在前端解释规则语义。</strong>
        </div>
        <div>
          <span>保存后</span>
          <strong>刷新规则库和引擎契约，再回到论文检查页复跑报告。</strong>
        </div>
      </section>

      <section className="subpanel">
        <div className="metrics compactMetrics">
          <Metric label="规则 ID" value={ruleId || "-"} />
          <Metric label="分类" value={catalogItem?.category ?? "-"} />
          <Metric label="执行方式" value={catalogItem?.check_method_type ?? "-"} />
          <Metric label="契约状态" value={validationStatus} />
        </div>
        <div className="ruleDetailSummary">
          <div>
            <span>描述</span>
            <p>{catalogItem?.description ?? "尚未加载规则详情。"}</p>
          </div>
          <div>
            <span>AI 使用</span>
            <p>{catalogItem?.execution_policy?.ai_usage ?? "-"}</p>
          </div>
          <div>
            <span>修复覆盖</span>
            <p>{catalogItem?.repair_coverage?.covered ? "已覆盖" : "未覆盖"}</p>
          </div>
        </div>
      </section>

      <section className="subpanel ruleEditGuide" aria-label="规则编辑指引">
        <div className="sectionHeader">
          <h3>编辑指引</h3>
          <span className="issueMeta">只提示关键字段是否齐备；是否合格以后端契约和测试结果为准。</span>
        </div>
        <div className="ruleGuideGrid">
          {editorGuideItems.map((item) => (
            <div className={item.ready ? "ready" : "pending"} key={item.label}>
              <span>{item.ready ? "已就绪" : "待处理"}</span>
              <strong>{item.label}</strong>
              <p>{item.description}</p>
            </div>
          ))}
        </div>
        {detail?.guidance && detail.guidance.length > 0 && (
          <ul className="ruleDraftGuidance">
            {detail.guidance.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}
      </section>

      {(localError || ruleIssueCount > 0 || saveResult?.updated) && (
        <section className={`notice ${localError || ruleIssueCount > 0 ? "warningNotice" : ""}`}>
          {localError && <p>JSON 本地校验失败：{localError}</p>}
          {ruleIssueCount > 0 && <p>规则契约存在 {ruleIssueCount} 个问题，保存不会写入正式规则库。</p>}
          {saveResult?.updated && <p>规则已保存，并已刷新规则库与引擎契约。</p>}
        </section>
      )}

      <section className="subpanel">
        <div className="sectionHeader">
          <h3>规则 JSON</h3>
          <span className="issueMeta">修改完整规则对象；`id` 不允许变更。</span>
        </div>
        <textarea
          className="jsonEditor"
          value={editorText}
          onChange={(event) => setEditorText(event.target.value)}
          spellCheck={false}
          rows={28}
        />
      </section>

      <section className="subpanel" aria-label="规则测试结果">
        <div className="sectionHeader">
          <h3>测试数据校验</h3>
          <span className="issueMeta">可使用固定样例集或当前检查报告解析数据运行单条规则；不写规则库。</span>
        </div>
        <div className="ruleTestControls">
          <label>
            <span>测试数据来源</span>
            <select value={testSource} onChange={(event) => setTestSource(event.target.value as "dataset" | "session")}>
              <option value="dataset">固定样例集</option>
              <option value="session">当前检查报告</option>
            </select>
          </label>
          <label>
            <span>样例集</span>
            <select
              value={selectedDatasetId}
              onChange={(event) => setSelectedDatasetId(event.target.value)}
              disabled={testSource !== "dataset" || datasets.length === 0}
            >
              {datasets.map((dataset) => (
                <option value={dataset.dataset_id ?? ""} key={dataset.dataset_id}>
                  {dataset.label ?? dataset.dataset_id}
                </option>
              ))}
            </select>
          </label>
          <p>
            {testSource === "dataset"
              ? selectedDatasetDescription(datasets, selectedDatasetId)
              : canTest
                ? "使用当前上传论文的 content-map 与 chapter-map 测试。"
                : "当前没有可用检查报告，请先上传论文并完成解析。"}
          </p>
        </div>
        <div className="metrics compactMetrics">
          <Metric label="测试状态" value={testResult?.status ?? (canTest ? "待测试" : "需要检查报告")} />
          <Metric label="数据来源" value={testResult?.dataset?.label ?? (testSource === "dataset" ? "固定样例集" : "当前检查报告")} />
          <Metric label="规则数" value={testResult?.summary?.rule_count ?? 0} />
          <Metric label="通过" value={testResult?.summary?.passed_count ?? 0} />
          <Metric label="失败" value={testResult?.summary?.failed_count ?? 0} />
        </div>
        {testResult?.report && (
          <details className="rawStructure">
            <summary>单规则测试报告 JSON</summary>
            <JsonPreview value={testResult.report} />
          </details>
        )}
      </section>

      <details className="rawStructure">
        <summary>规则契约校验结果</summary>
        <JsonPreview
          value={{
            validation: detail?.validation ?? null,
            rule_validation_issues: detail?.rule_validation_issues ?? []
          }}
        />
      </details>
    </div>
  );
}

function parseRuleText(value: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function buildRuleEditorGuide(
  rule: Record<string, unknown> | null,
  detail: FormatRuleDetailPayload | null,
  testResult: FormatRuleTestPayload | null,
  canTest: boolean
) {
  const selector = valueAsObject(rule?.selector);
  const checkMethod = valueAsObject(rule?.check_method);
  const executionPolicy = valueAsObject(rule?.execution_policy);
  const requiredEvidence = Array.isArray(rule?.required_evidence) ? rule?.required_evidence : [];
  const validationReady = detail?.validation?.valid === true && (detail.rule_validation_issues?.length ?? 0) === 0;
  const testReady = testResult?.status === "tested";
  return [
    {
      label: "定位目标",
      ready: Boolean(selector?.target_type && selector?.relationship && rule?.node_id),
      description: "确认 node_id、selector.target_type 和 relationship 能定位论文结构。"
    },
    {
      label: "证据输入",
      ready: requiredEvidence.length > 0,
      description: "声明规则需要的解析证据，例如 text_blocks、style_rfonts 或 run_format_overrides。"
    },
    {
      label: "检查方法",
      ready: Boolean(checkMethod?.type),
      description: "确认 check_method.type 与 params 已描述规则如何判定。"
    },
    {
      label: "执行策略",
      ready: Boolean(executionPolicy?.engine && executionPolicy?.ai_usage),
      description: "确认 deterministic / AI 辅助 / AI 主判定及失败策略。"
    },
    {
      label: "契约校验",
      ready: validationReady,
      description: "保存前必须通过引擎格式规则契约校验。"
    },
    {
      label: "测试数据",
      ready: testReady,
      description: canTest ? "用当前检查报告解析数据运行单条规则。" : "先上传论文并生成检查报告，再运行单规则测试。"
    }
  ];
}

function valueAsObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function selectedDatasetDescription(
  datasets: NonNullable<FormatRuleTestDatasetCatalogPayload["items"]>,
  datasetId: string
) {
  const dataset = datasets.find((item) => item.dataset_id === datasetId);
  if (!dataset) return "规则测试样例集尚未加载。";
  return `${dataset.description ?? "固定规则测试样例。"} 内容块 ${dataset.content_item_count ?? 0} 个，章节 ${dataset.chapter_count ?? 0} 个。`;
}
