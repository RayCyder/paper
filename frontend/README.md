# 2026-05-27 React 前端交付轮（主流程先行）

## 主流程（简洁清晰）

1. 上传 Word（5173）  
2. 自动解析中状态 + 结构树/内容块加载  
3. 用户结构确认（按块 + 按章节）  
4. 规则报告查看（issue card -> evidence -> 风险）  
5. 修复项逐条确认（AI 建议/规则修复）  
6. 生成预览 + 下载（可重跑复验）

## 页面与边界

- `UploadFlow`：仅处理文件上传与任务启动回执。  
- `StructureReviewPage`：结构确认与确认结果提交，不承载规则执行。  
- `RuleReportPage`：只读展示 `issue_view`，不复写规则语义。  
- `FixQueuePage`：区分 `rule_fix` 与 `ai_fix`，每项显示 evidence、风险、用户确认状态。  
- `GeneratePage`：只读展示 preview 与下载授权。
- `UserMarkPanel`：用于报告“人工发现问题 -> 候选转库”。

## UI 指导（用户要求）

- 主区域只保留流程入口与主要卡片；次要日志、诊断、开发者信息折叠。  
- 结构/规则问题支持 “按规则 + 按章节 + 按位置” 过滤。  
- 所有审批动作必须走明确状态机，不出现“未确认自动应用”。

## API 对齐

- 与后端契约固定到 `POST /api/documents`、`POST /api/documents/{document_id}/parse`、`/api/sessions/{session_id}/rules/run`、`/api/sessions/{session_id}/fixes/*`、`/api/sessions/{session_id}/generate`、`/api/sessions/{session_id}/download/*`。  
- 会话恢复优先使用 `workflow_stage_state`，本地回放只做界面补充，不改事实。

## 本轮执行日志

- 2026-06-01：修复真实结构页 `12b2a29ebe105f8e / 84cae8f3-042b-47b7-a4ab-3e5269b7f4dc` 的“采用 AI 结构”失效感。该 session 的 `chapter_structure_phase.ready=true`，但 `gate_status=blocked` 且仍有 1 条内容结构 gate issue；前端此前只看 ready，并且 `extractChapterStructureGateItems()` 优先返回旧 overlay，导致按钮反复提交 `holistic:para-0105`，真正未覆盖的 `paper_structure_tree:chapters[1].sections[2].subsections[1] / 模块硬件选型` 没进入确认 payload。现在结构页使用 `isChapterStructureGateReady()` 同时检查 ready、gate_status 和 issue_count；blocked gate issues 优先于历史 overlay 展示。验证：真实 payload 本地回放指向 `模块硬件选型`，`npm run smoke:structure`、`npm run smoke:structure-page-gate`、`npm run smoke:workflow`。
- 2026-06-01：恢复任务详情的业务阶段展示粒度。`TaskStatusPanel` 仍消费后端完整 `progress_events`，但阶段时间线过滤 AI provider start/end/skipped 调用事件，避免把一个业务任务切成 provider 子任务；任务详情 token 明细不再展示 provider 耗时、provider/prompt 分布或 provider progress facts，只保留 session/task token 数量和业务进度事实。验证：`npm run smoke:task-status-token`、`npm run smoke:workflow`。
- 2026-06-01：修复结构确认后的内容结构 AI 复核子任务展示。`useWorkflowController` 现在从 `/structure-confirmations/apply` 结果读取 `auto_content_review_task_id` 并追踪 `run_structure_content_ai_review_batch`，等该任务完成后再接后端 `auto_rules_task_id`；React 不再在结构 apply ready 时抢跑 `runRules()`，顶部任务面板会稳定显示“AI 复核章节内容结构”。验证：`npm run smoke:workflow`。
- 2026-06-01：收敛结构复核“采用 AI 结构”入口。单条采用和一键采用现在都提交后端结构确认 decision，再调用 `/structure-confirmations/apply`；Web `/structure/ai-review/apply` API 已删除，避免人工确认绕回 engine direct candidate 全树应用。`structure.apply.sequence` 运行锁会在结构应用/规则运行期间禁用单条和批量按钮，避免连点产生重复任务。React 只编排用户动作，不解释 engine hard-fact blocker。验证：`npx tsc --noEmit --pretty false`、`npm run smoke:workflow` 通过。
- 2026-06-01：跟随 engine 的无序号 AI 列表项策略调整，前端 smoke 锁定 `StructurePage` 的不可采用判定只拦截 `list_item_not_natural_paragraph` / `reject_ai_structure_keep_current`。`unnumbered_ai_list_item` 由 engine 表达为默认保留当前但可人工采用，React 不解释列表语义。验证：`npm run smoke:workflow`、`npm run build` 通过。
- 2026-05-31：检查真实生成稿复核链接 `67f8a2d52c62ae41 / 1563834a...` 的任务面板 Token 展示。当前 `review_generated_document` 任务本身无 token，历史 AI token 与 session 总 token 同时露出会造成误读；任务面板折叠摘要现在只显示 session 级 `本报告 Token ...`，阶段/单任务 token 留在展开后的任务时间线和选中任务详情。React 只读消费后端 `token_usage_summary`。验证：`npm run smoke:task-status-token`、`npm run smoke:workflow`、`npm run build` 通过。
- 2026-05-30：结构复核 diff 增加 git-like 附近区块展示。`StructurePage` 现在从 engine contract 已返回的 `shared_source_content.source_blocks/paragraphs` 中按 `block_index` 取变更块前后最多 2 个上下文块，作为 neutral diff 行显示；before/after 变更内容保持完整，角色定位仍在右侧 rail。React 只读展示 source blocks，不解释结构语义。验证：`npm run smoke:workflow`、`npm run build` 通过。
- 2026-05-30：复查真实结构链接 `350094f1c2f8092b / 170684e0...` 的“采用 AI 结构后无法进入下一阶段”。后端 apply 已被触发但返回 `structure_ai_review_apply_blocked`，根因在 sibling engine 的 AI segment owner 匹配；前端同步补防线，只有 apply 真成功时才把本地 decision 标为已采用 AI 结构，blocked 结果保留结构页状态，避免“已采用但没跳”的假象。验证：`npm run smoke:workflow`、`npm run build` 通过。
- 2026-05-30：检查真实结构链接 `350094f1c2f8092b / 170684e0...` 的统一出错重试入口。前端保持所有页面共享顶部任务面板的唯一 `从失败处继续` 按钮，不在结构页恢复局部重试按钮；任务面板现在接收 session 状态作为兜底，历史恢复时即使任务历史尚未渲染，也能通过同一个按钮调用 `/api/sessions/{session_id}/recover`。恢复状态判定抽到 `src/lib/workflowRecovery.ts`，页面只做展示。验证：`npm run smoke:workflow`、`npm run build`、后端结构 AI 失败 recover 契约测试和 `backend/scripts/setup_backend.sh --check` 通过。
- 2026-05-30：按自动跳转架构 review 的第一刀收敛规则完成后的生成交接。`run_rules` 完成时，前端现在只刷新规则报告、读取后端返回的 `auto_generate_task_id` 并交给任务看板继续轮询；不再从 `useEffect` 主动调用 `generate()`。生成任务创建继续由 backend 自动规则任务编排负责，React 只做展示和任务跟踪。验证：`npm run smoke:workflow`、`npm run build`、后端自动生成契约测试和 `backend/scripts/setup_backend.sh --check` 通过。
- 2026-05-28：先回放 `paper_all/real.txt` 8 条真实 session，`failure_count=0`、`stage_mismatch_sessions=[]`，真实 `2a12ac37...` 仍有 1 个 structured expected/actual 规则问题。前端新增 `npm run smoke:rules`，用 `abstract_en.format.keyword_separator` 的 `Keywords: ...` / `Key Words: ...` fixture 执行 `extractRuleIssues()`，锁定规则页模型直接展示 engine `issue_view` 和 `failure_details` 的 expected/actual，不按冒号解析 `raw_failure`。验证：`npm run smoke:rules`、`npm run build`、`backend/scripts/setup_backend.sh --check`、真实 8-session 回放通过。
- 2026-05-28：先用本地 TestClient 回放 `paper_all/real.txt` 7 条真实 session，session/preview/generated-comparison/download/history 均返回 200。`a0acabcf...` 仍只有摘要/签名源稿或资产 warning，且暂无修正后源 DOCX。本轮补齐修正后源 DOCX 重传后的前端后验收展示：`SessionState` 和生成 workflow 保留后端 `manual_resolution_followup`，`GeneratePage` 只读展示源人工项数量、已清理/仍剩余规则、生成稿新增/结构计数和 post-check 列表。React 不解释摘要、签名或参考文献规则语义。验证：`node frontend/test/generation-lib-smoke.mjs`、`node frontend/test/workflow-ui-smoke.mjs`、`npm run build`、后端 follow-up 契约测试和真实 API 回放通过。
- 2026-05-28：先回放 `paper_all/real.txt` 7 条真实 session，均可 session/preview/generated-comparison/download；`0d7e88d8...` 和 `a0acabcf...` 仍是人工源稿/资产 warning。前端本轮固化真实 generated session 恢复后在线预览块数展示：`GeneratePage` 只读展示后端 `preview.summary.preview_item_count`，在交付状态和下载状态中显示“在线预览”计数，避免恢复后 API 可下载但页面看不到预览规模。验证：`node frontend/test/workflow-ui-smoke.mjs`、`npm run build`、`backend/scripts/setup_backend.sh --check` 通过。
- 2026-05-28：继续真实 session `0d7e88d8-6331-40f2-90bf-5c45fa9caeb0` 的参考文献人工整改历史恢复回归。前端 `generation-lib` smoke 现在覆盖 `manual_reference_citation_update` 组，要求历史恢复 payload 保留“人工补齐正文引用”的 rule id 和 post-check；React 仍只读展示后端摘要，不自行判断正文引用是否应补写。验证：`node frontend/test/generation-lib-smoke.mjs`、`npm run smoke:workflow`、真实 API 回放、`backend/scripts/setup_backend.sh --check` 通过。
- 2026-05-28：继续真实 session `a0acabcf-9eb3-48d9-854f-4f429cad8f8e` 的人工整改重传闭环。前端从生成复检页进入“上传修正后的源 DOCX”时，现在把当前 session/token 作为 `manual_resolution_source` 保存，并在新上传或重复文件新建检查报告时传给后端；后端持久化 engine `manual_resolution_plan` 摘要后，后续会话可追溯本次重传对应的摘要/签名整改组。React 仍只读传递上下文，不解释规则语义、不自动改写正文或生成签名资产。验证：`npm run smoke:workflow`、`npm run build`、真实 API 回放、`backend/scripts/setup_backend.sh --check` 通过。
- 2026-05-28：继续真实全流程下载就绪回归。`a0acabcf-9eb3-48d9-854f-4f429cad8f8e` 当前仍有 5 个人工整改提示但无新增问题/结构阻断；前端原先会用 `workflow.generated` 兜底启用下载按钮，可能绕过后端 `preview.summary.download_ready`，且刷新预览成功后仍可能残留旧 `session not found or expired` notice。现在 `App.tsx` 和 `GeneratePage` 都只按后端 preview 下载授权启用 DOCX 链接，已有当前 session 时隐藏 stale missing-session 噪声，人工整改项继续只读展示。验证：`npm run smoke:workflow`、`npm run smoke:generation`、`npm run build`、`backend/scripts/setup_backend.sh --check` 通过。
- 2026-05-27：修复真实 session `b75f7cc2-51be-4c24-94d6-b6c03b574f62` 的结构复核列表文案不清问题。前端现在把 `review_overlay`/`regex_only_diff` 等内部字段转换为“局部结构候选对比”“图/表/题注结构”“当前结构与 AI 候选存在差异/与规则候选一致”等可决策摘要，并在 tree-first 与 overlay 两条恢复路径中统一处理；列表不再暴露 `source_markdown`、`field_changed`、`regex_only_diff` 或 `review_overlay`。验证：真实 URL Browser 回放通过，console 无相关错误；`npm run smoke:workflow`、`npm run build` 通过。
- 2026-05-27：补齐前端文档主流程与边界说明，统一前端三主线表达，并标注 `rule_fix/ai_fix` 与 `user mark` 的展示策略。  
- 2026-05-27 复盘：本轮未改功能逻辑，仅补充文档；同步记录后端 `setup check` 已通过（`backend setup ok` / `engine contract: ok`），为下一步前端 smoke 清单提供基础。
- 2026-05-27：继续真实 session `a0acabcf-9eb3-48d9-854f-4f429cad8f8e` 的人工整改上传闭环。真实 API 回放仍为 5 个人工门禁、0 个新增问题，预览和直接下载继续被后端阻断；前端现在从“上传修正后的源 DOCX”进入上传页时保留 engine `manual_resolution_plan` 摘要，提示本轮人工项数量和分组，重传后仍走既有上传、解析、规则检查、生成和复检流程。验证：`npm run smoke:workflow`、`npm run smoke:generation`、`npm run build`、后端 generated delivery 回归和 `backend/scripts/setup_backend.sh --check` 均通过。
- 2026-05-27：继续真实 session `a0acabcf-9eb3-48d9-854f-4f429cad8f8e` 的人工整改复核门禁链路。生成复检页现在通过 `lib/generation` 解析 engine `manual_resolution_plan`，在人工整改卡片中展示每组 `rule_ids` 与 `post_checks`，让用户在重传源 DOCX 或回到规则检查前看到成功标准。React 只读展示 contract，不解释签名/摘要规则，不自动生成签名或改写正文。验证：真实 API 回放仍为 5 个人工项、0 个新增问题、下载阻断；Browser 本地回放显示 rule id 和复核门禁，点击“回到源规则检查”可切换到规则页且 console 无错误；`npm run smoke:generation`、`npm run smoke:workflow`、`npm run build`、`backend/scripts/setup_backend.sh --check` 均通过。后续继续细化受控源 DOCX 重传/签名资产导入闭环。
- 2026-05-27：继续真实 session `a0acabcf-9eb3-48d9-854f-4f429cad8f8e` 的人工整改门禁链路。真实 API 回放仍为 5 个人工项、0 个新增问题、下载阻断；生成复检页的“人工整改路径”现在提供“上传修正后的源 DOCX”和“回到源规则检查”入口，引导用户把签名资产/签名文本/摘要改写带回既有上传解析和规则复检流程，不在 React 层解释或自动修复语义。验证：`npm run smoke:workflow`、`npm run build`、`backend.test.test_generated_delivery_contract`、`backend/scripts/setup_backend.sh --check` 均通过。后续继续细化签名资产导入和摘要改写审批闭环。
- 2026-05-27：继续真实 session `a0acabcf-9eb3-48d9-854f-4f429cad8f8e` 的生成稿复检链路。前端现在只读展示 engine `manual_resolution_plan`，把剩余 5 个人工项分成“人工改写摘要或关键词”“补齐签名图片资产”“补齐签名区固定文本”，并保留下载风险未清状态。验证：`npm run smoke:workflow`、`npm run smoke:generation`、`npm run build`、`backend/scripts/setup_backend.sh --check` 通过；真实 API hydration 返回 manual plan 5 项、preview `download_ready=false`。
- 2026-05-27：结构解析页“一键保留原结构 / 一键采用 AI 结构”改为自动提交结构确认并进入规则检查；已进入 `rules/fixes` 或结构应用已 ready/applied 时锁定结构决策按钮。验证：`npm run smoke:workflow`、`npm run build`、`backend/scripts/setup_backend.sh --check` 均通过。
- 2026-05-27：修复真实结构页进入后续阶段后看不出最终采用方案的问题。后端 `/structure` 现在会从 `structure-confirmation.json` 回填 decisions，前端按已持久化 decision 显示“最终采用：原结构 / AI 结构 / 默认”，并让两个锁定按钮的选中态互斥。验证：`npm run smoke:workflow`、`npm run build`、后端结构恢复回归测试、`backend/scripts/setup_backend.sh --check` 通过；浏览器复测真实 session 显示 2 条“最终采用：AI 结构”。
- 2026-05-27：继续验证真实 fixes 阶段 session `d7ef3b03-4e21-428b-b375-c64163128077` 的生成后对比/下载链路。生成稿结构已对齐，但剩余 4 个签名文本/签名图片规则组合需要人工补齐；前端对比报告现在把缺失签名项定位到“独创性承诺签名区 / 版权使用授权书签名区”，不再伪造“块 0”，并把推荐处理动作显示给用户。下载入口改为同时满足 DOCX 产物存在和生成后对比无阻断风险才可交付下载；真实 artifact 离线复核显示 8 个具体签名缺失项均可见。验证：`npm run smoke:generation`、`npm run smoke:workflow`、`npm run build`、`backend/scripts/setup_backend.sh --check`、`git diff --check` 均通过。
- 2026-05-27：同一真实 session 的下载门禁下沉到后端 `/preview` 与 `/download` 授权；前端仍只消费后端 preview 与 generated comparison 状态，不新增签名规则语义。真实本地 API 复核显示后端预览 `download_ready=false`，直接下载返回 `409`，与页面“风险未清”一致。
- 2026-05-27：真实 structure session `0d7e88d8-6331-40f2-90bf-5c45fa9caeb0` 的后端 workflow state 恢复摘要修正后，前端继续只读消费 `workflow_stage_state`，不在 React 层判断旧 artifact 是否过期。验证：`npm run smoke:workflow`、`npm run build`、`backend/scripts/setup_backend.sh --check` 通过；真实 API 不再返回 content review issue `0/2` 矛盾摘要。
- 2026-05-27：继续真实 session `a0acabcf-9eb3-48d9-854f-4f429cad8f8e` 的生成稿复检链路；当前 artifact 已收敛到 5 个人工门禁规则，但对比表只显示“仍未解决”，没有把 engine-owned `fix_gate` 明确呈现。前端现在只读展示行级门禁标签：签名图片为“需人工批准 / 补齐签名资产”，英文摘要关键词为“需人工批准 / 人工改写摘要/关键词 / 可由 AI 给出建议”，不在 React 层自动生成正文或签名资产。验证：`npm run smoke:generation`、`npm run smoke:workflow`、`npm run build` 通过；真实 session 浏览器回放显示 10 个展开后的人工处理行均带门禁标签且 console 无错误。后续：补齐真正的人工导入/重传闭环前，生成稿下载仍必须保持风险未清。

# web frontend

## 2026-05-30 论文修复运行中提示

本轮把主流程 tab 从“修复论文”统一为“论文修复”，兼容 `fixes` stage 不变。顶部当前可见主流程为：

```text
上传论文 -> 规则检查报告 -> 论文修复 -> 查看对比报告 -> 下载论文
```

论文修复页新增 `repairRunningNotice`：当 `generate_document`、`review_generated_document`、`validate_document` 或 `apply_preview_fixes_and_rerun` 运行时，页面顶部明确提示正在生成、复核、刷新或复跑。该提示只消费 `useWorkflowController` 已恢复的任务运行状态，不读取 artifact 正文、不解释规则语义。

验证：

```bash
npm run smoke:workflow
npm run build
```

## 2026-05-30 结构复核 diff 完整展示

真实结构页 `b7586963a5a96dc0 / 81fa8257-7755-4ef2-aa35-eeced28196a8` 暴露了一个展示问题：块 392 的 SQL 被 AI 从正文识别为代码表，diff 列表只显示前 80 字符，且按钮会压缩 diff 区域，用户看不到完整 before/after。

本轮只改展示层：`StructurePage` 构建红/绿 diff 行时对 before/after 使用完整文本，CSS 让 diff 区域占据卡片主宽度并自动换行。规则含义和是否采用 AI 结构仍由用户决策，前端不推断 engine 语义。

补充：角色定位从正文 diff 中拆出，放到最右侧 `structureCodeDiffRoleRail`。桌面四列为块号、增删符、正文、角色定位；移动端角色轨道折到正文下方。正文列不再追加 `（正文）/（代码表）`，右侧轨道显示 `当前：正文`、`AI：代码表` 和归属/层级短标签。

验证：

```bash
npm run smoke:workflow
npm run build
```

## 2026-05-27 generated-format locator attribution Markdown 展示限制

本轮把后端 `/api/engine-contract` 透传的 generated-format locator attribution Markdown 展示限制 contract 摘要展示在规则库诊断页。前端只显示 engine-owned 定义、schema、来源字段、Markdown 输出数量、boundary fact id 展示上限、溢出标记和原始 JSON 字段，不解析 generated-format comparison artifact 或 failure 字符串。

完成：

1. `frontend/src/types/workflow.ts` 增加 `generated_format.locator_attribution_markdown_display` 类型。
2. `RuleCatalogPage` 的“规则库诊断”新增“生成复检定位 Markdown 展示限制”指标卡。
3. `workflow-ui-smoke` 固定该只读展示契约，避免后续 UI 推断 boundary fact id 截断策略。

验证：

```bash
npm run smoke:workflow
npm run build
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
```

结果：workflow smoke 11 项通过；React/Vite 生产构建通过；后端 setup check 通过，`engine contract: ok`。

## 2026-05-27 media_bindings split provenance contract 展示

本轮把后端 `/api/engine-contract` 透传的 `paper_structure_tree.indexes.media_binding_split_summary` contract 摘要展示在规则库诊断页。前端只显示 engine-owned schema、索引、来源路径、拆分来源、字段计数、index hash 和 checksum，用于人工或离线工具确认媒体绑定拆分来源是否漂移，不读取 `paper-structure-tree.json`。

完成：

1. `frontend/src/types/workflow.ts` 增加 `structure.paper_structure_tree.media_binding_split_summary` 类型。
2. `RuleCatalogPage` 的“规则库诊断”新增“结构树媒体绑定拆分来源”指标卡。
3. `workflow-ui-smoke` 固定该只读展示契约，避免后续 UI 回退到 artifact 解析或隐藏 split provenance contract。

验证：

```bash
npm run smoke:workflow
npm run build
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
```

结果：workflow smoke 11 项通过；React/Vite 生产构建通过；后端 setup check 通过，`engine contract: ok`。

## 2026-05-27 media_split_candidates index contract 展示

本轮把后端 `/api/engine-contract` 透传的 `paper_structure_tree.indexes.media_split_candidates` contract 摘要展示在规则库诊断页。前端只显示 engine-owned schema、候选来源、字段计数、index hash 和 checksum，用于人工或离线工具确认结构树媒体拆分候选索引是否漂移，不读取 `paper-structure-tree.json`。

完成：

1. `frontend/src/types/workflow.ts` 增加 `structure.paper_structure_tree.media_split_candidates` 类型。
2. `RuleCatalogPage` 的“规则库诊断”新增“结构树媒体拆分候选”指标卡。
3. `workflow-ui-smoke` 固定该只读字段，避免后续 UI 回退到 artifact 解析或隐藏 index contract。

验证：

```bash
npm run smoke:workflow
npm run build
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
```

结果：workflow smoke 11 项通过；React/Vite 生产构建通过；后端 setup check 通过，`engine contract: ok`。

## 2026-05-27 paragraph_units split contract 指纹展示

本轮把后端 `/api/engine-contract` 透传的 paragraph unit split 模型指纹展示在规则库诊断页。前端只显示 `split_model_hash`，用于人工或离线工具确认契约漂移，不重新计算 hash 或解析 engine 模型。

完成：

1. `frontend/src/types/workflow.ts` 增加 `split_model_hash` 与 `checksum_algorithm` 类型。
2. `RuleCatalogPage` 的“自然段落拆分契约”指标卡新增“模型指纹”。
3. `workflow-ui-smoke` 固定该只读字段，避免后续 UI 回退到无指纹摘要。

验证：

```bash
npm run smoke:workflow
npm run build
```

结果：workflow smoke 11 项通过；React/Vite 生产构建通过。

## 2026-05-27 table_group 定位证据展示

本轮把 `paper-formater` 规则结果中的 `locator_evidence` 接入规则检查报告的问题卡。前端只展示 engine/backend 已给出的结构定位证据，不重新扫描表格、表题或 failure 字符串。

完成：

1. `frontend/src/lib/rules.ts` 归一化 `locator_evidence`，兼容 issue_view 顶层字段和 raw rule result fallback。
2. `RuleReportDrilldown` 新增“结构定位证据”折叠区，显示来源、table group 候选数、命中表格数和 boundary fact id。
3. `workflow-ui-smoke` 固定该只读展示契约，避免后续退回前端语义推断。

验证：

```bash
npm run smoke:workflow
npm run build
```

结果：workflow smoke 11 项通过；React/Vite 生产构建通过。

## 2026-05-27 paragraph_units split contract 展示

本轮把后端 `/api/engine-contract` 中的 `structure.paragraph_units` 摘要接入规则库诊断页，作为辅助工作区的只读契约展示。前端不读取 `paragraph-units.json`，不判断媒体拆分是否正确，只显示 engine contract 的 schema、split model、边界源、独立对象类型、禁止项和计数字段。

完成：

1. `frontend/src/types/workflow.ts` 增加 `structure.paragraph_units` 类型。
2. `RuleCatalogPage` 的“规则库诊断”折叠区增加“自然段落拆分契约”指标卡。
3. `workflow-ui-smoke` 固定该展示，并同步修正两个已漂移的源码契约断言。

验证：

```bash
node frontend/test/workflow-ui-smoke.mjs
npm run build
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
```

结果：workflow smoke 11 项通过；React/Vite 生产构建通过；后端 setup check 通过，`engine contract: ok`。

## 2026-05-22 Web 前端执行计划（第一轮）

本轮用于把主流程再收口一次，突出“简洁主流程 + 辅助边界”。

主流程（必须保持）

1. 论文上传（本地仅触发解析与会话创建，不做规则判断）。
1. 结构确认（读取引擎结构、确认错误回退，不直接修复语义）。
1. 规则报告（按问题优先展示结果，支持逐条确认）。
1. 修复确认（AI 修复和规则修复分开展示，必须确认后进入应用队列）。
1. 预览与下载（生成稿对比 + 下载）。

前端职责边界

1. 不解析规则定义、不执行修复策略、不做 DOCX 生成。
1. 不实现 AI 判定标准，全部等待后端返回 `decision` 与 `decision_reason`。
1. 提供 3 级导航默认展示，问题列表优先。
1. 所有辅助入口（AI 审计、规则维护、主动标记）放在辅区，不进入主流程主线按钮列。

交互关键要求

1. 结构确认失败或结构阻断时不允许跳到规则报告，显示结构问题并强制处理。
1. 规则报告和修复页默认收起论文预览，问题列表优先。
1. “用户标记”支持正文片段、规则号、严重度提交，并在提交后显示修复候选状态。
1. 预览页同时展示已修复、未修复、新增问题，并支持下载按钮置顶。

本轮前端任务切片（待实现）

1. 对齐会话恢复与 backend stage contract，清理剩余本地 stage 推断。
1. 补齐结构阻断、规则阻断、生成阻断的可见文案，不再依赖开发者调试信息。
1. 增加“规则修复库草稿”页签：展示 `ai_fix`、`rule_fix`、`user_marked_fix` 计划与应用状态。
1. 完成第一版“上传->结构->规则->修复->预览下载”回归文档并写入本文件日志。

每轮执行约束

1. 每次前端内容改动后至少执行 `npm run build` 与 `npm run smoke:workflow`。
1. 后端脚本检查由同轮同步执行 `backend/scripts/setup_backend.sh --check`。
1. 测试目录固定为 `paper/frontend/test`。
1. README 每次提交前补写本节日志。

## 2026-05-22 端到端 Web 流程设计（阶段1）

### 目标

构建最小闭环 UI：上传 Word -> 结构确认 -> 规则报告 -> 用户确认修复 -> 生成预览与下载。UI 默认只展示主流程关键节点，减少冗余信息。

### 端口与运行

- 开发端口：`http://localhost:5173/`
- 后端接口：`http://127.0.0.1:8000`
- 页面优先路径：
  - 上传页（新建任务）
  - 结构确认页（3 级导航 + 主体校验）
  - 规则报告页（分级问题列表 + 证据）
  - 修复与复核页（AI/规则修复分离展示）
  - 预览与下载页（生成稿、对比、下载）

### 体验边界

1. 页面语义简化
  - 按阶段展示当前任务，不重复展示任务执行内部细节
  - 报告列表优先；预览默认折叠
  - 只在用户需要时展开原文 diff/结构树

2. 阶段一致性
  - 阶段决策来自 `paperformater` / backend workflow stage contract
  - 前端不维护独立判定逻辑
  - 用户确认动作必须有明确副作用说明（保留/替换、再生效）

3. 修复链条区分
  - AI 修复：展示建议与置信度，必须用户确认
  - 规则修复：展示可自动/半自动路径，仍需用户确认关键动作

### 交互目标（本轮）

1. 上传后自动进入解析页并展示结构进度
2. 结构确认完成后自动进入规则报告，不依赖用户反复点击
3. 规则报告支持逐项确认
4. 修复后可视化展示“已修复 / 未修复 / 新增”
5. 一键预览生成稿（在线）与下载

### 用户主动标记

- 提供标记入口（正文片段/规则号/严重度）
- 标记提交后触发“候选规则修复”任务
- AI 建议可通过“保留/调整/重做”确认，最终落规则修复库草稿

### 本轮日志

- 时间：2026-05-22
- 完成：
  - 补充前端工作流、页面职责、简化 UI 约束
  - 对齐 `5173` 与 `8000` 的联调边界
- 待续：
  - 与后端恢复协议对齐会话状态
  - 将阶段流转日志接入界面显示
- 复盘：
  - 在 README 先行落地的版本里未直接改动页面实现，先确保交付边界一致
  - 后端校验复盘已通过：`backend/scripts/setup_backend.sh --check`
  - 下一步先补 `paper/backend` 任务接口清单，再同步前端调用契约

### 复核结论（2026-05-22）

- 结论：页面主流程定义方向已明确，可支持“无冗余、按问题优先”的展示策略
- 约束：未进行前端构建校验，需在接口切片完成后执行
- 交付门槛：前端下一增量必须先拿到后端阶段接口快照，再进行组件级实现
- 复核补充：
  - 同日复跑 `backend/scripts/setup_backend.sh --check` 仍通过
  - 说明当前修改面仅为文档层，未产生接口运行期回归

## 2026-05-15 workflow stage contract 收口（frontend 第一轮）

- `useWorkflowController.ts`
  - 删除前端本地 `synthesizeMainWorkflowStageState(...)`。
  - 主流程自动跳转只再消费 backend 返回的 `workflow_stage_state`。
- `App.tsx`
  - `rules/fixes` 的可进入、可停留和 fallback 不再用本地 report/session/task 状态推断放行。
  - 没有 backend stage contract 时，主流程最多停留或回退到 `structure/upload`，不再自行放行 `rules/fixes`。
  - 禁用提示同步改为“等待后端同步 workflow 阶段状态”或“先回结构解析页处理前置门禁”。
- 目的：
  - 让前端不再和 `paper-formater` 并行维护一套阶段状态机。

## 2026-05-15

- 结构阻断从规则检查报告页迁回结构解析页：
  - `RulesPage` 过滤 `结构阻断 / 先处理结构` 问题，只保留真正的规则报告问题。
  - 规则页新增“前往结构解析”提示，把结构前置门禁交回结构解析页统一处理。
  - `StructurePage` 新增“结构阻断”工作区，直接承接规则报告里的结构门禁项，并提供“打开结构复核”动作。
  - 结构解析页文案同步改成主入口口径：先处理结构阻断，再做局部结构复核，最后进入规则检查。
- 验证：
  - `backend/scripts/setup_backend.sh --check`

## 2026-05-15 Web 前端实施计划（主流程与边界）

### 你要的三大任务（按主流程拆分）

1. 论文结构展示与确认  
   - 页面职责：显示解析结果、支持结构确认与转入下一步，不直接参与解析决策。
   - 当前实现：结构确认、问题定位、分享恢复已在既有工作台形态中完成，下一步继续压缩页面杂糅卡片，突出主流程。

2. 规则检查与问题修复治理  
   - 页面职责：展示 `rule-report`、问题联动、修复入口与用户标记入口。
   - AI 与修复治理都作为可执行动作，不在前端解释引擎语义；AI 建议必须通过用户确认再进入应用队列。

3. 模板生成与预览下载  
   - 页面职责：提交修复队列、触发生成、展示生成对比、提供下载。
   - 页面保持 `上传 -> 结构 -> 规则 -> 修复 -> 对比 -> 下载`（`http://localhost:5173/`），API 到 `http://127.0.0.1:8000`。

### 本轮执行动作（对应本次“读取 readme 并形成完整计划”）

- 明确前端只读边界：前端显示/交互，不直接处理规则定义、修复 DSL、生成执行规则。
- 明确 AI 适用范围：AI 用于内容语义复核与建议，确定性修复和规则判定仍依赖后端返回结果与引擎产物。
- 本轮仅同步计划与验收日志，不新增页面代码。

### 本轮结果与验收约定

- 每次内容改动后默认运行：
  - `backend/scripts/setup_backend.sh --check`
  - `npm run build`
  - `npm run smoke:workflow`
- 本轮执行结果（2026-05-15）：`backend/scripts/setup_backend.sh --check` 通过；当前未执行 `npm run build`/`smoke:workflow`（本轮仅记录计划与边界）。
- 后续代码新增将继续优先保证页面“主流程少、边界清晰、无冗余内容”。

## 2026-05-14

- 清理结构解析页：
  - 顶部总览收成一个主状态区，只保留当前状态、确认进度、关键计数和必要动作。
  - 去掉结构页底部的 AI 结构复核摘要 / 最近 AI 结构复核 / 结构分段复核发现等调试式堆叠。
  - 退修标记结果只保留轻量摘要，不再输出两张 JSON 摘要卡。
- 验证：
  - `npm run build`
  - `npm run smoke:workflow`
  - `backend/scripts/setup_backend.sh --check`

## 2026-05-14

- 清理结构复核前端对旧版 AI review 产物的支持：
  - `StructureReviewPage` 现在只接受新的 tree-first 结构复核契约。
  - 缺少 `review_kind + structure_tree_compare + shared_source_content + before/after tree` 的旧记录，不再尝试兜底展示，直接提示用户重新运行结构复核。
  - `StructurePage` 主列表也只消费新的 compare 产物；检测到旧版 review 时，仅提示“重新运行结构复核”。
- 同步补了 smoke 断言，固定“不再回退旧 task artifact / 旧 navigation subtree”的前端行为。
- 验证：
  - `npm run build`
  - `npm run smoke:workflow`
  - `backend/scripts/setup_backend.sh --check`

## 2026-05-14

- 收紧 `StructureReviewPage` 的章节导航复核弹窗：导航型 review 只展示共享正文、复核前子树、AI 子树和紧凑差异结论，不再在 review 数据异步补齐后回退到旧的 verbose 调试卡片布局。
- 验证：
  - `npm run build`
  - `npm run smoke:workflow`

## 技术选型

前端采用 React + Vite。第一阶段重点是工作台式交互，不做营销页。

## 前端业务使用指引

适用对象：论文格式化工作台的操作人员、评审人员和调试人员。前端是业务工作台，只负责上传、展示、确认、审批、预览和下载；论文解析、规则判定、AI 调用、修复执行和文档生成均由后端与 `paper-formater` 引擎完成。

### 总体业务目标

工作台把一篇 Word 论文从“待检查文档”推进到“可下载的格式化结果”。核心业务流是：

```text
上传论文 -> 结构解析 -> 规则检查报告 -> 修复论文 -> 查看对比报告 -> 下载论文
```

当前页面基线恢复为六段主流程：论文上传、结构解析、规则检查报告、论文修复、对比报告、下载论文。结构解析是规则检查的定位基础；内容修复仍是论文修复页里的可选确认流程；AI 审计、规则库和主动标记属于辅助工作区。辅助入口默认折叠，但进入任一辅助页面后会自动展开并保留当前页面高亮，避免用户不知道自己位于哪个支撑流程。

主流程页面顶部不再额外展示“当前阶段说明”“推荐操作顺序”“当前步骤边界”或“进入条件”。页面切换统一通过顶部主流程导航完成；当前任务状态统一由全局任务面板展示。

其中“AI 审计”和“主动标记”是支撑流程：

1. AI 审计用于确认 AI 相关规则、证据和修复车道是否具备安全执行条件。
2. 主动标记用于把规则没有覆盖、修复库没有覆盖或用户人工发现的问题沉淀为候选规则和候选修复。
3. 主动标记默认停留在“提交问题”；规则治理模式只用于规则/修复候选入库，页面用阶段条展示导出草案库、样本回放、patch 预览、审阅包、晋级计划、合并包和验收门，不能把这些治理动作放回普通提交问题表单。
4. AI 修复用于内容理解型修复建议，入口在辅助工作区；建议生成后必须回到“修复处理”页逐项确认采用。
5. 顶部任务面板用于跟踪上传解析、规则检查、修复复跑、生成等异步任务；看到页面无结果时，优先查看任务面板。
6. 带 `document_id`、`session_id` 和 `token` 的 URL 可恢复会话，不要公开转发给无关人员。

### 1. 上传论文

业务目的：建立论文会话，让后端解析 Word 论文并生成可展示的结构数据。

上传页只解决入口问题：上传 Word、查看当前论文链接、选择历史检查报告或新建检查报告。解析、规则检查、修复复跑和生成任务状态统一交给顶部任务看板，上传页不再展示单独的三段处理台。

操作方式：

1. 进入工作台后，如果 URL 没有恢复出历史会话，在“上传”页选择 `.docx` 文件。
2. 点击“新建检查报告”后，前端会创建解析流程并触发 `parse_document` 任务。
3. 如果任务异步运行，顶部任务面板会展示解析进度；解析与规则检查完成后进入“论文检查”。
4. 如果同一文件已经上传过，前端会按文件哈希和文档 ID 尝试复用已有文档，并展示历史检查报告。

判断完成：

1. 顶部任务面板显示解析任务完成。
2. 上传页能看到历史检查报告，或新建检查报告后进入论文检查。

常见问题：

1. 检查报告没有内容：刷新任务状态，确认 `parse_document` 与规则检查是否完成。
2. 上传后回到空白状态：用带 `document_id`、`session_id` 和 `token` 的链接重新进入。

### 2. 结构解析

业务目的：查看引擎对封面、摘要、目录、章节、图表、参考文献、附录、签名页等结构的解析结果，并确认哪些解析结果可作为后续规则检查和生成下载的事实基础。规则检查和修复都依赖结构定位，结构错了，后续规则结果也会偏。

操作方式：

1. 先看页面顶部的解析概览，确认内容块、章节数、确认进度和结构状态是否符合预期。
2. 左侧阅读只读论文内容，右侧查看结构树。
3. 对解析正确的结构节点点击接受。
4. 对解析错误、证据不足或需要人工说明的节点点击退修或转为标记。
5. 可使用“接受全部可确认项”快速确认明显正确的结构节点，但结构复杂或论文样式异常时应在结构树中逐项检查。
6. 点击“提交结构确认”后，再进入规则检查。

判断完成：

1. 关键论文结构已经确认。
2. 没有明显章节归属错误、图表标题归属错误、摘要/关键词缺失、签名页误判等问题。

注意边界：

1. 结构确认只提交用户决策，不直接修改 DOCX。
2. “转为标记”只是把结构问题转到标记页形成问题草稿，不会直接入正式规则库。

## 2026-05-06 前端完善计划

前端后续不再以“继续塞更多能力到主流程页面”为方向，而是以“工作台编排清晰、边界清晰、交接清晰”为方向。

固定实施顺序：

1. 主流程只保留上传论文、结构解析、规则检查报告、修复论文、查看对比报告、下载论文。
2. AI 审计、规则库和主动标记继续留在辅助工作区，不回流到主流程页面主体。
3. 前端只消费后端返回的结构、问题视图、preview、状态和下载信息，不解释规则定义或修复 DSL。
4. 页面级复杂派生逻辑继续下沉到 `src/lib/` 与 `src/components/`，避免 `App.tsx` 或单页面组件再次膨胀。

测试目录固定为 `paper/frontend/test`。前端验证优先顺序：

1. workflow smoke 契约检查。
2. 页面/组件纯函数测试。
3. 真实浏览器桌面与移动截图 smoke。
4. 与后端联调的上传到下载闭环 smoke。

### 2026-05-08 六段主流程恢复计划

本轮按用户确认恢复主流程为：

```text
上传论文 -> 结构解析 -> 规则检查报告 -> 修复论文 -> 查看对比报告 -> 下载论文
```

计划：

1. 顶部主流程导航从三入口调整为六段，结构解析重新作为规则检查前的主流程阶段。
2. 规则检查页聚焦报告阅读和修复交接，页面标题统一为“规则检查报告”。
3. 修复页继续以生成修复版论文为主，内容修复作为可选折叠流程。
4. 生成后验收拆成“对比报告”和“下载论文”两个主流程阶段；对比报告优先展示已解决、未解决和新增问题，下载页优先展示下载状态。
5. 保持 AI 审计、AI 修复、规则库、规则详情和主动标记在辅助工作区，不进入主流程导航。
6. 更新 workflow smoke，固定六段主流程、分享链接 stage、修复后对比和下载边界。

### 2026-05-08 六段主流程恢复结果

已完成：

1. 顶部主流程导航恢复为六段：论文上传、结构解析、规则检查报告、修复论文、对比报告、下载论文。
2. `generate` stage 重命名为“对比报告”，新增 `download` stage 展示下载状态和 DOCX 下载入口。
3. 修复页只保留“修复论文”职责，不再内嵌完整对比/下载页；生成修复版论文完成后进入对比报告。
4. 新建解析任务完成后进入结构解析；带 `session_id` 的旧分享链接仍默认进入规则检查报告。
5. 规则检查页标题统一为“规则检查报告”，强调结构解析确认后进入报告和修复交接。
6. Workflow smoke 固定六段主流程、`download` stage、对比报告和下载页边界。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

### 2026-05-08 修复页空问题列表默认窗体

用户指出论文收起后，如果“未解决与新增问题”还没有出现，列表区域显示过空，建议增加默认窗体而不是像未展示。

已完成：

1. `GeneratedIssueTable` 在空列表时仍渲染完整表格窗体。
2. 空态保留“状态 / 位置 / 对象 / 规则与说明”表头，并显示“暂无问题”和具体说明。
3. 增加 `generatedIssueEmptyState` 样式，让论文收起后问题列表仍有稳定边界和最小高度。
4. `workflow-ui-smoke` 和 `mobile-layout-smoke` 增加空态窗体契约断言。

验证：

```bash
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

### 2026-05-08 修复页论文定位支持收起

用户要求进一步支持论文内容收起到左边，问题列表暂时不用支持收起。

已完成：

1. `GeneratedWorkflowPanel` 增加 `paperCollapsed` 状态，桌面默认展开，移动端默认收起。
2. 论文展开时显示“收起论文”按钮；收起后左侧保留竖向“论文”恢复条。
3. 问题列表不增加收起能力，始终可见并保持独立滚动。
4. 移动端恢复条改为横向按钮，避免窄屏竖排按钮占用有效阅读宽度。
5. `workflow-ui-smoke` 和 `mobile-layout-smoke` 增加论文收起布局契约断言。

验证：

```bash
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：这次调整恢复了“结构解析”作为规则检查前的主流程节点，也把“查看对比报告”和“下载论文”拆开。内容修复、AI 审计、规则库和主动标记仍保留在可选或辅助路径，不挤占默认交付链路。

### 2026-05-08 结构解析 tab 暂时隐藏结果

用户补充：结构解析仍是主流程事实阶段，但结构复核功能已经融合到规则检查报告，因此顶部暂时不展示独立“结构解析” tab。

顶部当前可见主流程为：

```text
上传论文 -> 规则检查报告 -> 论文修复 -> 查看对比报告 -> 下载论文
```

已完成：

1. 顶部主流程导航暂时调整为：论文上传、规则检查报告、论文修复、对比报告、下载论文。
2. `structure` stage 仍保留，旧链接或内部结构维护动作仍可打开结构页，不删除结构解析能力。
3. 新建解析和解析任务完成后默认进入规则检查报告；结构复核从规则报告中的论文内容和问题定位入口承接。
4. Workflow smoke 固定“结构解析 tab 隐藏但 stage 保留”的契约。

二次分析：这次是导航层收敛，不是取消结构解析。结构解析继续由后端和 `paper-formater` 产出结构事实，规则报告继续消费结构结果并承载局部结构复核。
结构解析仍是后台事实阶段，只是暂时不作为顶部独立 tab。

### 2026-05-08 分享链接 stage 语义修复结果

本轮完善新主流程下的分享链接 stage：

1. URL 读取接受 `stage=compare`，并映射到内部 `generate` stage 打开“对比报告”。
2. 旧链接 `stage=generate` 继续兼容，仍打开“对比报告”。
3. 新生成分享链接将内部 `generate` 写成 `stage=compare`，避免用户看到旧的生成语义。
4. `structure` stage 保留恢复兼容，但新生成分享链接会写成 `stage=rules`，避免进入顶部不可见的结构页。
5. Workflow smoke 固定 `compare/generate/structure` 的读写映射。

二次分析：这次只调整 URL 语义层，不改变内部 stage 状态机。用户可分享的主流程链接现在与可见页面一致：`rules`、`fixes`、`compare`、`download`。

### 2026-05-08 移动端主流程连续编号结果

用户 review 后确认修复移动端主流程数字跳号问题。结构解析仍是后台事实阶段，但顶部可见主流程不应显示 `1/3/4/5/6` 这种内部 order。

已完成：

1. `App.tsx` 中主流程按钮改为按当前可见列表计算 `visibleOrder = index + 1`。
2. `workflowSupport.ts` 的内部 stage `order` 不变，结构解析仍保持 order=2，分享链接、阶段恢复和后台事实语义不受影响。
3. `mobile-layout-smoke` 增加“可见主流程连续编号”契约，固定隐藏结构 tab 后不再暴露跳号。

二次分析：这是展示层修复，不改变状态机。用户看到的是连续的交付路径：论文上传、规则检查报告、修复论文、对比报告、下载论文；结构解析继续作为规则报告背后的事实来源。

### 2026-05-06 引擎契约前端展示计划

本轮前端只消费后端 `/api/engine-contract` 的汇总状态，不读取规则 JSON、不解析修复 Markdown、不判断 DOCX 是否合规。该状态放在“格式规则库”辅助页，因为它属于规则/修复/模板前置条件检查，不属于单篇论文主流程。

执行点：

1. Controller 初始化时静默加载引擎契约。
2. 规则库页展示模板、格式规则、修复 DSL、修复 catalog 和执行器支持度。
3. 用户可手动刷新引擎契约，刷新动作只重新请求后端接口。
4. Workflow smoke 固定该区域和边界文案。

### 2026-05-06 引擎契约前端展示结果

已完成：

1. `useWorkflowController` 新增 `engineContract` 状态和 `loadEngineContract()`。
2. `RuleCatalogPage` 新增“引擎契约健康检查”区域，展示模板、格式规则、修复 DSL、修复 catalog 和执行器支持情况。
3. “刷新引擎契约”与“刷新规则库”分离，避免用户误以为刷新规则库会重新解释当前论文。
4. Workflow smoke 覆盖 `/api/engine-contract` 调用、页面文案和 App 传参。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 15 项通过；Vite build 通过。

二次分析：这次增强的是辅助工作区的环境可诊断性。页面仍只展示后端汇总状态，不读取引擎内部文档、不执行规则、不生成修复队列。

### 2026-05-06 修复 DSL 执行契约前端展示

本轮规则库辅助页增加 `fix_dsl_contract` 展示，用于说明纯文档修复方案如何进入专用执行引擎：

1. 页面新增“修复 DSL 执行契约”面板，展示状态、预览后应用、AI 审批和人工审批数量。
2. 分布区新增“修复审批门禁”和“修复后置复查”。
3. 前端只读消费 `/api/engine-contract`，不解析 Markdown 修复表格、不推断修复能否应用。

### 2026-05-06 顶部任务甘特图需求分析

当前顶部 `TaskStatusPanel` 以文字状态为主：当前/最近任务、进度事实和历史任务列表。它能说明“现在发生什么”，但不能快速表达“任务何时开始、持续多久、是否重叠、卡在哪个阶段”。因此甘特图改造应作为任务状态组件的展示升级，而不是新增一套任务状态系统。

前端需求：

1. 在顶部任务状态区域新增紧凑甘特图，任务行来源仍是 `lastTask + taskHistory` 合并去重后的任务集合。
2. 每行展示任务名称、状态徽标、时间条、起止时间和耗时；运行中任务以 `updated_at` 或当前时间作为临时终点。
3. 时间轴范围按当前任务集合自动计算，最小展示最近 8 到 12 个任务，避免顶部区域过高。
4. 状态颜色沿用现有 `running/completed/failed/blocked/unknown`，不要新增另一套语义。
5. 点击或聚焦某个任务条时，在同一区域展示现有 progress facts 和错误信息；当前实现只保留业务进度事实，AI provider、Prompt 类型和 provider 耗时不再作为任务详情字段展示。
6. 移动端优先横向滚动时间轴；窄屏下可降级为“任务名称 + 状态 + 耗时”的纵向列表。
7. 阶段级甘特图作为后续增强，等后端有 `progress_events` 后再把一个 task 展开为多个阶段条。

### 2026-05-07 顶部任务甘特图实施计划

本轮先实现前端紧凑任务甘特图，不改后端 API，不新增任务状态来源。目标是让上传、解析、规则检查、修复复跑、生成和验收这些后台任务在顶部区域具备时间维度。

执行计划：

1. `TaskStatusPanel` 继续以 `task + history` 合并去重结果为唯一数据源。
2. 新增最多 10 条任务的紧凑甘特图，使用 `created_at`、`updated_at`、`completed_at` 计算起点、终点和耗时。
3. 运行中任务用当前时间作为临时终点，失败、阻断、运行、完成沿用现有状态颜色语义。
4. 甘特图条支持点击和键盘聚焦，被选中的任务在图下方展示现有 progress facts 和错误信息。
5. 移动端使用横向滚动，避免顶部状态区挤压主流程。
6. Workflow smoke 固定甘特图源码契约，避免后续回退为纯文本任务列表。

### 2026-05-07 顶部任务甘特图实施结果

已完成：

1. `TaskStatusPanel` 新增“任务时间线”紧凑甘特图，数据来源仍是 `task + history` 合并去重后的任务集合。
2. 甘特图使用 `created_at`、`updated_at`、`completed_at` 计算任务起止、条形位置和耗时；运行中任务使用当前时间作为临时终点。
3. 条形颜色继续沿用 `running/completed/failed/blocked/unknown` 状态语义，没有新增前端业务判断。
4. 任务条支持点击和键盘聚焦，选中后复用现有 progress facts、错误信息和状态摘要展示。
5. 移动端保持横向滚动，并让选中任务详情改为纵向排列。
6. Workflow smoke 增加 `buildTaskGanttRows`、`selectedGanttTaskId`、`taskGanttBar.running` 等源码契约检查。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build

cd ..
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 单条结构复核正文补齐章节编号并强化高亮

继续优化右侧单条结构复核详情页的正文对比：

1. `StructureReviewPage.tsx`
   - 共享正文基线按 `block_index` 排序，避免边界上下文顺序打乱。
   - 对标题和列表补可见编号：
     - 根标题优先按 `review item path` 推导完整编号，例如 `3.4`
     - 同章的 section/subsection 则按上下文补成 `3.3 / 3.3.1 / 3.4`
   - 这样正文预览会更接近真实论文的标题层级。

2. `styles.css`
   - 变化块增加左侧强调边框。
   - 行内高亮颜色和边缘提示加重，改动位置更容易一眼看出。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-15 生成页去掉重复状态区

继续简化论文生成界面：

1. embedded 生成视图里，原来同时存在：
   - `deliveryActionBar` 的“当前结论”
   - `DownloadReadinessPanel` 的“下载状态”
2. 两者都在表达生成/下载 readiness，视觉上重复。
3. 现在 embedded 场景只保留上方 `deliveryActionBar` 作为唯一状态区。
4. 独立下载页仍然保留 `DownloadReadinessPanel`。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-15 结构页增加 AI 复核显示模式

结构解析页继续收窄主线：

1. 默认仍只展示 `存在变化 / 范围异常` 的结构复核项。
2. 如果本轮 AI 结构复核全部通过，则问题列表默认不展示。
3. 新增单选切换：
   - `仅显示需关注项`
   - `显示全部 AI 结构复核（N）`
4. 这样主线默认不被 35 条通过项占满，但用户仍然可以主动查看完整 AI 复核列表。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-15 生成页可选区继续折叠

继续收窄论文生成/修复主线，保持第一屏只聚焦：

- 生成修复版论文
- 对比结果
- 下载状态

这轮调整：

1. `FixesPage` 的“内容修复建议”在折叠状态下只保留标题。
2. 原来的摘要文案：
   - `可选流程，N 项可确认，M 项已确认`
   挪到展开内容内部，避免默认状态打断主线。
3. `生成诊断 JSON`、`后置复跑计划`、`修复能力诊断` 继续保持默认折叠。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 前端开始改为消费后端 workflow_stage_state

这轮不再继续堆前端本地阶段判断，而是先让 `App` 和 controller 围绕后端给出的阶段状态运行。

1. `src/app/App.tsx`
   - `canOpenMainStage`
   - `canStayOnMainStage`
   - `fallbackMainStage`
   - 现在优先消费 `session.workflow_stage_state` / `structure.workflow_stage_state`。
   - `generate/download` 继续作为 `fixes` 别名处理。

2. `src/app/useWorkflowController.ts`
   - 新增 `mainWorkflowStageState()` / `normalizeMainWorkflowStage()`。
   - 删除旧的：
     - `structure -> rules`
     - `rules -> fixes`
     两段本地自动推阶段 effect。
   - 改成一条统一 effect：当当前处于主流程页面，且没有人工手动切页时，优先跟随后端 `recommended_stage`。
   - `loadTask()` 轮询任务时，额外静默刷新 `/api/sessions/{session_id}`，让最新 `workflow_stage_state` 跟着任务推进同步回来。

3. `src/types/workflow.ts`
   - 增加 `WorkflowStageState` 类型，并挂到 `SessionState` / `StructurePayload` 上。

4. `test/workflow-ui-smoke.mjs`
   - smoke 改成校验新的：
     - `mainWorkflowStageState`
     - `normalizeMainWorkflowStage`
     - `recommended_stage`
     消费路径，不再要求旧的前端本地 `setWorkflowStage("rules")` 推进逻辑。

### 结果分析

这一轮的重点不是改视觉，而是先把“谁来决定当前该停在哪个阶段”收敛。现在前端仍然保留少量任务完成后的本地动作，但主流程的阶段推荐和回退已经开始统一依赖后端 contract，后续继续清理时不需要再围绕零散 effect 补条件。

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

## 2026-05-14 清理过期 lastTask 恢复导致的 artifact not found 报错

针对结构页刷新或恢复 session 后偶发的：

- `artifact not found: <uuid>.json`

这轮把前端的任务恢复链收紧成“缺失任务视为过期缓存”，不再把底层任务 JSON 文件名直接抛给页面。

1. `src/app/useWorkflowController.ts`
   - 新增 `isMissingTaskError()`。
   - `loadTask()` 在遇到 `task not found or expired` 或旧式 `artifact not found: <uuid>.json` 时，直接清空过期的 `lastTaskId/lastTask`，不再把错误挂到 UI。
   - 保留其他真实网络/鉴权错误的可见性。

### 结果分析

这类报错的来源不是当前结构数据本身，而是浏览器缓存或分享链接恢复时仍带着一个已经不存在的 `lastTaskId`。页面启动后会自动轮询 `/api/tasks/{task_id}`；如果后端任务文件已被清理，旧实现会把底层文件缺失直接显示成用户可见错误。现在这类状态会被当成“过期缓存任务”静默回收，不再干扰结构页阶段切换和详情展示。

### 本轮验证

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 梳理 structure -> rules 主阶段回退逻辑

针对“结构解析确认后先跳到规则检查、又被打回结构解析”的抖动，这轮把主阶段逻辑拆成了两层：

1. `src/app/App.tsx`
   - 新增 `canStayOnMainStage()`，专门回答“当前阶段是否还能稳定停留”。
   - 保留 `canOpenMainStage()` 作为导航按钮可点击条件。
   - `rules`/`fixes` 阶段的停留条件不再和导航按钮完全共用，避免后端数据刷新存在短暂空窗时被立即打回 `structure`。
   - `isStructureReadyForRules()` 现在同时识别：
     - `structureApplication`
     - `session.structure_application`
     - `structureConfirmation`
     - 已存在的可用 `ruleReport`

2. 回退路径改成按当前阶段分层处理：
   - `rules` 无法停留时，优先退回 `structure`
   - `fixes/generate/download` 无法停留时，优先退回 `rules`，再退 `structure`
   - 不再一律从任意主阶段直接打回 `structure`

### 结果分析

之前的抖动本质上是两套语义混在一起：

- 导航按钮是否允许点击
- 当前阶段是否允许继续停留

`rules` 阶段尤其容易出问题，因为控制器会在规则任务刚提交或报告刚恢复时先把页面推到 `rules`，但 `App` 里的全局 gate 又用更严格的“按钮可点击”条件立即把它打回 `structure`。现在这两层已经分开，阶段在短暂刷新窗口里会优先保持稳定，不再因为中间态数据未完全回填就来回跳。

### 本轮验证

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 单条结构复核正文改成论文式展示

继续优化右侧单条结构复核详情页的正文显示，不再把左右两侧渲染成普通表格单元格，而是按论文内容语义展示：

1. `StructureContentPreview.tsx`
   - `StackedStructureDiffPreview` 改成论文式 block 渲染：
     - 标题按 `h2/h3`
     - 列表按 `ol/ul`
     - 普通正文按段落
   - 仍保留左右对齐，但阅读体验更接近真实论文。

2. `styles.css`
   - diff 视图从表格样式切到论文式卡片头 + 正文块。
   - 变化项继续用浅色背景和局部高亮表示。

3. `workflow-ui-smoke.mjs`
   - 断言同步改到新的：
     - `.structureDiffPaperPreview`
     - `.structureDiffPaperHeader`
     - `.structureDiffEntry`

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 单条结构复核正文统一锚到共享基线

继续收紧右侧单条结构复核详情页，解决“当前结构正文”和“AI 结构正文”不是同一份内容的问题：

1. `StructureReviewPage.tsx`
   - 内容复核和章节复核两类详情页，正文双表格都优先读取：
     - `suggestion.structure_tree_compare.shared_source_content`
   - 只有缺少共享基线时，才回退到：
     - 当前侧：`raw.target.source_paragraphs`
     - AI 侧：`proposed_segments / task evidence`

2. 这样调整后：
   - 左右两侧先保证是在看**同一段正文**
   - 结构差异主要由上方的 `当前结构 / AI 结构` 摘要条表达
   - 不再出现“正文内容本身就不一致，导致无法判断结构差异”的误导

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 单条结构复核详情页收成 review 工具

继续收紧右侧单条 `AI 结构复核` 详情页，目标是让它更像 review tool，而不是 JSON 调试面板：

1. `StructureReviewPage.tsx`
   - 页头不再突出 `source / path`，改成：
     - 类型标签（章节结构复核 / 正文结构复核）
     - 用户可读标题
     - `target_type + blocks range`
   - 在正文 diff 上方新增轻量结构摘要条：
     - `当前结构`
     - `AI 结构`
   - 把主决策按钮移到正文 diff 下方，直接就地：
     - `采用 AI`
     - `保留当前结构`
   - 高级 JSON 区统一保留，但全部默认折叠。

2. `StructureContentPreview.tsx`
   - `StackedStructureDiffPreview` 的行对齐从“纯按 index”收成：
     - 优先按 `#block`
     - 再按 `blocks a..b`
     - 最后才回退到 meta/text
   - 这样正文 diff 对“插入一行标题 / 多一行 subsection”更稳，不会轻易整块错位。

3. `styles.css`
   - 增加结构摘要条和就地决策条样式。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 结构页问题列表改成结构摘要

继续收紧结构解析页下方的问题列表，不再在列表里平铺正文内容，改成只展示和当前问题直接相关的结构摘要：

1. `StructurePage.tsx`
   - 每个问题卡片改成左右两栏：
     - `当前结构`
     - `AI 结构`
   - 每栏只列结构节点摘要，例如 `4 section [150-151]`、`1 subsection [152-156]`。
   - 保留问题摘要、差异状态和确认动作，去掉列表级正文预览。

2. `styles.css`
   - 新增问题摘要双栏布局样式。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 changed review 回退标题改为论文式编号

继续收紧结构页里 `changed` review 的回退标题展示，避免在后端没有显式 `review_items` 时，把内部 path 直接显示成：

- `chapters[2].sections[3]`

这次改动：

1. `StructurePage.tsx`
   - `fallbackReviewItem()` 不再直接把 `target.path` 当标题。
   - 改为优先按 `path + target.number + target.title` 生成论文式编号标题。
   - 例如：
     - `chapters[2].sections[3] + number=4 + title=详细设计`
     - 会显示成 `3.4 详细设计`

2. 这次也顺手确认了错位来源：
   - review 卡片标题错位，来自前端 fallback 逻辑把内部 path 暴露给了用户。
   - review 正文与标题看起来不完全对齐，则来自 chapter review 的 AI 输入窗口本来就会带前后边界上下文，不只截当前节正文。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 结构摘要编号按层连续显示

继续收紧问题列表里的结构摘要编号展示，避免摘要里出现重复的“第一章”这类错乱编号：

1. `StructurePage.tsx`
   - 根节点优先从结构路径里取稳定序号，例如 `chapters[3].sections[0] -> 1 section`。
   - 子节点不再直接信任 AI 返回的原始编号，统一按当前层级连续编号。
   - 这样问题列表里的摘要会更像：
     - `4 section [150-151]`
     - `1 subsection [152-156]`
     - `2 subsection [157-162]`

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 chapter gate 问题卡缺树节点时也要显示

继续修正结构页的 chapter gate 问题列表。当前 session 里出现了 `gate.issue_count = 1`，但问题卡没有展开内容。原因是：

- `issue.raw.target.path = chapters[3].sections[2]`
- 当前 `paper_structure_tree` 里却没有同 path 的节点
- 前端之前过度依赖树节点补标题和 block range，结果卡片摘要被做空

这轮修正：

1. `frontend/src/lib/structure.ts`
   - `extractChapterStructureGateItems()` 在树节点缺失时，改用 `issue.raw.target`、`source_paragraphs`、`issue.block_indexes` 和 compare 的 shared range 兜底：
     - `review_id`
     - `text`
     - `title_block / start_block / end_block`
   - 这样即使树 path 对不上，chapter gate 问题卡也能正常显示标题和范围。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 结构确认后避免在 structure / rules 间来回跳

继续修正结构确认后的前端自动跳转抖动。问题是：

- `applyStructureConfirmation()` 会先把页面切到 `rules`
- 但紧接着 `App.tsx` 会再次检查 `canOpenMainStage("rules")`
- 如果这时 `session.structure_application` 还没从后端刷新回来，旧逻辑会误判 `rules` 还不能进入
- 页面就会被打回 `structure`

这轮修正：

1. `frontend/src/app/App.tsx`
   - `isStructureReadyForRules()` 不再只认 `structureApplication.gate_status`
   - 当 `structureConfirmation.gate_status === "ready"` 时，也允许进入 `rules`
   - 同时把 `structureApplication.gate_status` / `structureConfirmation.gate_status` 加进主流程 gate effect 依赖，避免状态更新后不重新判定

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 结构摘要改成论文风格编号

继续修正结构页问题列表里的结构摘要展示，不再显示内部格式如 `4 section [-]`，改成贴近论文目录/标题风格的编号：

1. `frontend/src/pages/StructurePage.tsx`
   - 结构摘要优先显示真实标题编号和标题文本，例如：
     - `3.4 详细设计 [193-194]`
     - `3.4.1 章节分配与任务管理模块的实现 [195-198]`
   - `section/subsection` 如果只带局部编号，会自动挂到父级编号上。
   - 如果没有显式编号，再退回到 path 推导出的层级编号。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 结构页不再展示过期 AI review

继续修正结构页的待复核列表。发现一个 session 已经进入：

- `chapter_structure_phase.issue_count = 0`

但 `session.structure_ai_reviews` 里还保留着早先的 `changed` 结果，前端之前会把这些历史 review 继续当成当前待处理项渲染出来。

这轮修正：

1. `frontend/src/pages/StructurePage.tsx`
   - 当页面已经处于 `chapterGateReady = true` 的阶段时，
   - `workspaceAiReviews` 只保留 **当前 `reviewItems` 对应的 review_id**
   - 不再把 session 里遗留的旧 AI review 混进当前工作区

这样当后端已经没有待复核项时，结构页也不会继续显示过期的 `changed` 卡片。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 结构确认项缺失时回退到 changed AI review

继续修正结构页刷新后的空白问题。发现有些 session 已经进入：

- `chapter_structure_phase.ready = true`

但后端返回的：

- `structure_confirmation.review_items = []`

同时 `session.structure_ai_reviews` 里仍有 `changed` 的 tree-first review。此前前端一旦严格只信 `review_items`，刷新后就会出现“没有问题列表”的空白状态。

这轮修正：

1. `frontend/src/pages/StructurePage.tsx`
   - 当页面已经进入 detailed structure review 阶段时：
     - 优先使用后端显式返回的 `review_items`
     - 如果它为空，则回退到 `session.structure_ai_reviews` 里 `compare_status = changed` 的 tree-first review，临时生成确认项
   - 这样刷新后不会把仍待确认的结构差异整块隐藏掉

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 结构摘要根节点编号锚到 review path

继续修正结构页问题摘要的编号。发现 AI 返回的子树根节点常常只带局部编号，例如：

- `number = "4"`

但它实际对应的是：

- `path = chapters[2].sections[3]`

前端此前直接显示局部编号，就会出现：

- `4 详细设计`

而正确展示应当是：

- `3.4 详细设计`

这轮修正：

1. `frontend/src/pages/StructurePage.tsx`
   - 结构摘要根节点优先用 `review item.path` 推导完整层级编号
   - 只有缺少 path 时才退回到子树里自带的局部编号
   - 子节点继续在父级编号下展开，例如 `3.4.1`、`3.4.2`

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 结构页改成逐题平铺复核

按当前产品节奏，结构解析页先收成更直接的“问题列表”工作台，不再让用户在左侧点卡片、右侧看详情：

1. `StructurePage.tsx`
   - 移除左侧选中态和右侧单一详情区。
   - 改成按问题逐条平铺，每个问题都是一个独立卡片。
   - 每张卡片内直接展示：
     - 对比基线
     - 左栏 `当前正文`
     - 右栏 `AI 正文基线`
     - 差异摘要
   - 每张卡片都带单独动作：
     - `确认此项`
     - `标记待回退`
     - `查看详情`
   - 顶部保留 `一键确认结构`，满足批量确认路径。
   - 当仍处于 `chaptermap_review` 阶段时，不再把 `source_scope_mismatch` 之类的问题藏起来；这类骨架问题也会直接平铺出来，方便先看正文边界。
   - 结构解析页顶部不再展示那组统计数字卡，只保留状态说明、进度和操作按钮，避免把复核工作区挤成仪表盘。

2. `styles.css`
   - 新增 `structureIssueStack / structureIssueCard / structureIssueActions` 等样式。
   - 页面视觉从“选择器 + 详情面板”改成更接近 git diff 的逐题审阅列表。

3. `workflow-ui-smoke.mjs`
   - smoke 断言同步切到新的问题列表布局。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 结构页只统计真实结构差异

继续收紧结构解析页的 tree-first 语义，避免把 `source_scope_mismatch` 误展示成“待复核结构差异”：

1. `StructurePage.tsx`
   - `buildStructureWorkspaceItems()` 仍接全部 tree-first compare 结果，但主工作区只保留 `compare_status = changed` 的条目。
   - `source_scope_mismatch` 从主 diff 列表中剥离，只作为“范围异常”计数显示，不再算作“结构差异/待复核”。
   - 当前正文改为直接复用共享内容展示组件，并优先读取 gate issue 自带的 `raw.target.source_paragraphs`。
   - AI 正文基线改为复用共享正文展示组件，直接展示 compare 返回的 shared source baseline。

2. `workflow-ui-smoke.mjs`
   - smoke 断言同步切到 `workspaceCurrentParagraphs / workspaceAiParagraphs` 和共享内容展示组件，移除对旧文本 helper 的依赖。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

结果：workflow smoke 16 项通过；Vite 生产构建通过；后端部署脚本 check-only 通过。

二次分析：

1. 这次只增强顶部任务状态的可读性，不改变后端任务模型，也不引入新的阶段判定。
2. 当前甘特图仍是任务级视图；等后端提供 `progress_events` 后，再把单个任务展开为阶段级条形更合适。
3. 任务时间来源依赖后端持久化时间戳，真实联调时应继续关注长任务超时、AI provider 调用和修复复跑是否能形成连续时间线。

### 2026-05-06 结构解析超时前端判断

本轮后端已将上传/恢复解析默认改为不启用解析 AI。前端侧不需要新增解析逻辑，但任务状态展示应按以下方式解释：

1. `parse_document` final progress 中 `use_ai=false` 是默认稳定路径，不代表系统 AI 功能关闭。
2. 如果用户显式启用解析 AI，顶部任务状态仍会显示 `provider`、`prompt_type`、`timeout`、`elapsed_seconds` 等 progress facts。
3. 如果再次出现 `TaskTimeoutError` 且 `prompt_type` 以 `prose_span:` 开头，应提示这是内容理解型 AI 解析超时，建议关闭解析 AI 或提高后端任务上限。
4. 甘特图改造时应把 `task_timeout` 作为失败条展示，并保留最后一次 `prompt_type`，让用户能看到卡在 AI prose span 而不是 DOCX 基础解析。

### 2026-05-06 结构页 AI 复核替代退修

本轮结构页把结构树节点的“退修”主动作替换为“AI复核”：

1. 二级正文和三级正文节点在结构树中触发 `AI复核`。
2. 表格和图像在论文阅读区块内触发行内 `AI复核`。
3. 复核结果保存到 `session.structure_ai_reviews` 并在结构页展示摘要。
4. 顶部任务面板识别 `review_structure_item` 为“AI 复核结构项”。
5. AI 复核结果不会自动修改结构；用户仍需确认或后续采用建议。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 16 项通过；生产构建通过。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 16 项通过；Vite build 通过。

### 2026-05-06 修复页 DSL 诊断接入计划

本轮把已由后端汇总的 `fix_dsl_contract` 接到“修复处理”页的折叠诊断区。目标是让用户在逐项确认修复前能看到修复 DSL 的审批门禁和后置复查分布，同时保持主流程按钮只做预览、采用、复跑和生成。

执行计划：

1. `App` 向 `FixesPage` 传入 `workflow.engineContract`。
2. `FixesPage` 在“修复能力诊断”中展示修复 DSL 执行契约、审批策略分布和后置复查分布。
3. 页面文案明确这些数据来自后端引擎契约，前端不解释 Markdown 修复表格。
4. `workflow-ui-smoke` 增加源码契约检查。

### 2026-05-06 修复页 DSL 诊断接入结果

已完成：

1. `FixesPage` 新增 `engineContract` 只读输入。
2. “修复能力诊断”新增修复 DSL 执行契约摘要和三组分布：修复审批门禁、修复后置复查、修复执行车道。
3. 主修复页仍不展示 AI 修复按钮，不读取规则 JSON 或 Markdown DSL。
4. Workflow smoke 固定 `fixDslContract?.approval_policy_counts`、`post_check_counts` 和 `execution_lane_counts`。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 16 项通过；Vite build 通过。

二次分析：这次增强的是主修复页的可解释诊断，不改变用户逐项确认修复的流程，也不把规则库维护能力带回主流程页面。

### 2026-05-06 结构页 UI 简化结果

本轮按反馈简化结构解析页和 App shell：

1. 结构解析页删除底部“原始结构 JSON”折叠区，避免普通流程里暴露调试 JSON。
2. App shell 删除底部主流程交接导航，不再显示“上一步 / 当前步骤 / 下一步”。
3. 顶部主流程导航保留，作为页面切换和当前主流程高亮。
4. Workflow smoke 增加防回归断言，确保这两块 UI 不再回来。

### 2026-05-06 结构页状态展示去重结果

本轮继续简化结构解析页的信息层级：

1. App shell 删除“当前阶段说明”和“推荐操作顺序”，顶部只保留主流程导航。
2. 全局任务面板删除内部五步进度条，只保留当前/最近任务、进度事实和历史任务。
3. 结构解析页删除独立“解析任务状态”卡片，避免和全局任务面板重复。
4. 结构概览的“当前状态”仍会在结构未加载时显示最新解析任务标题，用于保留当前状态的轻量反馈。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 16 项通过；Vite build 通过。

二次分析：本轮收束的是状态展示层级，不改变前端状态机、后端 API 或 `paper-formater` 引擎契约。后续如果还要展示更细的 provider、prompt 或对象计数，应继续放在全局任务面板或折叠诊断区，不能重新在结构页生成第二套解析任务卡片。

## 2026-05-06 本轮执行记录

本轮没有继续增加新页面，而是补齐前端阶段约束：

1. README 明确主流程与辅助工作区长期分离。
2. 固定前端验证优先顺序，要求所有页面变更先过 `paper/frontend/test` 契约检查。
3. 把前端职责继续收束为“展示与确认”，不让规则判定和修复执行逻辑回到页面内。

结果分析：

1. 当前前端的主要风险不是缺页面，而是页面说明和流程状态继续扩散到多个位置。
2. 只要维持主流程/辅助工作区分离，并把派生逻辑继续拆入 `lib` 和 `components`，React 侧复杂度仍可控。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
```

结果：14 项 workflow smoke 通过。当前仍未补真实浏览器截图 smoke。

### 2026-05-06 主流程交接导航计划

当前五步主流程已经拆分为独立页面，但页面底部缺少明确的上一步/下一步交接入口。用户在修复列表、规则报告或生成问题表格末尾完成操作后，仍要回到顶部导航判断后续路径。

执行计划：

1. 在 App shell 中新增主流程交接条，只对上传、结构解析、规则检查、修复处理和生成下载展示。
2. 交接条展示上一步、当前步骤和下一步，并用按钮直接切换阶段。
3. 辅助工作区不展示交接条，避免规则库、AI 审计和主动标记混入普通论文处理主线。
4. 样式保持工作台式紧凑布局，移动端改为纵向排列，避免长中文文案挤压按钮。
5. Workflow smoke 增加交接条契约检查。

### 2026-05-06 主流程交接导航结果

已完成：

1. App shell 底部新增“主流程交接”条，只在五个主流程页面展示。
2. 交接条展示上一步、当前步骤和下一步；上一步/下一步按钮直接切换相邻主流程页面。
3. 当前步骤说明复用阶段 `handoff` 文案，避免顶部“当前步骤边界”和底部交接提示出现两套说法。
4. 辅助工作区不展示交接条，仍通过折叠导航进入，保持支撑流程和标准论文处理流程分离。
5. Workflow smoke 增加交接条、主流程展示和辅助页隔离检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 10 项通过；React/Vite 生产构建通过；diff 空白检查通过。未完成真实浏览器截图验证：Vite dev server 在当前沙箱中监听本地端口失败，Codex in-app browser 未发现可用 IAB 后端。

二次分析：

1. 顶部导航适合全局跳转，底部交接条适合页面完成后的顺序推进，两者不会把多个主流程重新混在一个页面。
2. 交接条只依赖 `stages` 定义，因此后续改流程顺序时不会同时修改多个页面组件。
3. 下一步应在真实浏览器环境检查桌面和移动宽度下三列/单列布局，并评估是否需要把下一步按钮加入前置条件提示。

### 2026-05-06 主流程交接条件提示计划

当前关键阻塞点继续聚焦主业务流程体验：底部交接条能把用户带到上一步或下一步，但还不能说明“下一步是否已经准备好”。例如规则页没有生成待修复任务时，用户可以跳到修复处理页，却会看到空队列；结构页没有应用确认结果时，用户跳到规则页也可能无法得到稳定报告。

执行计划：

1. 保持五步主流程和辅助工作区拆分不变。
2. 在主流程交接条中新增“交接条件”提示，基于当前页面已有数据说明需要等待、补动作或可以进入下一步。
3. 上传页关注论文记录、解析流程和结构结果；结构页关注结构确认与应用；规则页关注规则报告和修复队列；修复页关注修复预览、确认采用和复跑；生成页关注生成结果、预览和下载状态。
4. 提示不禁用导航按钮，避免用户无法返回查看历史页面；它只降低误解，不改变流程权限。
5. 更新 workflow smoke，防止后续把条件提示移除或把辅助页纳入主流程交接。

### 2026-05-06 主流程交接条件提示结果

已完成：

1. 主流程交接条新增“交接条件”，在当前步骤下方展示等待、需处理或可继续状态。
2. 上传页能提示“需要上传论文、需要选择解析流程、等待解析完成、可进入结构解析”。
3. 结构页能提示“等待解析结果、需要提交结构确认、需要应用确认结果、可进入规则检查”。
4. 规则页能提示“先完成结构确认、规则检查中、需要运行规则、需要生成待修复任务、可进入修复处理”。
5. 修复页能提示“先生成修复队列、需要生成修复预览、需要应用并复跑、可进入生成下载”。
6. 生成页能提示“需要生成论文、查看生成后验证、可下载 DOCX”。
7. 提示不禁用上一步/下一步按钮，用户仍可查看历史页面和恢复流程上下文。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 12 项通过；React/Vite 生产构建通过；diff 空白检查通过。

二次分析：

1. 该改动让主流程底部不再只是静态导航，而是成为页面完成后的判断点。
2. 条件提示来自已有 controller state，不改变后端任务、规则报告、修复 preview、AI 建议或生成下载逻辑。
3. 真实浏览器仍需检查三列交接条加入条件卡片后，在移动宽度下是否需要进一步压缩文案。

### 2026-05-06 主动标记治理阶段条结果

本轮继续优化辅助工作区，重点是让主动标记的普通问题提交和规则/修复候选治理保持分离。规则治理模式现在不再展示一排并列操作按钮，而是按候选入库顺序展示阶段条。

已完成：

1. `MarksPage` 新增治理阶段模型，顺序为导出草案库、样本回放、patch 预览、导出审阅包、晋级计划、合并包、验收门。
2. 治理模式顶部展示“当前治理阶段”，明确下一步、依赖和产物；没有前置产物的阶段显示为等待前置产物。
3. 每个阶段仍调用原有回调，不改变后端 API、候选 payload 或 `paper-formater` 草案治理产物。
4. `styles.css` 增加治理阶段条样式，桌面为当前阶段 + 阶段卡片双栏，移动端为单列。
5. Workflow smoke 增加主动标记治理阶段条检查，防止治理模式退回纯按钮堆叠。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 11 项通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器桌面/移动截图 smoke。

二次分析：

1. “提交问题”仍服务普通用户，规则治理模式只服务候选入库维护，支撑流程没有混入五步主流程。
2. 当前阶段摘要能解释为什么某些治理动作不可点，比直接禁用一串按钮更容易理解。
3. 后续应在真实数据下检查回放阻断、patch 跳过和验收失败时，阶段状态是否需要更细的错误提示。

### 2026-05-06 规则库只读页目录化体验计划

当前使用指引要求规则库属于辅助工作区，只读参考，不参与上传、结构解析、规则检查、修复处理、生成下载五步主流程。现有规则库页已经独立，但页面仍偏向开发调试：摘要 JSON 和长表格不利于业务用户快速理解正式规则覆盖范围，也没有足够强调“本页不运行当前论文检查”。

执行计划：

1. 修改前先保持本使用指引中的页面边界：规则库页只展示正式格式规则库，不检查当前论文、不生成修复队列、不写规则定义。
2. 页面顶部增加只读目录说明，区分“规则覆盖范围”和“当前论文检查报告”。
3. 将规则库摘要整理为目录分布：分类、执行方式、AI 使用方式和修复覆盖。
4. 将规则条目展示从长表格改为只读卡片，便于长规则描述换行和后续真实浏览器截图验证。
5. 更新 workflow smoke，检查规则库页仍是辅助页面、包含目录分布、保留返回规则检查入口且不出现运行规则/生成修复等主流程动作。

### 2026-05-06 规则库只读页目录化体验结果

已完成：

1. 规则库页顶部说明改为“辅助工作区的只读目录”，并新增“本页只做/本页不做/完成后”三段边界提示。
2. 页面用目录分布替代主要 JSON 阅读：规则库概览、分类目录、执行方式、AI 使用方式和 AI 就绪状态。
3. 规则条目改为只读卡片，长描述自然换行，卡片内展示分类、等级、结构节点、执行策略、AI 使用、就绪状态和修复覆盖。
4. 原始摘要 JSON 仍保留在折叠区，供调试使用，但不再作为页面主体。
5. Workflow smoke 增加规则库页契约，确认规则库页不出现“运行规则”和“生成待修复任务”等当前论文处理动作。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 13 项通过；React/Vite 生产构建通过；diff 空白检查通过。

二次分析：

1. 规则库页继续属于辅助工作区，不展示主流程交接条，也不改变上传、结构解析、规则检查、修复处理、生成下载五步。
2. 后续规则库页应优先展示后端透传的 `summary.definition_valid` 和校验问题数；规则契约由 `paper-formater validate-format-rule-contract` 维护，React 不自行判断规则定义是否合格。
2. 当前论文是否合规仍只由规则检查页和后端报告决定；规则库页只帮助理解规则覆盖和 AI/传统判定边界。
3. 剩余风险：仍需真实浏览器检查桌面双列、移动单列、长规则描述和徽标换行。

### 2026-05-11 结构解析页信息密度计划

用户反馈结构确认页按钮过多、指标松散，页面名称与当前“解析结果审阅”任务不一致。本轮先把主流程页面命名为“结构解析”，并压缩顶部确认区的信息层级。

执行计划：

1. 顶部导航、阶段说明和页面标题统一改为“结构解析”，保留“提交结构确认”作为动作名称。
2. 顶部按钮按常用顺序改为“刷新解析、接受全部可确认项、提交结构确认、应用确认结果、退修项转标记”，弱化内部术语。
3. 将 11 个平铺指标改成解析概览、确认进度和处理状态三组，优先展示内容块、章节数、待复核量、已接受/可确认、需退修、确认状态和派生状态。
4. 低置信度列表改名为“待复核解析项”，没有待复核项时也展示明确空状态，避免用户误以为页面缺内容。
5. 只调整前端展示和 README 指引，不改变 `paper-formater` 的结构解析、确认层 API 或后端任务语义。

### 2026-05-11 结构解析页信息密度结果

已完成：

1. 主流程阶段和结构页面标题统一为“结构解析”，阶段说明改为“审阅解析结果并提交结构确认”。
2. 顶部动作改为“刷新解析、接受全部可确认项、提交结构确认、应用确认结果、退修项转标记”，保留提交确认作为主按钮。
3. 原来平铺的结构指标收敛为三块：当前状态与确认进度、解析概览指标、确认/派生细节。
4. 低置信度列表改名为“待复核解析项”，增加表头、说明文案和 0 项空状态。
5. Workflow smoke 增加结构解析页契约检查，避免页面名称和主动作回退。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：7 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器结构页截图 smoke。

### 2026-05-06 结构解析页移除待复核解析项计划

根据用户反馈，结构解析页不再展示独立的“待复核解析项”列表。结构页应聚焦论文阅读区、结构树、确认进度和提交确认，不再让用户在结构树之外处理第二套复核列表。

执行计划：

1. 从 `StructurePage` 移除 `StructureReviewList` 渲染。
2. 删除不再使用的 `components/structure/StructureReviewList.tsx`。
3. 更新结构阶段文案、进入条件和上传页交接文案，避免继续提示“待复核解析项”。
4. 更新 workflow smoke，要求结构页不得再渲染“待复核解析项”。
5. 不改变结构解析、结构确认、接受全部可确认项、退修转标记、后端 API 或 `paper-formater` 结构确认逻辑。

### 2026-05-06 结构解析页移除待复核解析项结果

已完成：

1. 结构解析页已移除独立“待复核解析项”列表，页面只保留解析概览、论文阅读区、结构树、状态指标和诊断 JSON。
2. `StructureReviewList.tsx` 已删除；结构树继续承担节点级接受、退修和转标记。
3. 主流程阶段文案改为“先看解析概览和结构树、确认章节和图表归属、提交结构确认并应用确认结果”。
4. 入口与交接提示改为审阅论文阅读区和结构树，不再要求用户先处理待复核列表。
5. Workflow smoke 已增加负向检查，防止结构页重新渲染“待复核解析项”。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 14 项通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器结构页截图 smoke。

### 2026-05-06 结构解析页移除底部确认摘要计划

根据用户反馈，结构解析页靠近底部的“确认摘要、确认阻断、派生摘要、派生产物”仍偏调试化，会让用户在结构树确认之后继续阅读第二层原始摘要。本轮继续收敛结构解析页展示，只保留顶部状态指标和必要诊断入口。

执行计划：

1. 从 `StructurePage` 移除确认摘要/确认阻断区块。
2. 从 `StructurePage` 移除派生摘要/派生产物区块。
3. 保留顶部确认状态、派生状态、结构树操作、提交结构确认和应用确认结果按钮。
4. 保留退修标记结果和原始结构 JSON 诊断区，不改变后端 artifact。
5. 更新 workflow smoke，要求结构页不得再渲染这四个底部摘要标题。

### 2026-05-06 结构解析页移除底部确认摘要结果

已完成：

1. 结构解析页已移除底部“确认摘要”和“确认阻断”卡片。
2. 结构解析页已移除底部“派生摘要”和“派生产物”卡片。
3. 顶部状态指标仍展示确认状态和派生状态，用户可以判断是否可进入规则检查。
4. Workflow smoke 增加负向检查，防止这四个摘要卡片回到结构页。
5. 没有改动结构确认、确认应用、派生产物生成、FastAPI API 或 `paper-formater` 引擎逻辑。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 14 项通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器结构页截图 smoke。

### 2026-05-06 上传页解析入口处理台计划

本轮继续沿主流程体验优化推进。上传页是五步主流程的入口，但原页面只有文件选择、论文链接和解析历史，用户不容易判断下一步是选择历史流程、发起解析，还是直接进入结构解析。按本 README 使用指引，上传页只能处理论文入口和解析流程选择，不能提前承载结构确认、规则检查或修复审批。

执行计划：

1. 在 `UploadPage` 增加“上传解析处理台”，按“论文记录、解析流程、结构交接”三段展示状态。
2. 处理台区分等待上传、上传处理中、已有论文记录、需要选择历史流程、尚未发起解析和可交接结构解析。
3. 保留原有文件上传、分享链接和解析历史列表，不改变后端 API、去重、session 恢复或任务轮询。
4. 增加 workflow smoke 检查上传页契约，防止入口页回退为单纯文件输入和历史列表。

### 2026-05-06 上传页解析入口处理台结果

已完成：

1. `UploadPage` 顶部新增“上传解析处理台”，用三段状态解释论文记录、解析流程和结构交接。
2. 上传页在未上传、上传中、已有文档、已有历史流程、已选择 active session 等状态下给出不同下一步提示。
3. 页面仍只负责创建/恢复论文记录、选择解析流程和发起解析；结构确认、规则检查和修复处理仍在后续独立页面完成。
4. Workflow smoke 已覆盖上传处理台文案、状态构造函数和 README 指引。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器上传页响应式截图 smoke。

### 2026-05-11 任务状态工作流化计划

用户反馈顶部 `taskStatus` 展示过多历史任务，不能反映当前执行状态和整个执行流程。本轮将任务面板从历史时间线改为工作流状态面板。

执行计划：

1. 保留当前执行任务卡，优先展示正在运行、排队、失败或最近完成的任务。
2. 增加主流程工作流步骤条：上传解析、结构解析、规则检查、修复处理、生成下载。
3. 每个步骤从会话任务历史中取最新相关任务，显示未开始、进行中、需处理、已完成。
4. 历史任务改为折叠区，不再默认占据顶部主要视觉空间。
5. 保持现有后端 task API 和 controller 状态不变，只调整 React 展示层。

### 2026-05-11 任务状态工作流化结果

已完成：

1. `TaskStatusPanel` 默认优先展示当前 queued/running 任务；没有运行中任务时展示最近任务。
2. 顶部新增主流程状态条：上传解析、结构解析、规则检查、修复处理、生成下载。
3. 每个流程节点从任务历史中取最新相关任务，展示未开始、当前页面、进行中、需处理或已完成。
4. 历史任务时间线移入“历史任务记录”折叠区，保留调试能力但不再干扰当前状态。
5. Workflow smoke 增加任务状态工作流契约检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：8 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器截图 smoke。

### 2026-05-11 规则检查页处理台计划

当前阻塞点继续聚焦主业务流程体验：规则检查页已经从规则库维护中拆出来，但页面顶部仍只有一组动作按钮和指标。用户进入页面后，仍可能把“运行规则”“阅读报告”“生成待修复任务”“进入修复处理”看成并列操作，而不是一个有先后关系的检查流程。

执行计划：

1. 在修改规则页前先按本使用指引确认页面边界：规则检查页只负责运行规则、阅读当前论文检查报告、生成待修复任务，不逐项采用修复，不维护正式规则库。
2. 在 `RulesPage` 中新增“规则检查处理台”，按“检查输入、报告结果、修复交接”三段展示当前状态、下一步和阻断原因。
3. 保留原有主按钮，但让处理台明确提示何时需要先完成结构确认、何时等待规则任务、何时生成待修复任务、何时进入修复处理。
4. 规则库和 AI readiness 仍留在诊断折叠区，不回到主检查流程顶部。
5. 更新 workflow smoke，防止规则页退回为纯按钮堆叠。

### 2026-05-11 规则检查页处理台结果

已完成：

1. `RulesPage` 新增“规则检查处理台”，按“检查输入、报告结果、修复交接”三段展示状态。
2. 检查输入区提示是否已应用结构确认；结构未确认时明确要求回到结构解析页。
3. 报告结果区区分规则检查中、尚未运行、已生成报告，并展示失败/阻断数量。
4. 修复交接区提示是否已生成待修复任务，避免用户直接进入空的修复处理页。
5. 规则库和 AI readiness 继续留在“诊断与高级操作”折叠区。
6. Workflow smoke 增加规则处理台契约检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
git diff --check
```

结果：workflow smoke 12 项通过；React/Vite 生产构建通过；diff 空白检查通过。

二次分析：

1. 规则页现在先解释检查链路，再展示指标和报告 drilldown，用户更容易判断当前该运行规则、读报告还是交接修复。
2. 逐项修复仍只在修复处理页完成，规则页没有重新承载审批台职责。
3. 剩余风险是未运行真实浏览器截图 smoke；需要检查三段处理台在移动宽度下的高度差和长中文换行。

### 2026-05-06 当前步骤边界提示计划

当前阻塞点仍是主业务流程体验：用户看到结构解析、规则检查、修复处理和生成下载时，容易把相邻步骤的动作混在一起。例如在规则页期待逐项修复，在生成页期待继续处理规则库。按本 README 的使用指引，本轮先在主流程导航和页面内容之间增加“当前步骤边界”提示。

执行计划：

1. 在阶段定义中为每个页面补充 `scope`、`outOfScope` 和 `handoff`，分别说明本页只做什么、不做什么、完成后去哪里。
2. `App.tsx` 在阶段说明下方渲染统一的步骤边界栏，主流程页面显示五步处理边界，辅助工作区显示支撑流程边界。
3. 文案只做用户流程说明，不改变后端 API、任务状态、规则报告、修复 preview、AI 审计或生成逻辑。
4. 更新 workflow smoke，防止边界提示和 README 指引回退。

### 2026-05-06 当前步骤边界提示结果

已完成：

1. `workflowSupport.ts` 为每个主流程和辅助页面补充 `scope`、`outOfScope` 和 `handoff`。
2. `App.tsx` 在阶段说明和具体页面内容之间新增“当前步骤边界”栏，统一展示“本页只处理、本页不处理、完成后交接”。
3. `styles.css` 增加桌面三列、移动单列的边界栏样式，并保持 6px 半径和现有工作台视觉。
4. Workflow smoke 增加阶段边界字段、边界栏渲染和 README 使用指引检查。
5. 同步修正生成页 smoke 与使用指引：生成下载页当前以“未解决与新增问题”为优先视图，在线预览入口暂时隐藏。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
```

结果：9 个 workflow smoke 检查通过；React/Vite 生产构建通过。

二次分析：

1. 该改动不改变流程顺序，只把页面职责前置展示，适合缓解“规则检查页做修复”“生成页做规则治理”的误用。
2. 固定三段文案比每个页面单独写提示更容易保持一致，也便于后续接入动态前置条件。
3. 仍需真实浏览器截图检查：桌面宽度下三列是否过密，移动宽度下长中文文案是否换行自然。

### 2026-05-05 推荐操作顺序提示结果

本轮继续围绕主业务流程清晰度做小步改造：页面已经按上传、结构解析、规则检查、修复处理、生成下载拆分，但每个页面内部仍需要明确“先做什么、再做什么、何时交接”。因此在“当前步骤边界”之后增加统一的“推荐操作顺序”。

已完成：

1. `workflowSupport.ts` 的阶段定义新增 `actionOrder`，每个主流程和辅助页面都只保留 3 条以内的操作步骤。
2. `App.tsx` 统一渲染“推荐操作顺序”，位置固定在阶段说明和页面内容之间，不让各页面重复实现。
3. `styles.css` 增加紧凑步骤条样式，移动端切换为纵向列表，避免按钮区和正文内容被挤压。
4. Workflow smoke 增加 `actionOrder`、App 渲染入口和 README 使用指引检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：9 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器截图 smoke。

二次分析：

1. “当前步骤边界”负责减少跨页面误用，“推荐操作顺序”负责减少页内按钮误用，两者职责不同。
2. 该改动不改变 API、任务状态、规则报告、修复 preview、AI 审计或生成下载逻辑，仍保持前端只做展示与确认。
3. 下一步应补真实浏览器 smoke：重点看桌面宽度下步骤条是否过密，移动端是否自然换行，以及规则检查到修复处理的 handoff 是否比之前更直观。

### 2026-05-06 生成下载页组件边界计划

按本 README 的使用指引，生成下载页是主流程最后一步，只负责生成、生成后验证、下载前风险提示和下载入口。当前 `GeneratePage` 已独立成页面，但页面内部仍同时承担对比 payload 整理、定位文案拼接和表格展示，后续维护容易把调试字段重新带回主流程。

执行计划：

1. 新增 `src/lib/generation.ts`，把生成后对比 payload 统一转换成“下载前验证行”，优先保留章节、小节、题注、文本片段和角色。
2. 新增 `src/components/generation/` 组件，分别展示生成后验证摘要、产物状态和问题表格。
3. `GeneratePage` 只保留页面标题、主动作和组件组合，不直接解析 `failure_details` 或 raw failures。
4. Workflow smoke 增加生成页组件/派生函数边界检查，防止定位解析逻辑回流到页面主体。
5. 不改变后端 API、任务追踪、下载 URL、在线预览隐藏策略或 `paper-formater` 引擎逻辑。

### 2026-05-06 生成下载页组件边界结果

已完成：

1. 新增 `src/lib/generation.ts`，集中处理生成后对比 payload 到下载前验证行的转换，保留 `failure_details`、章节、小节、题注、文本片段和角色兜底。
2. 新增 `src/components/generation/GenerationStatusCards.tsx`，专门展示“生成后验证”和“产物状态”两块摘要。
3. 新增 `src/components/generation/GeneratedIssueTable.tsx`，复用同一表格展示未解决、新增和已自动解决问题。
4. `src/pages/GeneratePage.tsx` 删除内联 failure 解析和重复表格，只保留主动作、摘要组件、问题组件和诊断 JSON 折叠区。
5. Workflow smoke 已改为检查生成页组件边界和 `src/lib/generation.ts`，防止定位解析逻辑回流到页面主体。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：9 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。

二次分析：

1. 该拆分让生成下载页更像最后一步工作台：用户先看生成后验证，再看问题表格，最后下载；页面不再承载规则诊断和 failure 字符串解析细节。
2. 纯函数边界便于后续补真实 payload 单测，也方便后端在 `failure_details` 增加字段时只改一处映射逻辑。
3. 剩余风险仍是视觉验证：未运行真实浏览器桌面/移动截图，也未用真实 DOCX 生成结果回放长章节名、长题注和长文本片段的换行效果。

### 2026-05-06 修复处理页主动作收敛计划

按本 README 的业务使用指引，修复处理页是主流程第四步，只负责“预览修复、确认采用、应用复跑、交接生成”。当前页面把规则修复预览、AI 证据审计、AI 建议预览、应用复跑和生成论文全部放在同一按钮组，容易让用户把 AI 辅助能力误认为主流程必选步骤。

执行计划：

1. 保留修复处理页为独立主流程页，不改变规则检查页和生成下载页职责。
2. 顶部主动作只保留“生成修复预览、应用已确认修复并复跑、生成论文”，按业务顺序展示。
3. 将“AI 证据审计”和“预览 AI 建议”移入单独的 AI 辅助修复折叠区，说明它只用于内容理解型或规则无法确定性修复的问题。
4. 增加修复处理进度摘要，让用户先看到待处理、可修复、已选择、复跑状态，而不是先看到修复库/AI 诊断。
5. 更新 workflow smoke，防止 AI 辅助按钮重新回到主动作区。
6. 不改变 FastAPI 后端、修复队列 schema、AI evidence audit、AI preview 或 `paper-formater` 修复 DSL。

### 2026-05-06 修复处理页主动作收敛结果

已完成：

1. `FixesPage` 顶部主动作收敛为“生成一键修复预览、应用已确认修复并复跑、生成论文”。
2. 新增“修复处理进度”摘要，前置展示待处理、可预览修复、已确认采用和复跑状态。
3. “AI 证据审计”和“预览 AI 建议”已移入“AI 辅助修复”折叠区，并明确 AI 建议仍需用户确认。
4. 保留修复能力诊断为独立折叠区，避免修复库执行状态干扰普通修复主线。
5. Workflow smoke 增加检查，防止 AI 辅助按钮重新回到主动作区。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 10 项通过；React/Vite 生产构建通过；diff 空白检查通过。

二次分析：

1. 主线动作现在按“预览 -> 应用复跑 -> 生成”排列，用户不需要先理解 AI 审计和修复库诊断。
2. AI 修复仍保留在同页，是因为它服务同一批违规问题；下沉为折叠区比新增页面更小，也不会扩大后端契约。
3. 剩余风险是视觉层：未运行真实浏览器桌面/移动截图，仍需检查按钮换行、进度摘要四列压缩和 AI 折叠区可发现性。

### 2026-05-06 生成下载页收敛计划

按本 README 的业务使用指引，生成下载页是主流程最后一步，只负责生成、预览、下载和下载前风险提示。修复审批已经合并到规则检查页，生成页不应再让用户在生成、修复、规则排查和调试 JSON 之间来回判断。

执行计划：

1. 页面顶部保留“生成论文、刷新预览、下载 DOCX”三个动作，但下方先展示生成前检查和产物状态。
2. 生成前检查只说明未修复或不可修复问题数量、是否有阻断级风险、建议动作，不提供新的修复入口。
3. 产物状态明确展示生成记录、在线预览和下载是否就绪，避免用户把“已生成”误解成“可下载且已通过验收”。
4. 未修复或不可修复问题列表改为下载前风险列表，最多展示 30 条定位和规则来源。
5. 原始生成 JSON 移入“生成诊断 JSON”折叠区，默认收起。
6. 更新 workflow smoke，保护生成页职责不再回退到混合调试面板。

### 2026-05-06 生成下载页收敛结果

已完成：

1. `GeneratePage` 顶部新增“生成前检查”和“产物状态”，把下载前风险、生成记录、在线预览和下载状态从预览区中分离出来。
2. 未修复或不可修复问题改为“下载前风险列表”，每条显示严重级别、修复状态、规则、位置和问题。
3. 已有修复预览但尚未采用/复跑的问题不会被隐藏，状态提示用户回规则页采用并复跑。
4. 在线预览继续作为主区域；未生成时显示明确空状态。
5. 原始生成 payload 移入“生成诊断 JSON”折叠区。
6. Workflow smoke 增加生成页职责检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：8 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器生成页截图 smoke。

### 2026-05-06 辅助入口折叠计划

历史说明：本节的四步方案已被后续“规则与修复主流程拆页”取代。当前以五步主流程取代早期四步方案：上传、结构解析、规则检查、修复处理、生成下载。AI 审计、规则库和主动标记仍是辅助工作区；修复处理是普通论文处理的主流程阶段，不再放在辅助入口里。

执行计划：

1. 顶部导航保持主流程五步常驻展示，按顺序突出上传、结构解析、规则检查、修复处理和生成下载。
2. 辅助工作区改为折叠入口，默认收起；展开后展示 AI 审计、规则库和主动标记。
3. 辅助页面的阶段说明继续标记为“辅助工作区”，并给出返回主流程的建议下一步。
4. 不改变任何后端 API、任务状态、规则报告、修复 preview 或生成下载逻辑。
5. 更新 workflow smoke，检查辅助入口默认折叠和主流程优先展示不会回退。

### 2026-05-06 辅助入口折叠结果

已完成：

1. 顶部导航默认常驻显示主流程五步：上传、结构解析、规则检查、修复处理、生成下载。
2. “修复处理”保留为第 4 步，“生成下载”为第 5 步，避免规则检查和修复审批重新混在同页。
3. AI 审计、规则库和主动标记保留在“辅助工作区”折叠面板内。
4. 辅助页面进入后仍通过阶段说明显示“辅助工作区”和返回主流程的建议下一步。
5. Workflow smoke 增加辅助入口折叠契约检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：9 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器导航展开/折叠截图 smoke。

### 2026-05-06 辅助页当前状态展开结果

本轮继续处理主流程清晰度的细节：辅助工作区默认折叠没有问题，但用户从规则页进入规则库、AI 审计或主动标记后，如果导航仍收起，就会丢失当前页面在导航中的位置感。

已完成：

1. `App.tsx` 为辅助工作区增加 `supportOpen` 状态。
2. 当前阶段属于辅助工作区时，导航自动展开并保留当前辅助页高亮。
3. 用户仍可在主流程页面手动展开或收起辅助工作区；不会把辅助入口重新常驻到主流程旁。
4. Workflow smoke 增加辅助页展开状态契约，防止当前辅助页面被折叠隐藏。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：9 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器辅助页导航截图 smoke。

### 2026-05-06 生成页问题优先计划

按本 README 的生成与下载使用指引，本轮调整生成下载页：当前重点不是在线预览，而是生成后规则对比中的仍未解决问题和新增问题。页面应先帮用户判断是否能下载，而不是先展示预览 iframe。

执行计划：

1. 暂时隐藏生成页的在线预览区域和“刷新预览”按钮。
2. 顶部生成后验证卡片优先展示仍未解决、新增问题和已自动解决数量。
3. 产物状态卡片移除在线预览和预览块数，改为下载状态、问题总数和“预览暂不展示”。
4. 生成后问题清单改为“未解决与新增问题”主面板；已自动解决问题折叠显示。
5. 修复截图中的格式问题：metric 卡片长状态值必须换行，不能横向溢出或遮挡相邻卡片。
6. 更新 workflow smoke，保护生成页不再回退到预览优先。

### 2026-05-06 生成页问题优先结果

已完成：

1. `GeneratePage` 顶部操作只保留“生成论文”和“下载 DOCX”。
2. 在线预览 iframe 和空预览区暂时不渲染；页面文案明确“在线预览暂时隐藏”。
3. 生成后验证卡片改为突出待处理问题总数、仍未解决、新增问题、已自动解决和对比状态。
4. 新增“未解决与新增问题”主面板，下载前优先展示 `仍未解决` 和 `新增问题`；`已自动解决` 改为折叠诊断。
5. `.metric strong` 和生成状态文本增加换行约束，修复长状态值溢出卡片的问题。
6. Workflow smoke 更新为“问题与下载优先”的生成页契约。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：9 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器截图 smoke。

### 2026-05-06 生成页问题定位补充计划

用户反馈“未解决与新增问题”列表没有写清楚出问题的章节、表标题、图标题等辅助定位信息。本轮只改前端展示层：继续消费后端生成后规则对比结果，不改规则引擎、不改修复 DSL。

执行计划：

1. 将问题表格的“来源/失败对象”改成“定位信息/问题对象”。
2. 前端优先读取 `chapter_title`、`section_title`、`caption_text`、`table_title`、`figure_title`、`block_index` 等结构化字段。
3. 当前 payload 没有结构化定位时，从 `failures` 字符串解析 `chapter`、`section`、`block`、`text`、`actual`、`expected` 等信息。
4. 说明列补充失败示例，避免只显示规则描述。
5. 更新 workflow smoke，要求生成页保留定位信息提炼逻辑。

### 2026-05-06 生成页问题定位补充结果

已完成：

1. “未解决与新增问题”和“已自动解决问题”表头改为状态、定位信息、规则、问题对象、说明。
2. 定位信息会尽量显示论文名、章节、小节和块号。
3. 问题对象会尽量显示题注、文本片段、块号、角色、节点和失败对象数量。
4. 说明列会附带失败示例，例如实际值、期望值或规则失败片段。
5. Workflow smoke 增加 `buildIssueLocation/buildIssueTarget`、`caption_text/chapter_title` 和 README 定位指引检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：9 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器截图 smoke。

### 2026-05-06 生成页定位去诊断化计划

生成下载页当前已把“未解决与新增问题”放在下载前主视图，但定位信息仍可能退化成 `块 N`、`节点：table_body` 这类调试字段。按本 README 的使用指引，生成下载页应帮助用户判断章节、图题、表题或文本片段，而不是暴露引擎内部节点。

执行计划：

1. 生成后对比 payload 优先携带 `failure_details` 中的章节、小节、题注、角色和文本片段。
2. 前端主表优先展示可读结构定位：章节、小节、题注、原文片段、对象角色。
3. 块号、节点 ID、失败对象数量只作为诊断兜底或折叠 JSON，不作为“问题对象”的首要文案。
4. 如果只有诊断字段可用，主表显示“需要回到结构解析确认定位”，避免用户误以为块号就是业务定位。
5. Workflow smoke 增加去诊断化契约检查，防止生成页回退为块号/节点优先展示。

### 2026-05-06 生成页定位去诊断化结果

已完成：

1. `GeneratePage` 读取生成后对比 payload 的 `failure_details`，优先从失败明细展示章节、小节、题注、文本片段和角色。
2. “问题对象”列不再主动拼接 `块 N` 或 `节点：...`；这些原始诊断信息保留在“生成诊断 JSON”里。
3. 角色文案从内部 role 映射为“表标题、图标题、表格、图片、代码框、正文段落”等用户可读对象。
4. 如果后端没有提供结构化定位，主表会提示“需要回到结构解析确认定位”，避免将调试字段包装成业务定位。
5. Workflow smoke 补充 `readFailureDetails`、`humanRole` 和结构解析兜底提示检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
git diff --check
```

结果：9 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器生成页截图 smoke。

二次分析：

1. 这次前端仍只消费后端产物，不解释规则库或修复 DSL，符合功能与 Web 框架分离原则。
2. 主流程体验上，生成下载页继续作为最后一步，只展示下载前风险和产物状态，不把用户带回规则库治理。
3. 剩余风险是旧 comparison payload 没有 `failure_details` 时仍只能给出结构解析兜底提示；需要真实样本端到端回放确认新 payload 已被后端写入并恢复到页面。

### 2026-05-06 普通生成后验证契约计划

按新的主流程契约，生成论文不是单纯导出 DOCX，而是通过模板扩充目标论文结构并填充内容，尽量消除源论文的格式问题。生成完成后必须重新解析生成稿、重新运行格式规则，并用源/生成对比报告说明哪些问题自动消失、哪些仍未解决、哪些是生成后新增。

执行计划：

1. 普通“生成论文”任务完成后，后端同时完成 DOCX 验收和生成后规则对比。
2. 前端生成页优先展示对比结果，而不是继续把源论文规则问题当成下载风险。
3. 问题状态分为“已自动解决”“仍未解决”“新增问题”。
4. 规则页的问题卡不再显示“不可自动修复”，没有 DSL preview 的格式问题显示为“生成后验证”或“模板生成预计修复”。
5. 本轮不扩展修复 DSL；内容改写、AI 建议和资产缺失仍走人工确认或辅助入口。

### 2026-05-06 普通生成后验证契约结果

已完成：

1. 后端普通生成接口已从单一生成任务改为生成、验收、生成后规则对比的复合任务。
2. session 同步写入 `generation`、`validation` 和 `generated_rule_comparison`，生成任务 result 返回同一组数据。
3. 前端生成页改为展示“生成后验证”，按“已自动解决、仍未解决、新增问题”呈现对比结果，不再把源论文规则问题直接当作下载风险。
4. 规则页缺少 DSL preview 的问题文案改为“模板生成预计修复”或“生成后验证”，降低用户对“不可自动修复”的误解。
5. Workflow smoke 增加生成后验证契约检查。

验证：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-generate-contract-pycache python3 -m py_compile $(find app scripts -name '*.py' -print)

cd ../frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：后端 Python 编译通过；9 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。

剩余风险：未运行真实浏览器生成页截图 smoke；生成后规则对比依赖 `paper-formater` 产物完整性，真实 DOCX 样本仍需端到端回放。

### 2026-05-06 生成后验证恢复与任务文案结果

已完成：

1. session 恢复时会把已落盘的 `generation`、`validation` 和 `generated_rule_comparison` 回填到生成页。
2. 生成任务状态文案覆盖 `validating_after_generation`、`comparing_generated_rules` 和生成后规则对比结果状态。
3. 生成页状态区域的可访问标签同步为“生成后验证与产物状态”。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：9 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。

剩余风险：未运行真实浏览器刷新恢复 smoke；分享链接恢复生成后验证表格仍需手动点验。

### 2026-05-06 生成复核异步任务计划

生成页仍是主流程最后一步，但生成后的复核不应继续塞在普通生成任务里。用户点击“生成论文”后，前端先追踪 `generate_document`；生成完成并拿到 `review_task_id` 后，任务面板继续追踪 `review_generated_document`，生成页等待复核任务写入 comparison 后展示“已自动解决、仍未解决、新增问题”。

执行计划：

1. 前端保持一个生成入口，不新增复核页面。
2. `useWorkflowController` 在 `generate_document` 完成后读取 `review_task_id` 并切换到复核任务轮询。
3. `review_generated_document` 完成后回填 `GeneratedWorkflowPayload`，刷新预览并保持在生成下载页。
4. `TaskStatusPanel` 把复核任务纳入“生成下载”步骤。
5. Workflow smoke 增加复核任务异步契约检查。

### 2026-05-06 生成复核异步任务结果

已完成：

1. 生成任务 result 支持 `review_task_id` 和 `review_task`。
2. `useWorkflowController` 在 `generate_document` 完成后自动改为追踪 `review_generated_document`。
3. 如果任务历史里出现新的 active 任务，轮询会把它提升为当前任务，避免生成完成后复核轮询中断。
4. `review_generated_document` 完成后，生成页消费其 `validation` 和 `comparison` payload。
5. 任务面板在生成下载步骤展示“复核生成稿”和复核状态。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：9 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。

剩余风险：未运行真实浏览器任务轮询 smoke；真实场景需要确认 `review_task_id` 接力时任务面板不会短暂停在已完成的生成任务。

### 2026-05-06 规则与修复主流程拆页计划

当前关键阻塞点是主业务流程仍有互相干扰：规则检查页既展示论文检查报告，又承载修复预览、逐项采用和复跑动作。按本 README 的使用指引，规则检查应只负责“判断问题和分流”，修复审批应成为单独主流程页，避免用户在同一页面同时理解检查结果和修改决策。

执行计划：

1. 顶部主流程恢复五步：上传、结构解析、规则检查、修复处理、生成下载。
2. 规则检查页只保留运行规则、生成待修复任务、进入修复处理和进入生成；不再显示逐项采用修复或应用复跑按钮。
3. 修复处理页承担生成一键修复预览、AI 证据审计、AI 建议预览、逐项采用、应用已确认修复并复跑和生成论文。
4. 任务状态工作流条与 README 操作顺序同步，把修复处理作为主流程节点而不是辅助工作区。
5. 修复诊断、AI 审计、规则库和主动标记仍留在辅助工作区，避免维护动作干扰普通论文处理。
6. 更新 workflow smoke，防止后续把规则检查和修复审批重新混在一个页面。

### 2026-05-06 规则与修复主流程拆页结果

已完成：

1. 顶部主流程恢复为五步：上传、结构解析、规则检查、修复处理、生成下载。
2. `RulesPage` 删除修复 preview、逐项采用、已确认修复数和应用复跑动作，只保留运行规则、生成待修复任务、进入修复处理和进入生成。
3. `RuleReportDrilldown` 的问题卡不再内联 before/after 修复采用，只显示处理路径，并把用户导向修复处理页。
4. `FixesPage` 改名为“修复处理”，继续承担一键修复预览、AI 证据审计、AI 建议预览、逐项采用、应用复跑和生成论文。
5. `useWorkflowController` 在生成待修复任务和应用修复复跑后停留/回到修复处理页，避免用户被带回规则报告页继续混合操作。
6. Workflow smoke 更新为“规则页 handoff + 修复页主流程”的契约。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：9 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。

二次分析：

1. 规则检查页现在只做“问题判断和分流”，更贴近论文检查报告的心智模型。
2. 修复处理页独立后，before/after、AI 建议和复跑状态不会干扰普通用户理解规则失败原因。
3. 剩余风险是未运行真实浏览器点击和响应式截图 smoke，仍需检查五步导航在移动宽度下的换行、修复页长文本 before/after 和规则页 handoff 按钮状态。

### 3. 运行格式规则

业务目的：用正式规则库检查当前论文是否符合格式要求，并把失败结果转成可定位、可解释的问题列表。

操作方式：

1. 进入“规则”页后，优先点击“运行规则”，等待任务面板中的 `run_rules` 完成；按钮运行中会显示“规则检查中”。
2. 查看当前论文检查指标：通过、失败、阻断、不适用。
3. 在问题列表中按分组处理：结构阻断、内容风险、可规则修复、AI/人工确认、格式与提示。
4. 点击单个问题，查看位置、期望、当前、证据、原因、建议动作和原始规则。
5. 需要排查规则定义时，再点击“查看规则库”进入单独只读页面；不要把规则库页面当成论文检查的主流程。

页面上几个按钮的含义：

1. “查看规则库”：跳转到格式规则库只读页面，不修改论文或规则库。
2. “检查 AI 规则配置”：检查规则库里的 AI 规则是否设计完整，例如 AI 输入证据、输出 schema、人工审批、fallback、fix policy；它不是检查当前论文内容。
3. “运行规则”：真正拿当前论文运行格式检查。
4. “生成待修复任务”：把当前规则问题整理成待审批的修复任务清单，不直接修复论文。
5. “进入修复处理”：跳转到独立修复处理页，逐项预览 before/after 并确认是否采用。
6. “转为标记”：把当前规则问题打包成主动标记草稿，进入标记页补充说明，后续可能形成候选规则或候选修复。

判断完成：

1. 规则检查任务完成。
2. 规则报告已显示具体问题。
3. 对每类问题已经决定处理路径：回结构页修正、进入修复队列、转标记、人工处理或等待 AI 配置。

常见问题：

1. 出现 `missing DASHSCOPE_API_KEY` 或 `missing DEEPSEEK_API_KEY`：说明 AI 规则已经被调度，但后端缺少当前 provider 密钥；配置服务端密钥后重新运行规则。
2. 规则页问题位置不清楚：优先看“位置”“原文片段”“证据”；仍不清楚时转为标记并补充人工说明。
3. “生成待修复任务”不可点：通常是还没有成功生成规则报告。

### 4. 使用 AI 审计

业务目的：判断 AI 能否安全参与规则判定、修复建议或内容理解。它是质量与风险检查，不是正式修复动作。

操作方式：

1. 在规则页点击“AI 规则审计”，或进入“AI 审计”页点击“审计 AI 规则”。
2. 查看 AI 规则 readiness：哪些规则是 deterministic、ai_assisted、ai_primary 或 human_required。
3. 在生成修复队列后，可执行“AI 证据审计”，确认每个 AI 修复任务是否有足够 evidence packet。
4. 可执行“AI 分层审计”，查看任务是规则修复、AI 建议、人工确认还是资产阻断。

判断完成：

1. AI 规则没有缺少关键 contract。
2. AI 修复任务有明确目标定位和证据。
3. 涉及 AI 内容改写的项保留人工确认步骤。

注意边界：

1. 前端不会直接调用 AI provider。
2. AI 审计不会修改论文。
3. AI 审计通过不代表论文规则检查通过，仍需运行规则和复跑验证。

### 5. 修复处理

业务目的：把规则报告里已经定位的违规问题变成可一键修复的候选项。用户逐项查看修复前后内容，确认采用后再应用并复跑验证。

操作方式：

1. 在规则页点击“生成待修复任务”，生成后会进入“修复处理”页。
2. 点击“生成一键修复预览”，查看哪些违规问题可以被规则或 AI 建议修复。
3. 可修复项会显示定位、风险、当前内容、修复后内容和“采用此修复”按钮。
4. 不能修复的违规问题仍保留在列表中，但自动置灰并显示不可修复或未生成预览原因。
5. 对需要 AI 的问题，先点击“AI 证据审计”，再点击“预览 AI 建议”。
6. 对确认采用的项逐个点击“采用此修复”；前端只记录用户确认，不直接修改 DOCX。
7. 点击“应用已确认修复并复跑”，等待后端应用所选 preview、生成中间结果、验收并重新运行规则。
8. 复跑完成后查看应用结果、生成结果、验收结果和规则对比。

判断完成：

1. 已经清楚每个修复项的 before/after 和风险。
2. 用户只采用了确认可应用的修复项。
3. 应用并复跑完成后，阻断项减少或清零。

常见问题：

1. 没有可应用项：查看 skipped 原因，确认修复库是否覆盖该规则。
2. AI 建议为空：先看 AI 证据审计，确认是否缺少证据、目标定位或 provider 配置。
3. 复跑失败：查看任务面板错误和修复页复跑摘要，不要直接下载结果。
4. 想排查修复库覆盖和执行车道时，展开“修复能力诊断”；该区域不是普通审批主流程。

### 6. 主动标记问题

业务目的：把规则库未覆盖、修复库未覆盖或用户人工发现的问题，沉淀为可审核的候选规则和候选修复。

操作方式：

1. 从结构页或规则页点击“转为标记”，或在“标记”页手动填写问题。
2. 补充问题描述、期望结果、实际情况和证据。
3. 点击“生成候选”，由后端分析候选规则和候选修复。
4. 对候选项执行通过、退修或拒绝。
5. 继续执行导出草案库、样本回放、patch 预览、导出审阅包、晋级计划、合并包、验收门。

判断完成：

1. 候选规则/候选修复有清晰证据和样本回放结果。
2. patch 预览可以解释将如何改变规则库或修复库。
3. 验收门通过前，候选项仍是草稿，不进入正式库。

### 7. 生成与下载

业务目的：基于确认后的结构和已审批修复，生成最终论文产物，并在下载前集中判断生成稿是否仍有格式风险。

操作方式：

1. 在修复页或生成页触发“生成论文”。
2. 进入“生成下载”页后先看“生成后验证”，重点确认仍未解决问题和新增问题数量。
3. 再看“未解决与新增问题”清单，逐条确认定位信息、规则、问题对象和说明；定位信息会尽量展示章节、小节、块号、题注和文本片段。
4. 已自动解决的问题默认折叠在诊断区，只用于确认模板生成消除了哪些源论文问题。
5. 再看“产物状态”，确认生成记录、下载状态和生成后对比状态是否就绪。
6. 下载前以未解决/新增问题、验收摘要和规则复跑结果为准；仍有问题时回到源论文、结构解析、规则检查或修复处理继续处理。
7. 点击下载链接获取后端受控产物。

注意边界：

1. 在线预览入口暂时隐藏；下载入口仍来自后端受控 URL。
2. 前端不读取服务器本地路径。
3. 生成成功不等于格式完全通过，必须结合生成后规则对比和验收摘要判断。
4. 生成页不处理修复审批；需要采用修复时回到“修复处理”页逐项确认并复跑。

### 推荐操作顺序

标准论文：

```text
上传 -> 等待解析 -> 确认结构 -> 运行规则 -> 生成待修复任务 -> 修复处理 -> 逐项采用修复 -> 应用并复跑 -> 生成 -> 检查未解决与新增问题 -> 下载
```

含 AI 内容判断的论文：

```text
上传 -> 确认结构 -> AI 规则审计 -> 运行规则 -> 生成待修复任务 -> 修复处理 -> AI 证据审计 -> 预览 AI 建议 -> 人工确认 -> 应用并复跑 -> 生成下载
```

规则或修复库覆盖不足的论文：

```text
上传 -> 确认结构 -> 运行规则 -> 转为标记 -> 生成候选 -> 样本回放 -> patch 预览 -> 验收门 -> 后续入库
```

## 前端流程与页面设计改进建议

当前前端已经具备完整工作台流程，但页面仍偏“工程调试台”，操作人员需要理解较多内部概念。后续建议按以下方向优化。

### 2026-05-05 主动标记页面拆流计划

本轮优先处理当前主业务阻塞点：降低“主动标记”里普通问题提交和规则治理流程互相干扰。改造前先按本 README 的业务使用指引确认页面边界：主动标记是辅助流程，不是标准论文格式化主流程的一部分；普通操作人员只需要提交问题、生成候选并做候选审核，规则维护人员才需要执行草案导出、样本回放、patch 预览、晋级计划、合并包和验收门。

执行计划：

1. 在主动标记页内部增加两个互斥模式：“提交问题”和“规则治理”。
2. “提交问题”模式只展示问题表单、基础候选统计、刷新和候选审核列表。
3. “规则治理”模式集中展示草案导出、样本回放、patch 预览、审阅包、晋级计划、合并包、验收门和相关诊断摘要。
4. 从规则页或结构页带入的草稿默认停留在“提交问题”，避免用户误入治理链路。
5. 改造后继续保持同一个后端 API 和候选数据结构，前端只调整信息架构与可见性，不解释候选规则或修复 DSL。

验证计划：

1. `npm run build` 验证 TypeScript 与 Vite 构建。
2. `git diff --check` 验证空白格式。
3. 更新本 README 的业务使用指引和执行结果，记录剩余风险。

### 2026-05-05 主动标记页面拆流结果

已完成：

1. `MarksPage` 增加“提交问题 / 规则治理”互斥模式。
2. 默认“提交问题”只显示问题表单、基础候选统计、刷新按钮、规则候选和修复候选审核列表。
3. “规则治理”集中承载导出草案库、样本回放、patch 预览、导出审阅包、晋级计划、合并包、验收门和治理摘要。
4. 页面标题下增加当前模式说明，降低“AI/规则治理会自动修论文”的误解。
5. 后端 API、候选数据结构和正式规则/修复 DSL 边界未改动。

验证：

```bash
cd web/frontend
npm run build
cd ..
git diff --check
```

结果：前端 TypeScript/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器交互 smoke。

二次分析：

1. 这次拆流解决的是辅助流程内部的信息干扰，主流程导航仍保持“上传、结构确认、规则检查、修复审批、生成下载”。
2. 主动标记仍是一个辅助入口，但普通用户默认只看到提交和候选审核，不再被草案、回放、patch、合并、验收门等维护动作打断。
3. 后续更进一步的优化应把治理模式拆成“草案 -> 回放 -> patch -> 入库验收”的阶段条，并补浏览器 smoke 截图验证长文本和按钮换行。

### 2026-05-06 规则检查页聚焦论文计划

用户反馈：规则检查应聚焦论文检查，格式规则库不是重点，规则库跳转到单独只读页面展示即可。

执行计划：

1. 将规则检查页标题和说明改为“论文检查报告”，突出当前论文问题。
2. 移除规则页顶部的规则库摘要，只保留“查看规则库”跳转入口。
3. 新增辅助工作区“规则库”，作为只读页面展示规则库摘要和规则条目。
4. 将“AI 规则审计”文案改为“检查 AI 规则配置”，避免和当前论文检查混淆。
5. 将“生成修复队列”文案改为“生成待修复任务”，保持面向论文问题处理。

### 2026-05-06 规则检查页聚焦论文结果

已完成：

1. `RulesPage` 现在默认展示“论文检查报告”，主页面只保留当前论文检查指标、AI 配置提示、问题 drilldown 和规则运行摘要。
2. 格式规则库摘要移出规则页，新增 `RuleCatalogPage` 作为辅助只读页面。
3. 顶部辅助工作区新增“规则库”，可从规则页“查看规则库”进入，也可从导航直接进入。
4. 规则页按钮文案调整为“查看规则库”“检查 AI 规则配置”“运行规则”“生成待修复任务”。
5. 不改变后端接口、规则库定义、AI readiness 结果、规则报告结构或修复队列结构。

验证：

```bash
cd web/frontend
npm run build
cd ..
git diff --check
```

结果：前端 TypeScript/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器跳转 smoke。

### 2026-05-07 修复审批页聚焦可修复违规问题结果

用户反馈：修复审批应理解为“对定位的违规问题进行一键修复”，主要展示可以被修复的规则；不能修复的规则自动显示为灰色不可用；可修复项逐个修复，并让用户确认是否采用。

已完成：

1. `FixesPage` 主界面改为“可修复违规问题 / 不可一键修复”的违规问题清单。
2. 可修复项以卡片展示规则、定位、风险、当前内容、修复后内容和“采用此修复”按钮。
3. 不可修复项保留但自动置灰，按钮显示“不可修复”，并展示原因或未生成预览提示。
4. “应用并复跑”改为“应用已确认修复并复跑”，强调只有用户确认采用的项才会应用。
5. 修复库 catalog、执行车道和 AI evidence 诊断移入“修复能力诊断”折叠区，不再作为审批主界面。

验证：

```bash
cd web/frontend
npm run build
cd ..
git diff --check
```

结果：前端 TypeScript/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器逐项确认 smoke。

### 2026-05-08 规则检查合并修复计划

用户确认下一步方向：修复审批不再作为独立主流程页，修复能力合并进规则检查页。规则检查页的格式检查报告列表直接展示每个违规问题是否可修复；可修复项逐个确认采用，不可修复项灰色禁用；用户也可以跳过修复，直接进入论文生成下载页。

执行计划：

1. 主流程导航调整为“上传、结构确认、规则检查、生成下载”，移除独立“修复审批”主流程入口。
2. 在规则检查页接入修复队列、修复 preview、已确认 preview 和复跑结果状态。
3. 在格式检查报告列表中按问题展示修复动作：可修复项启用“采用此修复”，不可修复或未预览项禁用并显示原因。
4. 规则检查页增加“生成修复预览”“应用已确认修复并复跑”“跳过修复，进入生成”操作。
5. 生成下载页聚焦最终产物：生成论文、刷新预览、展示未修复/不可修复问题、下载 DOCX。
6. 第一轮复用现有后端接口，不改 `paper-formater` 引擎和 FastAPI API。

验证计划：

```bash
cd web/frontend
npm run build
cd ..
git diff --check
```

### 2026-05-08 规则检查合并修复结果

已完成：

1. 主流程导航调整为“上传、结构确认、规则检查、生成下载”；“修复审批”降级为辅助诊断入口。
2. 规则检查页接入修复队列、修复 preview、已确认 preview 和复跑状态。
3. 格式检查报告列表中的每个违规问题直接显示修复动作：可修复项展示“修复后”内容和“采用此修复”按钮；不可自动修复项按钮禁用，显示不可修复或尚未生成 preview 的原因。
4. 规则检查页新增“生成修复预览”“预览 AI 建议”“应用已确认修复并复跑”“跳过修复，进入生成”。
5. 生成下载页增加“生成论文”主按钮，继续复用当前 HTML 预览，并展示未修复或不可修复问题列表。
6. 第一轮继续复用现有后端接口，没有修改 FastAPI API 或 `paper-formater` 引擎。

验证：

```bash
cd web/frontend
npm run build
cd ..
git diff --check
```

结果：前端 TypeScript/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器逐项修复和跳过修复 smoke。

### 2026-05-09 前端工作流 Smoke 计划

当前最大剩余风险是规则页内逐项修复、跳过修复进入生成、生成页预览下载这几条新流程缺少自动验证。项目目前没有 Playwright、Vitest、Testing Library 或 jsdom，且不应为这一步新增依赖；因此先补一个无依赖的 Node smoke，对关键源码和 README 文案做流程契约检查，作为真实浏览器 smoke 前的最低保护。

执行计划：

1. 新增 `frontend/test/workflow-ui-smoke.mjs`，只读取源码和 README，不访问后端、不启动浏览器。
2. 检查主流程导航不再把 `fixes` 作为 main stage，且 `fixes` 保留为 support diagnostics。
3. 检查规则页已接入修复队列、preview、逐项采用、应用复跑和跳过修复入口。
4. 检查规则问题列表组件包含“采用此修复”“不可自动修复”“生成修复预览”等关键交互文案。
5. 检查生成页包含“生成论文”“下载 DOCX”“未修复或不可修复问题”和临时预览说明。
6. 在 `package.json` 增加 `smoke:workflow` 脚本，并在 README 记录运行方式。

验证计划：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

### 2026-05-09 前端工作流 Smoke 结果

已完成：

1. 新增 `frontend/test/workflow-ui-smoke.mjs`。
2. `package.json` 新增 `npm run smoke:workflow`。
3. Smoke 覆盖以下流程契约：
   - `fixes` 不再是主流程步骤，而是辅助诊断入口。
   - 规则页拥有修复队列、修复 preview、逐项采用、应用复跑和跳过修复入口。
   - 规则问题卡片包含“采用此修复”“不可自动修复”“生成修复预览”等关键动作。
   - 生成页聚焦“生成论文”“刷新预览”“下载 DOCX”“未修复或不可修复问题”和临时预览说明。
   - README 记录当前推荐流程。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：6 个 workflow smoke 检查通过；前端 TypeScript/Vite 生产构建通过；diff 空白检查通过。仍未运行真实浏览器交互 smoke。

### 2026-05-10 规则页按钮收敛结果

用户反馈：规则检查页面按钮太多，尤其是“查看规则库、检查 AI 规则配置、运行规则、生成待修复任务、跳过修复进入生成”同时展示会干扰主流程。

已完成：

1. 规则页顶部主按钮收敛为三个：`运行规则`、`生成待修复任务/生成修复预览`、`进入生成`。
2. `生成待修复任务` 和 `生成修复预览` 合并为同一个位置：未生成队列时创建待修复任务，已有队列后生成修复预览。
3. `查看规则库`、`检查 AI 规则配置`、`预览 AI 建议` 移入“诊断与高级操作”折叠区。
4. `应用已确认修复并复跑` 保留在修复状态区，只在用户采用修复后可用。
5. 更新 workflow smoke，检查规则页仍保留核心修复能力且高级入口已折叠。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 通过；前端 TypeScript/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器按钮布局 smoke。

### 1. 建立业务主流程视图

现状：顶部 tab 同时放了主流程和支撑流程，用户容易把“AI 审计”“标记”误认为必须步骤。

建议：

1. 将主流程突出为上传、结构确认、规则检查、生成下载。
2. 将 AI 审计和主动标记作为侧边工具或问题详情里的辅助入口。
3. 在每个阶段显示“当前阶段目标”“完成条件”“下一步建议”。

### 2. 改造规则页为问题处理台

现状：规则页有规则库、AI 审计、规则运行、修复队列、问题详情等多种动作，按钮语义对新用户不够直观。

建议：

1. 将“运行规则”设为主要按钮，其他按钮降级为次要操作。
2. 把“AI 规则审计”改名为“检查 AI 规则配置”或“AI 规则可用性检查”。
3. 把“生成修复队列”改名为“生成待修复任务”。
4. 把“转为标记”改名为“提交为规则/修复候选”，并在按钮旁展示简短说明。
5. 问题详情区增加处理路径标签：回结构确认、规则修复、AI 建议、人工确认、提交候选。

### 3. 增强任务状态反馈

现状：任务面板能展示最近任务和时间线，但页面按钮旁的运行中状态仍容易被忽略。

建议：

1. 每个页面顶部展示当前页面关联任务的明确状态，例如“规则检查运行中”“修复复跑已完成”。
2. 长任务完成后给出下一步 CTA，例如规则检查完成后提示“查看问题”或“生成待修复任务”。
3. 任务失败时把错误映射成用户可理解的处理建议，例如 AI key 缺失、结构未确认、无规则报告、无可应用 preview。

### 4. 提升修复页审批体验

现状：修复页展示了 catalog、execution audit、queue、preview、AI audit 和复跑摘要，信息密度高。

建议：

1. 将修复页拆成三个区域：修复队列、修复预览、复跑结果。
2. 默认只显示与当前队列相关的信息，修复库 catalog 和 execution audit 收进可展开诊断区。
3. preview 列表按风险和可应用状态分组，默认优先展示 `preview_ready`。
4. 勾选修复项前要求用户能看到 before/after、风险和后置检查。

### 5. 简化主动标记流程

现状：标记页暴露导出草案库、样本回放、patch 预览、审阅包、晋级计划、合并包、验收门等治理步骤，对普通操作人员偏重。

建议：

1. 将标记页分为“提交问题”和“规则治理”两个模式。
2. 普通用户只填写问题、期望、证据并生成候选。
3. 管理员或规则维护人员再看到回放、patch、晋级、合并和验收门。
4. 对从规则页带入的标记草稿，自动填好规则 ID、位置、期望、当前和证据，让用户只补充判断意见。

### 6. 明确 AI 能力边界

现状：AI 相关按钮分布在规则页、AI 审计页、修复页，用户容易误解为“AI 会自动修好论文”。

建议：

1. 所有 AI 操作旁统一显示边界：AI 可建议，不自动应用；应用前必须人工确认。
2. 将 AI 不可用原因前置显示，例如 provider 未配置、缺少证据、输出 schema 不满足。
3. 对 AI 规则、AI 证据、AI 修复建议使用不同命名，减少“AI 审计”泛化。

### 7. 增加操作级 smoke 和截图验收

现状：前端主要通过 `npm run build` 验证，真实浏览器操作流仍是缺口。

建议：

1. 增加浏览器 smoke，覆盖上传、等待解析、结构确认、运行规则、查看问题、生成修复队列、预览修复、应用复跑、生成预览和下载。
2. 为规则页、修复页和生成页保留截图，检查长文本、按钮状态和任务状态不重叠。
3. 将部署现场反馈的问题回放成固定 smoke case，避免同类交互问题反复出现。

## 工程配置

运行要求：

1. Node.js 建议使用 `>=20`；最低应满足 Vite 5 与 TypeScript 5 的运行要求。
2. 包管理使用 npm；`package-lock.json` 需要提交，`node_modules/` 禁止提交。
3. 前端包名：`paper-web-frontend`。
4. 构建命令固定为 `npm run build`，内部执行 `tsc -b && vite build`。
5. 开发服务端口固定为 `5173`，`vite.config.ts` 将 `/api` 代理到 `http://127.0.0.1:8000`。
6. 构建产物输出到 `frontend/dist/`，该目录已在 `web/.gitignore` 中忽略。
7. React 类型声明依赖 `@types/react` 与 `@types/react-dom` 必须写入 `devDependencies`，不能只依赖本地 `node_modules`。
8. 工程配置脚本为 `scripts/setup-frontend.mjs`，通过 `npm run setup` 执行 Node 版本检查、依赖安装和构建校验。

推荐本地初始化：

```bash
cd web/frontend
npm run setup
npm run dev
```

构建验证：

```bash
cd web/frontend
npm run setup:check
npm run build
```

脚本参数：

```bash
npm run setup -- --skip-build      # 只安装依赖，不跑构建
npm run setup -- --skip-install    # 跳过安装，只跑构建
npm run setup:check                # 只检查 Node 版本、package.json 和 package-lock.json
```

配置原则：

1. API base 固定使用相对路径 `/api`，由 Vite dev proxy 或部署网关转发，前端不硬编码后端主机。
2. 前端不得读取本地文件路径；预览和下载只能使用后端返回的受控 URL。
3. 任何 AI provider key、模型配置和服务端路径都不能进入前端环境变量或 bundle。
4. `src/api/client.ts` 是唯一的 HTTP 基础封装；页面组件不直接拼接 fetch 细节。
5. 复杂 workflow 状态以后端 session/task 为准，前端本地状态只做当前页面缓存和表单草稿。
6. 新增依赖前应先确认是否能用 React/Vite/TypeScript 原生能力解决；确需新增时同步更新 `package.json` 与 `package-lock.json`。

## 产品化交互边界

React 前端是工作台，不是规则执行器。页面和组件按以下原则扩展：

1. 上传页只选择文件、展示上传/解析任务和错误。
2. 结构页展示论文阅读区、结构树、低置信度项和用户确认控件；结构变更只提交确认决策，不直接改 `content_map`。
3. 规则页展示 catalog、AI readiness、`issue_view` 和规则失败证据；规则是否通过完全以后端报告为准。
4. 修复页展示修复库、修复 preview、AI evidence、before/after diff、逐项批准/拒绝和复跑任务。
5. 主动标记页把用户标记转为候选规则/候选修复的审核流；正式规则库晋级仍由后端和引擎验收门控制。
6. AI 审计页展示 AI 可用性、证据质量和车道状态；页面不能直接调用 provider 生成正式修复。
7. 生成页只展示任务状态、验收摘要、在线预览和下载入口；预览内容来自后端受控 HTML/PDF/图片。

组件拆分要求：

1. `pages/` 负责组装页面状态和 actions。
2. `components/` 只消费 props，不能调用 `fetch`，不能解释规则 JSON 或修复 DSL。
3. `lib/` 只放纯展示派生函数，例如结构树、规则分组和 UI 排序。
4. `api/` 是唯一 HTTP 封装层；新增 endpoint 时同步更新请求/响应类型。
5. `types/workflow.ts` 只描述 Web API 与工作台视图模型，不复制 `paper-formater` 内部 artifact 的完整领域模型。

前端下一步目标：

1. 把生成页和修复页继续拆出更细的预览、任务状态、审批列表和结果摘要组件。
2. 增加浏览器 smoke：上传样本、等待解析、确认结构、运行规则、查看报告、生成 preview、下载。
3. 为用户主动标记增加更明确的候选生命周期视图：draft、reviewed、previewed、planned、gated。
4. 为 AI 审计增加 deterministic、ai_assisted、ai_primary 和 human_required 的过滤视图。

当前依赖状态：

1. `@types/react` 和 `@types/react-dom` 已写入 `devDependencies`。
2. `package-lock.json` 已记录类型依赖和传递依赖。
3. `npm run build` 已可完成 TypeScript 与 Vite 生产构建。

## 目录结构设定

建议目标目录：

```text
frontend/
  README.md
  package.json
  package-lock.json
  index.html
  tsconfig.json
  vite.config.ts
  scripts/
    setup-frontend.mjs    # 工程配置、依赖安装和构建前置检查
  src/
    main.tsx              # React 入口；后续只保留 app 挂载
    app/
      App.tsx             # 顶层 shell、路由/阶段切换
    pages/
      AiAuditPage.tsx
      UploadPage.tsx
      StructurePage.tsx
      RulesPage.tsx
      FixesPage.tsx
      MarksPage.tsx
      GeneratePage.tsx
    components/
      metrics/
      tables/
      forms/
      panels/
    api/
      client.ts           # HTTP 基础封装
      documents.ts
      sessions.ts
      rules.ts
      fixes.ts
      userMarks.ts
    state/
      workflow.ts         # 轻量本地状态与派生 selectors
    types/
      api.ts              # 前后端共享响应形状的前端类型
    styles/
      base.css
      layout.css
      components.css
```

当前已创建：

```text
frontend/
  README.md
  package.json
  index.html
  tsconfig.json
  vite.config.ts
  src/
    api/client.ts
    app/
      App.tsx
    components/
      common.tsx
      marks/
        CandidateFlowSummaries.tsx
        CandidateList.tsx
      rules/
        AiRuleReadinessSummary.tsx
        RuleCatalogSummary.tsx
        RuleReportDrilldown.tsx
      structure/
        PaperMarkdownPreview.tsx
        StructureTree.tsx
    lib/
      rules.ts
      structure.ts
    main.tsx
    pages/
      FixesPage.tsx
      GeneratePage.tsx
      MarksPage.tsx
      RulesPage.tsx
      StructurePage.tsx
      UploadPage.tsx
    styles.css
    types/
      workflow.ts
```

拆分规则：

1. `src/main.tsx` 只负责 React root 挂载和全局样式导入，不承载工作流状态或业务组件。
2. `src/app/App.tsx` 当前承载工作台主体、阶段切换、workflow action，以及尚未拆出的生成页；新增功能应优先进入 `pages/` 与 `components/`，避免 App shell 再次膨胀。
3. `pages/` 负责组装业务区块，不直接处理底层 fetch。
4. `components/` 只接收 props，不直接读写 session artifact。
5. `api/` 负责 endpoint、请求体和响应类型映射，不包含 UI 状态。
6. `state/` 只放跨页面本地状态、选择器和表单草稿，不持久化业务事实。
7. `types/` 中的类型以 Web API 响应为准；不要把 `paper-formater` 内部 artifact 全量复制成前端领域模型。
8. `styles.css` 当前是单文件样式；拆分后仍要保持全局布局、组件样式和响应式规则分层。
9. 新增页面组件前，应先复用 `src/types/workflow.ts` 中的共享工作台类型，避免在页面内重新声明规则报告、结构节点或候选流类型。
10. `src/lib/structure.ts` 只放结构视图纯函数，例如结构树构建、可确认项提取、目录/列表/表格/签名识别；它不调用 API、不修改 session artifact、不执行论文格式规则。

当前页面/组件拆分进展：

1. `src/pages/UploadPage.tsx` 承载上传页展示和文件选择事件。
2. `src/pages/StructurePage.tsx` 承载结构确认页组装、结构页局部选择状态和节点滚动联动。
3. `src/components/structure/PaperMarkdownPreview.tsx` 承载只读论文渲染区。
4. `src/components/structure/StructureTree.tsx` 承载右侧结构树与节点级确认/退修/标记按钮。
5. `src/components/common.tsx` 暂放 `Metric`、`JsonPreview` 和 `SummaryCard`，后续拆规则/修复页时继续复用。
6. `src/pages/RulesPage.tsx` 承载规则报告、AI readiness drilldown、AI evidence 摘要和规则转主动标记入口。
7. `src/lib/rules.ts` 承载规则页纯函数：阻断计数、失败/阻断规则提取和规则转 `UserMarkDraft`。
8. `src/components/rules/` 承载格式规则库摘要、AI readiness 摘要和规则报告 drilldown；组件只消费 props，不调用 API、不解释规则定义。
9. `src/pages/FixesPage.tsx` 承载修复审批、DSL/AI preview、AI evidence 摘要、逐项勾选和应用复跑摘要。
10. `src/pages/MarksPage.tsx` 承载主动标记表单、候选摘要和候选晋级工具栏。
12. `src/components/marks/` 承载规则/修复候选列表、patch skipped 详情、晋级计划、合并包和验收门摘要。
13. `src/pages/GeneratePage.tsx` 承载生成结果、下载入口和生成 JSON 摘要。
14. `src/pages/AiAuditPage.tsx` 承载 AI 规则判定 readiness、AI evidence packet、目标定位和应用车道摘要。
15. 本轮拆分后 `src/app/App.tsx` 为 `137` 行；后续重点是把 controller 内部 action 继续按结构、规则、修复、标记和生成拆组。

AI 审计恢复：

1. `src/types/workflow.ts` 定义 `AiAuditRestorePayload`，对应后端 `GET /api/sessions/{session_id}/ai-audits`。
2. `src/app/useWorkflowController.ts` 在缓存会话恢复时调用 `loadAiAudits()`。
3. 恢复结果只写回 `aiEvidenceAudit` 和 `aiLaneAudit` 本地展示状态，不触发新的 AI 审计任务。
4. AI 规则 readiness 仍通过全局 `/api/rules/ai-readiness` 审计动作生成，session 恢复入口只处理会话级 evidence/lane 审计 artifact。

验证使用：

```bash
npm run build
rg "ai-audits|loadAiAudits|AiAuditRestorePayload" src -n
```

格式规则库展示：

1. `src/app/useWorkflowController.ts` 启动时加载 `/api/rules/catalog`，并向规则页提供 `formatRuleCatalog`。
2. `src/pages/RulesPage.tsx` 在运行会话规则前展示正式规则库摘要，包括规则数、节点数、修复覆盖、执行器分布、AI 使用方式和 readiness 分布。
3. 规则页只消费 `FormatRuleCatalogPayload`，不解析格式规则 JSON，不复制 AI readiness 逻辑，也不计算修复覆盖。
4. “刷新规则库”按钮只重新读取后端 catalog，不修改规则库、修复库、DOCX 或 session artifact。
5. 规则库摘要、AI readiness 摘要和规则报告 drilldown 已拆入 `src/components/rules/`；`RulesPage.tsx` 当前为 `106` 行，只负责页面状态和组件组装。

验证使用：

```bash
npm run build
rg "RuleCatalogSummary|AiRuleReadinessSummary|RuleReportDrilldown|RuleIssueGroup|components/rules" src -n
wc -l src/pages/RulesPage.tsx src/components/rules/*.tsx src/lib/rules.ts
```

修复执行能力展示：

1. `src/app/useWorkflowController.ts` 启动时加载 `/api/fix-definition/execution-audit`，并向修复页提供 `fixExecutionAudit`。
2. 修复页在修复库 catalog 旁展示执行车道分布、执行支持数、不可执行数、规则执行器数、AI 队列数和人工/资产阻断数。
3. 修复页只消费 `FixExecutionAuditPayload`，不解析修复 DSL，不判断 operation/strategy 是否支持，也不绕过 preview/approval。
4. “刷新修复库”按钮同时刷新 catalog 与 execution audit，但不修改规则库、修复库、DOCX 或 session artifact。

验证使用：

```bash
npm run build
rg "fix-definition/execution-audit|FixExecutionAudit|执行能力|execution_lane_counts|unsupported_count" src -n
```

完整工作流 smoke 对前端的影响：

1. 后端 `scripts/smoke_full_workflow.py` 已证明 HTTP 层可以从上传走到生成稿预览和下载。
2. 前端当前仍只通过 `npm run build` 做编译验收，尚未用浏览器自动化验证用户操作流。
3. 下一步前端 smoke 应覆盖：选择样本、等待解析任务、查看结构页、运行规则、查看规则 drilldown、进入生成页、刷新预览、点击下载。
4. 浏览器 smoke 只验证 React 与 FastAPI 的交互，不直接读取 `.data`、不调用 `paper-formater` service。

workflow controller 拆分计划：

1. 新增 `src/app/useWorkflowController.ts`，承载当前 App shell 中的 workflow state、derived state、API action、错误处理和忙碌状态。
2. `src/app/App.tsx` 只保留工作台 shell、阶段 tab、页面切换和 props 组装。
3. 关键 endpoint 仍集中在 controller hook 中，页面组件不直接调用 `api/client.ts`。
4. `src/api/client.ts` 继续只表达 HTTP 契约，`src/types/workflow.ts` 继续只表达跨页共享类型。
5. 本轮不改变页面文案、API 路径、后端接口或 `paper-formater` 规则/修复/生成语义。

验证使用：

```bash
npm run build
wc -l src/app/App.tsx src/app/useWorkflowController.ts
rg "structure-confirmations|fixes/apply-preview-and-rerun|user-marks/gate-merge|export function useWorkflowController" src/app -n
```

workflow controller 拆分结果：

1. `src/app/useWorkflowController.ts` 已落地，集中承载工作台 state、derived state、API action、错误处理、忙碌状态和 preview 选择。
2. `src/app/App.tsx` 已收敛为 `137` 行，只做 shell 与页面 props 组装，不再直接导入 `api/client.ts` 或 `buildStructureDecision`。
3. `structure-confirmations`、`fixes/apply-preview-and-rerun`、`user-marks/gate-merge` 等关键 endpoint 已迁入 controller hook。
4. `src/pages/AiAuditPage.tsx` 已落地，作为 `ai` 阶段展示 AI 规则就绪与 AI evidence audit 摘要。
5. 页面组件继续保持展示和用户动作边界，未改变后端 API、规则报告、修复 DSL、AI 候选或模板生成语义。
6. `npm run build` 通过；未运行浏览器端真实后端联调。

主流程导航优化计划：

1. 当前顶部阶段导航同时展示上传、结构、规则、AI 审计、修复、标记和生成，主流程与支撑流程混在同一层级；这会让操作人员误以为 AI 审计和主动标记是每篇论文都必须执行的步骤。
2. 本轮前端改造只调整工作台 shell 与导航信息架构，不改变页面组件、API 路径、后端 schema、规则报告、修复 DSL 或模板生成语义。
3. `src/app/workflowSupport.ts` 中的阶段元数据扩展为 `group/order/description/goal/nextAction`，把上传、结构、规则、修复、生成标记为主流程，把 AI 审计和主动标记标记为支撑流程。
4. `src/app/App.tsx` 顶部导航拆成“主流程”和“辅助工作区”两组，并在当前页面上方展示阶段目标、完成条件和建议下一步，降低页面之间互相干扰。
5. 主流程按钮继续使用现有 `stage` 切换，不引入路由库，不新增依赖，不改变 `useWorkflowController` 的状态来源。
6. 支撑流程入口保持可见，但视觉权重降低；AI 审计用于质量门禁，主动标记用于规则/修复候选治理，不再和主流程步骤并列。

验证计划：

```bash
npm run build
rg "stageGuide|主流程|辅助工作区|nextAction|StageDefinition" src -n
```

主流程导航优化结果：

1. `src/app/workflowSupport.ts` 已新增 `StageDefinition`，阶段元数据包含 `group/order/description/goal/nextAction`。
2. 上传、结构确认、规则检查、修复审批和生成下载现在归为主流程；AI 审计和主动标记归为辅助工作区。
3. `src/app/App.tsx` 顶部导航已拆成“主流程”和“辅助工作区”，支撑流程仍可访问，但不再和每篇论文必经步骤并列。
4. 当前阶段上方新增 `stageGuide`，展示阶段说明、当前目标和建议下一步，帮助操作人员判断自己应停留在哪个页面。
5. `src/styles.css` 增加 `workflowNav` 与 `stageGuide` 样式，并补充移动宽度下的单列布局，避免导航和说明区域互相挤压。

本轮验证：

```bash
npm run build
rg "stageGuide|主流程|辅助工作区|nextAction|StageDefinition|workflowNav" src -n
git diff --check
```

结果：React/Vite 生产构建通过；静态检索确认新导航、阶段说明和阶段定义均已落地；diff 空白检查通过。未运行浏览器端真实 FastAPI 联调。

二次分析：

1. 主流程现在从视觉上固定为上传 -> 结构确认 -> 规则检查 -> 修复审批 -> 生成下载，降低 AI 审计和主动标记对普通处理流程的干扰。
2. AI 审计仍保留为可见入口，但语义变成质量门禁与配置诊断；它不再暗示“每篇论文都要先跑 AI”。
3. 主动标记仍保留为候选治理入口，但语义变成规则/修复库覆盖不足时的补充路径；它不再抢占主流程导航位置。
4. 这一步只优化工作台 shell，尚未重排规则页、修复页和标记页内部信息密度；下一步应继续把规则页改为“问题处理台”，把标记页拆成“提交问题”和“规则治理”两个模式。

AI 审计页计划：

1. 新增 `src/pages/AiAuditPage.tsx`，把 AI 规则 readiness 与 AI evidence audit 放到独立阶段展示。
2. `Stage` 增加 `ai`，controller 在 AI 规则审计或修复证据审计完成后跳转到 AI 审计页。
3. 页面只展示后端和 `paper-formater` 的审计产物，不调用 provider、不解释规则、不生成修复内容。
4. 保持 `/api/rules/ai-readiness` 与 `/api/sessions/{session_id}/ai/evidence-audit` 路径不变。

上传规则 smoke 对前端的影响：

1. 本轮没有修改 React 代码；新增的 `backend/scripts/smoke_upload_rules.py` 先验证后端上传、解析和规则报告 API shape。
2. conda `base` 环境中的后端 smoke 已跑通真实上传、解析、规则和报告读取，返回 `16` 个 `issue_view` 问题。
3. `npm run build` 已通过，确认后端 smoke 工具和 README 更新没有引入前端构建回归。
4. 前端下一步应补浏览器工作台联调，覆盖上传页、结构页、规则页 `issue_view` 展示和任务面板状态。

AI 审计页结果：

1. `src/pages/AiAuditPage.tsx` 已落地。
2. `src/app/useWorkflowController.ts` 已加入 `ai` 阶段，并在 AI 审计 action 成功后切换到该阶段。
3. `src/app/App.tsx` 已接入 AI 审计页，页面仍只通过 props 接收 controller 状态与动作。
4. `npm run build` 通过；未运行浏览器端真实后端联调。

解析任务轮询结果：

1. 上传 DOCX 后，前端不再假设 `/api/documents/{document_id}/parse` 已同步产出结构 artifact。
2. `useWorkflowController` 会记录 `parse_document` 的 `task_id`，进入结构页并展示任务状态面板。
3. 当最近任务为 `parse_document` 且状态变为 `completed` 时，controller 自动调用 `loadStructure()` 读取结构解析产物。
4. 如果当前 task backend 是 `inline` 且解析已经完成，上传流程仍会立即加载结构，保持调试体验。
5. 结构页和任务面板只展示后端 session/task 状态，不解释 `content-map`、`chapter-map`、格式规则或修复 DSL。

修复复跑任务链结果：

1. 修复页点击应用复跑后，前端不再假设 `apply-preview-and-rerun` 同步返回完整生成、验收和规则对比结果。
2. `useWorkflowController` 会记录 `apply_preview_fixes_and_rerun` 的 `task_id`，并通过 `/api/tasks/{task_id}` 等待任务完成。
3. 任务完成后，controller 从 task result 设置 `repairRerun` 和生成摘要，再调用 `loadPreview()` 刷新在线预览与下载状态。
4. 任务状态面板新增修复复跑的标题、进度、完成和失败文案。
5. 页面组件仍只展示 task/result，不解释修复 DSL、格式规则、OOXML 或 AI preview 输出。

任务轮询复查结果：

1. 当前 `useWorkflowController` 的修复复跑完成监听不存在重复嵌套的 `lastTask.result` 判断。
2. `apply_preview_fixes_and_rerun` 完成后仍按单一分支设置 `repairRerun`、更新生成摘要、刷新预览并切回修复页。
3. `npm run build` 通过，说明当前任务轮询链路满足 TypeScript/Vite 构建要求。
4. 后端 Python 编译和 AST 解析同步通过；本轮未运行浏览器端真实 DOCX 修复复跑联调。

验证使用：

```bash
npm run build
rg "apply_preview_fixes_and_rerun|loadPreview|修复复跑" src -n
```

验证使用：

```bash
npm run build
rg "parse_document|loadStructure|isTaskActive|/api/tasks" src/app src/components -n
```

任务状态面板计划：

1. 新增 `src/components/tasks/TaskStatusPanel.tsx`，只读展示最近任务的流程动作、用户可读结果、更新时间和错误摘要。
2. `src/app/useWorkflowController.ts` 记录最近返回的 `task_id`，并通过 `/api/tasks/{task_id}` 拉取任务详情。
3. `src/app/App.tsx` 在 topbar 下方展示任务面板，并提供手动刷新按钮。
4. 本轮不改后端任务模型、不引入自动轮询、不改变页面业务流程。
5. 验证使用 `npm run build` 和关键字符串静态检查。

修复库 catalog 计划：

1. 新增 `FixDefinitionCatalogPayload` 类型，表达后端 `/api/fix-definition/catalog` 的只读响应。
2. `useWorkflowController` 在工作台启动时加载修复库 catalog；失败只进入现有错误状态，不影响上传解析主流程。
3. `FixesPage` 展示修复库规则数、风险分布、操作类型、自动应用数量、AI 修复入口和人工确认数量。
4. 修复页只展示 catalog 和条目摘要，不解释 Markdown、不执行 DSL、不修改规则库。
5. 验证使用 `npm run build` 和 `rg "fix-definition/catalog|FixDefinitionCatalog|修复库"`。

修复库 catalog 结果：

1. `src/types/workflow.ts` 新增 `FixDefinitionCatalogPayload` 和 `FixDefinitionCatalogItem`。
2. `src/app/useWorkflowController.ts` 启动时请求 `/api/fix-definition/catalog`，并导出 `loadFixDefinitionCatalog` 供修复页手动刷新。
3. `src/app/App.tsx` 将 catalog 和刷新 action 传入 `FixesPage`。
4. `src/pages/FixesPage.tsx` 展示修复库指标、风险/操作/策略摘要和前 `12` 条规则。
5. `npm run build` 通过；静态检查确认 catalog endpoint、类型和修复库展示存在。

任务状态面板结果：

1. `src/types/workflow.ts` 新增 `TaskRecord`。
2. `src/app/useWorkflowController.ts` 新增 `lastTaskId`、`lastTask`、`loadTask` 和 task id 捕获逻辑。
3. `src/components/tasks/TaskStatusPanel.tsx` 新增最近任务状态展示组件。
4. `src/app/App.tsx` 已在 topbar 下方接入任务面板。
5. `src/styles.css` 新增任务状态条、状态 badge 和错误摘要样式。
6. `npm run build` 通过；静态检查确认 `TaskStatusPanel`、`lastTask`、`/api/tasks` 与 `taskStatus` 存在。
7. 未运行浏览器端真实后端联调。

生成页拆分计划：

1. 新增 `src/pages/GeneratePage.tsx`，承载生成结果、下载入口和生成/验收 JSON 摘要。
2. `src/app/App.tsx` 继续保留 `generate` workflow action、`generated` 状态和 `downloadUrl` 计算。
3. 生成页只消费 `generated` 与后端受控下载 URL，不解释模板填充规则、不读取本地文件路径。
4. 验证使用 `npm run build`，并检查 `GeneratePanel` 不再留在 `App.tsx`。

生成页拆分结果：

## 会话任务时间线

前端任务面板从“最近任务”扩展为“最近任务 + 会话任务时间线”：

1. `src/types/workflow.ts` 新增 `TaskHistoryPayload`。
2. `src/app/useWorkflowController.ts` 新增 `taskHistory` 和 `loadTaskHistory`，通过 `/api/sessions/{session_id}/tasks` 读取当前会话任务。
3. `rememberTask` 在读取最近任务后刷新会话时间线；`loadStructure` 也会同步刷新时间线，便于重新进入结构页时恢复任务轨迹。
4. `src/components/tasks/TaskStatusPanel.tsx` 展示最近任务、手动刷新任务、手动刷新时间线，以及最近 8 条会话任务。
5. `src/styles.css` 新增 `taskTimeline` 样式，并把 `.shell` 行定义调整为 `auto auto auto 1fr`，避免任务面板、tabs 和 workspace 互相挤占。

边界：

1. 时间线只展示 `kind/status/phase/updated_at/error` 等任务元数据。
2. 前端不解释论文结构、规则报告、修复 DSL、AI evidence packet 或模板填充结果。
3. 当前不做自动轮询、SSE 或 WebSocket；后续异步队列落地后复用同一个 `TaskHistoryPayload`。

验证：

```bash
npm run build
cd ..
rg "TaskHistoryPayload|taskHistory|/tasks|TaskStatusPanel|taskTimeline" frontend/src -n
```

结果：TypeScript 与 Vite 生产构建通过，关键类型、controller 状态、endpoint 调用、组件和样式均可静态检出。

1. `src/pages/GeneratePage.tsx` 已落地，页面只接收 `generated`、`downloadUrl` 和 `canDownload`。
2. `App.tsx` 不再内联 `GeneratePanel`，但继续保留 `/generate`、`/validate` 和 `/download` 相关 workflow 边界。
3. 生成页不解释模板填充规则、不读取本地路径；下载仍通过后端受控 URL。
4. `npm run build` 通过；未运行浏览器端真实后端联调。

下一步规则页拆分计划：

1. 新增 `src/pages/RulesPage.tsx`，承载规则报告、AI readiness drilldown、AI evidence 摘要和规则转主动标记按钮。
2. 新增 `src/lib/rules.ts`，承载 `blockedCount`、失败/阻断规则提取和规则转 `UserMarkDraft` 的纯函数。
3. `src/app/App.tsx` 继续保留 `runRules`、`auditAiRuleReadiness` 和 `proposeFixes` 等 workflow action，但不再内联规则页 JSX。
4. 规则页只消费 `RuleReportPayload`、`AiRuleReadinessPayload` 和 `AiEvidenceAuditPayload`，不解释 `paper-formater` 规则语义。
5. 验证使用 `npm run build`，并检查关键入口和中文操作文案仍存在。

规则页拆分结果：

1. `src/pages/RulesPage.tsx` 已落地，页面本地状态只保留当前选中的问题项 ID。
2. `src/lib/rules.ts` 已落地，`App.tsx` 不再内联 `RulesPanel`、`extractRuleRows`、`buildRuleMarkDraft` 或 `blockedCount`。
3. `src/app/App.tsx` 继续保留 `runRules`、`auditAiRuleReadiness` 和 `proposeFixes`，不改变 workflow action 位置。
4. `npm run build` 通过；未运行浏览器端真实后端联调。

规则报告可读化结果：

1. `src/lib/rules.ts` 将 `paper-formater` 的失败/阻断 rule result 归一为普通用户可读的问题项，包含严重程度、位置、原文片段、原因和建议动作。
2. `src/pages/RulesPage.tsx` 采用结构确认页风格：左侧展示论文内容并高亮当前问题块，右侧按严重程度分组展示问题列表。
3. 每个问题仍可直接“转为标记”，整页仍可触发“生成修复队列”；前端只做展示归一化，不改规则判定结果。
4. `npm run build` 通过；未运行浏览器端真实后端联调。

修复页拆分结果：

1. `src/pages/FixesPage.tsx` 已落地，页面只接收修复队列、preview、AI evidence audit、勾选 ID 和复跑结果。
2. `App.tsx` 不再内联 `FixesPanel`，但继续保留 `previewFixes`、`previewAiFixes`、`auditAiEvidence`、`applyPreviewFixes` 和 `generate`。
3. 修复页不解释修复 DSL 或 OOXML；它只展示后端/引擎产物并提交用户选择的 `preview_id`。
4. `npm run build` 通过；未运行浏览器端真实后端联调。

标记页拆分计划：

1. 新增 `src/pages/MarksPage.tsx`，承载主动标记表单、候选摘要、候选列表和候选晋级工具栏。
2. 新增 `src/components/marks/`，拆出候选列表、skipped issue 列表、合并包摘要和验收门摘要等只读展示部件。
3. `src/app/App.tsx` 继续保留 `createUserMark`、`loadUserMarks`、`reviewUserMarkCandidate`、`exportUserMarkDrafts`、`replayUserMarkDrafts`、`previewUserMarkPatches`、`exportUserMarkReviewPackage`、`planUserMarkPromotion`、`buildUserMarkMergePackage` 和 `gateUserMarkMergeAcceptance`。
4. 标记页只消费 `UserMarkCandidatesPayload` 与候选流摘要类型，不解释正式规则库、修复库或 next JSON。
5. 验证使用 `npm run build`，并检查 `App.tsx` 不再内联 `UserMarksPanel`、候选列表和合并验收摘要组件。

标记页拆分结果：

1. `src/pages/MarksPage.tsx` 已落地，页面本地状态只保留主动标记表单草稿。
2. `src/components/marks/CandidateList.tsx` 已落地，负责规则/修复候选的审核按钮和摘要行。
3. `src/components/marks/CandidateFlowSummaries.tsx` 已落地，负责 skipped issue、晋级计划、合并包和验收门只读展示。
4. `App.tsx` 不再内联 `UserMarksPanel`、候选列表、合并包摘要、验收门摘要或标记表单解析函数；候选治理 action 仍留在 App shell。
5. `npm run build` 通过；未运行浏览器端真实后端联调。

## 页面流

第一阶段：

1. 上传页：上传 Word 论文，展示文件校验和解析任务状态。
2. 结构确认页：展示论文结构树、文档块列表、低置信度对象和局部证据。
3. 规则报告页：左侧展示论文内容并高亮问题块，右侧按严重程度展示问题位置、原文片段、原因、建议动作，并能触发 AI 规则判定就绪审计。

第二阶段：

1. 修复审批页：展示规则修复和 AI 修复建议，支持逐项批准、拒绝或修改。
2. 生成结果页：展示生成状态、验收结果、规则复跑结果、预览和下载。
3. 问题标记页：用户可标记文本块或规则项，提交“转规则/转修复方案”分析。

当前工作台已覆盖：

1. 上传。
2. 结构。
3. 规则。
4. 修复审批和 DSL 修复预览。
5. 标记。
6. 生成。

上传页和结构确认页已经有独立页面文件；结构确认页的结构树、论文渲染和复核列表已经是只接收 props 的展示组件。结构确认、退修转标记、规则运行和用户标记创建 action 仍集中在 `App.tsx`，避免页面拆分阶段分散 workflow 状态。

## 交互原则

1. 所有证据都应能回到结构块或规则项。
2. 用户确认结构前，不允许执行高风险修复。
3. AI 建议必须显示 evidence、风险和需要人工确认的原因。
4. 修复审批使用明确状态：待建议、待确认、已批准、已拒绝、已应用、跳过。
5. 前端不直接编辑 DOCX，只提交用户决策。
6. 真实 AI provider 启用前，前端应先展示 evidence packet 审计结果，避免在目标定位或证据不足时让用户预览 AI 建议。

## 状态模型

前端本地状态只缓存 API 数据：

1. `document`
2. `session`
3. `structureMap`
4. `structureDecisions`
5. `ruleReport`
6. `fixQueue`
7. `fixPreview`
8. `aiEvidenceAudit`
9. `userMarkCandidates`
10. `taskStatus`
11. `generatedArtifact`

所有持久化状态以后端为准。

刷新恢复策略：

1. `useWorkflowController` 只把 `documentRecord`、`session`、`stage` 和 `lastTaskId` 写入 localStorage，不缓存上传的 `.docx` 或大型解析产物。
2. 页面启动时先恢复本地缓存中的文档、会话和阶段，让用户留在刷新前的工作流位置。
3. 结构、任务时间线、规则报告、修复队列、用户标记和预览随后逐项静默拉取。
4. 规则报告、修复队列、用户标记和预览属于可选派生产物；尚未生成、被清理或后端临时返回错误时，只跳过该项，不清空整个缓存会话。

## 组件规划

1. `DocumentUploader`
2. `TaskProgress`
3. `StructureTree`
4. `BlockEvidencePanel`
5. `StructureDecisionControls`
6. `RuleReportTable`
7. `RuleFailureDetail`
8. `FixProposalList`
9. `FixDiffViewer`
10. `UserMarkForm`
11. `CandidateList`
12. `GeneratedPreview`

## API 客户端

前端只调用 `/api/*`，不读取本地文件路径。下载和预览通过后端生成的受控 URL。

`src/api/client.ts` 现在同时承载 HTTP 基础封装和 Web 请求体类型：

1. 请求类型与后端 `app/schemas/requests.py` 的 Pydantic 模型保持同名边界。
2. 关键写接口调用点使用 `apiPost<Response, Request>(...)`，覆盖结构确认、结构修订标记、生成、AI evidence audit、AI preview、修复应用、用户标记、候选晋级、合并包和验收门。
3. `target`、`evidence`、`suggested_fix` 等引擎透传字段暂时保持 `Record<string, unknown>` 或 `unknown`，前端不复制 `paper-formater` 内部 artifact 模型。
4. 无请求体动作仍只声明响应类型，避免人为制造空 schema。

## 验证标准

1. 小屏和桌面视口均能查看结构确认和规则报告。
2. 长规则名称、长路径、长摘要文本不撑破表格。
3. 任务失败时能展示后端错误摘要和可重试动作。
4. 未启用 AI 时，AI 阻断项显示为需要配置或人工处理。
5. 所有“应用修复”动作都需要用户明确确认。

当前验证记录：

```bash
npm run build
python3 - <<'PY'
import json
from pathlib import Path
for path in ['frontend/package.json','frontend/tsconfig.json']:
    json.loads(Path(path).read_text())
print('frontend json ok')
for path in ['frontend/src/main.tsx','frontend/src/api/client.ts','frontend/vite.config.ts','frontend/src/styles.css','frontend/index.html']:
    text = Path(path).read_text()
    assert text.strip(), path
print('frontend files present')
PY
```

最近一次请求类型对齐验证：

```bash
npm run build
rg "type (StructureConfirmationRequest|GenerationRequest|UserMarkCreateRequest)|apiPost<.*(StructureConfirmationRequest|GenerationRequest|UserMarkCreateRequest|UserMarkMergeGateRequest)" -n src/api/client.ts src/main.tsx
```

结果：生产构建通过，关键写接口调用点已使用命名 request type。未运行浏览器端手工联调；真实 HTTP 校验仍依赖后端环境安装 FastAPI 相关依赖。

结果：JSON 与入口文件静态检查通过；最近一次请求类型对齐后已运行 `npm run build` 并通过。浏览器手工联调与真实后端 HTTP 校验仍未执行。

## AI evidence packet 审计视图

规则页新增“AI 规则审计”动作：

1. 点击后调用 `GET /api/rules/ai-readiness`。
2. 页面展示 overall status、规则数、engine 分布、AI usage 分布、readiness 分布、issue 和 warning。
3. 该动作不调用 provider、不执行格式规则、不修改正式规则库；它只审计规则定义是否适合进入确定性判定、AI 辅助复核或 AI 主判定。
4. 若存在 `needs_rule_design_repair`，应先修复规则定义、AI contract、人工确认或 post check，再启用真实 AI provider。

修复页新增“AI 证据审计”动作：

1. 点击后调用 `POST /api/sessions/{session_id}/ai/evidence-audit`。
2. 页面展示 overall status、AI 任务数、readiness、issue、target locator 和 application lane 分布。
3. 该动作不调用 provider，也不应用修复；它只判断 `ai-repair-tasks.json` 是否具备进入 AI 建议阶段的证据质量。
4. 若存在 `needs_evidence`，用户应先修复规则证据、目标定位或结构确认问题，再预览 AI 建议。

用户标记视图新增后补充验证：

```bash
python3 - <<'PY'
import json
from pathlib import Path
for path in ['frontend/package.json','frontend/tsconfig.json']:
    json.loads(Path(path).read_text())
for path in ['frontend/src/main.tsx','frontend/src/api/client.ts','frontend/vite.config.ts','frontend/src/styles.css','frontend/index.html']:
    text = Path(path).read_text()
    assert text.strip(), path
assert 'user-marks' in Path('frontend/src/main.tsx').read_text()
assert '主动标记' in Path('frontend/src/main.tsx').read_text()
print('frontend static ok')
PY
```

结果：静态检查通过；当前未安装前端依赖，未运行 `npm run build`。

## 结构复核转标记视图

结构页新增“待复核结构项”列表：

1. 页面从 `content_map` 与 `chapter_map` 中提取 `needs_review=true`、低置信度、`rule_guess` 和复核原因。
2. 每项展示来源、对象类型、置信度、文本摘要和原因。
3. 点击“转为标记”会预填主动标记表单，携带 `source: "structure_review"`、结构路径、对象类型、置信度和压缩证据。
4. 该动作不提交候选、不修改结构确认结果；正式候选仍由用户在标记页确认后调用既有用户标记接口。

补充静态验证：

```bash
python3 - <<'PY'
from pathlib import Path
source = Path('src/main.tsx').read_text(encoding='utf-8')
style = Path('src/styles.css').read_text(encoding='utf-8')
for needle in ['StructureReviewItem', 'extractStructureReviewItems', 'collectReviewItems', 'buildStructureMarkDraft', 'source: "structure_review"', '待复核结构项']:
    assert needle in source, needle
for needle in ['.structureReviewRow', 'grid-template-columns: 1fr']:
    assert needle in style, needle
print('frontend_structure_mark_static_ok')
PY
```

结果：静态检查通过；当前未安装前端依赖，未运行 `npm run build`。

## 候选合并验收门视图

标记页新增“验收门”动作：

1. 用户先完成候选审核、草案导出、样本回放、patch 预览、审阅包导出、晋级计划和合并包生成。
2. 点击“验收门”调用 `POST /api/sessions/{session_id}/user-marks/gate-merge`。
3. 页面展示验收状态、阻断数、警告数、修复 DSL 是否有效、coverage regression 和阻断原因。
4. 前端不解释 next 定义、不提供正式合并按钮；正式库写入仍由开发者审阅后在 `paper-formater` 仓库提交。

补充静态验证：

```bash
python3 - <<'PY'
from pathlib import Path
source = Path('src/main.tsx').read_text()
for needle in ['/user-marks/gate-merge', 'CandidateMergeAcceptancePayload', 'MergeAcceptanceSummary', '验收门', 'coverage_regressions']:
    assert needle in source, needle
print('frontend_acceptance_static_ok')
PY
```

结果：静态检查通过；当前未安装前端依赖，未运行 `npm run build`。

## 规则 readiness drilldown 视图

规则页新增 drilldown 面板：

1. 先运行规则，页面从 `rule_results` 中提取失败和阻断规则。
2. 点击“AI 规则审计”后，页面读取 `AiRuleReadinessPayload.rules`。
3. 用户点击某条失败/阻断规则，可看到 rule id、节点、类别、级别、检查方法、execution policy、AI readiness、AI contract 摘要和 fix policy 摘要。
4. 如果已经在修复页运行 AI 证据审计，规则详情会展示 evidence packet 的总体状态、readiness、issue 和 target locator 分布。
5. drilldown 只读，不提供规则编辑或自动修复入口；正式修复仍走 preview、人工确认、生成和复跑。

补充静态验证：

```bash
python3 - <<'PY'
from pathlib import Path
main = Path('src/main.tsx').read_text(encoding='utf-8')
css = Path('src/styles.css').read_text(encoding='utf-8')
for needle in ['AiRuleReadinessItem', 'ruleDrilldown', 'extractRuleRows', 'evidence_packet_audit', 'selectedRuleId']:
    assert needle in main + css, needle
print('frontend_static_ok')
PY
```

结果：静态检查通过；当前 `node_modules` 尚未安装，`npm run build` 未完成。

## 规则 drilldown 转标记视图

规则详情面板新增“转为标记”：

1. 选中失败或阻断规则后，按钮会生成 `UserMarkDraft` 并切到“标记”页。
2. 标记页会预填结构化目标和证据，用户可以在 JSON 文本框中补充或修改。
3. 提交后仍调用既有用户标记接口，由后端和 `paper-formater` 生成规则候选与修复候选。
4. 该动作不会自动审核候选，不会导出草案，也不会写入正式规则库。

补充静态验证：

```bash
python3 - <<'PY'
from pathlib import Path
source = Path('src/main.tsx').read_text(encoding='utf-8')
style = Path('src/styles.css').read_text(encoding='utf-8')
for needle in ['UserMarkDraft', 'draftRuleUserMark', 'buildRuleMarkDraft', 'parseStructuredInput', '转为标记', 'source: "rule_drilldown"']:
    assert needle in source, needle
for needle in ['.sectionHeader', 'justify-content: space-between']:
    assert needle in style, needle
print('frontend_rule_mark_handoff_static_ok')
PY
```

结果：静态检查通过；当前 `node_modules` 仍未安装，`npm run build` 未完成。

## 候选 patch 晋级计划视图

标记页新增“晋级计划”动作：

1. 用户先审核候选、导出草案库、完成样本回放、生成 patch 预览并导出审阅包。
2. 点击“晋级计划”调用 `POST /api/sessions/{session_id}/user-marks/plan-promotion`。
3. 页面展示晋级可合并数量、晋级阻断数量、patch 阻断原因和 skipped issues/warnings。
4. 具体晋级判断仍由 `paper-formater` 负责；前端不解释 patch 语义，也不提供正式合并按钮。

补充静态验证：

```bash
python3 - <<'PY'
from pathlib import Path
source = Path('src/main.tsx').read_text()
style = Path('src/styles.css').read_text()
for needle in ['/user-marks/plan-promotion', 'CandidatePromotionPlanPayload', 'SkippedIssuesList', '晋级计划', 'blocker_counts']:
    assert needle in source, needle
for needle in ['.issueRow', '.compactMetrics']:
    assert needle in style, needle
print('frontend_promotion_static_ok')
PY
```

结果：静态检查通过；当前未安装前端依赖，未运行 `npm run build`。

## 候选合并包视图

标记页新增“合并包”动作：

1. 用户先完成候选审核、草案导出、样本回放、patch 预览、审阅包导出和晋级计划。
2. 点击“合并包”调用 `POST /api/sessions/{session_id}/user-marks/build-merge-package`。
3. 页面展示合并包处理项、写入 next 项、合并阻断项和晋级计划阻断项。
4. 前端不展示正式写入按钮；`format-rule-definition.next.json` 和 `fix-rule-definition.next.json` 仍是开发者审阅产物。

补充静态验证：

```bash
python3 - <<'PY'
from pathlib import Path
source = Path('src/main.tsx').read_text()
for needle in ['/user-marks/build-merge-package', 'CandidateMergePackagePayload', 'MergePackageSummary', '合并包', 'blocked_by_plan_count']:
    assert needle in source, needle
print('frontend_merge_static_ok')
PY
```

结果：静态检查通过；当前未安装前端依赖，未运行 `npm run build`。

## 候选审核与草案导出

标记页现在支持候选生命周期的最小闭环：

1. 用户提交主动标记后，后端生成规则候选和修复候选。
2. 前端可将每个候选标记为“通过”“退修”或“拒绝”。
3. “导出草案库”只导出已通过的候选，生成规则库/修复库草案。
4. 草案仍需样本回放和 coverage audit 后才能合并正式规则库。

补充静态验证：

```bash
python3 - <<'PY'
import json
from pathlib import Path
for path in ['package.json','tsconfig.json']:
    json.loads(Path(path).read_text())
source = Path('src/main.tsx').read_text()
for needle in ['/user-marks/export-drafts', 'reviewUserMarkCandidate', '导出草案库', 'CandidateDraftExportPayload']:
    assert needle in source, needle
assert 'inlineActions' in Path('src/styles.css').read_text()
print('frontend_static_ok')
PY
```

结果：静态检查通过；当前未安装前端依赖，未运行 `npm run build`。

## DSL 修复逐项确认视图

修复页已从“批准全部 `preview_ready`”改为逐项勾选：

1. 用户先点击“预览 DSL 修复”。
2. 表格展示每个 preview 的状态、修复规则、目标块/字段、before、after。
3. 只有 `status=preview_ready` 的项可勾选。
4. “应用并复跑”提交 `approved_preview_ids` 到后端。
5. 应用后页面展示应用、生成、验收、复跑四段摘要。

当前调用：

```text
POST /api/sessions/{session_id}/fixes/apply-preview-and-rerun
```

补充静态验证：

```bash
python3 - <<'PY'
from pathlib import Path
source = Path('src/main.tsx').read_text()
for needle in ['/fixes/apply-preview-and-rerun', 'selectedPreviewIds', 'before', 'after']:
    assert needle in source, needle
print('frontend_static_ok')
PY
```

结果：静态检查通过；当前未安装前端依赖，未运行 `npm run build`。

## AI 建议 preview 视图

修复页新增“预览 AI 建议”按钮：

1. 调用 `POST /api/sessions/{session_id}/fixes/ai-preview`。
2. AI 建议以同一 preview 表格展示。
3. 表格新增来源 `preview_kind` 和 `risk`。
4. 用户仍需逐项勾选；未勾选项不会应用。
5. 应用与复跑继续使用 `POST /api/sessions/{session_id}/fixes/apply-preview-and-rerun`。

补充静态验证：

```bash
python3 - <<'PY'
import json
from pathlib import Path
for path in ['frontend/package.json','frontend/tsconfig.json']:
    json.loads(Path(path).read_text())
source = Path('frontend/src/main.tsx').read_text()
for needle in ['/fixes/ai-preview', '预览 AI 建议', 'preview_kind', 'selectedPreviewIds']:
    assert needle in source, needle
print('frontend_static_ok')
PY
```

结果：静态检查通过；当前未安装前端依赖，未运行 `npm run build`。

修复方案 DSL 预览入口新增后补充验证：

```bash
python3 - <<'PY'
import json
from pathlib import Path
json.loads(Path('frontend/package.json').read_text())
json.loads(Path('frontend/tsconfig.json').read_text())
text = Path('frontend/src/main.tsx').read_text()
assert '/fixes/preview' in text
assert '预览 DSL 修复' in text
print('frontend static ok')
PY
```

结果：静态检查通过；真实 TypeScript/Vite 构建仍等待依赖安装。

本地启动：

```bash
cd web/frontend
npm install
npm run dev
```

## 修复方案 DSL 应用视图

修复页已接入 DSL preview 表格字段：

1. `preview_id`
2. `status`
3. `fix_rule_id`
4. `block_index` 或 `field`
5. `reason`

当前“应用已确认预览”按钮调用：

```text
POST /api/sessions/{session_id}/fixes/apply-preview
```

阶段性行为是批准所有 `status=preview_ready` 的项目，用于验证后端 executor 和生成 override 边界。下一步应改为逐项勾选、展示 before/after，并在应用前弹出确认。

补充静态验证：

```bash
python3 - <<'PY'
import json
from pathlib import Path
for path in ['package.json','tsconfig.json']:
    json.loads(Path(path).read_text())
source = Path('src/main.tsx').read_text()
for needle in ['/fixes/apply-preview', 'onApplyPreview', 'preview_id']:
    assert needle in source, needle
print('frontend_static_ok')
PY
```

结果：静态检查通过；当前未安装前端依赖，未运行 `npm run build`。

## 候选草案样本回放视图

标记页新增“样本回放”动作：

1. 用户先审核候选并导出草案库。
2. 点击“样本回放”调用 `POST /api/sessions/{session_id}/user-marks/replay-drafts`。
3. 页面展示回放项、可生成 patch、需修订和阻断数量。
4. 具体回放判断仍由 `paper-formater` 负责；前端不解释规则候选语义。

补充静态验证：

```bash
python3 - <<'PY'
import json
from pathlib import Path
for path in ['package.json','tsconfig.json']:
    json.loads(Path(path).read_text())
source = Path('src/main.tsx').read_text()
for needle in ['/user-marks/replay-drafts', 'replayUserMarkDrafts', '样本回放', 'CandidateDraftReplayPayload']:
    assert needle in source, needle
print('frontend_static_ok')
PY
```

结果：静态检查通过；当前未安装前端依赖，未运行 `npm run build`。

## 候选 patch 预览视图

标记页新增“patch 预览”动作：

1. 用户先审核候选、导出草案库并完成样本回放。
2. 点击“patch 预览”调用 `POST /api/sessions/{session_id}/user-marks/preview-patches`。
3. 页面展示规则 patch、修复 patch 和跳过 patch 数量。
4. 具体 patch 定义仍由 `paper-formater` 负责；前端不解释规则候选语义，也不提供正式合并按钮。

补充静态验证：

```bash
python3 - <<'PY'
import json
from pathlib import Path
for path in ['package.json','tsconfig.json']:
    json.loads(Path(path).read_text())
source = Path('src/main.tsx').read_text()
for needle in ['/user-marks/preview-patches', 'previewUserMarkPatches', 'patch 预览', 'CandidatePatchPreviewPayload', '规则 patch', '修复 patch', '跳过 patch']:
    assert needle in source, needle
print('frontend_static_ok')
PY
```

结果：静态检查通过；当前未安装前端依赖，未运行 `npm run build`。

## 候选 patch 审阅包视图

标记页新增“导出审阅包”动作：

1. 用户先审核候选、导出草案库、完成样本回放并生成 patch 预览。
2. 点击“导出审阅包”调用 `POST /api/sessions/{session_id}/user-marks/export-review-package`。
3. 页面展示审阅规则、审阅修复、审阅阻断和审阅退修数量。
4. 审阅包内容仍由 `paper-formater` 负责；前端不解释 patch 语义，也不提供正式合并按钮。

补充静态验证：

```bash
python3 - <<'PY'
import json
from pathlib import Path
for path in ['package.json','tsconfig.json']:
    json.loads(Path(path).read_text())
source = Path('src/main.tsx').read_text()
for needle in ['/user-marks/export-review-package', 'exportUserMarkReviewPackage', '导出审阅包', 'CandidateReviewPackagePayload', '审阅规则', '审阅修复', '审阅阻断', '审阅退修']:
    assert needle in source, needle
print('frontend_static_ok')
PY
```

结果：静态检查通过；当前未安装前端依赖，未运行 `npm run build`。

## 结构确认决策视图

结构页现在支持逐项确认解析结果：

1. 页面优先使用后端随 `GET /structure` 返回的 `structure_confirmation.result.review_items`。
2. 每个结构树节点支持“接受”“退修”“标记”三个动作。
3. “接受/退修”会写入本地 `StructureDecision`，点击“确认结构”后提交到 `POST /structure-confirmations`。
4. “全部接受”用于快速覆盖所有可确认结构节点；是否可进入下一步仍由 `paper-formater` 判断。
5. 页面展示确认状态、已接受数量、需退修数量、未覆盖数量和 blockers 摘要。

补充静态验证：

```bash
node -e "JSON.parse(require('fs').readFileSync('package.json','utf8')); JSON.parse(require('fs').readFileSync('tsconfig.json','utf8')); console.log('frontend_json_ok')"
python3 - <<'PY'
from pathlib import Path
source = Path('src/main.tsx').read_text(encoding='utf-8')
style = Path('src/styles.css').read_text(encoding='utf-8')
for needle in ['StructureDecision', 'StructureConfirmationPayload', 'structureDecisions', 'buildStructureDecision', '全部接受', '确认状态']:
    assert needle in source, needle
for needle in ['selectedAction', 'background: #1d4f7a']:
    assert needle in style, needle
print('frontend_structure_confirmation_static_ok')
PY
```

结果：静态检查通过；当前未安装前端依赖，未运行 `npm run build`。

## 结构确认派生视图

结构页新增“应用确认层”动作：

1. 用户先完成逐项接受/退修并点击“确认结构”。
2. 当确认状态为 `ready` 时，“应用确认层”会调用 `POST /api/sessions/{session_id}/structure-confirmations/apply`。
3. 页面展示派生层 gate、应用摘要、blockers、`content_map_overrides` 和 `chapter_map_overrides`。
4. 应用成功后切换到规则页；后续规则检查、修复预览和生成由后端传入 confirmed map override。
5. 前端不解析结构路径、不改写结构 JSON，只显示 `paper-formater` 返回的派生结果。

补充验证：

```bash
node -e "JSON.parse(require('fs').readFileSync('package.json','utf8')); JSON.parse(require('fs').readFileSync('tsconfig.json','utf8')); console.log('frontend_json_ok')"
python3 - <<'PY'
from pathlib import Path
source = Path('src/main.tsx').read_text(encoding='utf-8')
for needle in ['StructureApplicationPayload', 'applyStructureConfirmation', '/structure-confirmations/apply', '应用确认层', '派生摘要', 'content_map_overrides']:
    assert needle in source, needle
print('frontend_structure_application_static_ok')
PY
npm run build
```

结果：静态检查与 `npm run build` 均通过。

## 论文结构树展示

结构页已从摘要/JSON 展示升级为完整论文结构树：

1. 页面用 `chapter_map` 构建前置部分、章、节、小节和后置部分的树形结构。
2. 结构树默认展开全部分隔点层级，只展示标题、块范围和内容数量。
3. 结构树不再展示正文内容块；正文、表格和图示统一在右侧论文渲染区阅读。
4. 每个分隔点标题右侧提供“确认”“退修”“标记”动作，确认结果仍复用 `StructureDecision` 和 `POST /structure-confirmations`。
5. 分隔点确认 payload 已保留 `title_block`、`start_block`、`end_block`、`kind`、`title` 等字段的扩展位，后续可接入在线边界编辑。
6. 原始结构 JSON 改为折叠展示，作为调试和审计入口保留。

补充验证：

```bash
python3 - <<'PY'
from pathlib import Path
source = Path('src/main.tsx').read_text(encoding='utf-8')
style = Path('src/styles.css').read_text(encoding='utf-8')
for needle in ['PaperStructureNode', 'buildPaperStructureTree', 'PaperStructureNodeView', 'structureNodeToReviewItem', '论文结构树', 'edit_extension']:
    assert needle in source, needle
for needle in ['.paperTree', '.treeNodeHeader', '.treeNodeActions', '.rawStructure']:
    assert needle in style, needle
print('structure_tree_static_ok')
PY
npm run build
```

结果：静态检查与 `npm run build` 均通过。

## 结构退修转标记视图

结构页新增“退修转标记”动作：

1. 用户先在待复核结构项或论文结构树中选择“退修”，再点击“确认结构”。
2. “退修转标记”调用 `POST /api/sessions/{session_id}/structure-confirmations/export-revision-marks`。
3. 页面展示退修导出摘要，包括 created、skipped、blockers、created_marks 和 skipped_decisions。
4. 成功导出的候选仍在“标记”页继续处理，前端不直接写规则库或修复库。
5. 重复点击同一确认报告时，后端按 `decision_id` 幂等跳过，前端只展示 skipped 结果。

补充验证：

```bash
npm run build
```

结果：TypeScript 与 Vite build 均通过。

## 规则问题视图消费边界

规则页现在优先消费后端返回的 `issue_view`：

1. `RuleReportPayload` 增加可选 `issue_view` 字段。
2. `extractRuleIssues()` 先读取 `report.issue_view.issues`，将引擎字段规范化成现有 `RuleIssue` 视图模型。
3. 旧报告或旧后端没有 `issue_view` 时，前端保留原本从 `rule_results` 派生问题的 fallback。
4. 页面组件 `RuleReportDrilldown` 不需要知道问题来自引擎还是 fallback，继续展示位置、期望、当前、证据、修复建议和“转为标记”入口。
5. 后续新增规则失败翻译应优先在 `paper-formater` 的 `rule_issue_view` 中实现，前端只保留兼容层。

验证：

```bash
npm run build
rg "issue_view|normalizeBackendIssue|compareRuleIssues" src -n
```

结果：TypeScript 与 Vite build 通过；静态检查确认前端优先消费后端问题视图，同时保留 fallback 排序和规范化逻辑。

## 生成与验收异步任务计划

解析和规则检查已经通过任务面板展示后台进度，但生成页仍假设 `/generate` 与 `/validate` 会在请求内连续完成。模板填充、DOCX 写入和验收复跑都可能耗时，前端应把它们视为可轮询任务，而不是同步按钮动作。

本轮目标：

1. `generate()` 只提交生成任务并进入生成页，不立即读取完整生成结果。
2. 当最近任务为 `generate_document` 且状态为 `completed` 时，controller 自动提交 `validate_document`。
3. 当最近任务为 `validate_document` 且状态为 `completed` 时，controller 自动刷新在线预览。
4. 使用 ref 记录已经触发过验收的生成任务，避免轮询或缓存恢复造成重复验收。
5. 页面组件继续只消费任务状态、预览 payload 和下载 URL，不解释模板填充规则或 DOCX 结构。

验证计划：

```bash
npm run build
rg "validatedGenerationTaskId|generate_document|validate_document|loadPreview|自动刷新中" src -n
```

## 生成与验收异步任务结果

已完成：

1. `useWorkflowController.generate()` 现在只提交 `/generate`，清空旧生成/预览状态，记录 `generate_document` 任务并切到生成页。
2. Controller 监听最近任务：当 `generate_document` 变为 `completed` 时，自动提交 `/validate`。
3. Controller 使用 `validatedGenerationTaskId` 记录已触发验收的生成任务，避免轮询和缓存恢复导致重复验收。
4. 当 `validate_document` 变为 `completed` 时，controller 自动刷新在线预览并停留在生成页。
5. `App.tsx` 的下载按钮就绪条件改为 `preview.summary.download_ready || generated`，与在线预览恢复策略一致。

验证：

```bash
npm run build
rg "validatedGenerationTaskId|generate_document|validate_document|loadPreview|download_ready|canDownload" src -n
```

结果：TypeScript 与 Vite 生产构建通过；静态检查确认生成完成触发验收、验收完成刷新预览、重复验收防护和下载就绪判断均存在。未运行浏览器端真实后端联调。

## 规则页论文内容对齐

规则页与结构页现在复用同一个论文内容渲染组件：

1. `PaperMarkdownPreview` 的标题统一为“论文内容”，结构页不再显示“论文渲染”。
2. 规则页不再用压平后的段落列表渲染论文，改为消费 `buildPaperStructureTree(structure)` 后交给 `PaperMarkdownPreview`。
3. 规则页仍支持点击格式问题后按 `block_index` 高亮并滚动到对应论文块。
4. 格式规则库区域只展示规则数、节点数、修复覆盖和未覆盖，不再展示 JSON 摘要或具体规则列表。
5. 页面组件仍只消费后端返回的结构和规则报告，不解释规则库定义或修改结构 artifact。

验证：

```bash
npm run build
rg "论文渲染|catalog\\.items|ruleButton|rulePaperView|flattenStructureBlocks|rulePaperBlock" src -n || true
```

结果：React/Vite 生产构建通过；静态检查确认旧规则页论文渲染和格式规则库列表入口已移除。

## 规则检查异步联动

规则检查接口现在会立即返回后台任务，前端不再假定规则报告在同一个请求内可读：

1. `runRules()` 提交 `POST /api/sessions/{session_id}/rules/run` 后只记录 `task_id`。
2. 任务面板继续通过 `/api/tasks/{task_id}` 轮询 `queued/running/completed/failed`。
3. 当最近任务 `kind=run_rules` 且 `status=completed` 时，controller 自动读取 `/api/sessions/{session_id}/rule-report`。
4. 任务面板对 `queued/running` 的规则检查显示“正在检查格式”，避免把排队任务误报为“规则检查完成”。
5. 页面请求契约不变；后端后续从线程切到 RabbitMQ 时，前端仍只依赖 `task_id` 和任务状态。

验证：

```bash
npm run build
rg "run_rules|queued|loadRuleReport|正在检查格式" src -n
```

结果：React/Vite 生产构建通过；静态检查确认规则任务完成后再加载报告。

## AI 分层审计视图

AI 审计页新增会话级“审计 AI 分层”能力：

1. `src/types/workflow.ts` 新增 `AiLaneAuditPayload`，表达后端返回的 lane summary、lane status/risk 分布和每条 lane 的 gate/approval/next_action。
2. `src/app/useWorkflowController.ts` 新增 `aiLaneAudit` 状态和 `auditAiLanes()` action，调用 `POST /api/sessions/{session_id}/ai/lane-audit`。
3. `src/app/App.tsx` 将 `aiLaneAudit`、`auditAiLanes` 和 `canAuditLanes` 传入 `AiAuditPage`。
4. `src/pages/AiAuditPage.tsx` 展示 AI 分层状态、分层数量、风险分布、分层边界摘要和 lane 表格。
5. 页面只展示后端和 `paper-formater` 的审计产物，不解释规则、不执行修复、不调用 AI provider。

验证：

```bash
npm run build
rg "AiLaneAuditPayload|aiLaneAudit|auditAiLanes|审计 AI 分层|ai/lane-audit" src -n
```

结果：React/Vite 生产构建通过；静态检查确认类型、controller action、页面按钮和 endpoint 调用存在。未运行浏览器端真实后端联调。

## 任务状态自动轮询

前端任务状态面板已从手动刷新推进到“活动任务自动刷新”：

1. `src/types/workflow.ts` 的 `TaskRecord` 增加 `execution.mode`，用于展示后端任务当前执行车道。
2. `src/app/useWorkflowController.ts` 在最近任务状态为 `queued` 或 `running` 时，每 `2500ms` 静默刷新 `/api/tasks/{task_id}`。
3. 同一轮询会同步刷新当前 session 的 `/api/sessions/{session_id}/tasks`，让会话时间线跟随后台任务变化。
4. `src/components/tasks/TaskStatusPanel.tsx` 展示执行模式和“自动刷新中”提示。
5. 手动刷新最近任务和会话时间线入口仍保留。

边界：

1. 当前后端任务仍是 `inline` 同步执行，所以轮询主要服务后续后台队列化和长任务迁移。
2. 前端不解释任务 `result` 内的规则报告、修复 DSL、AI evidence packet 或 DOCX 产物。
3. 本轮不引入 WebSocket、SSE、新状态库或新依赖；真正后台化后可继续复用现有 `TaskRecord` 和 `TaskHistoryPayload`。

验证：

```bash
npm run build
rg "isTaskPolling|autoRefresh|执行：|自动刷新中|execution\\?|setInterval|queued" src -n
```

结果：React/Vite 生产构建通过，静态检查确认轮询状态、执行模式展示和活动任务判断均存在。未运行浏览器端真实后端联调。

## 轻量会话任务时间线

前端任务面板现在使用轻量会话时间线：

1. `useWorkflowController` 请求 `/api/sessions/{session_id}/tasks?limit=12`，只拉取最近 `12` 条任务摘要。
2. `TaskRecord` 增加 `has_result`，用于标记该任务存在完整结果，但主界面不直接展示“有结果”。
3. `TaskStatusPanel` 的时间线显示用户可读流程动作和业务结果；后端 `kind/status/phase/updated_at/error` 只作为映射输入，不直接暴露为主文案。
4. 最近任务详情仍通过 `/api/tasks/{task_id}` 单独读取完整 task JSON。
5. 页面不读取或解释任务 `result` 中的结构解析、规则报告、修复 DSL、AI evidence 或生成验收内容。

验证：

```bash
npm run build
rg "tasks\\?limit=12|TaskHistoryPayload|确认论文结构|检查论文格式" src -n
```

结果：TypeScript 与 Vite build 通过，静态检查确认轻量时间线请求、任务类型和用户可读任务面板文案存在。未运行浏览器端真实后端联调。

## 生成页在线预览

生成页现在支持在线审阅预览：

1. `src/types/workflow.ts` 新增 `PreviewPayload`。
2. `src/app/useWorkflowController.ts` 新增 `preview` 状态和 `loadPreview` action，生成或修复复跑后会拉取 `/api/sessions/{session_id}/preview`。
3. `src/pages/GeneratePage.tsx` 新增“刷新预览”按钮、预览状态摘要和 `srcDoc` iframe。
4. `src/styles.css` 新增 `.previewShell`、`.previewHeader`、`.previewFrame` 和 `.emptyPreview` 样式。
5. 生成页仍只展示 Web API 返回的只读 HTML；不解析规则、不执行修复、不读取本地 DOCX 路径。

边界：

1. 第一版预览是审阅视图，不承诺还原 Word 分页、页眉页脚、制表符、图片锚点或字体度量。
2. DOCX 下载仍以 `/api/sessions/{session_id}/download` 为唯一入口。
3. 后续若接入 PDF/图片预览，应继续通过后端返回受控 URL 或 HTML，不让 React 读取服务器路径。

验证：

```bash
npm run build
rg "/preview|preview\\?|在线预览|srcDoc" src -n
```

结果：TypeScript 与 Vite build 通过，静态检查确认 preview action 与 iframe 展示存在。

## Workflow Controller 边界

前端工作台已把跨页状态和 API 编排从 App shell 中拆出：

1. `src/app/useWorkflowController.ts` 承载 workflow state、derived state、错误处理、忙碌状态和全部后端 API action。
2. `src/app/App.tsx` 只负责 topbar、阶段 tabs、错误提示和页面 props 组装，当前为 `137` 行。
3. `src/pages/AiAuditPage.tsx` 承载独立 AI 审计阶段，展示 AI 规则 readiness 与 AI evidence audit 摘要。
4. `src/pages/*` 继续只表达页面交互；结构、规则、AI 审计、修复、标记和生成页面都不直接解释 DOCX、规则 DSL 或 OOXML。
5. `src/api/client.ts` 仍只表达 HTTP 请求契约；`src/types/workflow.ts` 仍只表达后端响应和视图模型。
6. 关键执行路径 `structure-confirmations`、`fixes/apply-preview-and-rerun` 和 `user-marks/gate-merge` 均保留在 controller hook 中。

补充验证：

```bash
npm run build
wc -l src/app/App.tsx src/app/useWorkflowController.ts src/pages/AiAuditPage.tsx
rg "structure-confirmations|fixes/apply-preview-and-rerun|user-marks/gate-merge|export function useWorkflowController|export const stages|stage === \"ai\"|AI 审计" src/app src/pages -n
```

结果：TypeScript 与 Vite build 通过；`src/app/App.tsx` 为 `137` 行，`src/app/useWorkflowController.ts` 为 `494` 行，`src/pages/AiAuditPage.tsx` 为 `94` 行。

## AI 审计页

前端新增独立 AI 审计阶段，用于集中展示规则判定和修复证据中适合 AI 参与的边界：

1. `src/types/workflow.ts` 的 `Stage` 增加 `ai`，`useWorkflowController` 的阶段列表增加“AI 审计”。
2. `src/pages/AiAuditPage.tsx` 展示 AI 规则 readiness、AI evidence audit、未就绪规则、证据定位和应用车道摘要。
3. `auditAiRuleReadiness` 与 `auditAiEvidence` 成功后切到 `ai` 阶段，避免规则页和修复页继续承载 AI 审计摘要。
4. 页面只触发既有后端审计 endpoint，不写规则库、不写修复库、不修改 DOCX，也不执行模板填充。
5. 该页后续可继续扩展 deterministic、ai_assisted、ai_primary、human_required 的规则执行策略解释与人工确认入口。

补充验证：

```bash
npm run build
wc -l src/pages/AiAuditPage.tsx src/app/App.tsx src/app/useWorkflowController.ts
rg "AiAuditPage|AI 审计|\"ai\"|setStage\\(\"ai\"\\)" src -n
```

结果：TypeScript 与 Vite build 通过；`AiAuditPage.tsx` 为 `94` 行，AI 审计阶段和跳转路径均可静态检出。

## 工作流类型边界

前端已完成第一步框架拆分：

1. `src/types/workflow.ts` 承载工作台阶段、文档/会话、结构解析结果、规则报告、修复预览、AI readiness、用户标记候选和生成复跑摘要类型。
2. `src/api/client.ts` 继续只承载 HTTP 基础封装和后端请求体 schema 对齐类型。
3. `src/main.tsx` 已收敛为挂载层，当前为 `10` 行。
4. `src/app/App.tsx` 暂时承载工作台主体和 workflow 函数，作为下一步拆分 `pages/` 与 `components/` 的 App shell。

这个边界用于支撑下一步把上传、结构、规则、修复、标记和生成视图迁入 `pages/`，同时避免页面拆分时复制类型定义。

补充验证：

```bash
npm run build
wc -l src/main.tsx src/app/App.tsx src/types/workflow.ts src/api/client.ts
rg "structure-confirmations|fixes/apply-preview-and-rerun|user-marks/gate-merge|论文结构树|export default function App" src/main.tsx src/app/App.tsx -n
```

结果：TypeScript 与 Vite build 通过；`src/main.tsx` 为 `10` 行；关键工作流路由和结构树标题仍在 `src/app/App.tsx`。

## 结构页论文 Markdown 渲染区

结构页现在保留原有论文结构树和确认动作，同时新增只读论文渲染区：

1. 左侧展示整篇论文的 Markdown 风格阅读区，右侧展示收窄后的结构树。
2. 渲染区按 `chapter_map` 的前置、章、节、小节和后置部分生成最多三级标题样式。
3. 正文块来自 `content_map.items`，继续按 `block_index` 归入对应结构分隔点；论文渲染区使用完整文本，不使用结构树摘要截断。
4. 表格块优先使用 `source_cells` 渲染为 HTML 表格；如果只有 `|` 分隔文本，则降级为简单表格。
5. 图、图题或图片类块先渲染为图示占位和题注；后续再扩展真实图片预览。
6. 签名、签字相关标签行渲染为横线占位；日期行和 `cover_office_signature` 这类非签名填写行保持普通正文，避免占位错位。
7. 目录块按行展示；若 Word 目录内容被解析为单行文本，前端按“第 N 章 / n.n / n.n.n”标题编号边界拆分为多行。
8. 列表块优先使用 `paragraph_texts`、`body_list_group_kind`、`is_list_group`、`list_levels` 和 `list_num_ids` 识别；若解析产物缺少列表字段，则降级识别 Markdown 常见列表前缀并渲染为 `ol`/`ul`。
9. 论文内容只读，浏览器原生支持选中文本。
10. 在论文渲染区点击或选中文本，会高亮并滚动右侧结构树到对应分隔点。
11. 点击结构树分隔点标题，会滚动左侧论文渲染区到对应分隔点。
12. 结构树默认展示全部层级，不再需要手动展开节点。
13. 当结构节点的 label 和 title 相同，例如 `copyright_authorization`，标题只显示一次。

边界：

1. 本轮不引入 Markdown 依赖库，也不渲染任意用户 Markdown/HTML，避免扩大安全面。
2. 前端不修改 `content_map` 或 `chapter_map`，只消费已有结构产物。
3. 目录分行是阅读层启发式展示，不还原 Word 目录域、页码右对齐和制表符前导点。
4. 列表渲染保留只读阅读语义，不尝试还原 Word 编号样式、缩进层级和多级列表模板。
5. 复杂图表、图片资源、脚注、公式和引用样式后续单独扩展。

补充验证：

```bash
npm run build
```

结果：TypeScript 与 Vite build 均通过。

## 2026-05-05 修复复跑清零复测

本轮未修改前端代码。`paper-formater` 修正封面题目样式生成和规则取证后，前端只做生产构建复测，确认现有工作台仍可消费后端修复复跑结果。

验证：

```bash
npm run build
```

结果：TypeScript 与 Vite build 通过。

前端结论：

1. 前端无需新增封面规则或修复逻辑；规则报告和修复复跑结果继续由后端 API 返回。
2. 当前已由 HTTP smoke 验证修复复跑清零，前端下一步应补真实浏览器工作台交互 smoke。

## 2026-05-05 规则页任务运行态与 AI 错误提示

问题：

1. 点击“运行规则”后，按钮只在提交请求期间短暂显示 `规则检查中`；后台 `run_rules` 任务仍在执行时，按钮已经恢复。
2. 线上报告显示 AI 规则被尝试执行，但当前 provider API key 未配置，错误只埋在原始 JSON 中，用户容易误判为 AI 没有运行。

实现：

1. `useWorkflowController` 新增 `isRulesTaskRunning` 与 `isAiRuleReadinessTaskRunning`，从 `lastTask` 和 `taskHistory` 判断 `queued/running` 的任务。
2. `RulesPage` 使用上述状态控制按钮文案和禁用态。
3. `lib/rules.ts` 新增 `summarizeAiRuntimeWarnings()`，从规则报告里的 `ai_review.results[].error` 聚合 AI provider 错误。
4. 规则页在 AI 不可用时展示黄色提示，直接显示如 `missing DASHSCOPE_API_KEY` 或 `missing DEEPSEEK_API_KEY` 的原因。

验证：

```bash
npm run build
rg "isRulesTaskRunning|isAiRuleReadinessTaskRunning|summarizeAiRuntimeWarnings|warningNotice" src -n
```

结果：TypeScript 与 Vite build 通过；静态检查确认规则任务状态和 AI 错误提示已接入。

## 2026-05-05 Controller 支撑层拆分计划

当前 `src/app/useWorkflowController.ts` 已经从 `App.tsx` 中拆出，但仍包含一部分框架工具：阶段定义、缓存读写、URL 分享参数、分享链接生成、上传文件 SHA-256 和重复论文预检。这些逻辑不是页面组件，也不是论文规则或修复执行，适合先收敛到独立支撑模块。

计划：

1. 新增 `src/app/workflowSupport.ts`，承载阶段定义、`paper-web-workflow-v1` 缓存、URL 参数读写、分享链接生成、文件 hash 和重复论文预检。
2. `src/app/useWorkflowController.ts` 只导入这些 helper，继续负责状态、任务轮询、API action 和页面阶段切换。
3. `src/app/App.tsx` 仍从 controller 模块获得 `stages`，不直接触碰缓存或 URL。
4. 不修改 API client、请求类型、后端 endpoint、页面文案或样式。

验证：

```bash
npm run build
rg "workflowSupport|readWorkflowCache|sha256File|workflowShareUrl|stages" src/app src -n
```

## 2026-05-05 Controller 支撑层拆分结果

实现：

1. 新增 `src/app/workflowSupport.ts`，集中 `stages`、cache、URL 分享参数、分享链接、文件 SHA-256 和重复论文预检。
2. `src/app/useWorkflowController.ts` 删除内联支撑 helper，改为从 `workflowSupport.ts` 导入。
3. `src/app/useWorkflowController.ts` 从 `1171` 行降到 `1066` 行；`src/app/workflowSupport.ts` 为 `124` 行。
4. `src/app/App.tsx` 继续从 controller 模块导入 `stages`，页面组件不接触缓存、URL 或文件 hash。
5. API client、后端接口、页面文案和样式未做有意变更。

验证：

```bash
npm run build
wc -l src/app/useWorkflowController.ts src/app/workflowSupport.ts src/app/App.tsx
rg "workflowSupport|readWorkflowCache|sha256File|workflowShareUrl|stages" src/app src -n
```

结果：TypeScript 与 Vite build 通过；静态检查确认支撑 helper 已迁出 controller。

后续：

1. `useWorkflowController.ts` 仍是最大文件，下一步优先拆 task polling/status selector 或按 workflow action 分组。
2. 真实浏览器工作台 smoke 仍未覆盖，应继续验证上传、选择历史流程、运行规则、选择 preview、应用修复并复查、预览和下载。

## 2026-05-06 AI 辅助修复拆流计划

当前使用指引要求五步主流程保持清晰：上传、结构解析、规则检查、修复处理、生成下载。AI 审计、规则库和主动标记属于辅助工作区。本轮继续压缩修复处理页职责，把 AI 证据审计和 AI 建议预览移出修复处理主页面。

执行计划：

1. 新增辅助页“AI 修复”，说明它只服务内容理解型修复建议，不直接应用修改。
2. “AI 修复”页提供 AI 证据审计和预览 AI 建议；建议生成后提示回到修复处理页逐项确认。
3. 修复处理页删除 AI 辅助折叠区，只保留待处理、可预览、已确认、复跑状态、规则修复预览和应用复跑。
4. 主流程交接条仍只出现在五个主流程页面；AI 修复不展示交接条。
5. Workflow smoke 增加 AI 修复辅助页、修复处理页隔离和 README 指引检查。

## 2026-05-06 AI 辅助修复拆流结果

已完成：

1. 辅助工作区新增“AI 修复”页面，专门承载 AI 证据审计和 AI 建议预览。
2. “AI 修复”页面展示待修复任务、待 AI 建议、证据状态和建议预览数量，并明确“不能直接应用”。
3. 修复处理页删除 AI 辅助折叠区，主动作继续收敛为生成修复预览、应用已确认修复并复跑、生成论文。
4. AI 建议生成后复用同形 preview 数据，用户仍需要回到修复处理页逐项确认采用。
5. Workflow smoke 增加辅助页契约和主页面隔离检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：12 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。

二次分析：

1. 修复处理页从“规则修复 + AI 建议 + 诊断”进一步收敛为“确认并应用修复”，更符合五步主流程。
2. AI 修复页只生成建议，不应用修改；这保留了 AI 辅助能力，但不会把 AI 审计变成普通修复流程的默认动作。
3. 仍需真实浏览器检查辅助工作区新增入口的折叠导航、移动端换行和回到修复处理按钮可发现性。

## 2026-05-06 规则页 AI 诊断收敛计划

规则检查页的主任务是阅读当前论文检查报告，并决定生成待修复任务、进入修复处理或跳过修复进入生成。AI readiness 摘要用于排查 AI 规则配置，不应默认挤在论文报告和问题 drilldown 之间。

执行计划：

1. 规则页主内容保留论文检查报告、AI 运行错误提示、规则问题 drilldown 和修复交接按钮。
2. 将 AI readiness 摘要放入“诊断与高级操作”折叠区，与“查看规则库”“检查 AI 规则配置”并列。
3. 不改变 `AiRuleReadinessSummary` 组件、后端 API、规则报告数据或 AI readiness payload。
4. Workflow smoke 增加规则页隔离检查，确保 AI 配置摘要不会回到主报告区。
5. 完成后运行 `npm run smoke:workflow`、`npm run build` 和 `git diff --check`。

## 2026-05-06 规则页 AI 诊断收敛结果

已完成：

1. 规则检查页把 AI readiness 摘要移入“诊断与高级操作”折叠区。
2. 主报告区保留论文检查指标、AI 运行错误提示、问题 drilldown 和修复/生成交接按钮。
3. AI readiness 组件本身未改动；后端 API、规则报告、AI readiness payload 和任务状态均未改动。
4. Workflow smoke 增加 `诊断与高级操作` 到 `AiRuleReadinessSummary` 的顺序检查，防止该摘要回到主报告区。

验证：

```bash
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：12 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。

二次分析：

1. 规则页主线更清楚：默认先读论文报告，再决定生成待修复任务或进入下一步。
2. AI readiness 仍可从同一页诊断区展开，不需要新增辅助入口或改变导航。
3. 仍需真实浏览器检查诊断区展开后的长表格、移动端换行和按钮可发现性。

## 2026-05-06 主流程入口条件前置计划

当前主流程已经有顶部“当前步骤边界”和底部“主流程交接条件”，但用户刚进入页面时仍需要滚动到底部才知道本页是否具备前置条件。例如规则页缺结构确认、修复页缺待修复任务、生成页尚未生成时，页面主按钮虽然会禁用或提示，但阻断原因不够前置。

执行计划：

1. 在 App shell 中新增主流程“进入条件”提示，位置放在步骤边界和推荐操作顺序之后、具体页面内容之前。
2. 进入条件复用现有 `buildHandoffReadiness` 派生结果，不新增后端字段，也不改变页面导航权限。
3. 提示只在五个主流程页面展示；AI 审计、AI 修复、规则库和主动标记仍不展示，避免辅助流程污染标准论文处理流。
4. 文案区分等待、需处理和可继续三类状态，并指向当前页应先完成的动作。
5. 更新 workflow smoke，防止后续把进入条件移除或错误展示到辅助工作区。

## 2026-05-06 主流程入口条件前置结果

已完成：

1. `App.tsx` 新增 `WorkflowEntryReadiness`，在推荐操作顺序之后、具体页面内容之前展示“进入条件”和“当前页面”。
2. 进入条件复用 `buildHandoffReadiness`，与底部主流程交接条件保持同一套等待、需处理、可继续判断。
3. 入口条件只在上传、结构解析、规则检查、修复处理、生成下载五个主流程页面展示；辅助工作区不展示。
4. `styles.css` 增加 `workflowEntryReadiness` 样式，桌面双列、移动端单列，并沿用 ready/waiting/attention 三类状态色。
5. Workflow smoke 增加入口条件、展示位置和 README 契约检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：历史结果见对应提交记录；该顶部入口条件小部件已在后续“移除顶部流程说明小部件”中删除。

## 2026-05-06 移除顶部流程说明小部件计划

根据用户反馈，前端页面不再展示顶部“本页只处理、本页不处理、完成后交接”以及“进入条件、当前页面”这些小部件。页面顶部保留阶段说明和推荐操作顺序，底部保留主流程交接条。

执行计划：

1. 从 `App.tsx` 移除 `stepBoundary` 区块。
2. 从 `App.tsx` 删除 `WorkflowEntryReadiness` 组件和渲染入口。
3. 从 `styles.css` 删除 `stepBoundary` 和 `workflowEntryReadiness` 样式及移动端引用。
4. 更新 workflow smoke，从要求存在改为要求不得回归。
5. 同步更新 README，记录这些小部件已移除。

## 2026-05-06 移除顶部流程说明小部件结果

已完成：

1. 前端不再渲染“本页只处理、本页不处理、完成后交接”顶部小部件。
2. 前端不再渲染“进入条件、当前页面”顶部小部件。
3. 对应 CSS 已删除，移动端布局引用也已清理。
4. 底部“主流程交接”仍保留，并继续展示交接条件。
5. Workflow smoke 增加负向检查，防止这些顶部小部件回归。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 14 项通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器页面截图 smoke。

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 12 项通过；React/Vite 生产构建通过；diff 空白检查通过。

二次分析：

1. 用户刚进入某个主流程页时即可看到是否缺上传、缺解析、缺结构确认、缺规则报告、缺修复队列、缺生成结果或已可下载，不必滚动到底部判断。
2. 因为复用底部交接条件派生逻辑，本轮没有新增一套容易分叉的流程状态判断。
3. 剩余风险是未运行真实浏览器桌面和移动截图 smoke；需要检查入口条件双列/单列、长中文文案和状态色在真实页面中的视觉权重。

## 2026-05-06 上传页长文本布局保护计划

上一轮上传页已经拆出“上传解析处理台”，但真实浏览器 smoke 仍未完成。当前沙箱仍禁止 Vite 监听本地端口，因此本轮先把最明确的视觉风险转成源码级布局约束：长文件名、长 `document_id`、长分享链接和解析历史行不能撑破上传页。

执行计划：

1. 保持上传、去重、解析、历史流程选择和 session 恢复逻辑不变。
2. 给上传页论文元信息、分享链接和解析历史行补明确的长文本容器与 `title`，方便用户查看完整值。
3. CSS 增加可复用长文本换行类，移动端解析历史行降为单列。
4. Workflow smoke 增加上传页长文本布局契约检查。
5. 再次尝试 Vite dev server；如仍被沙箱拒绝，将该限制作为验证风险记录。

## 2026-05-06 上传页长文本布局保护结果

已完成：

1. `UploadPage` 的文件名、`document_id`、论文链接和流程链接使用 `breakableValue`/`breakableLink` 容器。
2. 解析历史行的流程摘要、状态和时间补充 `title`，保留网格布局下的省略显示。
3. `styles.css` 增加长文本换行规则，移动宽度下解析历史按钮改为单列，降低长状态或长时间文案挤压风险。
4. Workflow smoke 增加上传页长文本和样式契约检查。

验证：

```bash
cd web/frontend
npm run dev -- --host 127.0.0.1 --port 4173
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：Vite dev server 仍因 `listen EPERM: operation not permitted 127.0.0.1:4173` 无法启动；14 个 workflow smoke 检查通过，React/Vite 生产构建通过，Web diff 空白检查通过。

二次分析：

1. 上传页仍只处理论文记录、解析流程和结构交接，不提前解释结构、规则或修复 DSL。
2. 长文本保护属于前端展示稳定性，不改变后端 token、上传查重或 `paper-formater` 解析产物。
3. 真实浏览器截图仍是剩余风险，重点检查桌面三列处理台、移动单列、长分享链接和历史流程按钮。

## 2026-05-06 移除任务手动刷新按钮结果

已完成：

1. 任务状态面板不再展示“刷新任务”和“刷新时间线”按钮。
2. `TaskStatusPanel` 删除手动刷新相关 props，只保留任务状态、时间线、主流程状态条和自动刷新提示。
3. App shell 不再向任务面板传入 `loadTask()` 和 `loadTaskHistory()` 手动刷新回调。
4. Workflow smoke 增加负向检查，防止两个按钮或回调重新出现。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：14 个 workflow smoke 检查通过；React/Vite 生产构建通过；Web diff 空白检查通过。

二次分析：

1. 删除按钮只影响任务状态面板的手动刷新入口，不改变自动轮询、任务读取 API、历史任务展示或主流程状态条。
2. 用户仍可通过发起具体业务动作触发任务刷新；运行中的任务继续显示“自动刷新中”。

## 2026-05-06 生成问题对象章节兜底结果

已完成：

1. 生成下载页“未解决与新增问题”表格的列名从“问题对象”调整为“问题对象（含章节）”。
2. `src/lib/generation.ts` 新增 `buildIssueChapterPath`，从规则结果顶层、所有 `failure_details` 和失败串中提取章节与小节。
3. “定位信息”和“问题对象（含章节）”都优先展示章节路径；如果生成后对比 payload 没有章节证据，则显示“章节：未定位（需回到结构解析确认）”。
4. 题注、文本片段和角色继续作为章节之后的辅助定位，不再让用户只看到片段却不知道属于哪一章。
5. Workflow smoke 增加章节兜底契约检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：14 个 workflow smoke 检查通过；React/Vite 生产构建通过；Web diff 空白检查通过。

二次分析：

1. 前端能做到的是消费并优先展示章节证据，不能凭空从缺失字段里推断章节。
2. `paper-formater` 已补齐规则失败明细里的 `chapter_title/section_title` 字段别名，生成后对比会继续把这些字段传给本页面。
3. 如果仍显示“章节：未定位”，说明该失败项在结构解析、结构确认应用或生成后规则报告阶段没有可用章节证据，需要回到结构解析确认。

## 2026-05-06 生成问题右侧论文定位结果

已完成：

1. 生成下载页“未解决与新增问题”区域恢复左右分栏：左侧问题表格，右侧“论文内容辅助定位”。
2. `GeneratePage` 复用结构页的 `PaperMarkdownPreview`，论文内容来自 `structure.content_map/chapter_map` 派生的结构树。
3. `src/lib/generation.ts` 为生成后问题行新增 `blockIndexes`，从 `failure_details.block_index/line_number` 和 failure 串中的 `block:N` 提取定位块。
4. 点击问题行会选中该问题，并在右侧论文内容中高亮对应块；没有块号证据时显示“暂无块号证据”。
5. Workflow smoke 增加分栏、论文内容、选中问题和 block index 契约检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

二次分析：

1. 该改动只恢复定位辅助视图，不恢复早期在线预览下载前主视图；生成页仍优先展示未解决/新增问题。
2. 前端只消费已有结构解析和规则失败证据，不推断论文结构、不改写规则报告、不执行修复。
3. 剩余风险：未运行真实浏览器截图 smoke，需要检查右侧论文内容在桌面高度、移动单列和长表格块下的滚动体验。

## 2026-05-06 生成问题列表列收敛结果

已完成：

1. 左侧“未解决与新增问题”列表去掉“定位信息”和“规则”两列，避免五列表格在分栏布局中压缩核心内容。
2. 当前表头保留“状态、问题对象（含章节）、说明”。
3. 章节、小节、题注、文本片段和失败对象继续集中展示在“问题对象（含章节）”列。
4. 右侧论文内容辅助定位不变，点击问题行仍根据 block index 高亮论文块。
5. Workflow smoke 增加负向检查，确认生成问题表格不再出现“定位信息”和“规则”列。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

二次分析：该改动只收敛列表信息密度，不改变生成后对比、章节证据提取、右侧论文定位或下载逻辑。

## 2026-05-06 生成后验证映射测试计划

生成下载页已经把生成后对比 payload 的解析下沉到 `src/lib/generation.ts`，但此前主要依赖 workflow smoke 的源码契约检查。为降低后续后端 comparison payload 字段扩展时的回归风险，本轮补一个真实调用纯函数的前端测试。

执行计划：

1. 新增 `test/generation-lib-smoke.mjs`，通过 TypeScript 编译器临时转译并调用 `src/lib/generation.ts`。
2. 构造包含 `resolved_rules`、`unresolved_rules`、`new_failed_rules` 的生成后对比 payload。
3. 验证章节、小节、题注、文本片段、角色、失败说明和 block index 都能进入下载前验证行。
4. 新增 `npm run smoke:generation`，与现有 `npm run smoke:workflow` 分离，避免 workflow smoke 继续膨胀。
5. 不改 React 页面、后端 API、生成任务编排、下载 URL 或 `paper-formater` 引擎逻辑。

## 2026-05-06 生成后验证映射测试结果

已完成：

1. `test/generation-lib-smoke.mjs` 已落地，直接调用 `buildGeneratedVerificationRows` 和 `labelComparisonStatus`。
2. 测试覆盖仍未解决、新增问题和已自动解决三类行。
3. 测试确认章节、小节、题注、角色中文化、失败实际值/期望值和块号证据不会在前端映射层丢失。
4. `package.json` 新增 `smoke:generation` 脚本，后续生成页或 comparison payload 变更可单独运行。

验证：

```bash
cd paper/frontend
npm run smoke:generation
npm run smoke:workflow
npm run build
```

结果：三组前端验证通过。`smoke:generation` 输出 `generation lib smoke passed`，workflow smoke 14 项通过，React/Vite 生产构建通过。

二次分析：

1. 该测试补上了“源码存在”之外的行为验证，能更早发现生成后问题列表失去章节、题注或块号证据。
2. 测试仍是前端 payload 级 smoke，不替代真实 DOCX 从生成、验收、规则复跑到下载的端到端 HTTP smoke。
3. 后续应继续用真实样本验证旧 comparison payload 缺少 `failure_details` 时的兜底展示。

## 2026-05-06 后置复跑计划展示结果

执行计划：

1. 让修复处理页展示后端 session 中保存的 `fix_post_check_plan`。
2. 当前任务刚完成但 session 尚未重新加载时，从 `repairRerun.application.post_check_plan` 回退展示。
3. 页面只展示计划状态、规则复查项、审计复查项和学生范围，不解释规则 DSL。
4. Workflow smoke 增加契约检查。

已完成：

1. `SessionState` 新增 `fix_post_check_plan`，`RepairRerunPayload.application` 新增 `post_check_plan`。
2. `FixesPage` 新增“后置复跑计划”子面板；未生成计划时明确提示先应用已确认修复并复跑。
3. 新增 `.postCheckPlanPanel`、`.postCheckGrid` 和 `.postCheckStudents` 样式，移动端改为单列。
4. App shell 把 session 持久化计划和当前 task result 统一传入修复页。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 14 项通过，React/Vite 生产构建通过。

二次分析：

1. 这是展示层补齐，不改变修复 preview、用户确认、应用修复或生成下载 API。
2. 前端只消费 `post_checks` 已编译后的 JSON 计划，不读取或解释 `paper-formater/docs/fix-rule-definition.md`。
3. 下一步应补 HTTP smoke，确认刷新恢复 session 后仍能展示 `fix_post_check_plan`。

## 2026-05-06 AI 审计待处理规则筛选结果

执行计划：

1. 修正 AI 审计页“需处理的 AI 规则”筛选逻辑。
2. 保持前端只消费 `paper-formater` 的 readiness、issues 和 warnings，不解释正式规则 JSON。
3. 把筛选函数下沉到 `src/lib/rules.ts`，页面只负责展示。
4. Workflow smoke 增加负向检查，防止再次把 `ready_for_*` 状态误判为需处理。

已完成：

1. `filterActionableAiRuleReadinessItems` 只把 `needs_rule_design_repair`、存在 issues 或存在 warnings 的规则列入待处理。
2. `AiAuditPage` 改为使用 `actionableRules`，不再用 `readiness !== "ready"` 粗略判断。
3. Workflow smoke 新增“AI audit only flags actionable rule readiness”契约检查。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build

cd ..
python3 -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：workflow smoke 15 项通过，React/Vite 生产构建通过，后端契约测试 2 项通过，后端部署脚本 check-only 通过。

二次分析：

1. 该问题属于 Web 展示层语义错误，不是引擎规则判定错误。
2. AI 规则 readiness 的“可执行”状态可能是 `ready_for_ai_primary_judgement` 或 `ready_for_ai_assisted_review`，不能按是否等于 `ready` 判断。
3. 前端仍不改变 AI primary 阻断、人工确认、修复审批或 provider 配置逻辑。

## 2026-05-06 规则库判定分层展示结果

本轮前端只扩展“格式规则库”辅助页的只读诊断，不改变主流程页面和当前论文规则检查：

1. 引擎契约健康检查新增“规则判定车道”和“规则修复意图”分布。
2. 规则库目录分布新增“判定车道”“修复意图”和“后置复查”。
3. `EngineContractPayload` 与 `FormatRuleCatalogPayload` 类型补充分层计数字段。
4. workflow smoke 增加契约检查，防止规则库页失去 AI/传统规则分层展示。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
```

结果：15 项 workflow smoke 通过。

二次分析：

1. 该页面仍只是辅助诊断页，不检查当前论文、不生成修复队列、不写规则库。
2. 前端展示的是后端汇总后的分层计数，不读取 `paper-formater/docs`，也不推断某条规则是否通过。
3. 后续若要展示单条规则的 AI evidence，应继续从规则报告或 AI 审计产物读取，而不是在前端重新解释正式规则 JSON。

## 2026-05-06 统一 Loading 反馈方案与结果

本轮解决按钮点击后缺少即时反馈的问题。实现思路不是给每个按钮临时改文案，而是在工作台层建立统一动作 loading 能力：

1. `useWorkflowController` 新增 `activeActions`、`activeActionLabel` 和 `loadingActions`。
2. 所有用户触发的请求通过带 `actionId` 和文案的 `run()` 注册动作状态。
3. `components/common.tsx` 新增 `LoadingButton` 和 `Spinner`，按钮 loading 时自动禁用、显示 spinner 和 loading 文案。
4. App shell 新增顶部细 loading bar 和当前动作状态 pill，补齐“按钮点击后到任务出现前”的反馈空窗。
5. 主流程按钮已接入：上传解析、结构确认、规则运行、修复队列、修复预览、应用复跑、生成论文。
6. 辅助工作区按钮已接入：规则库刷新、AI 审计、AI 修复、主动标记提交、治理阶段和候选审核。

边界保持不变：

1. 前端只展示“本地动作正在提交”和“后端任务正在运行”。
2. 成功、失败、阻断和复跑结论仍以 FastAPI task 与 `paper-formater` 产物为准。
3. loading 组件不解释规则、不执行修复、不改写 session 状态。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 16 项通过；React/Vite 生产构建通过。

二次分析：

1. 这次补的是交互反馈基础设施，后续新增按钮时应优先使用 `LoadingButton` 和 `actionId`，不要再直接裸写异步按钮。
2. 后台长任务仍由任务面板负责；按钮 spinner 只覆盖用户点击后的即时等待。
3. 剩余视觉风险是真实浏览器下检查 spinner、顶部 loading bar 和长按钮文案在移动宽度下的排布。

### 2026-05-06 全局按钮点击转圈阴影结果

本轮在统一 loading 能力之上，补齐所有按钮的即时点击反馈：

1. App shell 增加 `onClickCapture={markClickedButton}`，捕获所有未禁用的普通按钮点击。
2. 被点击按钮短暂添加 `clickSpinning` class，560ms 后自动移除。
3. `styles.css` 新增 `button.clickSpinning::before/::after`，展示居中转圈和带阴影的浅色背景。
4. 已处于 `isLoading` 的异步按钮不重复触发短动画，避免两个 spinner 混在一起。
5. workflow smoke 增加契约检查，固定全局点击捕获、阴影背景和短 spinner 动画。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 16 项通过；React/Vite 生产构建通过。

二次分析：短点击动画负责“我点到了”的即时反馈，`LoadingButton` 负责真实异步等待。两者分层后，导航、切换、结构树选择等普通按钮也会有转圈阴影，而规则检查、生成论文等长动作仍显示持续 loading。

## 2026-05-06 模板填充契约展示计划与结果

本轮继续完善辅助工作区的引擎契约健康检查。后端已经从 `paper-formater` 透传模板填充契约，前端只把它展示为只读摘要，不解释模板 DOCX、不判断当前论文是否能生成。

已完成：

1. `EngineContractPayload.template` 补充模板填充字段、填充车道和生成门禁类型。
2. 规则库辅助页新增“模板填充契约”摘要，展示封面字段、签名槽位、保留对象和构建步骤。
3. 同页新增“模板填充车道”和“模板生成门禁”分布，说明生成依赖结构确认、修复批准和生成后规则对比。
4. Workflow smoke 固定这些只读展示，防止模板契约又退化为只有“模板存在”。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 16 项通过；React/Vite 生产构建通过。

二次分析：前端现在能说明模板生成为什么需要确认结构、审批修复和复跑验收，但执行仍由后端任务和 `paper-formater` 引擎完成。真实浏览器下仍需检查规则库页新增分布卡片在移动宽度下的换行。

## 2026-05-06 AI 能力契约展示计划与结果

本轮继续扩展“格式规则库”辅助页的只读诊断。后端已透传 `ai-capability-contract`，前端只展示摘要，不读取规则 JSON、不执行 AI、不判断当前论文合规。

已完成：

1. `EngineContractPayload.ai_capability` 增加结构车道、AI 规则、AI primary 规则、AI 填充修复和分布计数字段。
2. 规则库辅助页新增“AI 能力契约”摘要，展示三条主线里的 AI/规则职责边界。
3. 同页新增“AI 能力判定车道”“AI 能力使用方式”“AI 能力就绪状态”分布。
4. Workflow smoke 固定这些展示，防止规则库页退回到只展示规则条目。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 16 项通过；React/Vite 生产构建通过。

二次分析：前端现在能说明哪些能力需要 AI 复核、哪些仍由确定性规则判定，但用户动作仍回到主流程的结构确认、规则检查、修复审批和生成下载。真实浏览器下仍需检查规则库页新增分布卡片在移动宽度下的排布。

## 2026-05-06 结构解析任务状态展示结果

本轮修复结构解析页“解析中但不知道是否正常”的体验问题。之前具体任务状态主要在顶部任务面板，结构页主体只显示“等待解析结果”，用户停留在结构页时很难判断是正常异步等待、任务完成后未加载，还是后端已经失败。

已完成：

1. `StructurePage` 新增“解析任务状态”卡片，直接读取当前 `parse_document` 任务。
2. 卡片展示排队、运行、完成未加载、失败四类状态。
3. 运行中展示当前阶段、最后更新时间、任务 ID 和自动刷新状态。
4. 失败时直接展示后端错误信息，明确不是正常等待。
5. Workflow smoke 固定结构页必须展示解析任务状态，防止该信息再次只留在顶部任务面板。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 16 项通过；React/Vite 生产构建通过。

二次分析：该改动不改变解析任务后端逻辑，只把已有 task timeline 信息放到用户正在看的结构页主体。后续如果要更细的百分比，应在后端 `parse_document` 执行过程中写入分阶段 progress，而不是由前端猜测。

### 2026-05-06 结构解析长时间无更新提示

针对实际链接 `session_id=a1384360-454a-43bc-bc6d-b3966b272dec` 排查后确认：该会话 `parse_document` 任务仍记录为 `running`，但长时间没有更新，且结构产物未生成。这种状态容易被误读成“正常解析中”。

已完成：

1. 结构页对 `queued` / `running` 任务增加 5 分钟无更新时间判断。
2. 超过阈值后显示“解析任务长时间无更新”或“解析任务排队过久”。
3. 提示文案明确说明可能是后端线程停止、服务重启或解析卡住，不再当成正常短暂等待。
4. Workflow smoke 固定该提示逻辑。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 与 React/Vite build 通过。

### 2026-05-06 结构解析阶段级 Progress 展示结果

本轮接入后端保存的解析阶段级 progress，让结构页和任务面板能直接显示当前卡点：

1. 结构页“解析任务状态”卡片识别 `manifest_ready`、`content_map_running`、`content_map_done`、`chapter_map_running`、`chapter_map_done`。
2. AI 调用阶段识别 `ai_provider_call_start` 和 `ai_provider_call_end`。
3. 结构页展示 `AI provider`、`Prompt 类型`、`Timeout`，用于区分 content AI、chapter AI 和本地 DOCX 解析。
4. 顶部任务面板复用同一套阶段文案，避免结构页和全局任务状态不一致。
5. Workflow smoke 固定阶段文案和 AI 调用字段。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 通过；React/Vite 生产构建通过。前端仍只展示后端 progress，不自行推断解析阶段。

### 2026-05-06 任务面板 Progress 恢复展示结果

本轮把解析 progress 从结构页主体进一步补到全局任务面板，解决刷新、恢复会话或停留在其他页面时看不到 AI provider 卡点的问题。

已完成：

1. `TaskStatusPanel` 当前任务区域新增 progress facts；当前实现只展示阶段、内容块、章节、待复核等业务事实，AI provider、Prompt 类型和 provider 耗时已从任务详情隐藏。
2. 历史任务记录展示同一组 progress facts，配合 `/api/sessions/{session_id}/tasks` 默认 timeline 恢复。
3. 阶段文案继续复用任务面板已有 `progressLabel()`，不增加第二套阶段解释。
4. Workflow smoke 覆盖 `taskProgressFacts`，当前断言要求任务详情不再展示 provider/prompt 字段。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 16 项通过；React/Vite 生产构建通过。

二次分析：该改动仍属于展示层，不改变任务轮询、后端 timeout、解析规则或 AI 调用。后续真实浏览器 smoke 应检查任务面板在移动宽度下的 chip 换行。

### 2026-05-06 解析对象计数展示结果

本轮继续补解析阶段级 progress 的前端可见性。前端只展示后端 task JSON 中已有字段，不读取引擎 artifact，也不推断解析是否合格：

1. 顶部任务面板新增解析对象计数展示：内容块、结构项、章节、图表对象和待复核总数。
2. 结构解析页的“解析任务状态”同步展示同一组计数，方便用户判断任务完成后实际解析出了多少结构对象。
3. Workflow smoke 固定 `content_block_count`、`content_item_count`、`chapter_count` 和 `non_body_item_count` 不会从任务面板或结构页消失。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build

cd ..
backend/scripts/setup_backend.sh --check
```

结果：workflow smoke 16 项通过；React/Vite build 通过；后端部署脚本 check-only 通过。

二次分析：这些计数只用于可观测性。规则是否通过、修复是否可应用、模板是否可生成，仍以规则报告、修复 preview、用户确认和生成后对比为准。

### 2026-05-06 结构解析契约前端展示结果

本轮把后端 `/api/engine-contract` 的 `structure` 摘要展示到规则库辅助页。前端只读展示结构解析契约，不读取引擎 artifact，不判断当前论文结构是否合格。

已完成：

1. `EngineContractPayload` 新增 `structure` 类型。
2. `RuleCatalogPage` 新增“结构解析契约”，展示结构产物、证据产物、解析阶段和确认门禁。
3. 规则库页新增“结构产物阶段”分布，用于说明结构解析产物链路。
4. Workflow smoke 固定结构契约文案和字段，防止后续只展示模板/规则/AI 而漏掉结构主线。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build

cd ..
backend/scripts/setup_backend.sh --check
```

结果：workflow smoke 16 项通过；React/Vite build 通过；后端部署脚本 check-only 通过。

二次分析：规则库辅助页现在能解释“解析结构 -> 规则检查 -> 修复方案 -> 模板填充 -> AI 分层”的完整契约链。结构确认页仍负责单篇论文的结构审阅；前端不会用契约摘要替代用户确认。

### 2026-05-06 生成页模板契约展示计划

生成下载页是第三条主线“根据解析结构生成模板并填充内容”的用户侧出口。后端已经透传 `template-fill-contract`，本轮把它带到生成页当前上下文，让用户看到生成前后依赖的门禁和填充车道，但页面仍只做展示。

执行计划：

1. `GeneratePage` 接收 `EngineContractPayload`。
2. 新增“模板生成契约”区域，展示封面字段、签名槽位、保留对象和 AI 填充修复数量。
3. 展示模板生成门禁、模板填充车道和 AI 填充就绪分布。
4. Workflow smoke 固定生成页只读契约边界，防止页面开始解释模板规则或直接修改 DOCX。

### 2026-05-06 生成页模板契约展示结果

已完成：

1. `frontend/src/app/App.tsx` 向生成页传递已有 `workflow.engineContract`。
2. `frontend/src/pages/GeneratePage.tsx` 新增 `TemplateGenerationContractPanel`。
3. `frontend/src/styles.css` 增加契约网格和移动端单列布局。
4. `frontend/test/workflow-ui-smoke.mjs` 覆盖模板契约文案、字段和边界说明。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 16 项通过；React/Vite build 通过。

### 2026-05-07 两段式 UI 改造计划

前端主流程收束为两个入口：

```text
论文检查 | 论文修复
```

顶部任务甘特图/任务看板保持全局不变，继续显示解析、规则检查、内容修复、规则修复、格式修复、生成复查等后台任务。页面主体位于看板下方。

检查入口负责上传和历史报告：

1. 上传完成后展示论文详情和历史报告列表。
2. 每个历史报告对应一个 `session_id`。
3. 点击报告进入左右工作台：左侧论文内容，右侧问题列表、问题详情和修复入口。
4. 结构 AI 复核按钮移动到论文标题/章节标题旁，作为上下文动作。
5. 标记问题按钮移动到论文标题/内容块旁，自动携带章节、块和文本片段上下文。
6. 报告页保留“复核结构并刷新报告”闭环，但结构确认不再作为主流程阻断步骤。

修复入口以内容修复为主：

1. 用户逐个处理内容问题，支持采用 AI 建议、手动修改或跳过。
2. 规则修复和格式修复自动执行，但在 UI 中分阶段展示执行结果。
3. 规则修复和格式修复都自动执行，但必须分开执行、分开展示、分开验收。
4. 生成稿必须复跑解析和规则检查。
5. 生成修复版论文后进入预览下载，展示未修复内容问题、未修复规则/格式问题、新出现问题、已解决摘要和下载状态。

本轮实现优先先改信息架构与 smoke 契约，不改 `paper-formater` 引擎语义。

### 2026-05-06 结构页按钮简化结果

本轮简化结构解析页主流程按钮。

已完成：

1. 页头主按钮从四个并列动作收敛为 `接受全部并提交确认` 和 `应用确认结果`。
2. 原 `接受全部可确认项` 不再单独展示，避免用户先点接受再点提交；提交时仍会自动接受所有可确认项。
3. `刷新解析`、`继续解析` 放到当前状态卡内，只在解析维护场景出现。
4. `退修项转标记` 放到结构详情的退修治理区，作为异常/治理动作。
5. workflow smoke 更新为检查新按钮结构和治理区。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

结果：16 项 workflow smoke 通过；5 项移动布局 smoke 通过；生产构建通过。

二次分析：结构页现在更接近“先审阅，再一个按钮提交，再应用门禁”的顺序；解析维护和退修治理仍可用，但不再和主流程抢视觉优先级。

二次分析：生成页现在能解释“为什么生成依赖结构确认、修复批准和生成后复查”，但不执行任何模板规则。真实生成质量仍由后端任务、`paper-formater` 生成器、生成后规则对比和受控下载闭环保证。

### 2026-05-06 AI 规则入库门禁展示结果

本轮把后端 `/api/engine-contract` 的 `ai_rule_readiness` 摘要展示到规则库辅助页，用于说明格式规则判定中 AI 与传统规则的分层边界。

已完成：

1. `EngineContractPayload` 新增 `ai_rule_readiness` 类型。
2. `RuleCatalogPage` 新增“AI 规则入库门禁”，展示状态、规则数、设计问题和治理告警。
3. 规则库页新增“AI 规则执行引擎”和“AI 规则治理告警”分布。
4. Workflow smoke 固定该区域仍属于规则库只读目录，不运行当前论文、不生成修复队列、不写规则库。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build

cd ..
backend/scripts/setup_backend.sh --check
```

结果：workflow smoke 16 项通过；React/Vite build 通过；后端部署脚本 check-only 通过。

二次分析：前端现在能让用户看到“传统规则、AI 辅助、AI 主判定、人工判定”的规则治理状态，但不会根据这些摘要自行判定当前论文是否通过。当前论文结论仍来自规则报告和修复/生成闭环。

### 2026-05-06 移动布局契约 Smoke 计划

当前主流程页面已经展示结构解析 progress、对象计数、规则库契约、修复 DSL、后置复跑和模板生成契约。下一步需要先用可维护的静态 smoke 固定移动宽度布局边界，防止后续迭代把关键 facts 挤出容器。

执行计划：

1. 新增 `test/mobile-layout-smoke.mjs`，检查 CSS 的 `@media (max-width: 760px)` 是否覆盖主流程关键网格。
2. 检查任务进度 facts、结构阅读区、规则库目录、模板契约、修复后置复跑、生成问题定位、治理阶段条和可滚动报告容器。
3. `package.json` 增加 `smoke:mobile-layout`，与 `smoke:workflow` 和 `smoke:generation` 分离。
4. 本轮不改 API，不改引擎，不引入 Playwright；后续真实浏览器截图 smoke 可在该契约稳定后补。

### 2026-05-06 移动布局契约 Smoke 结果

已完成：

1. 新增 `test/mobile-layout-smoke.mjs`，直接读取 CSS 和关键 TSX 文件，固定移动布局边界。
2. 新增 `npm run smoke:mobile-layout`，与 workflow/generation smoke 分离。
3. `@media (max-width: 760px)` 补齐任务状态、任务错误、预览头部和契约分布行的窄屏换行。
4. smoke 覆盖任务进度 facts、结构阅读区、规则库目录、后置复跑、治理阶段条、模板契约、生成问题定位、JSON 和表格容器。

验证：

```bash
cd paper/frontend
npm run smoke:mobile-layout
npm run smoke:workflow
npm run build

cd ..
backend/scripts/setup_backend.sh --check
```

结果：移动布局 smoke 5 项通过；workflow smoke 16 项通过；React/Vite build 通过；后端部署脚本 check-only 通过。

二次分析：本轮仍属于展示层收束。它保护的是窄屏下关键事实不被挤压或截断，不替代后续真实浏览器截图，也不改变后端任务、规则结论或引擎契约。

### 2026-05-06 模板交付契约展示计划

本轮前端展示后端透传的模板生成交付摘要，让生成下载页能同时看到生成输入、填充对象、输出产物、交付门禁、预览下载边界和 AI 修复边界。

执行计划：

1. `EngineContractPayload.template` 增加交付契约计数字段。
2. 规则库页继续展示只读目录摘要。
3. 生成页“模板生成契约”补充交付摘要，帮助用户理解下载前仍需要结构确认、修复审批和生成后对比。
4. Workflow smoke 固定展示边界，前端不解释模板规则、不直接修改 DOCX。

### 2026-05-06 模板交付契约展示结果

已完成：

1. `EngineContractPayload.template` 新增模板交付计数字段。
2. 规则库页模板填充契约摘要新增交付门禁和输出产物。
3. 生成页模板生成契约面板新增生成输入、填充对象、输出产物、交付门禁、预览下载边界和 AI 修复边界。
4. Workflow smoke 固定这些字段仍来自 `engineContract.template`，不回到页面内解释模板规则。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build

cd ..
backend/scripts/setup_backend.sh --check
```

结果：workflow smoke 16 项通过；移动布局 smoke 5 项通过；React/Vite build 通过；后端部署脚本 check-only 通过。

二次分析：生成页现在能展示“输入事实、填充对象、产物、门禁、预览下载和 AI 修复”的完整交付摘要。它仍不决定当前论文是否合格，下载前风险以生成后规则对比和后端状态为准。

### 2026-05-06 结构解析继续按钮结果

本轮在结构页补同 session 继续解析入口。

已完成：

1. `StructurePage` 新增“继续解析”按钮。
2. 按钮仅在最近 `parse_document` 任务失败且结构尚未生成时可用。
3. `useWorkflowController.resumeParse()` 调用 `POST /api/sessions/{session_id}/parse/resume`。
4. 继续解析沿用当前 session，完成后仍自动尝试加载结构。
5. workflow smoke 固定按钮、loading action 和 API 路径。

验证：

```bash
cd paper/frontend
node test/workflow-ui-smoke.mjs
npm run build
```

结果：workflow smoke 16 项通过；React/Vite build 通过。

### 2026-05-07 结构确认两步交互澄清结果

本轮继续收敛结构解析页主流程按钮的语义。

已完成：

1. `StructurePage` 将第一步按钮改为 `接受全部并生成确认记录`，明确它只是创建确认记录。
2. 第二步按钮改为 `应用确认并进入规则检查`，明确后续流程从这里开始消费确认结果。
3. `confirmStructure()` 提交成功后不再自动 `setStage("rules")`，避免用户误以为“提交确认”已经完成应用。
4. 只有 `applyStructureConfirmation()` 在应用结果 `ready` 后进入规则检查。
5. `TaskStatusPanel` 与 workflow smoke 同步更新文案和防回归检查。

验证：

```bash
npm run smoke:workflow
npm run build
```

### 2026-05-09 生成受阻问题展示

用户反馈右侧生成复查区域只显示 `generation_blocked_by_missing_parse`，但问题列表没有展示需要处理的具体问题。

已完成：

1. `generation.ts` 新增 `buildGenerationBlockedRows()`，把生成前置门禁阻断转成“生成受阻”问题行。
2. `generation_blocked_by_missing_parse` 会展示缺失的 `content-map.json` / `chapter-map.json`，并提示先重新解析论文。
3. `generation_blocked_by_structure_ai_review` / `fix_generation_blocked_by_structure_ai_review` 会展示待处理结构复核问题数量。
4. 生成复查面板把“生成受阻”纳入待处理计数，不再显示“暂无待处理”。
5. `generation-lib-smoke` 增加缺解析产物阻断场景。

验证：

```bash
npm run smoke:generation
npm run build
```

二次分析：后端已经提供阻断原因和缺失字段；本轮修复前端解释层，把 gate payload 转为用户可处理的问题列表项。

### 2026-05-09 结构阻断确认入口

用户反馈规则报告右侧展示结构阻断，但没有明确的确认按钮、确认界面和确认内容。

已完成：

1. `RuleReportDrilldown` 将结构阻断 issue 的 `raw.target.review_id` 转换为 `StructureReviewItem`。
2. 每条结构阻断卡片新增“待确认结构”摘要和“确认处理”按钮。
3. 点击“确认处理”会打开既有结构复核弹窗，展示当前结构对象、AI 输出、复核 task、用户决策等确认内容。
4. 当 AI 结果不可用或没有可执行建议时，“采用AI结果”禁用，并默认突出“忽略并保留原解析”，避免用户误采用空建议。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：结构阻断仍保持报告页只读定位属性，但现在提供清晰的处理入口；具体决策仍在结构复核弹窗中完成，保持规则报告与结构确认职责分离。

### 2026-05-09 结构复核保留原解析入口

用户要求结构 AI 复核支持“忽略并保留原解析”，并与后端结构阻塞门协同。

已完成：

1. `StructureReviewPage` 增加“忽略并保留原解析”按钮。
2. 用户选择保留原解析时，前端提交 accepted decision，但不携带 AI suggestion，不触发 confirmed map 改写。
3. 如果整份结构确认已 ready，继续调用应用确认流程；否则刷新规则报告，让结构阻塞问题随后端 gate 更新。

验证：

```bash
npm run build
```

二次分析：前端只表达用户决策。采用 AI 结果才写入 AI suggestion 并进入 confirmed map 应用；保留原解析则只解除对应复核阻塞，不改动论文结构 artifact。

结果：workflow smoke 16 项通过；React/Vite build 通过。

二次分析：本轮不改 API、不改确认产物、不改后端 session 写入。前端只是把两步门禁的用户心智拉直：先生成确认记录，再应用到规则检查和模板生成链路。

### 2026-05-07 结构确认按钮短文案结果

本轮按用户反馈把结构解析页两个主按钮压缩为更接近操作习惯的文案：

1. `接受全部并生成确认记录` 改为 `确认无误`。
2. `应用确认并进入规则检查` 改为 `下一步`。
3. `confirmStructure()` 与 `applyStructureConfirmation()` 行为不变，仍保持两步门禁。

### 2026-05-07 结构确认下一步门禁结果

本轮修复未确认结构也能进入后续主流程的绕行风险。

已完成：

1. `App` 的主流程导航增加 `canOpenMainStage()`，未应用结构确认时禁用规则检查、修复处理和生成下载。
2. 缓存恢复到后续主流程但缺少 `structureApplication` 时，自动退回结构解析页。
3. `runRules()`、`proposeFixes()` 和 `generate()` 增加结构确认应用检查。
4. `RulesPage` 的修复任务和进入生成按钮也增加 `structureApplied` 门禁。
5. workflow smoke 固定这些入口，避免后续只改按钮、不封导航。

验证：workflow smoke 16 项通过；React/Vite build 通过。

### 2026-05-07 阶段级甘特图计划

本轮继续增强顶部全局任务看板：在已有任务级甘特图下，为选中任务展示 `progress_events` 阶段级时间线。

实施点：

1. `TaskRecord` 类型补充 `progress_events`，保持与后端 task timeline 一致。
2. `TaskStatusPanel` 从选中任务的事件列表计算阶段起止、耗时和显示标签。
3. 阶段详情展示对象计数等业务 facts；provider-only 调用事件只保留在后端原始 `progress_events` 中，不渲染为阶段条。
4. 移动端继续横向滚动阶段条，避免挤压顶部看板。
5. `workflow-ui-smoke` 固定前端只消费 `progress_events`，不自行推断规则或修复语义。

### 2026-05-07 阶段级甘特图结果

已完成：

1. `TaskRecord.progress_events` 类型已补齐。
2. 顶部任务看板新增 `任务内阶段甘特图`，选中任务后展示阶段条。
3. 阶段条使用相邻事件时间计算耗时，最后阶段使用任务完成时间或当前时间。
4. 阶段 facts 展示内容块、结构项、章节、图表对象和待复核数量；provider、prompt 和 provider 耗时不再出现在任务详情 UI。
5. workflow smoke 固定 `buildPhaseGanttRows`、`progress_events` 和 `.taskPhaseGantt`。

验证：

```bash
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

结果：9 项 workflow smoke、5 项移动布局 smoke 和 React/Vite build 均通过。

二次分析：前端这次只消费后端恢复出来的事件列表。缺少阶段事件的任务不会被前端补阶段，后续如果需要更细粒度，应继续在后端 action 或 `paper-formater` callback 源头补事实。

### 2026-05-07 任务看板 hook 与 token 恢复修复结果

本轮修复线上控制台暴露的两个前端恢复问题：

1. `TaskStatusPanel` 的 `phaseRows` hook 原本位于 early return 之后，任务历史空/非空切换时会触发 React `Rendered fewer hooks than expected`。
2. 已将 `phaseRows` 的 `useMemo` 移到所有条件返回之前，保证每次渲染 hook 顺序固定。
3. `restoreCachedWorkflow()` 在 URL 缺少 token 但本地缓存存在 `documentRecord.share_token` 时，会先把 token 写回共享 URL，再恢复 document/session。
4. workflow smoke 增加两个防回归检查：阶段甘特图 hook 必须早于 `return null`，缓存 token 必须早于 `restoreDocument()` 恢复。

验证：

```bash
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

结果：9 项 workflow smoke、5 项移动布局 smoke 和 React/Vite build 均通过。

二次分析：403 本身来自后端 token 保护，是正确的安全边界；问题在于前端从缓存恢复时没有先恢复 token。hook 崩溃则是纯 React 渲染规则问题，与 403 不是同一个根因，但两者在刷新恢复场景中会一起出现。

### 2026-05-07 解析完成自动运行规则结果

本轮按产品流程修正上传后的自动交接：用户上传论文并完成结构解析后，前端不再停在“需要手动运行规则”的状态，而是自动进入规则检查。

已完成：

1. `useWorkflowController` 新增 `autoRuleParseTasks`，记录已经触发过自动规则检查的 parse task，避免同一个解析完成事件重复提交规则任务。
2. `parse_document` 任务变为 `completed` 后，controller 会按顺序执行 `loadStructure(targetSessionId)`、`setStage("rules")`、`runRules(targetSessionId)`。
3. `runRules()` 支持显式 `sessionId`，自动流程和按钮手动流程共用同一个规则检查入口。
4. `workflow-ui-smoke` 固定自动交接顺序：先加载结构，再运行规则。

验证：

```bash
npm run smoke:workflow
npm run build
```

结果：9 项 workflow smoke 和 React/Vite build 均通过。

二次分析：本轮只改变前端编排，不改变后端规则检查 API，也不把规则判定搬到 React。后端仍通过 `/api/sessions/{session_id}/rules/run` 调用 `paper-formater` 执行正式规则检查。

### 2026-05-07 规则检查论文三栏阅读结果

本轮按规则检查页阅读体验调整：规则检查运行中也必须能看到论文，且论文正文左侧必须保留论文目录。

已完成：

1. `RulesPage` 不再只在 `ruleIssues.length > 0` 时展示报告工作台；只要已有结构树或报告状态，就展示阅读区。
2. `RuleReportDrilldown` 在问题列表为空时显示规则检查中/暂无问题提示，但左侧仍挂载 `PaperMarkdownPreview`。
3. `PaperMarkdownPreview` 继续保持内部两栏：左侧 `paperOutlineNav` 目录，右侧论文正文。
4. `ruleReportLayout` 桌面列宽调整为论文阅读区优先，右侧问题列表固定为较窄工作列。
5. workflow smoke 固定“规则检查运行中左侧论文和目录可见”的契约。

验证：

```bash
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

结果：9 项 workflow smoke、5 项移动布局 smoke 和 React/Vite build 均通过。

二次分析：这是前端布局和挂载条件调整，不改变规则检查 API。规则问题列表还没出来时，用户也可以先阅读左侧论文和目录；规则任务完成后，右侧再填充问题列表并支持点击定位。

### 2026-05-07 致谢章级目录展示结果

本轮配合结构解析修复，让识别出的 `acknowledgements` 在论文目录中按章级节点展示，而不是以普通“后置”区段弱化。

已完成：

1. `buildPaperStructureTree()` 对 `chapter_map.back_matter` 中 `role=acknowledgements` 的节点使用 `kind=chapter`、`labelPrefix=章` 构造目录节点。
2. `PaperMarkdownPreview` 的左侧目录继续从结构树生成，因此致谢会自然出现在论文目录中。
3. workflow smoke 增加契约检查，防止 `acknowledgements` 回退为普通后置展示。

验证：

```bash
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

结果：9 项 workflow smoke、5 项移动布局 smoke 和 React/Vite build 均通过。

二次分析：前端没有重新识别正文标题，只消费 `paper-formater` 的 `chapter-map`。这能保证规则检查页、结构页和生成页的论文目录都使用同一份结构事实。

### 2026-05-07 用户标记治理异步结果恢复

本轮配合后端把用户标记治理后半段迁移为 worker action，前端只做结果恢复适配：

1. `useWorkflowController` 新增 `readTaskSummary()`，优先从完成后的 task result 读取治理阶段 summary。
2. 草案导出、样本回放、patch 预览、审阅包、晋级计划、合并包和验收门按钮不再依赖 endpoint 立即返回业务 summary。
3. 前端仍不解释候选治理语义，只展示后端 task result 中的引擎产物摘要。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：9 项 workflow smoke 和 React/Vite build 通过。

### 2026-05-07 返回论文上传入口

本轮补充解析完成后的回退入口：顶部主流程按钮区新增“返回上传”，点击后执行 `setStage("upload")`，回到论文上传与历史检查报告页面。

设计边界：

1. 只切换当前页面，不清空 `documentRecord`、`session`、结构、规则报告或任务历史。
2. 用户回到上传页后仍能看到当前论文的历史检查报告，也可以新建检查报告。
3. “论文检查”主按钮继续保持原有智能入口：已有报告或 session 时进入检查报告页，否则进入上传页。

### 2026-05-07 检查报告重复指标收敛

用户反馈：规则检查页“报告结果”已经展示失败/阻断摘要，下方又用大号指标卡重复展示通过、失败、阻断、不适用、待修复任务和处理入口，视觉上像两份检查结果。

本轮调整：

1. 移除 `RulesPage` 中报告页专属的指标卡区域。
2. 当时保留顶部规则检查处理台，继续展示“检查输入、报告结果、修复交接”三段状态；后续 2026-05-07 去冗余结果已将该区域移除。
3. 保留论文左侧阅读区和右侧问题列表，失败详情仍从报告 drilldown 阅读。
4. workflow smoke 增加契约，防止规则页重新出现重复指标卡。

### 2026-05-07 规则页主流程去冗余结果

用户进一步明确整体 UI 要求：主流程简洁清晰、边界清晰、展示无冗余。本轮继续收敛规则检查页：

1. 移除 `RulesPage` 的三段“规则检查处理台”，不再重复解释检查输入、报告结果和修复交接。
2. 规则页主体保留四个清晰区域：标题动作区、折叠诊断与高级操作、论文阅读区、问题列表。
3. 运行状态继续只由顶部全局任务看板承接；规则问题继续只由报告 drilldown 承接。
4. `workflow-ui-smoke` 固定规则页不得重新引入 `ruleWorkflowConsole` 或 `ruleWorkflowStep`。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 9 项通过；React/Vite build 通过。

二次分析：这次是展示层收敛，不改变规则检查 API、修复入口或论文目录。后续 UI 改动应继续优先删除重复说明和重复指标，而不是增加新的说明卡。

### 2026-05-07 报告页修复入口收敛

用户反馈：检查报告页只是报告，不应该在风险内容和问题项中出现多个修复按钮。主流程需要更简洁，报告页和修复页的边界要清楚。

本轮调整：

1. 报告页顶部只保留一个“进入论文修复”按钮；若修复上下文未生成，则由该入口统一准备后进入修复流程。
2. 移除报告页的“需内容确认/自动规则修复/结构风险”修复交接卡。
3. 移除问题列表每条问题里的“修复此问题/进入修复”按钮。
4. 右侧问题列表标记为“只读报告”，问题项只展示定位、期望、当前、证据和报告提示。
5. 修复行为统一留到“论文修复”页面处理，报告页不做逐项修复。

### 2026-05-07 论文内容导航默认折叠

用户反馈：论文内容导航展开过多时挤占论文阅读空间。本轮把 `PaperMarkdownPreview` 的左侧内容导航改为默认折叠：

1. 默认只展示一级论文目录，避免 1-3 级标题一次性铺开。
2. 带子级的目录项显示箭头，点击后展开或收起，并同时定位到对应正文段落。
3. 当规则报告或结构页从外部定位到深层节点时，自动展开其父级，保证当前定位项可见。
4. `workflow-ui-smoke` 增加折叠导航契约，防止回退为默认全展开。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

### 2026-05-07 主流程三入口收敛

用户反馈：顶部主流程不应再是“论文检查、论文修复、返回上传”的混合入口。本轮把主流程按钮收敛为三个清晰步骤：

1. `论文上传`：进入上传页和历史检查报告入口，替代原来的“返回上传”动作按钮。
2. `论文检查`：进入检查报告页；没有 session 或报告时禁用，提示先上传并新建或选择检查报告。
3. `论文修复`：进入修复页；保留原有 session 门槛。

结果：主流程从动作按钮堆叠变为三段式业务阶段；结构复核仍从检查报告内进入，生成下载仍在修复流程内承接。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

### 2026-05-07 论文内容导航中文化

用户反馈：论文内容导航中不应显示英文技术 role。本轮只调整 `PaperMarkdownPreview` 的左侧内容导航标题：

1. 新增 `formatPaperOutlineTitle()`，当节点标题是 `references`、`acknowledgements`、`abstract_zh` 等技术 role 时，只展示已有中文 label。
2. 正文渲染继续使用 `formatStructureHeading()`，不改变结构解析数据和正文内容。
3. 更新 `workflow-ui-smoke`，防止导航标题回退为直接展示技术 role。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

### 2026-05-07 论文内容导航面板默认收起

用户反馈：论文内容导航应默认收起，为论文正文预留更多展示空间。本轮继续调整 `PaperMarkdownPreview`：

1. 左侧内容导航面板默认收起，页面只保留窄版“目录”按钮。
2. 点击“目录”后展开完整内容导航；展开后仍保留一级/二级/三级目录的折叠逻辑。
3. 外部定位到深层节点时只预展开目录层级，不强制打开导航面板，避免再次挤占正文。
4. 更新 `workflow-ui-smoke`，固定默认收起面板和窄列布局契约。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

### 2026-05-07 上传页处理台去冗余计划

当前主流程入口已经固定为“论文上传、论文检查、论文修复”，顶部任务看板负责展示解析、规则检查、修复复跑和生成任务状态。上传页继续保留三段 `uploadWorkflowConsole` 会重复说明论文记录、解析流程和报告交接，挤占历史检查报告入口。

执行计划：

1. 移除 `UploadPage` 的三段处理台和 `buildUploadWorkflowSteps()`。
2. 上传页只保留文件上传、新建检查报告、论文链接、流程链接和历史检查报告列表。
3. 空状态用历史报告列表自身表达，不再单独展示流程说明卡。
4. 更新 `workflow-ui-smoke`，防止上传页重新引入处理台样式或三段状态卡。

### 2026-05-07 上传页处理台去冗余结果

已完成：

1. `UploadPage` 删除 `uploadWorkflowConsole`、`uploadWorkflowStep` 和 `buildUploadWorkflowSteps()`。
2. 上传页主体收敛为文件上传、新建检查报告、论文元信息、分享链接和历史检查报告。
3. `styles.css` 删除上传处理台样式，移动端也不再为该区域保留布局规则。
4. `workflow-ui-smoke` 增加负向契约，防止重新引入上传处理台。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

结果：workflow smoke 9 项通过，移动端布局 smoke 5 项通过，Vite build 通过。

二次分析：上传页现在只做入口和历史报告选择；任务状态由全局任务看板承担，业务检查结果由论文检查页承担，避免用户在三个地方看到同一组状态解释。

### 2026-05-07 修复页指标去冗余计划

本轮继续执行“主流程简洁清晰、边界清晰、展示无冗余”的前端收敛。修复页当前在主工作区同时展示 `repairProgress` 和紧邻的 `compactMetrics`，两者都在表达内容问题、可确认建议、已确认数量等状态，容易削弱“内容修复列表才是主工作区、顶部任务看板负责任务状态”的边界。

执行计划：

1. 删除修复页主区紧邻 `repairProgress` 的重复 `compactMetrics`。
2. 将“未能修复”数量并入 `repairProgress`，避免丢失用户需要的风险提示。
3. 不改诊断区指标；修复库、修复 DSL 和执行审计继续放在折叠诊断里。
4. 更新 `workflow-ui-smoke`，固定主区不再回归重复指标。
5. 运行 workflow smoke、移动端 smoke、前端 build 和后端部署检查。

### 2026-05-07 修复页指标去冗余结果

已完成：

1. `FixesPage` 主区删除重复的 `metrics compactMetrics`。
2. `repairProgress` 保留四格摘要，并把“未能修复”并入同一状态区。
3. 未能修复详情继续由下方问题列表展示，诊断指标继续留在折叠区。
4. `workflow-ui-smoke` 增加 `repairProgress` 与 `compactMetrics` 数量契约，避免主区指标重复。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

结果：workflow smoke 9 项通过，移动端布局 smoke 5 项通过，Vite build 通过。

二次分析：修复页主工作区现在只表达内容修复确认状态，不再重复展示一套指标卡。顶部任务看板继续承担异步任务状态，折叠诊断继续承担修复库和 DSL 可诊断事实。

### 2026-05-07 解析后规则检查改由后端自动接续

用户要求：论文解析与规则检查是两个独立任务，解析完成后自动发起规则检查，同时避免同一 session 下解析和规则检查并发写同一工作目录。本轮前端配合后端编排调整：

1. 解析任务完成后，前端只刷新结构、刷新 task history，并进入 `论文检查` 页。
2. 前端不再主动调用 `runRules(targetSessionId)`，避免和后端自动提交的 `run_rules` task 形成重复触发。
3. 手工“运行规则”入口仍保留；后端会在有 active 解析任务时返回解析任务并标记阻塞。
4. `workflow-ui-smoke` 更新为检查解析完成后刷新 task history，而不是再次调用规则接口。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

### 2026-05-07 论文检查按钮文案状态化

用户反馈：论文检查页的“运行规则/规则检查中”文案不贴合主流程。现在按钮按检查状态展示：

1. 尚无报告时显示 `开始检查`。
2. 规则任务运行中显示 `检查中`。
3. 已有报告后显示 `再次检查`。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

### 2026-05-07 顶部任务状态栏极简化

用户反馈：论文检查页的论文内容展示高度受限，顶部状态区应收起为极简状态栏，为报告阅读区预留更多空间。本轮调整：

1. 全局 `TaskStatusPanel` 改为默认折叠的任务状态条。
2. 折叠态只展示当前/最近任务、状态、自动刷新、更新时间和错误摘要。
3. 任务甘特图、阶段甘特图、进度事实和历史任务记录保留在展开详情内。
4. `workflow-ui-smoke` 增加默认折叠状态条与展开文案样式契约。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

### 2026-05-07 论文检查报告平铺阅读

用户确认采用平铺阅读方案：论文检查页取消论文正文内部滚动条，把整篇论文作为页面内容自然展开，同时保留目录导航与问题定位联动。本轮调整：

1. 仅在 `ruleReportLayout` 内取消 `.paperMarkdown` 的 `max-height/overflow`，结构复核页仍保留原滚动阅读容器。
2. 右侧问题列表改为 sticky，页面级滚动时问题和处理建议仍保持可见。
3. 为论文结构节点和内容块增加 `scroll-margin-top`，目录点击、问题点击跳转后不会贴住顶部。
4. 移动端退回单列静态布局，问题列表不 sticky，避免挤压论文正文。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

### 2026-05-07 报告问题分组文案调整

用户反馈：论文检查报告中的“可修复规则/可规则修复”不够直观。本轮将报告页对应分组改为 `格式问题`：

1. `规则修复` fixability 仍保持内部含义不变。
2. 报告页 workflow group 从 `可规则修复` 展示为 `格式问题`。
3. 问题提示文案改为 `格式问题在修复页统一处理`。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

### 2026-05-07 报告问题分组支持折叠

用户反馈：报告页需要方便查看 `格式问题`，同时 `内容风险` 和 `格式问题` 都应支持折叠。本轮调整：

1. 问题列表分组改为可展开/收起的 `details` 区块。
2. `内容风险` 默认收起，减少语义风险项对格式问题扫描的遮挡。
3. `格式问题` 默认展开，同时保留手动收起能力。
4. 折叠状态只影响报告展示，不改变问题分类、定位和修复流程。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

### 2026-05-07 修复问题分组折叠崩溃

用户反馈：报告页打开时报 `Cannot read properties of null (reading 'open')`。定位为 `RuleReportDrilldown` 在 `onToggle` 中把 React 事件对象传入 state updater，updater 执行时 `event.currentTarget` 已失效。本轮修复：

1. 在 `onToggle` 回调同步读取 `const nextOpen = event.currentTarget.open`。
2. state updater 只使用局部布尔值 `nextOpen`，不再读取事件对象。
3. `workflow-ui-smoke` 增加该模式断言，避免回归。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

### 2026-05-09 AI/人工确认子列表展示覆盖证据

用户查看右侧 `AI/人工确认` 子列表时，发现 `AI 判定关键词覆盖不足：教研室管理,排课调课` 只有结论和关键词行，缺少可判断依据。排查后确认后端 `issue_view` 已返回 `coverage_evidence`，问题在前端没有把结构化证据展示到子列表条目中。

已完成：

1. `RuleReportDrilldown` 在问题条目内直接渲染 `coverage_evidence`。
2. `已覆盖` 展示关键词、覆盖类型和摘要支撑句。
3. `缺少覆盖` 展示关键词、AI 原因和 `建议证据`。
4. 保持前端只展示后端结论，不重新判定关键词覆盖。
5. `workflow-ui-smoke` 增加覆盖证据展示契约断言。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

### 2026-05-07 展示 AI 关键词覆盖证据

用户反馈：`AI 判定关键词覆盖不足` 只展示缺少覆盖结论，不说明哪些已覆盖、哪些未覆盖以及证据。本轮前端配合 engine 增强：

1. `RuleIssue` 增加 `coverage_evidence`，透传 engine `issue_view` 的结构化覆盖证据。
2. 报告处理建议区新增 `AI 关键词覆盖证据` 面板。
3. 面板分开展示 `已覆盖` 与 `未充分覆盖`，包括 provider、覆盖类型、摘要支撑句、缺失原因和需要补充的证据描述。
4. 无覆盖证据的普通格式/结构问题不显示该面板。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

### 2026-05-07 AI 规则检查独立入口

用户反馈：AI 类型规则可能较慢，应拆出独立子任务。本轮前端配合后端拆分：

1. `开始检查/再次检查` 只触发普通非 AI 规则检查。
2. 报告页新增 `运行AI检查` 按钮，触发独立 `run_ai_rules` 任务。
3. AI 任务运行中按钮显示 `AI检查中`。
4. 报告仍通过同一个入口读取；后端合并普通规则报告与 AI 规则报告。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

### 2026-05-07 规则增补解析流程实施计划

主动标记页已有“提交问题”和“规则治理”两个模式，但候选列表仍主要展示旧字段：`candidate_kind`、`fix_kind` 和审核状态。本轮补前端只读解释层：

1. 提交问题后，候选列表展示引擎返回的 `rule_type`、`classification_reason`、`required_evidence`、`check_method_proposal`。
2. 修复候选展示 `fix_strategy`、`risk`、`execution_plan`、`post_checks`，帮助用户判断应走规则修复、AI 建议修复、模板生成修复还是人工审阅。
3. 前端不计算规则类型，也不直接写正式规则库；审核按钮仍只提交 `accepted/needs_revision/rejected`。
4. workflow smoke 固定这些字段和文案，避免后续 UI 回退成只看候选 ID。

### 2026-05-07 规则增补解析流程实施结果

已完成：

1. `CandidateList` 增加字段标签和结构化字段格式化，候选列表不再只显示裸字段值。
2. 规则候选展示候选规则、规则类型、判定理由、修复策略和审核状态。
3. 修复候选展示修复策略、风险、判定理由、后置检查和审核状态。
4. `workflow-ui-smoke` 固定 `rule_type`、`classification_reason`、`fix_strategy`、`post_checks` 和候选字段样式。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
```

结果：workflow smoke 9 项通过。

二次分析：前端只是展示引擎判定，不在浏览器里推断规则类型。用户仍通过既有审核按钮确认候选，正式入库仍由治理链路和验收门控制。

### 2026-05-07 规则增补包实施计划

主动标记页已经能展示候选字段，但用户还需要先看到“一条标记被如何解析”。本轮增加只读增补包视图：

1. 提交问题模式中增加“增补解析结果”，展示规则类型分布、修复策略分布、风险分布。
2. 展示最新 `supplement_package`：标记问题、规则类型、判定理由、修复策略、需要证据和下一步治理动作。
3. 候选列表继续保留审核按钮；增补包只负责解释，不负责入库。
4. workflow smoke 固定 `supplement_packages`、`supplement_summary` 和“增补解析结果”文案。

### 2026-05-07 规则增补包实施结果

已完成：

1. `UserMarkCandidatesPayload` 支持 `supplement_packages` 与 `supplement_summary`。
2. 主动标记页新增“增补解析结果”面板，展示规则类型分布、修复策略分布、风险分布。
3. 面板展示最新增补包的问题、规则类型、判定理由、修复策略、需要证据、后置检查和下一步治理动作。
4. `workflow-ui-smoke` 固定增补包字段和样式，避免后续退回只展示候选数组。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 9 项和 Vite build 通过。

二次分析：前端现在先展示“引擎如何理解这条标记”，再展示候选审核列表。这个顺序更适合用户确认，但仍不把规则分类逻辑放入浏览器。

### 2026-05-07 规则详情编辑页实施计划

规则库页当前内容负载较重，且只能展示规则摘要；用户要调整某条规则时需要离开 Web 去编辑 JSON。本轮新增辅助工作区内的规则详情编辑页：

1. 规则库卡片增加“查看/编辑”入口，点击后进入 `规则详情` 页面。
2. 详情页展示规则 ID、描述、分类、执行方式、AI 策略、修复覆盖，以及完整规则 JSON 编辑器。
3. 用户保存时提交完整规则 JSON 到后端；前端不解释规则语义，只展示后端返回的契约验证结果。
4. 保存成功后刷新规则库和引擎契约；保存失败时保留编辑内容并展示错误。
5. `workflow-ui-smoke` 固定规则详情页、保存入口和“不在前端解释规则语义”的边界。

### 2026-05-07 规则详情编辑页实施结果

已完成：

1. 辅助工作区新增 `规则详情` 页面，规则库卡片新增“查看/编辑规则详情”入口。
2. 详情页展示规则 ID、分类、执行方式、描述、AI 使用、修复覆盖、完整规则 JSON 编辑器和契约验证结果。
3. 保存时前端只做 JSON object 与 `id` 一致性检查，规则契约由后端和 `paper-formater` 校验。
4. 保存成功后刷新规则库和引擎契约；保存失败保留编辑内容。
5. `workflow-ui-smoke` 固定 `RuleDetailPage`、`openFormatRuleDetail`、`saveFormatRuleDetail`、`jsonEditor` 和边界文案。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

结果：workflow smoke 9 项通过，移动端布局 smoke 5 项通过，Vite build 通过。

二次分析：规则库页继续承担浏览目录，详情页承担单条规则编辑；浏览器不计算规则类型、不判断规则是否合格，只提交给后端引擎契约校验。

### 2026-05-07 规则管理主流程治理结果

已完成：

1. 规则库页新增“新增规则”面板，包含自然语言描述、目标节点、分类和“AI辅助生成规则草案”。
2. 草案生成后自动进入规则详情页，用户继续编辑完整 JSON。
3. 规则详情页保存逻辑支持新增和修改：草案走新增接口，已有规则走更新接口。
4. 规则详情页新增“测试规则”，使用当前检查报告的解析数据运行单条规则。
5. 测试结果展示测试状态、规则数、通过数、失败数和单规则报告 JSON。
6. `workflow-ui-smoke` 固定新增规则入口、详情保存、测试规则和“不在前端解释规则语义”的边界。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 9 项通过，Vite build 通过。

二次分析：规则管理现在有清晰操作路径：列表浏览、详情编辑、新增草案、保存校验、测试数据运行。前端只组织流程和展示反馈，不决定规则语义是否正确。

### 2026-05-07 规则管理 UI 主流程收敛结果

已完成：

1. 规则库页新增 `ruleManagementFlow` 四步主流程，明确搜索、编辑、新增、测试的顺序。
2. 规则条目区新增搜索框，列表从“前 80 条固定展示”改为“搜索后展示前 80 条”。
3. `engineContractPanel` 改为折叠诊断区，规则库页默认先展示管理动作和规则列表。
4. 规则详情页将“测试数据校验”移动到 JSON 编辑器之后，符合先修改再测试的操作顺序。
5. workflow smoke 固定 `ruleManagementFlow`、`ruleSearchBox`、折叠诊断和详情页顺序。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

结果：workflow smoke 9 项、mobile smoke 6 项和 Vite build 通过。

二次分析：这次是纯前端主流程收敛。规则定义、保存、契约校验和单规则测试仍由后端与 `paper-formater` 承担。

### 2026-05-07 规则编辑指引强化结果

已完成：

1. `RuleCatalogPage` 的新增规则区增加“等级”选择，草案生成时随自然语言描述、目标节点和分类一起提交。
2. `RuleDetailPage` 增加“编辑指引”，按定位目标、证据输入、检查方法、执行策略、契约校验、测试数据六项提示当前 JSON 的准备状态。
3. 详情页展示后端返回的草案 `guidance`，帮助用户知道后续需要补充哪些规则字段。
4. 指引逻辑只做字段存在性和当前后端结果展示；规则语义、契约校验和测试运行仍由后端与 `paper-formater` 执行。
5. `workflow-ui-smoke` 固定等级选择、编辑指引、字段提示与样式类，防止规则管理主流程回退。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

结果：workflow smoke、移动端布局 smoke 和 Vite build 均通过。

二次分析：规则详情页现在不只是 JSON 编辑器，而是一个可操作的规则修订工作台。用户能看到“这条规则还缺什么”，但最终是否能保存、是否能在测试数据上命中，仍由后端引擎返回。

### 2026-05-07 规则测试样例集 UI 结果

已完成：

1. `RuleDetailPage` 的测试区新增“测试数据来源”，支持选择固定样例集或当前检查报告。
2. 固定样例集来自后端 `/api/rules/test-datasets`，前端只展示样例名称、描述、内容块数量和章节数量。
3. 点击“测试规则”时，如果选择固定样例集，则调用 `/api/rules/test`；如果选择当前检查报告，则沿用 session 单规则测试接口。
4. 测试结果新增“数据来源”指标，明确本次测试跑在哪个样例或当前报告上。
5. `workflow-ui-smoke` 固定固定样例集、当前检查报告、样例描述和样式边界。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

结果：workflow smoke、移动端布局 smoke 和 Vite build 均通过。

二次分析：规则详情页现在具备更稳定的校验入口。用户可以先用固定样例确认规则能运行，再切换到当前论文确认实际命中效果；前端仍不解释规则判定逻辑。

### 2026-05-07 结构 AI 复核正文分段展示结果

已完成：

1. `StructureAiReviewPayload.suggestion` 增加 `content_segment_findings` 类型。
2. 结构页读取最近一次 AI 结构复核结果，如果包含正文分段发现，则显示“正文分段复核发现”。
3. 每条发现展示 `segment_id`、问题说明和严重级别；这些发现只作为用户确认依据，不自动应用。
4. `workflow-ui-smoke` 固定正文分段复核展示和样式类，避免 UI 回退到只看原始 JSON。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

结果：workflow smoke、移动端布局 smoke 和 Vite build 均通过。

二次分析：前端现在能把 AI 的正文分段发现放到结构复核主流程里。用户看到的不再只是“keep_current”，还可以看到具体哪一段需要人工判断。

### 2026-05-07 论文内容旁单条 AI 复核结果

已完成：

1. `PaperMarkdownPreview` 在标题行和正文块 meta 旁增加 AI 复核按钮，正文块复用所属 `chapter_map` 节点作为复核对象。
2. 新增 `StructureReviewPage`，用于单条复核对象的查看、运行 AI、展示正文分段发现和保存用户确认。
3. `useWorkflowController` 新增 `openStructureReviewItem` 与 `saveStructureReviewDecision`，把“打开复核页”和“运行 AI 复核”拆开。
4. `structureReview` 加入辅助工作区阶段，用户可从论文内容旁进入，保存后返回结构页。
5. `workflow-ui-smoke` 固定单条复核页、正文旁入口、采用/退修动作和样式边界。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

结果：workflow smoke、移动端布局 smoke 和 Vite build 均通过。

二次分析：这是纯前端流程治理。AI 复核仍由后端和 `paper-formater` 完成，前端只把复核入口放到论文内容附近，并把用户确认结果写回结构确认草稿。

### 2026-05-07 正文列表块旁 AI 复核入口结果

已完成：

1. `PaperMarkdownPreview` 的列表渲染分支新增 `AI复核` 按钮。
2. `#138 · subsection_body` 这类包含多行列表的正文块，即使渲染成 `paperListBlock`，也会显示正文旁复核入口。
3. 复核对象继续使用所属章节/小节的 `nodeReviewItem`，前端不判断正文语义。
4. `workflow-ui-smoke` 增加源码契约，固定 `paperListBlock` 与 `AiReviewInlineButton` 同时存在。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

结果：workflow smoke、移动端布局 smoke 和 Vite build 均通过。

二次分析：论文内容区存在多种渲染分支。正文复核入口不能只放在普通 `<p>` 段落分支，也要覆盖列表化正文块，否则用户看到的正文块旁会缺少操作入口。

### 2026-05-07 报告页章节标题 AI 复核入口结果

已完成：

1. `RuleReportDrilldown` 将 `onAiReview`、`aiReviews`、`loadingActions` 传入 `PaperMarkdownPreview`。
2. `RulesPage` 与 `App` 透传 `workflow.openStructureReviewItem`，报告页左侧论文内容中的章节标题旁也会显示 `AI复核`。
3. 复核按钮状态复用 session 中的 `structure_ai_reviews`。
4. `workflow-ui-smoke` 增加报告页单条 AI 复核入口契约检查。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

结果：workflow smoke、移动端布局 smoke 和 Vite build 均通过。

二次分析：报告页不应只有顶部“AI复核结构”总入口。章节标题旁的局部入口能减少用户从报告问题跳到结构页再定位节点的来回成本。

### 2026-05-07 AI 单条复核弹窗化结果

已完成：

1. `StructureReviewPage` 重构为 `structureReviewOverlay + structureReviewModal` 弹窗式页面。
2. 顶部展示当前复核对象与运行 AI 按钮，底部固定用户确认动作。
3. 主内容只展示 AI 建议和有实质说明的分段发现。
4. 没有逐段说明的 `content_segment_findings` 不再逐条渲染为“需要人工复核”。
5. 原始数据和低频状态折叠到“高级信息”。
6. `workflow-ui-smoke` 固定弹窗结构、AI 建议区和分段发现区。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

结果：workflow smoke、移动端布局 smoke 和 Vite build 均通过。

二次分析：弹窗式页面让用户从论文内容旁进入后停留在一个小而完整的确认任务里，避免被结构页、原始 JSON 和大量空分段发现打散注意力。

### 2026-05-07 报告页问题列表收起结果

已完成：

1. `RuleReportDrilldown` 增加右侧问题列表收起状态。
2. 问题列表标题栏提供“收起”按钮。
3. 收起后报告布局切换为论文内容单列。
4. 页面保留“展开问题列表”按钮，支持恢复。
5. `workflow-ui-smoke` 固定折叠类名和恢复按钮。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

结果：workflow smoke、移动端布局 smoke 和 Vite build 均通过。

二次分析：问题列表是辅助定位工具，不应长期挤占论文阅读空间。收起后仍保留恢复入口，可以在阅读和处理问题之间快速切换。

### 2026-05-07 结构 AI 复核按钮边界结果

用户反馈前置区 `front_matter` 点击 AI 复核后后端返回 500。前端此前在论文预览区会给部分不支持的结构节点展示局部复核入口，导致无效请求进入后端。

已完成：

1. 新增 `canAiReviewStructureNode()`，统一限制结构树节点复核入口只覆盖 `section/subsection`。
2. `PaperMarkdownPreview` 的标题行、正文块和列表块复核按钮都复用该判断，不再把 `front_matter/chapter/back_matter` 作为单条结构复核对象。
3. `StructureTree` 隐藏不支持节点的 `AI复核` 按钮，避免用户误以为前置区或整章可直接做单条复核。
4. `workflow-ui-smoke` 固定可复核节点判断、结构树按钮条件渲染和论文预览按钮边界。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：前端展示的是引擎能力入口，不应该自己扩展支持范围。整章、前置区和后置区后续如果需要 AI 复核，应由引擎先定义新的目标类型和输出契约。

### 2026-05-07 结构 AI 复核调用层拦截结果

用户仍看到 `front_matter` unsupported 提示，复盘确认按钮层收敛后，旧弹窗状态或直接调用 `openStructureReviewItem()` 仍可能继续运行复核请求。

已完成：

1. `canAiReviewStructureTargetType()` 明确 Web 端允许请求的目标类型：`section/subsection/table/figure/image`。
2. `canAiReviewStructureItem()` 被 `useWorkflowController` 使用，打开弹窗和执行复核前都做硬拦截。
3. 不支持对象只显示“暂不支持 AI 单条复核”的前端提示，不再提交请求到后端。
4. `StructureReviewPage` 对不支持对象禁用“运行AI复核”，避免旧状态反复点击。
5. `workflow-ui-smoke` 覆盖按钮层、controller 层和弹窗层。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：前端运行态可能保留旧 `selectedStructureReviewItem`。因此单条复核不能只靠组件是否显示按钮控制，必须在 controller 请求前再次校验。

### 2026-05-07 规则检查按钮事件参数修复结果

用户看到 `/api/sessions/[object%20Object]/rules/run`，复盘确认是 `RulesPage` 把 `onRun` 直接绑定给 `onClick`，React click event 被传入 `runRules(sessionId = ...)`，覆盖了默认 session id。

已完成：

1. “开始检查/再次检查”按钮改为 `onClick={() => onRun()}`。
2. “运行AI检查”按钮改为 `onClick={() => onRunAi()}`。
3. `workflow-ui-smoke` 增加显式零参数调用契约，防止以后把带默认参数的 controller 方法直接挂到 click handler。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：前端事件对象非常容易伪装成普通 object，拼 URL 时会变成 `[object Object]`。所有带可选业务参数的 handler 都应通过箭头函数显式调用。

### 2026-05-07 结构 AI 复核职责收敛结果

用户明确结构解析处的 AI 复核应复核段落结构，而不是检查正文内容问题。前端此前沿用“正文分段复核发现”等文案，容易让用户误以为这里负责内容表达审查。

已完成：

1. 结构页最近 AI 复核区域改为“结构分段复核发现”。
2. 单条复核弹窗说明改为查看段落边界、标题层级、列表层级、图题/表题和对象归属建议。
3. 分段发现区改为“结构分段发现”和“结构疑点”，不再用“逐段问题”表达。
4. `workflow-ui-smoke` 固定结构复核 UI 文案必须包含段落边界、列表层级、图题/表题。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：前端要准确表达引擎能力边界。结构复核是结构确认辅助入口，内容表达问题应在规则报告、内容修复或用户主动标记中处理。

### 2026-05-07 单条复核展示 AI 建议划分结果

用户反馈 AI 复核返回了段落划分，但单条复核界面没有展示。当前弹窗主区域只展示结论和结构疑点，建议划分、角色调整、题注绑定只能从高级 JSON 中看。

已完成：

1. `StructureReviewPage` 读取 `proposed_segments` 并展示“AI 建议划分”。
2. 兼容旧结果：如果没有 `proposed_segments`，但有 `suggested_updates`，也在主区域展示建议更新。
3. 新增“结构调整建议”，展示 `block_role_updates`、`caption_bindings` 和 `structure_findings`。
4. 高级信息指标增加建议划分、角色调整和题注绑定数量。
5. 新增结构建议卡片样式，避免用户只能读原始 JSON。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：结构复核弹窗的主任务是让用户确认 AI 划分结果，建议划分必须成为主界面内容，而不是藏在高级信息里。

### 2026-05-07 采纳 AI 结构复核后更新内容展示结果

用户要求采纳 AI 复核结构后，论文对应章节的内容展示也要跟着更新。此前“采用AI结果”只保存结构确认状态，不改变结构页当前显示。

已完成：

1. `applyStructureReviewSuggestionToStructure()` 根据 `proposed_segments` 生成前端结构展示覆盖。
2. 覆盖会替换对应 block 的展示项，应用建议 role、owner、文本、列表层级和角色调整。
3. `StructureReviewPage` 的“采用AI结果”传入第三个参数，明确要求应用 AI 结构建议。
4. `useWorkflowController.saveStructureReviewDecision()` 接收 `applyAiSuggestion`，采纳时更新当前 `structure` 状态。
5. 返回结构页后，论文预览和结构树基于更新后的 `structure` 重建，用户能立即看到采纳后的内容划分。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：这里先做可见的结构确认视图更新，不直接写 artifact。用户确认无误后仍通过提交结构确认和复跑规则进入后续流程。

### 2026-05-07 报告页单条 AI 复核不切换工作台结果

用户要求取消报告页的 `AI复核结构` 按钮，并且在论文内容旁点击单条 `AI复核` 时，右边的问题列表不要动，也不要出现论文结构树。

已完成：

1. `RulesPage` 移除“复核结构并刷新报告”按钮和 `onOpenStructureReview` 传参。
2. `RuleReportDrilldown` 移除标题区 `AI复核结构` 和问题详情里的“复核结构”按钮。
3. `StructureReviewPage` 不再作为 `structureReview` 阶段渲染，而是在 `App` 底部根据 `selectedStructureReviewItem` 全局弹出。
4. `openStructureReviewItem()`、`reviewStructureItem()`、`saveStructureReviewDecision()` 不再调用 `setStage("structureReview")` 或 `setStage("structure")`。
5. 新增 `closeStructureReviewItem()`，关闭弹窗只清理单条复核选择，不改变当前页面。
6. smoke 固定：报告页无全局结构复核入口，单条复核不是工作台阶段，采纳 AI 结果仍可更新当前结构展示。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：单条 AI 复核是局部确认弹窗，应叠在当前报告阅读上下文之上。这样用户关闭或采纳后仍看到原来的问题列表、选中问题和论文内容位置。

### 2026-05-07 单条复核关闭不刷新报告内容结果

用户反馈关闭单条 AI 复核弹窗后，报告页论文内容会被重置。复盘确认关闭动作虽然不再切换阶段，但仍会改变 controller 的 `selectedStructureReviewItem`，导致顶层 `App` 重新渲染并带动报告页重新执行。

已完成：

1. `RulesPage` 改为 `memo(function RulesPage(...), areRulesPagePropsEqual)`。
2. 自定义比较函数忽略每次 render 都会重新生成的回调函数，只比较报告、结构、AI 复核结果、运行状态和 loading 状态。
3. 关闭弹窗只更新弹窗选择状态，不再重新渲染报告页的 `PaperMarkdownPreview`。
4. 如果 AI 复核结果返回、结构展示覆盖变化、规则报告刷新或 loading 状态变化，报告页仍会正常更新。
5. `workflow-ui-smoke` 增加 `RulesPage` memo 契约检查。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：弹窗开关属于局部 UI 状态，不能让报告阅读区重新挂载或重算。真正需要刷新论文内容的动作只有采纳 AI 结构建议、重新解析/确认结构和重新加载报告数据。

### 2026-05-07 问题列表收起后可恢复结果

用户反馈报告页右侧问题列表收起后消失不见，无法再次恢复展示。复盘发现“展开问题列表”按钮虽然存在，但渲染在论文内容之后；论文很长时按钮落到页面底部，用户看不到。

已完成：

1. `RuleReportDrilldown` 把恢复按钮移动到折叠布局的第一个元素。
2. 恢复按钮增加 `aria-label="展开右侧问题列表"`。
3. `.issuePaneRestore` 改为固定浮层，桌面端显示在右侧，移动端显示在底部右侧。
4. smoke 增加顺序和样式契约：恢复按钮必须早于 `PaperMarkdownPreview`，并使用固定定位和足够层级。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：报告页右侧列表收起是阅读辅助模式，不是隐藏功能。恢复入口必须一直可见，不能依赖用户滚到论文末尾。

### 2026-05-07 单条 AI 复核弹窗全屏浮层结果

用户反馈单条 AI 复核页面无法正常弹出。当前 `StructureReviewPage` 已作为全局弹窗渲染，但 `.structureReviewOverlay` 仍是普通块级布局，实际会出现在工作区之后；论文内容较长时用户看不到弹窗。

已完成：

1. `.structureReviewOverlay` 改为 `position: fixed`。
2. 使用 `inset: 0` 和 `min-height: 100vh` 覆盖当前视口。
3. 遮罩层级改为 `z-index: 80`，高于 `.issuePaneRestore` 的 `35`。
4. smoke 固定弹窗遮罩必须是 fixed 全屏浮层。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：弹窗组件是否挂在 App 底部不够，遮罩本身也必须脱离文档流。否则报告页内容越长，弹窗越容易被排到不可见位置。

### 2026-05-07 问题列表恢复入口回到标题操作区结果

用户要求问题列表收起后，恢复按钮放在原“标记问题”按钮所在位置，不要悬浮，并取消之前顶部的“标记问题”按钮。

已完成：

1. `RuleReportDrilldown` 的 `headerActions` 不再常驻渲染“标记问题”。
2. 当 `issuePaneCollapsed=true` 时，`headerActions` 在同一位置显示“展开问题列表”。
3. `.issuePaneRestore` 去掉 `position: fixed`、右上角坐标和高层级样式。
4. 右侧详情区的“转为标记”保留，避免丢失针对当前问题创建标记的主动作。
5. smoke 固定恢复按钮在标题操作区内，并禁止顶部“标记问题”文本回归。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：收起问题列表是阅读布局切换，恢复入口放在论文标题操作区更符合用户视线；顶部标记入口和右侧详情标记入口重复，取消顶部入口后主流程更干净。

### 2026-05-07 单条 AI 复核采用效果局部预览结果

用户要求单条 AI 复核运行后，在弹窗内展示采用 AI 结果后的效果，展示方式类似论文内容区，但只展示 AI 给出的那部分结构划分。

已完成：

1. `StructureReviewPage` 增加 `AiAppliedStructurePreview`。
2. `proposed_segments` 非空时，在“AI 建议划分”中先展示“采用后的局部预览”。
3. 局部预览复用论文阅读区的 `paperMarkdown`、`paperMarkdownSection`、`paperBlock`、`paperBlockMeta` 样式。
4. 标题片段渲染为 h2/h3，正文片段渲染为正文块，只展示 AI 返回片段。
5. 明细卡片仍保留在预览下方，便于查看 role、owner、block 范围和 reason。
6. smoke 固定 `AiAppliedStructurePreview`、`aiAppliedPaperPreview` 和文案契约。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：局部预览补足了“确认前看效果”的关键一步。它不修改结构，只把 AI 返回片段按采纳后的视觉结构先呈现出来。

### 2026-05-07 单条 AI 复核内容两态预览结果

用户继续细化单条复核弹窗：进入界面时应单独展示本次 AI 复核的论文内容；运行 AI 后，该区域替换为 AI 建议内容。

已完成：

1. `PaperMarkdownPreview` 的正文/列表块复核入口改为携带当前 block 文本和证据。
2. `StructureReviewPage` 新增 `ReviewContentPreview`。
3. 未运行 AI 时展示“当前复核内容”。
4. AI 返回 `proposed_segments` 后，同一区域改为“AI 建议内容”。
5. `CurrentReviewContentPreview` 复用论文正文块样式显示当前 block。
6. `AiAppliedStructurePreview` 继续只渲染 AI 返回片段，不展示整篇论文。
7. smoke 固定 `contentReviewItemFromNode`、`selected_text`、`ReviewContentPreview`、`当前复核内容` 和 `AI 建议内容`。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：这让用户在同一个视觉区域完成“当前解析内容”和“AI 建议内容”的对照确认，减少在字段卡片和论文阅读区之间来回跳。

### 2026-05-07 单条 AI 复核上下对比简化结果

用户反馈单条复核界面不够简洁，要求删除复核内容展示下方的 `AI 建议 / keep_current / 置信度 / Provider` 摘要块，改成上方复核前、下方 AI 复核后的对比布局。

已完成：

1. `StructureReviewPage` 移除 `reviewVerdictPanel`。
2. 主界面不再显示 `AI 建议`、`置信度`、`Provider` 摘要。
3. `ReviewContentPreview` 固定为上下结构。
4. 上方显示“复核前”，下方在 AI 返回后显示“AI 复核后”。
5. `.reviewCompareStack` 和 `.reviewCompareLabel` 承载上下对比布局。
6. smoke 固定删除摘要卡，并禁止 Provider/置信度主界面回归。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：这个弹窗应服务于用户采纳决策，不应像调试面板。主界面只保留对比和必要动作，结构字段与原始数据继续放在下方或高级区域。

### 2026-05-07 单条 AI 复核前内容按论文样式展示结果

用户反馈单条复核弹窗上方“复核前”与论文内容展示不一致：论文内容区能把 `subsection_body` 显示为有序列表，但弹窗中被压成了一整段粗文本。

已完成：

1. `contentReviewItemFromNode` 不再用选中正文覆盖章节节点的 `text`。
2. 列表块触发 `AI复核` 时，额外携带 `selected_list_items` 和 `selected_list_ordered`。
3. `CurrentReviewContentPreview` 优先按 `paperListBlock` 渲染列表块，复用 `paperList` 视觉样式。
4. 段落块仍按 `paperParagraph` 渲染，避免非列表内容被误转为列表。
5. smoke 固定 `selected_list_items`、`paperListBlock aiAppliedSegment` 和标题保留契约。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：问题根因是弹窗只拿到了“文本”，没有拿到论文内容区已经解析出的“列表块”语义。复核前预览必须复用这些结构证据，否则用户看到的不是自己刚刚点击的那块论文内容。

### 2026-05-07 单条 AI 复核去除重复分段明细结果

用户要求单条 AI 复核界面去掉“结构分段发现”和“AI 建议划分”部分，减少弹窗内冗余内容。

已完成：

1. 删除主界面“AI 建议划分”字段卡片区。
2. 删除主界面“结构分段发现”列表区。
3. 继续保留“复核前 / AI 复核后”的局部论文预览对比。
4. 高级信息仍折叠保留，便于开发排查原始复核数据。
5. smoke 增加 `AI 建议划分` 和 `结构分段发现` 的负向回归检查。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：当前弹窗的主任务是让用户判断是否采纳 AI 结构建议。字段卡片和分段发现会重复表达 `proposed_segments`，保留在主流程中会降低对比区的可读性。

### 2026-05-07 单条 AI 复核视口级对比弹窗结果

用户建议单条 AI 复核需要对比内容，因此弹窗应与屏幕大小接近，方便检查复核前后差异。

已完成：

1. `.structureReviewModal` 使用视口宽高，桌面端显示为接近全屏的对比工作台。
2. `.structureReviewModalBody` 改为内部主内容滚动，页头和底部操作不随正文一起滚走。
3. `.aiAppliedPaperPreview` 的最大高度按视口计算，减少长文本对比时的多层压缩。
4. 宽屏下 `.reviewCompareStack` 使用两列布局，并排展示“复核前”和“AI 复核后”。
5. 移动端保持单列视口内弹窗，避免窄屏横向溢出。
6. smoke 固定视口级尺寸和宽屏双列对比样式。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：复核弹窗现在承担的是阅读对比任务，不是普通确认框。扩大到视口级并启用宽屏双列，可以减少换行和滚动成本，让用户更快判断是否采纳 AI 结果。

### 2026-05-07 单条 AI 复核三栏对比结果

用户要求单条 AI 复核界面同时展示三部分：论文原文、复核前正则划分结构、AI 复核后的内容结构；其中论文原文不能丢失换行信息。

已完成：

1. 正文/列表 block 触发复核时额外携带 `selected_original_lines`。
2. `StructureReviewPage` 增加 `OriginalReviewContentPreview`，作为“论文原文”栏。
3. 原文栏使用 `pre.reviewOriginalText` 和 `white-space: pre-wrap`，保留换行。
4. 当前解析栏命名为“复核前（正则划分）”，继续复用论文结构化渲染。
5. AI 结果栏保留“AI 复核后”，展示 AI 返回的局部结构片段。
6. 宽屏下对比区改为三列，窄屏仍顺序纵向展示。
7. smoke 固定三栏文案、原文换行样式和三列布局。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：三栏分别回答三个问题：原文到底是什么、当前规则如何切分、AI 建议如何切分。把三者同时呈现，用户才能判断 AI 是修正了结构，还是只是换了一种展示。

### 2026-05-07 单条 AI 复核三栏移动端适配结果

用户提醒三栏对比界面需要注意移动端适配，避免手机上三栏被压缩到不可读。

已完成：

1. 移动端 `.reviewCompareStack` 明确使用单列。
2. 三段内容在手机上按“论文原文 / 复核前（正则划分） / AI 复核后”顺序纵向展示。
3. `.aiAppliedPaperPreview` 在移动端限制为 `48vh`，每栏内部滚动。
4. 弹窗头部、主体和底部移动端 padding 收紧到 `12px`。
5. `.structureReviewSide` 移动端改为两列，减少基础信息占用高度。
6. 原文栏移动端字号和行高收紧，继续保留原始换行。
7. `mobile-layout-smoke` 增加单条复核移动端可读性契约。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：移动端不能照搬桌面三栏。纵向三段加单栏内部滚动更稳定，既保留对比顺序，也不挤压原文换行和结构预览。

### 2026-05-07 单条 AI 复核后内容展示兜底结果

用户反馈单条 AI 复核界面里“AI 复核后”的内容没有正确展示。

已完成：

1. `AiAppliedStructurePreview` 接收 `review.task`，不再只依赖 `proposed_segments` 自带文本。
2. `segmentPreviewText` 在缺少 `segment.text/evidence_text` 时，会按 `segment_id` 或 `block_start/block_end` 从 `task.evidence_packet.content_segments` 补文本。
3. `proposed_segments` 为空但 task 有 `content_segments` 时，右侧仍展示本次复核使用的分段证据。
4. `body_list_group` 和带列表标记的片段按多行结构展示，避免显示成一段 reason。
5. 多行正文片段使用 `pre-wrap` 保留换行。
6. smoke 固定 AI 后展示兜底函数和样式契约。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：前端不能假设 provider 每个 `proposed_segment` 都返回正文文本。task 证据包是同一次复核的输入事实，应作为 AI 后预览的展示兜底。

### 2026-05-07 单条 AI 复核去除左侧状态栏结果

用户要求简化 AI 单条复核页面，去掉左侧的对象类型、块号、AI 状态和用户确认分栏。

已完成：

1. `StructureReviewPage` 删除 `structureReviewSide`。
2. `structureReviewModalBody` 改为单列布局。
3. 删除 `.structureReviewSide` 相关样式。
4. 移动端 smoke 移除侧栏断言。
5. workflow smoke 增加负向检查，避免左侧状态栏回归。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：单条复核界面现在是对比工作台，不是状态详情页。状态信息移除后，三栏对比能获得更多空间，底部仍保留用户确认动作。

### 2026-05-07 采纳 AI 复核 task 分段写回结果

用户反馈：单条 AI 复核弹窗展示已经正常，但点击“采用AI结果”后，论文内容区没有替换成 AI 复核后的结构划分。

复盘原因：弹窗预览使用 `review.task.evidence_packet.content_segments` 做展示兜底；采纳链路却只把 `suggestion.proposed_segments` 交给 `applyStructureReviewSuggestionToStructure()`。当 provider 没有返回完整 `proposed_segments.text` 时，采纳写回无法拿到可替换的正文片段。

已完成：

1. `useWorkflowController.saveStructureReviewDecision()` 改为把完整 `review` payload 传给结构写回函数。
2. `frontend/src/lib/structure.ts` 新增 `reviewProposedSegments()`、`taskContentSegments()` 和 `taskContentSegmentText()`，让写回链路复用与弹窗一致的 task 分段证据。
3. `proposed_segments` 为空时，写回链路会将 task 分段转换为 `body_list_group/subsection_body` 等可展示片段，直接替换当前 content map 中对应 block。
4. `structure_display_override.proposed_segment_source` 标记采纳来源，便于后续排查是 AI 建议片段还是 task 证据分段。
5. `workflow-ui-smoke` 增加采纳链路契约，防止后续再次只传 `suggestion`。

验证：

```bash
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：前端不能把“AI 后预览”和“采纳写回”做成两套数据路径。用户确认采纳的就是弹窗里看到的结果，因此写回必须共享同一套分段兜底策略。

### 2026-05-07 混合正文列表证据分析与修正结果

用户提供的复核对象中，`selected_text` 是完整的，但 `selected_list_items` 把普通说明行也当成列表项，例如“用户发布帖子ER图对应的关系模型：”。这会让单条复核前展示和 AI 输入证据都偏向“一个大有序列表”，而不是“正文说明 + 局部列表”的混合结构。

已完成：

1. `listBlockFromContentItem()` 增加混合正文块保护：只在所有非空行都有列表标记时返回 `PaperListBlock`。
2. 混合块不再生成 `selected_list_items/selected_list_ordered`，避免说明行被列表化。
3. `.paperParagraph` 使用 `white-space: pre-wrap`，混合块回退为普通正文时保留换行。
4. `workflow-ui-smoke` 增加源码契约，固定混合块保护逻辑。

验证：

```bash
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

二次分析：前端的职责是忠实展示当前解析证据，不应在复核前把混合结构改写成列表。AI 单条复核需要看到完整换行和正文边界，才能把说明句、局部列表和后续分组重新切开。

## 2026-05-07 用户反馈已解决问题列表

本节记录近期围绕报告页、单条 AI 复核和规则管理的已解决问题，作为前端回归清单。后续每次用户提问如果被确认是前端 bug、功能细化、功能增补或交互调整，完成后必须把该事项追加到本节或新增同名日期小节，并记录对应 smoke/build 命令。

1. 规则库页面主流程已简化，规则列表、详情编辑、新增规则、AI 辅助草案和规则测试都有清晰入口。
2. 报告页论文内容中的章节标题、正文块、列表块、表格和图片支持局部 `AI复核`。
3. 单条 AI 复核只处理结构解析问题，不再展示或判断正文内容表达问题。
4. 单条 AI 复核弹窗已展示 AI 建议划分，包括建议片段、块角色调整、题注绑定和结构发现。
5. “采用AI结果”会更新当前论文内容展示，并同步更新对应 `chapter_map` 节点范围；正文块号不会覆盖章节标题块。
6. 报告页已移除全局 `AI复核结构` 和“复核结构并刷新报告”入口。
7. 从报告页点击局部 `AI复核` 时，右侧问题列表保持不变，不切换到论文结构树。
8. 单条复核关闭只关闭弹窗，不刷新报告页论文内容，不重置目录或滚动状态。
9. 单条复核遮罩改为 fixed 全屏浮层，避免长论文中弹窗出现在页面底部。
10. 问题列表支持收起；收起后“展开问题列表”出现在论文内容标题栏右侧。
11. “展开问题列表”不再使用悬浮按钮，避免遮挡和层级冲突。
12. 论文内容标题栏顶部“标记问题”按钮已取消；右侧问题详情保留“转为标记”。
13. 事件对象误传导致 `[object Object]` session id 的问题已通过显式 handler 调用规避。
14. 不支持 AI 单条复核的对象类型会被前端拦截，不再请求后端导致 unsupported target 错误。
15. 移动端布局 smoke 覆盖报告页折叠、弹窗和主要面板的收缩行为。
16. README 维护约定已补充：后续用户反馈型前端 bug 修复后，必须同步写入“用户反馈已解决问题列表”。
17. 2.1.1 单条 AI 复核采纳后未整合进论文本身结构划分的问题已修复：采纳时同步更新小节 `chapter_map` 范围和父级范围。
18. README 维护约定已扩展：后续功能细化、功能增补和交互调整也必须同步写入 README。
19. 单条 AI 复核内容两态预览已补充：进入弹窗先展示当前复核内容，AI 返回后替换为 AI 建议片段。
20. 采纳 AI 后同步更新论文内容展示的链路已收紧：正文块复核携带的 block index 仅作为选中内容证据，不再写成 `chapter_map.title_block`。
21. 单条 AI 复核界面已简化为上下对比：删除主界面的 AI 建议/置信度/Provider 摘要卡，上方显示复核前，下方显示 AI 复核后。
22. 单条 AI 复核“复核前”展示已对齐论文内容区：列表块按论文列表样式展示，弹窗标题不再被正文覆盖。
23. 单条 AI 复核界面已去掉重复明细区：“结构分段发现”和“AI 建议划分”不再占据主界面，保留上下对比作为核心确认区。
24. 单条 AI 复核弹窗已改为视口级对比工作台：桌面接近全屏，宽屏下复核前与 AI 复核后并排展示。
25. 单条 AI 复核界面已改为三栏对比：论文原文保留换行，复核前展示正则划分结构，AI 复核后展示建议结构。
26. 单条 AI 复核三栏对比已补移动端适配：小屏按三段纵向展示，每段内部滚动，避免挤压和遮挡底部操作。
27. 单条 AI 复核后内容展示已补兜底：缺少 `proposed_segments.text` 时从 task 分段证据补齐，列表片段按多行结构展示。
28. 单条 AI 复核左侧状态栏已移除：对象类型、块号、AI 状态和用户确认不再占用主对比区空间。
29. 单条 AI 复核采纳链路已补 task 分段写回兜底：点击“采用AI结果”后，论文内容区会同步应用弹窗中展示的 AI 后结构。
30. 混合正文块不再强制转为单一有序列表：普通说明行不会进入 `selected_list_items`，AI 单条复核可基于完整换行文本重新分段。

回归验证：

```bash
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```
### 2026-05-07 报告页底部处理建议移除结果

用户要求去掉报告页面右侧问题列表最下面的“处理建议”。该区域与问题卡片、修复页入口和顶部任务看板重复，且会拉长右侧问题列表。

已完成：

1. `RuleReportDrilldown` 删除右侧问题列表底部 `selectedIssueDetail` 区块。
2. 同步移除该区块专用的 `selectedRule`、`evidenceSummary` 和 `onDraftMark` 传参。
3. `RulesPage` 与 `App` 不再为报告 drilldown 准备处理建议数据。
4. `workflow-ui-smoke` 增加负向检查，防止 `处理建议`、`建议动作` 和 `AI 关键词覆盖证据` 回到报告页问题列表底部。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：workflow smoke、移动端布局 smoke、Vite build 和后端部署脚本 check-only 均通过。

二次分析：报告页右侧现在只承担问题列表与定位；具体修复仍从“进入论文修复”进入修复页，主动标记仍保留在结构页/其他专用入口，避免报告页底部再堆一个小型处理台。

### 2026-05-07 最近历史报告默认进入结果

用户要求“论文格式化工作台，在有论文的情况下，默认进入最后一次的历史报告”。本轮将该行为放到工作流控制层，而不是上传页组件中。

已完成：

1. `restoreDocument()` 在加载论文历史 session 后，可自动选择 `updated_at/created_at` 最新的 session。
2. 从 URL 或本地缓存恢复论文时，如果只有 `document_id` 且存在历史报告，直接恢复最近报告并进入“论文检查”。
3. 上传重复论文或上传后发现已有历史报告时，直接进入最近报告，不停留在上传页等待再次点击。
4. 自动恢复 session 时跳过重复恢复论文，避免 `restoreDocument()` 与 `restoreSession()` 互相递归。
5. `workflow-ui-smoke` 固定 `latestSessionId`、`autoSelectLatestSession` 和重复上传提示文案，防止回归。

验证：

```bash
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

二次分析：上传页仍保留历史报告列表作为人工切换入口，但默认入口不再是“论文记录”，而是“最近一次可读报告”。主流程因此更短：用户有论文和历史报告时直接回到检查工作台。

### 2026-05-07 检查报告论文折叠结果

用户要求论文检查报告中论文内容可折叠到左边，且目录作为论文内容的一部分：论文折叠后目录不可见；论文展开后目录仍可单独折叠。

已完成：

1. `RuleReportDrilldown` 新增 `paperCollapsed` 状态，桌面默认展开，移动端根据 `matchMedia("(max-width: 760px)")` 默认折叠。
2. 报告页左侧新增“论文”竖向恢复按钮，论文展开后在标题栏提供“收起论文”。
3. 保留 `PaperMarkdownPreview` 内部目录折叠逻辑，目录仍属于论文内容区域；论文整体折叠时目录和正文一起不可见。
4. 问题列表收起能力保持不变，论文折叠与问题列表折叠互不抢占状态。
5. `workflow-ui-smoke` 与 `mobile-layout-smoke` 增加论文折叠、移动端默认折叠和样式契约。

验证：

```bash
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

二次分析：目录不应成为报告页外层的独立栏，否则论文折叠后仍会留下半个阅读系统。现在外层只管论文整体可见性，论文内部继续管理目录折叠，边界更清楚。

### 2026-05-07 检查报告正文标题与导航一致结果

用户反馈检查报告页面的论文内容中不应展示内部结构名，例如 `cover` 应显示为“封面”，其他类似标题也要与内容导航一致。

已完成：

1. `PaperMarkdownPreview` 正文标题从 `formatStructureHeading()` 改为复用 `formatPaperOutlineTitle()`。
2. `cover`、`abstract_zh`、`toc`、`references` 等技术节点在正文和内容导航中使用同一展示规则。
3. 普通章节、节、小节仍保留原有格式化逻辑。
4. `workflow-ui-smoke` 增加契约，防止正文标题再次绕过内容导航格式化函数。

验证：

```bash
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

二次分析：论文正文和内容导航不应该分别解释结构节点名。展示层只应暴露用户能理解的论文区域名，内部 role 仍留在解析数据和调试信息里。

### 2026-05-07 检查报告双折叠恢复面板结果

用户确认论文内容和问题列表都折叠后采用中间恢复面板方案，避免报告页出现空白或只剩边缘入口。

已完成：

1. `RuleReportDrilldown` 增加 `allPanesCollapsed` 双折叠状态。
2. 双折叠时渲染 `reportRestorePanel`，展示“论文检查报告”和“论文内容已收起 · 问题列表已收起”。
3. 恢复面板只提供两个动作：`展开论文`、`展开问题列表`。
4. 双折叠时不再显示桌面左侧论文竖向恢复按钮，避免恢复入口分散。
5. `workflow-ui-smoke` 与 `mobile-layout-smoke` 增加恢复面板契约。

验证：

```bash
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

二次分析：双折叠是恢复态，不是报告详情态。面板不承载处理建议、规则摘要或修复入口，只负责把用户带回论文或问题列表。

### 2026-05-08 分享链接子页面记录结果

用户反馈分享链接只有 `document_id`、`token`、`session_id`，无法记录当前子页面，例如不能直接分享论文修复页。本轮将工作台 stage 纳入前端共享链接契约。

已完成：

1. `SharedWorkflowLocation` 增加 `stage` 字段，并通过现有 `Stage` 定义校验 URL 参数。
2. `readSharedWorkflowLocation()` 读取 `?stage=...`，非法 stage 自动忽略。
3. `writeSharedWorkflowLocation()` 与 `workflowShareUrl()` 支持写入/删除 `stage`。
4. 当前浏览器 URL 在已有 session 时随 `stage` 变化同步更新；复制流程链接会带上当前子页面。
5. 恢复链接时：`session_id + stage=fixes` 进入论文修复；`session_id` 无 stage 仍默认进入论文检查 `rules`，兼容旧链接。
6. 只有 `document_id` 时仍自动恢复最近历史报告，若 URL 有合法 stage，则恢复最近 session 后进入该 stage。
7. `workflow-ui-smoke` 增加共享链接 stage 契约，固定默认检查页和显式修复页分享行为。

验证：

```bash
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

二次分析：这是前端 URL 状态同步问题，不需要后端新增接口。后端继续按 session 恢复 artifacts，前端负责把用户分享时所在的工作台子页面编码进 query string。

### 2026-05-08 论文修复页生成优先简化结果

用户要求论文修复页面去除模板生成契约，简化 UI 并突出“生成修复版论文”；内容修复是可选流程，默认折叠。

已完成：

1. `FixesPage` 主标题文案改为生成优先，主动作区只保留“生成修复版论文”。
2. 新增修复主流程提示区，明确生成修复版论文、自动规则/格式修复、复跑检查三个步骤。
3. 内容修复建议改为默认折叠的可选区，展开后才显示“生成内容修复建议”和“应用已确认内容修复”。
4. 未能修复的问题、后置复跑计划和修复能力诊断均降级到折叠区。
5. `GeneratePage` 删除模板生成契约面板，生成下载页只保留生成状态、未解决/新增问题、论文定位、诊断 JSON 和下载入口。
6. `workflow-ui-smoke` 与 `mobile-layout-smoke` 更新为生成优先、内容可选、生成页无模板契约的契约。

验证：

```bash
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：前端 workflow smoke 9 项、移动端布局 smoke 7 项、Vite build、后端 55 项测试和后端部署脚本 check-only 均通过。

二次分析：模板契约属于引擎治理信息，不应出现在普通用户的生成下载路径。修复页的主心智应是“生成修复版论文并检查结果”；内容修复只有在用户需要语义改写时才展开处理。

### 2026-05-08 规则报告论文内容 AI 复核入口补齐

用户反馈规则报告左侧论文内容中“第6章 结论与展望”和“参考文献”没有 AI 修复按钮。本页实际按钮职责是结构 AI 复核，用于确认标题层级、章节边界、参考文献条目归属等结构问题。

已完成：

1. `canAiReviewStructureNode()` 支持 `chapter/back_matter`，无小节的章级内容也能出现单条复核入口。
2. `canAiReviewStructureTargetType()` 支持 `chapter/back_matter/references/acknowledgements`，与引擎支持范围一致。
3. `PaperMarkdownPreview` 在参考文献专用渲染分支中加入同一个内联 `AI复核` 按钮。
4. `isTextReviewableContent()` 支持标题类 role，让“参考文献”标题和章标题可复用节点级复核 target。
5. `workflow-ui-smoke` 固定这些入口，避免后续简化 UI 时误删。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：主流程仍保持“左侧论文内容 + 右侧问题列表”的边界，不新增按钮说明卡、重复状态面板或第二套修复入口。按钮只作为贴近文本的单条操作出现。

### 2026-05-08 参考文献 AI 复核 target type 保留

用户再次运行参考文献 AI 复核后，结果仍按普通后置正文处理，无法正确表达“参考文献是一级标题”。

已完成：

1. `PaperStructureNode.kind` 增加 `references` 和 `acknowledgements`。
2. `buildBackMatterStructureNode()` 对 `role=references` 的后置节点返回 `kind=references`；对 `role=acknowledgements` 返回 `kind=acknowledgements`。
3. `canAiReviewStructureNode()` 支持这两个专用类型。
4. `reviewStructureItem()` 因复用 `item.object_type`，后续会向后端提交 `target_type=references/acknowledgements`，不再把参考文献泛化为 `back_matter`。
5. `workflow-ui-smoke` 增加契约断言。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：前端只负责保留结构节点类型并提交给后端，不解释参考文献标题级别。`heading_level=1`、`references_title`、`reference_entries` 等语义仍由 `paper-formater` 的结构复核契约定义。

### 2026-05-08 结构 AI 复核分割点展示

用户建议结构 AI 复核先只返回分割点或偏移位置，输入侧暂时仍保留所有相关论文原文。

已完成：

1. `StructureAiReviewPayload.suggestion` 增加 `split_points`。
2. `StructureReviewPage` 在复核内容对比下方展示“建议分割点”。
3. 分割点卡片优先展示 `segment_id`、`block_index`、`offset`、`before_text`、`after_text`、左右角色、右侧标题级别、动作和原因。
4. `reviewProposedSegments()` 在存在 `split_points` 且没有 `proposed_segments` 时不再回退应用 task 分段，避免把边界建议误当成完整结构改写。
5. `workflow-ui-smoke` 增加 `split_points` 展示与应用边界断言。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：前端不根据分割点直接改内容图谱，只呈现候选边界并交给用户确认；真正执行拆分应继续放在 engine 的规则/修复流程中。

### 2026-05-08 采用 AI 复核结果提交链路

用户要求检查“采用 AI 复核结果”后是否能正确更新论文结构。

定位：

1. 旧逻辑点击“采用AI结果”后会更新当前页面内存里的 `structure`，但提交结构确认时只发送普通 decision。
2. 普通 decision 不包含 AI suggestion，后端和 engine 无法知道要把哪些 `proposed_segments` 写入 confirmed content-map。

已完成：

1. `StructureDecision` 增加 `ai_review_suggestion`。
2. `saveStructureReviewDecision()` 在 `applyAiSuggestion=true` 时，把当前 `review.suggestion` 写入 decision。
3. 页面仍调用 `applyStructureReviewSuggestionToStructure()` 做即时预览。
4. `workflow-ui-smoke` 增加 `decision.ai_review_suggestion = review.suggestion` 断言。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：前端职责是把“用户采用了哪次 AI 建议”随 decision 交给后端，并提供即时预览；实际结构写入仍由 engine 在应用确认时完成。

### 2026-05-08 单条复核高级信息拆分

用户指出高级信息里的 JSON 不清楚哪些是 AI 输入、哪些是 AI 输出。当前页面原来展示 `{ item, review, decision }`，会把前端对象、AI task、AI suggestion 和用户决策混在一起。

已完成：

1. `StructureReviewPage` 新增 `ReviewAdvancedInfo`。
2. 高级信息拆为四个折叠块：AI 输入 task、AI 输出 suggestion、用户决策 decision、复核对象 item。
3. 保留 task JSON，便于确认发给 AI 的正文证据和当前论文目录结构。
4. `workflow-ui-smoke` 固定高级信息拆分契约。

二次分析：前端只改善可观察性，不修改 AI 输入语义。AI 输入压缩和参考文献输出归一化仍由 sibling `paper-formater` 负责。

### 2026-05-08 采用 AI 复核结果的前端语义修正

用户在规则报告弹窗中点击“采用AI结果”后，发现结果没有正确进入当前结构。

定位：

1. 旧按钮把 `reviewStatusFromSuggestion(suggestion)` 作为保存状态；当 AI 返回 `suggest_change` 时，保存状态变成 `needs_revision`。
2. “采用AI结果”语义应表示用户接受 AI 建议，不应因为建议类型是“需要改变”而进入退修状态。
3. session 恢复后，前端没有从 `structure_confirmation.decisions` 重建本地 decision map，后续只更新单条时缺少全量确认上下文。

已完成：

1. “采用AI结果”固定调用 `onSaveDecision("accepted", adoptedNotes, true)`。
2. `loadStructure()` 从确认记录恢复 decisions 到 `structureDecisions`。
3. 采用 AI 建议后，前端会立即提交结构确认、应用确认结果，并刷新结构视图。
4. `StructurePayload` 增加可选 `structure_sources`，用于接收后端返回的当前结构来源。
5. `workflow-ui-smoke` 固定“采用=accepted”、自动应用和决策恢复契约。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：前端按钮语义必须和 engine 应用门禁一致。`suggest_change` 代表 AI 建议修改结构，不代表用户拒绝；用户点击采用后，应作为 accepted decision 携带 AI suggestion 进入后续 confirmed content-map。

### 2026-05-08 修复论文页合并交付视图

本轮按用户要求复核并落实“修复论文、对比报告、下载论文”前端合并方案。

已完成：

1. 主流程导航只保留三步：论文上传、规则检查报告、修复论文。
2. `generate/download/compare` 旧 stage 仍兼容，但统一落到 `fixes` 页面。
3. 修复页内嵌 `GeneratedWorkflowPanel`，集中展示生成后规则对比、论文内容定位、下载状态和 DOCX 下载入口。
4. “修复状态”从四宫格常驻展示改为默认折叠，summary 仅展示待处理数量和可选内容建议数量。
5. 嵌入的复查与下载区不再重复提供“生成修复版论文”主按钮，只保留刷新预览和下载入口。

验证：

```bash
npm run build
npm run smoke:workflow
npm run smoke:mobile-layout
```

浏览器复核确认：`stage=fixes` 页面顶部只显示三步主流程，修复状态默认折叠，复查与下载在修复页内展示。

### 2026-05-08 论文内容按 content item 引用挂载

用户指出采用参考文献 AI 复核后，`acknowledgements_title` 仍显示在参考文献下面。前端定位到论文内容树原来只按 chapter-map 的 `start_block/end_block` 挂载 content-map items；当一个 Word block 被 AI offset 切成 references 与 acknowledgements 两个 owner 时，block range 无法表达真实归属。

已完成：

1. `PaperStructureNode` 支持 `content_item_refs`。
2. `buildStructureNode()` 从 chapter-map 节点读取 `content_item_refs`。
3. `attachContentItems()` 优先按 `content_item_refs` 匹配 `items[index]`，只有旧产物缺少 refs 时才回退 block range。
4. `workflow-ui-smoke` 增加 refs 挂载契约，避免再次退回纯 block range。

验证：

```bash
npm run smoke:workflow
npx tsc -b --pretty false
```

二次分析：前端不应推断参考文献和致谢的语义边界；它应消费 engine 给出的显式 content item 归属。这样同一 block 内 offset 拆分出的不同 owner，可以正确显示在不同章节节点下。

### 2026-05-08 旧确认产物的致谢归属兜底

用户在当前规则报告页看到致谢内容仍出现在参考文献正文之后。定位后确认：当前 session 的 `chapter-map.confirmed.json` 仍是旧产物，没有 `content_item_refs`，但 `content-map.confirmed.json` 中已经有 `owner=acknowledgements` 的 `acknowledgements_title/body`。前端缺少 refs 时回退到 block range，导致 block 466 的致谢内容仍落入 references 的 `465-479` 范围。

已完成：

1. 后置节点没有 `content_item_refs` 时，`references/acknowledgements` 会优先按 content item 的 `owner` 挂载。
2. 只有没有 refs 且不是这两个后置语义节点时，才继续回退到 `start_block/end_block`。
3. 兜底挂载会跳过 `blank` item，避免空段干扰显示。
4. `workflow-ui-smoke` 增加 owner fallback 契约。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：新 engine 产物应使用 `content_item_refs`；旧 session/旧 confirmed chapter-map 可以通过 content item owner 暂时正确展示，避免用户必须重跑结构确认才能看到正确归属。

### 2026-05-08 修复页复查下载 UI 优化

用户要求优化当前 `stage=fixes` 的右侧/主流程页面。浏览器观察到：修复页已经合并“修复、对比、下载”，但顶部主动作仍突出“生成修复版论文”，复查风险和下载入口不够聚焦，问题列表行文本过长。

已完成：

1. 已有生成产物时，顶部主按钮从“生成修复版论文”改为“重新生成修复版”。
2. `GeneratedWorkflowPanel` 内新增 `deliveryActionBar`，集中展示当前结论、未解决数量、新增数量、可下载状态、刷新预览和下载 DOCX。
3. 生成后风险列表改为四列：状态、位置、对象、规则与说明，规则 ID 和说明分层展示，减少单列过长。
4. 右侧论文定位详情增加位置和摘要，选中问题时更容易知道当前高亮原因。
5. 有生成产物但没有内容修复队列时，不再提示“请先从检查报告页进入论文修复”，改为提示优先查看复查风险和下载状态。
6. 移动端下交付状态条和问题/论文定位布局自动改为单列。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：修复页第一屏应先回答“是否已生成、还有多少风险、能否下载”。内容修复建议和修复库诊断继续作为可选折叠区，不应抢主流程注意力。

### 2026-05-08 修复页复查区域继续减负

用户要求简化修复论文页面，删除“生成后验证”“产物状态”两张摘要卡片，以及论文内容上方的“当前问题”详情卡片。

已完成：

1. `GeneratedWorkflowPanel` 不再渲染 `GenerationStatusCards`。
2. 删除 `GenerationStatusCards.tsx`，避免后续误用旧的双卡片摘要。
3. 论文内容定位区移除“当前问题/位置/摘要/提示”详情卡片，只保留问题列表选择、高亮块和论文内容。
4. 删除对应的 `selectedIssueDetail/issueDetailGrid` 样式，并在 `workflow-ui-smoke` 中增加防回退断言。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：修复页已经有交付状态条和问题列表，再保留生成后摘要卡与当前问题详情会重复解释同一件事。删除后主线更短：看交付状态、选问题、看论文高亮、下载。

### 2026-05-08 修复页重复操作按钮清理

用户指出“刷新预览”“下载 DOCX”在修复页重复出现。定位为嵌入式 `GeneratedWorkflowPanel` 的标题区和 `deliveryActionBar` 同时渲染同一组动作。

已完成：

1. 嵌入到修复页时，标题区不再渲染操作按钮。
2. “刷新预览”“下载 DOCX”只保留在交付状态条中。
3. `workflow-ui-smoke` 增加 `generate.preview.reload` 只出现一次的断言，避免按钮再次重复。

验证：

```bash
npm run smoke:workflow
npm run build
```

### 2026-05-08 修复上下文提示清理

用户要求取消文案：“修复上下文已生成。可以直接生成修复版论文；需要改语义内容时，再展开‘内容修复建议’。”

已完成：

1. 删除 `FixesPage` 中该条常驻 notice。
2. `workflow-ui-smoke` 增加断言，避免该提示再次出现在修复页。

验证：

```bash
npm run smoke:workflow
npm run build
```

### 2026-05-08 修复页问题列表与论文预览平铺

用户指出修复页“论文内容辅助定位”的论文窗口大小不合适，并建议参考规则检查报告：论文内容平铺，未解决与新增问题列表可滑动。

已完成：

1. 修复页生成后问题区改为左侧问题列表、右侧论文内容的平铺比例。
2. “未解决与新增问题”列表设置独立滚动区域，保留页面滚动时的问题定位能力。
3. “论文内容辅助定位”取消内部高度限制和内部滚动，改为按正文自然展开。
4. 移动端保持单列布局，问题列表使用 48vh 可滚动区域，避免把论文内容挤出首屏太远。
5. `workflow-ui-smoke` 和 `mobile-layout-smoke` 增加布局契约断言。

验证：

```bash
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

### 2026-05-08 修复页论文默认收起

用户要求论文修复页面的论文内容默认收起，避免修复页第一屏被长论文内容占据。

已完成：

1. 嵌入到修复页的 `GeneratedWorkflowPanel` 默认收起论文内容辅助定位区。
2. 独立对比报告页仍保持原有行为：桌面默认展开，移动端默认收起。
3. `workflow-ui-smoke` 增加嵌入态默认收起断言，防止后续回退。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：修复页第一屏应优先展示交付状态、风险计数和问题列表；论文正文作为定位辅助，用户需要时再展开。

### 2026-05-08 源稿未检查问题处理入口

用户询问修复页右侧窗体中的“源稿未检查”如何修复。定位结果：这类问题表示生成稿检查命中了规则，但源论文检查报告没有运行同一规则，常见原因是源稿报告来自旧规则集或未补跑当前规则。

已完成：

1. 生成后问题区在存在“源稿未检查”时展示处理说明，明确它不是生成稿新增问题。
2. 增加“回到规则检查”入口，引导用户先重新检查源论文，补齐对比基线。
3. 补齐基线后用户再重新生成或复查修复版论文，问题会重新归类为“仍未解决”或“已自动解决”。
4. `workflow-ui-smoke` 增加提示文案、入口和样式契约。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：前端不判断规则语义，也不把源稿未检查直接当作生成稿修复。正确处理顺序是先修复基线，再做生成后对比。

### 2026-05-08 论文内容导航标题格式修复

用户反馈识别出的论文目录结构把“第1章 绪论”显示成“章1”，小节名称也带有错误前缀。定位结果：`chapter-map` 数据本身正确，前端结构树把节点 label 组装为 `章 1`、`节 1.1`、`小节 1.1.1`，再与标题拼接后暴露到论文内容导航。

已完成：

1. 章节节点显示为 `第n章`。
2. 节和小节节点只显示编号 `n.n`、`n.n.n`，不再显示 `节/小节` 技术前缀。
3. 论文内容导航刷新后验证为 `第1章 绪论`、`1.1 研究背景与意义`。
4. `workflow-ui-smoke` 增加结构标题格式契约断言。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：这是 Web 展示层格式化问题，不是解析出的 `chapter-map` 错误。结构数据仍保持 `number/title/kind` 分离，前端只负责把它渲染成论文读者可理解的标题。

### 2026-05-08 AI 复核弹窗空结果展示修复

用户反馈 AI 复核界面下部出现“AI 单条复核”冗余入口，且复核后的窗体无内容时一片空白。

已完成：

1. 结构复核弹窗去掉可见的“AI 单条复核”标签，弹窗命名调整为“结构复核”。
2. “AI 复核后”区域始终展示；无 `proposed_segments` 且无证据分段时，显示固定空表格。
3. 空表格保留列头“片段 / 建议角色 / 归属 / 说明”，内容行显示“暂无 AI 复核结果。”，避免视觉断层。
4. `workflow-ui-smoke` 增加无旧文案和空结果表格契约断言。

验证：

```bash
npm run smoke:workflow
npm run build
```

浏览器验证：打开当前规则页论文内容中的 AI 复核弹窗，DOM 显示 `dialog "结构复核"`、`AI 复核后`、`暂无 AI 复核结果。`，不再出现可见的 `AI 单条复核`。

二次分析：复核界面应该保持三栏对照的边界稳定，即使 AI 未返回结构，也要给用户一个明确的空结果状态，而不是让右侧区域消失。

### 2026-05-08 采用 AI 复核结果同步后端

用户指出结构复核弹窗采用 AI 结果后不能只改前端。定位结果：原流程会先把 AI proposed segments 应用到当前 React 结构视图，但只有整份结构确认 gate ready 时才触发后端结构应用。

已完成：

1. 前端新增 `applyStructureAiReview`，调用后端 `POST /structure/ai-review/apply`。
2. 当用户采用 AI 结果且整份结构确认尚未 ready 时，仍会立即把该单条 AI 复核结果写入后端 confirmed map。
3. 后端返回应用结果后，前端刷新 `/structure`，确保弹窗预览、论文结构页和后续流程读取同一份结构。
4. `workflow-ui-smoke` 增加接口路径和 action 契约断言。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：前端仍只负责交互编排。AI 结果的真正生效点在后端 session 与 engine artifact，避免刷新、规则检查或生成时回退到旧结构。

### 2026-05-08 修复页恢复最新生成后对比

用户反馈右侧窗体需要逐一复核图片缺失。排查时发现刷新分享链接后，session 已经恢复到最新生成后对比，但随后加载最近任务时可能用旧 `review_generated_document` task result 覆盖当前 `generated` 状态。

已完成：

1. 新增 `generatedWorkflowFromSession`，把 session 中的 `generation/validation/generated_rule_comparison` 作为恢复权威来源。
2. `restoreSession` 在加载最近任务后再次回填 session 里的 generated 状态，避免旧 task result 覆盖最新 artifact hydrate 结果。
3. `figure_asset.preservation.source_image_present` 按 `failure_details` 拆成逐图行展示，避免 12 张缺失图被折叠成 1 条规则行。
4. 对恢复阶段加载的最近任务做标记，任务 effect 只能补充生成信息，不能覆盖 session 中更新过的生成后对比。
5. `workflow-ui-smoke` 增加恢复路径与逐图展示契约断言。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：任务历史用于展示执行状态，生成后对比的当前事实应以 session/artifact hydrate 为准。否则后端已经补齐的图片保真报告会被旧任务 result 遮住；恢复流程中的任务 effect 必须被约束为补充而非覆盖。

### 2026-05-08 图题段落携带图片时的预览修复

用户反馈新 session `b90d6b4e-b5f6-4073-96fa-5ba3a8d9decf` 中 `图2.1` 正确识别，但 `图2.2` 在规则页论文内容里丢失。

定位结果：

1. 后端 `content-map.json` 中 `图2.1` 是标准两段：`#156 figure_body` + `#157 figure_caption`。
2. `图2.2` 是 Word 同一段落内同时包含图片对象与图题文字：`#162 role=figure_caption`，但 `image_count=1`、`image_sources=media/image5.emf`。
3. 前端 `isFigureLikeContent` 看到 `role=figure_caption` 就排除图片渲染，未继续检查 `image_sources/image_count`，导致页面看起来图片丢失。

处理结果：

1. `isFigureLikeContent` 改为：纯图题仍不按图片渲染；但图题段落如果带 `image_sources` 或 `image_count>0`，按图片块展示。
2. 保留后端结构事实不变，避免前端猜测或改写 role。
3. `workflow-ui-smoke` 增加图题带图片的预览契约断言。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：这是 UI 渲染边界问题，不是 `图2.2` 在后端解析丢失。后续生成链路也已经能处理 `figure_caption + image_sources` 的混合段落，前端预览应跟随后端事实展示。

### 2026-05-08 移动端上传入口优化

用户要求优化移动端上传文件体验。当前上传链路已经通过原生 file input、`FormData` 和 FastAPI `UploadFile` 打通，本次重点优化触控入口和前端格式提示。

已完成：

1. 上传页将原生文件输入包装为大触控区域，手机上点击整块区域即可打开系统文件选择器。
2. `accept` 扩展为 `.docx` 与 Word MIME 类型，提升移动端文件选择器识别率。
3. 选中文件后显示文件名和文件大小。
4. 前端拦截非 `.docx` 文件并给出明确提示，不再直接提交上传。
5. 移动端 smoke 增加上传入口契约断言。

验证：

```bash
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
```

### 2026-05-08 规则报告无块号问题定位修复

用户反馈规则检查报告页面中论文与问题列表联动失效。复查当前页面后发现，很多“结构阻断”问题是全局问题，`block_indexes` 为空；旧逻辑只按 `block_indexes[0]` 滚动，导致点击问题后无法定位论文内容。

已完成：

1. `RuleReportDrilldown` 增加 `issueBlockIndexes()` 定位兜底。
2. 优先使用规则报告提供的 `block_indexes`。
3. 若没有块号，则用问题的 `node_id` 在论文结构树中查找匹配的 content item：`role/owner/kind` 任一匹配即可定位。
4. 找到兜底块后，同步用于论文高亮和滚动。
5. 若论文处于收起状态，点击问题会先展开论文，再滚动到对应内容。
6. `workflow-ui-smoke` 增加无块号问题定位契约断言。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：规则报告中的“全局问题”并不一定真的无法定位；很多只是缺少精确 block evidence，但仍有 `node_id`，例如 `abstract_zh_body`、`body_list_group`。前端应把这些结构语义定位到论文内容，避免用户点击问题后没有反馈。

### 2026-05-08 自动规则检查与自动生成修复稿

本轮把上传后的默认主流程改为自动交接：

```text
新建检查报告 -> 解析完成 -> 自动规则检查 -> 自动进入修复论文 -> 自动生成修复版论文
```

已完成：

1. `useWorkflowController` 在解析完成后识别后端 `auto_after_parse` 规则任务，继续轮询规则检查状态。
2. `run_rules` 完成后自动加载规则报告、切到修复论文页，并触发生成修复版论文。
3. `RulesPage` 暂时隐藏“运行 AI 检查”和“进入论文修复”，减少报告页分叉。
4. `workflow-ui-smoke` 固定自动交接契约，防止按钮式流程回退。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：报告页仍可保留“再次检查”作为人工复跑入口，但新上传论文的默认路径不再要求用户手工点击规则检查或进入修复，适合把主流程收敛成“看任务状态和结果”。

### 2026-05-08 生成复核参考文献问题描述优化

用户反馈修复页右侧生成复核中，`reference_entries.content.cited_in_body` 只显示 `missing body citation`，无法知道哪个参考文献序号未被引用。

已完成：

1. `generation.ts` 对 `missing_body_citation:[n]` 增加专门中文描述。
2. 生成复核描述从“示例：missing body citation”改为“未引用序号：参考文献 [n]”。
3. 同步支持 `citation_without_reference:[n]`，显示为“越界引用：正文引用 [n]”。
4. 去掉规则描述末尾已有句号时产生的双句号。
5. `generation-lib-smoke` 固定 `[4]` 场景，确保不再暴露 raw failure 文本。

验证：

```bash
npm run smoke:generation
npm run build
```

当前 session `5190233c-ebb4-475f-917f-3a906a098576` 的生成复核描述已变为：

```text
每条参考文献都必须在正文中有对应引用，且正文引用编号不能超出参考文献范围。未引用序号：参考文献 [4]
```
### 2026-05-08 生成按钮事件参数修复

修复控制台请求 `/api/sessions/[object%20Object]/generate` 的问题：

1. `FixesPage`、`GeneratePage` 的生成按钮改为 `onClick={() => onGenerate()}`。
2. `useWorkflowController.generate()` 增加参数类型兜底，只在传入字符串时把参数当作 session id。
3. `workflow-ui-smoke` 固定按钮零参数调用，避免 React MouseEvent 再次被拼入 session URL。

验证：

```bash
npm run smoke:workflow
npm run build
```

### 2026-05-09 生成后未解决问题描述增强

用户反馈修复页右侧仍未解决的 5 个问题，需要更清晰地描述原因与定位。复查 session `34e71f6d-0fd6-4d38-88de-0d9c7f78f7d9` 后确认：生成后对比中源稿 10 个失败，生成稿解决 5 个，仍有 5 个规则未解决，集中在摘要关键词覆盖、图对象与图题绑定、图题编号空格、参考文献正文引用。

已完成：

1. `generation.ts` 保留未解决项的 source/generated 对比上下文，不再只展示 generated 侧结果。
2. 未解决描述新增失败原因：关键词未被摘要支撑、图对象只匹配到表标题或缺图标题、图标题编号缺空格、参考文献编号未在正文引用。
3. 描述新增对比信息，例如“源稿失败 1 项，生成稿仍失败 4 项”，帮助判断修复是否恶化、持平或未覆盖。
4. 定位兜底增强：参考文献引用问题显示“参考文献引用关系”，图/表题注问题保留章节、小节、题注、块号和附近题注证据。
5. `generation-lib-smoke` 增加未解决对比和参考文献原因断言。

验证：

```bash
npm run smoke:generation
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：修复页的未解决问题不是普通规则列表，而是“源稿 vs 生成稿”的复核结果。用户需要看到三层信息：为什么失败、定位到哪里、生成后相对源稿是否改善。前端应把比较语义直接展示出来，而不是让用户展开原始 JSON。

### 2026-05-09 规则任务文案包含 AI 检查

用户要求规则检查阶段自动加入 AI 检查，生成后复核也加入 AI 检查。前端主流程无需新增按钮，继续依赖后端 `run_rules` 与 `review_generated_document` task。

已完成：

1. 任务面板中 `run_rules` 文案改为“检查格式与 AI 规则”。
2. 运行态文案改为“正在检查格式与 AI 规则”。
3. 现有 `run_rules completed -> fixes -> generate_document` 自动交接保持不变。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：AI 规则已经并入默认后端规则任务，前端只需要准确表达任务语义，不应恢复单独的“运行 AI 检查”按钮。

### 2026-05-09 自动主流程任务追踪 review

本轮复查前端自动流转逻辑。问题点：结构 AI 复核开启后，解析任务完成时返回的是 `auto_structure_ai_review_task_id`，不是 `auto_rules_task_id`。旧前端只尝试从解析结果里读取自动规则任务，因此可能漏追踪结构复核之后才提交的 `run_rules`，进而漏掉 `run_rules completed -> generate_document` 的自动交接。

已完成：

1. `useWorkflowController` 新增 `autoStructureAiReviewTaskIdFromParseTask()`，解析完成后优先追踪结构 AI 复核任务。
2. 新增结构复核任务完成 effect，兼容 `run_structure_ai_review_batch` 与历史别名 `run_structure_ai_review`。
3. 结构复核完成后，从 task result 读取 `auto_rules_task_id` 并继续 `rememberTask()`，让后续规则完成、自动生成、生成稿复核链路继续运行。
4. `workflow-ui-smoke` 固定上述自动任务追踪契约，避免后续 UI 清理时再次退化。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：前端仍不解释结构复核或规则判定，只负责追踪后端 task 并切换主流程。自动链路现在不再依赖任务历史轮询碰巧捕获中间 task。

### 2026-05-09 共享链接按 stage/session 恢复

用户要求链接携带 `stage` 后，取消自动进入最近一次历史规则报告页的恢复能力，改为按 URL 的 `stage` 与 `session_id` 展示。

已完成：

1. 共享链接有 `document_id` 但无 `session_id` 时，只恢复文档和历史列表，不再自动选中最近 session。
2. 共享链接有 `stage` 时，不再让本地缓存 stage 覆盖 URL stage。
3. `restoreSession()` 加载出来的最近历史 task 标记为 restored，已完成历史任务不会再触发自动跳转、自动生成或生成稿复核副作用。
4. `workflow-ui-smoke` 增加上述恢复契约断言。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：前端自动流转只应消费当前页面新提交的任务，历史恢复是只读展示。这样 `?session_id=...&stage=upload` 会停在上传页，`stage=rules` 会停在规则报告页，`stage=fixes` 会停在修复页。

### 2026-05-09 上传保留在历史选择页

用户要求上传论文后，若已有历史执行记录，也不再自动跳转最近记录。

已完成：

1. `upload()` 上传或识别重复文件后只刷新 `documentSessions`。
2. 有历史记录时停留在 `stage=upload`，展示提示并等待用户手动选择历史报告或新建检查报告。
3. 移除上传分支对最近 session 的自动 `restoreSession()` 行为。
4. `workflow-ui-smoke` 更新为“上传页保留 + 历史手动选择”的契约。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：这次和共享链接恢复一致，前端不再基于“最近一次”做隐式跳转；最近记录只作为列表排序结果展示，不作为自动导航目标。

### 2026-05-09 结构任务运行中禁用规则检查

用户要求结构解析、AI 结构复核过程中，规则检查不可用。

已完成：

1. `useWorkflowController` 导出 `isParseTaskRunning` 与 `isStructureAiReviewTaskRunning`。
2. 顶部主流程规则入口在上述任务运行中禁用，并使用 title 提示原因。
3. `RulesPage` 接收 `runDisabledReason`，规则检查按钮禁用时展示明确提示。
4. `workflow-ui-smoke` 固定结构解析/AI 复核期间规则检查不可用的契约。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：规则检查依赖稳定的 content-map/chapter-map 和结构 gate。解析或结构 AI 复核尚未完成时，前端应让主流程停在结构阶段，而不是把冲突留给后端任务阻断。

### 2026-05-09 采用 AI 结果统一走后端合并

用户指出批量结构 AI 复核发现问题后，采用 AI 结果应走 AI 合并流程，并与单条采用行为保持一致。

已完成：

1. `saveStructureReviewDecision(... applyAiSuggestion=true)` 直接调用 `applyStructureAiReview(item)`。
2. 移除采用 AI 时的前端本地结构预览写入和结构确认提交分支。
3. 结构复核弹窗文案改为“后端合并并刷新结构”。
4. `workflow-ui-smoke` 固定采用 AI 结果必须走 `/structure/ai-review/apply` 的契约。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：前端不应自己解释批量或单条 AI suggestion 的合并语义；采用动作应交给后端 engine flow，前端只负责刷新结构、报告和任务链状态。

### 2026-05-09 结构阻断任务提供重试小图标

用户要求规则页右侧任务窗体在最近任务 `run_structure_ai_review_batch` 阻断时，可以用一个小图标再次跑一遍上次结构 AI 批量复核。

已完成：

1. `TaskStatusPanel` 新增 `onRetryStructureAiReview` 与 `retryStructureAiReviewDisabled`。
2. 最近任务为 `run_structure_ai_review_batch` / `run_structure_ai_review`、task completed 且业务状态包含 blocked，或 task failed 时，在任务名称后常驻显示圆形重试图标。
3. 点击小图标调用 `/api/sessions/{session_id}/structure/ai-review/retry`，并把返回 task 交给既有 `rememberTask()` 轮询。
4. 有活跃任务或正在结构复核时禁用重试，避免重复提交。
5. `workflow-ui-smoke` 固定按钮、接口和样式契约。

验证：

```bash
npm run smoke:workflow
npm run build
```

二次分析：重试入口放在全局任务状态条，而不是规则报告列表里，能更贴近“最近任务失败/阻断后重跑”的用户心智；按钮贴近任务名称，用户能立即看到它属于哪一个任务。前端不解释结构复核内容，只提交后端 retry task 并继续展示任务状态。

补充调整：用户要求重试放在最近任务名称后面，并且任务失败时也要出现。`TaskStatusPanel` 已改为 `taskTitleLine` 内联按钮，`isRetryableStructureAiReviewTask()` 同时覆盖 `failed` 与 blocked completed 状态；按钮常驻显示，只在当前存在活跃任务时隐藏。

形态优化：用户反馈 `↻` 文字符号不好看，本轮改为内联 SVG 刷新图标，24px 圆形底、轻边框、hover 阴影和 focus-visible 焦点态，保持工具按钮形态而不增加文字噪声。

补充样式：重试按钮常态取消边框和背景，改为透明工具图标；hover 仅显示浅色圆形反馈，降低任务标题旁的视觉重量。

### 2026-05-09 结构复核重试保持当前 session

用户反馈点击 `run_structure_ai_review_batch` 重试后，看起来会导致 session 发生变化，并让阶段倒退到论文上传。

已完成：

1. `TaskStatusPanel` 点击重试时不再只依赖当前 React `session` 状态，而是优先读取最近任务的 `context.session_id`，其次读取 task result 的 `session_id`。
2. `retryStructureAiReview(sessionId)` 接收显式 session id，确保重试的是最近任务所属 session。
3. URL/cache 同步增加保护：当 `session` 状态短暂为空但 `lastTask.context.session_id` 仍存在时，继续把该 session 写入共享链接，不把 `session_id/stage` 擦掉。
4. `workflow-ui-smoke` 增加静态契约，固定 `taskSessionId(currentTask)`、`taskContextSessionId(lastTask)` 和 `/structure/ai-review/retry`。

验证：

```bash
npm run smoke:workflow
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：任务重试是围绕最近任务的操作，目标 session 应来自任务自身上下文，而不是页面当前状态的瞬时值。URL 同步也不能在 task-only 过渡状态下清掉 session，否则刷新或轮询期间会回到上传页。

### 2026-05-09 AI/人工确认展示中英文摘要判定证据

用户反馈右侧 `AI/人工确认` 中 `中英文摘要内容不一致` 仍缺少证据，只显示英文摘要片段和“AI 判定存在不一致”。本轮前端配合 engine 新增的 `ai_review_evidence`：

1. `RuleIssue` 增加 `ai_review_evidence` 类型与归一化。
2. `RuleReportDrilldown` 在问题条目内渲染 `AI 判定证据`。
3. 展示 provider、置信度、AI 返回的问题列表和总 reason。
4. 对旧 session 做兼容：若后端报告尚未带 `ai_review_evidence`，前端只从 `raw.ai_review.results[].parsed_json` 提取已存在证据，不重新判定。
5. 关键词覆盖继续使用 `coverage_evidence`；中英文摘要一致性使用 `ai_review_evidence`，避免证据语义混杂。
6. `workflow-ui-smoke` 增加展示契约断言。

验证：

```bash
npm run smoke:workflow
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：前端不重新判定摘要是否一致，只把后端 issue view 提供的 AI 判定证据完整露出。这样用户能看到具体缺口，例如技术路线、系统功能、研究目标、英文关键词缺失，而不是只看到“内容不一致”的结论。

### 2026-05-09 主流程阶段按 session 与报告顺序启用

用户要求：论文上传后，只有点击“新建检查报告”或点击历史检查报告进入 session，才能使用规则检查报告；主流程三阶段必须有次序，只有结构复核没问题并完成规则检查，或已经存在检查报告后，才能启用“修复论文”。

已完成：

1. 顶部主流程 `rules` 阶段改为只在存在 `session` 时启用；上传文件本身不再让规则页可用。
2. `fixes` 阶段增加顺序门禁：必须存在 session、没有解析/结构 AI 复核任务运行、存在有效规则报告、且规则报告中没有“结构阻断”。
3. 直接通过 URL 访问不可用主流程阶段时，前端会回退到当前可用阶段：有 session 回到 `rules`，没有 session 回到 `upload`。
4. `FixesPage.canGenerate` 复用同一门禁，避免页面按钮绕过主流程顺序。
5. `workflow-ui-smoke` 增加静态契约，固定 `hasUsableRuleReport()`、`hasStructureBlockers()` 和不可用阶段回退逻辑。

验证：

```bash
npm run smoke:workflow
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：上传页是论文记录入口，不等于检查报告入口；规则检查报告以 session 为边界。修复论文依赖稳定的结构 gate 和规则报告基线，否则会在缺少源报告或结构仍阻断时生成错误的修复状态。

补充修复：用户检查 session `21a4272b-2110-474c-b545-51d1f3e7d753` 时发现“修复论文”仍为灰色。排查发现该 session 的规则报告已有 `reports.length=1`、结构阻断为 0，但合并 batch 的 `status` 为空；前端此前把空 `batch.status` 误判为无效报告。`hasUsableRuleReport()` 已改为只排除明确的 `missing_format_check_batch` 或结构阻断 batch，存在 `reports` 或 `issue_view` 时即可启用修复论文。

### 2026-05-09 生成稿对比展示 AI 规则证据

用户反馈“对比的结果中，AI 规则的部分也丢失了”。后端对比报告现在会在 `resolved/unresolved/new` 规则项中保留 `ai_review` 与 `ai_keyword_coverage` 等证据，本轮前端同步展示：

1. `GeneratedVerificationRow` 增加 `aiEvidence` 字段。
2. `buildIssueDescription()` 把 AI 复核 provider、AI 未覆盖关键词、AI 结论拼入规则说明。
3. `generation-lib-smoke` 增加 AI 辅助摘要关键词对比样例，固定 `AI复核：deepseek-api`、`AI未覆盖关键词` 和 `AI结论` 的展示契约。

验证：

```bash
npm run smoke:generation
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：前端仍然只展示后端对比报告，不重新判定 AI 规则；AI 证据来自 engine 产物，避免 Web 层重新解释模型输出。

### 2026-05-09 AI 覆盖证据默认折叠

用户要求问题列表中 `AI/人工确认` 子列表的 `AI 覆盖证据` 默认折叠，避免右侧问题列表被长证据挤满。

已完成：

1. `RuleReportDrilldown` 将 `KeywordCoverageEvidence` 从普通内容块改为默认关闭的 `details`。
2. 折叠标题保留 provider、已覆盖数量和缺少覆盖数量，展开后才显示逐条证据。
3. 证据展开点击不触发问题卡片选择，减少右侧列表内的误操作。
4. `workflow-ui-smoke` 增加静态契约，固定 `AI 覆盖证据` 默认不带 `open`。

验证：

```bash
npm run smoke:workflow
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：AI 覆盖证据属于判定依据，不是问题列表的首屏摘要。默认折叠后，`AI/人工确认` 列表保留标题、位置、期望、当前值和摘要片段，详细证据仍可按需展开查看。

### 2026-05-09 单项复核取消需修改入口

用户要求单项复核弹窗取消 `标记为需修改` 按钮。

已完成：

1. `StructureReviewPage` 移除 footer 中的 `标记为需修改` 操作。
2. 同步删除该按钮专用的 `revisionNotes` 文案。
3. 保留 `采用AI结果` 与 `忽略并保留原解析` 两个主动作，后端 `needs_revision` 决策模型不变，用于兼容历史数据和其它确认流程。
4. `workflow-ui-smoke` 改为断言单项复核页面不再包含 `标记为需修改`。

验证：

```bash
npm run smoke:workflow
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：单项 AI 复核当前主流程只需要“采用 AI 切分结果”或“保留原解析”。`标记为需修改` 会把用户带到一个没有后续自动闭环的分支，取消后流程边界更清晰。

### 2026-05-10 规则页展示规则结构来源

为配合新解析结构进入规则分析流程，规则页新增一行轻量诊断提示，用于展示当前规则报告使用的结构上下文来源。

已完成：

1. 从 `report.batch.structure_context_counts` 读取结构来源计数。
2. 将 engine 语义值映射为简洁中文：`已确认结构树`、`解析结构树`、`兼容 content-map / chapter-map`。
3. 提示放在规则库加载信息之后，不进入问题列表，不增加右侧窗体冗余。

验证：

```bash
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：前端不解释树结构、不比较结构差异，只把 engine/后端已经确认的来源摘要展示出来。这样主流程仍然简洁，但调试 AI 规则是否消费 confirmed structure tree 时有明确证据。

## 2026-05-10 Web UI 产品化执行记录

### 交付原则（保持简洁）

1. 主流程只保留：上传论文、结构确认、规则检查报告、修复论文、查看对比报告、下载论文。
2. React + Vite 仅做编排与展示，不承担解析语义或修复逻辑。
3. 用户主动标记、规则库编辑、AI修复治理作为辅助工作区。

### 本轮执行（按三大主线同步可视化）

- 在文档层补充三点与后端编排映射：
  - 结构确认入口：结构树/内容定位为阅读和确认面，不直接改 DOCX。
  - 规则报告入口：结构阻断、问题定位、AI 证据为只读展示。
  - 修复交接入口：在线预览与下载依赖会话内状态和任务结果。
- 约定移动端与桌面保持“主流程可见按钮最少化 + 辅助区折叠化”。

### 本轮验证

- 已执行：`backend/scripts/setup_backend.sh --check`
- 结果：检查脚本通过，说明 API 契约链路可继续用于前端消费。

### 下轮建议

- 若继续推进 UI 代码改动，优先检查任务交接与“可用阶段门禁”字段：
  - `hasUsableRuleReport()` / `hasStructureBlockers()` / `stage` 恢复。
  - 避免新增规则解释逻辑，保持页面对引擎事实的弱耦合。

## 2026-05-10 结构复核结构树差异可视化（单项复核）

### 本轮执行

1. 单项结构复核页补充“结构树对比”区块，展示：
- `compare_mode`
- `status`
- `same/changed/local_segment_count/ai_segment_count`
- 前 3 条差异 `diff`
2. `hasActionableSuggestion` 引入 `structure_tree_compare.status === changed`，避免建议为空但存在真实结构差异时误判不可操作。
3. 指标面板新增“结构对比”项，帮助用户判断“AI 与当前结构是否一致”。

### 结果复盘

- 对于用户来说，结构复核“结果调整”入口从纯 JSON 降为结构化差异展示。
- 后续建议：补齐 `structure_compare` 的前端自动化冒烟断言（对比摘要和前3差异）。

## 2026-05-10 结构复核决策联动规则阻断提示

### 本轮执行

1. 前端 `StructureReviewPage.tsx` 修复结构树对比区块 JSX 绑定问题，补齐 `deriveStructureCompareAction`，并将 `同` 类别字段统一为 `同步段`。
2. 结构复核 `same/changed/blocked` 三态对应的建议动作与状态文案可见化，提升单条复核到规则问题处理的理解成本。
3. 规则问题页 `RuleReportDrilldown.tsx` 保持 `structure_review_hint` 展示区域，配合后端入参直接给出“先处理该结构对比再继续规则链路”的操作建议。

### 验证

```bash
npm run build
npm run smoke:workflow
backend/scripts/setup_backend.sh --check
```

### 二次分析

结构复核仍不引入新的规则修复判断。前端只做高可读的“下一步建议”，实际采用/忽略仍回到后端合并接口，保证 Web 语义不越权。

## 2026-05-10 结构对比 changed 二次归类

### 本轮执行

1. 从 `structure_review_adjustment` 提取 `compare_change_profile`，在规则问题页结构阻断元信息中展示：
   - `diff_type_counts`（如 `field_changed`、`split_changed`、`extra_from_ai`、`missing_from_ai`）
   - `changed_field_counts`（如 `role`、`owner`、`numbering_raw`）
   - `dominant_field`
2. `structure_review_hint` 文案加入差异聚类摘要，降低“changed 结果过于笼统”的人工解释成本。
3. 变更字段聚合后续只用于展示，不改变后端业务判定。

### 本轮验证

```bash
npm run smoke:workflow
backend/scripts/setup_backend.sh --check
```

### 下一步策略

对你这个 session 的离线重判定结果，建议先对 29 条 `changed` 按上述聚类做批处理：先处理 `changed_field_counts.role/owner`，再处理 `split_changed`/`extra_from_ai`，最后复核低频字段与空洞块位。

## 2026-05-10 Web 化执行记录：React + Vite 前端编排边界（v2）

本轮目标：`paper/frontend` 只做上传/展示/确认/审批编排，业务语义全部来自 `paper/backend` 与 `paper-formater`。

### 三大主线页面化落点（简洁主流程）

1. 结构确认
- 入口：规则检查前的结构可信度视图。
- 前端行为：只读展示结构树和内容定位，提交“用户决策”后触发后端结构确认。
- 不做：不在前端解析 Word、拼接证据、执行修复。

2. 规则检查
- 入口：`RulesPage`。
- 前端行为：显示结构上下文来源、问题列表、定位锚点、AI 证据；点击问题只做滚动/展开。
- 不做：不解释规则含义，不计算 rule pass/fail。

3. 修复、预览、下载
- 入口：`FixesPage`。
- 前端行为：按任务状态自动推进、展示预览差异与对比结果、提供下载。
- 不做：不直接编辑 DOCX，不决定修复 DSL 执行。

### AI 与人工边界（实现约束）
- AI 用途：解析理解、结构对比、内容修复建议与证据补充。
- 规则修复策略：AI 助力建议必须经过用户确认轨道后进入修复队列。
- 纯文档修复方案执行器仍在 engine，前端仅展示 `approval_policy/post_checks` 结果。

### 本轮文档动作
- 已将“三大主线 + 自动流转边界”补充到 README，作为 UI 交接语义来源。
- 本轮不新增前端业务推断；仅将页面状态与后端 contract 对齐。

### 2026-05-10 验证
- 执行命令：
  - `cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check`
- 预期：`backend setup ok` 与 `engine contract ok`
- 结果：待执行后回填

### 下轮建议
- 在 `work flow` 文档中补齐：用户标记→草案候选→草案合并的显示态序列。
- 在辅助功能区保留“AI 审计/规则库/主动标记”按钮，不加入主流程。

## 2026-05-12 Web 化执行记录：chaptermap 先行复核前端接入

本轮目标：把结构页改成两段式流程，先复核整体章节骨架（chaptermap），再进入细粒度 structure 复核，并保证 rules 页只能在最终结构确认后启用。

### 本轮执行

1. 主流程阶段
- `frontend/src/app/App.tsx` 将 `structure` 恢复为显式主阶段。
- `rules` 页启用条件改为：session 存在、解析任务不在运行、结构 AI 任务不在运行，且最终 structure gate 已 `ready/applied` 或已有历史规则报告。
- URL 与恢复逻辑不再把 `stage=structure` 强制折返成 `rules`。

2. 结构页两段式展示
- `frontend/src/pages/StructurePage.tsx` 在 `chapter_structure_phase.stage=chaptermap_review` 时：
  - 只展示 chaptermap 级树
  - 问题列表来自 `chapter_structure_phase.gate.issues`
  - 文案明确提示先完成整体章节结构复核
- 在 `chapter_structure_phase.stage=detailed_structure_review` 时：
  - 恢复完整 structure tree 与细粒度复核流

3. 前端数据接线
- `frontend/src/types/workflow.ts` 新增：
  - `structure_ai_review_gate`
  - `chapter_structure_phase`
  - `engine_contract.chapter_structure_ai`
- `frontend/src/lib/structure.ts` 增加：
  - `buildChapterMapReviewTree()`
  - `extractChapterStructureGateItems()`
  用于把 chaptermap gate 转成与既有结构复核 UI 兼容的树和问题项。

4. 自动流转调整
- `frontend/src/app/useWorkflowController.ts`
  - 解析完成后默认进入 `structure`
  - 批量结构 AI 复核后仍停留在 `structure`
  - “采用 AI 结构”后只刷新结构页，不再自动进入 rules
  - 只有最终 `applyStructureConfirmation()` 成功后，才自动提交规则检查并切到 `rules`

### 结果分析

前端现在和新的后端 gate 一致：
1. 上传后先做整体章节结构复核；
2. chaptermap 通过后再看正文结构；
3. 细粒度 structure 最终确认后才开放规则检查。

这比旧版“结构页与规则页混用同一门槛”清楚很多，也更符合用户对主流程原子性的要求。

### 本轮验证

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
node test/workflow-ui-smoke.mjs

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 chapter gate 直接显示结构 diff

结构解析页原先在 `chapter_structure_phase.ready = false` 时，会退回成一层 `chaptermap 结构复核` 说明面板。这样即使后端已经返回了 chapter navigation review 的：

- `structure_tree_compare`
- `shared_source_content`
- `before/after.structure_tree`

右侧窗口仍只会重复强调 `chaptermap`，而不是直接展示 `regex/navigation baseline vs AI subtree` 的对比。

本轮调整：

1. `frontend/src/lib/structure.ts`
   - `extractChapterStructureGateItems()` 保留 `chaptermap_v2` 来源，不再把它压回 legacy `chapter_map`。

2. `frontend/src/pages/StructurePage.tsx`
   - 新增 `buildChapterGateAiReviews()`，直接从 gate issue 的 `raw.suggestion` 合成可用的 tree-first review payload。
   - `chapterGateReady = false` 时，也复用同一套 `structureDiffWorkspace`。
   - 左栏改成 `chaptermap 差异列表`，右栏改成 `chaptermap 差异对比`，直接显示共享正文、旧树和 AI 树，而不是再次退回说明面板。

3. `frontend/test/workflow-ui-smoke.mjs`
   - smoke 断言同步更新为新的 chapter gate 文案。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 结构页前端清理为 tree-first

继续收前端结构页，不再兼容旧的 `content-map / chapter-map` 结构派生逻辑，统一改成只消费后端返回的 `paper_structure_tree` 和 review items：

1. `src/lib/structure.ts`
   - `buildPaperStructureTree()` 只从 `structure.structure_tree` 构建树，不再从 `content_map + chapter_map` 补树。
   - `extractStructureReviewItems()` 只读取后端 `structure_confirmation.review_items`。
   - `allStructureConfirmableItems()` 直接基于 review items 去重，不再把整棵树自动转成“可确认项”。
   - 删除旧的前端 apply/range mutate/proposed-segment helper，避免继续维护过时的本地结构修补逻辑。

2. `src/pages/StructurePage.tsx`
   - 顶部指标改成基于 `paper_structure_tree` 派生，不再读取 `content_map.summary / chapter_map.summary`。
   - chapter gate 和 detailed structure 两条分支继续共用同一套 diff 工作区，页面只围绕 tree-first compare 渲染。

3. `src/types/workflow.ts`
   - `PaperStructureNode.source` 收紧为 `paper_structure_tree`，避免继续暗示前端会从 legacy chapter map 造树。

4. `test/workflow-ui-smoke.mjs`
   - 更新 smoke 断言，保护新的 tree-first 前端契约，并移除对旧 `chapter_map` 范围修补 helper 的依赖。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 结构差异对比改成双栏 diff 工作区

继续收结构解析页的差异对比 UI，把右侧详情区改成更接近 git diff 的双栏工作区：

1. `src/pages/StructurePage.tsx`
   - 去掉原来“基线摘要卡 + 多层信息卡”的堆叠结构。
   - 改成：
     - 一条简短的对比头部
     - 一条共享正文基线条带
     - 左右两栏平铺的 `当前结构 / AI 结构`
   - 保留 `source_scope_mismatch` 提示，但不再让它打断整体对比布局。

2. `src/styles.css`
   - 新增 `structureGitDiff`、`structureGitPane`、`structureDiffSourceStrip` 等样式。
   - 双栏 pane 改成统一边框和分栏线，使用更接近 diff 查看器的紧凑排版。
   - 结构树行改成更像 diff 行的等宽字体、整行分隔，而不是零散的卡片块。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 结构页去掉全文，只保留相关目录结构

继续按结构复核工作台的方向收页面，不再在结构页展示整篇论文正文，只保留和当前差异有关的目录结构：

1. `src/pages/StructurePage.tsx`
   - 移除底部 `PaperMarkdownPreview` 整篇论文预览。
   - 改成 `相关目录结构` 面板，只保留当前差异涉及的 chapter / section / subsection。
   - 目录树依据当前差异块范围从 `paper_structure_tree` 过滤得到，不再把无关章节带入页面。

2. `test/workflow-ui-smoke.mjs`
   - smoke 断言同步改成新的结构页语义：
     - 期待 `相关目录结构`
     - 不再期待 `论文全文`

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 结构页取消 chaptermap/结构差异标题口径

继续把结构页文案收轻，去掉 `chaptermap 差异列表`、`结构差异对比` 这类偏实现细节的标题：

1. `src/pages/StructurePage.tsx`
   - 左栏统一改成 `复核项`
   - 右栏统一改成 `对比视图`
   - 保留阶段说明文案，但不再把页面主标题做成 `chaptermap`/`structure` 两套切换口径

2. `test/workflow-ui-smoke.mjs`
   - smoke 断言同步更新为新的通用标题

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 结构页改成正文对比模式

继续收结构解析页，取消空的复核项/结构目录工作区，只保留和当前差异直接相关的正文内容：

1. `src/pages/StructurePage.tsx`
   - 没有差异时不再渲染空的复核工作区。
   - 右侧对比改成 `当前正文 / AI 正文基线` 两栏，不再显示结构树和目录导航。
   - 去掉此前为了相关目录结构保留的 node/block 聚焦逻辑和辅助 helper。

2. `test/workflow-ui-smoke.mjs`
   - smoke 断言同步切到新的正文对比语义：
     - 期待 `当前正文`
     - 期待 `AI 正文基线`
     - 不再期待 `相关目录结构`

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

### 后续关注

- `paper_structure_tree` 已经带上 placement 视图，但前端结构页还没有把 `content_sequence/text_projection` 作为可视证据展开；如果后续要做模板填充链路联调，这里可以再补一层只读展示。

## 2026-05-13 结构页章节导航 diff 展示修复

这轮聚焦结构页右侧工作区在 chapter navigation review tree-first 之后的适配问题：

1. `frontend/src/pages/StructurePage.tsx`
   - 右侧“复核前结构子树”现在优先读取 `task.current_navigation_subtree`，兼容旧的 `current_structure_subtree`。
   - 局部原文上下文现在在缺少 `evidence_packet.content_segments` 时，回退读取 chapter review task 的 `source_paragraphs`。
   - diff 渲染从旧的 segment signature 扩展到 chapter navigation diff，支持 `field_changed` / `child_count_changed` 这类 `before/after` 标量展示。
   - 当结构确认记录已经生成时，顶部动作改为明确提示“确认记录已生成”，并把“确认后进入规则检查”提升为下一步动作，避免用户误以为页面卡住。

2. 现象分析
   - 当前 session `02fdae6e-f395-4044-9218-f13527db49dd` 的 chapter AI review 并不是“没有结果”，而是 46 条里只有 1 条 `structure_tree_compare.status=changed`，其余均为 `same`。
   - 旧前端把 `same` 条目过滤后，只剩 navigation diff；但该 diff 的 `before/after` 不再是旧 segment 数组，于是右侧看起来像“没有可展示 diff”。
   - 同时该 session 已存在 `structure-confirmation` gate ready，因此“一键确认结构”灰掉是状态进入下一步后的表现；页面现在会明确把“应用确认”展示为当前动作。

### 本轮验证

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-13 结构复核弹窗导航 diff 展示修复

这轮继续收结构页右侧/弹窗在 chapter navigation review tree-first 之后的展示问题：

1. `frontend/src/pages/StructureReviewPage.tsx`
   - `chapter_navigation_review` 不再复用“正文切分前后对比”视图，而是改成：
     - 局部原文证据
     - 复核前导航子树
     - AI 候选导航子树
   - 这样可以明确表达：导航复核对比的是**同一段局部证据下的两种结构方案**，不是两份不同正文。
   - diff 卡片新增导航 diff 摘要，支持 `child_count_changed` / `field_changed` 等 tree diff。

2. `frontend/src/types/workflow.ts`
   - 补充 `suggestion.review_kind` 与 `suggestion.navigation_changes`，让 tree-first 结构复核结果能被前端显式建模，而不是落到 `Record<string, unknown>` 的隐式兼容里。

3. 现象分析
   - 当前 session `02fdae6e-f395-4044-9218-f13527db49dd` 的 46 条 chapter AI review 里，只有 1 条 `structure_tree_compare.status=changed`，其余都是 `same`。
   - 原来弹窗仍把这类导航复核当作正文切分复核来画，于是会出现“前后正文不一致”的误导；本质上不是正文 diff 算法比较错对象，而是 UI 把 tree diff 误渲染成了内容 diff。

### 本轮验证

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```
## 2026-05-13 章节导航 diff 改用 compare 自带的 shared source / before / after

这轮前端跟进 `paper-formater` 新的章节导航 compare 产物，避免右侧窗体继续从 task/suggestion 两边各拼一半 old/new：

1. `StructureReviewPage.tsx`
   - `NavigationReviewPreview` 优先读取：
     - `structure_tree_compare.shared_source_content`
     - `structure_tree_compare.before`
     - `structure_tree_compare.after`
   - 共享正文存在时，左栏直接展示 compare 自带的 shared source，而不是回退 task 局部段落。
   - old/new 树存在时，直接渲染 compare 的 `before/after.structure_tree`，避免和 task / suggestion 的独立字段漂移。
   - 当 compare 返回 `source_scope_mismatch` 时，顶部提示明确改成“正文范围不一致，本次不应视为正常 diff”。

2. diff 摘要
   - `StructureDiffCard` 新增对 `source_scope_mismatch` 的说明文案。
   - diff 标题和摘要会显式显示：
     - shared source block range
     - current tree block range
     - ai tree block range

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 结构差异页收成双栏对比

1. `StructurePage.tsx`
   - 结构差异详情区改成更接近 git diff 的工作区：
     - 顶部一行基线信息
     - 一块“对比基线”正文
     - 左栏“当前结构”
     - 右栏“AI 结构”
   - 删除右侧工作区里的 hero 摘要卡、差异结论卡和多余操作堆叠。
   - 当 compare 为 `source_scope_mismatch` 时，只显示范围告警和左右覆盖范围，不再把它伪装成普通结构 diff。

2. `StructureReviewPage.tsx`
   - 章节导航复核弹窗同步改成：
     - 基线说明
     - 对比基线
     - 左右两栏结构对比
   - 右侧弹窗不再混入“结构树对比建议 / 差异摘要卡”这类额外 UI。

3. `styles.css`
   - 新增：
     - `structureDiffHeaderActions`
     - `structureCompareBaseline`
     - `structureCompareWarning`
     - `structureCompareGridTwoPane`
     - `reviewCompareStackTwoPane`
   - 让结构差异展示稳定保持双栏布局。

4. `workflow-ui-smoke.mjs`
   - 更新新的 compare 基线和双栏文案断言。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-13 结构差异列表区分 source scope mismatch

继续把结构页主列表也对齐到新的章节导航 compare 语义：

1. `StructurePage.tsx`
   - 结构差异卡片优先消费 `compare.shared_source_content` 作为正文预览。
   - 主列表和详情区的 old/new 子树优先消费 `compare.before/after.structure_tree`，不再回退到 task/suggestion 的零散字段拼接。
   - `compare_status=source_scope_mismatch` 会单独显示为“范围不一致”，不再与正常 `changed` 混成一类。

2. 差异摘要
   - 列表摘要文案改成“先修正复核范围，再决定是否采用”。
   - 详情里的 diff 卡片会直接展示：
     - shared source range
     - current tree range
     - ai tree range

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 简化结构差异窗口，突出对比本体

继续收结构解析页右侧窗口，把视觉重心从调试卡片改到“共享正文 / 旧结构 / 新结构 / 差异结论”：

1. `StructurePage.tsx`
   - 详情区标题改成“结构差异对比”。
   - 移除两张 SummaryCard 作为主视觉，改成一个紧凑的 hero 区，只保留：
     - 当前对象
     - 对比状态
     - 差异数量
     - 变动块
     - 当前决策
   - 把详情主体重排成：
     - 共享正文
     - 复核前结构
     - AI 候选结构
     - 差异结论
   - “转为主动标记 / 标记待回退” 收进“更多操作”，降低对主对比视图的干扰。

2. `styles.css`
   - 新增 `structureCompareHero`、`structureCompareGrid`、`structureMoreActions` 等样式。
   - 让右侧详情区更像一个对比工作区，而不是信息杂糅的调试面板。

3. `workflow-ui-smoke.mjs`
   - 同步更新 `source_scope_mismatch` 相关文案断言。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```


## 2026-05-14 结构复核详情改成上下双表格 diff

继续简化结构复核详情页的默认视图，只保留两张上下平铺的正文对比表格：

1. `StructureReviewPage.tsx`
   - 详情主区统一改成 `AI diff 详情`。
   - 默认不再展示多张结构摘要卡、导航树卡和三栏内容卡。
   - 内容复核与 chapter navigation 复核都改成同一套正文 diff 视图。

2. `StructureContentPreview.tsx`
   - 新增 `StackedStructureDiffPreview`。
   - 以“当前正文 / AI 结果(或 AI 基线)”两张表格上下展示正文内容。
   - 对同一位置发生变化的文本做轻量高亮。

3. `styles.css`
   - 新增上下双表格和变更高亮样式。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 缺少 backend stage state 时仍稳定停留在修复工作区

继续收口主流程阶段 fallback，处理“论文已经生成，但页面被旧的 `stage=rules` 和本地启发式卡回规则页”的恢复问题：

1. `/frontend/src/app/App.tsx`
   - 新增 `hasFixesWorkspace(...)`，把这些恢复态事实统一视为已经进入修复/生成工作区：
     - `fixQueue`
     - `fixPreview`
     - `generated`
     - `preview`
     - `repairRerun`
     - `session.generation`
     - `session.validation`
     - `session.generated_rule_comparison`
   - `fixes` 阶段本地准入不再强依赖已加载的规则报告；只要存在上述修复/生成产物且没有结构阻断，就允许进入。
   - `rules` 阶段在检测到 `fixes` 已可停留时主动让位，避免 session 已经完成生成/对比却继续停在规则页。
   - `fallbackMainStage(...)` 现在优先回到 `fixes`，再回退到 `rules/structure`。

2. 结果
   - 即使运行中的 backend 还没返回 `workflow_stage_state`，前端也能从 session 已恢复的 generation/comparison 事实里稳定判断“当前应停在修复论文工作区”。
   - 修复了已生成论文后又自动退回规则检查页，并导致“修复论文”按钮禁用的恢复路径。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 controller 在缺少 backend stage contract 时合成本地 workflow stage

继续把前端阶段治理从零散 if/强制跳转收成一条更统一的主线：

1. `/frontend/src/app/useWorkflowController.ts`
   - 新增 `synthesizeMainWorkflowStageState(...)`。
   - 当 `session.workflow_stage_state` 和 `structure.workflow_stage_state` 都缺失时，controller 会基于本地已恢复的事实合成一份保守的 stage state：
     - `ruleReport`
     - `fixQueue`
     - `fixPreview`
     - `generated`
     - `preview`
     - `repairRerun`
     - `session.generation`
     - `session.validation`
     - `session.generated_rule_comparison`
     - 各类运行中 task 状态
   - 推荐阶段同步 effect 不再直接依赖 raw backend payload，而是统一依赖 `workflowStageState`。

2. `/frontend/src/app/App.tsx`
   - `backendStageState(...)` 改成优先消费 `workflow.workflowStageState`。
   - 这样即使线上 backend 还没把 `workflow_stage_state` 带回来，`App` 的主阶段可进入/可停留/回退逻辑也能复用同一份合成状态。

3. 结果
   - “规则检查 -> 修复论文 -> 生成/对比” 这条链在 session 恢复后更稳定。
   - 前端不再只靠 URL 的 `stage=rules` 或局部 task 回调来决定当前阶段，而是开始统一走一份 stage state。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 任务完成回调不再抢阶段

继续减少 `useWorkflowController.ts` 里“任务一完成就直接改阶段”的旧逻辑，让阶段主要由 `workflowStageState` 决定：

1. `/frontend/src/app/useWorkflowController.ts`
   - `generate_document`
   - `review_generated_document`
   - `validate_document`
   - `apply_preview_fixes_and_rerun`

   这些任务的 completed effect 现在只负责：
   - 刷新 `generated / repairRerun / preview`
   - 恢复 review task / comparison 等事实

   不再在任务完成回调里再次强制 `setWorkflowStage("fixes")`。

2. 结果
   - 任务完成后的数据恢复和阶段推进开始分离。
   - 避免刚恢复到某个完成态，又被旧的 completion effect 抢着改一次阶段，降低 `rules / fixes / structure` 之间来回抖动的概率。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 session 恢复兼容顶层 workflow_stage_state

继续补一层兼容，避免 backend 返回 shape 处于过渡态时，前端恢复流程丢掉 stage contract：

1. `/frontend/src/app/useWorkflowController.ts`
   - 新增 `mergeWorkflowStageStateIntoSession(...)`。
   - 当 `/api/sessions/{id}` 返回顶层 `workflow_stage_state`，但 `session.workflow_stage_state` 缺失时，恢复逻辑会自动把顶层 contract 合并回 session。
   - `loadSessionSummary()`、`restoreSession()` 和 `loadStructure()` 都补上了这层兼容。

2. `/frontend/src/types/workflow.ts`
   - `SessionRestorePayload` 增加可选 `workflow_stage_state` 顶层字段，和 backend contract 对齐。

3. 结果
   - backend 即使出现“顶层有 contract、session 里暂时没有”的过渡返回，前端仍能继续恢复统一的 `workflowStageState`。
   - 这让 session 恢复与结构页刷新对混合版本 backend 更稳。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-14 restore 只请求当前 workflow facts 对应的 surface

继续清理 session 恢复链，处理 `parse_failed` 会话在启动时盲目请求 `/structure`、`/fixes`、`/preview`，导致浏览器里刷一串 `409/404` 的问题：

1. `/frontend/src/app/useWorkflowController.ts`
   - 新增：
     - `shouldRestoreStructureSurface(...)`
     - `shouldRestoreRuleSurface(...)`
     - `shouldRestoreFixesSurface(...)`
     - `shouldRestorePreviewSurface(...)`
   - `restoreSession()` 和 `restoreCachedWorkflow()` 不再无条件恢复所有 surface，而是先看：
     - `workflow_stage_state.facts`
     - `workflow_stage_state.artifacts`
     - session 已恢复的 `parse / rules / generation / validation / generated_rule_comparison`

2. `/frontend/src/app/workflowSupport.ts`
   - `WorkflowCache.session` 改成允许完整 `SessionState`，避免缓存恢复路径把 session 误缩成精简 shape。

3. 结果
   - 对 `parse_failed` 这种只有 session summary、但没有结构树/预览产物的会话，前端恢复时不再去撞 `/structure` 和 `/preview`。
   - 浏览器 console 里那类可预期但无意义的 `409 Conflict` / `404 Not Found` 会明显减少。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
npm run smoke:workflow

cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

## 2026-05-15 Generated Structure Issue Mapping
1. `frontend/test/generation-lib-smoke.mjs` 现在固定两类高优先级结构问题的展示映射：`content_children_mismatch` 和 `caption_binding_mismatch`。
2. 生成页必须把它们渲染成具体结构问题行，带 `structureNodeId`、源/生成计数或绑定信息，而不是只显示泛化的“结构未对齐”。
3. 验证：`node test/generation-lib-smoke.mjs`、`node test/workflow-ui-smoke.mjs`。

## 2026-05-15 share link stage pin and fixes page stay-put
1. `src/app/useWorkflowController.ts`
   - 自动跟随后端 `recommended_stage` 的 effect 现在增加了 share-link stage pin：
     - 如果 URL 自带 `stage`
     - 且当前没有 task polling
     - 就不允许自动切主阶段
   - 同时，进入 `fixes` 后继续触发：
     - 自动规则交接生成
     - 生成论文
     - 验收生成稿
     - 应用预览后复跑
     这些动作时，统一记为手动停留在 `fixes`，不会因为后端把 session 判成 `generated_structure_mismatch` 而立刻回跳 `rules`。
2. `frontend/test/workflow-ui-smoke.mjs`
   - 固定了两条 contract：
     - `setWorkflowStage("fixes", { manual: true, sessionId: ... })`
     - `if (sharedWorkflow.stage && !isTaskPolling) return;`
3. 结果
   - 带 `stage` 的分享链接，在没有执行中任务刷新状态时，页面会稳定停留在链接指定页。
   - 生成链执行中仍允许自动推进；任务停下后不会被自动拉回规则页打断查看。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
node test/workflow-ui-smoke.mjs
npm run build
```

## 2026-05-18 generated review issue count alignment
1. `src/lib/generation.ts`
   - 生成后复核的 resolved/unresolved/new/source-unchecked 行，改为优先按真实 `failures` / `failure_details` 明细展开。
   - 不再把一条“规则组合聚合项”直接当成一条“问题行”，避免规则检查页按失败对象计数、生成后复核页按规则组合计数，导致数量不一致。
   - 展开严格依赖真实明细数组，不把只有聚合 `failure_count`、但没有逐条证据的项强行拆成多条，避免制造幽灵问题。
2. `test/generation-lib-smoke.mjs`
   - 固定多失败对象规则在生成后复核页必须拆成多行，例如英文摘要空行问题、续表题注问题。
3. 结果
   - 生成后“已自动解决 / 仍未解决 / 新增问题 / 源稿未检查”的数量口径，和规则检查页的失败对象口径对齐。

## 2026-05-21 工作流缓存瘦身

修复结构复核页打开大 session 时 localStorage 报错 `QuotaExceededError: paper-web-workflow-v1 exceeded the quota`。

处理结果：

1. `writeWorkflowCache()` 不再写入完整 `session`，尤其不持久化 `structure_ai_reviews`、gate issues 和 AI 原始 payload。
2. 缓存只保留恢复入口所需的 document/session/stage、workflow state 和关键 artifact path/status。
3. localStorage 写入超过阈值或触发 QuotaExceeded 时，自动降级为最小缓存；仍失败则清理缓存，不再让 React effect 崩溃。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run build
```

结果：TypeScript 和 Vite build 通过。

## 2026-05-21 结构复核确认流程简化

结构复核页不再把“生成接受记录”和“应用已接受项”暴露成两个主按钮。

处理结果：

1. 批量按钮只负责选择：`一键保留原结构` / `一键采用 AI 结构`。
2. 顶部主按钮统一为 `确认结构并进入规则检查`，内部顺序完成提交结构选择、应用确认结果和触发规则检查。
3. 不可采纳的 AI 结构候选会禁用单项 `采用 AI 结构`，并提示默认保留原结构。
4. 任务状态文案从内部 artifact 术语调整为用户语义，例如“确认结构选择”“进入规则检查”。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 和 TypeScript/Vite build 通过。

## 2026-05-21 生成后已解决问题去重

修复生成后复核页 `已自动解决` 列表中出现重复、且重复项显示 `未提供章节定位` 的问题。

处理结果：

1. `buildGeneratedVerificationRows()` 优先使用 `comparison.resolved_rules/unresolved_rules/new_failed_rules/source_unchecked_failed_rules`。
2. `repair_report.items` 只在没有 comparison、action queue 或结构对比行可展示时作为兜底来源。
3. 避免同一个已解决规则同时以“有定位 comparison 行”和“无定位 repair summary 行”展示两次。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run smoke:generation
npm run smoke:workflow
npm run build
```

结果：generation smoke、workflow smoke 和 TypeScript/Vite build 通过。

## 2026-05-21 报告页默认问题优先

规则检查报告页和修复论文页默认收起论文预览，优先展示问题列表，避免进入页面后先看到长篇论文正文。

处理结果：

1. 规则检查报告页 `RuleReportDrilldown` 的论文预览默认收起，不再只在移动端收起。
2. 修复论文页 `GeneratePage` 的生成后论文预览默认收起，嵌入/非嵌入场景保持一致。
3. 当修复论文页没有“未解决、新增与源稿未检查问题”时，默认展开 `已自动解决问题`，用于直接核对自动修复结果。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 和 TypeScript/Vite build 通过。

## 2026-05-22 已通过结构复核详情降级

修复通过 `review_id` 直接打开已通过的正文结构复核时，右侧弹窗误提示“缺少 tree-first 协议信息”的问题。

处理结果：

1. 前端统一识别 `no_change`、`keep_current` 或 `requires_user_confirmation=false` 的 AI 结构复核为已解决记录。
2. 已解决记录详情展示“结构一致：无需人工复核”和共享正文/复核结论，不再提示重新运行 AI 复核。
3. 详情页获取 AI 复核记录改用 `content:` 兼容 lookup，避免 unprefixed/prefixed review id 不一致时取不到记录。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run smoke:structure
npm run smoke:workflow
npm run build
```

结果：structure smoke、workflow smoke 和 TypeScript/Vite build 通过。

## 2026-05-22 修复生成后下载状态恢复

修复分享链接刷新进入 `fixes` 阶段时，最近任务显示“复核生成稿 / 生成稿引入新增格式问题”，但生成 DOCX 已存在、下载按钮仍被禁用的问题。

处理结果：

1. `GeneratedWorkflowPanel` 的下载链接启用条件统一使用 `downloadReady`，即 `preview.summary.download_ready || canDownload`，避免页面统计显示可下载但按钮仍 disabled。
2. `loadSessionSummary()` 刷新会话时同步调用 `generatedWorkflowFromSession()` 写回 `generated` 状态，保证 `session.generation / validation / generated_rule_comparison` 可恢复为生成后工作流状态。
3. 保持生成后存在新增规则问题时仍显示风险提示；新增问题不再等同于“不可下载”，下载入口只由 DOCX 产物是否存在决定。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run smoke:workflow
npm run smoke:generation
npm run build
```

结果：workflow smoke、generation smoke 和 TypeScript/Vite build 通过。

## 2026-05-27 前端主流程对齐（web 框架与引擎分离）

### 本轮目标

1. 主流程仅保留清晰链路：
   - 上传 Word（5173）
   - 结构解析展示与确认
   - 规则检查报告
   - 修复队列确认
   - 生成预览/下载
2. 不在前端做规则判断、修复执行和格式匹配。
3. 修复列表区分 `rule_fix` 与 `ai_fix`，均需用户确认。
4. 用户主动标记入口保留：提交 -> 草案 -> AI 方案 -> 审核 -> 落库候选。

### 设计约束

- 所有结果只消费后端摘要（issue_view、fix_plan、preview_diff、workflow_state）。
- 点击主流程时不展示冗余日志，只保留当前阶段与下一步动作。
- 对结构、规则、生成恢复状态：优先显示 `workflow_stage_state`。

### 本轮执行日志

- 2026-05-27
  - 文档侧补齐三主线职责与 AI/规则修复区分说明。
  - 结构页单条决策入口改为调用同一套 `saveStructureReviewDecision()`；采用 AI 结构建议后由后端应用结构、提交自动规则任务。
  - 前端记录 `auto_rules_task_id`，刷新结构和规则报告，并在结构 gate ready 后切换到规则检查报告页。

### 下一步（建议）

- 将本地历史与分享链接恢复后的 stage 表达统一到“主流程主阶段 + 辅助边界区”。
- 增补固定 smoke：`npm run smoke:workflow`、`npm run build`，并在该 README 追加对应通过日志。

### 2026-05-27 结果复盘

- 后端脚本复验：`cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check`
- 前端验证：
  - `npm run smoke:workflow`
  - `npm run build`
- 输出：workflow smoke 11 项通过；TypeScript/Vite build 通过；后端脚本通过，`engine contract: ok`。
- 结论：采用结构 AI 建议后的页面行为已与后端自动规则任务衔接，React 只追踪任务和切换主流程，不判断规则语义。

### 2026-05-27 单项结构复核按钮收敛

- 目标：`保留原结构`、`采用 AI 结构` 不再只写前端本地状态，单项操作也进入后端 apply 链路。
- 处理：移除前端本地-only 的 `updateStructureDecision()` 出口；结构页单项按钮统一调用 `saveStructureReviewDecision()`，后续阶段锁定后禁用再次操作。
- 验证：`npm run smoke:workflow`、`npm run build`。
- 结果：workflow smoke 11 项通过；TypeScript/Vite build 通过。

### 2026-05-27 人工整改降级为下载提示

- 目标：人工整改路径保留提示和回路入口，但不再禁用 DOCX 下载。
- 处理：下载按钮只跟随后端 `download_ready`；未解决/新增/源稿未检查规则项继续展示为提示，只有生成受阻和结构错位作为阻断风险文案。
- 验证：`npm run smoke:workflow`、`npm run build`。
- 结果：workflow smoke 11 项通过；TypeScript/Vite build 通过。

### 2026-05-28 生成稿自动修复队列可见性回归

- 目标：真实 fixes 链接中生成稿仍有公式题注编号问题，但人工整改计划为 clear；页面不能只看人工整改计划而隐藏生成稿复检问题。
- 处理：刷新 fixes 队列时同步后端返回的完整 session 到 `generated` 状态；生成稿问题列表继续消费 `remaining_action_queue`，自动修复项显示为“仍未解决 / 可自动修复”，不阻断下载但必须可见。
- 验证：`npm run smoke:generation`、`npm run build`。
- 结果：generation smoke 通过，新增覆盖 `formula_caption.numbering.chapter_sequence` + `manual_resolution_plan.clear` 的问题行；TypeScript/Vite build 通过。
