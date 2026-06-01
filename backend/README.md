# 2026-05-27 FastAPI Web 化第二阶段实施轮（文档与分层对齐）

## 三主线执行目标（backend 视角）

1) 结构解析线  
- `POST /api/documents`、`POST /api/documents/{document_id}/parse`、`GET /api/sessions/{session_id}/structure`  
- 负责会话与任务映射，所有结构事实读取自 `paper-formater` artifact 与 `/api/engine-contract` 摘要，不做本地语义判断。

2) 规则检查与修复线（优先）  
- `POST /api/sessions/{session_id}/rules/run`  
- `POST /api/sessions/{session_id}/fixes/propose`  
- `POST /api/sessions/{session_id}/fixes/{fix_id}/approval`  
- `POST /api/sessions/{session_id}/fixes/replay`  
- 只持久化 `fix_plan` / `fix_artifacts` / 用户审批，不能新增规则语义逻辑或 OOXML 写入。

3) 模板填充线  
- `POST /api/sessions/{session_id}/generate`  
- `GET /api/sessions/{session_id}/preview`  
- `GET /api/sessions/{session_id}/download/{artifact}`  
- 生成任务只返回可下载产物路径与复验状态；复验结果来自 engine 对比契约与后处理报告。

## 本轮实现边界（遵循“功能与 web 框架分离”）

- 先做最小 API 切片，按序支持：
  - 上传 -> 解析 -> 结构确认 -> 规则报告 -> 修复审批 -> 生成预览下载
- 用户主动标记：
  - 新增 `POST /api/sessions/{session_id}/user-marks`（入库为 candidate，不直接改正式规则库）  
  - `GET /api/user-marks/{mark_id}`（查看 candidate + AI 转换草案）  
  - 通过 `approval` 流程写入 `fix-library` / `rule-library` 草案库。
- 不进入 backend 的范围：
  - AI 模型调用决策、规则匹配表达式求值、内容修复实际编辑。

## 里程碑（每周滚动）

- 里程碑1：规则与修复协议统一为纯文档驱动（engine schema + preview）。  
- 里程碑2：修复提案接口加入 `rule_fix` 与 `ai_fix` 标记和风控字段。  
- 里程碑3：`/api/engine-contract` 增补“当前轮次 rule/fix catalog 版本 + hash”摘要字段，辅助离线漂移审计。

## 本轮执行日志

- 2026-06-01：DashScope provider 默认显式关闭 thinking：后端新增 `PAPER_WEB_DASHSCOPE_THINKING_TYPE=disabled` 默认值，engine 请求体向阿里云百炼兼容接口发送 `enable_thinking: false`，不发送 DeepSeek 专属 `thinking` 字段。验证：engine DashScope payload 单测、backend AI runtime contract 单测、`backend/scripts/setup_backend.sh --check`。
- 2026-06-01：项目默认 AI provider 切换为 `dashscope-api`；未设置 `PAPER_WEB_AI_PROVIDERS` 时后端会使用阿里云百炼兼容接口和 `deepseek-v4-flash`，仍可通过环境变量显式切回 `deepseek-api`。验证：backend AI runtime contract 单测、`backend/scripts/setup_backend.sh --check`。
- 2026-06-01：新增阿里云百炼 OpenAI 兼容 provider `dashscope-api`，默认 endpoint `https://dashscope.aliyuncs.com/compatible-mode/v1`、模型 `deepseek-v4-flash`，密钥读取 `PAPER_WEB_DASHSCOPE_API_KEY` / `DASHSCOPE_API_KEY`；后端只透传 provider 配置和脱敏 runtime summary，不把 `deepseek-api` 静默替换成 DashScope。验证：engine AI provider/options 单测、backend AI runtime 单测、`backend/scripts/setup_backend.sh --check`。
- 2026-06-01：排查 DeepSeek 调用变慢后确认真实任务中 `chaptermap_v2_holistic_structure_review` 单次 provider 调用可达 `294.506s`，章节内容复核 `37` 个 target 在固定 `600s` worker deadline 下会于 `32/37` 被判超时。后端现在只读调用 engine workload 摘要，按 `ceil(target_count / review_concurrency) * provider_timeout` 给 `run_structure_ai_review_batch` / `run_structure_content_ai_review_batch` 设置 deadline；provider 单次超时仍由 engine progress timeout 约束。验证：目标 parse-progress 回归、`backend/scripts/setup_backend.sh --check`、禁用 live AI 的 `real.txt` 回放 `failure_count=0`。
- 2026-06-01：废弃 Web 旧 `/api/sessions/{session_id}/structure/ai-review/apply` 入口，人工“采用 AI 结构”只允许经结构确认 `/structure-confirmations` 与 `/structure-confirmations/apply` 应用；`run_structure_ai_review_batch` 仍是章节结构批量复核主流程。结构确认应用后若尚未生成章节内容结构复核产物，会先排队 `run_structure_content_ai_review_batch`，再由内容复核通过后自动进入规则检查。验证：目标 parse-progress 回归 2 项、`npm run smoke:workflow`、`backend/scripts/setup_backend.sh --check` 通过。
- 2026-06-01：同步 engine-owned `generated-format-manual-resolution-plan-contract` 新字段计数，`group_field_count=10`、`list_field_count=5`，并在 backend contract test 中继续断言 `/api/engine-contract` 只读透传 engine summary/hash，不解释 generated-format 语义。该修复配套 `paper-formater` 的 manual_resolution Markdown 明细展示。
- 2026-05-28：真实 `real.txt` 8 条 session 的 session/preview/rule-report/generated-comparison/download/history/task timeline 恢复仍可用，`failure_count=0`、`stage_mismatch_sessions=[]`。本轮让 replay 对选定 structured rule 增加真实断言：`abstract_en.format.keyword_separator` 在已有检查目标或 detail 时必须保留 engine `failure_details.expected/actual`，否则输出 `selected_rule_structured_details_missing`；target-not-found 且 `checked_target_count=0` 不误报。验证：回放脚本单测 10 项、py_compile、真实 8-session 回放通过。
- 2026-05-28：真实 `real.txt` 回放发现 `a5c23c19-6803-4cbc-a90d-abb170cc54e0` 已经预览/下载/生成稿复检 clear，却被历史 `run_structure_ai_review_batch` timeout gate 拉回 `current_stage=structure`。任务恢复层现在只把旧结构任务本身标为 `TaskTimeoutError`，当 session 已有生成/复检下游交付时不再覆盖 session 状态；workflow 恢复在 engine 已到 `fixes_ready` 时忽略旧本地 timeout gate。验证：目标 workflow/task timeline 回归 25 项通过，真实 8-session 回放 `failure_count=0`、`stage_mismatch_sessions=[]`。
- 2026-05-28：真实 structure session `41ba465b-3253-4c2f-9bb1-b150a85a307b` 的章节结构复核任务 `8d1a3efe...` 在 DeepSeek API 调用处超过 progress `timeout=300` 后仍等到 worker `600` 秒 lease，页面持续显示运行中。后端任务恢复层现在把 AI/provider progress timeout 作为硬失败恢复条件，并兼容旧的 `interrupted + use_ai + timeout` 记录：任务落为 `failed / TaskTimeoutError / task_timeout`，session 写入 `structure_ai_review_failed` 和 `structure_ai_review_timeout` gate。验证：目标 task timeline 回归、py_compile、真实 session 恢复通过；完整 `backend/test/test_task_timeline_contract.py` 仍有 5 个既有生成/修复/规则 worker 用例失败，失败点与本轮超时路径无关，已记录为待拆分验证。
- 2026-05-28：真实 `real.txt` 8 条 session 的 session/preview/rule-report/generated-comparison/download/history/task timeline 恢复仍可用，`failure_count=0`、`stage_mismatch_sessions=[]`。本轮把 engine-owned `rule-issue-view-structured-fields-contract` 接入 `/api/engine-contract` 的 `format_rules.rule_issue_view_structured_fields` 摘要，并把 compare CLI 加入 `backend/scripts/setup_backend.sh --check` 漂移检查；FastAPI 不解析 `raw_failure` 或规则 ID 来重建 expected/actual 文案。验证：engine rule issue-view 测试、backend engine-contract 测试、setup check 和真实回放通过。
- 2026-05-28：真实 `real.txt` 8 条 session 的 session/preview/rule-report/generated-comparison/download/history/task timeline 恢复均可用，`failure_count=0`、`stage_mismatch_sessions=[]`。本轮让 `backend/scripts/replay_real_sessions.py` 回放 `/rule-report` 并从 engine-owned `issue_view` 统计 `rule_issue_*` 字段，便于在真实回归摘要中直接看见结构化 failure detail 与 expected/actual 是否丢失；当前 `2a12ac37...` 输出 `rule_issue_structured_expected_actual_count=1`。验证：回放脚本单测、py_compile、真实 8-session 回放通过。
- 2026-05-28：真实 `real.txt` 8 条 session 的 session/preview/generated-comparison/download/history/task timeline 恢复均可用，`failure_count=0`、`stage_mismatch_sessions=[]`。剩余 warning-only 人工项仍是 `0d7e88d8...` 引用源稿修改和 `a0acabcf...` 摘要/签名资产输入。本轮把 engine-owned `template-fill-post-check-metadata-contract` 接入 `/api/engine-contract`，后端只透传 `template_generation_readiness.post_check_metadata` 摘要和 `metadata_contract_hash`，并在 `backend/scripts/setup_backend.sh --check` 中调用 engine compare CLI；FastAPI 不解析模板填充语义。验证：目标 engine contract 单测、setup check 和真实 8-session 回放通过。
- 2026-05-28：真实 `real.txt` 7 条 session 的 session/preview/generated-comparison/download/history 恢复均可用，`failure_count=0`。剩余 warning-only 人工项现在由 `backend/scripts/replay_real_sessions.py` 输出 engine-owned `manual_resolution_plan.groups` 摘要：`0d7e88d8...` 为 `manual_reference_citation_update`，`a0acabcf...` 为 `manual_abstract_rewrite`、`signature_asset_import`、`signature_text_completion`，并列出规则 ID 与 post-check。脚本只记录 artifact 诊断字段，不解释规则语义。验证：回放脚本单测 5 项通过，真实回放 `failure_count=0`，`backend/scripts/setup_backend.sh --check` 通过。
- 2026-05-28：真实 `real.txt` 7 条 session 的 session/preview/generated-comparison/download/history 恢复均可用，剩余仍是 `0d7e88d8...` 1 个引用人工 warning 和 `a0acabcf...` 5 个摘要/签名人工 warning。本轮把 `/api/engine-contract` 的 hash/字段漂移校验接入 `backend/scripts/setup_backend.sh --check`：新增 `backend/scripts/verify_engine_contract.py` 只读导出 backend contract，再调用 engine CLI compare locator display 与 manual resolution plan 契约；FastAPI 仍不解析 generated-format 语义。验证：脚本/engine contract 单测 4 项通过，setup check 两个 drift check 均 `match`，真实回放 `failure_count=0`。
- 2026-05-28：真实 `real.txt` 7 条 session 的 session/preview/generated-comparison/download/history 恢复均可用，剩余仍是 `0d7e88d8...` 1 个引用人工 warning 和 `a0acabcf...` 5 个摘要/签名人工 warning。本轮接入 engine-owned `generated-format-manual-resolution-plan-contract` 摘要：`/api/engine-contract` 只读透传 schema、输出数量、分组字段、post-check 来源和 `plan_contract_hash`，不解析 generated-format artifact 或规则语义。验证：目标 engine contract 单测、workflow smoke、React/Vite build、backend setup check 和真实回放 `failure_count=0` 通过。
- 2026-05-28：真实 `real.txt` 7 条 session 的 session/preview/generated-comparison/download/history 恢复均可用，剩余仍是 `0d7e88d8...` 1 个引用人工 warning 和 `a0acabcf...` 5 个摘要/签名人工 warning。本轮把临时 TestClient 回放固化为 `backend/scripts/replay_real_sessions.py`，脚本只验证 FastAPI 编排和 artifact 恢复，不解释规则语义；warning-only 人工整改不算失败，HTTP 错误或 history 未选中会失败。验证：脚本单测 3 项通过，真实回放 `failure_count=0`。
- 2026-05-28：真实 `real.txt` 7 条 session 的 session/preview/generated-comparison/download/history 恢复均可用；`0d7e88d8...` 和 `a0acabcf...` 仍只剩人工源 DOCX/签名资产 warning。本轮补后端任务状态恢复回归：创建真实 `run_structure_ai_review_batch` interrupted task record，验证 engine workflow 已 structure-ready 时旧 interrupted worker 记录不会再覆盖 clean structure gate，rules 阶段仍可开放。验证：目标 workflow stage state 单测和真实 TestClient 回放通过。
- 2026-05-28：真实 session `d7ef3b03-4e21-428b-b375-c64163128077` 的 workflow stage state 已清理旧嵌套 `content_review`，但 `/api/sessions/{session_id}` 公开 session 摘要仍从持久化 `structure_ai_review_gate.summary` 泄露旧 `content_review.issue_count=1`。后端恢复摘要现在在 workflow structure gate ready 且章节/内容复核 issue 均为 0 时同步清理公开 gate 摘要，并保留 `resolved_issue_count`。验证：新增 session reload 回归、相关 workflow state 单测、真实 TestClient 回放、`py_compile` 和 `backend/scripts/setup_backend.sh --check` 通过。
- 2026-05-28：真实 session `0d7e88d8-6331-40f2-90bf-5c45fa9caeb0` 的参考文献引用缺口已由 engine 标成 `manual_reference_citation_update`，但历史恢复摘要把 `manual_resolution_plan` 中的 `rule_ids` / `post_checks` 压成计数，导致 Web 恢复后缺少人工整改验收标准。后端 session restore 摘要现在保留这两个字符串数组，其它大列表仍只输出计数。验证：目标 workflow stage state 单测、真实 `0d7e...` TestClient 恢复/preview/download 回放、`backend/scripts/setup_backend.sh --check` 通过。
- 2026-05-28：真实 session `a0acabcf-9eb3-48d9-854f-4f429cad8f8e` 仍为 5 项人工摘要/签名 warning，preview/download 为 `ready_with_warnings`。本轮补齐受控源 DOCX 重传的后端审计上下文：`POST /api/documents` 和 `POST /api/documents/{document_id}/parse` 可接收 `manual_resolution_source_session_id`，验证源 session token 后把 generated comparison 的 `manual_resolution_plan` 压缩保存到新 session 的 `manual_resolution_source`，task context 只保留 source session 与人工项数量，不保存 token。验证：目标 parse progress 单测、`py_compile`、真实 API 回放、`backend/scripts/setup_backend.sh --check` 通过。
- 2026-05-28：真实 session `47107fee-f6e1-4398-a357-d0faf45eca04` 已完成结构确认、规则检查、生成稿复检和下载授权，但 workflow structure summary 仍混入旧 engine chapter review artifact 的 `chapter_review_issue_count=1`。后端恢复层现在在本地 structure confirmation/application 已 ready 且 resolved gate ready 时，把 structure source 的 chapter/content review status 归一为 `ready`，并清零旧 chapter/content issue 计数，保留 `resolved_issue_count` 审计。验证：目标 workflow stage state 单测、`py_compile` 和真实 API 回放通过；`47107fee...` 返回 structure ready/0 issue、preview `download_ready=true`。
- 2026-05-27：补齐后端主读我文档三主线、接口切片与用户标记候选生命周期说明，并与现有 `/api/engine-contract` 校验策略对齐。  
- 2026-05-27 复盘：`cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check` 通过；`backend setup ok` 与 `engine contract: ok`。  
- 2026-05-27：真实 session `a0acabcf-9eb3-48d9-854f-4f429cad8f8e` 生成稿复检 artifact 已收敛到 5 个人工内容/资产门禁，但 `session.json` 仍保留旧的 8 项整改队列。后端 `/api/sessions/{session_id}` 与 `/api/sessions/{session_id}/generated-comparison` 现在统一走 artifact hydration 并持久化最新 generated comparison summary，避免 Web 恢复和后续下载门禁读到旧计数。真实回放后 session 持久化为 `generated_rules_unresolved`、`unresolved_rule_count=5`、`new_failed_rule_count=0`、`remaining_action_queue=5`。
- 2026-05-27：修复 `/api/sessions/{session_id}/structure` 恢复结构确认时只返回 session 摘要、不回填 `structure-confirmation.json` decisions 的问题；已加回归覆盖“session 只有 confirmation 摘要但 artifact 保存完整 decisions”的旧会话。验证：`pytest backend/test/test_parse_progress_contract.py -q -k test_structure_endpoint_uses_applied_structure_overrides` 通过。
- 2026-05-27：真实 fixes 阶段 session `d7ef3b03-4e21-428b-b375-c64163128077` 复查发现后端 `/download` 仍只按 DOCX 产物存在放行，可能绕过前端“风险未清”提示。后端下载授权现在先从 generated comparison artifact 恢复状态，仅当状态为已对比通过且无结构/新增/未解决/源稿未检查/remaining queue 风险时才允许下载；`preview.summary.download_ready` 同步使用该授权结果。真实 session 本地 API 复核：预览 `download_ready=false`、阻断数 4，直接下载返回 `409 generated_comparison_not_clear`。
- 2026-05-27：真实 structure 阶段 session `0d7e88d8-6331-40f2-90bf-5c45fa9caeb0` 回归发现 workflow gate/facts 已按 engine 当前 normalizer 归零，但后端合并 `workflow_stage_state` 时仍让 session 内旧 `structure_ai_review_gate=blocked` summary 覆盖 engine 重算摘要，导致同一响应中同时出现 content issue `0` 和旧嵌套 `2`。后端现在只在本地 review 仍处于当前 failed/running/queued 或 engine 未给出 clean ready review 时使用本地 gate 覆盖；engine 已明确章节复核和内容复核 ready 时，忽略旧 blocked summary。真实 API 复核：`0d7e88d8...` 的 structure gate 为 `ready`，`chapter_content_review_issue_count=0`，不再暴露旧嵌套 `content_review.issue_count=2`。
- 2026-05-27：真实任务状态恢复回归。先复跑 `d7ef3b03-4e21-428b-b375-c64163128077` 的 generated-format comparison，当前 engine 清空旧 4 个 unresolved，预览/下载恢复为 `generated_rules_compared` 与 `download_ready=true`。随后发现 `0d7e88d8...` 和 `a5c23c19...` 的 engine workflow 已 `structure_ready=true`，但公开 session status 仍保留旧 `structure_ai_review_blocked/running`；后端恢复层现在在 engine structure gate ready 且没有真实 queued/running 复核任务时刷新为 `structure_ready`，已 interrupted 的旧任务不再阻止恢复。验证：目标 workflow atomicity 单测 4 项通过，真实两个 structure session API 均返回 `status=structure_ready`。
- 下次动作：继续同一真实 session 的人工门禁链路；优先补签名图片/摘要改写的导入或审批入口，而不是在后端或前端静默改正文/资产。

# web backend

## 2026-05-27 generated-format locator attribution checksum 透传

本轮把 `paper-formater` 的 generated-format locator attribution Markdown 展示限制 checksum 接入 `/api/engine-contract`。后端只透传 `display_contract_hash` 与 `checksum_algorithm`，不解析 generated-format comparison JSON 或 failure 字符串。

完成：

1. `backend/app/api/system.py` 在 `generated_format.locator_attribution_markdown_display` 下返回 engine-owned 指纹字段。
2. `backend/test/test_engine_contract.py` 固定 hash 格式和 checksum algorithm，避免后端契约丢失离线漂移判断依据。

验证：

```bash
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_engine_contract.py
backend/scripts/setup_backend.sh --check
```

结果：后端 engine contract 测试 2 项通过；部署脚本 check-only 通过，`engine contract: ok`。

## 2026-05-27 generated-format locator attribution Markdown 展示限制透传

本轮把 `paper-formater` 的 generated-format locator attribution Markdown 展示限制 contract 摘要接入 `/api/engine-contract`。后端只透传 definition、schema、source、Markdown 输出数量、boundary fact id 展示上限、溢出标记和原始 JSON 字段，不解析 generated-format comparison JSON 或 failure 字符串。

完成：

1. `backend/app/api/system.py` 在 `generated_format.locator_attribution_markdown_display` 下返回 engine-owned contract 摘要。
2. `backend/test/test_engine_contract.py` 固定该摘要，避免后端契约丢失 Markdown 展示限制。

验证：

```bash
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_engine_contract.py
backend/scripts/setup_backend.sh --check
```

结果：后端 engine contract 测试 2 项通过；部署脚本 check-only 通过，`engine contract: ok`。

## 2026-05-27 media bindings split contract 透传

本轮把 `paper-formater` 的 `paper_structure_tree.indexes.media_bindings` split provenance contract 摘要接入 `/api/engine-contract`。后端只透传 schema、split source、字段数量、source block 字段数量、hash 和 checksum，不解析 `paper-structure-tree.json` 或媒体绑定语义。

完成：

1. `backend/app/api/system.py` 在 `structure.paper_structure_tree.media_binding_split_summary` 下返回 engine-owned contract 摘要。
2. `backend/test/test_engine_contract.py` 固定该摘要，避免后端契约漂移或丢失 split provenance hash。

验证：

```bash
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_engine_contract.py
backend/scripts/setup_backend.sh --check
```

结果：后端 engine contract 测试 2 项通过；部署脚本 check-only 通过，`engine contract: ok`。

## 2026-05-27 media_split_candidates index contract 透传

本轮把 `paper-formater` 的 `paper_structure_tree.indexes.media_split_candidates` index contract 摘要接入 `/api/engine-contract`。后端只透传 schema、来源、字段数量、状态数量、hash 和 checksum，不解析 `paper-structure-tree.json` 或候选语义。

完成：

1. `backend/app/api/system.py` 在 `structure.paper_structure_tree.media_split_candidates` 下返回 engine-owned contract 摘要。
2. `backend/test/test_engine_contract.py` 固定该摘要，避免后端契约漂移或丢失 index hash。

验证：

```bash
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_engine_contract.py
backend/scripts/setup_backend.sh --check
```

结果：后端 engine contract 测试 2 项通过；部署脚本 check-only 通过，`engine contract: ok`。

## 2026-05-27 paragraph_units split contract 指纹透传

本轮把 `paper-formater` 输出的 paragraph unit split 模型指纹接入 `/api/engine-contract`。后端只透传 `split_model_hash` 与 `checksum_algorithm`，不解释拆分模型或 DOCX 语义。

完成：

1. `backend/app/api/system.py` 在 `structure.paragraph_units` 下返回 engine-owned `split_model_hash` 和 `checksum_algorithm`。
2. `backend/test/test_engine_contract.py` 固定指纹字段格式，避免后端摘要丢失离线漂移对比依据。

验证：

```bash
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_engine_contract.py
backend/scripts/setup_backend.sh --check
```

结果：后端 engine contract 测试 2 项通过；部署脚本 check-only 通过，`engine contract: ok`。

## 2026-05-27 paragraph_units split contract 透传

本轮把 `paper-formater` 新增的 paragraph unit split 模型接入 `/api/engine-contract`，后端只透传摘要，不解释 DOCX、媒体原子或结构语义。

完成：

1. `backend/app/api/system.py` 在 `structure.paragraph_units` 下暴露 schema version、split model schema、边界源数量、独立对象类型数量、禁止策略数量和 summary 字段名。
2. `backend/test/test_engine_contract.py` 固定该摘要，并同步旧 phase 断言到当前 engine contract 的 `natural_paragraph_projection`。
3. 没有新增路由业务逻辑，FastAPI 仍只调用 `formatter_service.get_structure_parse_contract()`。

验证：

```bash
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_engine_contract.py
backend/scripts/setup_backend.sh --check
```

结果：后端 engine contract 测试 2 项通过；部署脚本 check-only 通过，`engine contract: ok`。

## 2026-05-22 Web 化主流程分层与 API 切片（本轮文档交付）

本轮补齐后端执行边界与接口清单，强调“paper-formater 是事实源，FastAPI 只做编排”。

三段职责（固定）

1. 上传与会话
`POST /api/documents`、`POST /api/documents/{document_id}/parse` 建立任务、创建 session、记录上传会话和文件指纹。
1. 分析与校验
`POST /api/sessions/{session_id}/parse/{task_id}?`、`POST /api/sessions/{session_id}/structure/confirm`、`POST /api/sessions/{session_id}/rules/run` 控制解析确认、规则触发与阻断逻辑。
1. 修复与生成
`POST /api/sessions/{session_id}/fixes/propose`、`POST /api/sessions/{session_id}/fixes/apply`、`POST /api/sessions/{session_id}/generate`、`POST /api/sessions/{session_id}/preview` 形成修复建议、确认应用、生成稿、验证与下载。

三大主线到后端任务映射

1. 结构解析主线
解析结果只从 `paper-formater` workflow state 与 artifacts 透传给前端，包括 `parse_ready`、`structure_ready`、`workflow_stage_state`。
1. 规则与修复主线
规则检查、AI 辅助、修复建议全部由 `paper-formater` 产出，后端只记录 `task_id`、`artifact_path`、`summary` 与 `decision`。
1. 模板生成主线
生成与复检不在后端实现文法判定，后端只存储 `generation_task_id`、`generated_files`、`review_id` 并返回可下载链接。

后端执行清单（第一层）

1. 统一 `/api/engine-contract` 返回值到前端共享页面层，避免页面自行解释规则语义。
1. `workflow_stage_state` 缺失时仍返回可恢复结构，避免恢复环节因后端过渡态导致前端跳变。
1. `fixes/propose` 增加记录类型：`ai_fix`、`rule_fix`、`user_marked_fix`，并落库在 `fix-plan-preview` 与 `fix-plan-application` 里。
1. 统一下载文件命名与 token 保护方式，确保 `/api/download/{document_id}/{session_id}/{file}` 对外只发一次性引用。

本轮提交要求（继续沿用）

1. 每次代码改动后运行 `backend/scripts/setup_backend.sh --check`。
1. 回归测试固定放在 `paper/backend/test`，不改语义到前端目录。
1. README 每次改动补一条“本轮执行日志 + 验证命令 + 结果”。

本轮执行结果（计划稿）

1. 已明确接口分层与职责边界，下一步进入后端 `rules/fixes/generate` API 切片改造前的实现准备。

## 2026-05-22 web 化执行计划与边界（阶段1）

### 目标

在不改变语义的前提下，把 `paper-formater` 作为论文处理内核，FastAPI 只做服务编排、会话恢复、权限隔离和文件分发。

### 关键职责（固定）

1. 论文处理
   - 端口：`8000`
   - 接口层只做：接收上传、触发 `paper-formater` 任务、返回进度、汇总结果、暴露下载链接。
   - 核心解析、规则判定、修复执行、模板生成全部由 `paper-formater` 完成。

2. 任务状态与回放
   - 单会话级状态优先依赖 `paper-formater` 的 workflow stage contract。
   - Web 恢复逻辑仅消费已持久化的会话事实与引擎产物。
   - 任务失败可记录错误码与可重试建议，不在后端实现规则判断细节。

3. 规则与修复（AI + 规则）
   - 仅提供任务触发入口与确认结果记录：
     - 规则检查触发
     - AI 辅助建议生成（仅返回建议，不替代用户决策）
     - 用户确认后应用修复
     - 修复后复跑验证

4. 用户主动标记（标记即规则）
   - 接收用户问题标记并生成候选修复任务
   - 调度 `paper-formater` 进行规则/修复方案候选生成
   - 将 AI 修复方案和规则修复方案分别入库存证（用于审计）

5. 静态资源与下载
   - 生成文件落盘为可下载 artifact
   - 输出包括原稿解析产物、修复报告、生成 docx 与可复现元数据

### 分层实现顺序（阶段执行）

1. 阶段A：接口闭环
   - 文件上传 -> 分析任务 -> 结构确认 API -> 规则报告 API -> 修复与生成 API
2. 阶段B：会话恢复与错误恢复
   - 支持短期掉线恢复、任务续跑、报告页可见性
3. 阶段C：用户标记与 AI 方案上链
   - 标记提交 -> AI 分析 -> 规则提案 -> 人工确认 -> 写入规则库草稿
4. 阶段D：前端联调与体验收敛
   - 跟 `paper/frontend` 流程页进行 API 对账
   - 保证前端默认展示问题主线，预览可折叠

### 运行与验证

- 本地运行地址：`http://127.0.0.1:8000`
- 每轮改动后执行：`backend/scripts/setup_backend.sh --check`

### 本轮执行日志（阶段1）

- 时间：2026-05-22
- 完成：
  - 明确后端职责边界为“FastAPI 编排 + 会话 + 交付产物”
  - 明确 `paper-formater` 作为语义真源，后端不承载规则匹配/修复决策逻辑
  - 约定三类能力：规则报告、修复执行、模板生成均有专用任务入口与验证链路
- 待续：
  - 对齐 `paper/backend/test` 下的端到端回归清单
- 复盘：
  - 复验命令：`backend/scripts/setup_backend.sh --check`
  - 结果：`backend setup ok`，`engine contract: ok`
  - 风险：当前无代码变更，需在下一步补齐端到端接口任务并持续复跑该脚本

### 2026-05-22 结果复盘

- 本轮定位：文档边界冻结，不涉及新路由实现
- 后端校验可复用为每轮切片完成线
- 下一步建议：新建接口任务清单并按切片逐条落盘验证（上传/结构/规则/修复/生成）
- 二次复核记录（2026-05-22）：
  - 复跑 `backend/scripts/setup_backend.sh --check`
  - 结果与上次一致：`backend setup ok`，`engine contract: ok`

## 2026-05-15 workflow gate contract 收口（backend 第一轮）

本轮先处理“任务状态变化以 `paper-formater` 为准”这一条里的 backend 适配层问题。

已完成：

1. `backend/app/api/session_utils.py`
   - `workflow_parse_status()` 不再用本地 artifact existence 把 engine `blocked` 抬成 `ready`。
   - `workflow_structure_gate_status()` 不再用本地 `session.structure_ai_review_gate` 把 engine `blocked` 抬成 `ready`。
   - 本地 gate/artifact 现在只补路径、summary 和兼容字段，不再提升 gate readiness。
2. `backend/test/test_workflow_stage_state_contract.py`
   - 新增 parse gate / structure gate 两条 contract：
     - engine `blocked` 时，本地 tree 或本地 ready gate 都不能升级为 `ready`。

验证：

```bash
cd /Volumes/Apple/code/tools/paper
PYTHONPYCACHEPREFIX=/tmp/paper-stage-contract-pycache conda run -n base python -m unittest -v backend.test.test_workflow_stage_state_contract
backend/scripts/setup_backend.sh --check
```

结果：

- `backend.test.test_workflow_stage_state_contract` 13 项通过
- `backend/scripts/setup_backend.sh --check` 通过，`engine contract ok`

## 2026-05-15 Web 后端实施记录（功能边界版）

### 目标（当前自动化请求）

1. 解析结构：前端上传 `.docx` 后，FastAPI 只负责会话与任务编排，不直接实现解析规则，所有结构产物读取/判断统一来自 `paper-formater` 服务。
2. 规则与修复执行：后端只负责触发 `run_rules`、`run_ai_rules`、`fixes/propose`、`fixes/apply`、`generate/review` 等任务，并持久化任务时间线；规则是否可执行、AI修复是否需确认由引擎契约与会话字段决定。
3. 结果展示与下载：`rule-report`、`fixes`、`generated`、`generated_rule_comparison` 与 `preview/download` 通过统一 API 返回，前端按只读页面展示。

### 本轮执行内容（对应本次用户要求）

- 补齐并固定三段式职责说明：`paper-formater`（引擎）是单一事实源，Web 后端是编排器。
- 强调“前后端分离”规则：
  - 不在 API 内解释规则语义，不在路由层硬编码修复动作，不在后端内持有规则 DSL。
  - 所有规则、修复、解析和生成都来自 `paper-formater` 的接口/artifact。
- 明确 API 入口：上传(8000)与前端(5173)仍保持现状，后续所有新功能按该端口边界交付。
- 本轮为接下来工程排程提供可执行边界，不新增业务路由改写。

### 本轮验证

- `cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check`（本次自动化要求：每次调整后必须执行；结果将写入下方运行日志）
- 实际结果（2026-05-15）：通过（`backend setup ok`，`engine contract ok`）
- 后续如有代码变更，需同步补 `paper/backend/test` 与对应 smoke 脚本，优先验证：
  - workflow stage contract
  - 用户标记候选落库与恢复
  - 结构确认/规则阻断与生成链路

### 下一步执行建议

1. 结合 `paper-formater/readme.md` 的三主线计划，在后端补充：
   - 自动修复候选（AI 修复）到 `fixes` 队列的统一展示字段；
   - `rule-type` 与 `fix-strategy` 的 session summary 透传；
   - 结构确认阻断后流程停留提示（只读）。
2. 与前端联调共享：
   - `规则检查 -> 修复审批 -> 预览 -> 下载` 的阶段映射；
   - share-link stage 与恢复行为保持一致。

## 技术选型

后端采用 FastAPI。第一阶段只做编排层，不重写 `paper-formater` 的规则逻辑。

## 工程配置

运行要求：

1. Python `>=3.10`。
2. 后端包名：`paper-web-backend`。
3. Web 后端依赖通过 `pyproject.toml` 管理，当前直接依赖 `fastapi`、`python-multipart` 和 `uvicorn[standard]`。
4. 论文格式化引擎通过 sibling 仓库 `../../paper-formater` 的 editable install 或源码路径复用，不复制引擎代码。
5. 运行时数据只写入 `backend/.data/`，该目录已在 `web/.gitignore` 中忽略。
6. 本地 Python 环境采用 conda 的 `base` 环境，不再为后端单独创建 `backend/.venv/`。

推荐本地初始化：

```bash
cd web/backend
scripts/setup_backend.sh
```

脚本默认使用 conda 的 `base` 环境，并执行：

```bash
python3 -m pip install -e web/backend
python3 -m pip install -e paper-formater --no-build-isolation --no-use-pep517
```

如需先升级 pip，可执行 `scripts/setup_backend.sh --upgrade-pip`。

如果只想检查当前环境是否已就绪：

```bash
cd web/backend
scripts/setup_backend.sh --check
```

启动开发服务：

```bash
conda activate base
cd web/backend
python3 -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

推荐使用 `tmux` 托管后端开发服务，避免终端关闭后进程丢失。

重启后端：

```bash
tmux kill-session -t paper-backend
tmux new-session -d -s paper-backend 'cd /Volumes/Apple/code/tools/paper/backend && /opt/miniconda3/bin/python3 -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000'
```

查看状态：

```bash
tmux ls
tmux attach -t paper-backend
tmux capture-pane -pt paper-backend
```

环境变量约定：

1. `PAPER_WEB_DATA_ROOT`：后续用于覆盖 `.data` 根目录；当前实现仍使用 `backend/.data` 常量。
2. `PAPER_FORMATER_ROOT`：后续用于显式指定引擎源码或安装路径；当前实现优先尝试 sibling `../../paper-formater/src`。
3. `PAPER_WEB_TEMPLATE_DOCX`：后续用于覆盖默认模板；当前实现使用 `../../paper-formater/广州科技职业技术大学.docx`。
4. `PAPER_WEB_AI_ENABLED`：后端工具链默认启用 AI，默认值为 `1`；如需离线或排障可设为 `0`。
5. `PAPER_WEB_AI_PROVIDERS`：默认 `dashscope-api`，多个 provider 用英文逗号分隔；如需直连 DeepSeek 可显式设为 `deepseek-api`。
6. `PAPER_WEB_DEEPSEEK_API_KEY` 或 `DEEPSEEK_API_KEY`：DeepSeek API key，前者优先。
7. `PAPER_WEB_DEEPSEEK_BASE_URL`：默认 `https://api.deepseek.com`。
8. `PAPER_WEB_DEEPSEEK_MODEL`：默认 `deepseek-v4-flash`。
9. `PAPER_WEB_DEEPSEEK_THINKING_TYPE`：默认 `disabled`，DeepSeek 请求体会发送 `thinking: {"type": "disabled"}`；仅接受 `enabled` 或 `disabled`。
10. `PAPER_WEB_DASHSCOPE_API_KEY` 或 `DASHSCOPE_API_KEY`：阿里云百炼 API key，前者优先。
11. `PAPER_WEB_DASHSCOPE_BASE_URL`：默认 `https://dashscope.aliyuncs.com/compatible-mode/v1`。
12. `PAPER_WEB_DASHSCOPE_MODEL`：默认 `deepseek-v4-flash`。
13. `PAPER_WEB_DASHSCOPE_THINKING_TYPE`：默认 `disabled`，DashScope 请求体会发送 `enable_thinking: false`；可显式设为 `enabled`。
14. `PAPER_WEB_STRUCTURE_AI_REVIEW_ENABLED`：默认 `1`；结构解析完成会先按内容导航的最小章节节点执行章节结构 AI 复核，通过后再自动运行规则检查。如需临时关闭可设为 `0`。
15. `PAPER_WEB_AI_TIMEOUT`：AI provider 调用超时秒数，默认 `300`。
16. `PAPER_WEB_TASK_TIMEOUT_SECONDS`：异步任务无更新超时秒数，默认 `600`；超时任务会落库为 `failed`，错误类型为 `TaskTimeoutError`。
17. `PAPER_WEB_CODEX_COMMAND`、`PAPER_WEB_GEMINI_COMMAND`：仅在 provider 列表包含 `codex-cli` 或 `gemini-cli` 时使用。
18. AI provider 相关密钥只允许在后端环境变量或后端配置文件中出现，不能写入前端代码、session JSON 或 README 示例。
19. `PAPER_WEB_TASK_BACKEND=file`：用于文件 worker 模式；API 只写 queued task 和 `task_messages`，由 `backend/scripts/run_task_worker.py` 或 smoke 中的 worker tick 执行。

配置原则：

1. `pyproject.toml` 是依赖和包元数据的唯一入口。
2. API 路由不得读取前端传入的任意本地路径；所有文件访问必须经 document/session artifact 映射。
3. 长任务后续接入队列前，仍以 task JSON 记录状态，避免把任务状态藏在内存变量中。
4. 开发环境可用本地文件系统；生产环境迁移数据库和对象存储时保持 API schema 不变。

## 2026-05-06 本轮后端完善计划

后端当前阶段的重点不是继续增加业务逻辑，而是稳固“编排层”身份。后续优先级固定如下：

1. 保持 `app/services/formatter.py` 作为唯一引擎适配入口。
2. 把 session/task/artifact 的路径和状态继续收敛到 `storage/` 与 `services/`，避免散落到 router。
3. 为高风险写接口继续补 Pydantic schema 和契约测试。
4. 在 `backend/test` 下补本仓库自己的结构/契约测试，再逐步增加真实 HTTP smoke。

本仓库测试目录固定为 `paper/backend/test`。后续后端验证优先顺序：

1. 结构/目录契约测试。
2. schema 和 service 级单测。
3. 本地文件系统集成测试。
4. 真实 DOCX HTTP smoke。

## 2026-05-06 本轮执行记录

本轮先完成后端层面的最小收束：

1. README 补充后端阶段目标、测试目录和验证优先级。
2. 新增 `backend/test` 测试入口，固定“后端必须有自己的测试落点”这一约束。

结果分析：

1. 当前后端已经基本遵守“路由薄、service 调引擎”的方向，下一步应该优先补契约测试，而不是让更多业务判断回流到 API 层。
2. 当前最值得守住的是 `formatter_service` 适配层这一单一入口，否则 FastAPI 很容易开始直接 import 引擎内部模块。

验证：

```bash
cd paper/backend
python3 -m unittest discover -s test
```

结果：通过。当前覆盖的是仓库边界和引擎适配入口契约，后续再继续补 service 和 HTTP smoke。

### 2026-05-06 引擎格式规则契约验证

本轮 sibling `paper-formater` 新增正式格式规则契约校验。后端不在路由里解释规则定义，只通过 `formatter_service.get_format_rule_catalog()` 透传 catalog 与 validation：

1. 规则入库门禁由 `validate-format-rule-contract` 执行。
2. 规则库只读接口可展示 `summary.definition_valid` 和校验问题数。
3. AI primary 规则无 AI 时由引擎规则报告阻断，后端只保存状态和产物。

验证：

```bash
cd paper/backend
scripts/setup_backend.sh --check
```

结果：后端部署脚本 check-only 通过。

### 2026-05-07 两段式流程后端待办

新的 Web 主流程要求后端继续保持编排层边界，不把结构解析、规则判定、修复 DSL 或模板生成逻辑写入路由。

后端待办按优先级拆分：

1. 历史报告：确认 `document_id -> sessions` 能支撑上传后展示历史报告；每个报告以 `session_id` 作为入口。
2. 检查报告：报告响应需要稳定提供问题分类、结构风险、内容问题、规则/格式问题、可修复摘要和修复入口上下文。
3. 结构复核刷新：支持从报告页触发结构复核、保存结构修正、重新执行规则检查并刷新报告。
4. 修复流程：以 `session_id`/检查报告为输入创建修复 run；内容修复保存用户确认、手动修改、跳过和 AI 建议采用记录。
5. 自动修复：规则修复和格式修复都由后端调用引擎自动执行，但必须分成两个阶段记录 task/result。
6. 生成复查：生成稿必须复跑解析和规则检查，输出原问题已解决、未解决、新出现问题和内容修复保留情况。

本轮前端信息架构可以先复用现有 session、rule-report、fixes、generate 和 preview 接口；后续再补专用 report summary 与 repair run API。

### 2026-05-06 引擎修复 DSL 契约验证

本轮 sibling `paper-formater` 把修复方案文档 DSL 的审批策略和复跑检查显式化为 `approval_policy` 与 `post_checks`。后端本轮不改 endpoint，保持编排层边界：

1. 路由不解析 Markdown 修复表格。
2. `formatter_service` 后续消费引擎 catalog/audit 中的审批策略和复跑检查。
3. 修复后复跑任务应由后端 task flow 编排，但复跑项来源必须是引擎 DSL，不写死在 API 层。

验证：

```bash
cd paper
backend/scripts/setup_backend.sh --check
```

### 2026-05-07 规则详情编辑接口计划

前端需要从只读规则库进入单条规则详情，并提交规则修改。本轮后端只增加规则定义控制面，不把规则判定逻辑搬进 FastAPI：

1. 新增 `GET /api/rules/catalog/{rule_id}`，返回引擎侧完整规则 JSON、catalog 摘要和与该规则相关的契约校验问题。
2. 新增 `PUT /api/rules/catalog/{rule_id}`，接收完整规则对象，要求 `id` 与路径 `rule_id` 一致。
3. 后端调用 `PaperFormatterService.update_format_rule()`，由 `paper-formater` 更新正式 `format-rule-definition.json` 并执行契约校验。
4. 校验失败时返回错误，不写正式规则文件；校验通过后返回更新后的规则详情和 catalog 摘要。
5. Endpoint 不接收本地路径、不暴露 `docs/*.json` 绝对路径、不解释 `check_method` 语义。

### 2026-05-07 规则详情编辑接口结果

已完成：

1. `GET /api/rules/catalog/{rule_id}` 返回完整规则 JSON、catalog item、整体 validation 和该规则相关 validation issues。
2. `PUT /api/rules/catalog/{rule_id}` 接收完整规则对象或 `{rule}` 包装对象，并要求规则 `id` 与路径一致。
3. 后端调用 `formatter_service.get_format_rule_detail()` 与 `formatter_service.update_format_rule()`；规则写入与校验仍由 `paper-formater` 完成。
4. 更新失败时返回 `422`，正式规则文件不会被写入；规则不存在返回 `404`。
5. `backend/test/test_rule_catalog_editor.py` 使用临时 docs 目录验证有效更新会写入、无效更新不会写入。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_rule_catalog_editor.py
backend/scripts/setup_backend.sh --check
```

结果：规则详情编辑接口测试 2 项通过；部署脚本 check-only 通过，engine contract ok。

### 2026-05-14 workflow gate helper 对齐

本轮继续清理后端状态逻辑，重点不是再扩阶段判断，而是把现有 block/reroute 返回里仍然残留的本地 gate 语义，尽量收回到 workflow contract 一侧：

1. `session_utils.py` 新增 `workflow_structure_gate_status(session)`，优先消费 `workflow_stage_state()` 里的 engine gate/facts，再用本地 `structure_ai_review_gate` 补 `review_path` 等细节。
2. `rules.py`、`fixes.py`、`sessions.py` 里结构阻断路径和 `chapter_structure_phase` 改为统一读取 `workflow_structure_gate_status()`。
3. `structure_ai_review_block_result()` 也改为复用这层 helper，避免准入判断和返回 payload 再来自两套不同来源。
4. 新增测试覆盖：
   - engine workflow state 可在缺少本地 raw gate 时合成结构 gate 摘要；
   - 关键结构阻断入口持续显式依赖 `workflow_structure_gate_status()`。
5. `missing_parse_block_result()` 也开始优先读 engine `gates.parse` / `facts.parse_ready`，避免 parse 阻断 payload 和 workflow contract 再分别来自两套判断。
6. backend fallback 版 `workflow_stage_state()` 收窄为“只认显式事实”：
   - `structure_ready` 不再被旧 rule report 或 `session.status` 推断出来；
   - `rules_ready` 必须以 `structure_ready + rule report` 为前提；
   - `fixes_ready` 必须以 `rules_ready + fixes workspace` 为前提。
7. fallback 输出 shape 继续向 engine contract 靠拢：
   - 统一返回 `artifact/version/gates/artifacts/source`；
   - 让 engine path 和 backend fallback path 在前端消费时尽量少分支。

验证：

```bash
cd /Volumes/Apple/code/tools/paper
PYTHONPYCACHEPREFIX=/tmp/paper-stage-gates-pycache conda run -n base python -m unittest -v \
  backend.test.test_workflow_atomicity_contract \
  backend.test.test_workflow_stage_state_contract

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

### 2026-05-07 规则管理接口结果

已完成：

1. `POST /api/rules/draft`：接收自然语言描述、目标节点、分类和等级，返回引擎生成的规则草案。
2. `POST /api/rules/catalog`：新增正式规则，契约失败返回 `422` 且不写规则文件。
3. `POST /api/sessions/{session_id}/rules/test`：用当前 session 的 `content-map.json` 与 `chapter-map.json` 测试单条规则。
4. 单规则测试使用 `build_ai_options(use_ai=False)`，默认稳定离线，不调用外部 AI provider。
5. `backend/test/test_rule_catalog_editor.py` 覆盖草案生成、新增规则、当前 session 单规则测试、有效更新和无效更新不写入。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_rule_catalog_editor.py
```

结果：规则管理接口测试 3 项通过。

### 2026-05-07 规则增补解析流程实施计划

主动标记治理链路已经具备 task 与 worker 恢复能力，本轮继续补“候选内容可解释性”。后端不做规则分类，只负责把 `paper-formater` 返回的新增字段持久化和透传。

计划：

1. `create_user_mark` 的 task 阶段事件在候选生成完成后记录 `rule_type`、`fix_strategy` 和 `risk`。
2. session 中仍只保存候选产物路径和 summary；完整候选 store 继续通过 `GET /user-marks` 从引擎产物恢复。
3. 后端契约测试使用 mocked `formatter_service.create_user_mark` 固定新增字段，确保 worker action、HTTP accepted payload 和 task timeline 都不丢失分类事实。
4. dispatch payload 保持只含 `session_id`，不携带用户描述、prompt、路径或 token。

### 2026-05-07 规则增补解析流程实施结果

已完成：

1. `_summary_facts()` 从引擎返回的 `rule_candidate` 和 `fix_candidate` 提取 `rule_type`、`fix_strategy`、`risk`。
2. `create_user_mark` 的阶段事件在 `user_mark_candidate_engine_done` 与 `user_mark_candidates_ready` 中可恢复规则类型和修复策略。
3. session 仍只保存 `candidate_store_path`、`candidate_markdown_path` 与 summary，完整候选内容继续由 `GET /user-marks` 读取引擎 store。
4. 后端测试固定 HTTP 与 worker action 路径都能恢复新增分类事实，并保持 dispatch 脱敏。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_user_mark_governance_contract.py
```

结果：用户标记治理契约测试 4 项通过。

二次分析：后端只把分类事实作为 task 观测字段和候选恢复字段透传，不解释 `format_rule/content_rule/ai_judgement_rule` 的语义，也不绕过 `paper-formater` 的候选治理产物。

### 2026-05-07 规则增补包实施计划

本轮继续把用户标记候选从“数组恢复”推进到“增补包恢复”。后端仍不组合业务语义，只透传引擎 summary 和阶段事实。

计划：

1. `_summary_facts()` 增加 `supplement_package_count`，用于 task timeline。
2. `session.user_mark_candidates.summary` 保存引擎返回的完整 summary，包括 `rule_type_counts`、`fix_strategy_counts`、`risk_counts` 和 `supplement_package_count`。
3. `GET /user-marks` 继续直接返回引擎 store，前端从 `supplement_packages` 展示最新解析结果。
4. 后端测试固定 HTTP 与 worker action 都能恢复增补包统计，同时保持 dispatch 脱敏边界。

### 2026-05-07 规则增补包实施结果

已完成：

1. `_summary_facts()` 增加 `supplement_package_count`，任务阶段事件可恢复增补包数量。
2. `session.user_mark_candidates.summary` 保存引擎 summary，包含规则类型、修复策略、风险和审核状态分布。
3. `GET /user-marks` 不改接口形态，继续返回 `store`；新增的 `supplement_packages` 与 `supplement_summary` 由引擎产物恢复。
4. 契约测试覆盖 HTTP 与 worker action 的增补包统计恢复，并继续检查 dispatch 脱敏。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_user_mark_governance_contract.py
```

结果：用户标记治理契约测试 4 项通过。

二次分析：后端仍只是恢复和透传增补包，不组装候选语义；这让 file worker、HTTP endpoint 和前端看到同一份引擎事实。

### 2026-05-07 AI 规则检查拆分为独立任务

当前 `paper-formater` 规则库中有 5 条 AI 规则。为避免普通格式检查被 AI provider 调用拖慢，本轮后端拆分规则检查：

1. `POST /api/sessions/{session_id}/rules/run` 只运行 `rule_scope=non_ai`，用于快速生成普通格式报告。
2. 新增 `POST /api/sessions/{session_id}/rules/run-ai`，提交独立 `run_ai_rules` 任务，只运行 `rule_scope=ai`。
3. `GET /api/sessions/{session_id}/rule-report` 会合并普通规则报告与 AI 规则报告，前端仍读同一个报告入口。
4. `run_ai_rules` 加入 session workspace 互斥集合，仍避免和解析、普通规则检查、修复、生成并发写同一工作目录。

验证：

```bash
cd paper
backend/scripts/setup_backend.sh --check
```

结果：部署脚本 check-only 通过，后端可正常导入 FastAPI app 和运行依赖。

### 2026-05-06 修复 DSL 执行契约透传

本轮 sibling `paper-formater` 新增 `fix-dsl-execution-contract`，后端把它纳入 `/api/engine-contract` 汇总：

1. 后端只调用 `formatter_service.get_fix_dsl_execution_contract()`，不读取 `docs/fix-rule-definition.md`。
2. API 只返回摘要、审批策略分布、post-check 分布和执行车道分布，不暴露本地路径。
3. 契约测试固定 AI 修复必须有审批门禁，修复定义缺失 post-check 不能被视为 ready。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_engine_contract.py
backend/scripts/setup_backend.sh --check
```

结果：engine contract 后端测试通过；部署脚本 check-only 通过。

### 2026-05-06 AI provider 解析进度 Smoke

本轮扩展 `scripts/smoke_parse_progress.py`：

1. 新增 `--ai-stub` 模式，自动启用 `PAPER_WEB_AI_ENABLED=1`、`PAPER_WEB_AI_PROVIDERS=codex-cli`，并把 `PAPER_WEB_CODEX_COMMAND` 指向本地 Python JSON stub。
2. 该模式使用真实 DOCX、thread task backend 和 FastAPI TestClient，不访问外网，也不需要真实 API key。
3. smoke 现在会验证轮询阶段出现 `ai_provider_call_start/end`，并确认最终 task、session timeline、`include_result=true` timeline 都保留 provider、prompt type 和 timeout。
4. sibling `paper-formater` 已修复 `parse_document(progress_callback=...)` 没有传播到 AI provider 路径的问题。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=thread PAPER_WEB_TASK_THREAD_WORKERS=1 conda run -n base python backend/scripts/smoke_parse_progress.py --timeout 300 --poll 0.02 --ai-stub
backend/scripts/setup_backend.sh --check
```

结果：AI provider 解析进度 smoke 通过；部署脚本 check-only 通过。

### 2026-05-06 会话恢复 Smoke 计划

当前后端已有 session 恢复、任务时间线、AI audits 和修复后置复跑计划的端点与契约测试。本轮补一个轻量 HTTP smoke，把这些恢复能力串起来：

1. 通过 TestClient 构造最小论文记录、会话记录、AI audit artifact 和已完成任务，不跑真实 DOCX。
2. 检查无 token 访问会被拒绝，带 token 才能恢复 session、任务结果和 AI audit 报告。
3. 检查 `fix_post_check_plan` 从 session 恢复，任务时间线默认隐藏 result，但 `include_result=true` 时可恢复后置复跑计划。
4. smoke 放在 `backend/scripts`，测试仍保留在 `backend/test`。
5. 完成后运行后端测试和 `scripts/setup_backend.sh --check`。

### 2026-05-06 会话恢复 Smoke 结果

已新增 `scripts/smoke_session_restore.py`，用于保护刷新、分享链接和任务面板恢复的后端契约：

1. smoke 构造最小 document/session/task/artifact，不依赖真实 DOCX 或 AI provider。
2. 覆盖 session summary、task timeline、task timeline `include_result=true` 和 session AI audits。
3. 默认任务时间线继续隐藏 result，只暴露 `has_result`；前端需要恢复复跑结果时必须显式请求 `include_result=true`。
4. `fix_post_check_plan` 从 session 恢复，任务 result 中的 `application.post_check_plan` 也能恢复。
5. AI evidence audit 和 AI lane audit 从 engine artifact 路径读取，后端不解释规则或修复 DSL。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_session_restore.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：session restore smoke 通过；后端 6 项测试通过；部署脚本 check-only 通过。系统 `python3` 没有安装 FastAPI，后端 HTTP smoke 应使用 conda `base` 环境运行。

### 2026-05-06 全流程 HTTP Smoke 可复现计划

后端下一步补齐真实 DOCX 工作流 smoke 的可复现性。现有 `scripts/smoke_full_workflow.py` 已串起上传、解析、规则、修复 preview、生成、校验、预览和下载，但默认只找 `out/*/*.docx`；当前自动化工作区没有 `out` 样本时会直接退出。

执行计划：

1. 保持优先使用真实学生论文样本。
2. 没有学生样本时回退到 sibling `../../paper-formater` 下的真实模板 DOCX，使 smoke 在干净工作区也能跑通。
3. 继续用 `PAPER_WEB_TASK_BACKEND=inline` 和 `PAPER_WEB_AI_ENABLED=0`，避免依赖外部任务队列或 AI provider。
4. 验证后运行 `python -m unittest discover -s backend/test` 与 `backend/scripts/setup_backend.sh --check`。

### 2026-05-06 全流程 HTTP Smoke 可复现结果

已完成：

1. `scripts/smoke_full_workflow.py` 的默认样本发现改为 `out/*/*.docx` 优先，`../../paper-formater` 模板 DOCX 回退。
2. 生成结果摘要现在兼容 `/generate` task result 的外层 `{status, generation}` 包装，避免生成成功但统计显示 0 份 DOCX。
3. 本轮默认运行使用 `../../paper-formater/广州科技职业技术大学.docx`，完成上传、解析、结构读取、规则检查、修复 preview、生成、校验、预览和下载。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_full_workflow.py --timeout 300 --poll 0.5
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：全流程 smoke 通过；后端 6 项测试通过；部署脚本 check-only 通过。

结果分析：

1. 后端主流程的 token、task、artifact、preview/download 编排能在无外部 AI、无任务队列环境下完整恢复。
2. 本轮验证的是模板 DOCX 回退样本；真实学生论文批量差异、结构确认人工决策和修复应用复跑仍需要后续样本回放。
3. 后续可把 `--apply-preview-ready` 纳入 nightly smoke，专门覆盖 DSL 修复应用、生成后规则对比和 `fix_post_check_plan`。

### 2026-05-06 修复复跑 HTTP Smoke 计划

当前 `scripts/smoke_full_workflow.py --apply-preview-ready` 已具备入口，但还需要把后置复跑计划纳入真实 DOCX smoke 的断言，而不是只依赖轻量 session restore smoke。

执行计划：

1. 在 `--apply-preview-ready` 分支批准全部 `preview_ready` DSL 修复。
2. 校验 `apply_preview_fixes_and_rerun` 至少应用 1 项修复。
3. 校验 `application.post_check_plan` 写入 `session.fix_post_check_plan`。
4. 校验任务时间线在 `include_result=true` 时能恢复同一份 `application.post_check_plan`。
5. 继续跑生成、验收、生成后规则对比、预览和下载。

### 2026-05-06 顶部任务甘特图数据需求

前端顶部任务状态改为甘特图展示时，后端需要分两层支持：

1. 当前已具备任务级甘特图的最小字段：`task_id`、`kind`、`status`、`created_at`、`updated_at`、`completed_at`、`progress` 和 `error`。
2. 阶段级甘特图仍缺少 progress event 历史；当前 task 只保存最新 `progress.phase`，不能可靠还原阶段开始/结束时间。
3. 如果要展示解析、AI provider、生成、验收等阶段耗时，后续应在 task 记录中增加 `progress_events`，每次 progress callback 追加 `{phase, started_at|at, ended_at?, metadata}`。
4. `GET /api/sessions/{session_id}/tasks` 可继续作为甘特图数据入口，默认隐藏大型 result，必要时只返回轻量 progress event。

### 2026-05-06 结构解析超时止血方案

本轮排查发现最近失败的 `parse_document` 任务均为 `use_ai=true`，provider 为 `deepseek-api`，卡点集中在 `prose_span:*` 内容理解解析。由于后端 task deadline 默认 600 秒，而单篇论文的多个 prose span AI 调用累计可能超过该上限，结构解析会稳定落为 `TaskTimeoutError`。

本轮后端改动：

1. 新增 `PAPER_WEB_PARSE_AI_ENABLED`，默认 `false`。
2. `default_ai_options()` 继续服务规则检查、AI 审计和 AI 修复。
3. 新增 `default_parse_ai_options()` 专门服务上传解析和恢复解析。
4. `ai_runtime_summary()` 增加 `parse_use_ai`，便于前端或诊断页显示解析 AI 是否启用。
5. 解析入口测试固定默认 `ai_options.use_ai == false`。

配置建议：

```bash
# 默认稳定路径：结构解析不跑 AI
PAPER_WEB_PARSE_AI_ENABLED=0

# 需要 AI 内容理解解析时显式打开，并同步调大任务上限
PAPER_WEB_PARSE_AI_ENABLED=1
PAPER_WEB_TASK_TIMEOUT_SECONDS=1800
PAPER_WEB_AI_TIMEOUT=120
```

后续如果要默认启用解析 AI，应先补三项工程能力：progress event 历史、AI 调用预算/限流、可强制取消的进程级 worker。

### 2026-05-06 单项结构 AI 复核 API

本轮新增结构页单项 AI 复核编排接口：

```text
POST /api/sessions/{session_id}/structure/ai-review
```

请求只接受一个 target：

```json
{
  "target": {
    "source": "chapter_map",
    "path": "chapters[0].sections[0]",
    "review_id": "chapter_map:chapters[0].sections[0]",
    "target_type": "section"
  }
}
```

后端边界：

1. FastAPI 不解释结构语义，只把 target 交给 `formatter_service.review_structure_item()`。
2. 结果保存到 session 的 `structure_ai_reviews`，供刷新和分享链接恢复。
3. task kind 为 `review_structure_item`，可进入顶部任务时间线。
4. AI 建议不自动写入 `structure-confirmation`，必须等待后续用户确认动作。

### 2026-05-06 修复复跑 HTTP Smoke 结果

已完成：

1. `scripts/smoke_full_workflow.py` 的 `--apply-preview-ready` 分支新增 session 与 task timeline 的 `post_check_plan` 恢复断言。
2. smoke 摘要新增 `fix_rerun.post_check_plan`，展示计划状态、学生数、规则复查数、审计复查数和跳过来源数。
3. 本轮仍使用 `../../paper-formater/广州科技职业技术大学.docx` 作为无 `out` 样本时的真实 DOCX 回退输入。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_full_workflow.py --timeout 300 --poll 0.5 --apply-preview-ready
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：修复复跑 full workflow smoke 通过；后端 6 项测试通过；部署脚本 check-only 通过。

结果分析：

1. 本轮将 `apply-preview-and-rerun` 从可选脚本参数提升为已验证闭环，覆盖修复应用、生成、验收、生成后规则对比、预览和下载。
2. 修复后置复跑计划仍由引擎产出；后端只持久化和恢复，符合编排层边界。
3. 生成后对比仍有 6 个未解决规则，说明当前修复库只覆盖部分确定性问题；后续应继续扩展规则修复 DSL 与 AI 辅助修复审批。

### 2026-05-06 主动标记治理契约测试计划

当前用户主动标记治理流的 endpoint 已覆盖候选生成、候选审核、草案导出、样本回放、patch 预览、审阅包、晋级计划、合并包和验收门。本轮补后端契约测试，固定它们作为编排层的行为边界：

1. 构造最小 document/session，不跑真实 AI，不读取真实 DOCX。
2. mock `formatter_service`，让测试只关心 FastAPI 权限、session 持久化和 task timeline。
3. 校验 token 保护覆盖写接口与只读候选接口。
4. 校验每个治理阶段结果写回 session 中对应字段。
5. 校验任务时间线默认隐藏 result，`include_result=true` 时恢复治理任务 result。

该测试不替代 `paper-formater` 的候选草案回放和验收门测试；后端仍只保存和恢复引擎产物。

### 2026-05-06 主动标记治理契约测试结果

已完成：

1. 新增 `test/test_user_mark_governance_contract.py`。
2. 用最小 document/session 和 mocked `formatter_service` 验证主动标记治理流。
3. 覆盖 `create_user_mark`、候选读取、候选审核、草案导出、回放、patch 预览、审阅包、晋级计划、合并包和验收门。
4. session 写回字段包括 `user_mark_candidates`、`user_mark_draft_export`、`user_mark_draft_replay`、`user_mark_patch_preview`、`user_mark_review_package`、`user_mark_promotion_plan`、`user_mark_merge_package` 和 `user_mark_merge_acceptance_gate`。
5. 任务时间线继续默认隐藏 result，只在 `include_result=true` 时恢复治理任务结果。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：后端 8 项测试通过；部署脚本 check-only 通过，引擎契约检查通过。

结果分析：

1. 后端主动标记治理流现在具备刷新/恢复契约，不需要前端重新推断治理阶段。
2. 测试没有触碰候选 patch 的语义解释，避免把 `paper-formater` 的规则治理职责搬到 Web。
3. 剩余缺口是真实样本 HTTP smoke：需要用实际规则报告问题创建标记，再跑候选草案回放和验收门。

### 2026-05-06 主动标记真实报告 HTTP Smoke 计划

本轮把主动标记治理从 mocked 契约测试推进到真实规则报告 HTTP smoke：

1. 新增 `scripts/smoke_user_mark_governance.py`。
2. 脚本上传真实 `.docx`，触发解析和规则检查，再从 `/api/sessions/{session_id}/rule-report` 的 `issue_view` 选取一个问题生成用户标记。
3. 用户标记候选由 `paper-formater` 引擎生成；后端只通过 HTTP endpoint 复用候选 ID 进行审核、导出、回放、patch 预览、审阅包、晋级计划、合并包和验收门。
4. 验证 session 恢复字段和 `include_result=true` 的 task timeline，确认治理结果可在刷新或分享链接后恢复。
5. 脚本不调用外部 AI provider，不修改正式 `format-rule-definition.json` 或 `fix-rule-definition.md`。

### 2026-05-06 主动标记真实报告 HTTP Smoke 结果

已新增 `scripts/smoke_user_mark_governance.py`：

1. 使用 FastAPI TestClient 上传真实 `.docx`，运行解析和规则检查。
2. 从 `issue_view` 选取带定位的真实规则问题，并提交到 `POST /api/sessions/{session_id}/user-marks`。
3. 使用引擎返回的 `rule_candidate.candidate_id` 和 `fix_candidate.candidate_id` 进行 HTTP 审核，不在脚本里构造假候选。
4. 依次执行导出草案、样本回放、patch 预览、审阅包、晋级计划、合并包和验收门。
5. 验证 session 恢复包含全部治理阶段字段，任务时间线 `include_result=true` 能恢复验收门结果。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_user_mark_governance.py --timeout 300 --poll 0.5
```

结果：通过。本轮回退样本规则报告有 19 个问题；主动标记生成 `semantic_rule` 与 `ai_fix` 候选，回放与 patch 预览可执行，验收门按预期阻断未实现的候选规则和未达标修复 DSL。

结果分析：

1. 该 smoke 覆盖 Web 编排和恢复，不替代引擎侧候选语义测试。
2. 验收门阻断说明候选治理边界有效：候选不会因为用户接受就绕过实现、DSL 校验和 coverage gate。
3. 后端仍只保存 session、task 和 artifact 摘要，未解释候选规则或修复方案。

## 产品化编排边界

FastAPI 后端的职责是“接收请求、创建任务、保存状态、转发引擎结果”。任何新增功能都先判断属于哪一层：

1. DOCX 解析、结构角色、规则判断、修复 DSL、模板填充和生成稿验收属于 `paper-formater`。
2. 上传文件校验、document/session/task ID、artifact 路径、审批记录、AI provider 参数和下载 URL 属于后端。
3. 结构确认、修复审批、用户主动标记、AI 候选审核等用户决策以 JSON 记录保存，再传给引擎派生 artifact。

后端 endpoint 的标准形状：

1. `document_id` 是论文级入口；同一文件重复上传返回同一 `document_id`，并通过 `GET /api/documents/{document_id}/sessions` 列出历史解析流程。
2. `session_id` 是解析流程级入口，响应和摘要同时暴露 `parse_run_id=session_id`；通过 `GET /api/sessions/{session_id}` 可恢复某一次流程摘要和状态。
3. 新上传论文记录生成 `share_token`；论文、session、task 和下载读取接口要求携带 token。旧记录没有 token 时暂时兼容放行。
4. 长任务 endpoint 返回 `{session_id, task_id, result}`，其中 `result` 是接受态或任务摘要。
5. 会话级任务必须通过 `task_context_for_session()` 写入 `session_id`、`document_id` 和 `paper_id`。
6. 只读 endpoint 返回 artifact 摘要和可展示 JSON，不返回服务器任意本地路径。
7. 高风险写 endpoint 必须使用 Pydantic schema，不能接收裸 `dict` 后直接写 session。
8. AI endpoint 只保存 evidence、provider、输出、风险和用户确认，不把 AI 输出直接应用到正式结果。

上传去重边界：

1. 前端可以用 WebCrypto 预先计算 SHA-256，并用 `GET /api/documents/{document_id}` 提前发现重复文件。
2. 后端不能信任客户端 hash；`POST /api/documents` 仍必须读取上传内容并重新计算 SHA-256。
3. 预检只用于节省重复上传流量和改善交互，不能替代后端校验。
4. 如果已有记录设置了 `share_token` 且当前 URL 没有 token，前端预检会失败并回退到上传；后端最终仍返回同一 `document_id` 和 token。

后端下一步拆分目标：

1. 把当前文件系统 storage 接口抽成可替换 repository，为数据库/对象存储迁移留出边界。
2. 把 task backend 从 inline/thread 扩展为队列实现，但保持 task API schema 不变。
3. 为 `preview/download` 增加更接近 Word 的 PDF 或图片预览适配层，仍由后端返回受控 URL。
4. 增加 HTTP smoke：上传真实 DOCX、解析、结构读取、规则报告、修复 preview、生成、验收、预览和下载。

## 目录结构设定

当前骨架：

```text
backend/
  README.md
  pyproject.toml
  app/
    __init__.py
    main.py
    api/
      documents.py
      fixes.py
      session_utils.py
      sessions.py
      system.py
      tasks.py
      user_marks.py
    core/
      config.py
    schemas/
      __init__.py
      requests.py
    services/
      formatter.py
      tasks.py
    storage/
      filesystem.py
```

目标结构：

```text
backend/
  README.md
  pyproject.toml
  .data/                 # 本地运行产物，禁止提交
  app/
    __init__.py
    main.py              # FastAPI app 组装；后续只保留路由注册
    api/
      documents.py       # 上传、文档记录、下载入口
      sessions.py        # 解析、结构确认、生成、验收
      rules.py           # 规则运行、规则报告、AI readiness
      fixes.py           # 修复队列、DSL preview、应用与复跑
      user_marks.py      # 用户标记、候选、patch、合并验收
      tasks.py           # 任务状态查询
    core/
      config.py          # 环境变量、路径、模板配置
      errors.py          # API 错误模型和异常映射
    schemas/
      *.py               # Pydantic 请求/响应模型
    services/
      formatter.py       # PaperFormatterService 适配层
      tasks.py           # 同步/异步任务编排
    storage/
      filesystem.py      # 当前 .data 文件系统存储
```

预览容错规则：

1. `GET /api/sessions/{session_id}/preview` 可以在生成 DOCX 前调用。
2. 未生成 DOCX 时仍返回内容预览，`summary.generated=false`、`summary.download_ready=false`。
3. `generated_docx_batch_path` 缺失、为空、指向目录或非文件时按“未生成稿”处理，不允许抛出 500。
4. 只有批次文件和生成 DOCX 文件都存在且是普通文件时，下载状态才可置为 ready。

拆分规则：

1. `app/main.py` 只负责创建 `FastAPI`、注册 router 和初始化依赖。
2. `api/` 只处理 HTTP 输入输出、状态码和 schema，不解释论文规则、修复 DSL 或 OOXML。
3. `services/formatter.py` 是唯一允许直接调用 `paper_formater.PaperFormatterService` 的 Web 适配层。
4. `storage/` 负责 document/session/task artifact 的读写，禁止散落在路由函数里拼路径。
5. `schemas/` 中的 Pydantic 模型应稳定面向前端；内部 artifact JSON 可继续保持 `paper-formater` 原始结构。
6. 任何目录拆分都必须保持当前 API 路径兼容，前端不应因为后端内部拆分而改 endpoint。

当前已落地的请求模型：

1. 结构与生成：`StructureConfirmationRequest`、`StructureRevisionMarksRequest`、`GenerationRequest`。
2. 修复与 AI preview：`AiEvidenceAuditRequest`、`AiPreviewRequest`、`ApplyPreviewFixesRequest`、`ApplyPreviewAndRerunRequest`、`FixApprovalRequest`。
3. 用户标记与候选流：`UserMarkCreateRequest`、`UserMarkReviewRequest`、`UserMarkDraftExportRequest`、`UserMarkDraftReplayRequest`、`UserMarkPatchPreviewRequest`、`UserMarkReviewPackageRequest`、`UserMarkPromotionPlanRequest`、`UserMarkMergePackageRequest`、`UserMarkMergeGateRequest`。

请求模型边界：

1. Pydantic schema 只定义 Web API 契约。
2. `target`、`evidence`、`suggested_fix` 这类引擎透传对象暂时保持为结构化字典或 JSON 值。
3. Router 不再直接接收这些高风险写接口的裸 `dict[str, Any]` 请求体。

### 2026-05-06 任务时间线 HTTP 契约结果

本轮补齐后端任务状态恢复的 HTTP 契约测试，重点保护前端任务面板和分享链接恢复能力：

1. 新增 `test/test_task_timeline_contract.py`。
2. `GET /api/sessions/{session_id}/tasks` 未携带 share token 时返回 403。
3. 任务列表默认隐藏 `result`，只暴露 `has_result`，防止列表态膨胀为引擎 artifact 浏览器。
4. `include_result=true` 时可恢复完整 task result，供调试或详情面板使用。
5. `GET /api/tasks/{task_id}` 继续基于 task context 校验 document/session token。

结果分析：

1. 该契约让上传、解析、规则检查、修复复跑和生成下载都可以统一进入 task timeline。
2. 路由没有新增论文规则、修复 DSL 或 OOXML 解释逻辑，仍保持编排层职责。
3. 后续真实 DOCX HTTP smoke 可以基于该 timeline 验证完整主流程阶段顺序。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：4 项后端测试通过；部署脚本 check-only 通过。
4. Endpoint 路径和响应结构保持兼容。

## 依赖边界

后端通过本地安装复用引擎：

```bash
cd web/backend
scripts/setup_backend.sh
```

后端允许调用：

1. `paper_formater.PaperFormatterService` 公开 Python API。
2. `paper-formater` CLI，作为异步任务或兼容路径。
3. 版本化规则定义和修复方案 DSL。
4. `paper-formater` 的修复方案 Markdown 编译/校验能力，用于把人工编辑的文档定义转换为 JSON DSL。

后端禁止：

1. 在 API 路由里硬编码格式规则。
2. 直接修改 DOCX OOXML。
3. 把 AI 返回内容未经用户确认写入生成稿。
4. 让前端传入任意文件路径访问服务器文件。
5. 在 FastAPI 路由里自行解析 `fix-rule-definition.md` 表格。

## 核心 API

第一阶段：

```text
POST /api/documents
GET  /api/documents/{document_id}?token=...
GET  /api/documents/{document_id}/sessions?token=...
POST /api/documents/{document_id}/parse?token=...
GET  /api/sessions/{session_id}?token=...
GET  /api/sessions/{session_id}/structure
POST /api/sessions/{session_id}/structure-confirmations
POST /api/sessions/{session_id}/rules/run
GET  /api/sessions/{session_id}/rule-report
GET  /api/tasks/{task_id}
```

当前已落地的最小接口：

```text
GET  /api/health
GET  /api/fix-definition/validation
GET  /api/fix-definition/catalog
GET  /api/fix-definition/execution-audit
GET  /api/rules/catalog
GET  /api/rules/ai-readiness
POST /api/documents
GET  /api/documents/{document_id}
POST /api/documents/{document_id}/parse
GET  /api/sessions/{session_id}/structure
POST /api/sessions/{session_id}/structure-confirmations
POST /api/sessions/{session_id}/rules/run
GET  /api/sessions/{session_id}/rule-report
GET  /api/sessions/{session_id}/ai-audits
POST /api/sessions/{session_id}/fixes/propose
GET  /api/sessions/{session_id}/fixes
POST /api/sessions/{session_id}/ai/evidence-audit
POST /api/sessions/{session_id}/fixes/preview
POST /api/sessions/{session_id}/fixes/ai-preview
POST /api/sessions/{session_id}/fixes/{fix_id}/approval
POST /api/sessions/{session_id}/fixes/apply-approved
POST /api/sessions/{session_id}/fixes/apply-preview-and-rerun
POST /api/sessions/{session_id}/user-marks
GET  /api/sessions/{session_id}/user-marks
POST /api/sessions/{session_id}/user-marks/{candidate_type}/{candidate_id}/review
POST /api/sessions/{session_id}/user-marks/export-drafts
POST /api/sessions/{session_id}/user-marks/replay-drafts
POST /api/sessions/{session_id}/user-marks/preview-patches
POST /api/sessions/{session_id}/user-marks/export-review-package
POST /api/sessions/{session_id}/user-marks/plan-promotion
POST /api/sessions/{session_id}/user-marks/build-merge-package
POST /api/sessions/{session_id}/user-marks/gate-merge
POST /api/sessions/{session_id}/generate
POST /api/sessions/{session_id}/validate
GET  /api/sessions/{session_id}/download
GET  /api/tasks/{task_id}
```

## 上传规则 Smoke

`scripts/smoke_upload_rules.py` 用于验证真实 `.docx` 通过 FastAPI 编排层完成上传、解析任务、结构读取、规则任务和规则报告 `issue_view` 输出。

运行方式：

```bash
cd web/backend
PAPER_WEB_TASK_BACKEND=inline python3 scripts/smoke_upload_rules.py \
  --docx "../../out/陈亮新/陈亮新-毕业设计说明书(4).docx"
```

脚本边界：

1. 只通过 HTTP API 调用 `app.main:app`，不直接调用 `paper-formater` service。
2. 不解析格式规则、不解释修复 DSL、不读写 DOCX OOXML。
3. 成功时输出 document、session、parse/rules task 状态、结构 map key 和 `issue_view` 统计。
4. 依赖缺失时以退出码 `2` 报出缺少的 Python 包，便于区分环境问题和功能回归。

2026-05-05 执行结果：

```bash
python3 scripts/smoke_upload_rules.py --docx '../../out/陈亮新/陈亮新-毕业设计说明书(4).docx'
```

系统 `python3` 环境缺 `fastapi`、`starlette` 和 `python-multipart`，脚本按设计退出 `2` 并列出缺失项。README 推荐的 conda `base` 后端环境已通过：

```bash
PAPER_WEB_TASK_BACKEND=inline conda run -n base python scripts/smoke_upload_rules.py \
  --docx '../../out/陈亮新/陈亮新-毕业设计说明书(4).docx' --timeout 240
```

结果：解析任务 `completed`，规则任务 `completed`，规则报告 `1` 份，`issue_view` 问题 `16` 个，分组为结构阻断 `1`、可规则修复 `15`。后端 app/scripts Python 编译通过，AST 解析通过。

## 修复执行能力审计

`GET /api/fix-definition/execution-audit` 返回 `paper-formater` 对正式修复 DSL 的只读执行能力审计。该接口用于展示每条修复方案是否进入确定性 preview 执行器、AI 建议队列、人工/资产阻断或不可执行状态。

## AI 审计恢复

`GET /api/sessions/{session_id}/ai-audits` 返回当前会话已经生成的 AI 审计结果：

1. `ai_evidence_audit`：读取 session 中 `ai_evidence_audit.audit_path` 指向的 JSON。
2. `ai_lane_audit`：读取 session 中 `ai_lane_audit.audit_path` 指向的 JSON，并返回 `lanes` 供前端恢复分层表格。

接口边界：

1. 只读恢复，不创建 task。
2. 不调用 AI provider。
3. 不解析格式规则、不执行修复 DSL、不修改 session artifact。
4. 若会话尚未运行对应审计，字段返回 `null`。

2026-05-05 验证：后端 `py_compile` 与 AST 解析通过；conda `base` 下函数级 smoke 写入临时 session 与审计 JSON 后，`get_session_ai_audits()` 能读回 evidence summary 和 `rule_judgement` lane，并清理临时 `.data`。

边界：

1. Endpoint 只调用 `formatter_service.audit_fix_execution()`。
2. 后端不解析 `fix-rule-definition.md` 或 JSON DSL。
3. 后端不复制 operation/strategy 支持矩阵。
4. Endpoint 不写 task、不写 session、不生成 preview、不应用修复。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-fix-execution-audit-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
```

结果：编译与 AST 解析通过。当前基础 Python 环境缺 `fastapi`，未运行 live FastAPI/TestClient smoke。

格式规则 catalog：

1. `GET /api/rules/catalog` 返回 `paper-formater` 正式规则库的只读 catalog。
2. Endpoint 只调用 `PaperFormatterService.get_format_rule_catalog()`；FastAPI 不解析 `format-rule-definition.json`，也不复制 AI readiness 或修复覆盖算法。
3. 返回内容用于前端展示规则数、节点数、执行器分布、AI 使用方式、readiness、证据字段和修复覆盖情况。
4. 该接口不写任务记录、不读取上传论文、不修改规则库或修复库。

规则 drilldown 到用户标记的联动不新增后端接口。前端只把规则详情映射为 `POST /api/sessions/{session_id}/user-marks` 的结构化 `target` 与 `evidence`，候选生成仍由 `PaperFormatterService.create_user_mark` 执行。

修复复跑任务链：

1. `POST /api/sessions/{session_id}/fixes/apply-preview-and-rerun` 返回任务接受态，不再同步返回完整复跑结果。
2. 后台任务内部按顺序调用 `apply_fix_plan`、`generate_document`、`validate_document` 和 `compare_generated_rules`。
3. session 状态会依次进入 `fix_rerun_queued`、`applying_preview_fixes`、`generating_after_fix`、`validating_after_fix`、`comparing_generated_rules`；失败时进入 `fix_rerun_failed`。
4. 完整复跑结果由 `/api/tasks/{task_id}` 的 task result 承载。
5. Endpoint 不解释 preview 项含义、修复 DSL、规则报告或 OOXML，只编排 `PaperFormatterService`。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-fix-rerun-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
```

结果：编译与 AST 解析通过。未运行 live FastAPI/TestClient smoke。

第二阶段：

```text
POST /api/sessions/{session_id}/fixes/propose
GET  /api/sessions/{session_id}/fixes
POST /api/sessions/{session_id}/fixes/{fix_id}/approval
POST /api/sessions/{session_id}/generate
GET  /api/sessions/{session_id}/preview
GET  /api/sessions/{session_id}/download
```

## 会话状态

```text
uploaded
parsed
structure_confirming
structure_confirmed
rules_running
rules_ready
fixes_proposed
fixes_approved
generating
generated
validated
failed
```

## 长任务状态模型计划

当前 `/api/tasks/{task_id}` 已存在，但历史实现只在同步动作完成后写入 `completed` 记录。后续上传解析、规则检查、修复预览、AI 审计、模板生成和验收都需要前端轮询进度，因此任务记录必须先具备稳定 lifecycle，再替换为真正异步队列。

本轮目标：

1. `app/services/tasks.py` 提供统一 task runner。
2. 主 workflow action 写入 `running -> completed` 或 `running -> failed` 状态。
3. 每条任务携带 `context`，至少能定位 `document_id` 或 `session_id`。
4. 每条任务携带 `progress.phase`，先用粗粒度阶段描述当前动作。
5. 不引入新依赖，不改变现有 HTTP endpoint 和响应结构。

后续迁移到异步队列时，API 返回形状保持：

```json
{
  "session_id": "session-id",
  "task_id": "task-id",
  "result": {}
}
```

## 2026-05-05 修复库 Catalog 计划

`/api/fix-definition/validation` 当前只能回答“正式修复定义是否有效”，不能回答“正式修复库覆盖了哪些规则、风险和执行模式”。本轮补一个只读 catalog endpoint，作为 Web 修复页的能力说明和后续在线修复库治理入口。

执行目标：

1. 新增 `GET /api/fix-definition/catalog`。
2. 响应由 `PaperFormatterService.get_fix_definition_catalog()` 生成，包含 definition 元数据、统计摘要和规则条目摘要。
3. `app/api/system.py` 只返回 service 结果，不解析 Markdown、不校验 DSL、不读取任意前端路径。
4. 该 endpoint 是轻量只读接口，不写 task JSON；正式修复预览和应用仍由会话级任务记录追踪。
5. 不改变 `/api/fix-definition/validation`、`/api/sessions/{session_id}/fixes/preview` 或 AI preview 语义。

验证计划：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-fix-catalog-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
python3 - <<'PY'
from pathlib import Path
text = Path('app/api/system.py').read_text()
assert '"/fix-definition/catalog"' in text
assert 'get_fix_definition_catalog' in text
print('fix catalog route static ok')
PY
```

## 2026-05-05 修复库 Catalog 结果

已完成：

1. `app/api/system.py` 新增 `GET /api/fix-definition/catalog`。
2. endpoint 返回 `formatter_service.get_fix_definition_catalog()`，不接收路径参数，不解析 `fix-rule-definition.md`，不复制 DSL 校验逻辑。
3. 该接口保持轻量只读，不写 task JSON；修复预览、AI preview、应用和复跑继续由会话级 task lifecycle 追踪。
4. 当前 catalog summary 来自 `paper-formater`：`rule_count=4`、`format_rule_count=4`、`auto_apply_count=2`、`ai_fix_candidate_count=2`、`human_approval_required_count=2`。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-fix-catalog-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
python3 - <<'PY'
from pathlib import Path
text = Path('app/api/system.py').read_text()
assert '"/fix-definition/catalog"' in text
assert 'get_fix_definition_catalog' in text
print('fix catalog route static ok')
PY
```

结果：后端 Python 编译通过，AST 解析通过，route 静态断言通过。未运行 HTTP `TestClient` smoke，当前自动化仍以静态和编译验证为主。

## 长任务状态模型执行结果

落地文件：

1. `app/services/tasks.py`
2. `app/api/documents.py`
3. `app/api/sessions.py`

当前 task record 结构：

```json
{
  "task_id": "uuid",
  "kind": "run_rules",
  "status": "running|completed|failed",
  "created_at": "iso-time",
  "updated_at": "iso-time",
  "completed_at": "iso-time-or-null",
  "context": {"session_id": "session-id"},
  "progress": {"phase": "run_rules"},
  "result": {},
  "error": null
}
```

已接入统一 runner 的接口：

```text
POST /api/documents/{document_id}/parse
POST /api/sessions/{session_id}/structure-confirmations
POST /api/sessions/{session_id}/structure-confirmations/apply
POST /api/sessions/{session_id}/structure-confirmations/export-revision-marks
POST /api/sessions/{session_id}/rules/run
POST /api/sessions/{session_id}/generate
POST /api/sessions/{session_id}/validate
```

兼容保留：

1. `save_task(kind, payload)` 仍存在，但现在通过 `create_task -> complete_task` 写入同形 task record。
2. fixes、system、user_marks 路由暂未迁入 `run_tracked_task`，避免一次性扩大改动面；它们的任务记录格式已经兼容新结构。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-task-model-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
rg "run_tracked_task|status.*running|status.*failed|context|save_task" app/services app/api -n
```

结果：编译与 AST 检查通过；当前环境缺少 FastAPI 依赖，未运行 `TestClient` 或 uvicorn smoke。

后续异步化顺序：

1. 把 fixes 与 user_marks 的长动作迁入 `run_tracked_task`。
2. 增加 task progress 更新函数，允许 service 适配层写 `phase/detail/percent`。
3. 将 `run_tracked_task` 的执行位置替换为后台队列，但保持 `/api/tasks/{task_id}` schema 不变。
4. 前端增加任务轮询组件，按 `status/progress/error/result` 展示解析、规则、修复和生成进度。

## 存储

第一阶段使用文件系统：

```text
backend/.data/          # 运行时创建，禁止提交
  documents/
  sessions/
  tasks/
```

每个 session 保存：

1. 上传文件哈希和原始文件路径。
2. `content-map`、`chapter-map`、`template-map`。
3. 用户结构确认记录。
4. 规则检查报告。
5. 任务日志和错误。
6. 用户标记、规则候选和修复候选草案。
7. 修复方案 DSL 预览摘要和对应 `fix-plan-preview.json/md`。
8. 已审核候选导出的规则库/修复库草案摘要。
9. AI evidence packet 审计摘要和对应 `ai-evidence-packet-audit.json/md`。

## 2026-05-05 后端框架拆分结果

本轮已把原先 780 行的 `app/main.py` 拆成框架层和业务边界清晰的模块：

1. `app/main.py` 只创建 FastAPI app 并注册 router。
2. `app/core/config.py` 统一维护数据目录、模板路径和 sibling `paper-formater/src` 导入路径。
3. `app/storage/filesystem.py` 负责 JSON artifact、document/session/task 路径、文件 hash 和生成稿定位。
4. `app/services/formatter.py` 是唯一创建 `PaperFormatterService` 的 Web 适配入口。
5. `app/services/tasks.py` 负责当前同步任务记录；后续替换异步队列时保留 API 返回形状。
6. `app/api/documents.py`、`sessions.py`、`fixes.py`、`user_marks.py`、`system.py`、`tasks.py` 按产品域承载现有 endpoint。

保留边界：

1. API 路径保持兼容，前端不需要因为拆分修改 endpoint。
2. 路由仍只做 HTTP 输入输出、session 记录和 service 编排。
3. 论文结构解析、格式规则、修复 DSL、候选合并验收和 DOCX 生成仍由 `paper-formater` 公开 service API 执行。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-backend-split-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
    print(path)
PY
wc -l app/main.py app/api/*.py app/core/*.py app/services/*.py app/storage/*.py
```

结果：

1. 后端所有 Python 文件编译通过。
2. 后端所有 Python 文件 AST 解析通过。
3. `app/main.py` 当前为 `19` 行，只负责 app 创建和 router 注册。
4. 当前 Python 环境缺少 `fastapi`，未运行 `TestClient` 或 `uvicorn` HTTP smoke test。

## AI 配置

AI provider 只在后端配置。前端只能看到 provider 状态和 AI 输出摘要，不能看到密钥。

后端默认启用 AI，并默认使用 `dashscope-api`。上传解析、规则检查、AI 修复建议生成、修复后生成稿规则复检都会通过 `app.services.ai_options.default_ai_options()` 传入统一工具链配置。若环境中没有配置 `PAPER_WEB_DASHSCOPE_API_KEY` 或 `DASHSCOPE_API_KEY`，DashScope 调用会按引擎 provider 失败路径记录错误；本地离线排障时可设置 `PAPER_WEB_AI_ENABLED=0`。

阿里云百炼 OpenAI 兼容接口为项目默认 provider：

```bash
PAPER_WEB_AI_PROVIDERS=dashscope-api
PAPER_WEB_DASHSCOPE_API_KEY=sk-xxx
PAPER_WEB_DASHSCOPE_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
PAPER_WEB_DASHSCOPE_MODEL=deepseek-v4-flash
PAPER_WEB_DASHSCOPE_THINKING_TYPE=disabled
```

`dashscope-api` 不会改写 `deepseek-api` 的直连配置；两者只通过 `PAPER_WEB_AI_PROVIDERS` 选择。需要直连 DeepSeek 时显式设置 `PAPER_WEB_AI_PROVIDERS=deepseek-api`。

`GET /api/health` 返回脱敏 AI 运行状态：

```json
{
  "ai": {
    "use_ai": true,
    "providers": ["dashscope-api"],
    "deepseek_base_url": "https://api.deepseek.com",
    "deepseek_model": "deepseek-v4-flash",
    "deepseek_api_key_configured": false,
    "dashscope_base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
    "dashscope_model": "deepseek-v4-flash",
    "dashscope_thinking_type": "disabled",
    "dashscope_api_key_configured": false,
    "timeout": 300
  }
}
```

AI provider 启用前应先调用：

```text
GET /api/rules/ai-readiness
```

该接口审计正式规则定义中的 AI 判定策略，确认 AI assisted / AI primary 规则具备 `ai_contract`、输出 schema、人工确认和 post check 边界。它不调用 provider、不执行论文规则检查、不写正式规则库。

修复建议启用前还应调用：

```text
POST /api/sessions/{session_id}/ai/evidence-audit
```

该接口只审计 `ai-repair-tasks.json` 和结构解析对象，不调用 provider、不修改规则库、不写入生成稿。前端应把 `overall_status`、readiness、issue、warning 和 target locator 分布展示给用户或管理员。

## 验证标准

1. 上传非 `.docx` 被拒绝。
2. 同一文件可重复解析，产物路径隔离。
3. 规则报告只来自 `paper-formater`。
4. 后端错误能在任务状态中被查询。
5. 默认 AI 工具链使用 DashScope；无密钥时不会把 AI provider 失败伪造成通过。
6. 不启用 AI 时，AI primary 规则不会被伪造为通过。

当前环境可运行 FastAPI `TestClient` smoke；完整服务可启动：

```bash
cd web/backend
scripts/setup_backend.sh
python3 -m uvicorn app.main:app --reload
```

当前验证记录：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-pycache python3 -m py_compile backend/app/main.py
python3 - <<'PY'
import ast
from pathlib import Path
ast.parse(Path('backend/app/main.py').read_text())
print('backend syntax ok')
PY
```

历史结果：语法验证通过；当时 Python 环境缺少 `fastapi`，未运行 `TestClient` 或 `uvicorn` smoke test。

后端 AI 工具链默认 DashScope 接入后补充验证：

```bash
python3 -m compileall web/backend/app
python3 - <<'PY'
import sys
from pathlib import Path
sys.path.insert(0, str(Path('web/backend').resolve()))
from fastapi.testclient import TestClient
from app.main import app
client = TestClient(app)
response = client.get('/api/health')
print(response.status_code)
print(response.json()['ai'])
assert response.status_code == 200
assert response.json()['ai']['use_ai'] is True
assert response.json()['ai']['providers'] == ['dashscope-api']
assert 'deepseek_api_key' not in response.json()['ai']
assert 'dashscope_api_key' not in response.json()['ai']
PY
```

结果：后端 Python 编译通过，`/api/health` 返回默认 `dashscope-api` 脱敏配置。未在验证中真实调用 DashScope provider，避免消耗外部配额。

用户标记接口新增后补充验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-pycache-user-marks python3 -m py_compile backend/app/main.py
python3 - <<'PY'
import ast
from pathlib import Path
ast.parse(Path('backend/app/main.py').read_text())
print('backend syntax ok')
PY
```

结果：后端语法验证通过；候选生成逻辑由 `paper-formater.PaperFormatterService` 覆盖，路由层只做参数校验、session 摘要保存和任务记录。

候选草案导出接口新增后补充验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-pycache-candidate-export python3 -m py_compile app/main.py
python3 - <<'PY'
import ast
from pathlib import Path
ast.parse(Path('app/main.py').read_text())
print('backend_ast_ok')
PY
```

结果：后端语法验证通过；当前环境仍缺 `fastapi`，未运行 HTTP smoke test。导出逻辑由 `PaperFormatterService.export_user_mark_candidate_drafts` 覆盖，路由层只保存 session 摘要和 task 记录。

修复方案 DSL 预览接口新增后补充验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-pycache-fix-dsl python3 -m py_compile backend/app/main.py
python3 - <<'PY'
import ast
from pathlib import Path
ast.parse(Path('backend/app/main.py').read_text())
print('backend syntax ok')
PY
```

结果：后端语法验证通过；`GET /api/fix-definition/validation` 和 `POST /api/sessions/{session_id}/fixes/preview` 均只调用 `PaperFormatterService`，不在路由层解释修复策略。

## 修复方案 DSL 应用接口

新增接口：

```text
POST /api/sessions/{session_id}/fixes/apply-preview
```

请求体：

```json
{
  "approved_preview_ids": ["preview-id"],
  "approve_all_preview_ready": false
}
```

当前实现只把审批输入传给 `PaperFormatterService.apply_fix_plan`，并把返回的 `content_map_overrides` 保存到 session 的 `fix_dsl_application`。`POST /api/sessions/{session_id}/generate` 会优先消费该 override，再回退到旧的 AI approval application override。

补充验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-pycache-fix-dsl-apply python3 -m py_compile app/main.py
python3 - <<'PY'
import ast
from pathlib import Path
ast.parse(Path('app/main.py').read_text())
print('backend_ast_ok')
PY
```

结果：后端语法验证通过；当前环境仍缺 `fastapi`，未运行 HTTP smoke test。

## 候选合并验收门接口

新增接口：

```text
POST /api/sessions/{session_id}/user-marks/gate-merge
```

该接口读取当前 session 的晋级计划和合并包，调用 `PaperFormatterService.gate_user_mark_merge_acceptance`，并把验收摘要保存到 `session.user_mark_merge_acceptance_gate`。路由层不解释 next 定义、不运行自定义规则判断、不覆盖 `paper-formater/docs`。

验收门产物由 `paper-formater` 写入：

1. `candidate-drafts/review-package/merge-package/acceptance-gate/candidate-merge-acceptance-gate.json`
2. `candidate-drafts/review-package/merge-package/acceptance-gate/candidate-merge-acceptance-gate.md`
3. `candidate-drafts/review-package/merge-package/acceptance-gate/coverage-audit.next.json`
4. `candidate-drafts/review-package/merge-package/acceptance-gate/coverage-audit.next.md`

补充验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-pycache-acceptance python3 -m py_compile app/main.py
```

结果：后端语法验证通过；当前环境仍缺 `fastapi`，未运行 HTTP smoke test。

## 规则 readiness drilldown 数据

现有接口继续承担规则治理只读入口：

```text
GET /api/rules/ai-readiness
```

接口返回值现在会包含 `result.rules`，其中每项由 `PaperFormatterService.audit_ai_rule_readiness` 生成，包含：

1. `rule_id`、`node_id`、`category`、`level`、`check_method_type`
2. `engine`、`ai_usage`、`fallback`、`requires_human_approval`、`auto_apply_fix`
3. `readiness`、`issues`、`warnings`
4. `ai_contract` 摘要和 `fix_policy` 摘要

后端仍不解释这些字段，只保存 task 记录并把 service 结果返回给前端。规则语义、AI contract 判断和 fix policy 判断全部保留在 `paper-formater`。

补充验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-pycache-rule-drilldown python3 -m py_compile backend/app/main.py
```

结果：后端语法验证通过；当前环境仍缺 `fastapi`，未运行 HTTP smoke test。

## 候选合并包接口

新增接口：

```text
POST /api/sessions/{session_id}/user-marks/build-merge-package
```

该接口读取当前 session 的晋级计划，调用 `PaperFormatterService.build_user_mark_patch_merge_package`，生成只读合并包和 next 定义：

1. `candidate-merge-package.json/md`
2. `format-rule-definition.next.json`
3. `fix-rule-definition.next.json`

路由只传递 `drafts_dir`、`replay_path`、`preview_path`、`package_path` 和 `plan_path` 等可选参数；重复 ID、patch path、阻断项和 next 定义写入均由 `paper-formater` service 处理。

补充验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-pycache-merge python3 -m py_compile backend/app/main.py
python3 - <<'PY'
import ast
from pathlib import Path
ast.parse(Path('backend/app/main.py').read_text())
print('backend syntax ok')
PY
```

结果：后端语法验证通过；当前环境仍缺 `fastapi`，未运行 HTTP smoke test。

## 候选 patch 晋级计划接口

新增接口：

```text
POST /api/sessions/{session_id}/user-marks/plan-promotion
```

该接口读取当前 session 的回放、patch 预览和审阅包摘要，调用 `PaperFormatterService.plan_user_mark_patch_promotion`，并把晋级计划摘要保存到 session 的 `user_mark_promotion_plan`。路由层不解释 patch 内容、不执行正式合并，也不修改 `paper-formater/docs`。

晋级计划产物由 `paper-formater` 写入：

1. `candidate-drafts/review-package/candidate-promotion-plan.json`
2. `candidate-drafts/review-package/candidate-promotion-plan.md`

补充验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/web-backend-pycache-promotion python3 -m py_compile app/main.py app/__init__.py
```

结果：后端语法验证通过；当前环境仍缺 `fastapi`，未运行 HTTP smoke test。

## AI 建议 preview 接口

新增接口：

```text
POST /api/sessions/{session_id}/fixes/ai-preview
```

执行顺序：

1. 生成或读取 AI 修复建议。
2. 调用 `PaperFormatterService.preview_ai_suggestions` 生成 `fix-plan-ai-preview.json/md`。
3. 把结果保存为 session 的当前 `fix_preview`，供同一个 `apply-preview-and-rerun` 接口消费。

路由层不解释 AI 建议、不直接改内容；AI preview 项仍需要用户显式提交 `approved_preview_ids`。

补充验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-pycache-ai-preview python3 -m py_compile backend/app/main.py
```

结果：后端语法验证通过；当前环境仍缺 `fastapi`，未运行 HTTP smoke test。

## 修复应用与复跑接口

新增编排接口：

```text
POST /api/sessions/{session_id}/fixes/apply-preview-and-rerun
```

请求体：

```json
{
  "approved_preview_ids": ["preview-id"],
  "table_fill_mode": "structured-cells"
}
```

执行顺序：

1. `PaperFormatterService.apply_fix_plan`
2. `PaperFormatterService.generate_document`
3. `PaperFormatterService.validate_document`
4. `PaperFormatterService.compare_generated_rules`

路由层只保存 session 状态和任务记录，不实现格式规则比较、不直接修改 DOCX。

补充验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/web-backend-pycache-rerun python3 -m py_compile backend/app/main.py backend/app/__init__.py
```

结果：后端语法验证通过；当前环境仍缺 `fastapi`，未运行 HTTP smoke test。

## 候选草案回放接口

新增接口：

```text
POST /api/sessions/{session_id}/user-marks/replay-drafts
```

该接口读取当前 session artifact 下的 `candidate-drafts`，调用 `PaperFormatterService.replay_user_mark_candidate_drafts`，并把摘要保存到 session 的 `user_mark_draft_replay`。路由层不解释候选规则、不生成正式 patch、不修改 `paper-formater/docs`。

补充验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/web-backend-pycache-candidate-replay python3 -m py_compile app/main.py app/__init__.py
```

结果：后端语法验证通过；当前环境仍缺 `fastapi`，未运行 HTTP smoke test。

## 候选 patch 预览接口

新增接口：

```text
POST /api/sessions/{session_id}/user-marks/preview-patches
```

该接口读取当前 session 的候选草案与回放结果，调用 `PaperFormatterService.preview_user_mark_candidate_patches`，并把摘要保存到 session 的 `user_mark_patch_preview`。路由层不生成正式 patch、不修改 `paper-formater/docs`，也不解释规则候选语义。

补充验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/web-backend-pycache-candidate-patch-final python3 -m py_compile app/main.py app/__init__.py
python3 - <<'PY'
import ast
from pathlib import Path
ast.parse(Path('app/main.py').read_text())
print('backend_ast_ok')
PY
```

结果：后端语法验证通过；当前环境仍缺 `fastapi`，未运行 HTTP smoke test。

## 候选 patch 审阅包接口

新增接口：

```text
POST /api/sessions/{session_id}/user-marks/export-review-package
```

该接口读取当前 session 的草案回放和 patch 预览结果，调用 `PaperFormatterService.export_user_mark_patch_review_package`，并把审阅包摘要保存到 session 的 `user_mark_review_package`。路由层不解释 patch 内容、不执行正式合并，也不修改 `paper-formater/docs`。

审阅包产物由 `paper-formater` 写入：

1. `candidate-drafts/review-package/review-package.json`
2. `candidate-drafts/review-package/review-package.md`
3. `candidate-drafts/review-package/rule-patches.json`
4. `candidate-drafts/review-package/fix-patches.json`
5. `candidate-drafts/review-package/replay-results.json`
6. `candidate-drafts/review-package/suggested-commit-message.txt`

补充验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/web-backend-pycache-review-package python3 -m py_compile app/main.py app/__init__.py
```

结果：后端语法验证通过；当前环境仍缺 `fastapi`，未运行 HTTP smoke test。

## 结构确认接口

结构确认接口现在通过 `paper-formater` 引擎生成可复跑 artifact：

```text
GET /api/sessions/{session_id}/structure-confirmations
POST /api/sessions/{session_id}/structure-confirmations
```

`GET /structure` 也会附带 `structure_confirmation` 摘要，便于前端优先展示引擎识别的复核项。

请求体示例：

```json
{
  "confirmed_by": "web-user",
  "notes": "confirmed in web workspace",
  "decisions": [
    {
      "target": {
        "review_id": "content_map:blocks[0]",
        "source": "content_map",
        "path": "blocks[0]"
      },
      "action": "accept",
      "review_status": "accepted",
      "confidence": 1,
      "notes": "结构项已人工接受"
    }
  ]
}
```

路由职责：

1. 读取 session 的 `artifacts_dir`。
2. 调用 `PaperFormatterService.confirm_structure`。
3. 把 `gate_status`、artifact 路径、summary 和 blockers 保存到 session。
4. 不解析结构路径、不判断待复核项、不改写结构产物。

补充验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-pycache-structure-confirm python3 -m py_compile app/main.py
python3 - <<'PY'
import ast
from pathlib import Path
ast.parse(Path('app/main.py').read_text(encoding='utf-8'))
print('backend_structure_confirmation_static_ok')
PY
```

结果：后端语法验证通过；当前环境仍缺 `fastapi`，未运行 HTTP smoke test。

## 结构确认派生接口

结构确认 ready 后，后端提供应用接口：

```text
POST /api/sessions/{session_id}/structure-confirmations/apply
```

路由职责：

1. 读取 session 中的 `structure_confirmation.confirmation_path`。
2. 调用 `PaperFormatterService.apply_structure_confirmation`。
3. 将 `structure_application` 保存到 session。
4. 不解析结构路径、不修改 `content-map.json` 或 `chapter-map.json`。

下游消费：

1. `POST /rules/run` 传入确认层 `content_map_overrides` 与 `chapter_map_overrides`。
2. `POST /fixes/preview` 传入确认层 `content_map_overrides`。
3. `POST /generate` 会合并结构确认 override 与后续修复 override，修复 override 优先。
4. `POST /fixes/apply-preview-and-rerun` 在应用修复并生成时也带入结构确认 override。

补充验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-pycache-confirmed3 python3 -m py_compile app/main.py
python3 - <<'PY'
import ast
from pathlib import Path
ast.parse(Path('app/main.py').read_text(encoding='utf-8'))
print('backend_ast_ok')
PY
```

结果：后端语法验证通过；当前 `python3` 环境仍缺 `fastapi`，未运行 HTTP smoke test。

## 结构退修标记导出接口

结构确认中存在退修 decision 时，后端提供导出接口：

```text
POST /api/sessions/{session_id}/structure-confirmations/export-revision-marks
```

路由职责：

1. 读取 session 的 `artifacts_dir` 与 `structure_confirmation.confirmation_path`。
2. 调用 `PaperFormatterService.export_structure_revision_marks`。
3. 将 `structure_revision_marks` 和 `user_mark_candidates` 摘要保存到 session。
4. 不解析 structure path，不直接创建规则库/修复库定义，不绕过 service 幂等判重。

补充验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-pycache-revision-marks python3 -m py_compile app/main.py
python3 - <<'PY'
import ast
from pathlib import Path
ast.parse(Path('app/main.py').read_text(encoding='utf-8'))
print('backend_ast_ok')
PY
conda run -n base python -c "from fastapi.testclient import TestClient; from app.main import app; client=TestClient(app); paths=['/api/health','/api/fix-definition/validation','/api/rules/ai-readiness']; statuses=[(p, client.get(p).status_code) for p in paths]; print(statuses); assert all(s == 200 for _, s in statuses)"
```

结果：后端语法验证和 conda base FastAPI TestClient 基础 smoke 通过。

## 在线预览接口

后端新增只读预览接口：

```text
GET /api/sessions/{session_id}/preview
```

路由职责：

1. 读取 session 记录和当前 `content_map` override。
2. 调用 `app.services.preview.build_session_preview` 生成 HTML 审阅预览。
3. 返回预览摘要、HTML 字符串和生成/验收状态。
4. 不修改 DOCX、不执行格式规则、不运行修复 DSL、不读取前端传入的本地路径。

预览边界：

1. 第一版预览基于 `content-map.items` 展示结构化内容块，最多展示前 `160` 个非空块。
2. 预览使用当前结构确认或修复派生产物；如果没有 override，则退回解析阶段 `content_map_path`。
3. 生成稿是否可下载由后端受控 `latest_generated_docx` 判断，下载仍通过 `/download`。
4. 该接口不是 Word 像素级渲染服务；后续 PDF/图片级预览应接入独立后端渲染器。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-preview-pycache python3 -m py_compile $(find app -name '*.py' -print)
```

结果：后端 Python 编译通过。当前 `python3` 环境缺 `fastapi`，`TestClient` HTTP smoke 未运行。

## 修复与用户标记任务追踪

本轮补齐主 workflow 之外的写动作任务记录：

1. `app/api/fixes.py` 中修复建议生成、AI evidence audit、DSL/AI preview、preview 应用、应用并复跑、人工审批和已批准修复应用均使用 `run_tracked_task`。
2. `app/api/user_marks.py` 中主动标记、候选审核、草案导出、样本回放、patch preview、审阅包、晋级计划、合并包和验收门均使用 `run_tracked_task`。
3. 任务 `context` 记录 `session_id`，修复审批额外记录 `fix_id`，候选审核额外记录 `candidate_type/candidate_id`。
4. API 路径、请求 schema 和响应结构保持兼容，前端仍通过返回的 `task_id` 读取任务状态。
5. 兼容 `save_task` 暂保留给 `system.py` 的只读 AI readiness 审计；它不影响修复/标记链路的失败落盘。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-fix-mark-tasks-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
python3 - <<'PY'
from pathlib import Path
for path in [Path('app/api/fixes.py'), Path('app/api/user_marks.py')]:
    text = path.read_text()
    assert 'save_task' not in text, path
    assert 'run_tracked_task' in text, path
print('router task migration static ok')
PY
```

结果：后端编译、AST 解析和 router 静态检查通过；当前环境仍未运行 FastAPI HTTP smoke。

## 会话任务时间线

后端新增只读会话任务列表：

```text
GET /api/sessions/{session_id}/tasks
```

实现边界：

1. `app/services/tasks.py` 的 `list_session_tasks` 扫描当前 `.data/tasks/*.json`，按 `context.session_id` 过滤，并按 `updated_at/created_at` 倒序返回。
2. `app/api/sessions.py` 的 route 只校验 session 存在并返回任务元数据，不读取规则报告、不解释修复 DSL、不访问 DOCX 内容。
3. 返回结构为 `{session_id, tasks}`，任务对象沿用现有 `task_id/kind/status/context/progress/result/error` JSON。
4. 当前实现是文件系统第一阶段方案；后续数据库/队列化时应保留 endpoint schema。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-task-timeline-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
python3 - <<'PY'
from pathlib import Path
text = Path('app/api/sessions.py').read_text()
assert '@router.get("/{session_id}/tasks")' in text
assert 'list_session_tasks(session_id)' in text
print('session tasks endpoint static ok')
PY
```

结果：后端编译、AST 解析和 endpoint 静态检查通过；本轮未运行 FastAPI HTTP smoke。

## 任务执行模式元数据

为了给后台队列化预留稳定契约，任务记录现在显式写入执行模式：

```json
{
  "execution": {
    "mode": "inline"
  }
}
```

当前含义：

1. `inline` 表示任务仍在当前 HTTP 请求内同步执行，endpoint 继续返回 `{task_id, result}`。
2. 该字段由 `app/services/tasks.py` 的 `create_task` 和 `run_tracked_task` 统一写入。
3. 前端可以读取 `execution.mode` 展示执行车道，但不能据此推断论文规则、修复方案或 DOCX 内部状态。
4. 后续迁入后台执行器时，可把新任务写为 `queued/background` 等模式，同时保持 `task_id/status/context/progress/result/error` 主结构不变。

本轮没有引入队列、数据库、新依赖或响应形状变化。执行模式字段只是把当前同步行为显式化，避免未来异步迁移时再重新设计任务 JSON。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-task-execution-mode-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
```

结果：后端 Python 编译通过，AST 解析通过；当前环境仍未运行 FastAPI HTTP smoke。

## 会话任务时间线轻量摘要

会话任务列表现在默认返回轻量任务摘要：

```text
GET /api/sessions/{session_id}/tasks?limit=12
```

返回结构：

```json
{
  "session_id": "...",
  "limit": 12,
  "include_result": false,
  "tasks": [
    {
      "task_id": "...",
      "kind": "run_rules",
      "status": "completed",
      "context": {"session_id": "..."},
      "execution": {"mode": "inline"},
      "progress": {"phase": "run_rules"},
      "has_result": true,
      "error": null
    }
  ]
}
```

边界：

1. 默认 `include_result=false`，时间线不返回完整 `result`，避免轮询时重复传输结构解析、规则报告、修复 preview、AI evidence 或生成验收大对象。
2. 调试需要完整结果时，可显式传 `include_result=true`，但前端常规时间线不使用该模式。
3. 单任务详情 `GET /api/tasks/{task_id}` 保持完整任务 JSON，是追溯 `result/error/context` 的主入口。
4. `limit` 在后端限制到 `1..200`，当前前端使用 `12` 条。
5. 任务摘要不解释规则、修复 DSL、DOCX 或 AI 结果；这些仍由对应 artifact endpoint 展示。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-task-summary-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
python3 - <<'PY'
from pathlib import Path
sessions = Path('app/api/sessions.py').read_text()
tasks = Path('app/services/tasks.py').read_text()
assert 'include_result' in sessions
assert 'summarize_task' in tasks
assert 'has_result' in tasks
print('task summary static ok')
PY
```

结果：后端编译、AST 解析和静态契约检查通过；当前环境仍未运行 FastAPI HTTP smoke。

## 规则 API 路由拆分计划

目标结构中已经预留 `app/api/rules.py`，但实际实现仍把规则领域动作分散在 `sessions.py` 和 `system.py`。本轮先补齐路由边界，不改变前端调用路径和响应结构：

1. `app/api/rules.py` 承载 `GET /api/rules/catalog`、`GET /api/rules/ai-readiness`、`POST /api/sessions/{session_id}/rules/run` 和 `GET /api/sessions/{session_id}/rule-report`。
2. `app/api/sessions.py` 移除规则运行与规则报告函数，只保留结构确认、生成、验收、预览和下载。
3. `app/api/system.py` 不再承载规则 catalog 或 AI readiness，继续保留 health、修复定义 validation 和修复定义 catalog。
4. `app/main.py` 注册 `rules.router`，HTTP endpoint 路径保持兼容。
5. 新路由继续只调用 `formatter_service`、`run_tracked_task` 和 session artifact 读写，不解释规则定义或 OOXML。

验证使用：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-rules-router-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
python3 - <<'PY'
from pathlib import Path
rules = Path('app/api/rules.py').read_text()
sessions = Path('app/api/sessions.py').read_text()
system = Path('app/api/system.py').read_text()
assert '"/rules/catalog"' in rules
assert '"/rules/ai-readiness"' in rules
assert '"/{session_id}/rules/run"' in rules
assert '"/{session_id}/rule-report"' in rules
assert 'run_rules' not in sessions
assert 'ai-readiness' not in system
print('rules router split static ok')
PY
```

## 规则 API 路由拆分结果

已完成：

1. `app/api/rules.py` 已落地，集中承载全局规则 catalog、AI readiness、会话规则运行和规则报告。
2. `app/api/sessions.py` 已移除 `run_rules` 和 `get_rule_report`，当前不再导入结构规则覆盖 helper。
3. `app/api/system.py` 已移除规则相关 endpoint 和 task runner 依赖，职责收敛为 health 与修复定义元数据。
4. `app/main.py` 已注册 `rules.router`，原有 HTTP 路径保持不变。
5. 前端无需修改；`/api/rules/catalog`、`/api/rules/ai-readiness`、`/api/sessions/{session_id}/rules/run` 和 `/api/sessions/{session_id}/rule-report` 仍按原路径访问。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-rules-router-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
python3 - <<'PY'
from pathlib import Path
rules = Path('app/api/rules.py').read_text()
sessions = Path('app/api/sessions.py').read_text()
system = Path('app/api/system.py').read_text()
main = Path('app/main.py').read_text()
assert '"/rules/catalog"' in rules
assert '"/rules/ai-readiness"' in rules
assert '"/sessions/{session_id}/rules/run"' in rules
assert '"/sessions/{session_id}/rule-report"' in rules
assert 'def run_rules' not in sessions
assert 'ai-readiness' not in system
assert 'rules.router' in main
print('rules router split static ok')
PY
```

结果：后端 Python 编译、AST 解析和静态路由契约检查通过。前端 `npm run build` 也通过；未运行 live FastAPI/browser smoke。

边界分析：

1. `rules.py` 不解析 `format-rule-definition.json`，规则 catalog 和 AI readiness 仍由 `formatter_service` 提供。
2. 会话规则运行仍写入统一 task 记录，`context.session_id` 保持可追踪。
3. 规则报告读取仍只读取当前 session artifact，不访问任意本地路径。
4. 后续若增加规则回放、规则候选晋级或 AI 判定策略，应优先进入 `rules.py`，不要回填到 `sessions.py` 或 `system.py`。

## AI 分层审计接口

新增接口：

```text
POST /api/sessions/{session_id}/ai/lane-audit
```

该接口面向当前 session 运行 `PaperFormatterService.audit_ai_lanes(results_dir=...)`，把结构解析、规则判定、模板填充修复和用户标记学习四条 AI 车道汇总为只读审计报告。

实现边界：

1. 路由位于 `app/api/fixes.py` 的 session AI 区域，复用 `run_tracked_task`。
2. 任务 `kind=audit_ai_lanes`，`phase=audit_ai_lanes`，`context.session_id` 指向当前会话。
3. session 只保存 `audit_path`、`audit_markdown_path` 和 `summary` 摘要；完整报告仍在 task result 与 `paper-formater` artifact 中。
4. FastAPI 不解释 lane 状态、风险、gate、approval 或 next_action。
5. 该接口不调用 AI provider，不修改规则库、修复库、DOCX 或结构确认结果。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-ai-lane-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
rg "ai/lane-audit|audit_ai_lanes" app -n
```

结果：后端 Python 编译和 AST 解析通过，静态检查确认 session 级 AI 分层审计 endpoint 已接入。未运行 `TestClient` 或 uvicorn smoke。

## 规则检查异步任务框架

规则检查可能调用 AI 判定或 AI 辅助证据，因此不能继续要求 HTTP 请求等待完整规则执行。本轮先接入线程异步，后续可替换为 RabbitMQ 等消息队列。

配置：

```text
PAPER_WEB_TASK_BACKEND=thread          # 默认；当前可用实现
PAPER_WEB_TASK_BACKEND=inline          # 兼容同步执行，主要用于调试
PAPER_WEB_TASK_BACKEND=rabbitmq        # 预留 broker 入口，当前未实现投递
PAPER_WEB_TASK_THREAD_WORKERS=2        # 线程 worker 数
```

实现边界：

1. `app/services/tasks.py` 保留 task JSON 为稳定状态契约。
2. `TaskExecutionBackend` 是后续 RabbitMQ/Celery/RQ 等队列后端的替换点。
3. `ThreadTaskExecutionBackend` 当前使用 `ThreadPoolExecutor` 执行后台任务。
4. `submit_tracked_task()` 创建 `queued` 任务并提交执行器；执行器启动后写 `running`，完成后写 `completed/failed`。
5. `POST /api/sessions/{session_id}/rules/run` 现在只提交规则检查任务并立即返回 `{session_id, task_id, result}`。
6. 规则报告仍由 `GET /api/sessions/{session_id}/rule-report` 读取，只有后台任务完成后才可用。

规则接口返回示例：

```json
{
  "session_id": "session-id",
  "task_id": "task-id",
  "result": {
    "status": "queued",
    "task_id": "task-id",
    "execution": {"mode": "thread"},
    "progress": {"phase": "run_rules"}
  }
}
```

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-async-rules-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
rg "submit_tracked_task|ThreadTaskExecutionBackend|PAPER_WEB_TASK_BACKEND|rules_running|queued|run_rules" app -n
```

结果：后端编译和 AST 解析通过。未运行 `TestClient` 或 uvicorn smoke。

## 修复复跑完整 Smoke

`scripts/smoke_full_workflow.py` 已支持可选修复复跑：

```bash
PAPER_WEB_TASK_BACKEND=inline conda run -n base python scripts/smoke_full_workflow.py \
  --docx '../../out/陈亮新/陈亮新-毕业设计说明书(4).docx' \
  --timeout 240 \
  --apply-preview-ready
```

实现边界：

1. 默认 smoke 仍只覆盖上传、解析、规则、修复 preview、生成、验收、预览和下载。
2. `--apply-preview-ready` 会额外批准全部正式 DSL `preview_ready` 项，并调用 `apply_preview_fixes_and_rerun` 任务。
3. 脚本携带 upload 返回的 `share_token` 调用 document、session、task、preview 和 download API。
4. 修复复跑结果只读取任务返回的 application、generation、validation 和 comparison 摘要；脚本不解释格式规则。
5. 启用修复复跑时若 application_count 为 0，脚本失败。

验证结果：

1. app/scripts `py_compile` 通过。
2. app/scripts AST 解析通过。
3. conda `base` 下真实 DOCX 修复复跑 smoke 通过。
4. 前端 `npm run build` 通过。
5. `git diff --check` 通过。

真实样本结果：

```text
sample: out/陈亮新/陈亮新-毕业设计说明书(4).docx
parse/rules/apply-rerun/generate/validate: completed
fix preview: preview_count=2, preview_ready=2
fix application: application_count=2, applied=2
validation: valid_count=1, invalid_count=0
generated-format comparison: resolved=5, unresolved=1, new_failed=0
preview/download: download_ready=true, docx bytes=1931096
```

后端结论：

1. 修复 preview、用户批准、派生 content-map、生成、验收和规则对比已经能通过同一 HTTP smoke 验证。
2. token 权限现在是 smoke 的固定验证边界，避免脚本绕过前端真实访问模型。
3. 剩余 `unresolved=1` 应回到 `paper-formater` 规则/修复库治理，不应在 FastAPI 层临时处理。

## 完整工作流 Smoke 计划

`scripts/smoke_upload_rules.py` 已覆盖上传、解析、结构读取、规则任务和 `issue_view`。本轮新增 `scripts/smoke_full_workflow.py`，把后端 HTTP smoke 扩展到生成闭环：

```text
upload -> parse task -> structure -> rules task -> rule-report
       -> fixes/preview -> generate task -> validate task
       -> preview -> download
```

边界要求：

1. 脚本使用 FastAPI `TestClient`，只调用 HTTP API。
2. 脚本不得直接调用 `paper_formater.PaperFormatterService`、CLI、规则 JSON、修复 DSL 或模板生成函数。
3. 修复阶段只验证 DSL preview 产物，不自动审批、不应用修复、不调用 AI provider。
4. 生成和验收必须通过 `/api/tasks/{task_id}` 轮询完成。
5. 下载检查只验证受控下载 endpoint 返回 DOCX 内容类型和非空响应。

推荐验证：

```bash
cd web/backend
PAPER_WEB_TASK_BACKEND=inline conda run -n base python scripts/smoke_full_workflow.py \
  --docx '../../out/陈亮新/陈亮新-毕业设计说明书(4).docx' \
  --timeout 240
```

## 完整工作流 Smoke 结果

`scripts/smoke_full_workflow.py` 已落地并通过真实样本验证。脚本默认关闭 AI：

```text
PAPER_WEB_TASK_BACKEND=inline
PAPER_WEB_AI_ENABLED=0
```

这保证 smoke 只验证确定性后端编排，不因 provider 网络或密钥状态失败。

验证命令：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-full-smoke-pycache python3 -m py_compile $(find app scripts -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for base in [Path('app'), Path('scripts')]:
    for path in sorted(base.rglob('*.py')):
        ast.parse(path.read_text(encoding='utf-8'))
print('ast ok')
PY
python3 scripts/smoke_full_workflow.py --timeout 1
PAPER_WEB_TASK_BACKEND=inline conda run -n base python scripts/smoke_full_workflow.py --docx '../../out/陈亮新/陈亮新-毕业设计说明书(4).docx' --timeout 240
```

结果：

1. 后端 app/scripts 编译通过，AST 解析通过。
2. 系统 `python3` 缺少 `fastapi/starlette/python-multipart` 时退出码为 `2`，依赖提示清晰。
3. conda `base` 完整 smoke 成功，parse/rules/generate/validate task 均为 `completed`。
4. 规则报告返回 `16` 个 issue：结构阻断 `1`，可规则修复 `15`。
5. 修复 DSL preview 返回 `fix_plan_preview_ready`，但 `preview_count=0`。
6. 生成稿验收返回 `valid_count=1`、`invalid_count=0`、`caption_bound_count=32`、`missing_media_relationship_count=0`。
7. 预览返回 `download_ready=true`，下载 endpoint 返回 Word content type 和非空 DOCX。

后端结论：

1. 当前 HTTP API 已能承载完整确定性链路。
2. 修复库覆盖不足应在 `paper-formater/docs/fix-rule-definition.md` 中补，不应在 FastAPI 中硬编码修复。
3. 下一步 smoke 应分两条：浏览器交互 smoke 与 AI provider smoke。

## 规则问题视图 API

规则报告接口现在返回引擎层问题视图：

1. `GET /api/sessions/{session_id}/rule-report` 仍返回 `batch` 和原始 `reports`，保持旧前端兼容。
2. 同一响应新增 `issue_view`，由 `formatter_service.build_rule_issue_view(reports)` 生成。
3. `issue_view` 的 schema 和问题字段由 `paper-formater` 维护；FastAPI 不维护 failure pattern、不解释规则 JSON、不判断修复类型。
4. 旧 session 只要已有 `format-check-report.json`，就能在读取接口时即时派生 `issue_view`，不需要重新解析 DOCX。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-issue-view-all-pycache python3 -m py_compile $(find app -name '*.py' -print)
rg "issue_view|build_rule_issue_view" app -n
```

结果：后端 Python 编译通过，静态检查确认 rule-report endpoint 已接入引擎问题视图。未运行 `TestClient` 或 uvicorn smoke。

## 生成与验收异步任务计划

模板生成和验收是 Web 工作流的最终长任务：生成会调用 `paper-formater` 填充标准模板并写出 DOCX，验收会读取生成稿、产出校验结果，并支撑在线预览与下载。它们不应长期绑定在单个 HTTP 请求生命周期内。

本轮目标：

1. `POST /api/sessions/{session_id}/generate` 使用 `submit_tracked_task`，返回 `generate_document` 的任务接受态。
2. `POST /api/sessions/{session_id}/validate` 使用 `submit_tracked_task`，返回 `validate_document` 的任务接受态。
3. 生成线程启动后把 session 标记为 `generating`，成功后写入 `generation` 和最终状态，失败时写入 `generate_failed`。
4. 验收线程启动后把 session 标记为 `validating`，成功后写入 `validation` 和最终状态，失败时写入 `validate_failed`。
5. Endpoint 仍只调用 `formatter_service.generate_document()` 与 `formatter_service.validate_document()`；FastAPI 不解释模板填充规则、不直接操作 OOXML。

验证计划：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-async-generate-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
rg "submit_tracked_task|generating|generate_failed|validating|validate_failed" app -n
```

## 生成与验收异步任务结果

已完成：

1. `app/api/sessions.py` 的 `generate_document` endpoint 已改用 `submit_tracked_task`。
2. `app/api/sessions.py` 的 `validate_document` endpoint 已改用 `submit_tracked_task`。
3. 生成任务提交前写入 `generate_queued`，线程启动后写入 `generating`，成功后保存 `generation`，失败后写入 `generate_failed`。
4. 验收任务提交前写入 `validate_queued`，线程启动后写入 `validating`，成功后保存 `validation`，失败后写入 `validate_failed`。
5. 返回 payload 保持 `{session_id, task_id, result}` 形状；`result` 是任务接受态，不再要求请求内产出完整生成/验收结果。
6. 生成与验收仍只调用 `formatter_service.generate_document()` 和 `formatter_service.validate_document()`。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-async-generate-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
rg "submit_tracked_task|generating|generate_failed|validating|validate_failed|generate_document|validate_document" app -n
```

结果：后端 Python 编译通过，AST 解析通过，静态检查确认生成/验收 endpoint 已接入任务后端。未运行 `TestClient`、uvicorn 或真实 DOCX 生成 smoke。

## 解析任务异步任务框架

上传后的论文解析已接入与规则检查相同的任务执行后端。

实现边界：

1. `POST /api/documents/{document_id}/parse` 提交 `parse_document` 任务后立即返回 `{session_id, task_id, result}`。
2. 返回的 `result` 是任务接受态，包含 `status`、`task_id`、`execution` 和 `progress`，不是完整解析产物。
3. 提交任务前先创建最小 session，状态为 `parse_queued`，使 `/api/sessions/{session_id}/tasks` 能在解析完成前读取时间线。
4. 任务启动后 session 状态变为 `parse_running`；成功后写入完整 `parse` 元数据；失败后写入 `parse_failed`。
5. `GET /api/sessions/{session_id}/structure` 如果发现 `content_map_path` 或 `chapter_map_path` 尚不存在，会返回 `409 parse task has not completed`。
6. 解析仍只调用 `formatter_service.parse_document()`，后端不解析 DOCX、不构造论文结构、不执行格式规则。

解析接口返回示例：

```json
{
  "session_id": "session-id",
  "task_id": "task-id",
  "result": {
    "status": "queued",
    "task_id": "task-id",
    "execution": {"mode": "thread"},
    "progress": {"phase": "parse_document"}
  }
}
```

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-async-parse-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
rg "submit_tracked_task|parse_queued|parse_failed|parse task has not completed" app -n
```

结果：后端编译和 AST 解析通过。未运行 `TestClient` 或 uvicorn smoke。

## 2026-05-05 修复复跑清零复测

本轮未修改后端代码。`paper-formater` 修正封面题目右列样式生成与封面字段规则取证后，后端完整 smoke 通过既有 API 复测：

```bash
PAPER_WEB_TASK_BACKEND=inline conda run -n base python scripts/smoke_full_workflow.py \
  --docx '../../out/陈亮新/陈亮新-毕业设计说明书(4).docx' \
  --timeout 240 \
  --apply-preview-ready
```

结果：

```text
parse_task_status=completed
rules_task_status=completed
fix_rerun_task_status=completed
generate_task_status=completed
validate_task_status=completed
fix preview: preview_count=2, preview_ready=2
fix rerun application_count=2, applied=2
comparison: source_failed=5, generated_failed=0, resolved=5, unresolved=0, new_failed=0
download_ready=true, docx bytes=1931096
```

后端结论：

1. FastAPI 仍只编排任务和 artifact，不解释封面样式规则。
2. 修复复跑 endpoint 已能承载“批准正式 DSL preview -> 应用派生 content-map -> 生成 -> 验收 -> generated-format 对比”闭环。
3. 剩余缺口是浏览器端交互 smoke，不是后端 API 逻辑。

## 2026-05-06 普通生成后验证契约

普通 `POST /api/sessions/{session_id}/generate` 现在与修复复跑保持同一生成后验证语义：生成 DOCX 后立即执行生成稿验收和源/生成规则对比。

接口行为：

1. 任务开始后 session 状态依次进入 `generating`、`validating_after_generation`、`comparing_generated_rules`。
2. session 落盘 `generation`、`validation` 和 `generated_rule_comparison`。
3. 任务 result 返回 `{status, generation, validation, comparison}`，其中 `status` 取生成后规则对比状态。
4. 生成后规则对比继续通过 `app.services.ai_options.default_ai_options()` 传入统一 AI 配置。
5. 路由层仍只编排 `PaperFormatterService`，不解释规则报告、不执行 OOXML 修改。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-web-generate-contract-pycache python3 -m py_compile $(find app scripts -name '*.py' -print)
```

结果：后端 Python 编译通过。

剩余风险：未用真实 DOCX 重新跑普通 generate HTTP smoke；前端生成页仍需浏览器截图检查生成后验证表格。

## 2026-05-06 修复后置复跑计划落盘

本轮后端只做编排层小改动：`POST /api/sessions/{session_id}/fixes/apply-preview-and-rerun` 在调用 `PaperFormatterService.apply_fix_plan` 后，把引擎返回的 `post_check_plan` 保存为 session 的 `fix_post_check_plan`。

边界保持不变：

1. 后端不解析 `docs/fix-rule-definition.md`，不推断修复审批策略。
2. 后端不在路由中硬编码格式规则复跑清单，复跑计划来自 `paper-formater` 的 `fix-plan-application` 产物。
3. 既有任务流仍负责应用派生结构、生成 DOCX、验收生成稿和执行 generated-format 对比。

验证：

```bash
cd paper/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-post-check-pycache python3 -m py_compile app/api/fixes.py

cd ..
backend/scripts/setup_backend.sh --check
```

结果：`app/api/fixes.py` 编译通过；部署脚本 check-only 通过。第一次未设置 `PYTHONPYCACHEPREFIX` 时，系统 Python 试图写入 `~/Library/Caches/com.apple.python/Volumes` 并被沙箱拒绝；设置临时 pycache 后通过。

下一步：

1. 增加 service/HTTP smoke，断言 `fix_post_check_plan` 会随 session 持久化。
2. 前端修复处理页可展示本次修复后将复跑的规则和审计项。

## 2026-05-06 后置复跑计划前端消费同步

本轮后端代码未改，继续保持上一轮边界：`apply-preview-and-rerun` 只保存引擎返回的 `fix_post_check_plan`，不在 FastAPI 路由中解释修复 DSL 或格式规则。Web 前端已开始消费该 session 字段，并在修复处理页展示规则复查项、审计复查项和学生范围。

验证：

```bash
cd paper/backend
python3 -m unittest discover -s test

cd ..
backend/scripts/setup_backend.sh --check
```

结果：后端契约测试 2 项通过；部署脚本 check-only 通过。

二次分析：

1. 当前后端仍只负责把引擎应用产物落盘为 session 状态。
2. 前端展示不会增加后端业务判断，但后续 HTTP smoke 应覆盖 session 恢复后的 `fix_post_check_plan` 可见性。

## 2026-05-06 后置复跑计划恢复契约

本轮补齐上一节留下的后端契约测试缺口：`backend/test/test_repo_contract.py` 新增 `TestClient` 级验证，走真实 `POST /api/sessions/{session_id}/fixes/apply-preview-and-rerun` 和 `GET /api/sessions/{session_id}`，但 mock 掉引擎的应用、生成、验收和生成后规则对比方法。

验证目标：

1. 无 token 调用修复复跑 endpoint 返回 `403`。
2. 有 token 调用时，后端把 `PaperFormatterService.apply_fix_plan()` 返回的 `post_check_plan` 保存为 `session.fix_post_check_plan`。
3. 刷新读取 session 后，`fix_post_check_plan` 与 `fix_dsl_application.post_check_plan` 保持一致。
4. 测试不解释修复 DSL、不读取规则定义、不生成真实 DOCX，只守住 FastAPI 编排和 session 持久化边界。

验证：

```bash
cd paper
python3 -m unittest discover -s backend/test
conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：系统 Python 因未安装 FastAPI 跳过 HTTP 契约测试，轻量仓库契约测试通过；conda `base` 下 3 项后端测试全部通过；后端部署脚本 check-only 通过。

二次分析：

1. `fix_post_check_plan` 的来源仍是引擎应用产物，后端没有新增规则推断。
2. 该测试覆盖的是 session 恢复可见性；真实 DOCX 修复复跑 smoke 仍由 `scripts/smoke_full_workflow.py --apply-preview-ready` 覆盖。
3. 下一步更有价值的是浏览器交互 smoke，确认刷新/分享链接后前端修复页能展示同一复跑计划。

## 2026-05-06 上传规则 Smoke Token 修正

本轮修正 `backend/scripts/smoke_upload_rules.py`，让轻量 HTTP smoke 与当前后端 token 边界一致：

1. 上传响应必须包含 `share_token`。
2. 无 token 调用 `POST /api/documents/{document_id}/parse` 和 `GET /api/sessions/{session_id}/structure` 必须返回 `403`。
3. 带 token 后继续完成解析、结构读取、规则检查和规则报告读取。
4. `GET /api/tasks/{task_id}` 也携带 token，保持任务读取授权与 session/document 授权一致。

验证：

```bash
cd paper
PYTHONPYCACHEPREFIX=/tmp/paper-web-smoke-token-pycache python -m py_compile backend/scripts/smoke_upload_rules.py
conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：脚本语法编译通过；conda `base` 下后端 3 项测试通过；后端部署脚本 check-only 通过。当前 `/Volumes/Apple/code/tools/out` 下没有可用 `.docx` 样本，因此未执行真实上传 smoke。

该 smoke 不替代完整 DOCX 生成与下载闭环，完整路径仍使用 `backend/scripts/smoke_full_workflow.py`。

## 2026-05-06 AI 审计恢复契约

本轮新增后端 HTTP 契约测试，覆盖 `GET /api/sessions/{session_id}/ai-audits` 的授权和恢复行为：

1. 无 token 读取 session AI 审计结果返回 `403`。
2. 有 token 时，后端按 session 中保存的 `audit_path` 读取引擎产物，并返回 evidence audit 与 lane audit。
3. lane audit 透传 `lanes`，前端可以恢复展示 AI 能力分层，不需要重新运行审计。
4. 测试不解释规则定义、不调用 AI provider、不修改 `paper-formater`，只验证 FastAPI 编排和 artifact 恢复边界。

验证：

```bash
cd paper/backend
conda run -n base python -m unittest discover -v -s test

cd ..
backend/scripts/setup_backend.sh --check
```

结果：conda `base` 下 5 项后端测试通过；部署脚本 check-only 通过。默认系统 Python 缺 FastAPI 时相关 HTTP 契约测试会跳过，后端准入以 conda `base` 与部署脚本为准。

结果分析：

1. AI evidence audit 和 AI lane audit 已具备 session 恢复测试。
2. AI readiness 当前是全局规则库审计，不应被误建模为论文 session 内状态；后续若需要恢复最近一次 readiness，应新增全局只读恢复接口。

## 2026-05-06 后置复跑计划任务时间线契约计划

当前 `fix_post_check_plan` 已经能随 session 恢复，但前端还存在另一条恢复路径：刚完成 `apply_preview_fixes_and_rerun` 后，页面可能先从任务 timeline 的 `result.application.post_check_plan` 展示后置复跑计划，再等待 session 重新加载。

本轮计划：

1. 在 `backend/test` 增加任务时间线契约测试，覆盖 `include_result=true` 时能恢复修复复跑任务的 `application.post_check_plan`。
2. 保持默认 timeline 不返回完整 result，只暴露 `has_result`，避免列表接口默认变重。
3. 不改 FastAPI API schema、不改 `paper-formater` 引擎、不解释修复 DSL，只守住 Web 编排层对引擎产物的持久化与恢复。
4. 完成后运行后端测试和部署脚本，并把结果分析写回 README。

## 2026-05-06 后置复跑计划任务时间线契约结果

本轮在 `backend/test/test_task_timeline_contract.py` 增加 `test_fix_rerun_timeline_can_restore_post_check_plan_with_result`，覆盖修复复跑任务完成后的两条恢复路径：

1. `GET /api/sessions/{session_id}/tasks` 默认只返回任务摘要、`has_result=true`，不暴露完整 result。
2. `GET /api/sessions/{session_id}/tasks?include_result=true` 可恢复 `apply_preview_fixes_and_rerun` 的 `result.application.post_check_plan`。
3. `GET /api/sessions/{session_id}` 仍可恢复 `session.fix_post_check_plan`。

验证：

```bash
cd paper
conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：conda `base` 下 6 项后端测试通过；后端部署脚本 check-only 通过；diff 空白检查通过。

二次分析：

1. 后置复跑计划现在同时具备 session 恢复契约和任务 timeline result 恢复契约。
2. 默认任务列表继续保持轻量，只有显式请求 `include_result=true` 时才返回完整引擎应用产物。
3. 该测试仍不替代真实 DOCX 端到端 smoke；它守住的是 FastAPI 编排层对引擎 `post_check_plan` 的持久化和授权读取边界。

## 2026-05-06 引擎契约健康检查计划

本轮后端继续强化编排层边界：部署检查不应只证明 FastAPI 可以 import，还应证明后端当前连接到的 `paper-formater` 引擎具备可用的规则和修复契约。

执行计划：

1. 新增只读 `GET /api/engine-contract`，汇总模板、格式规则 catalog validation、修复 DSL validation、修复 catalog 和执行审计。
2. 接口只调用 `formatter_service` 公开方法，不在路由内读取 `paper-formater/docs/*.json` 或解释规则字段。
3. `scripts/setup_backend.sh --check` 调用同一套服务层能力，发现规则契约无效、修复 DSL 无效或 unsupported 修复执行器时直接失败。
4. 在 `backend/test` 增加契约测试，确认接口输出的是摘要和状态，而不是泄露任意服务端文件内容。
5. 验证后更新 `paper/README.md`、`backend/README.md` 和 sibling `paper-formater/readme.md` 的执行记录。

## 2026-05-06 引擎契约健康检查结果

已完成：

1. 新增 `GET /api/engine-contract`，返回 `status`、`checks`、模板存在性、格式规则摘要、修复 DSL 摘要、修复 catalog 摘要和修复执行审计摘要。
2. `scripts/setup_backend.sh --check` 现在会调用 `build_engine_contract()`，规则契约无效、修复 DSL 无效、模板缺失或存在 unsupported 修复执行器时直接失败。
3. 新增 `backend/test/test_engine_contract.py`，确认接口返回摘要状态，不泄露 `/Volumes/...` 或 `docs/*.json` 路径。
4. 本轮没有修改论文解析、规则执行、修复 DSL、AI provider、模板生成或前端页面。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：后端 7 项测试通过；部署脚本 check-only 通过并输出 `engine contract: ok`；diff 空白检查通过。

结果分析：

1. 后端部署准入现在能覆盖规则设计、修复方案设计和生成模板存在性三类关键前置条件。
2. FastAPI 仍只调用 `formatter_service` 公开方法，没有在路由里解释格式规则或修复 DSL。
3. 剩余缺口是前端尚未展示该健康检查；后续可放到辅助工作区的系统诊断页。

## 2026-05-06 规则判定分层契约结果

本轮后端继续保持编排层边界，只扩展 `/api/engine-contract` 的只读摘要：

1. `format_rules.analysis_lane_counts` 透传引擎判定车道分布，区分确定性规则、AI 主判定、AI 辅助复核和人工复核。
2. `format_rules.fix_intent_lane_counts` 透传规则失败后的修复意图，区分确定性修复、AI 建议修复、需用户确认修复和暂无正式修复。
3. `format_rules.post_check_policy_counts` 透传修复后是否具备后置复查策略。
4. 路由仍不读取 `paper-formater/docs/*.json`，不解释规则字段，不执行修复。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_engine_contract.py
```

结果：后端引擎契约测试通过，确认摘要包含规则判定分层且不泄露本地路径。

二次分析：后端现在能向前端说明“规则库治理状态”，但当前论文是否违规仍必须由规则检查任务生成报告；修复是否可应用仍必须由修复 preview 与审批流决定。

## 2026-05-06 AI 车道全流程 Smoke 计划

当前 AI evidence/lane audit 已有恢复契约测试，但真实论文流程 smoke 还缺少一个可选分支，证明同一 session 在完成解析和规则检查后可以运行 AI lane audit，并通过 token 恢复展示。

执行计划：

1. `backend/scripts/smoke_full_workflow.py` 增加 `--audit-ai-lanes` 参数。
2. 参数开启时调用 `POST /api/sessions/{session_id}/ai/lane-audit`，等待 `audit_ai_lanes` task 完成。
3. 读取 `GET /api/sessions/{session_id}/ai-audits`，断言 `ai_lane_audit.lanes` 非空。
4. smoke 摘要输出 lane 总数、状态分布、风险分布和 task 状态。
5. 该 smoke 不调用 AI provider、不解释规则 DSL、不修改生成链路，只验证 FastAPI 编排层与引擎产物恢复。

## 2026-05-06 AI 车道全流程 Smoke 结果

已完成：

1. `backend/scripts/smoke_full_workflow.py` 新增 `--audit-ai-lanes`。
2. 参数开启时，smoke 在规则报告读取后运行 `POST /api/sessions/{session_id}/ai/lane-audit`。
3. smoke 等待 `audit_ai_lanes` task 完成，再读取 `GET /api/sessions/{session_id}/ai-audits`，确认恢复的 lane 数与 task result 一致。
4. 摘要新增 `ai_lane_task_status` 和 `ai_lane_audit`，用于部署报告展示。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_full_workflow.py --audit-ai-lanes --timeout 300 --poll 0.5
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：full workflow smoke 通过，AI lane audit 任务完成并恢复 4 条 lane；后端 8 项测试通过；部署脚本 check-only 通过。

结果分析：

1. FastAPI 仍只负责触发任务、保存 artifact 元数据和按 token 恢复产物。
2. lane 的 `status`、`risk`、`gate` 和 `next_action` 仍由 `paper-formater` 输出，后端 smoke 只断言可恢复性。
3. 该 smoke 可作为后续 nightly 的基础分支，继续叠加 `--apply-preview-ready` 覆盖修复复跑。

### 2026-05-06 AI 车道与修复复跑组合 Smoke 计划

当前后端已经分别具备 AI lane audit smoke 和 `--apply-preview-ready` 修复复跑 smoke，但还缺少组合路径验证：同一 session 先运行 AI 车道审计，再应用已确认 DSL 修复、生成、验收、预览和下载后，AI lane audit 仍应能通过 token 从 session artifact 中恢复。

执行计划：

1. 扩展 `backend/scripts/smoke_full_workflow.py`，当开启 `--audit-ai-lanes` 时，在完整流程末尾再次读取 `GET /api/sessions/{session_id}/ai-audits`。
2. 校验最终恢复的 lane 数与规则检查后首次审计结果一致，证明修复复跑和生成链路不会覆盖 AI 审计 artifact。
3. 与 `--apply-preview-ready` 组合运行，覆盖解析、规则报告、AI lane audit、修复 preview、批准修复、后置复跑计划、生成后对比、预览和下载。
4. 不调用外部 AI provider，不解释规则 DSL，不改变正式规则库或修复库。
5. 完成后运行后端测试、后端部署脚本和组合 full workflow smoke，并把结果写回 README。

### 2026-05-06 AI 车道与修复复跑组合 Smoke 结果

已完成：

1. `scripts/smoke_full_workflow.py` 在 `--audit-ai-lanes` 开启时，会在下载完成后再次恢复 session AI 审计。
2. 最终恢复的 `ai_lane_audit.lanes` 数量必须与规则检查后首次审计结果一致，否则 smoke 失败。
3. smoke 摘要新增 `ai_lane_final_audit`，用于确认修复复跑、生成、验收、预览和下载没有覆盖 AI lane artifact。
4. 与 `--apply-preview-ready` 组合运行后，同时覆盖后置复跑计划、生成后对比和下载。

验证：

```bash
cd paper
PYTHONPYCACHEPREFIX=/tmp/paper-web-combined-smoke-pycache python -m py_compile backend/scripts/smoke_full_workflow.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_full_workflow.py --audit-ai-lanes --apply-preview-ready --timeout 300 --poll 0.5
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：脚本语法检查通过；后端 8 项测试通过；组合 full workflow smoke 通过；部署脚本 check-only 通过。组合 smoke 首次和最终均恢复 4 条 AI lane，批准并应用 1 项 DSL 修复，生成、验收、预览和下载均可用。

二次分析：

1. FastAPI 仍只负责任务编排、artifact 持久化和 token 恢复，不解释 AI lane 语义。
2. AI lane audit 可作为规则检查后的一次审计产物，被后续修复和生成流程稳定复用。
3. 后续如果要重新计算修复后的 AI lane 风险，应新增显式复跑任务，而不是让下载或预览隐式触发。

### 2026-05-06 修复后 AI 车道显式复跑结果

本轮继续只改后端 smoke，不改正式 API。`scripts/smoke_full_workflow.py` 新增 `--rerun-ai-lanes-after-repair`，用于验证修复复跑、生成、验收、预览和下载之后，AI lane audit 的重新计算必须由显式任务触发。

已完成：

1. 抽出 `_run_ai_lane_audit()`，统一初次审计和复跑审计的任务等待、session 恢复和 lane 数量断言。
2. `--rerun-ai-lanes-after-repair` 在命令行阶段要求同时启用 `--audit-ai-lanes` 与 `--apply-preview-ready`。
3. full workflow 摘要新增 `ai_lane_rerun_task_status` 与 `ai_lane_rerun_audit`。
4. 显式复跑继续调用现有 `POST /api/sessions/{session_id}/ai/lane-audit`，FastAPI 不解释 lane 的风险或 gate。

验证：

```bash
cd paper
PYTHONPYCACHEPREFIX=/tmp/paper-web-ai-rerun-smoke-pycache python -m py_compile backend/scripts/smoke_full_workflow.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_full_workflow.py --audit-ai-lanes --apply-preview-ready --rerun-ai-lanes-after-repair --timeout 300 --poll 0.5
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：语法检查通过；组合 full workflow smoke 通过；后端 8 项测试通过；部署脚本 check-only 通过并输出 `engine contract: ok`。显式复跑后仍恢复 4 条 AI lane，整体状态 `needs_review`。

二次分析：该分支把“AI 车道是否需要复跑”留给任务编排和用户动作，而不是让预览、下载或 session restore 偷偷改变审计结论。后续产品化时，前端应把它放在 AI 审计辅助工作区。

### 2026-05-06 模板填充契约透传计划

本轮接入 sibling `paper-formater` 新增的模板填充契约目录。后端只透传引擎摘要，不解析模板 DOCX，不在 FastAPI 路由里决定封面、签名、正文或 AI 内容修复如何填充。

执行计划：

1. `/api/engine-contract` 增加 `template` 契约摘要。
2. 摘要只包含封面字段数、签名槽位数、保留对象数、构建步骤数、填充车道和生成门禁。
3. 后端契约测试固定模板生成必须依赖结构确认、修复批准和生成后规则对比。
4. 调整后继续运行后端测试和 `scripts/setup_backend.sh --check`。

### 2026-05-06 模板填充契约透传结果

已完成：

1. `/api/engine-contract` 现在透传 `template-fill-contract` 摘要。
2. `backend/test/test_engine_contract.py` 覆盖模板填充车道、AI 内容修复用户确认车道和生成门禁。
3. 后端仍只通过 `formatter_service.get_template_contract_catalog()` 调用引擎，不读取模板内部结构。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：后端 8 项测试通过；部署脚本 check-only 通过并输出 `engine contract: ok`。

结果分析：模板生成与填充的可见性补到了后端契约层，但执行权仍在 `paper-formater`。后续生成页可消费该摘要提示“为什么需要先确认结构、批准修复并复跑生成后规则”。

### 2026-05-06 AI 能力契约透传计划

本轮接入 sibling `paper-formater` 的静态 AI 能力契约。后端目标是只透传摘要，不读取规则 JSON，不解释 AI lane，不调用外部 AI provider。

执行计划：

1. `/api/engine-contract` 增加 `ai_capability` 摘要。
2. 摘要只包含结构解析车道数、格式规则数、AI 规则数、AI primary 规则数、AI 模板填充修复车道和分布计数。
3. 后端契约测试确认 AI primary 分布可见，并继续检查响应中不暴露本地 docs 路径。
4. 调整后继续运行后端测试和 `scripts/setup_backend.sh --check`。

### 2026-05-06 AI 能力契约透传结果

已完成：

1. `/api/engine-contract` 现在透传 `ai-capability-contract` 摘要。
2. `backend/test/test_engine_contract.py` 覆盖结构车道、AI 规则、AI primary 规则、AI 填充修复和判定车道。
3. 后端仍只通过 `formatter_service.get_ai_capability_contract()` 调用引擎，不读取 `paper-formater/docs`。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：后端 8 项测试通过；部署脚本 check-only 通过并输出 `engine contract: ok`。

结果分析：该接口现在同时暴露规则、修复、模板和 AI 能力四类健康摘要。FastAPI 仍是编排层，不能因为有 `ai_capability` 摘要就在路由里决定语义规则是否通过或修复是否可自动应用。

### 2026-05-06 异步任务超时机制计划

用户反馈结构解析异步任务异常后会停在 `running`，导致流程无法判断失败并继续流转。本轮把超时机制补到后端任务层，而不是只靠前端提示。

执行计划：

1. 新增 `PAPER_WEB_TASK_TIMEOUT_SECONDS`，默认 10 分钟。
2. 单任务读取 `/api/tasks/{task_id}` 和会话任务线 `/api/sessions/{session_id}/tasks` 都执行超时回收。
3. `queued` / `running` 任务超过阈值后落库为 `failed`，错误类型为 `TaskTimeoutError`。
4. parse 任务超时后 session 状态更新为 `parse_timeout`，让上传/结构页和历史流程能明确展示失败状态。
5. 如果后台线程迟到返回，不能覆盖已经落库的 timeout failure。

### 2026-05-06 异步任务超时机制结果

已完成：

1. `app/core/config.py` 新增 `TASK_TIMEOUT_SECONDS`。
2. `app/services/tasks.py` 新增 `expire_task_if_timed_out()`，并在任务摘要、会话任务线和任务提交返回处调用。
3. `app/api/tasks.py` 读取单任务时也会触发超时回收。
4. 超时任务写入 `progress.phase=task_timeout`，并保留 `timed_out_after_seconds`。
5. `backend/test/test_task_timeline_contract.py` 新增超时契约测试，覆盖 task failed、session `parse_timeout` 和迟到完成不能覆盖 timeout。

验证：

```bash
cd paper
PYTHONPYCACHEPREFIX=/tmp/paper-backend-timeout-pycache python3 -m py_compile backend/app/services/tasks.py backend/app/api/tasks.py backend/app/core/config.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：任务时间线 3 项测试通过；后端 9 项测试通过；后端任务相关文件语法检查通过；部署脚本 check-only 通过。

结果分析：该机制不强行杀死已经卡住的 Python 线程，但会把用户可见的任务状态推进到明确失败，避免 session 永远停在 `parse_running`。本轮已用该逻辑回收用户给出的卡住 session，状态从 `parse_running` 转为 `parse_timeout`。后续如果接 RabbitMQ/Celery，可在 broker 层补真正的 worker cancel 或 lease 超时。

### 2026-05-06 解析阶段级 Progress 持久化结果

本轮接入 sibling `paper-formater` 的 `parse_document(progress_callback=...)`，把解析内部阶段写入 task JSON：

1. `parse_document` task 启动后先写入 `progress.phase=parse_running`。
2. 引擎阶段会继续更新为 `manifest_ready`、`content_map_running`、`content_map_done`、`chapter_map_running`、`chapter_map_done`。
3. AI provider 调用前后会写入 `ai_provider_call_start` / `ai_provider_call_end`，并带上 `provider`、`prompt_type`、`timeout`。
4. task 执行器支持把 `task_id` 注入 action，使路由无需闭包猜测任务 ID。
5. 任务时间线和单任务查询继续复用同一份 task JSON，前端刷新后可恢复最后阶段。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：后端 10 项测试通过；部署脚本 check-only 通过并输出 `engine contract: ok`。后端仍只持久化引擎上报的 progress，不在 API 层推断 content/chapter AI 是否完成。

### 2026-05-06 解析进度 HTTP Smoke 结果

本轮新增 `scripts/smoke_parse_progress.py`，专门验证异步解析任务的 progress 可观测性：

1. 使用 `PAPER_WEB_TASK_BACKEND=thread` 和真实 `.docx` 输入触发解析。
2. 通过 `/api/tasks/{task_id}` 轮询解析阶段，确认最终 progress 是解析相关阶段。
3. 通过 `/api/sessions/{session_id}/tasks` 恢复 session timeline，确认默认隐藏 result 但保留 progress。
4. 通过 `include_result=true` 恢复 parse result，确认 result 与 progress 同时可用。
5. 修复 `storage/filesystem.py` 的 JSON 写入方式，改为临时文件写入后原子替换，避免 thread 后端并发读写 task 记录时读到空文件。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=thread PAPER_WEB_TASK_THREAD_WORKERS=1 PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_parse_progress.py --timeout 300 --poll 0.2
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest backend/test/test_task_timeline_contract.py backend/test/test_parse_progress_contract.py
backend/scripts/setup_backend.sh --check
```

结果：解析进度 smoke 通过；任务契约测试通过；部署脚本 check-only 通过。

结果分析：

1. 这次验证的是 FastAPI 编排层的异步任务记录、token 校验和 timeline 恢复，不替代引擎解析语义测试。
2. progress 来源仍是 `paper-formater` 的 `parse_document(progress_callback=...)`；后端只负责持久化和透传。
3. 原子写修复对 document、session、task 和 artifact JSON 都生效，降低后续 thread 任务读取半写入文件的风险。

### 2026-05-06 解析对象计数 Progress 恢复结果

本轮接入 sibling `paper-formater` 新增的解析对象计数 progress。后端仍只持久化和透传引擎上报字段，不在 FastAPI 层重新读取 `content-map` 或 `chapter-map`：

1. task progress 现在可保留 `content_block_count`、`content_item_count`、`content_needs_review_count`、`chapter_count`、`chapter_needs_review_count` 和 `non_body_item_count`。
2. `backend/test/test_parse_progress_contract.py` 固定这些字段会随解析回调写入 task JSON。
3. `scripts/smoke_parse_progress.py` 现在断言真实 DOCX 解析的最终 task、session timeline 和 `include_result=true` timeline 都能恢复同一组非负整数计数。
4. 本轮真实 smoke 使用 `../../paper-formater/广州科技职业技术大学.docx`，最终恢复 `content_block_count=127`、`content_item_count=117`、`chapter_count=2`、`non_body_item_count=13`。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=thread PAPER_WEB_TASK_THREAD_WORKERS=1 conda run -n base python backend/scripts/smoke_parse_progress.py --timeout 300 --poll 0.2
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：后端 10 项测试通过；真实 DOCX 解析进度 smoke 通过；部署脚本 check-only 通过并输出 `engine contract: ok`；diff 空白检查通过。

二次分析：计数让用户和开发者能判断解析是否真的产出内容块、结构项、章节和图表对象。后端不把这些计数变成规则判定结果，后续规则报告仍必须基于引擎规则检查产物。

### 2026-05-06 结构解析契约透传结果

本轮接入 sibling `paper-formater` 的 `structure-parse-contract`。后端只透传结构契约摘要，不读取样本 DOCX、不解释 `content-map` 或 `chapter-map`，也不在 API 层决定结构是否合格。

已完成：

1. `/api/engine-contract` 新增 `structure` 摘要。
2. 摘要包含结构产物、证据产物、解析阶段、AI progress 阶段、确认门禁、对象计数字段和产物阶段分布。
3. `backend/test/test_engine_contract.py` 固定结构契约字段，并继续检查响应不暴露本地路径或正式 docs 路径。
4. `formatter_service` 仍是后端唯一引擎适配入口。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_engine_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：引擎契约单测通过；后端 10 项测试通过；部署脚本 check-only 通过并输出 `engine contract: ok`。

结果分析：结构解析的设计边界已纳入后端健康检查。FastAPI 仍只做编排和摘要透传，单篇论文是否可继续进入规则检查，仍以结构确认、确认应用和引擎规则报告为准。

### 2026-05-06 AI 规则入库门禁透传结果

本轮接入 sibling `paper-formater` 的 `ai-rule-readiness-contract`，把规则判定中 deterministic、ai_assisted、ai_primary 和 human_required 的交付门禁纳入后端健康检查。

已完成：

1. `/api/engine-contract` 新增 `ai_rule_readiness` 摘要。
2. 摘要包含规则数、执行引擎分布、AI 使用分布、就绪分布、issue/warning 分布和门禁说明。
3. `backend/test/test_engine_contract.py` 固定 AI 主判定、确定性规则和 `block delivery` 门禁字段。
4. 后端仍不运行 AI provider，不读取当前论文，不写 `ai-rule-readiness-audit.json`；写入式审计仍由 `/api/rules/ai-readiness` 任务负责。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_engine_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：引擎契约单测通过；后端 10 项测试通过；部署脚本 check-only 通过并输出 `engine contract: ok`。

结果分析：该摘要适合健康检查和规则库只读页，不适合替代当前论文的规则运行结果。AI 主判定规则在 AI 不可用时仍应由规则执行报告阻断交付，而不是由路由层自行降级。

### 2026-05-06 paper-formater 路径配置检查结果

针对 CLI 从非仓库根目录运行时出现 `docs/thesis-structure-definition.json` 找不到的问题，本轮检查 Web 后端是否存在同类风险。

结论：

1. 后端当前不会受启动 cwd 影响：`PAPER_FORMATER_DOCS_DIR` 来自 `backend/app/core/config.py` 计算出的绝对路径，并传给 `PaperFormatterService(docs_dir=...)`。
2. 风险点不是 cwd，而是部署拓扑：此前默认假设 `paper` 与 `paper-formater` 是 sibling 目录。
3. 本轮新增环境变量覆盖：`PAPER_WEB_WORKSPACE_ROOT`、`PAPER_WEB_PAPER_FORMATER_ROOT`、`PAPER_WEB_PAPER_FORMATER_SRC`、`PAPER_WEB_PAPER_FORMATER_DOCS_DIR`。
4. `backend/test/test_repo_contract.py` 固定后端默认使用绝对引擎路径，并验证 env override 生效。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_repo_contract.py backend/test/test_engine_contract.py
backend/scripts/setup_backend.sh --check
```

结果：后端路径/引擎契约测试 5 项通过；部署脚本 check-only 通过并输出 `engine contract: ok`。

二次分析：本地开发环境没有 CLI 的相对 docs 问题。后续如果把 `paper-formater` 安装到非 sibling 位置，只需要设置 `PAPER_WEB_PAPER_FORMATER_ROOT` 或 `PAPER_WEB_PAPER_FORMATER_DOCS_DIR`，不用改 FastAPI 路由。

### 2026-05-06 模板交付契约透传计划

本轮后端接入 sibling 引擎的模板生成交付契约摘要。FastAPI 只透传 summary 字段，不读取模板 DOCX、不解释 `delivery_contract` 细节、不在路由里决定当前论文是否可下载。

执行计划：

1. `/api/engine-contract` 的 `template` 摘要增加生成输入、填充对象、输出产物、交付门禁、预览下载边界和 AI 修复边界计数。
2. `backend/test/test_engine_contract.py` 固定这些字段和不暴露本地路径的约束。
3. 后端仍由任务流执行生成、验收、预览和下载，交付结论以引擎产物和 session 状态为准。

### 2026-05-06 模板交付契约透传结果

已完成：

1. `/api/engine-contract` 的 `template` 摘要新增 6 个交付计数字段。
2. 后端契约测试固定生成输入、填充对象、输出产物、交付门禁、预览下载边界和 AI 修复边界。
3. 响应继续只返回摘要，不暴露 `delivery_contract` 明细、本地路径或 docs 源文件路径。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_engine_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：engine contract 单测通过；后端 10 项测试通过；后端部署脚本 check-only 通过。

结果分析：后端现在能把模板生成交付边界纳入健康检查，但仍没有把模板规则解释权放进路由层。上传、解析、修复、生成、预览和下载仍由 task/session 编排，交付风险仍看引擎生成后验收产物。

### 2026-05-06 解析续跑接口结果

本轮为结构解析失败/超时补同 session 续跑接口。

已完成：

1. 新增 `POST /api/sessions/{session_id}/parse/resume`。
2. 接口复用原 session 的 `artifacts_dir`，不创建新 session。
3. task context 增加 `resumed=true`。
4. 已完成解析的 session 会返回 `409 parse task has already completed`。
5. 单测覆盖 resume 后 session 仍为原 `session_id`，并能写回 `parse` 结果。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest backend/test/test_parse_progress_contract.py
backend/scripts/setup_backend.sh --check
```

结果：后端解析进度与续跑接口测试通过；部署脚本 check-only 通过。

### 2026-05-06 执行层任务超时结果

本轮修正异步任务 timeout 只改状态、不停止执行的问题。

已完成：

1. `create_task/start_task` 写入 `execution.deadline_at`。
2. `update_task_progress()` 在 worker 内检查 deadline，超时直接抛 `TaskTimeoutError`。
3. `TaskExecutionBackend` 和 `ThreadTaskExecutionBackend` 在 action 执行前检查 deadline，并通过异常停止后续流程。
4. `complete_task()` 写 completed 前再次检查 deadline。
5. `default_ai_options()` 将 AI provider timeout 限制到不超过 task timeout。
6. 单测证明超时后 action 不会越过 progress boundary 继续执行。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest backend/test/test_task_timeline_contract.py backend/test/test_parse_progress_contract.py
backend/scripts/setup_backend.sh --check
```

结果：6 项后端任务/解析测试通过；部署脚本 check-only 通过。

### 2026-05-06 parse resume 提交去重结果

本轮为 `POST /api/sessions/{session_id}/parse/resume` 增加并发保护。

已完成：

1. `backend/app/services/tasks.py` 新增 `session_task_lock()`，使用原子 lock 文件保护同 session 任务提交临界区。
2. 新增 `find_active_session_task()`，扫描 task JSON 并排除已超时任务。
3. resume endpoint 在 lock 内发现已有 queued/running `parse_document` 时直接返回原 task。
4. 返回 `result.deduplicated=true`，表示未创建新 task。
5. 单测覆盖已有 active parse task 时不会调用 formatter，也不会创建第二个 parse task。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest backend/test/test_parse_progress_contract.py backend/test/test_task_timeline_contract.py
backend/scripts/setup_backend.sh --check
```

结果：7 项后端解析/任务测试通过；部署脚本 check-only 通过。

### 2026-05-06 缺失 session 接续解析处理结果

本轮处理 `parse/resume` 与任务轮询中缺失 `session.json` 时的错误暴露问题。

已完成：

1. `get_session()` 对不存在的 session 返回稳定的 404：`session not found or expired`。
2. `GET /api/tasks/{task_id}` 如果 task context 中的 session 已不存在，但仍有 document id，则使用 document share token 做兜底鉴权。
3. 补充单测覆盖 resume 缺失 session 不暴露 artifact 文件名，以及 task 轮询可用 document token 恢复。

分析：

1. session 缺失通常来自本地数据清理、热重启期间缓存 URL 指向旧 session、或历史 task 仍在前端轮询。
2. task 查询兜底不会放宽权限；仍要求 document share token 匹配。
3. 真正继续解析仍需要 session 存在，因为 artifacts_dir、student、parse 状态都绑定在 session 上。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest backend/test/test_parse_progress_contract.py backend/test/test_task_timeline_contract.py
backend/scripts/setup_backend.sh --check
```

结果：9 项后端 parse/task 测试通过；后端部署脚本 check-only 通过。

### 2026-05-06 后端下一轮风险记录

当前后端仍有以下风险需要下一轮处理：

1. 当前 `session_task_lock()` 是原子 lock 文件，不是 `flock/fcntl`。多实例部署建议改 Redis `SET NX EX`、数据库事务锁或唯一约束。
2. runtime lock 依赖 `finally` 清理；进程强杀时只能靠 stale lock。应增加 heartbeat/lease，或迁移到 TTL 锁。
3. `ThreadTaskExecutionBackend` 仍是线程执行，无法硬杀阻塞调用。真正强终止需要独立 worker process。
4. `/api/documents/{document_id}/parse` 没有 document 级去重，重复新建 session 仍可能并发解析同一文档。
5. task 查询仍扫描 `TASKS_DIR/*.json`，任务多后性能和一致性都会变差。
6. active task 判定依赖 JSON 状态，若 task 文件损坏或缺失，需要更强的恢复审计。
7. resume dedupe 只保护 `parse_document`，规则、生成、修复复跑等长任务也需要同类幂等策略。
8. 后端没有暴露 dedupe/reuse 的完整 UI 友好摘要，前端只能从 progress facts 读取零散字段。
9. 缺真实 DOCX 的并发 resume smoke，当前覆盖的是 mocked formatter。

下一轮后端重点：任务幂等模型、锁租约、独立 worker 方案、document 级 parse 去重。

### 2026-05-06 parse runtime lock 生命周期绑定结果

本轮把 parse resume 的运行期文件锁绑定到 worker action 生命周期。

已完成：

1. `session_task_lock()` 新增 owner 写入与 owner 校验释放。
2. `parse/resume` action 使用 `.parse-runtime.lock`，owner 为 `task:{task_id}`。
3. lock 覆盖 formatter 调用全过程，正常完成、失败或 `TaskTimeoutError` 离开 action 时自动清理。
4. 单测确认 formatter 执行期间 runtime lock 存在，接口返回后 lock 已删除。
5. 如果进程被强杀，仍保留 stale lock 清理作为兜底。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest backend/test/test_parse_progress_contract.py backend/test/test_task_timeline_contract.py
backend/scripts/setup_backend.sh --check
```

结果：7 项后端解析/任务测试通过；部署脚本 check-only 通过。

### 2026-05-07 worker 模式通信方案记录

后端后续新增 worker 模式时，FastAPI 与 worker 通过持久化任务记录和队列通信，不通过 Web 进程内线程通信。

设计边界：

1. API 接口只提交任务：校验 token，创建/复用 task，写 `queued`，投递 `task_id`。
2. worker 只消费任务：claim task，刷新 heartbeat，执行 formatter，写 progress/result/error。
3. 前端只轮询 API：`GET /api/tasks/{task_id}` 与 `/api/sessions/{session_id}/tasks` 是唯一状态读取入口。
4. artifacts、documents、sessions 是共享数据面；队列和 task store 是控制面。
5. 本地第一阶段可用文件型 task store + worker 扫描/claim；生产化优先 Redis/RQ 或 Celery + DB task store。
6. 热重启恢复依赖 `heartbeat_at`：`queued` 重新入队，`running` 且 heartbeat 过期标记 interrupted 或按 checkpoint resume。
7. 幂等依赖 `idempotency_key`，同 session/document 的 active 长任务应返回已有 task，避免重复写同一 artifacts_dir。

最小实现清单：`submit_task()`、`claim_task(worker_id)`、`heartbeat_task()`、`complete_task()`、`fail_task()`、`requeue_interrupted_tasks()`，并新增 `python -m app.worker` 启动入口。

### 2026-05-07 阶段级 progress events 计划

本轮继续补后端任务恢复契约：当前 task 只稳定暴露最后一次 `progress`，全局甘特图只能展示任务级时间，无法恢复解析、规则检查、内容修复、规则修复、格式修复、生成复查等任务内部阶段。

执行计划：

1. 在 `backend/app/services/tasks.py` 为 task JSON 增加 `progress_events`，每次 `update_task_progress()` 追加带时间戳的阶段快照。
2. `summarize_task()`、`list_session_tasks()` 和 `GET /api/tasks/{task_id}` 继续默认隐藏大 result，但保留 `progress_events`，支持刷新后恢复阶段事实。
3. 超时任务也写入 `task_timeout` 事件，避免只更新最终 `progress`。
4. 后端单测固定默认 timeline、单 task 查询、`include_result=true` 都能恢复阶段事件。
5. 本轮不改前端 UI，不改引擎回调语义；后续前端阶段级甘特图直接消费该字段。

### 2026-05-07 阶段级 progress events 结果

已完成：

1. `create_task()` 初始化 `progress_events`，保留任务创建时的阶段事件。
2. `update_task_progress()` 每次合并当前 `progress` 后追加带 `at` 时间戳的阶段快照，并避免完全重复事件连续写入。
3. `_mark_task_timeout()` 在最终 `progress` 外追加 `task_timeout` 事件。
4. `summarize_task()`、`submit_tracked_task()` 和 `accepted_task_payload()` 均返回 `progress_events`，刷新、分享链接和去重返回都能恢复阶段事实。
5. `backend/test/test_task_timeline_contract.py` 固定 timeline 默认响应、`include_result=true` 响应、单 task 查询和超时任务的阶段事件。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest backend/test/test_task_timeline_contract.py backend/test/test_parse_progress_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
cd frontend && npm run smoke:workflow && npm run smoke:mobile-layout && npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：10 项聚焦后端 task/parse 契约测试通过；17 项后端全量测试通过；前端 workflow smoke 9 项、移动布局 smoke 5 项和 React/Vite build 通过；后端部署脚本 check-only 通过，engine contract ok。

二次分析：这次只补任务状态持久化面，不改变 `paper-formater` 的进度回调语义，也不要求前端现在立刻改 UI。后续顶部全局任务看板可以从 `progress_events` 直接绘制任务内阶段级甘特图；如果某个长任务还没有细分回调，应在对应后端 action 或引擎 callback 源头补事件，而不是让前端猜阶段。

### 2026-05-07 长任务阶段事件源头计划

本轮在 FastAPI 长任务 action 源头补阶段事件：

1. 规则检查任务记录规则输入准备、引擎规则执行和报告持久化。
2. 生成任务记录模板生成启动、生成完成、自动提交生成稿复查。
3. 生成稿复查任务记录文档验证与生成稿规则对比。
4. 修复并复跑任务记录应用修复、生成修复稿、验证修复稿和生成稿规则对比。
5. 新增后端 timeline 契约测试，确保这些事件能通过 session task timeline 恢复。

### 2026-05-07 长任务阶段事件源头结果

已完成：

1. `run_rules` action 写入规则输入准备、规则引擎运行、报告持久化和报告就绪事件。
2. `apply-preview-and-rerun` action 写入修复应用、修复稿生成、文档验证和生成稿规则对比事件。
3. `generate` action 写入生成启动、生成完成、复查任务提交中和复查任务已提交事件。
4. `review_generated_document` action 写入生成稿验证和规则对比事件。
5. `backend/test/test_repo_contract.py` 与 `backend/test/test_task_timeline_contract.py` 固定上述事件可从 task response/timeline 恢复。

验证结果：

```bash
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest backend/test/test_repo_contract.py backend/test/test_task_timeline_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
npm run smoke:workflow --prefix frontend
npm run smoke:mobile-layout --prefix frontend
npm run build --prefix frontend
backend/scripts/setup_backend.sh --check
```

结果：聚焦测试 10 项通过；后端全量 18 项通过；前端 smoke/build 通过；部署检查通过。

二次分析：阶段级 `progress_events` 现在不只服务解析任务，也覆盖规则检查、修复复跑、生成和生成稿复查。后续若要继续增强，应补用户主动标记、AI 规则生成、AI 修复建议这些任务的细分事件，并逐步引入 worker heartbeat。

### 2026-05-07 主动标记治理阶段事件计划

本轮补用户主动标记治理 endpoint 的阶段级进度事件。范围只在 FastAPI 编排层：

1. `create_user_mark` 记录候选输入准备、引擎生成候选、候选 session 持久化和候选就绪。
2. `review_user_mark_candidate` 记录候选审核输入、引擎更新审核状态、session 持久化和审核就绪。
3. 草案导出、样本回放、patch 预览、审阅包、晋级计划、合并包和验收门分别记录 running/done 阶段。
4. 阶段事件不携带本地 artifact 绝对路径，不在后端解释候选规则或修复方案语义。
5. 后端契约测试扩展 task timeline 断言，确保刷新或分享链接恢复后仍能看到治理任务内部阶段。

### 2026-05-07 主动标记治理阶段事件结果

已完成：

1. `app/api/user_marks.py` 增加统一 `_phase()` 辅助函数，治理 action 通过 `update_task_progress()` 写入阶段事件。
2. 候选创建与候选审核写入输入准备、引擎运行、引擎完成、session 持久化和 ready 阶段。
3. 草案导出、样本回放、patch 预览、审阅包、晋级计划、合并包和验收门写入 running/done 阶段。
4. `test_user_mark_governance_contract.py` 现在断言 `create_user_mark`、`export_user_mark_candidate_drafts` 和 `gate_user_mark_merge_acceptance` 的阶段事件。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_user_mark_governance_contract.py
git diff --check
```

结果：测试通过；空白检查通过。

结果分析：后端现在能把用户主动标记治理链路的内部阶段恢复给前端任务看板，但仍不在路由层解释候选 patch、修复 DSL 或 AI 输出。正式规则库和修复库晋级仍必须经过 `paper-formater` 的候选治理命令和验收门。

### 2026-05-07 AI 修复建议阶段事件计划

本轮补 `fixes/ai-preview` 的阶段级进度事件。该任务会先构造 AI 修复任务，再调用 provider 生成建议，最后生成可审阅 preview；当前 task timeline 只能看到开始/结束，无法判断耗时发生在 evidence、provider、preview 还是 session 保存阶段。

执行计划：

1. `preview_ai_suggestion_fixes` 写入输入准备、AI repair task 准备、provider 调用、建议生成完成、preview 生成、session 持久化和 ready 阶段。
2. provider 阶段记录 `providers`、`prompt_type=ai_repair_suggestion`、`timeout` 和 `use_ai`，不记录密钥、完整 prompt 或 provider 响应正文。
3. 建议与 preview 阶段只记录 task/suggestion/preview 数量和状态，用于前端阶段甘特图定位耗时。
4. 新增后端 timeline 契约测试，确保 `include_result=true` 与普通 timeline 都能恢复这些阶段事件。

### 2026-05-07 AI 修复建议阶段事件结果

已完成：

1. `app/api/fixes.py` 增加 `_phase()`、`_summary()` 和 `_ai_option_facts()`，用于写入安全的阶段事实。
2. `fixes/ai-preview` 在没有现成 `tasks_path` 时先调用 `formatter_service.propose_fixes()` 写出 AI repair task，并记录 task 数量。
3. provider 调用前写入 `ai_repair_provider_call_start`，只包含 provider 列表、`prompt_type=ai_repair_suggestion`、`timeout` 和 `use_ai`。
4. 建议生成、preview 生成、session 持久化和 ready 阶段都写入 `progress_events`，并保留建议/preview 数量和状态分布。
5. `backend/test/test_task_timeline_contract.py` 新增 `test_ai_repair_preview_exposes_provider_stage_events`，固定 timeline 可恢复 provider/prompt 边界且不泄露密钥字段。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
```

结果：7 项 task timeline 契约测试通过。

结果分析：后端现在能恢复 AI 修复建议任务的内部阶段，但仍只做编排与持久化；AI 建议内容、修复 preview 和审批门禁继续由 `paper-formater` 引擎维护。

### 2026-05-07 AI 规则就绪审计阶段事件计划

本轮补 `/api/rules/ai-readiness` 的阶段级进度事件。该接口用于规则库治理和 AI 规则交付门禁诊断，不针对单篇论文运行规则，也不调用 AI provider；后端只需要把审计阶段和摘要事实写入 task timeline。

执行计划：

1. `audit_ai_rule_readiness` 记录输入准备、引擎审计运行、审计产物持久化和审计 ready 阶段。
2. 阶段 facts 只包含审计状态、规则数量、执行引擎分布、AI 使用分布、就绪分布和 issue/warning 分布。
3. 不在 task 事件里保存本地绝对路径、密钥、完整规则定义或 prompt。
4. 后端契约测试覆盖 endpoint 返回和 `GET /api/tasks/{task_id}?include_result=true` 恢复。

### 2026-05-07 AI 规则就绪审计阶段事件结果

已完成：

1. `app/api/rules.py` 增加 `_phase()` 与 `_ai_rule_readiness_facts()`，`get_ai_rule_readiness()` 改为可接收 `task_id` 的 tracked action。
2. `audit_ai_rule_readiness` 写入 `ai_rule_readiness_inputs_ready`、`ai_rule_readiness_engine_running`、`ai_rule_readiness_engine_done`、`ai_rule_readiness_audit_persisted` 和 `ai_rule_readiness_ready`。
3. 阶段 facts 只包含规则治理摘要与产物存在性布尔值，不包含本地绝对路径、密钥、完整规则定义或 prompt。
4. `backend/test/test_task_timeline_contract.py` 新增 `test_ai_rule_readiness_exposes_audit_stage_events`，覆盖 endpoint 返回、task 恢复和敏感字段缺失。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
```

结果：8 项 task timeline 契约测试通过。

结果分析：规则就绪审计现在和解析、规则检查、修复复跑、生成、用户标记治理、AI 修复建议一样，能在 task timeline 中恢复内部阶段。该接口仍是全局规则库治理诊断，不替代 `/sessions/{session_id}/rules/run` 的单篇论文规则检查。

### 2026-05-07 任务 heartbeat/lease 计划

本轮补任务执行层的 worker 存活事实，为后续独立 worker 化做准备：

1. task `execution` 增加 `worker_id`、`heartbeat_at`、`lease_seconds`、`lease_expires_at`。
2. 任务启动、阶段进度更新和显式 heartbeat 都刷新 lease。
3. deadline timeout 继续负责最终失败判定；lease 本轮只作为恢复和观测事实，不自动终止阻塞中的任务。
4. 后端契约测试覆盖 task timeline、单 task 查询和 `include_result=true` 的字段恢复。

### 2026-05-07 任务 heartbeat/lease 结果

已完成：

1. `backend/app/core/config.py` 增加 `TASK_HEARTBEAT_LEASE_SECONDS`，默认 120 秒。
2. `backend/app/services/tasks.py` 在 running task 的 `execution` 中写入并刷新 `worker_id`、`heartbeat_at`、`lease_seconds`、`lease_expires_at`。
3. `heartbeat_task(task_id, worker_id=...)` 可供后续 worker 循环显式刷新 lease。
4. `update_task_progress()` 同步刷新 heartbeat，现有解析、规则、修复、生成和治理任务无需改路由即可获得最新存活事实。
5. `test_task_timeline_contract.py` 固定 timeline 和单 task 查询可以恢复 heartbeat/lease 字段。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
PYTHONPYCACHEPREFIX=/tmp/paper-task-heartbeat-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/services/tasks.py backend/app/core/config.py
backend/scripts/setup_backend.sh --check
```

结果：8 项 task timeline 契约测试、20 项后端全量测试、语法检查和后端部署脚本均通过。

结果分析：当前实现先补可恢复的 heartbeat/lease 事实，不改变任务失败策略。真正的 worker 中断恢复仍需要独立 claim/requeue 机制，避免在 Web 线程模式下误判长时间 provider 调用。

### 2026-05-07 任务 lease claim 与中断恢复计划

本轮在后端任务服务层补 task lease 的执行控制语义：

1. 新增 claim 入口，queued/interrupted task 或 lease 已过期的 running task 才能被 worker 接管。
2. claim 成功后写入 `task_claimed` progress event，并刷新 `worker_id`、`heartbeat_at`、`lease_expires_at`。
3. 新增 lease 过期扫描，超过 `lease_expires_at` 但未到 deadline 的 running task 标记为 `interrupted`，追加 `task_lease_expired` 事件。
4. thread/inline backend 都复用 claim 入口，避免任务执行绕过 worker lease 事实。
5. 本轮仍不引入 RabbitMQ 或外部 broker；broker 后端继续保留接口占位。

### 2026-05-07 任务 lease claim 与中断恢复结果

已完成：

1. `app/services/tasks.py` 新增 `TaskLeaseClaimError`、`claim_task_lease()`、`recover_task_execution_state()` 和 `interrupt_expired_task_leases()`。
2. queued/interrupted task 可被 worker claim；running task 在 lease 未过期时拒绝二次 claim。
3. running task 超过 `lease_expires_at` 且未超过 deadline 时标记为 `interrupted`，写入 `TaskLeaseExpiredError`、`task_lease_expired` 和 `lease_enforced_by=worker_lease`。
4. 重新 claim 会清除 interrupted error，刷新 worker lease，并追加新的 `task_claimed` 事件。
5. `TaskExecutionBackend` 与 `ThreadTaskExecutionBackend` 都通过 claim 入口启动任务。
6. `test_task_timeline_contract.py` 新增 `test_task_lease_claim_interrupt_and_reclaim_are_recoverable`。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
```

结果：9 项 task timeline 契约测试通过。

结果分析：该实现补齐的是文件型 task 控制面的 claim/reclaim 事实，不改变结构解析、规则检查、修复 DSL、AI 建议或模板生成语义。由于当前 task action 仍是进程内 callable，lease interrupted 后只能表达“可恢复”，还不能跨进程自动重放 action；真正 worker 化需要后续补可序列化任务 payload 或 broker 消息。

### 2026-05-07 任务 dispatch payload 计划

本轮补 worker/broker 的持久化输入边界。当前 `submit_tracked_task` 已能创建 queued task、claim lease 和恢复 interrupted 状态，但 action 仍是进程内 callable；独立 worker 无法仅靠 task JSON 判断要执行哪个 Web 编排动作。

执行计划：

1. `submit_tracked_task` 为异步任务写入 `dispatch` 元数据，固定 `paper_web_task_dispatch.v1` schema。
2. 同步写入 `.data/task_messages/{task_id}.json` 文件消息，内容只包含 task id、kind、action、context、payload 和状态。
3. claim/complete/fail/interrupted 更新 task 和 message 的 dispatch 状态，形成可审计生命周期。
4. 默认 payload 来自已脱敏的 task context，后续具体路由可按需传入更窄的 action 参数。
5. 契约测试覆盖 message 文件、timeline 恢复、敏感字段缺失和 lease interrupted 状态。

### 2026-05-07 任务 dispatch payload 结果

已完成：

1. `TASK_MESSAGES_DIR` 新增为 `.data/task_messages`，用于保存文件型 broker-ready 消息。
2. `submit_tracked_task` 现在为 queued task 写入 `dispatch`，包括 schema、message id、kind、action、context、payload 和状态。
3. `create_task` 支持显式 dispatch，`run_tracked_task` 保留兼容入口但默认不生成跨进程消息。
4. task claim 写入 dispatch `claimed`，完成写入 `completed`，失败/timeout 写入 `failed`，lease 过期写入 `interrupted`。
5. `summarize_task()`、`accepted_task_payload()` 和 `include_result=true` 都能恢复 dispatch。
6. `_safe_dispatch_payload()` 过滤 token、key、prompt、response 和路径类字段，避免 task timeline 或 message 文件泄露敏感信息。
7. `test_task_timeline_contract.py` 固定提交任务的 message 文件、脱敏 payload、timeline 恢复和 lease interrupted message 状态。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
```

结果：10 项 task timeline 契约测试通过。

结果分析：后端现在有了独立 worker 可读取的任务消息边界，但 action registry 仍未实现，因此现有 inline/thread 执行仍依赖进程内 callable。下一步若继续 worker 化，应补 `action -> handler` registry、文件消息 claim 循环和周期 heartbeat。

### 2026-05-07 任务 action registry 计划

本轮补文件型 worker 执行前的分发契约。上一轮已经把 task dispatch message 持久化到 `.data/task_messages/{task_id}.json`，但 message 里的 `action` 还只是字符串，缺少后端统一注册和解析入口。

执行计划：

1. 在 `app/services/tasks.py` 增加轻量 action registry，记录 action 名称与可调用 handler。
2. dispatch 创建时标记 `handler_status`，让 task timeline、message 文件和 worker 调度都能看到 action 是否已注册。
3. 提供 `resolve_task_dispatch_handler()`，后续 worker 可通过 message 或 task dispatch 解析 handler；未注册 action 抛出明确错误，不隐式调用任意 Python 名称。
4. 当前 inline/thread backend 保持兼容 callable，不要求路由一次性重构。
5. 在 `backend/test/test_task_timeline_contract.py` 增加契约测试，覆盖注册、解析、未注册阻断和敏感字段脱敏。

### 2026-05-07 任务 action registry 结果

已完成：

1. `app/services/tasks.py` 新增 action registry API：注册、注销、列出、解析和执行 dispatch handler。
2. `paper_web_task_dispatch.v1` message 新增 `handler_status`，用于标记 action 是 `registered` 还是 `unregistered`。
3. `execute_task_dispatch(task_id)` 现在可以从 task message 文件读取 dispatch，并通过 registry 执行对应 handler。
4. 未注册 action 通过 `TaskActionNotRegisteredError` 明确失败，worker 后续不能按 action 字符串任意 import 或调用。
5. 新增 `test_task_dispatch_action_registry_resolves_registered_handlers`，固定 handler 解析、执行、注销阻断和敏感字段脱敏。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
```

结果：task timeline 契约测试 11 项通过。

结果分析：后端 worker 控制面现在具备 task JSON、message 文件、lease claim 和 action registry 四个基础事实。当前还没有独立进程的文件消息消费循环，inline/thread 后端仍保留 callable 兼容路径；下一步应实现 worker scan/claim/heartbeat 循环，并优先选择解析、规则检查、修复复跑这类长任务注册为可重放 handler。

### 2026-05-07 文件 worker tick 计划

本轮补文件型 worker 的单次扫描执行能力，目标是把已有 dispatch message、lease claim 和 action registry 连成可测试的控制面闭环：

1. `app/services/tasks.py` 提供 `run_task_worker_once()`，扫描 `.data/task_messages/*.json` 中 `queued` 与 `interrupted` 消息。
2. 每条消息对应的 task 必须先通过 `claim_task_lease()`，不能绕过 worker lease。
3. 执行只走已注册 action handler；未注册 action 明确失败，不动态 import，不解释业务语义。
4. handler 成功后写 task/result 和 message `completed`；异常后写 task/error 和 message `failed`。
5. 本轮不启动常驻进程、不引入 RabbitMQ，也不迁移具体解析/规则/修复路由；先用契约测试固定 worker tick 行为。

### 2026-05-07 文件 worker tick 结果

已完成：

1. `app/services/tasks.py` 新增 `run_task_worker_once(worker_id=..., limit=...)`，用于单次文件消息扫描。
2. worker tick 会先执行 `interrupt_expired_task_leases()`，再读取 `TASK_MESSAGES_DIR` 下 `queued`/`interrupted` message。
3. 每个候选 task 必须先被 `claim_task_lease()` 成功 claim；claim 不可用时记录 skipped，不执行 handler。
4. 成功 claim 后调用 `execute_task_dispatch()`，只执行 action registry 中已注册 handler。
5. handler 成功时写 completed task 和 completed message；handler 失败或 action 未注册时写 failed task 和 failed message。
6. 新增两个 task timeline 契约测试，固定 worker tick 的成功执行路径、未注册 action 失败路径、worker id 和 message 脱敏。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
```

结果：13 项 task timeline 契约测试通过。

结果分析：文件 worker 控制面现在有了最小的 pull-and-execute 单步能力。当前还没有常驻循环、周期 heartbeat 或业务 action 注册表，因此生产执行仍继续使用现有 inline/thread 路径；后续 worker 化应先把 `run_task_worker_once()` 包装成可停止的 loop，再逐步迁移解析、规则检查、修复复跑和生成复查。

### 2026-05-07 文件 worker loop 计划

本轮在后端任务服务层补文件型 worker 的可停止循环。目标是让未来独立 worker 进程可以复用同一套 message -> claim -> registry handler -> complete/fail 控制面，而不是在进程外重写调度逻辑。

执行计划：

1. `app/services/tasks.py` 新增 `run_task_worker_loop()`，循环调用 `run_task_worker_once()`。
2. loop 参数包含 `worker_id`、`limit_per_tick`、`idle_sleep_seconds`、`max_ticks` 和 `stop_event`。
3. 返回汇总包含 tick 数、processed/failed/skipped/interrupted 计数和最后几轮 tick 结果。
4. 空闲轮次只 sleep，不创建任务、不改写业务 session；停止由 `max_ticks` 或 `stop_event` 控制。
5. 在 `backend/test/test_task_timeline_contract.py` 增加契约测试，覆盖多轮处理、空闲退出和失败统计。

### 2026-05-07 文件 worker loop 结果

已完成：

1. `app/services/tasks.py` 新增 `run_task_worker_loop()`。
2. loop 每轮调用 `run_task_worker_once()`，继续沿用 message 扫描、lease claim、action registry、complete/fail 写回路径。
3. loop 支持 `worker_id`、`limit_per_tick`、`idle_sleep_seconds`、`max_ticks`、`stop_event` 和 `keep_last_ticks`。
4. 未提供 `max_ticks` 或 `stop_event` 时抛出 `ValueError`，避免测试或后台入口误触发无限循环。
5. 返回汇总包含 `tick_count`、`idle_ticks`、`processed_count`、`failed_count`、`skipped_count`、`interrupted_count`、`stop_reason` 和 `last_ticks`。
6. 新增 `test_file_worker_loop_runs_multiple_ticks_and_summarizes_counts`，固定多轮执行、空闲轮次和 worker id。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
PYTHONPYCACHEPREFIX=/tmp/paper-worker-loop-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/services/tasks.py
backend/scripts/setup_backend.sh --check
```

结果：task timeline 契约测试 14 项通过；后端全量测试 26 项通过；`tasks.py` 语法检查通过；后端部署脚本 check-only 通过，engine contract ok。

结果分析：文件 worker 控制面现在从单次 tick 扩展为可停止 loop，已可作为后续后台进程、CLI 或管理命令的执行内核。它仍未迁移任何具体业务 action；解析、规则检查、修复复跑和生成复查需要在明确 payload 与幂等边界后逐个接入。

### 2026-05-07 文件 worker 启动入口计划

目标：为已有 `run_task_worker_loop()` 增加后端脚本入口，让文件型 worker 可以由开发命令或进程管理器启动，同时继续把所有执行限制在 action registry 中。

实施点：

1. 新增 `backend/scripts/run_task_worker.py`。
2. 支持 `--once`、`--max-ticks` 和 `--forever` 三种运行方式；`--forever` 使用 stop event 响应 SIGINT/SIGTERM。
3. 支持 `--worker-id`、`--limit`、`--idle-sleep`、`--keep-last-ticks` 和 `--json`。
4. 输出 loop/tick 汇总，不输出 share token、prompt、密钥或本地 artifact 路径。
5. 新增 `backend/test` 覆盖脚本参数解析和 loop 调用边界。

### 2026-05-07 文件 worker 启动入口结果

已完成：

1. `backend/scripts/run_task_worker.py` 作为薄 CLI 入口，启动时把 `backend` 加入 `sys.path` 后调用 `app.services.tasks.run_task_worker_loop()`。
2. 默认无参数等价于 `--once`，即 `max_ticks=1`；`--forever` 使用 `threading.Event` 并安装 SIGINT/SIGTERM handler。
3. `--forever` 与 `--max-ticks` 互斥，`--limit`、`--keep-last-ticks` 等参数做最小边界校验。
4. `--json` 输出完整 loop 汇总，普通模式输出一行 processed/failed/skipped 摘要。
5. `backend/test/test_task_worker_script.py` 使用 mock 固定 CLI 到 loop 的参数映射，不依赖真实 worker message。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_worker_script.py backend/test/test_task_timeline_contract.py
PYTHONPATH=backend conda run -n base python backend/scripts/run_task_worker.py --once --json
```

结果：17 项聚焦测试通过；脚本 smoke 返回 `tick_count=1`、`idle_ticks=1`、`processed_count=0`。

结果分析：worker 入口现在可被开发命令或后续进程管理配置直接调用，但业务 action 仍未迁移。后续接入具体长任务时，应先定义每个 action 的可序列化 payload、session 写回策略、重复执行幂等性和失败恢复策略。

### 2026-05-07 AI 规则就绪审计 worker action 计划

本轮为第一个真实业务 action 建立 worker 化样板。`audit_ai_rule_readiness` 属于全局规则库治理任务，输出规则/AI 判定门禁摘要，不依赖 session、DOCX 或用户上传内容，因此适合先接入 action registry 和文件 worker。

执行计划：

1. 在 `app/api/rules.py` 将 AI 规则就绪审计抽成 handler 函数，endpoint 与 worker 共用。
2. 模块加载时注册 `audit_ai_rule_readiness` handler，避免 worker 根据字符串动态导入。
3. endpoint 创建 task 时写入显式 dispatch payload，payload 只包含 `scope=global` 与 `artifact=format-rule-definition`。
4. worker 执行时继续写入 `ai_rule_readiness_inputs_ready -> ... -> ai_rule_readiness_ready` 阶段事件。
5. 扩展 `test_task_timeline_contract.py`，覆盖注册状态、文件 worker 执行、result 恢复和敏感字段缺失。

### 2026-05-07 AI 规则就绪审计 worker action 结果

已完成：

1. `app/api/rules.py` 把 AI 规则就绪审计抽成 `_run_ai_rule_readiness_audit(task_id)`。
2. `handle_ai_rule_readiness_dispatch(dispatch, task_id)` 注册为 `audit_ai_rule_readiness` action handler。
3. GET `/api/rules/ai-readiness` 继续同步返回审计结果，同时 task dispatch 显式声明 action 与脱敏 payload。
4. worker action 执行路径沿用同一组 `progress_events`，不会产生与 API 路径不一致的阶段命名。
5. 新增 `test_ai_rule_readiness_worker_action_is_registered_and_replayable`，固定 message `handler_status=registered`、worker id、result、阶段事件和敏感字段缺失。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
```

结果：task timeline 契约测试 15 项通过。

结果分析：后端现在有第一条可由文件 worker 重放的业务 action。该 action 不涉及 session 状态变更，因此主要验证 registry、message、claim 和 result 写回闭环；下一步迁移 `run_rules` 或修复复跑时，需要额外处理 session 幂等更新、token 边界和失败恢复。

### 2026-05-07 worker action smoke 计划

本轮为文件 worker 的第一条真实业务 action 补可执行 smoke。目标是让开发者和后续 CI 能直接验证 `.data/task_messages` 路径，而不是只依赖单元测试里的 mock worker。

执行计划：

1. 新增 `scripts/smoke_task_worker_action.py`，创建 `audit_ai_rule_readiness` queued task 和 dispatch message。
2. smoke 通过 `run_task_worker_once()` 执行文件 worker，验证 message -> claim -> handler -> completed 的完整路径。
3. 验证 `progress_events` 包含 AI 规则就绪审计阶段，result 可恢复，message 状态为 `completed`。
4. 验证 dispatch/message 不包含 token、prompt、密钥和本地 artifact 路径。
5. 新增 `backend/test` 测试覆盖 smoke 断言与清理行为；本轮不改前端、不改引擎语义。

### 2026-05-07 worker action smoke 结果

已完成：

1. `scripts/smoke_task_worker_action.py` 新增为文件 worker action smoke 入口。
2. smoke 创建 `audit_ai_rule_readiness` queued task，写入 `paper_web_task_dispatch.v1` message，然后调用 `run_task_worker_once()`。
3. smoke 校验 task/message 均完成、worker id 写入 execution、result 摘要可恢复、阶段事件完整。
4. smoke 在 queued message 和 completed dispatch/message 两个时点检查脱敏，防止 token、prompt、密钥或本地 artifact 路径进入 worker message。
5. `test/test_task_worker_action_smoke.py` 固定脚本行为；测试使用 mocked `formatter_service.audit_ai_rule_readiness`，不依赖真实规则库审计耗时。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_worker_action_smoke.py backend/test/test_task_worker_script.py backend/test/test_task_timeline_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_task_worker_action.py --json
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
```

结果：新增 smoke 真实执行通过，`processed_count=1`、`failed_count=0`、`rule_count=102`；后端全量测试 31 项通过。

结果分析：该 smoke 让 worker action registry 的第一条业务 action 从“单测可重放”升级为“脚本可验证”。它仍然是全局只读审计任务，不涉及 session 状态写回；迁移 `run_rules` 前还需要补 session payload、重复执行幂等性和失败后恢复策略。

### 2026-05-07 规则检查 worker action 计划

本轮把 `run_rules` 迁移为第一条 session 绑定 worker action。后端仍只负责编排，规则检查语义继续由 `formatter_service.run_rules()` 和 `paper-formater` 规则库提供。

执行计划：

1. 新增 `RUN_RULES_ACTION` 与共享 handler，API submit 和 worker dispatch 走同一套函数。
2. 规则检查执行前从 session 读取 `artifacts_dir`、结构修正覆盖和默认 AI options，不从 dispatch 读取路径。
3. 使用 `session_task_lock(session_id, "rules-runtime")` 包住运行和写回，避免重复 worker 同时写同一 session。
4. dispatch payload 仅保留 `session_id`，并继续由 task 服务层脱敏 token、prompt、key 和路径字段。
5. 增加后端契约测试，固定 worker claim 后能完成规则检查、保存 session.rules、恢复 result，并在异常时落为 `rules_failed`。

### 2026-05-07 规则检查 worker action 结果

已完成：

1. `RUN_RULES_ACTION = "run_rules"` 已注册为文件 worker action。
2. `_run_rules_for_session()` 成为 API 与 worker 的共享执行体，规则检查仍通过 `formatter_service.run_rules()` 完成。
3. 执行体从 session 读取 `artifacts_dir` 和结构修正覆盖，不信任 dispatch 中的路径字段。
4. API 提交显式 dispatch payload，只包含 `session_id`；task 服务层继续移除 token、prompt、key 和路径字段。
5. 新增两个后端契约测试：成功路径固定 session.rules/result/progress_events，失败路径固定 task failed 与 session `rules_failed`。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
```

结果：task timeline 契约测试 17 项通过；后端全量测试 33 项通过。

结果分析：后端 worker action 现在覆盖了一个真实 session 写回任务。当前仍未把解析、修复复跑和生成复查迁移到 worker；后续迁移时应复用本轮的 pattern：API 负责鉴权和提交，worker 只执行已注册 handler，handler 在 session lock 内幂等写回。

### 2026-05-07 解析 worker action 计划

目标：把 `parse_document` 迁移成可由文件 worker 重放的 session 绑定 action，同时保持结构解析语义仍由 `paper-formater` 的 `PaperFormatterService.parse_document()` 提供。

实施点：

1. 新增共享解析执行函数，初次解析和 resume 复用同一套 session 写回、progress callback 和失败恢复。
2. 注册 `parse_document` dispatch handler，payload 仅包含 `session_id` 和 `resume`。
3. API 入口继续校验 document/session token；worker 不携带 token，只执行已由 API 创建的 task。
4. 解析运行期间持有 `parse-runtime` lock，避免重复 worker 同时写同一 session。
5. 后端测试覆盖 worker action 注册、真实文件 message 路径、进度事件、session 保存和脱敏边界。

### 2026-05-07 解析 worker action 结果

已完成：

1. `app/services/parse_tasks.py` 新增 `PARSE_DOCUMENT_ACTION`、`run_parse_for_session()` 和 `handle_parse_document_dispatch()`。
2. 初次解析和 resume 入口都改为提交显式 `parse_document` dispatch，API 继续只负责 token 校验和 task 创建。
3. worker handler 从 session 读取 `document_id`、`artifacts_dir` 和 student，不信任 dispatch 中的路径字段。
4. 解析成功保存 `session.parse`、`artifacts_dir`、student 和 status；异常时保存 `parse_timeout` 或 `parse_failed`。
5. 新增 `test_parse_document_worker_action_writes_session_and_sanitizes_dispatch`，固定 message 脱敏、worker claim、阶段事件和 session 写回。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：解析契约测试 6 项通过；后端全量测试 34 项通过；部署脚本 check-only 通过。

结果分析：解析任务现在和 `run_rules` 一样可以由文件 worker 重放并写 session。worker dispatch 仍不携带 token、DOCX 路径、artifact 路径或 prompt；权限边界留在 API 入口和任务查询接口。

### 2026-05-07 修复复跑 worker action 计划

目标：把 `apply_preview_fixes_and_rerun` 迁移成可由文件 worker 重放的 session 绑定 action，同时保持修复 DSL、生成和生成稿规则对比仍由 `paper-formater` 提供。

实施点：

1. 新增 `APPLY_PREVIEW_AND_RERUN_ACTION` 与共享执行函数，API submit 和 worker dispatch 共用。
2. API 保存本次 `approved_preview_ids`、`approve_all_preview_ready` 和生成选项到 session，dispatch payload 仅保存 `session_id`。
3. 共享执行函数使用 `session_task_lock(session_id, "fix-rerun-runtime")`，从 session 读取 `fix_preview`、`artifacts_dir` 和结构修正覆盖。
4. 继续写入现有 `fix_apply_preview_*`、`fix_generate_document_*`、`fix_validate_document_*` 和 `fix_compare_generated_rules_*` 阶段事件。
5. 测试覆盖 worker 文件 message 路径、session 写回、失败状态和 dispatch 脱敏。

### 2026-05-07 修复复跑 worker action 结果

已完成：

1. `APPLY_PREVIEW_AND_RERUN_ACTION = "apply_preview_fixes_and_rerun"` 已注册为文件 worker action。
2. `_apply_preview_fixes_and_rerun_for_session()` 成为 API 与 worker 的共享执行体，继续调用 `formatter_service.apply_fix_plan()`、`generate_document()`、`validate_document()` 和 `compare_generated_rules()`。
3. endpoint 保存 `fix_rerun_request` 到 session，dispatch payload 只包含 `session_id`。
4. 执行体从 session 读取 `fix_preview`、`artifacts_dir`、结构修正覆盖和复跑请求，不信任 dispatch 中的路径字段。
5. 新增成功与失败 worker action 契约，固定 post-check plan 恢复、阶段事件、worker id、session 状态和脱敏边界。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-fix-rerun-worker-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/api/fixes.py backend/test/test_task_timeline_contract.py
```

结果：task timeline 契约测试 19 项通过；语法检查通过。

结果分析：修复复跑已经从 endpoint 内部闭包迁移为可重放 action。API 仍是唯一鉴权入口；worker message 只表示“执行已授权 session 的复跑任务”，不携带 token、prompt、密钥或 artifact 路径。

### 2026-05-07 生成与生成稿复查 worker action 计划

目标：把 `generate_document` 与 `review_generated_document` 迁移成可由文件 worker 重放的 session 绑定 action，同时保持模板生成、DOCX 校验和生成稿规则对比仍由 `paper-formater` 提供。

实施点：

1. 新增 `GENERATE_DOCUMENT_ACTION` 与 `REVIEW_GENERATED_DOCUMENT_ACTION`，并注册到 task action registry。
2. 将生成执行体抽成共享函数，API 只负责鉴权、保存生成请求和提交 task。
3. 生成请求保存到 session，dispatch payload 只包含 `session_id`，不保存 template 路径、token、prompt、密钥或 artifact 路径。
4. 生成稿复查使用独立共享 handler，在 session lock 内执行 validate 和 compare，并写入失败状态。
5. 扩展 `backend/test/test_task_timeline_contract.py`，固定 worker claim、result 恢复、阶段事件和脱敏边界。

### 2026-05-07 生成与生成稿复查 worker action 结果

已完成：

1. `GENERATE_DOCUMENT_ACTION = "generate_document"` 和 `REVIEW_GENERATED_DOCUMENT_ACTION = "review_generated_document"` 已注册为文件 worker action。
2. `_generate_document_for_session()` 成为 API 与 worker 的共享执行体，继续调用 `formatter_service.generate_document()` 并保留原有阶段事件。
3. endpoint 将生成请求保存到 `session["generation_request"]`，worker 从 session 读取请求，不从 dispatch 读取 template 或 artifact 路径。
4. `_submit_generated_review_task()` 为生成稿复查 task 写入显式 dispatch，payload 只包含 `session_id`。
5. 生成稿复查执行体增加 session lock，成功写回 `validation` 和 `generated_rule_comparison`，失败写回 `generated_review_failed`。
6. 新增两条契约测试：生成 worker 成功路径验证 session 写回和 review task dispatch；复查 worker 失败路径验证 task failed 与 session 状态。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-generate-worker-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/api/sessions.py backend/test/test_task_timeline_contract.py
```

结果：task timeline 契约测试 21 项通过；语法检查通过。

结果分析：生成与生成稿复查现在和解析、规则检查、修复复跑一样可以通过文件 worker 重放。API 仍是唯一鉴权入口；worker message 只承载已授权 session id，不携带 token、prompt、密钥或路径字段。

### 2026-05-07 用户标记候选 worker action 计划

本轮聚焦用户主动标记治理的前半段：创建候选与审核候选。目标是让这两类会写 session 的任务具备与解析、规则检查、修复复跑、生成一致的文件 worker 重放能力。

实施点：

1. 在 `app/api/user_marks.py` 注册 `CREATE_USER_MARK_ACTION` 和 `REVIEW_USER_MARK_CANDIDATE_ACTION`。
2. 将创建候选和审核候选的执行体抽成共享函数，API submit 与 worker dispatch 共用。
3. API 保存轻量请求到 session；worker payload 只保存 `session_id`，不保存 token、prompt、密钥、路径或候选产物地址。
4. 共享函数使用 `session_task_lock` 串行写 `user_mark_candidates`，失败时写入可恢复的失败状态。
5. 扩展 `backend/test/test_user_mark_governance_contract.py`，固定 worker action、阶段事件、dispatch 脱敏和 session 恢复。

### 2026-05-07 用户标记候选 worker action 结果

已完成：

1. `CREATE_USER_MARK_ACTION = "create_user_mark"` 和 `REVIEW_USER_MARK_CANDIDATE_ACTION = "review_user_mark_candidate"` 已注册为文件 worker action。
2. 创建候选和审核候选 endpoint 现在只负责鉴权、保存请求快照和提交 task；执行体由 API 与 worker 共享。
3. worker dispatch payload 只包含 `session_id`，dispatch context/payload 会过滤 share token、prompt、密钥、artifact 路径和候选产物路径。
4. `_run_create_user_mark_for_session()` 和 `_run_review_user_mark_candidate_for_session()` 从 session 读取请求快照，调用 `formatter_service`，成功写回 `user_mark_candidates`。
5. 创建失败写回 `user_mark_candidate_failed`，审核失败写回 `user_mark_review_failed`。
6. `test_user_mark_governance_contract.py` 覆盖 HTTP accepted payload、文件 worker 成功路径、dispatch 脱敏、阶段事件和失败恢复。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_user_mark_governance_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-user-mark-worker-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/api/user_marks.py backend/test/test_user_mark_governance_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
```

结果：用户标记治理聚焦测试 3 项通过；后端全量测试 40 项通过；语法检查通过。

结果分析：用户标记候选创建/审核已经从 endpoint 闭包迁移为可重放 action。权限仍在 API 入口；worker message 只代表“执行已授权 session 的候选治理任务”，不携带 token、prompt、密钥或路径。

### 2026-05-07 用户标记治理后半段 worker action 计划

本轮继续迁移用户标记治理链路剩余阶段：`export_user_mark_candidate_drafts`、`replay_user_mark_candidate_drafts`、`preview_user_mark_candidate_patches`、`export_user_mark_patch_review_package`、`plan_user_mark_patch_promotion`、`build_user_mark_patch_merge_package` 和 `gate_user_mark_merge_acceptance`。

实施点：

1. 新增 7 个 action 常量和 registry handler，文件 worker 可以 claim/replay 每个治理阶段。
2. endpoint 只做鉴权、保存请求快照、提交 task；执行逻辑由 API 和 worker 共用。
3. worker dispatch payload 只包含 `session_id`，不保存 token、prompt、密钥、artifact 路径、drafts/replay/preview/package/plan/merge 路径。
4. 共享 handler 从 session 读取 request snapshot 与上游产物路径，在 `session_task_lock` 内串行写回结果。
5. 扩展 `backend/test/test_user_mark_governance_contract.py`，固定成功链路、失败恢复和 dispatch 脱敏。

### 2026-05-07 用户标记治理后半段 worker action 结果

已完成：

1. `user_marks.py` 新增并注册 7 个 action：草案导出、草案回放、patch 预览、审阅包、晋级计划、合并包和验收门。
2. 这些 endpoint 统一保存 request snapshot 到 session，再通过 `submit_tracked_task()` 写入显式 dispatch。
3. 文件 worker dispatch payload 只保留 `session_id`；task 服务继续脱敏 token、prompt、key 和所有路径字段。
4. 每个共享 handler 都在独立 `session_task_lock` 内读取 session 上游产物并写回 `user_mark_*` 结果，异常时写入对应失败状态。
5. `test_user_mark_governance_contract.py` 覆盖后半段 worker action 注册、文件 worker 执行、result 恢复、阶段事件和 dispatch 脱敏。
6. `smoke_user_mark_governance.py` 适配 accepted task 响应，从 `/api/tasks/{task_id}` 恢复真实治理结果。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_user_mark_governance_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-user-mark-governance-worker-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/api/user_marks.py backend/test/test_user_mark_governance_contract.py backend/scripts/smoke_user_mark_governance.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：用户标记治理聚焦测试 4 项通过；后端全量测试 41 项通过；部署脚本 check-only 通过，engine contract ok。

结果分析：用户标记治理剩余阶段已经从路由闭包迁移为可重放 action。worker 不携带路径或密钥，只代表“对已授权 session 执行指定治理阶段”；具体候选、草案、patch 和验收语义仍由 `formatter_service` 进入 `paper-formater`。

### 2026-05-07 文件 worker 后端 smoke 计划

目标：让 FastAPI 入口支持显式文件 worker 后端，真实 HTTP smoke 可以验证用户主动标记治理链路在“API 排队 -> worker claim -> result 恢复”的路径下可用。

实施点：

1. 在 task service 中新增 file backend，`submit_tracked_task()` 只创建 queued task 和 dispatch message。
2. 保持现有 inline/thread 行为不变；`broker/rabbitmq` 继续作为未来外部队列保留。
3. `smoke_user_mark_governance.py` 新增 file backend 选项，等待任务时调用 `run_task_worker_once()`，并验证 worker id 出现在 task execution。
4. 后端契约测试覆盖 file backend 只排队、worker 执行、result 恢复、阶段事件和 dispatch 脱敏。
5. 验证顺序为聚焦后端测试、用户标记治理 smoke、全量后端测试和 `backend/scripts/setup_backend.sh --check`。

### 2026-05-07 文件 worker 后端 smoke 结果

已完成：

1. `app/services/tasks.py` 新增 `FileTaskExecutionBackend`，`PAPER_WEB_TASK_BACKEND=file` 时 `submit_tracked_task()` 只排队并写 dispatch message。
2. 现有 inline/thread 行为保持不变；`broker/rabbitmq` 仍保留为未来外部队列占位。
3. `smoke_user_mark_governance.py` 新增 `--task-backend file` 和 `--worker-id`，轮询 task 时通过 `run_task_worker_once()` 消费 queued message。
4. smoke 现在会从 accepted task payload 恢复真实 result，覆盖解析、规则检查、用户标记候选、审核、草案/patch/晋级/合并/验收门。
5. `backend/test/test_task_timeline_contract.py` 新增 file backend 契约测试，固定只排队、worker id、result 恢复、message 状态和 dispatch 脱敏。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py backend/test/test_user_mark_governance_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-file-worker-smoke-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/services/tasks.py backend/scripts/smoke_user_mark_governance.py backend/test/test_task_timeline_contract.py
PYTHONPATH=backend PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_user_mark_governance.py --task-backend file --timeout 300 --poll 0.05
```

结果：聚焦后端测试 26 项通过；语法检查通过；真实用户标记治理 smoke 在 file backend 下通过。样本为 `../paper-formater/广州科技职业技术大学.docx`，规则报告 issue 数 19，选中 `cover_major_class.value.non_empty`，治理链路恢复 9 类 task，最终 acceptance gate 为 `blocked`。

二次分析：这次补的是 Web 控制面能力，不改变规则候选、修复候选或验收门语义。file backend 让本地单进程 TestClient 也能覆盖“API 排队 -> 文件 worker claim -> task result 恢复”的路径，后续可用同一模式验证修复复跑、生成复查和 AI 审计类长任务。

### 2026-05-07 完整流程 file backend smoke 计划

目标：让 `backend/scripts/smoke_full_workflow.py` 支持 `PAPER_WEB_TASK_BACKEND=file`，并补齐完整流程中仍未注册的验证任务 action。

实施点：

1. 为 `validate_document` 增加显式 action、dispatch handler 和共享执行函数。
2. `smoke_full_workflow.py` 增加 `--task-backend`、`--worker-id` 参数，并在等待 task 时调用 `run_task_worker_once()`。
3. file backend 下完成的 task 必须带预期 `worker_id`，否则 smoke 失败。
4. 继续只在 dispatch payload 中保存 session id，避免 token、prompt、密钥、template 路径或 artifacts 路径进入 message。
5. 增加测试固定 smoke helper 的 file backend 行为，再运行真实 file backend full workflow smoke。

### 2026-05-07 完整流程 file backend smoke 结果

已完成：

1. 新增 `VALIDATE_DOCUMENT_ACTION = "validate_document"`，并注册 `handle_validate_document_dispatch()`。
2. `validate_document` endpoint 现在只负责鉴权、设置 queued 状态和提交显式 dispatch；共享执行函数 `_validate_document_for_session()` 负责 session lock、阶段事件、验证调用和失败恢复。
3. `smoke_full_workflow.py` 增加 `--task-backend`、`--worker-id`，file backend 轮询 task 时调用 `run_task_worker_once(worker_id=..., limit=1)`。
4. file backend 下 smoke 要求 completed task 带预期 `execution.worker_id`。
5. 新增 `backend/test/test_full_workflow_smoke_script.py`，并在 task timeline 契约中覆盖 `validate_document` worker action 脱敏和 session 写回。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_full_workflow_smoke_script.py backend/test/test_task_timeline_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-full-file-smoke-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/api/sessions.py backend/scripts/smoke_full_workflow.py backend/test/test_task_timeline_contract.py
PYTHONPATH=backend PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_full_workflow.py --task-backend file --timeout 300 --poll 0.05
```

结果：聚焦测试 25 项通过；语法检查通过；真实 full workflow file backend smoke 通过，生成稿可预览并下载。

二次分析：`validate_document` 现在和解析、规则检查、修复复跑、生成/复查保持同一 worker action 模型。完整流程 smoke 可验证 API 排队、文件 worker claim、result 恢复和最终下载，不需要把任何 engine 语义搬到 Web 后端。

### 2026-05-07 规则检查 worker lease 修复结果

用户反馈：论文结构解析后运行规则时报错 `task worker lease expired before completion; another worker may claim it`。定位结果：file worker claim 任务时默认 lease 为 120 秒，而规则检查可能超过 120 秒；任务自身 timeout 为 600 秒，前端轮询或 worker 扫描会在 timeout 前把仍在执行的规则检查误标为 `interrupted`。

已完成：

1. `app/services/tasks.py` 新增统一的 `_task_lease_seconds()`，worker lease 至少覆盖任务 `timeout_seconds`。
2. `create_task()` 与 `_touch_execution_heartbeat()` 共用该计算，避免长规则检查在默认 120 秒 lease 下误中断。
3. 保留真正的任务超时边界，仍由 `TASK_TIMEOUT_SECONDS` 和 `worker_deadline` 控制。
4. `backend/test/test_task_timeline_contract.py` 新增长规则检查契约，确保 `timeout=600`、`heartbeat lease=120` 时 claim 后 lease 至少为 600。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-task-lease-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/services/tasks.py backend/test/test_task_timeline_contract.py
backend/scripts/setup_backend.sh --check
```

结果：task timeline 契约测试 24 项通过；语法检查通过；部署脚本 check-only 通过，engine contract ok。

二次分析：该错误属于 Web task 控制面的租约策略问题，不是规则检查引擎失败。长任务恢复仍由 timeout 负责；lease 不再早于 timeout 抢先打断正在运行的规则检查。

### 2026-05-07 解析与规则检查任务编排结果

用户要求：论文解析与规则检查必须是两个独立任务；每个任务可配置运行超时；解析完成后自动发起规则检查；用户也可手工发起规则检查；但同一 session/artifacts 工作目录下，规则检查不能与再次解析并发执行。

已完成：

1. 新增 `PAPER_WEB_PARSE_TASK_TIMEOUT_SECONDS` 与 `PAPER_WEB_RULES_TASK_TIMEOUT_SECONDS`，分别配置解析任务和规则检查任务 timeout，默认继承 `PAPER_WEB_TASK_TIMEOUT_SECONDS`。
2. `submit_tracked_task()` / `create_task()` 支持传入 task 级 timeout，任务 execution 中会记录各自 `timeout_seconds`。
3. 解析成功并确认 `content-map.json`、`chapter-map.json` 已落盘后，后端自动提交独立的 `run_rules` task，触发来源记录为 `auto_after_parse`。
4. 前端不再在解析完成后主动调用 `/rules/run`；解析完成后只刷新结构、刷新 task history 并进入论文检查页，由后端自动规则任务接续。
5. 解析 runtime 与规则 runtime 共用 `parse-rules-runtime` session lock，避免同一 session/artifacts 目录并发写。
6. 手工运行规则时，如果发现当前 session 仍有 active `parse_document` task，会返回该解析任务并标记 `blocked_by=parse_document`，不再提交并发规则任务。
7. 恢复解析时，如果当前 session 有 active `run_rules` task，则返回 409，要求等待规则检查结束后再解析。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py backend/test/test_task_timeline_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-parse-rules-task-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/core/config.py backend/app/services/tasks.py backend/app/services/parse_tasks.py backend/app/api/documents.py backend/app/api/sessions.py backend/app/api/rules.py backend/test/test_parse_progress_contract.py backend/test/test_task_timeline_contract.py
cd frontend && npm run smoke:workflow && npm run smoke:mobile-layout && npm run build
cd .. && backend/scripts/setup_backend.sh --check
```

### 2026-05-07 session 工作目录任务互斥结果

用户进一步要求：解析、规则检查、内容修复、论文生成这些同一 session 工作目录下的独立任务都必须互斥，不能并发写同一 artifacts 目录。

已完成：

1. 在 `app/services/tasks.py` 定义 `SESSION_WORKSPACE_RUNTIME_LOCK = "session-workspace-runtime"` 和工作目录任务集合：`parse_document`、`run_rules`、`apply_preview_fixes_and_rerun`、`generate_document`、`review_generated_document`、`validate_document`。
2. 新增 `find_active_workspace_task()` 和 `blocked_by_active_workspace_task_payload()`，提交入口可统一返回当前阻塞任务与 `blocked_by`。
3. 解析、规则检查、内容修复、生成、生成后复查、验证全部改用同一把 `session-workspace-runtime` runtime lock。
4. 手工规则检查、内容修复、论文生成、生成后复查、验证入口都会先检查同一 session 下的 active 工作目录任务；若有其他任务正在运行/排队/可恢复，则返回该任务，不提交并发任务。
5. 论文生成自动提交生成后复查时，先释放生成 runtime lock，再提交复查任务，避免 inline/thread 后端自锁。
6. 新增契约测试：active `run_rules` 会阻止内容修复和论文生成，返回同一个 active task 且 `blocked_by=run_rules`。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py backend/test/test_task_timeline_contract.py backend/test/test_repo_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-workspace-lock-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/services/tasks.py backend/app/services/parse_tasks.py backend/app/api/rules.py backend/app/api/sessions.py backend/app/api/fixes.py backend/test/test_task_timeline_contract.py backend/test/test_parse_progress_contract.py
backend/scripts/setup_backend.sh --check
```

### 2026-05-07 规则测试样例集接口结果

已完成：

1. 新增 `GET /api/rules/test-datasets`，通过 `PaperFormatterService` 读取规则测试样例目录。
2. 新增 `POST /api/rules/test`，使用 `{ rule, dataset_id }` 在固定样例集上运行单条规则。
3. 保留 `POST /api/sessions/{session_id}/rules/test`，用于当前检查报告解析数据测试；两个入口共用引擎单规则测试能力。
4. 后端只校验请求形状、选择样例 ID 和传递 AI options，不解释规则语义、不写规则库。
5. `backend/test/test_rule_catalog_editor.py` 覆盖样例集目录和固定样例单规则测试。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_rule_catalog_editor.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：规则管理接口测试 3 项通过；后端全量测试 52 项通过；部署脚本 check-only 通过，engine contract ok。

二次分析：规则测试入口拆成“固定样例集”和“当前 session”后，新增规则可以先做稳定回归，再用真实论文验证命中效果。FastAPI 仍只是引擎能力的控制面。

### 2026-05-07 结构 AI 复核正文分段持久化结果

已完成：

1. 单点结构复核的段落级发现由 `paper-formater` 产出，FastAPI 不解释正文语义。
2. `POST /api/sessions/{session_id}/structure/ai-review` 继续持久化完整 `suggestion`，其中包含新增 `content_segment_findings`。
3. 后端测试补充断言，确认分段级发现能写入 `session.structure_ai_reviews`，刷新后可恢复。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
backend/scripts/setup_backend.sh --check
```

结果：parse/structure contract 测试 7 项通过；部署脚本 check-only 通过，engine contract ok。

二次分析：后端职责仍是保存和恢复 AI 复核产物。正文分段、语义审查和输出 schema 由引擎定义，前端只读展示。

### 2026-05-07 结构 AI 复核 unsupported target 兜底结果

用户现场触发 `front_matter` 单条 AI 复核，后端原先让 `paper-formater` 的 unsupported target `ValueError` 冒泡为 500。

已完成：

1. `POST /api/sessions/{session_id}/structure/ai-review` 捕获引擎 `ValueError` 并返回 400。
2. 400 响应保留引擎错误信息，便于前端或调用方知道具体不支持的 `target_type`。
3. 新增后端契约测试，确认 unsupported target 不写入 `structure_ai_reviews`，session 仍保持原状态。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
backend/scripts/setup_backend.sh --check
```

二次分析：FastAPI 仍不解释结构语义，只把引擎拒绝转换为 HTTP 层可读错误；具体支持类型继续由 `paper-formater` 定义。

### 2026-05-07 修复队列缺失空态结果

用户访问 `GET /api/sessions/{session_id}/fixes` 命中 `artifact not found: approved-content-fixes.json`。该 artifact 是内容修复审批队列，只有运行 `fixes/propose` 或 AI 修复建议后才应存在。

已完成：

1. `GET /api/sessions/{session_id}/fixes` 检测审批队列路径是否存在。
2. 文件不存在时返回 `approval_queue_missing` 空队列，而不是调用 `read_json()` 抛 404。
3. 空队列保持与真实队列相同的计数字段和 `items` 字段，前端可直接读取。
4. 接口不写 session，不把未生成状态持久化为真实 `fix_queue`。
5. `backend/test/test_fixes_contract.py` 覆盖未生成队列的 session 返回 200。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_fixes_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：缺失修复队列是正常流程空态，应由 API 表达为可恢复状态；真正的 artifact 404 仍留给已经声明存在但读取失败的其它产物。

### 2026-05-07 AI 单条复核接口诊断结果

用户给出 `GET /api/sessions/{session_id}/structure/ai-review` 排查 AI 复核问题。线上验证显示 GET 返回 405，POST 空 body 返回 422，合法 target 可完成但耗时约 47 秒，task 阶段信息不足。

已完成：

1. 增加 `GET /api/sessions/{session_id}/structure/ai-review` 诊断入口，返回必须使用 POST、示例 target 和支持类型。
2. `StructureAiReviewRequest.target` 改为默认空对象，由路由层统一校验并返回 400 可读错误。
3. 路由提前校验 `target.source` 和 `target.path`，避免无效请求创建 task。
4. `review_structure_item` action 接收 `task_id`，在 provider 前后写入安全阶段事实。
5. `backend/test/test_parse_progress_contract.py` 增加 GET/空 body/非法 source/阶段事件覆盖。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：FastAPI 仍不解释论文结构语义；这里只做 HTTP 诊断、请求形状校验和任务观测。具体复核内容继续由 `paper-formater` 决定。

### 2026-05-07 结构 AI 复核职责收敛结果

用户明确结构解析里的 AI 复核应复核段落结构划分、标题层级、图标题、表标题和对象归属，不应检查正文内容问题。

已完成：

1. 后端继续只透传并持久化 `paper-formater` 的结构复核结果，不解释语义。
2. 后端测试样例从“称谓错配”改为 `list_level_error` 这类结构划分问题。
3. session 中仍保存完整 `content_segment_findings`，但其语义现在是结构分段疑点，而非正文内容问题。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
backend/scripts/setup_backend.sh --check
```

二次分析：后端职责是保存结构复核证据和任务阶段事实。AI 应判断哪些段落、图题、表题、图表对象被解析错；内容表达问题应交给规则或用户标记治理链路。

### 2026-05-08 章级与参考文献 AI 复核接口范围同步

用户反馈规则报告论文内容中第 6 章和参考文献没有 AI 修复/复核入口。后端定位到接口诊断声明的支持类型仍停留在 `section/subsection/table/figure/image`，与前端和引擎需要覆盖章级、后置内容边界的场景不一致。

已完成：

1. `GET /api/sessions/{session_id}/structure/ai-review` 的 `supported_target_types` 增加 `chapter/back_matter/references/acknowledgements`。
2. POST 路由仍只校验 `source/path` 并透传给 `paper-formater`，不在 FastAPI 中解释论文结构语义。
3. 使用真实 session artifact 验证第 6 章和参考文献 target 可由引擎生成复核证据包。

验证：

```bash
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-ai-review-targets-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/api/sessions.py
backend/scripts/setup_backend.sh --check
```

二次分析：后端只负责让可复核范围的 HTTP 契约可发现、可提交、可观测。AI 复核的 target type 白名单和证据包内容仍由 `paper-formater` 维护。

### 2026-05-08 结构 AI 复核 task 恢复

用户反馈规则报告弹窗的高级信息中“AI 输入 task”丢失。定位后确认：即时 AI 复核响应包含 `task`，但后端保存 session 时只保存 `task_path`，刷新或分享链接恢复后前端只能拿到空 task。

已完成：

1. `POST /api/sessions/{session_id}/structure/ai-review` 保存 `task` 到 `session.structure_ai_reviews[review_id]`。
2. `GET /api/sessions/{session_id}` 和 `GET /api/sessions/{session_id}/structure` 增加旧 session 兼容恢复：当 review 缺少 `task` 但有 `task_path` 时，读取 artifact 并回填到返回 payload。
3. `backend/test/test_parse_progress_contract.py` 增加持久化和恢复两条契约。

验证：

```bash
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-session-hydrate-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/api/sessions.py backend/test/test_parse_progress_contract.py
backend/scripts/setup_backend.sh --check
```

二次分析：FastAPI 仍不解释 task 内容，只保证引擎产物在恢复链路中不丢。前端高级信息展示 `review.task`，因此 session 恢复 payload 必须补齐它。

### 2026-05-08 结构接口读取已应用确认产物

用户反馈规则报告弹窗采用 AI 复核后，页面结构没有正确更新。后端检查发现 session 中已经可能存在 `structure_application.content_map_overrides/chapter_map_overrides`，但 `/api/sessions/{session_id}/structure` 仍固定返回 parse 阶段的 `content-map.json` 和 `chapter-map.json`。

已完成：

1. `/structure` 增加结构 map 读取选择逻辑：优先按学生目录匹配 `structure_application` override。
2. 如果只有一个 override，也可作为单学生 session 的兼容来源。
3. 返回 payload 增加 `structure_sources`，标记当前 content-map/chapter-map 来自 `parse_artifact` 还是 `structure_application_override`。
4. `backend/test/test_parse_progress_contract.py` 增加回归，确认已应用结构会返回 confirmed content-map/chapter-map。

验证：

```bash
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-structure-override-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/api/sessions.py backend/test/test_parse_progress_contract.py
backend/scripts/setup_backend.sh --check
```

二次分析：FastAPI 不生成结构语义，但必须把 engine 已应用的 confirmed artifact 作为当前结构事实暴露给 Web，否则规则页和下载链路会看到不同的结构版本。

### 2026-05-08 主流程任务原子性梳理

用户要求统一梳理检查主流程各任务之间的原子性。定位结论：长任务已经基本通过 session workspace lock 串行化，但结构确认应用和解析恢复的阻塞返回形态还不够统一。

主流程原子性边界：

1. 上传：只创建 document record，不写 session；解析开始时才创建 session。
2. 解析：`parse_document` 持有 `SESSION_WORKSPACE_RUNTIME_LOCK`，完成后一次性写入 `session.parse`，再排队自动规则检查。
3. 规则检查：`run_rules/run_ai_rules` 持有同一 runtime lock；结果只在规则批量报告写完后写入 `session.rules/session.ai_rules`。
4. 结构确认应用：现在会先检查 active workspace task，并在执行时持有 runtime lock；避免和解析、规则、生成、复查并发改同一 session 的结构事实。
5. 修复并复跑：`apply_preview_fixes_and_rerun` 是复合原子任务，串行执行 apply -> generate -> validate -> generated-format compare；最终以 comparison 状态写回 `session.generated_rule_comparison`。
6. 单独生成：`generate_document` 原子边界只覆盖 DOCX 生成；生成后复查是后续 `review_generated_document` 任务，前端必须以 review task/comparison 为最终交付状态。
7. 预览/下载：只读当前 `session.generation/session.validation/session.generated_rule_comparison`，不应触发语义变更。

已完成：

1. `apply_structure_confirmation` 增加 active workspace task 阻塞检查。
2. `apply_structure_confirmation` 执行体改为持有 `SESSION_WORKSPACE_RUNTIME_LOCK` 后再写 `structure_application`。
3. `parse/resume` 遇到活跃 workspace task 时改为返回统一 blocked payload，不再单独抛 409。
4. 新增 `backend/test/test_workflow_atomicity_contract.py`，用契约测试约束主流程提交入口和执行体必须使用 workspace lock/active task 阻塞。

验证：

```bash
PYTHONPATH=backend conda run -n base python -m unittest -v backend/test/test_workflow_atomicity_contract.py
PYTHONPATH=backend conda run -n base python -m py_compile backend/app/api/sessions.py backend/test/test_workflow_atomicity_contract.py
backend/scripts/setup_backend.sh --check
```

二次分析：这里的“原子性”不是数据库事务，而是文件型 session 工作区的一致性边界。写 artifacts 可以分阶段发生，但 session 只应在阶段产物完整后推进到可消费状态；会改变同一工作区事实的长任务必须互斥。

### 2026-05-08 生成后对比恢复缓存修复

用户反馈重跑论文生成后，修复页右侧窗体仍显示 7 个新增问题。定位结果：

1. 最新 `artifacts/generated-format-comparison.json` 已经不再返回 7 个新增，源稿未检查项会单独归类。
2. `session.json` 中的 `generated_rule_comparison` 仍保留旧摘要 `new_failed_rule_count=7`。
3. 前端分享链接恢复时读取 `/api/sessions/{session_id}` 的 session 字段，因此旧缓存覆盖了最新 artifact。

已完成：

1. `GET /api/sessions/{session_id}` 增加生成后对比 hydrate：当 artifact 比 session 缓存更新或摘要不一致时，优先以 `generated-format-comparison.json` 回填 `session.generated_rule_comparison`。
2. hydrate 同步恢复 comparison/report 路径和状态，避免刷新、分享链接恢复、右侧窗体读取到旧结论。
3. `backend/test/test_workflow_atomicity_contract.py` 增加回归，固定“旧 session 缓存 7 个新增、最新 artifact 为源稿未检查 3 个”时必须恢复为最新 artifact。

验证：

```bash
PYTHONPATH=backend conda run -n base python -m unittest -v backend/test/test_workflow_atomicity_contract.py
PYTHONPATH=backend conda run -n base python -m py_compile backend/app/api/sessions.py backend/test/test_workflow_atomicity_contract.py
backend/scripts/setup_backend.sh --check
```

二次分析：后端不重新解释生成后规则语义，只保证“当前 session 事实”从最新引擎 artifact 恢复。这样前端右侧窗体继续保持薄展示逻辑，不需要为旧缓存额外分支。

### 2026-05-08 AI 复核采用结果后端落盘

用户指出结构复核弹窗“采用 AI 结果”不能只更新前端状态。定位结果：前端会保存确认决策，但后端原先只有整份结构确认 gate ready 时才执行 confirmed map 应用；当仍有未确认项时，单条 AI proposed segments 不会写入当前结构 artifact。

已完成：

1. 新增 `POST /api/sessions/{session_id}/structure/ai-review/apply`。
2. 接口从 session 中读取对应 `structure_ai_reviews[review_id].suggestion`，调用 engine 单条应用能力写 confirmed content/chapter map。
3. 应用结果合并进 `session.structure_application.content_map_overrides/chapter_map_overrides`，后续 `/structure`、规则检查、生成链路可读取同一份结构事实。
4. 已记录 `applied_at/application_status/application_path`，便于追踪用户采用的 AI 复核结果。
5. 增加后端契约测试，覆盖接口落盘 session override 与 task 记录。

验证：

```bash
PYTHONPATH=backend conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
PYTHONPATH=backend conda run -n base python -m py_compile backend/app/api/sessions.py backend/app/schemas/requests.py backend/test/test_parse_progress_contract.py
backend/scripts/setup_backend.sh --check
```

二次分析：FastAPI 不解释 AI 切割语义，但必须在用户采用时把 engine 写出的 confirmed artifact 注册为当前 session 结构，否则刷新和后续论文生成会与弹窗展示不一致。

### 2026-05-08 生成后对比默认确定性复核

用户要求继续修复右侧窗体新增问题。定位结果：修复/生成后的规则对比仍使用 `default_ai_options()`，导致生成后复核可能触发 AI 规则，带来速度慢和结果漂移；右侧新增问题排查时也会混入 AI 判定噪声。

处理结果：

1. `apply_preview_fixes_and_rerun` 的生成后对比改为 `build_ai_options(use_ai=False)`。
2. 单独生成后的 `review_generated_document` 也改为确定性规则对比。
3. 后端任务流测试增加断言，确保 `compare_generated_rules` 在生成后复核阶段不会启用 AI。
4. 当前 session 已用确定性规则重跑并同步 session 缓存：
   - `status=generated_rules_unresolved`
   - `new_failed_rule_count=0`
   - `missing_generated_figure_count=0`

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-pycache conda run -n base python -m unittest backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_fix_rerun_worker_action_writes_session_and_sanitizes_dispatch backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_generate_and_review_tasks_expose_stage_events backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_generate_document_worker_action_writes_session_and_sanitizes_dispatch
backend/scripts/setup_backend.sh --check
```

二次分析：生成后对比属于质量门，不应默认调用 AI。AI 仍保留在用户主动复核、内容理解和修复建议场景；生成后右侧窗体应以确定性规则给出稳定可复现的归类。

### 2026-05-08 DeepSeek 默认模型切换

用户要求 Web 后端 DeepSeek 模型切换为 `DeepSeek-V4-Flash`。

已完成：

1. `app/core/config.py` 中 `PAPER_WEB_DEEPSEEK_MODEL` 的默认值从 `deepseek-v4-pro` 改为 `DeepSeek-V4-Flash`。
2. `/api/health` 的后端契约测试固定默认返回 `ai.deepseek_model=DeepSeek-V4-Flash`，并继续确认响应中不泄露 `deepseek_api_key`。
3. README 环境变量说明和 AI runtime 示例同步更新。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m unittest -v backend.test.test_engine_contract
PYTHONPYCACHEPREFIX=/tmp/paper-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m py_compile backend/app/core/config.py backend/app/services/ai_options.py backend/test/test_engine_contract.py
backend/scripts/setup_backend.sh --check
```

二次分析：Web 端所有默认 AI 调用都经 `app.services.ai_options.default_ai_options()` 读取该配置，因此解析、规则检查、AI 修复建议和生成后复核会统一使用新默认模型。若运行环境显式设置了 `PAPER_WEB_DEEPSEEK_MODEL`，环境变量仍优先生效。

### 2026-05-08 DeepSeek 思考模式关闭

用户要求 DeepSeek 调用关闭思考模式，参考请求体为 `thinking: {"type": "disabled"}`。

已完成：

1. Web 后端新增 `PAPER_WEB_DEEPSEEK_THINKING_TYPE`，默认值为 `disabled`。
2. `default_ai_options()` 将该配置传入 `paper-formater` 的 `AiOptions`。
3. `/api/health` 暴露脱敏后的 `ai.deepseek_thinking_type=disabled`，用于确认运行时配置，不暴露 API key。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m unittest -v backend.test.test_engine_contract
PYTHONPYCACHEPREFIX=/tmp/paper-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m py_compile backend/app/core/config.py backend/app/services/ai_options.py backend/test/test_engine_contract.py
backend/scripts/setup_backend.sh --check
```

二次分析：思考开关属于 provider 请求参数，不应由前端参与。Web 只负责提供统一运行时配置，实际请求体由 `paper-formater` 的 DeepSeek provider 构造，保证解析、规则检查、AI 修复建议等路径一致。

### 2026-05-09 DeepSeek 默认模型回切

用户要求 DeepSeek 模型改为 `deepseek-v4-pro`。

已完成：

1. `app/core/config.py` 中 `PAPER_WEB_DEEPSEEK_MODEL` 的默认值改为 `deepseek-v4-pro`。
2. `/api/health` 的后端契约测试同步固定默认返回 `ai.deepseek_model=deepseek-v4-pro`。
3. README 环境变量说明和 AI runtime 示例同步更新。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m unittest -v backend.test.test_engine_contract
PYTHONPYCACHEPREFIX=/tmp/paper-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m py_compile backend/app/core/config.py backend/test/test_engine_contract.py
backend/scripts/setup_backend.sh --check
```

二次分析：本次只改变 Web 后端默认模型，不改变 `paper-formater` provider 能力与思考开关。若部署环境显式设置了 `PAPER_WEB_DEEPSEEK_MODEL`，仍以环境变量为准。

### 2026-05-09 DeepSeek 默认模型切回 Flash

用户要求 DeepSeek 模型从 `deepseek-v4-pro` 改回 `DeepSeek-V4-Flash`。

已完成：

1. `app/core/config.py` 中 `PAPER_WEB_DEEPSEEK_MODEL` 的默认值改回 `DeepSeek-V4-Flash`。
2. `/api/health` 的后端契约测试同步固定默认返回 `ai.deepseek_model=DeepSeek-V4-Flash`。
3. README 环境变量说明和 AI runtime 示例同步更新。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m unittest -v backend.test.test_engine_contract
PYTHONPYCACHEPREFIX=/tmp/paper-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m py_compile backend/app/core/config.py backend/test/test_engine_contract.py
backend/scripts/setup_backend.sh --check
```

二次分析：这次仍只调整 Web 后端默认模型；`PAPER_WEB_DEEPSEEK_MODEL` 环境变量保留最高优先级，线上若显式设置了旧值，需要同步改环境或重启时清理覆盖项。

### 2026-05-09 章节结构 AI 复核门

用户要求：结构解析后，按论文内容导航目录中的最小章节节点进行 AI 复核；这里的章节节点最多到三级标题。尤其要关注包含正文列表的章节。若 AI 复核结论与结构解析不一致，需要生成待用户复核的问题并阻塞后续流程；该结果要显示在规则检查报告问题列表最上方的子列表。

已完成：

1. 后端新增 `PAPER_WEB_STRUCTURE_AI_REVIEW_ENABLED` 开关，默认关闭；打开后解析完成不再直接自动运行规则，而是先提交 `run_structure_ai_review` 任务。
2. `run_structure_ai_review` 使用 `PaperFormatterService.review_chapter_structure_batch()` 执行 engine 批量章节结构复核。
3. 如果复核无阻塞问题，后端继续自动提交 `run_rules`；如果存在问题，session 状态进入 `structure_ai_review_blocked`，后续规则检查返回 `rules_blocked_by_structure_ai_review`。
4. 批量复核的每条 review 同步写入 `session.structure_ai_reviews`，用户采用 AI 建议时可复用既有单条应用接口；采用后会从 `structure_ai_review_gate.issues` 移除对应阻塞问题。
5. `/api/sessions/{session_id}/rule-report` 会把 `structure_ai_review_gate.issues` 插到 `issue_view.issues` 最前，并归入 `结构阻断` 子列表。
6. 契约测试覆盖了解析后复核再规则检查的任务链、批量 review 落库、采用后 gate 解除，以及结构复核 issue 置顶合并。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m unittest -v backend.test.test_parse_progress_contract backend.test.test_rule_report_paths
PYTHONPYCACHEPREFIX=/tmp/paper-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m py_compile backend/app/core/config.py backend/app/services/ai_options.py backend/app/services/parse_tasks.py backend/app/api/rules.py backend/app/api/sessions.py backend/test/test_parse_progress_contract.py backend/test/test_rule_report_paths.py
backend/scripts/setup_backend.sh --check
```

二次分析：章节结构 AI 复核属于结构质量门，不属于格式规则检查。Web 只负责排队、持久化和展示阻塞问题；“最小章节节点如何构造、含列表节点如何优先、AI 输出如何转为结构问题”继续放在 `paper-formater` 中。

### 2026-05-09 默认开启章节结构 AI 复核

用户要求开启 `PAPER_WEB_STRUCTURE_AI_REVIEW_ENABLED`。

已完成：

1. `app/core/config.py` 中 `PAPER_WEB_STRUCTURE_AI_REVIEW_ENABLED` 的默认值从关闭改为开启。
2. README 环境变量说明同步更新：默认 `1`，如需临时关闭可显式设置 `PAPER_WEB_STRUCTURE_AI_REVIEW_ENABLED=0`。
3. 运行时摘要 `/api/health` 仍通过 `ai.structure_ai_review_enabled` 暴露当前配置，便于确认环境变量是否覆盖。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m py_compile backend/app/core/config.py backend/app/services/ai_options.py
backend/scripts/setup_backend.sh --check
```

二次分析：仓库中没有现成 `.env` 覆盖项，因此本轮改为后端默认开启，避免部署环境未写变量时仍保持关闭。若线上已有 `PAPER_WEB_STRUCTURE_AI_REVIEW_ENABLED=0`，环境变量仍会覆盖默认值。

### 2026-05-09 生成任务缺解析产物阻断

用户反馈规则页右侧出现 `generation_failed`。定位 session 后发现当前工作目录只有 `student-manifest.json`、空的 `format-check-batch.json` 和空的 `generated-docx-batch.json`，没有 `content-map.json` / `chapter-map.json`；后端仍允许规则检查和生成进入 engine，最终把空批次显示为生成失败。

已完成：

1. `app/api/session_utils.py` 新增解析产物就绪判断，要求 session parse 路径或 artifacts 学生目录中同时存在 `content-map.json` 与 `chapter-map.json`。
2. 规则检查入口在解析产物缺失时返回 `rules_blocked_by_missing_parse`，不再生成空规则报告。
3. 普通论文生成入口在解析产物缺失时返回 `generation_blocked_by_missing_parse`，不再调用生成引擎写空批次。
4. 修复后重新生成入口在解析产物缺失时返回 `fix_generation_blocked_by_missing_parse`，避免修复流程继续做无意义的校验与对比。
5. 任务契约测试新增缺解析阻断覆盖，并补齐成功路径的最小解析产物 fixture。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper_backend_pycache PYTHONPATH=/Volumes/Apple/code/tools/paper/backend conda run -n base python -m unittest \
  paper.backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_run_rules_worker_action_writes_session_and_sanitizes_dispatch \
  paper.backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_run_rules_blocks_when_parse_artifacts_are_missing \
  paper.backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_generate_and_review_tasks_expose_stage_events \
  paper.backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_generate_document_worker_action_writes_session_and_sanitizes_dispatch \
  paper.backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_generate_document_blocks_when_parse_artifacts_are_missing \
  paper.backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_fix_rerun_blocks_generation_when_parse_artifacts_are_missing \
  paper.backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_fix_rerun_worker_action_writes_session_and_sanitizes_dispatch
```

二次分析：本次故障不是模板生成异常，而是 session 缺少结构解析产物。当前会明确阻断并给出 `parse_artifacts_missing`，用户需要先重新执行论文解析，再进入规则检查与生成。

### 2026-05-09 结构 AI 复核闭环补全

用户要求继续补齐结构 AI 复核闭环：批量复核任务命名、规则/修复/生成统一阻塞、前端可忽略 AI 建议并保留原解析、采用后继续使用 confirmed map。

已完成：

1. 新增 `run_structure_ai_review_batch` 作为结构 AI 批量复核任务名；旧 `run_structure_ai_review` 仍注册为 worker 兼容别名，避免历史队列任务失效。
2. `run_rules`、普通 `generate`、修复后重新生成统一检查 `session.structure_ai_review_gate`，存在未解决结构问题时分别返回 `rules_blocked_by_structure_ai_review`、`generation_blocked_by_structure_ai_review`、`fix_generation_blocked_by_structure_ai_review`。
3. `confirm_structure` 会根据 accepted decision 的 `review_id` 解除对应 `structure_ai_review_gate` 问题，支持“忽略 AI 建议并保留原解析”。
4. 契约测试覆盖 batch 任务名、accepted decision 解除 gate、结构阻断下生成和修复后生成不调用 engine。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper_backend_pycache PYTHONPATH=/Volumes/Apple/code/tools/paper/backend conda run -n base python -m unittest \
  paper.backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_parse_success_runs_structure_ai_review_before_rules_when_enabled \
  paper.backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_ai_review_persists_backend_overrides \
  paper.backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_confirm_structure_acceptance_resolves_structure_ai_review_gate \
  paper.backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_generate_document_blocks_when_structure_ai_review_is_blocked \
  paper.backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_fix_rerun_blocks_generation_when_structure_ai_review_is_blocked \
  paper.backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_run_rules_blocks_when_parse_artifacts_are_missing
PYTHONPYCACHEPREFIX=/tmp/paper_backend_pycache PYTHONPATH=/Volumes/Apple/code/tools/paper/backend conda run -n base python -m unittest paper.backend.test.test_workflow_atomicity_contract
backend/scripts/setup_backend.sh --check
```

二次分析：结构 AI 复核现在是规则检查、修复生成、普通生成之前的统一质量门。用户可以采用 AI 结果写 confirmed map，也可以确认保留原解析来解除对应阻塞；语义仍由 engine 负责，Web 只处理任务、gate 与用户决策。

### 2026-05-09 采用结构 AI 复核后自动进入规则与生成

用户要求：结构复核中采用 AI 复核结果后，不再停留在结构页，需要自动进入规则检查流程，并在规则检查完成后自动进入论文生成流程。

已完成：

1. `apply_structure_ai_review` 在单条 AI 复核采用后，如果 `structure_ai_review_gate` 已变为 ready，会自动提交 `run_rules` 任务。
2. 自动规则任务的 `context.trigger` 标记为 `auto_after_structure_ai_review_apply`，便于任务面板和审计区分解析后自动检查与 AI 采用后自动检查。
3. 前端收到 `auto_rules_task_id` 后会记住并轮询该任务；现有 `run_rules completed -> fixes -> generate_document` effect 会继续自动进入修复论文页并生成论文。
4. 普通结构确认应用 `gate_status=ready` 后也会自动调用规则检查，保持结构确认与 AI 复核采用的交接一致。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-pycache conda run -n base python -m unittest backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_ai_review_auto_submits_rules_when_gate_ready backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_ai_review_persists_backend_overrides
backend/scripts/setup_backend.sh --check
```

二次分析：自动推进只发生在结构 gate ready 后；若仍有未解决结构 AI 复核问题，规则和生成继续被质量门阻断。Web 不解释结构语义，只根据后端任务结果衔接下一阶段。

### 2026-05-09 默认规则检查纳入 AI 规则

用户要求：规则检查阶段自动加入 AI 检查；论文生成后的规则再次检查也加入 AI 检查，并在执行顺利时继续自动进入下一步。

已完成：

1. `run_rules` 默认从 `rule_scope=non_ai/use_ai=false` 调整为 `rule_scope=all/use_ai=true`，普通规则检查会同时覆盖 AI-assisted 与 AI-primary 规则。
2. 修复后重新生成的 `compare_generated_rules` 改为 `use_ai=true`。
3. 单独生成后的 `review_generated_document` 复核也改为 `use_ai=true`。
4. 原有自动链路保持不变：`run_rules` 完成后前端继续自动进入修复论文并提交生成任务；`review_generated_document` 完成后继续刷新修复论文页。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-pycache conda run -n base python -m unittest backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_parse_success_auto_submits_independent_rules_task backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_parse_success_runs_structure_ai_review_before_rules_when_enabled backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_ai_review_auto_submits_rules_when_gate_ready backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_run_rules_worker_action_writes_session_and_sanitizes_dispatch backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_fix_rerun_worker_action_writes_session_and_sanitizes_dispatch backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_generate_and_review_tasks_expose_stage_events
backend/scripts/setup_backend.sh --check
```

二次分析：AI 检查现在是主流程规则质量门的一部分，而不是单独按钮路径。若 AI provider 正常返回，流程会继续自动推进；若 provider 或结构 gate 阻断，仍应停在报告/任务状态中暴露原因。

### 2026-05-09 DeepSeek Flash 模型名小写修复

用户在规则页看到 AI 规则执行错误：`HTTP Error 400: Bad Request: The supported API model names are deepseek-v4-pro or deepseek-v4-flash, but you passed DeepSeek-V4-Flash.`。

已完成：

1. `app/core/config.py` 中 `PAPER_WEB_DEEPSEEK_MODEL` 默认值从 `DeepSeek-V4-Flash` 改为 DeepSeek API 接受的 `deepseek-v4-flash`。
2. `/api/health` 契约测试同步固定默认返回 `ai.deepseek_model=deepseek-v4-flash`。
3. README 当前配置说明同步更新为小写模型名。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper_backend_pycache PYTHONPATH=/Volumes/Apple/code/tools/paper/backend conda run -n base python -m unittest paper.backend.test.test_engine_contract
backend/scripts/setup_backend.sh --check
```

二次分析：这是 provider 参数兼容问题，不是规则逻辑或提示词问题。若线上环境显式设置了 `PAPER_WEB_DEEPSEEK_MODEL=DeepSeek-V4-Flash`，仍会覆盖默认值并继续报错，需要同步改为 `deepseek-v4-flash` 后重启后端。

### 2026-05-09 自动主流程 review

本轮按“上传后自动执行到最终问题列表”的目标复查后端编排。当前顺利路径：

```text
parse_document
-> run_structure_ai_review_batch（开关 PAPER_WEB_STRUCTURE_AI_REVIEW_ENABLED）
-> run_rules(rule_scope=all, use_ai=true)
-> generate_document
-> review_generated_document(validate_document + compare_generated_rules(use_ai=true))
```

review 结果：

1. `parse_document` 完成后，如果结构 AI 复核开关打开，会提交 `run_structure_ai_review_batch`；否则直接提交 `run_rules`。
2. `run_structure_ai_review_batch` 无未解决结构问题时，会提交 `run_rules`；存在结构问题时写入 `structure_ai_review_gate` 并阻断规则、生成、修复生成。
3. `run_rules` 默认执行 `rule_scope=all/use_ai=true`，主流程中普通规则和 AI 规则合并在同一任务里运行。
4. `generate_document` 只负责生成 DOCX；生成成功后自动提交 `review_generated_document`。
5. `review_generated_document` 显式把当前 session 的 `rules.format_check_batch_path` 作为源报告传入 `compare_generated_rules`，并以 `use_ai=true` 执行生成稿规则复核与对比。
6. 修复了人工结构确认交接缺口：`structure-confirmations/apply` 现在会在结构 gate ready 时返回 `gate_status=ready` 并提交 `run_rules`，trigger 为 `auto_after_structure_confirmation_apply`。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper_backend_pycache PYTHONPATH=/Volumes/Apple/code/tools/paper/backend conda run -n base python -m unittest \
  paper.backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_confirmation_auto_submits_rules_when_gate_ready \
  paper.backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_ai_review_auto_submits_rules_when_gate_ready \
  paper.backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_generate_and_review_tasks_expose_stage_events
backend/scripts/setup_backend.sh --check
```

二次分析：后端当前没有把 AI 规则拆成独立自动子任务，而是用 `use_ai=true` 放在规则任务和生成稿复核任务内执行。这样报告合并最简单，且不会出现同一工作目录并发写报告；代价是 AI 慢时整个规则任务会变慢。

### 2026-05-09 规则复跑遇结构阻断先重跑结构 AI

用户在规则检查报告页点击“再次检查”后未看到 AI 规则执行。排查确认：session 存在未 ready 的 `structure_ai_review_gate`，规则任务会在调用 `formatter_service.run_rules()` 前返回结构阻断结果，所以不会进入 `rule_scope=all/use_ai=true` 的规则引擎。

已完成：

1. `POST /api/sessions/{session_id}/rules/run` 若发现结构 AI gate 未 ready，会提交 `run_structure_ai_review_batch`。
2. 返回 payload 标记 `rerouted_from=run_rules`、`rerouted_to=run_structure_ai_review_batch`、`reason=structure_ai_review_blocked`。
3. `_submit_structure_ai_review_task()` 支持 trigger 参数，手动复跑使用 `manual_rules_rerun_structure_ai_review`。
4. 结构复核通过后继续沿用 `auto_rules_task_id` 链路提交包含 AI 规则的 `run_rules`。
5. 新增 `test_run_rules_reruns_structure_ai_review_when_structure_gate_is_blocked`。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-pycache conda run -n base python -m unittest backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_run_rules_reruns_structure_ai_review_when_structure_gate_is_blocked backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_run_rules_worker_action_writes_session_and_sanitizes_dispatch
backend/scripts/setup_backend.sh --check
```

二次分析：规则复跑入口需要处理上游 gate 的 stale/blocked 状态，否则用户点击“再次检查”只能得到一个结构阻断报告，看起来像 AI 规则未执行。现在该入口会先刷新结构 gate，再进入真实规则执行。

### 2026-05-09 批量结构复核采用结果复用单条合并接口

用户要求批量 AI 结构复核发现问题后，采用 AI 结果也要走 AI 合并流程，并增加测试。

已完成：

1. 新增 `test_apply_batch_structure_ai_review_uses_same_backend_merge_flow`。
2. 测试构造 `source=chapter_structure_ai_review_batch` 的 `structure_ai_reviews[review_id]`。
3. 调用 `/structure/ai-review/apply` 后，断言后端调用 `formatter_service.apply_structure_ai_review`，并传入批量 review 的 `chapter_map` target 与 suggestion。
4. 断言应用结果合并进 `session.structure_application`，并解除 `structure_ai_review_gate`。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-pycache conda run -n base python -m unittest backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_batch_structure_ai_review_uses_same_backend_merge_flow backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_ai_review_persists_backend_overrides
backend/scripts/setup_backend.sh --check
```

二次分析：批量复核和单条复核的 review 生成入口可以不同，但采用结果时必须复用同一个后端合并接口，确保 overrides、application artifact、gate 解除和自动规则任务行为一致。

### 2026-05-09 结构 AI 批量复核支持手动重试

用户在规则页右侧看到最近任务为 `run_structure_ai_review_batch` 且 session 状态为 `structure_ai_review_blocked`，希望可用一个小图标重新跑上次结构复核任务。

已完成：

1. 新增 `POST /api/sessions/{session_id}/structure/ai-review/retry`。
2. 接口复用 `_submit_structure_ai_review_task()`，提交的任务仍是 `run_structure_ai_review_batch`，不新建第二套结构复核逻辑。
3. task context/dispatch 的 trigger 记录为 `manual_structure_ai_review_retry`。
4. 若已有结构复核任务在运行，接口返回已有 task 的 accepted payload，避免重复提交。
5. 若存在其他 workspace 任务，沿用统一 active-task 阻断 payload。
6. 新增 `test_structure_ai_review_retry_submits_batch_task` 固定 endpoint、trigger 和 task kind。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-structure-retry-pycache PYTHONPATH=backend conda run -n base python -m unittest -v backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_structure_ai_review_retry_submits_batch_task
backend/scripts/setup_backend.sh --check
```

二次分析：这个入口语义上是“重跑结构 gate”，不是“继续规则检查”。规则页可以直接刷新结构 AI gate，重跑通过后仍沿用既有自动规则任务链路；重跑仍受 workspace 任务锁保护，避免和修复、生成、规则检查同时写同一 session 产物。

### 2026-05-10 合并规则报告保留结构上下文计数

用户继续要求按新解析结构完善 AI 复核和后续规则分析流程。当前 engine 报告已经写入 `structure_context_summary` 和批次级 `structure_context_counts`，但后端 `/rule-report` 合并 session 的 `rules` 与 `ai_rules` 批次时只合并状态计数和 AI 复核计数，丢失结构上下文来源。

已完成：

1. `_combined_rule_batches()` 新增 `structure_context_counts` 聚合。
2. 当普通规则与 AI 规则分别来自不同 batch path 时，合并报告会保留两边的结构来源计数。
3. `test_rule_report_paths` 增加契约，确认 combined report 中 `confirmed_structure_tree` 不会丢失。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-structure-context-web-pycache PYTHONPATH=backend conda run -n base python -m unittest -v backend.test.test_rule_report_paths
backend/scripts/setup_backend.sh --check
```

二次分析：后端只做 artifact 聚合，不重新判断结构质量；结构来源由 engine 批次产物提供。这个字段用于前端展示和排障，能确认 AI 规则是否跟随 confirmed tree，而不是意外退回 legacy map。

## 2026-05-10 Web 编排工作台化执行记录

### 当前交付目标

1. 让 FastAPI 继续做纯编排：
- 文件上传与会话创建
- 异步任务提交与状态持久化
- 任务间自动流转（解析 -> 结构AI复核 -> 规则检查 -> 生成 -> 生成稿复核）
- 会话/历史恢复与 `include_result=true` 结果追索
2. 任何格式解析、规则推断、修复应用、DOCX 操作不在后端路由内实现，统一委托 `paper-formater`。

### 三大主线对齐（与用户需求）

- 结构解析阶段：`parse_document` 和 `run_structure_ai_review_batch` 成果落到 `session`，前端仅消费。
- 规则检查阶段：`run_rules` 与 `review_generated_document` 输出统一报告；AI 规则由引擎执行。
- 修复处理阶段：`/rules/test`、`/rules/run`、`/fixes` 及预览采纳决策走任务链，`post_check_plan` 由引擎 DSL 产出。

### 本轮执行

- 在现状上补充一轮文档化交接说明：明确三大主线边界、自动流转对象、会话恢复策略与安全约束。
- 无新增路由实现，只做文档同步。

### 本轮验证

- 已执行：`backend/scripts/setup_backend.sh --check`
- 结果：`engine contract ok`（按本次执行环境）。

### 下一步建议

- 如需代码迭代，优先从 `session/task` 合同化字段开始：`auto_after_parse`、`auto_rules_task_id`、`structure_ai_review_gate`、`fix_post_check_plan`。
- 所有新增改动继续进入 `paper/backend/test` 与 smoke 路径。

## 2026-05-10 结构复核差异透传与规则再执行关注点

### 本轮说明

- 结构复核建议已提供 `structure_tree_compare`，用于判断 `suggest_change` 是否仅为证据噪声（`same`）或真实分歧（`changed`）。
- 后端当前不新增新规则判定路径，仍保持：
  - 规则报告来自 `run_rules / review_generated_document`。
  - 结构复核决策触发 `structure_ai_review_gate`，门禁与自动规则/生成链路衔接不变。

### 验证与后续

- 如需本体性验证，建议增加会话 smoke 样例断言：
  - 结构建议建议对比结果在前端可见；
  - `structure_tree_compare.status == same` 时不会产生结构阻断；
  - `changed` 与 `status != keep_current` 下 `apply_structure_ai_review` 会把 `structure_application` 写入并继续 auto rules。

### 2026-05-10 结构复核差异落会话与规则提示联动

本轮补齐目标：把结构复核对比结果从单页展示升级为可回溯的会话字段，并服务于规则阻断提示，不改变 AI 判定语义。

已完成：

1. `backend/app/api/sessions.py`
   - 应用结构复核结果时统一写入 `review["structure_review_adjustment"]` 与 `session["structure_review_adjustments"]`。
   - 增加 `structure_review_last_adjustment`，用于最新结果回看。
2. `backend/app/services/parse_tasks.py`
   - 批量复核落库时同样写入 `structure_review_adjustment`，并同步回填会话级 `structure_review_adjustments`。
3. `backend/app/api/rules.py`
   - `_prepend_structure_ai_review_issues()` 注入 `issue_view.structure_ai_review_adjustments` 与 `issue_view.structure_ai_review`，结构阻断 issue 增加 `structure_review_adjustment` 和 `structure_review_hint`。

### 本轮验证

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-structure-ai-review-report-pycache conda run -n base python -m unittest backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_batch_structure_ai_review_uses_same_backend_merge_flow
backend/scripts/setup_backend.sh --check
```

### 二次分析

本轮不引入前端/后端新的规则判定逻辑，仍坚持编排边界：结构复核比较与规则执行依赖 `paper-formater`；Web 仅消费这些数据作为“下一步建议”与问题联动提示。

## 2026-05-10 结构复核差异聚类透传

### 本轮执行

1. `backend/app/services/parse_tasks.py` 在 `structure_review_adjustment` 增加 `compare_change_profile`，统计 `compare.diffs` 的：
   - `diff_type_counts`
   - `changed_field_counts`
   - `dominant_field`
2. `backend/app/api/sessions.py` 的单条结构复核调整补齐同样的分类字段，`/api/sessions/{session_id}/structure/ai-review` 与 issue 级联字段一致。
3. `backend/app/api/rules.py` `structure_review_hint` 附带差异聚类提示文案，阻断建议可直接按聚类优先级处理。

### 结果分析

目标是从“changed 总量阻断”转向“changed 分类复核”。在该会话离线重判定将 40 降到 29 的背景下，应优先处理：
1. `field_changed` 里 `role`/`owner` 高频项（语义归属问题）
2. `split_changed` 与 `extra_from_ai`（边界或分段噪声）
3. 低频字段变更作为最终人工复核项

## 2026-05-10 Web 化执行记录：FastAPI 后端边界（v2）

本轮执行目标：将 `paper/backend` 固定为“FastAPI 编排层”，不重写 `paper-formater` 的引擎语义。

### Web 边界确认（三线对齐）

1. 结构解析线
- FastAPI 只负责：上传、会话创建、任务提交、结构确认状态写入、恢复。
- 引擎负责：`parse_document`、章节/内容结构生成、AI 单条与批量复核、confirmed 产物落盘。
- 后端职责：把 `structure_review_adjustment` 与 `structure_context_summary` 透传到 session。

2. 规则线（格式检查线）
- FastAPI 只负责：规则任务编排、任务参数（是否启用 AI）、任务 timeline、可读报告聚合。
- 引擎负责：`format rule` 执行、`rule-report` 产物、AI 规则可行性审计。
- 后端职责：合并报表、保留 `structure_context_counts`，不解释规则是否合规。

3. 修复线（模板填充）
- FastAPI 只负责：修复审批任务、预览生成、下载接口授权与 session 回放。
- 引擎负责：修复 DSL 编译/验证、修复应用/后置复查审计。
- 后端职责：统一返回 `approved_content_fix`、`post_check_plan`、`generated_docx` 路径。

### 本轮执行动作
- 将三类边界写入 backend README，给前端协作固定 API 契约：
  - `parse_document -> structure confirm -> run_rules -> generate -> review_generated_document`
  - `structure_ai_review_gate` 与 `auto_after_*` 的 session 字段。
  - `rule-report` 与 `fixes` 页的数据口径分离。
- 本轮不新增任何解析/规则/修复核心判断逻辑。

### 2026-05-10 变更核验
- 执行命令：`cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check`
- 预期：
  - `backend setup ok`
  - `engine contract ok`
- 结果：待执行后回填

### 风险与后续
- 风险：若会话中出现结构阻断与规则阻断混在一起，前端仅展示 session 级别 gate 状态即可，避免 Web 层重判。
- 下一步：继续推进“用户标记 -> 规则候选 -> 草案合并”的可追溯字段文档化（`rule_candidate`/`fix_candidate`）。

## 2026-05-12 Web 化执行记录：chaptermap 先行复核接入

本轮目标：将结构主流程调整为“先 chaptermap，后细粒度 structure”，并把这一门控显式接入 FastAPI 与前端流程。

### 本轮执行

1. `backend/app/services/parse_tasks.py`
- 解析完成后默认停留在结构阶段，不再在 `parse_document` 或 `apply_structure_ai_review` 后直接自动进入规则检查。
- `run_structure_ai_review_for_session()` 仅负责整体结构 AI 复核任务收敛，不再越级提交规则任务。
- `_parse_result_ready_for_rules()` 放宽为兼容 `paper_structure_tree_path`、`chapter_map_v2_path`、`chapter_map_path`，避免旧测试桩因产物路径差异误判不可用。

2. `backend/app/api/sessions.py`
- `/api/sessions/{session_id}/structure` 新增 `chapter_structure_phase`：
  - `stage=chaptermap_review`：整体章节结构尚未完成 AI/人工确认
  - `stage=detailed_structure_review`：chaptermap 已确认，可进入细粒度 structure 复核
- 保留 `structure_ai_review_gate` 与既有 confirmation gate，形成“两段式结构门控”。

3. `backend/app/api/system.py`
- `/api/engine-contract` 新增 `chapter_structure_ai` 透传，前端可直接读取 engine 的 chapter 结构 AI 合约，不在 Web 层重述语义。

### 结果分析

这轮的核心不是新增解析算法，而是把主流程门控摆正：
1. 上传/解析后，用户先看到 chaptermap 级别的整体结构骨架。
2. AI 复核与人工确认先作用于 chaptermap。
3. 只有 chaptermap gate ready 后，才进入具体 structure 的内容级复核。
4. 只有最终 structure confirmation ready/applied 后，规则检查入口才可用。

这样可以避免旧流程里“整体章节骨架仍不稳定，但规则检查已提前开始”的串线问题。

### 本轮验证

```bash
cd /Volumes/Apple/code/tools/paper
PYTHONPYCACHEPREFIX=/tmp/paper-structure-phase-pycache conda run -n base python -m unittest \
  backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_parse_success_stops_at_structure_stage_when_structure_ai_review_disabled \
  backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_parse_success_runs_structure_ai_review_before_rules_when_enabled \
  backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_ai_review_keeps_session_in_structure_stage_when_gate_ready \
  backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_confirmation_auto_submits_rules_when_gate_ready
python3 -m py_compile backend/app/api/sessions.py backend/app/api/system.py backend/app/services/parse_tasks.py
backend/scripts/setup_backend.sh --check
```

### 后续关注

- 任务时间线相关的更大范围后端测试仍有旧假设，需要继续把“自动进入 rules”的历史预期改成“两段结构 gate 后再进入 rules”。

## 2026-05-14 任务详情接口不再暴露底层 artifact 文件名

针对前端恢复旧 `lastTaskId` 时偶发的：

- `artifact not found: <uuid>.json`

这轮先把后端任务详情接口收成稳定错误语义。

1. `backend/app/api/tasks.py`
   - `GET /api/tasks/{task_id}` 在任务文件不存在时，不再让 `read_json(task_record_path(...))` 直接抛出底层 `artifact not found`。
   - 现在统一返回：
     - `task not found or expired`

### 结果分析

这个改动本身不改变任务恢复策略，但它收住了一个不该暴露给用户的后端实现细节：任务记录缺失时，用户只需要知道“这个任务已经不存在或过期”，不需要看到内部 JSON 文件名。前端随后可以把它当成过期缓存任务处理，而不是把底层 artifact 错误原样展示。

### 本轮验证

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 后端统一输出 workflow_stage_state

这轮开始把前端主流程阶段判断从“前端自己推理”往“后端统一给结论”收。

1. `backend/app/api/session_utils.py`
   - 新增 `workflow_stage_state(session)`。
   - 统一输出：
     - `current_stage`
     - `recommended_stage`
     - `allowed_stages`
     - `aliases`
     - `blockers`
     - `facts`
   - 阶段判断综合使用：
     - parse artifact 是否 ready
     - structure gate / confirmation / application
     - rule report 是否可用
     - fixes / generation / validation workspace 是否已存在

2. `backend/app/api/sessions.py`
   - `GET /api/sessions/{session_id}`
   - `GET /api/sessions/{session_id}/structure`
   - 现在都会把 `workflow_stage_state` 返回给前端。

3. `backend/test/test_workflow_stage_state_contract.py`
   - 固化 3 个阶段契约：
     - structure 未完成时阻断 rules
     - structure ready 且已有规则报告时允许进入 rules/fixes
     - 生成工作区存在时推荐停在 fixes

### 结果分析

这一步还没有把所有前端自动跳转 effect 完全删干净，但先把“流程阶段的业务判断”收成了后端单点契约。后面前端继续清理时，就不需要再在多个页面和 effect 里重复推理 structure/rules/fixes 的关系。

### 本轮验证

```bash
cd /Volumes/Apple/code/tools/paper
PYTHONPYCACHEPREFIX=/tmp/paper-stage-state-pycache conda run -n base python -m unittest -v backend.test.test_workflow_stage_state_contract

cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 后端状态止血：structure gate pending 与任务提交契约

### 本轮实现

1. `backend/app/services/tasks.py`
   - 把 `run_structure_ai_review_batch` / `run_structure_ai_review` 纳入 `SESSION_WORKSPACE_TASK_KINDS`。
   - 这样 structure AI review 进行中时，rules / fixes / generate 不会再把 workspace 误判为空闲。
   - `accepted_task_payload()` 补充稳定提交字段：
     - `submission_status`
     - `poll_required`
     - `execution_mode`
   - 这层先做成向后兼容增量，保留现有 `status/task_id/execution/progress` 字段。

2. `backend/app/api/session_utils.py`
   - `structure_ai_review_gate_status()` 不再把“缺少 gate 结果”当成 ready。
   - 现在显式区分：
     - `ready`
     - `pending`
   - 缺少 review gate artifact 时返回 `pending`，避免 structure review 仍在异步运行时放行 rules/fixes。

3. `backend/test/test_workflow_atomicity_contract.py`
   - 固化 structure review 进入 workspace lock。
   - 固化缺少 gate 时返回 `pending` 而不是 `ready`。
   - 固化 accepted task payload 的稳定字段。

### 结果分析

这一步先修了两类最容易把流程搞乱的后端问题：

- structure review 任务没有被纳入 workspace 运行锁
- structure gate 缺失时被误判为已通过

同时把 task accepted 响应补成了更稳定的异步提交语义，但还没有完全把所有 API 响应统一成“后端模式无关”的生命周期契约。下一步要继续推进的是把 workflow 业务阶段的判断正式下沉到 `paper-formater` 的 `get_workflow_state()`。

### 本轮验证

```bash
cd /Volumes/Apple/code/tools/paper
PYTHONPYCACHEPREFIX=/tmp/paper-backend-state-pycache conda run -n base python -m unittest -v backend.test.test_workflow_atomicity_contract

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 backend workflow stage oracle starts consuming engine contract

### 本轮实现

1. `backend/app/api/session_utils.py`
   - `workflow_stage_state(session)` 现在优先尝试读取 engine 侧的：
     - `PaperFormatterService.get_workflow_state(results_dir=...)`
   - 只有在缺少 `artifacts_dir`、目录不存在、或者 engine contract 无法读取时，才回退到 backend 本地旧逻辑。
   - 这样 backend 的阶段判断开始正式向 `paper-formater` 对齐，而不是继续把 `session.status` 当主语义源。

2. `backend/test/test_workflow_stage_state_contract.py`
   - 新增 `test_prefers_engine_workflow_state_when_artifacts_dir_is_available`
   - 固化 backend 在 artifacts 可用时优先信任 engine workflow contract 的行为。

### 结果分析

这一步还没有把 `rules.py` / `fixes.py` / `sessions.py` 里所有动作前准入检查都切到 engine gate，但已经先把“页面阶段判断的主状态源”收口了。这样前端和 backend 再往后清理时，至少会优先围绕同一份 engine workflow state 工作。

### 本轮验证

```bash
cd /Volumes/Apple/code/tools/paper
PYTHONPYCACHEPREFIX=/tmp/paper-stage-adapter-pycache conda run -n base python -m unittest -v \
  backend.test.test_workflow_stage_state_contract \
  backend.test.test_workflow_atomicity_contract

cd /Volumes/Apple/code/tools/paper/frontend
npm run build

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 动作前准入开始读取 engine workflow facts

### 本轮实现

1. `backend/app/api/session_utils.py`
   - 新增 `workflow_stage_facts(session)`：
     - 统一从 `workflow_stage_state()` 里抽取
       - `parse_ready`
       - `structure_ready`
       - `rules_ready`
       - `fixes_ready`
   - 让动作前准入逻辑不再各自解释 session/status，而是共享同一份 workflow facts。

2. 以下三条主动作入口改为先读 `workflow_stage_facts(...)`
   - `backend/app/api/rules.py`
     - `_run_rules_for_session`
   - `backend/app/api/fixes.py`
     - `_apply_preview_fixes_and_rerun_for_session`
   - `backend/app/api/sessions.py`
     - `_generate_document_for_session`

3. `backend/test/test_workflow_atomicity_contract.py`
   - 新增 `test_main_stage_actions_consult_workflow_stage_facts_before_running`
   - 固化 rules / fixes / generate 三条主动作前检查已经切到 workflow facts

### 结果分析

这一步没有改变现有阻断结果的返回 shape，仍然复用：

- `missing_parse_block_result`
- `structure_ai_review_block_result`

但准入判断的来源已经开始统一到 engine workflow contract 上了。这样后面继续收口时，我们可以逐步替换阻断原因和 gate 细节，而不需要再在每个动作里重复解释 parse/structure 状态。

### 本轮验证

```bash
cd /Volumes/Apple/code/tools/paper
PYTHONPYCACHEPREFIX=/tmp/paper-stage-gates-pycache conda run -n base python -m unittest -v \
  backend.test.test_workflow_atomicity_contract \
  backend.test.test_workflow_stage_state_contract

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 边角入口也开始收口到 workflow facts

### 本轮实现

在上一轮把主动作前准入切到 `workflow_stage_facts(...)` 之后，这一轮继续把几处边角入口也收进同一套语义：

1. `backend/app/api/rules.py`
   - `POST /api/sessions/{session_id}/rules/run`
   - 手动 rerun 前不再只看 `structure_ai_review_gate`，而是先读 `workflow_stage_facts(session)` 判断 structure 是否已真正 ready

2. `backend/app/api/sessions.py`
   - `_chapter_structure_phase(session)`
     - 结构页 phase 计算开始优先看 workflow facts 的 `structure_ready`
   - `apply_structure_confirmation(...)`
     - 结构确认应用后，是否自动串起 rules 任务，改成读刷新后的 `workflow_stage_facts`
     - 不再只根据局部 gate 字段直接决定

3. `backend/test/test_workflow_atomicity_contract.py`
   - 新增 `test_stage_reroute_and_post_apply_hooks_consult_workflow_stage_facts`
   - 固化：
     - rules reroute
     - structure apply 后自动接续
     - structure page phase
     这几条边角入口也已经开始消费统一 workflow facts

### 结果分析

这一步的重点不是改返回结果，而是继续缩小“后端本地直接解读结构 gate”的范围。现在不只是 task action 入口，连 reroute / auto-follow-up / structure phase 这些容易遗漏的路径，也开始围绕 engine workflow contract 对齐。

### 本轮验证

```bash
cd /Volumes/Apple/code/tools/paper
PYTHONPYCACHEPREFIX=/tmp/paper-stage-gates-pycache conda run -n base python -m unittest -v \
  backend.test.test_workflow_atomicity_contract \
  backend.test.test_workflow_stage_state_contract

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```
## 2026-05-14 workflow stage state endpoint contract

继续补 backend contract 防线，明确要求这两个恢复入口都必须带上 workflow stage state：

1. `/backend/test/test_workflow_stage_state_contract.py`
   - 新增 endpoint 级测试：
     - `GET /api/sessions/{session_id}`
     - `GET /api/sessions/{session_id}/structure`
   - 断言：
     - top-level `workflow_stage_state` 存在
     - `session.workflow_stage_state` 也存在
     - 两处 payload 必须一致

2. 目的
   - 防止后续 backend 改动后，只在内部 helper 里计算了 stage state，却忘记把它真正暴露给 session/structure 恢复接口。
   - 这也是排查线上“接口仍未返回 workflow_stage_state”时的本地 contract 基线。

验证：

```bash
cd /Volumes/Apple/code/tools/paper
PYTHONPYCACHEPREFIX=/tmp/paper-stage-gates-pycache conda run -n base python -m unittest -v backend.test.test_workflow_stage_state_contract
backend/scripts/setup_backend.sh --check
```

## 2026-05-15 Generated Structure Mismatch Fixture
1. 新增 `backend/test/fixtures/generated_structure_mismatch_summary.json`，把真实错乱样本抽成可复用 artifact fixture。
2. `test_workflow_atomicity_contract.py` 和 `test_workflow_stage_state_contract.py` 现在都复用这份 fixture，固定 `content_children_mismatch` 与 `caption_binding_mismatch` 必须通过 session 恢复和 `/api/sessions/{id}` 透传到 Web。
3. 验证：`PYTHONPYCACHEPREFIX=/tmp/paper-backend-contracts-pycache PYTHONPATH=/Volumes/Apple/code/tools/paper/backend conda run -n base python -m unittest -v backend.test.test_workflow_atomicity_contract backend.test.test_workflow_stage_state_contract`。

## 2026-05-20 上传后自动新建检查报告

用户上传论文后，不再停留在上传页等待手动点击“新建检查报告”。`POST /api/documents` 保存文档记录后会立即创建新的 session，并提交 `parse_document` 任务；返回 payload 兼容原 document 字段，同时新增 `auto_report`、`session_id`、`task_id`，前端据此自动进入结构页跟踪解析任务。

重复文件路径仍保留浏览器端 hash 预检；如果命中既有文档，前端会直接调用 `/api/documents/{document_id}/parse` 创建新的检查报告，避免只展示历史报告列表。

验证：

```bash
cd /Volumes/Apple/code/tools/paper
conda run -n base python -m pytest backend/test/test_parse_progress_contract.py::BackendParseProgressContractTests::test_upload_document_auto_starts_check_report_parse_task -q
conda run -n base backend/scripts/setup_backend.sh --check

cd /Volumes/Apple/code/tools/paper/frontend
npm run build
```

结果：上传自动提交解析任务的契约测试通过，后端 engine contract 通过，前端生产构建通过。

## 2026-05-20 生成完成后保持在论文生成页

定位 session `48668844-f0fc-4485-a567-46283e4a6524` 的页面跳回结构解析问题：分享链接里带有 `stage=structure`，前端从该链接恢复后，`generate_document` / `review_generated_document` / `validate_document` 等异步任务完成时只刷新生成结果和预览，没有重新固定主 tab。结果是用户在生成后仍会留在或回到结构页。

处理结果：

1. 生成任务完成后强制把主阶段设为 `fixes`，并绑定当前 session。
2. 生成后复核、生成稿校验、修复后重跑完成时同样固定到 `fixes`。
3. 后端 workflow state 保持不变；这是前端任务完成后的展示阶段归位问题。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build

cd /Volumes/Apple/code/tools/paper
conda run -n base backend/scripts/setup_backend.sh --check
```

结果：前端生产构建通过，后端 engine contract 通过。

## 2026-05-20 结构复核未完成禁止自动进入后续流程

定位 session `8dbec2c1-6840-46e4-9df3-5d84d0b30ae8` 的结构页问题：后端拿到的结构复核 gate 中 `target_count=1`、`review_count=0`，但 `gate_status=ready`，因此自动提交了规则任务并继续到了后续生成复核。这个状态不是前端展示问题，而是结构 gate 判定过宽。

处理结果：

1. 后端 `structure_ai_review_gate_status()` 增加 `target_count > review_count` 判定，返回 `gate_status=incomplete` 且 `ready=false`。
2. 自动结构复核完成后，`run_structure_ai_review_for_session()` 对未完成复核保持 `structure_ai_review_blocked`，不再自动提交 `run_rules`。
3. 契约测试补齐“结构复核目标未完成不得自动跑规则”的用例。

验证：

```bash
cd /Volumes/Apple/code/tools/paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_workflow_atomicity_contract.py backend/test/test_parse_progress_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-incomplete-structure-gate-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/services/parse_tasks.py backend/app/api/session_utils.py
```

结果：后端结构 gate 与解析流程契约测试 `31 tests OK`，相关后端文件编译通过。

## 2026-05-21 恢复章节内容结构复核门禁

结构识别阶段重新串接两层复核：先跑整体章节结构复核，确认章节/三级标题边界；当章节结构复核 ready 后，再跑章节内容结构复核。章节内容复核仍然属于结构识别阶段，它比较“当前局部内容结构树”和“规则局部结构树”，并结合 AI 返回的局部结构树判断是否需要人工复核。

处理结果：

1. `run_structure_ai_review_for_session()` 在章节结构复核无阻断后继续调用 `review_structure_content_batch()`，生成 `chapter-content-ai-review.json/md`。
2. 两类复核结果合并到同一个 `session.structure_ai_review_gate`，内容复核产生的差异同样以 `结构阻断` 问题展示，不会提前进入规则检查。
3. 内容复核 review 继续写入 `session.structure_ai_reviews`，前端结构识别页可复用现有人工复核列表展示当前结构、规则结构和 AI 结构 diff。
4. 若章节结构复核未完成或阻断，则不会启动内容复核，避免在错误章节边界上做局部内容判断。

验证：

```bash
cd /Volumes/Apple/code/tools/paper
PYTHONPYCACHEPREFIX=/tmp/paper-content-review-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m py_compile backend/app/services/parse_tasks.py backend/test/test_parse_progress_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-content-review-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m unittest backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_parse_success_runs_structure_ai_review_before_rules_when_enabled backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_incomplete_structure_ai_review_blocks_auto_rules backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_content_structure_ai_review_blocks_auto_rules
```

结果：章节内容复核通过时自动进入规则检查；内容复核存在差异时停留在结构识别 gate，规则任务不会启动。

### Review 修正

补齐内容复核门禁的两个边界：

1. 内容复核 batch 被阻断但没有返回局部 review 项时，后端生成 `structure-content-ai-review:batch` synthetic issue，避免再次出现“结构阻断但问题列表为空”。
2. 内容复核 review 以 `content:<review_id>` 存入 `session.structure_ai_reviews`，避免覆盖同一路径下的章节结构复核记录；应用时会同时识别 `content:` 前缀并解除对应 gate issue。

验证：

```bash
cd /Volumes/Apple/code/tools/paper
PYTHONPYCACHEPREFIX=/tmp/paper-content-review-fix-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m py_compile backend/app/services/parse_tasks.py backend/app/api/sessions.py backend/test/test_parse_progress_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-content-review-fix-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m unittest backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_parse_success_runs_structure_ai_review_before_rules_when_enabled backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_content_structure_ai_review_blocks_auto_rules backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_incomplete_content_structure_review_creates_visible_gate_issue
backend/scripts/setup_backend.sh --check
```

结果：目标契约测试通过，后端 preflight 通过。

### 结构复核失败状态落盘

针对结构页仍显示 `structure_ai_review_running`，但后台任务实际已失败的问题，补齐结构 AI 复核失败落盘：

1. 章节结构复核或章节内容复核抛异常时，session 状态写为 `structure_ai_review_failed`。
2. `session.structure_ai_review_gate` 写入可见的 `structure.ai.review_failed` 阻断 issue，前端问题列表不再为空或一直显示运行中。
3. 内容复核 synthetic issue 逻辑优先保留引擎/失败流程已生成的 `issues`，避免把真实失败原因覆盖成“未返回局部 review 项”。

验证：

```bash
cd /Volumes/Apple/code/tools/paper
PYTHONPYCACHEPREFIX=/tmp/paper-backend-failed-review-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m py_compile backend/app/services/parse_tasks.py backend/test/test_parse_progress_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-backend-failed-review-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m unittest backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_incomplete_content_structure_review_creates_visible_gate_issue backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_failed_content_structure_review_marks_session_failed_with_visible_gate_issue backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_parse_success_runs_structure_ai_review_before_rules_when_enabled
backend/scripts/setup_backend.sh --check
```

结果：结构 AI 复核失败会在 session 中形成可见 gate issue；目标契约测试和后端 preflight 通过。

### Workflow 状态覆盖修正

继续检查同一链接时发现，session 已有本地 `structure_ai_review_gate=blocked` 后，engine workflow snapshot 仍可能报告 `structure_ready=true`。这会造成前端一边看到结构失败，一边又认为可进入规则阶段。

处理结果：

1. `workflow_stage_state()` 合并 engine 状态时，如果本地结构 AI gate 存在且未 ready，则本地 gate 优先。
2. 结构失败时强制 `current_stage/recommended_stage=structure`，`allowed_stages=["structure"]`。
3. rules/fixes blockers 补入 `structure_review_pending`，避免规则阶段误开放。

验证：

```bash
cd /Volumes/Apple/code/tools/paper
PYTHONPYCACHEPREFIX=/tmp/paper-workflow-failed-gate-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m py_compile backend/app/api/session_utils.py backend/test/test_workflow_stage_state_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-workflow-failed-gate-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m unittest backend.test.test_workflow_stage_state_contract.WorkflowStageStateContractTests.test_blocks_rules_until_structure_ready backend.test.test_workflow_stage_state_contract.WorkflowStageStateContractTests.test_local_structure_review_failure_overrides_engine_ready_state backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_failed_content_structure_review_marks_session_failed_with_visible_gate_issue
backend/scripts/setup_backend.sh --check
```

结果：本地结构 gate 失败会覆盖 engine ready 快照，工作流停留在结构页。

### 结构标题格式化复核降噪

后端配合 engine 的 `auto_format_only` 结构复核结果，将这类比较状态归一为 `same`，`structure_review_adjustment.adjustment_scope` 保持 `no_structural_change`。这样历史或新 artifact 即便携带 `auto_format_only` compare status，也不会被 Web 编排层误判为结构变更；标题显示格式仍由 engine 的章节序号/层级/标题正文对比与格式化逻辑负责。

验证：

```bash
cd /Volumes/Apple/code/tools/paper
PYTHONPATH=backend:../paper-formater/src conda run -n base python -m unittest backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_keep_current_structure_adjustment_downgrades_changed_compare backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_auto_format_only_structure_adjustment_is_non_structural
backend/scripts/setup_backend.sh --check
```

结果：后端 adjustment 契约测试 2 项通过；部署脚本 check-only 通过。

## 2026-05-27 Web 编排阶段（与引擎协议对齐）

### 2026-05-27 人工整改改为下载提示

目标：生成稿复检中的人工整改项只作为下载前提示，不再阻断 DOCX 下载。

处理结果：

1. 交付门禁只保留硬阻断：未生成 DOCX、缺少生成复检 artifact、生成结构阻断或结构错位。
2. `new_failed_rule_count`、`unresolved_rule_count`、`source_unchecked_failed_rule_count` 和 `remaining_action_queue` 改计入 `generated_comparison_warning_count`，不再计入 `generated_comparison_blocking_count`。
3. 下载接口继续返回真实 DOCX；preview 摘要用 `ready_with_warnings` 表达“可下载但有提示”。

验证：

```bash
conda run -n base python -m pytest backend/test/test_generated_delivery_contract.py backend/test/test_fixes_contract.py -q
backend/scripts/setup_backend.sh --check
```

结果：后端交付契约测试 4 项通过；setup check 通过。真实 session `62d5ce0e-d2bd-444f-bfbe-433f87df1b0e` preview 返回 `download_ready=true`、`blocking_count=0`、`warning_count=1`，下载接口返回 `200`。

### 2026-05-27 fixes 恢复接口 generated comparison 水合

目标：修复真实 session `62d5ce0e-d2bd-444f-bfbe-433f87df1b0e` 中 `/generated-comparison` 已刷新、但 `/fixes` 返回的 session 摘要仍携带旧签名人工整改队列的问题。

处理结果：

1. `/api/sessions/{session_id}/fixes` 读取 fix queue 前先复用 session generated comparison artifact 水合逻辑。
2. 后端仍只做会话恢复和 artifact 持久化，不解析签名规则、不推断规则语义。
3. 增加契约测试，固定 fixes 入口会用最新 `generated-format-comparison.json` 覆盖旧 `session.generated_rule_comparison`。

验证：

```bash
conda run -n base python -m pytest backend/test/test_fixes_contract.py backend/test/test_workflow_atomicity_contract.py::WorkflowAtomicityContractTests::test_generated_comparison_endpoint_persists_latest_artifact_summary -q
backend/scripts/setup_backend.sh --check
```

结果：目标后端测试 3 项通过；setup check 通过。重启 `paper-backend` 后，真实 session 的 fixes API 不再返回 `signature_asset_import` 或 `manual_input_required`，只剩 `reference_entries.content.cited_in_body`。

### 2026-05-27 ready 结构摘要旧 issue 清理

目标：回归 `real.txt` 中 session `d7ef3b03-4e21-428b-b375-c64163128077` 的完整恢复链路。当前 API 已确认结构 gate ready、生成稿复检 clear、下载 200，但 `workflow_stage_state.gates.structure.summary.content_review.issue_count` 仍保留历史复核中的 1 个已处理 issue，容易让 Web 展示同时出现“结构已通过”和“内容复核仍有问题”的矛盾。

处理结果：

1. 后端在合并 engine workflow state 后，对已 ready 且章节/内容复核 flat issue 计数均为 0 的结构 gate 清理旧嵌套 `chapter_review` / `content_review` issue 摘要。
2. 保留 `resolved_issue_count` 等决策审计字段，避免丢失“曾有问题但已通过决策/当前 normalizer 归零”的证据。
3. 不改 `paper-formater` 结构复核语义，不在 FastAPI 中解释 DOCX 内容；这里只消除恢复摘要的陈旧展示字段。

验证：

```bash
PYTHONPATH=backend:../paper-formater/src conda run -n base python -m unittest -v backend.test.test_workflow_stage_state_contract.WorkflowStageStateContractTests.test_blocks_rules_until_structure_ready backend.test.test_workflow_stage_state_contract.WorkflowStageStateContractTests.test_local_structure_review_failure_overrides_engine_ready_state backend.test.test_workflow_stage_state_contract.WorkflowStageStateContractTests.test_engine_ready_structure_state_removes_stale_nested_review_issues backend.test.test_workflow_stage_state_contract.WorkflowStageStateContractTests.test_engine_ready_structure_state_ignores_stale_local_blocked_review_summary backend.test.test_workflow_stage_state_contract.WorkflowStageStateContractTests.test_engine_ready_structure_state_ignores_stale_running_session_without_active_task
python -m py_compile backend/app/api/session_utils.py backend/test/test_workflow_stage_state_contract.py
backend/scripts/setup_backend.sh --check
```

真实回放：重启本地 8000 后端后，`d7ef3b03...` 的 `/api/sessions/{id}` 返回 `chapter_content_review_issue_count=0`、`content_issue_count=0`、无嵌套 `content_review`，同时保留 `resolved_issue_count=1`；preview `download_ready=true`、`generated_comparison_status=generated_rules_compared`、下载接口 `200`。

### 三主线职责边界（本仓库执行约束）

1. 结构解析主线
- 仍由 `paper-formater` 产出 `content_map/chapter_map/template_map`。
- FastAPI 只负责上传、会话、任务提交、恢复与 artifact 路径。
- 接口目标：`POST /api/documents` -> `POST /api/documents/{document_id}/parse` -> `GET /api/sessions/{session_id}/structure`。

2. 规则检查 + 修复主线
- `POST /api/sessions/{session_id}/rules/run`
- `POST /api/sessions/{session_id}/fixes/propose`
- `POST /api/sessions/{session_id}/fixes/{fix_id}/approval`
- `POST /api/sessions/{session_id}/fixes/{fix_id}/replay`
- 只记录 `fix_plan/fix_artifacts/decision`，不承担规则匹配和 OOXML 改写。

3. 模板生成主线
- `POST /api/sessions/{session_id}/generate`
- `GET /api/sessions/{session_id}/preview`
- `GET /api/sessions/{session_id}/download/{artifact}`
- 复验与下载链路只读展示引擎产物。

### 本轮执行与日志

- 2026-05-27
  - 继续在后端保留三段职责、只读透传策略，不在后端解析规则定义或执行修复 DSL。
  - 与 `paper-formater` 契约文档（rule/fix）保持字段级对齐。
  - 结构 AI 复核采用后若 gate 已 ready，后端自动提交 `run_rules`，trigger 记录为 `auto_after_structure_ai_review_apply`。
  - `run_rules` 继续在同一 session workspace runtime lock 下执行；规则语义仍由 `paper-formater` 提供。

### 本轮完成标准

- 后端不引入任何规则语义解释。
- 每次改动后写入同目录 README 的本轮日志。
- 所有接口变更必须先同步到 `workflow_stage_state` / session 续跑恢复测试。

### 2026-05-27 结果复盘

- 验证命令：`cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check`
- 输出：通过
  - `backend setup ok: 0.136.1 0.46.0 0.0.27 paper web backend`
  - `engine contract: ok`
  - `fix_execution_supported: True`
- 追加验证：
  - `PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_ai_review_auto_submits_rules_when_gate_ready`
- 结论：结构 AI 复核采用后的 Web 编排会自动衔接规则检查；后端只提交任务和持久化 session/task 状态，不解释规则语义。

### 2026-05-27 单项结构复核 apply 边界补测

- 目标：单项复核也走 apply；但只有全部结构复核项清空后才自动进入规则检查。
- 处理：补充后端契约测试，覆盖“单项 AI apply 后仍有其他结构复核项时不提交规则检查”的场景。
- 验证：`PYTHONPYCACHEPREFIX=/tmp/paper-parse-progress-pycache conda run -n base python -m unittest -v backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_ai_review_auto_submits_rules_when_gate_ready backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_ai_review_keeps_structure_stage_when_other_reviews_remain backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_confirmation_auto_submits_rules_when_gate_ready`
- 结果：3 项通过；后端 gate 仍是唯一的规则检查放行依据。

### 2026-05-28 生成稿自动修复问题恢复展示

- 目标：回归真实 fixes 链接 `5dc817de-92c9-49d8-b265-831a309425ef`，生成稿复检 artifact 已有 `formula_caption.numbering.chapter_sequence` 未解决项，但会话恢复摘要把 `remaining_action_queue` 压缩成 `{count: 1}`，前端首屏可能显示“暂无问题”。
- 处理：`/api/sessions/{session_id}` 仍保持轻量化，但对 generated comparison 的展示必要字段保留有限明细：`remaining_action_queue`、`manual_resolution_plan.groups`、结构对比 issue 和规则对比 display item。规则语义不在后端解释，仍只透传 artifact 中的复检结果。
- 验证：`conda run -n base python -m unittest backend.test.test_history_restore_performance_contract backend.test.test_fixes_contract`、`backend/scripts/setup_backend.sh --check`。
- 结果：5 项后端契约测试通过；setup check 与 engine contract 均通过。真实远端 API 已确认 `/generated-comparison` 和 `/fixes` 都含 1 个 `formula_caption.numbering.chapter_sequence` 待处理项。

### 2026-06-01 真实结构复核慢任务诊断

- 目标：检查真实 session `96f0c1c8-3bce-43bf-a441-772a64316ec0` 在 structure 页面看起来卡在 `run_structure_ai_review_batch` 的原因。
- 诊断：结构 AI 复核任务实际已在 `2026-06-01T01:20:01Z` 完成，耗时约 112 秒；慢点是一轮 holistic DeepSeek provider 调用，压缩后的结构复核输入约 11k 字符。后续 `run_rules` 在 `2026-06-01T01:23:09Z` 启动，4 个 AI 规则调用导致任务超过 600 秒 worker deadline；本地进程当时处于外部 HTTPS `SYN_SENT`，不是 parse 或结构锁问题。
- 处理：结构复核编排现在把 engine provider progress callback 写入 task timeline，页面可看到 `ai_provider_call_start/end` 等 provider 阶段；规则任务在 worker deadline 已超时后，会拒绝迟到 engine 结果继续写 session 或提交下游生成任务，避免出现 task failed 但 session 又进入生成链路的分裂状态。
- 验证：`python -m pytest tests/test_structure_chapter_review.py::StructureChapterReviewTests::test_service_review_chapter_structure_batch_forwards_provider_progress -q`、`PYTHONPATH=backend python -m pytest backend/test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_run_rules_does_not_commit_late_result_after_task_timeout -q`、`backend/scripts/setup_backend.sh --check`。
- 后续：规则检查仍需要单独拆分非 AI 规则与 AI 规则 lane，或按 AI 调用数调整规则任务 deadline；本轮先保证 timeline 可解释且超时后不再写入迟到状态。
