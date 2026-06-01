# paper web

## 定位

`web` 是论文格式化产品的前后端共享仓库。它不承载论文解析、格式规则或 DOCX 生成核心逻辑；这些能力由 sibling 仓库 `../paper-formater` 提供。

```text
web/
  backend/     FastAPI 编排层
  frontend/    React + Vite 交互层
```

## 仓库边界

1. `paper-formater`：独立 Python 包和 CLI，负责 DOCX 解析、规则检查、修复方案执行、模板生成和验收。
2. `web/backend`：负责上传、会话、任务、AI provider 配置、审批流、产物存储和 API。
3. `web/frontend`：负责结构解析审阅、规则报告、修复审批、预览和下载交互。

Web 不直接操作 OOXML，不硬编码格式规则，不绕过 `paper-formater` 的规则/修复 DSL。

修复方案的人工编辑入口是 `paper-formater/docs/fix-rule-definition.md`。后端后续如需支持在线编辑或导入修复方案，必须调用 `paper-formater` 的文档编译/校验能力，把 Markdown 编译成 JSON DSL 后再预览；FastAPI 路由和 React 组件都不得自行解释 Markdown 表格。

## 2026-06-01 content AI unavailable gate compatibility

真实结构复核样例 `84cae8f3-042b-47b7-a4ab-3e5269b7f4dc` 中，`3.2 模块硬件选型` 的内容结构复核没有可解析的 AI 结果，也没有可应用的 AI structure tree。该状态应作为 `ai_unavailable/inconclusive` 诊断保留，不能默认阻断流程；否则前端会展示一个无法“采用 AI 结构”的阻断项。

本轮 backend 合并章节复核与内容复核结果时，兼容旧 engine artifact：纯 `ai_unavailable` 内容 review 不再计入 gate issue，也不会因为历史 `summary.issue_count=1` 把结构 gate 重新置为 blocked。`suggest_change` 或带可确认结构差异的内容 review 仍保持阻断，语义仍由 `paper-formater` 产出，FastAPI 只做 gate 兼容与状态编排。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && python -m pytest backend/test/test_parse_progress_contract.py -k 'content_ai_unavailable_does_not_block_structure_gate or content_structure_ai_review_blocks_auto_rules'
```

## 2026-06-01 structure content AI review continuation

真实 session `96f0c1c8-3bce-43bf-a441-772a64316ec0` 暴露流程缺口：`run_structure_ai_review_batch` 在章节结构复核出现待确认项时会跳过章节内容结构复核；用户确认/应用章节结构后，后端旧逻辑直接提交 `run_rules`，导致 `chapter-content-ai-review.json` 和对应 AI 调用永远不生成。

处理：后端新增 `run_structure_content_ai_review_batch` 任务，作为章节结构 gate 清理后的自动下一步。`/structure-confirmations/apply` 在结构 ready 但尚未完成内容复核时，先提交内容结构 AI 复核；该复核 ready 后再自动进入规则检查。若历史 session 已经有 content review summary/path，则保持原有直接进规则行为。前端只补充任务标题展示，不解释内容结构语义。

后续补齐 Web 展示链路：前端现在读取结构应用结果里的 `auto_content_review_task_id`，把 `run_structure_content_ai_review_batch` 作为当前自动子任务追踪；该任务完成后再接住后端返回的 `auto_rules_task_id`。这样顶部任务时间线会稳定展示“AI 复核章节内容结构”，同时避免结构应用后由 React 抢跑 `runRules()`。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:/Volumes/Apple/code/tools/paper-formater/src python -m pytest backend/test/test_parse_progress_contract.py::BackendParseProgressContractTests::test_apply_structure_confirmation_runs_content_review_before_rules_when_gate_ready -q
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend python -m pytest backend/test/test_task_timeline_contract.py -q --tb=short
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
```

测试回归补充：任务 worker 扫描现在容忍测试/清理过程中的任务 JSON 消失竞态；相关 worker fixture 明确声明结构 gate ready 后再期望进入规则或生成阶段，避免绕过结构复核前置条件。

## 2026-06-01 unnumbered AI list item adoption boundary

本轮跟随 sibling engine 的 AI 结构复核策略调整：无可见列表序号的 AI `list_item` 不允许自动采用，但如果每个列表项仍对应独立自然段，会作为可人工确认的结构差异展示，用户可点击“采用 AI 结构”走结构确认 `/structure-confirmations` + `/structure-confirmations/apply`。AI 把同一自然段拆成多个列表项仍由 engine 标为硬拒绝，前端继续禁用采用。

Web 只读消费 `non_adopted_ai_structure_reasons`：`StructurePage` 的不可采用判定只拦截 `list_item_not_natural_paragraph` / `reject_ai_structure_keep_current`，不会把 `unnumbered_ai_list_item` 当成硬拒绝。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
```

## 2026-06-01 structure AI adoption convergence

真实 session `96f0c1c8-3bce-43bf-a441-772a64316ec0` 显示，单条“采用 AI 结构”连续提交 5 次 `/structure/ai-review/apply`，均被 engine 以 `hard_fact_role_violation:para-0007` 阻止；随后一键采用走结构确认链路并进入规则阶段。复核 confirmed tree 后确认旧路径还存在“gate 通过但标题编号未真正写入 confirmed tree”的风险。

处理：

1. 前端单条采用和一键采用统一走 backend 结构确认链路：提交带 `ai_review_suggestion` 的 decision，再调用 `/structure-confirmations/apply`，不再从人工按钮调用 `/structure/ai-review/apply`。
2. 前端增加 `structure.apply.sequence` 运行锁，结构应用、规则运行期间禁用单条/批量采用按钮，避免连点制造重复任务。
3. backend 只保留结构确认应用入口；`/structure/ai-review/apply` Web API 已删除，避免前端或外部调用绕回 engine direct candidate 全树应用语义。
4. engine direct candidate 应用能力仍留在 `paper-formater` 内部，不作为 Web 人工确认 API 暴露。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && python -m pytest -q backend/test/test_parse_progress_contract.py::BackendParseProgressContractTests::test_structure_application_success_rejects_gate_only_ready_payload backend/test/test_parse_progress_contract.py::BackendParseProgressContractTests::test_apply_structure_confirmation_runs_content_review_before_rules_when_gate_ready
cd /Volumes/Apple/code/tools/paper/frontend && npx tsc --noEmit --pretty false
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
```

## 2026-05-31 validated structure patch contract drift gate

本轮接入 sibling engine 新增的 `validated-structure-patches-contract`。`/api/engine-contract` 现在只读透传 `structure.paper_structure_tree.validated_structure_patches` 的 schema、action/policy/validator/role/caption/forbidden 字段计数、`body_list_marker` 与 `no_implicit_paragraph_split` 门禁、patch hash 和 checksum；FastAPI 不解析 `chapter-content-ai-review.json`、不解释 patch action，也不重建 AI 结构复核语义。

`backend/scripts/setup_backend.sh --check` 现在会运行 `compare-validated-structure-patches-contract`，并在调用 compare 前要求 `/api/engine-contract` 暴露 `structure.paper_structure_tree.validated_structure_patches.patch_contract_hash`。同轮把 engine-contract test 中内容结构 role 计数的硬编码断言改为对齐 engine summary，避免 Web 测试复制 semantic role 词表。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:/Volumes/Apple/code/tools/paper-formater/src python -m pytest backend/test/test_engine_contract.py backend/test/test_engine_contract_script.py -q
cd /Volumes/Apple/code/tools/paper && python -m py_compile backend/app/api/system.py backend/scripts/verify_engine_contract.py backend/test/test_engine_contract.py backend/test/test_engine_contract_script.py
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:/Volumes/Apple/code/tools/paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-31 generated comparison stage recovery

真实链接 `67f8a2d52c62ae41 / 1563834a-5abe-46f8-bafe-00525c568077` 的最近任务为 `review_generated_document`，状态 `generated_structure_mismatch`。本地只读复核发现：生成稿对比 artifact 已存在，且仅剩 1 个 engine-owned 源结构问题 `source_structure_content_incomplete`，定位到 `1.4 本文组织结构 [77-84]`；下载仍为 `ready_with_warnings`。页面却被 `workflow_stage_state.current_stage=structure` 带回结构阶段，原因是 session summary 优先采用了过期 engine workflow state，没有用本地已生成/已复核的 fixes workspace 覆盖。

处理：

1. 后端 session workflow state 在 session 已进入 fixes/generation/generated comparison 阶段且本地 workspace 存在时，覆盖 stale engine stage 为 `fixes`，并保留 generated comparison summary。
2. 该覆盖只发生在 Web 编排层的 session 恢复状态，不修改 engine artifact，不解释生成稿结构语义。
3. 前端任务面板折叠摘要只显示当前 session 总体 token 消耗；单任务/阶段 token 保留在展开后的任务时间线和选中任务详情里。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && python -m pytest backend/test/test_workflow_stage_state_contract.py::WorkflowStageStateContractTests::test_local_generated_structure_mismatch_overrides_stale_engine_rules_stage backend/test/test_workflow_stage_state_contract.py::WorkflowStageStateContractTests::test_generated_structure_mismatch_stays_in_backend_fixes_workspace -q
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:task-status-token
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
```

真实样例只做 TestClient 读验证：`/api/sessions/1563834a-5abe-46f8-bafe-00525c568077` 修复后返回 `current_stage=fixes`、`allowed_stages=["structure","rules","fixes"]`、`generated_structure_issue_count=1`。未对真实 session 执行 POST 或重新提交任务。

## 2026-05-30 structure review git-like diff context

结构复核 diff 已从单纯红/绿 before-after 行扩展为 git-like 上下文展示：每个变更块前后各显示最多 2 个同源共享正文 block，帮助用户判断 AI 结构调整发生在什么附近位置。

边界约束：

1. 前端只消费后端/engine contract 中已有的 `shared_source_content.source_blocks` 或 `paragraphs`，按 `block_index` 排序展示邻近上下文。
2. 变更行的 before/after 仍完整展示，不截断；上下文行使用短预览，避免长代码或 SQL 块压缩决策按钮。
3. 角色定位继续显示在右侧 rail，React 不重新解释论文结构语义、不生成新的 diff 判断。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
```

## 2026-05-30 structure AI adopt blocked by generic owner

真实链接 `350094f1c2f8092b / 170684e0-2e1b-4c50-b746-a82a5e77e7e1` 的“采用 AI 结构”不能进入下一阶段，并不是前端按钮未触发：最新 `apply_structure_ai_review` task 已完成，但 result 为 `structure_ai_review_apply_blocked`，`blockers` 显示 `AI review suggestion did not match chaptermap.v2 owners`。具体原因在 sibling engine：AI 建议的 content review segments 使用通用 `owner=section`，而应用到 `chaptermap.v2` 时只接受具体 `section:2.4` owner。

已完成：

1. `paper-formater` 在结构树 AI 应用时，只在段落 ID/块号匹配当前章节内容的前提下，允许通用 `section` 匹配具体 `section:*`，并把落树 owner 归一到具体章节 owner。
2. `paper/frontend` 的单项“采用 AI 结构”交互增加失败防线：只有后端 apply 结果真正成功时才把本地 decision 标为已采用；如果 apply blocked，保留结构页并展示后端状态，避免出现“看起来已采用但没有跳转”的错觉。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater && PYTHONPATH=src python -m pytest -q tests/test_paper_structure_tree.py tests/test_structure_single_review.py tests/test_structure_tree_queries.py
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
```

## 2026-05-30 unified retry entry restoration

真实链接 `350094f1c2f8092b / 170684e0-2e1b-4c50-b746-a82a5e77e7e1` 恢复后，本地 session 状态为 `structure_ai_review_failed`，最新任务为失败的 `run_structure_ai_review_batch` / `TaskTimeoutError`。后端 `/api/sessions/{session_id}/recover` 已能正确选择 `retry_structure_ai_review`，入口丢失点在前端展示层：共享任务面板只看任务记录，历史恢复或任务历史尚未渲染时没有 session 级兜底。

处理：

1. 保持所有页面共享顶部任务面板的唯一 `从失败处继续` 按钮，不在结构页、规则页、修复页新增局部重试按钮。
2. `TaskStatusPanel` 接收当前 session，并在任务历史缺失时用 session 的失败状态兜底显示同一个恢复入口；有 active 任务时不显示重试，避免把“跟踪进行中任务”误导成重复提交。
3. 抽出前端 `workflowRecovery` 小工具，统一任务可恢复判定、session 可恢复状态和 task session id 读取，避免页面各自维护状态列表。
4. 新增后端契约测试，锁定 `structure_ai_review_failed + failed run_structure_ai_review_batch` 通过统一 `/recover` 提交 `manual_structure_ai_review_retry`。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
cd /Volumes/Apple/code/tools/paper && python -m pytest backend/test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_workflow_recover_retries_failed_structure_ai_review_from_unified_endpoint backend/test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_workflow_recover_resumes_failed_parse_from_unified_endpoint backend/test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_workflow_recover_reroutes_failed_rules_to_structure_when_gate_not_ready -q
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
```

真实样例只做只读验证：`/api/sessions/170684e0-2e1b-4c50-b746-a82a5e77e7e1` 返回 `structure_ai_review_failed`，`/tasks?limit=12` 最新任务为 failed structure AI review timeout。未对真实 session 执行 POST `/recover`，避免在用户样例上额外提交任务。

## 2026-05-30 workflow auto-handoff ownership

本轮从架构角度复查全流程自动跳转，选择最小可验证切口：`run_rules` 完成后的生成任务提交。后端已经在自动规则任务达到 `rules_ready` 时通过 `_submit_auto_generate_task()` 持久化提交 `generate_document`，因此前端不应再在 `useEffect(lastTask.kind === "run_rules")` 中主动调用 `/generate`。

已完成：

1. 前端 `run_rules` 完成后只刷新规则报告、跟踪后端返回的 `auto_generate_task_id`，并进入论文修复页展示进度；不再调用 `generate(targetSessionId)`。
2. `workflow-ui-smoke` 改为锁定这个边界：允许 `rememberTask(autoGenerateTaskId)`，禁止 `autoGenerateRuleTasks` 和前端主动 `generate(targetSessionId)`。
3. 后端文件 worker 的单次扫描新增可选 `task_ids` 过滤，默认行为不变；自动规则生成契约测试使用目标 task 过滤，避免真实 `.data/task_messages` 残留任务污染断言。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
cd /Volumes/Apple/code/tools/paper && conda run -n base python -m unittest backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_auto_run_rules_submits_generate_task_after_rules_ready backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_run_rules_worker_action_writes_session_and_sanitizes_dispatch
cd /Volumes/Apple/code/tools/paper && python -m py_compile backend/app/services/tasks.py backend/test/test_task_timeline_contract.py
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
cd /Volumes/Apple/code/tools/paper && git diff --check
```

二次分析：当前仍保留前端在规则任务完成后切到 `fixes` 的展示行为，但生成任务的创建权已经回到后端。下一步继续收敛自动跳转控制面：移除结构页静默 `accept/apply` 副作用，并把 URL stage、手动选择、后端推荐阶段统一到一个 `requestedStage -> effectiveStage` reducer。

## 2026-05-30 structure review single-item AI adopt

本轮修复结构复核列表里单个问题的“采用 AI 结构”按钮失效感。结构页卡片已经通过 backend/engine payload 解析出对应 `StructureAiReviewPayload`，但点击时只把 `StructureReviewItem` 传给 workflow controller，controller 再从 session 缓存重查 suggestion；当页面展示来自 `structure_ai_review_previews` 或 content 前缀 review 时，决策可能拿不到 `ai_review_suggestion`，按钮点击后不会稳定显示为“最终采用：AI 结构”。

修复位于 `paper/frontend` 交互层：结构复核卡片把当前 `workspaceItem.review` 随单项决策透传给 controller，controller 优先使用该 payload 写入 `decision.ai_review_suggestion`，并继续调用 backend `/structure/ai-review/apply` 应用已持久化的 AI review。React 不解释结构语义、不修改正文，也不绕过 backend apply。

后续复查真实链接 `document_id=b7586963a5a96dc0 / session_id=81fa8257-7755-4ef2-aa35-eeced28196a8` 发现，单项 apply 后顶层 `structure_ai_review_gate` 已经 `ready / issue_count=0`，但 engine workflow state 仍带旧的 `chapter_content_review_issue_count=1`，导致 session 停在 `structure_ai_review_apply_blocked`，不能提交自动规则任务。后端现在在单项 apply readiness 判断里优先用已清空的本地结构复核 gate 修正“是否还有复核项”，同时仍要求本次 `structure_ai_review_applied` 结果成功，才允许进入规则检查；旧 engine summary 不再单独阻断自动进入下一阶段。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python -m unittest -v backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_structure_apply_readiness_trusts_resolved_local_gate_over_stale_engine_summary
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python -m unittest -v backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_structure_apply_readiness_requires_successful_apply_even_when_local_gate_ready
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python -m unittest -v backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_ai_review_auto_submits_rules_when_gate_ready
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:structure
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
```

## 2026-05-30 paper repair running-state notice

本轮处理生成修复版论文后的前端等待感问题。`generate_document`、`review_generated_document`、`validate_document` 和 `apply_preview_fixes_and_rerun` 任务仍由 backend 任务状态驱动，React 只读消费 controller 已恢复的运行标记；`FixesPage` 在论文修复页顶部新增醒目的运行中提示，分别说明“正在生成修复版论文”“正在复核生成稿”“正在刷新生成稿状态”和“正在应用内容修复并复跑”，避免规则执行与生成后对比耗时较长时被误认为没有问题。

主流程 tab 文案从“修复论文”调整为“论文修复”。兼容 stage 仍为 `fixes`，旧的 `generate/download` stage 仍合并到论文修复页，不改变 backend 编排和 engine contract。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
cd /Volumes/Apple/code/tools/paper && git diff --check
```

## 2026-05-30 structure review diff full display

真实结构链接 `document_id=b7586963a5a96dc0 / session_id=81fa8257-7755-4ef2-aa35-eeced28196a8 / stage=structure` 中，唯一阻断项是 `paper_structure_tree:chapters[3].sections[8]`：块 392 从 `body` 调整为 `code_table`。该块是一整行 SQL，前端结构复核列表把 diff 文本截成 80 字符，并把 diff 与操作按钮放在同一 flex 行，导致用户只能看到 `CREATE INDEX ... idx_elder...`，无法完整判断 AI 候选是否合理。

修复位于 `paper/frontend` 展示层：结构复核卡片的红/绿 diff 行不再对 before/after 文本做 80 字符截断，保留完整 block 文本并交给 CSS 换行；卡片底部改为 diff 优先的 grid 布局，按钮不再压缩 diff 区域。React 仍只展示 backend/engine 已返回的 `structure_tree_compare.diffs` 和 `shared_source_content.source_blocks`，不解释结构语义。

补充设计：角色定位不再拼进正文 diff 文本。结构复核 diff 行现在使用“块号 / +/- / 正文 / 角色定位”四列布局，最右侧角色轨道显示 `当前：正文`、`AI：代码表` 以及归属/层级等短标签。正文列只展示 block 文本，角色和 owner/level 属于定位辅助信息，避免污染论文内容阅读；窄屏下角色轨道折到正文下方。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
cd /Volumes/Apple/code/tools/paper && git diff --check
```

## 2026-05-30 paper_structure_tree role vocabulary contract

本轮配合 sibling engine 的结构树接口收口：`paper-formater` 新增 `paper-structure-tree-role-vocabulary.v1`，声明 `paper_structure_tree` 公开输出 role 只使用统一 `body` 表达正文，`section_body/subsection_body/chapter_body` 等只作为 legacy input alias 归一读取。章节归属由 engine-owned `owner=chapter:* / section:* / subsection:*` 和结构树父子关系表达，Web/backend 不从 role 名推断章节层级。

后端 `/api/engine-contract` 现在只读透传 `structure.paper_structure_tree.role_vocabulary` 的 schema、source artifact、canonical body role、role/alias 计数、hash 和 checksum；`backend/scripts/setup_backend.sh --check` 纳入 `compare-paper-structure-tree-role-vocabulary-contract`。FastAPI 不解析 `paper-structure-tree.json` artifact，也不重建 role 词表。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
```

## 2026-05-30 structure AI token usage display

本轮修复前端结构复核视图中 AI token 消耗字段丢失的问题。任务看板仍通过 backend `token_usage_summary` 展示任务级消耗；结构工作区和结构复核详情现在只读展示 engine/provider result 中已有的 `token_usage`，在 provider 摘要旁显示 `Token` / `估算 Token` 和耗时，不解析 prompt 正文、不改变结构复核语义。

后续真实链接复查发现，session 已进入规则检查后，顶部任务看板同时展示最近 AI 任务 token 与 session 总 token，容易让用户误读为两个当前消耗。前端现在在折叠摘要只展示 session 级“本报告 Token ...”，单任务 token 保留到展开后的任务时间线和选中任务详情。仍然只读取后端 task summary，不解析 task result 或 artifact 正文。

本轮继续补 session 总消耗口径：`paper-formater` 仍负责单次 AI/provider 调用的 `token_usage` 记录，`paper/backend` 在 `/api/sessions/{session_id}` 中按同一 session 的 task summaries 汇总 `session.token_usage_summary`，前端任务看板只读展示“本报告 Token ...”。React 不遍历 task result、不读取 artifact 正文，也不自行估算 token。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python -m unittest -v backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_session_summary_aggregates_token_usage_across_session_tasks
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:token-usage
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:task-status-token
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
cd /Volumes/Apple/code/tools/paper && git diff --check
```

## 2026-05-29 subsection heading style false positive

真实 rules 链接 `document_id=abeff80bd69b61a8 / session_id=4e1d274a-ed3a-4734-aee8-3f251cc5cc60 / stage=rules` 中，`3.1.2 非功能性需求` 被显示为“小节标题使用 heading 3 样式”失败，位置显示为 `body / 行 110`，且该问题无法像其它问题一样跳转到论文标题。

根因位于 sibling engine `paper-formater`，不是 Web 展示层：确认结构树和 raw facts 已有 block 110 的 `标题 3 字符` run 样式证据，但旧的 heading target 未把该证据带给规则检查，且失败详情在同 block 上可能被内容子节点覆盖为 `body`。Web 只能展示 engine 返回的旧 failure details，因此定位和跳转语义都变差。

修复已在 `paper-formater` 完成：标题 target 保留 run-level 样式证据，`标题 3 字符` 归一匹配 `heading 3`，标题 block 的失败详情优先返回 `subsection_heading` 与真实标题文本。当前 engine 本地重算该 session 的 `subsection_title.style.heading_3` 后，检查 `49` 个小节标题并整体通过，`failures=[]`。旧已保存 rules artifact 需要重新运行规则检查后才会反映新结果。

## 2026-05-30 manual remediation card detail

真实 fixes 链接 `document_id=abeff80bd69b61a8 / session_id=4e1d274a-ed3a-4734-aee8-3f251cc5cc60 / stage=fixes` 仍暴露人工整改卡片描述不完整：顶部只说“人工更新源 DOCX”，用户无法判断具体要改什么。artifact 中实际剩余项是 engine-owned `body.structure.no_empty_heading_content`：`第4章 系统实现 / 4.3.2 批量发布与定时发布` 三级标题下没有识别到正文，块号 244，下一同级标题为 `4.3.3 任务撤销与强制删除`。

修复位于 `paper/frontend` 展示层：人工整改卡片现在从 `remaining_action_queue.failure_details` 展示具体规则、章节/块号和规则要求；对空标题正文问题增加可执行步骤，提示用户补写正文、删除空标题、并入相邻小节，或在源稿已有正文时回到结构归属修正后复跑。随后补充去重和文案收敛：当同一整改项同时出现在 summary 和 result 队列时只展示一次，问题说明只保留 `规则要求：三级标题下必须有正文内容。`，不再展示目标摘要、当前情况或建议长段落。React 仍只展示 engine/backend 已返回的字段，不解释论文语义、不修改 DOCX。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:generation
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
```

## 2026-05-29 empty heading manual follow-up display

真实 fixes 链接 `document_id=abeff80bd69b61a8 / session_id=4e1d274a-ed3a-4734-aee8-3f251cc5cc60 / stage=fixes` 中，`body.structure.no_empty_heading_content` 的人工项显示为一条长句：既重复章节路径，又没有清楚说明“当前识别是什么、为什么失败、人工需要做什么”。本轮确认 backend artifact 已有 engine-owned `failure_details.expected/actual/block_index/role`，问题在 frontend 展示压缩。

修复位于 `paper/frontend` 展示层：该规则现在显示为 `待确认：标题下无正文`，对象列拆成 `当前识别：三级标题 / 标题块 / 识别到的子内容 / 下一同级标题`，说明列拆成问题、规则要求、当前识别和处理建议。React 仍只展示 engine/backend 已返回的结构化定位；对旧 artifact 中的历史 `recommended_action` 长句做兼容，不再把它原样暴露成主建议。同步 sibling engine `paper-formater` 更新该规则的 manual resolution 文案，新生成的 comparison 会给出更清楚的源 DOCX 人工处理动作。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && node frontend/test/generation-lib-smoke.mjs
```

## 2026-05-29 synthetic parent heading rule locator

真实链接 `document_id=a92e963f42b3d3bb / session_id=bba2a1e6-d46f-42d4-85a0-566d51a0ff7a / stage=rules` 中，`body.structure.no_synthetic_missing_parent_heading` 在规则页显示为“当前检查对象 未满足...”，并且绑定论文位置错误。根因在 sibling engine 的规则结果缺少结构化 `failure_details` 和 `block:N` 定位；Web 只能展示 body/global 兜底。

修复位于 `paper-formater`：规则结果现在绑定第一个真实子标题块，目标 session 本地复算后显示 `第4章 系统实现 / 4.2.1 电影管理 / 行 323 前缺少真实父章节标题：4.2`，原文片段为 `4.2.1 电影管理`，`locator_quality=精确定位`。FastAPI/React 仍只读展示 engine issue-view，不解析 raw failure 字符串。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater && PYTHONPATH=src python -m pytest tests/test_rule_issue_view.py tests/test_format_rule_targets.py::FormatRuleTargetTest::test_synthetic_missing_parent_heading_rule_rejects_placeholder_sections -q
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
```

## 2026-05-29 generated structure title colon normalization

真实链接 `document_id=a92e963f42b3d3bb / session_id=bba2a1e6-d46f-42d4-85a0-566d51a0ff7a / stage=fixes` 的两条生成稿结构差异来自源标题 `研究目标：`、`研究内容：` 与生成稿标题 `研究目标`、`研究内容`。设计补充为：章节标题不能出现冒号，所以生成稿去除 chapter/section/subsection 标题尾随 `:` / `：` 是合法规范化，不应形成结构错误。

实现位于 sibling engine `paper-formater` 的 `generated_structure_compare`；Web 侧不解析标题、不隐藏问题，只消费新版 comparison artifact。旧 session 已保存的历史 comparison 需要重新执行生成稿复检或重新生成后才会反映该归一化结果。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater && PYTHONPATH=src python -m pytest tests/test_generated_structure_compare.py -q
cd /Volumes/Apple/code/tools/paper-formater && python -m py_compile src/paper_formater/generation/generated_structure_compare.py tests/test_generated_structure_compare.py
```

## 2026-05-29 generated placeholder manual follow-up

同一真实 fixes 链接在重新生成稿复检后，结构冒号误报已清零，但真正存在的 `body.structure.no_synthetic_missing_parent_heading` 不能消失。该问题是源结构树中的 `4.2 标题占位符`，generated DOCX full reparse 不保留 synthetic metadata，因此 sibling engine 不能把“生成稿未检查到 synthetic 目标”解释成模板生成已修复。

修复位于 `paper-formater`：该规则现在保留为 `generated_rules_unresolved` 的人工项，并通过 summary 中的 `remaining_action_queue` / `manual_resolution_plan` 暴露给 Web。目标 session 本地复检结果：`generated_structure_issue_count=0`、`new_failed_rule_count=0`、`unresolved_rule_count=1`，唯一队列项定位到 `第4章 系统实现 / 4.2.1 电影管理 / block 323`，显示 `4.2 标题占位符` 的 expected/actual。下载策略仍按设计 warning-only：preview `download_ready=true`、`ready_with_warnings`、warning_count=1，download 返回 200。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater && PYTHONPATH=src python -m pytest tests/test_generated_format_compare.py -q
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-29 empty heading content rule

真实 upload 链接 `document_id=a92e963f42b3d3bb / session_id=bba2a1e6-d46f-42d4-85a0-566d51a0ff7a` 已加入 `paper_all/real.txt`。该 session 的 confirmed 结构树显示 `4.1.1管理员功能实现 [310-310]` 没有任何正文子节点，而 `4.1.2 用户管理 [311-321]` 下有正文、图片、图题和代码表。

修复位于 sibling engine `paper-formater`：新增 `body.structure.no_empty_heading_content`，要求一级标题下有正文或二级标题、二级标题下有正文或三级标题、三级标题下必须有正文内容。Web/backend 不解释标题是否为空，只展示 engine rule report。真实树直跑确认只失败 block 310，`4.1.2 用户管理` 通过。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater && PYTHONPATH=src python -m pytest tests/test_format_rule_targets.py::FormatRuleTargetTest::test_empty_heading_content_rule_rejects_real_empty_subsection_only -q
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
```

## 2026-05-29 generated download warning-only gate

本轮追查真实链接 `document_id=a92e963f42b3d3bb / session_id=bba2a1e6-d46f-42d4-85a0-566d51a0ff7a / stage=fixes` 再次被拦阻下载的问题。根因在 `backend/app/services/generated_delivery.py`：旧交付契约仍把 `generated_structure_issue_count`、`new_failed_rule_count`、`generated_structure_blocked_count` 和 `skipped_count` 计入 `generated_comparison_blocking_count`，导致预览返回 `download_ready=false` / `download_block_reason=generated_comparison_blocking`。

设计已明确为“生成稿复检问题只警告，不阻断下载”。后端现在只在生成 DOCX 产物缺失时硬阻断；只要修复版 DOCX 存在，结构错位、新增问题、未解决、源稿未检查、remaining action queue、甚至 generated comparison 缺失都降级为 `ready_with_warnings`。`generated_comparison_blocking_count` 固定为 0，所有这些风险进入 `generated_comparison_warning_count`，下载接口返回 200。真实本地目标 session `bba2a1e6...` 复核结果：preview `download_ready=true`、`download_block_reason=ready_with_warnings`、`generated_comparison_warning_count=2`，download 返回 200。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend python -m pytest backend/test/test_generated_delivery_contract.py -q
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend python -m pytest backend/test/test_real_session_replay_script.py -q
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-29 generated structure field mismatch display

本轮聚焦真实链接 `document_id=a92e963f42b3d3bb / session_id=bba2a1e6-d46f-42d4-85a0-566d51a0ff7a / stage=fixes`。后端 `generated-comparison` 已返回 engine-owned `failure_details.field_changes`，其中两处结构差异都是标题字段变化：源稿 `研究目标：` / `研究内容：`，生成稿分别变成 `研究目标` / `研究内容`；旧前端只显示“结构字段与源论文不一致：title”，没有指出原本是什么、现在是什么。

修复位于 `paper/frontend` 展示层：生成复检问题行现在把 `field_changes.before/after` 展开为“标题：源稿「研究目标：」，生成稿「研究目标」”这类说明，并把 `title/number/role/type` 转成用户可读字段名。React 仍只展示 backend/engine 已返回的结构对比结果，不判断哪一方正确，也不修改论文正文。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:generation
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 task token usage summary

本轮增加 backend 任务级 token 消耗统计。`paper-formater` 已经在 AI provider 结果中写入 `token_usage`，因此 Web 不重新估算正文或 prompt；`paper/backend` 只在 task 边界汇总已有 `result/progress_events` 中的 `token_usage` 记录，并在任务 JSON 与 `/api/tasks/{task_id}`、`/api/sessions/{session_id}/tasks` 返回 `token_usage_summary`。

统计字段包含调用记录数、provider usage 记录数、provider prompt/completion/total tokens、estimated tokens、字符数、耗时、provider 分布和 prompt_type 分布。默认 session timeline 仍隐藏完整 result，但保留总体 token 摘要，便于顶部任务看板显示每个任务的总消耗。

前端任务看板现在只读展示 `token_usage_summary`：顶部当前任务显示 `Token N` 或 `估算 Token N` 小徽标，选中任务详情展示调用次数、provider token、估算 token、耗时、provider 和 prompt 类型，历史任务列表只保留紧凑总量。React 不解析 `result.token_usage`，也不根据 prompt 正文重新估算 token；没有 usage 记录的任务不显示误导性的 `0`。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend python -m pytest backend/test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_session_task_timeline_requires_token_and_hides_result_by_default -q
cd /Volumes/Apple/code/tools/paper && python -m py_compile backend/app/services/tasks.py backend/app/api/tasks.py backend/test/test_task_timeline_contract.py
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
```

## 2026-05-28 structure blocker wording for real link

本轮聚焦真实链接 `f0b764249d8bcc6a / fb487baf... stage=structure` 的结构阻断展示。持久化 artifact 中章节整体复核已 `ready`，真正阻断来自 `chapter-content-ai-review.json`：`2.4数据库技术` 下两个块只有 `structure_tree_compare.diffs`，没有顶层 `issues`；diff 字段形状为 `blocks/local/ai`，旧前端只读 `block_index/before/after`，因此页面无法说清“哪一段、从什么角色变成什么角色”。

修复位于 `paper/frontend` 展示层：结构页现在读取 `shared_source_content.source_blocks` 中的可见文本，并按代码 diff 风格展示自然文本行。原结构为红色删除行，例如 `- SQLite 数据库`；AI 建议为绿色新增行，优先使用 engine diff side 中的 `display_line/display_text/heading_number/numbering_raw`，例如 `+ 2.5 SQLite 数据库`。如果 engine 没有返回编号，React 只降级为 `+ SQLite 数据库（二级标题）` 这类说明，不自行推断标题编号或层级。列表中移除重复的“AI 文字提示/建议核对”说明，只保留可判断的块级 diff 与操作按钮。React 仍只展示 engine/backend 已返回的结构 diff，不判断标题是否正确，也不修改论文正文。

补充：结构复核列表取消上一段/下一段上下文窗口，避免把主卡片变成证据详情页；每个问题卡只保留当前差异块的自然文本 diff、字段摘要和操作按钮。块号现在作为 Git diff 风格的 gutter 行号显示在 `-` / `+` 前，例如 `112 - SQLite 数据库`，不拼入论文正文文本。真实 session `ae9e768d-9a3a-4259-bab9-6ed0eeae1d43` 在本地 Vite + backend 下验证，块 112/116 都能看到红/绿自然 diff。

移动端补充：`mobile-layout-smoke` 已覆盖结构 diff 在 760px 以下保持自然文本展示、块号 gutter、取消“当前差异块/上一段/下一段”和“查看详情”。同一真实 session 在 390px 手机视口下用 Browser 验证，gutter 112/116、红/绿 diff 和决策按钮均可见。

真实 session `8f6ebab17b8321a7 / 5326b33f... stage=structure` 暴露另一类结构阻断：块 166 的原文 `图2.1皮尔逊公式图` 没有文字变化，AI 只建议把 role 从 `formula_caption` 改成 `figure_caption`。由于 Markdown 本身没有公式/题注对象概念，Web 现在在自然 diff 中对图/表/公式及其标题这类论文扩展结构补充角色标签，例如 `166 - 图2.1皮尔逊公式图（公式标题）` / `166 + 图2.1皮尔逊公式图（图标题）`。React 仍只消费 engine/backend 返回的 role 和块文本，不判断该建议是否应采纳。

真实 session `a92e963f42b3d3bb / fc21f8de... stage=structure` 暴露 holistic 结构复核的另一种 diff 形状：`diffs[].before/after` 只给 `subsection_heading` 角色字符串，真正可决策的标题变更在 `structure_tree_compare.before/after.structure_tree.unit.title`，共享正文在 `shared_source_content.paragraphs/shared_text`。结构页现在让这类 holistic compare 进入同一套 tree-first diff 渲染，并从 before/after unit 提取自然标题文本，例如 `323 - 4.2.1 电影管理` / `323 + 4.1.3 电影管理`。这仍然是展示层修复，不改变 engine 结构复核结论。

同一真实文档的新 session `2f7f6c66...` 继续暴露首屏列表没有 diff 的问题：`/structure` 只返回 gate issue 摘要，完整 `structure_tree_compare` 仍在 `/structure/reviews/{review_id}`。结构页现在在加载 blocked gate 后自动预取最多 12 条待确认 review detail，并把结果合并回 `session.structure_ai_reviews`，因此列表不用先点开单项也能展示红/绿 diff。workflow smoke 已锁住这个预取路径。

同一真实文档的 session `cc570d5b...` 暴露列表标题来源问题：gate `target.title` 已是 AI 候选路径 `4.1.3 电影管理`，但未采用 AI 前卡片标题不应看起来已经变更。结构页现在在 tree-first/holistic diff 卡片标题中优先读取 `before.structure_tree.unit.title`，因此标题保持当前结构 `4.2.1 电影管理`，红/绿 diff 再展示 AI 候选 `4.1.3 电影管理`。

同一 session 继续暴露部分采用后的状态冲突：`structure_application.gate_status` 已记录 `ready/applied`，但 `workflow_stage_state.gates.structure` 与 `chapter_structure_phase` 仍是 `blocked` 且有 5 个待决问题。结构页现在以 workflow structure gate 为当前阶段真相；只要该 gate 仍 blocked，旧的 application ready 不会让页面进入“结构已推进”模式，因此问题列表与一键采用 AI 结构按钮仍保持可见。React 仍不解释结构语义，只修正前端阶段/按钮显示判定。

后续复测发现 5 个阻断仍未出现在列表中。接口实际返回的是 compact gate issue：字段位于 `issue.path / issue.review_id / issue.title / block_indexes`，而前端提取函数仍只读旧版 `issue.raw.target.path`，导致 5 条 blocker 被本地过滤为空。结构页现在兼容 compact gate issue，并在加载后继续用 `review_id` 预取 `/structure/reviews/{review_id}` 的完整 diff；真实 payload 本地验证可提取 `holistic:para-0332/0338/0345/0351/0359` 共 5 条。本地浏览器验证确认 5 个问题卡恢复后，工具条也不再被 `chapterGateReady=false` 隐藏，仍展示“结构复核阻断：5 条”和“一键采用 AI 结构”。

继续修复：仅靠前端异步预取 detail，首屏仍可能先渲染 compact rows，导致卡片有 5 个但 diff 与“采用 AI 结构”不可用。`/structure` 现在额外返回顶层 `structure_ai_review_previews`，只包含 gate issues 对应 review 的精简 `suggestion.structure_tree_compare`、target 与 source_paragraphs，不把完整 `structure_ai_reviews` 放入 `session` summary，也不返回 AI 输入全文。前端优先合并该 preview map，再补充异步 detail 预取。本地浏览器验证 `cc570d5b...` 已展示 5 个问题卡、`4.2.2 -> 4.1.4` 等红/绿 diff，且顶部与单卡“采用 AI 结构”按钮均可用。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend python -m pytest backend/test/test_history_restore_performance_contract.py -q
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:mobile-layout
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:structure
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
cd /Volumes/Apple/code/tools/paper && git diff --check
```

## 2026-05-28 real replay issue-view contract hash gate

本轮先回放 `paper_all/real.txt` 8 条真实 session，结果仍为 `failure_count=0`、`stage_mismatch_sessions=[]`。剩余 warning-only 人工项不变：`0d7e88d8...` 的参考文献正文引用源稿修改，以及 `a0acabcf...` 的摘要/签名资产输入；没有修正源稿或资产时不静默修改正文。

选择任务位于 `paper/backend` 真实回放门禁：当 `/rule-report` 的 engine-owned `issue_view` 暴露 `structured_expected_actual_count > 0` 时，`backend/scripts/replay_real_sessions.py` 现在要求同一回放行也带有 `/api/engine-contract` 的 `rule_issue_view_structured_fields` hash、schema 和 `string_parsing_allowed=false`。这让真实规则报告中的结构化 expected/actual 与 engine contract 状态绑定，避免 Web/backend 在 contract 漂移时继续展示看似完整的问题文案。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend python -m pytest backend/test/test_real_session_replay_script.py -q
cd /Volumes/Apple/code/tools/paper && python -m py_compile backend/scripts/replay_real_sessions.py backend/test/test_real_session_replay_script.py
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 workflow UI real-task cleanup

本轮根据真实链接和当前页面反馈收敛三个前端展示问题：结构页移除对用户无意义的“自然段落证据”engine contract 摘要，paragraph-units contract 仍留在规则库诊断页只读展示；任务面板在当前任务为 `run_structure_ai_review_batch` 时继续显示“重新执行结构 AI 批量复核”，只在另一个活跃任务占用工作区时禁用；生成页的“人工补齐正文引用”改为用户可执行步骤，规则号与 post-check 收进“查看规则与复核项”，避免把 engine contract 字段当主文案。

边界不变：React 只展示 backend/engine 已给出的 `manual_resolution_plan` 分组，不解析 artifact 正文、不推断参考文献语义；真正写回源 DOCX 仍必须人工确认。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
cd /Volumes/Apple/code/tools/paper && git diff --check
```

## 2026-05-28 rules issue-view raw fallback boundary

本轮先回放 `paper_all/real.txt` 8 条真实 session，结果仍为 `failure_count=0`、`stage_mismatch_sessions=[]`。剩余 warning-only 人工项仍是 `0d7e88d8...` 的参考文献正文引用源稿修改，以及 `a0acabcf...` 的摘要/签名资产输入；没有修正源稿或资产时不静默修改正文。

选择任务位于 `paper/frontend` 展示边界：`frontend/test/rules-issue-view-smoke.mjs` 现在额外加入未知规则 ID 的 issue-view fixture，同时带 engine-owned `expected/actual`、结构化 `failure_details`、DOCX fact hint 和冒号型 `raw_failure`。smoke 断言 React 直接显示 engine/backend 的 `issue_view.expected/actual`，隐藏 raw-failure fallback 文案，并且不通过规则 ID 或 DOCX fact 重建显示文本。`paper` 任务池也补回 20 个未完成小任务，后续继续沿真实回归和 issue-view/contract 边界推进。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:rules
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 backend issue-view drift diagnostics

本轮先回放 `paper_all/real.txt` 8 条真实 session，结果仍为 `failure_count=0`、`stage_mismatch_sessions=[]`。剩余 warning-only 人工项仍是 `0d7e88d8...` 的参考文献正文引用源稿修改，以及 `a0acabcf...` 的摘要/签名资产输入；没有修正源稿或资产时不静默修改正文。

选择任务位于 `paper/backend` setup drift gate：`backend/scripts/verify_engine_contract.py` 现在在调用 engine compare CLI 前，先检查 `/api/engine-contract` 是否包含所有已纳入漂移校验的必需 hash 路径，尤其是 `format_rules.rule_issue_view_structured_fields.contract_hash`。若 backend contract 缺少 issue-view structured-field summary，setup check 会直接报 `engine contract missing drift fields`，避免把缺失路径隐藏在后续 compare 输出里。FastAPI 仍只读透传 engine contract，不解释规则语义、DOCX facts 或 `raw_failure`。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src python -m pytest backend/test/test_engine_contract_script.py -q
cd /Volumes/Apple/code/tools/paper && python -m py_compile backend/scripts/verify_engine_contract.py backend/test/test_engine_contract_script.py
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 rules issue-view structured count summary

本轮先回放 `paper_all/real.txt` 8 条真实 session，结果仍为 `failure_count=0`、`stage_mismatch_sessions=[]`。剩余 warning-only 人工项仍是 `0d7e88d8...` 的参考文献正文引用源稿修改，以及 `a0acabcf...` 的摘要/签名资产输入；没有修正源稿或资产时不静默修改正文。

选择任务位于 engine/backend/frontend 合约边界：`paper-formater` 的 `issue_view` 现在顶层输出 `rule_count`、`failure_detail_count`、`structured_detail_count` 和 `structured_expected_actual_count`。`backend/scripts/replay_real_sessions.py` 优先读取这些 engine summary 字段，Rules 页诊断区只读展示“后端问题视图摘要”。FastAPI 和 React 仍不解析 `raw_failure`、规则 ID 或 DOCX 事实。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater && PYTHONPATH=src python -m pytest tests/test_rule_issue_view.py -q
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend python -m pytest backend/test/test_real_session_replay_script.py -q
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow && npm run smoke:rules && npm run build
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 rules issue-view contract-hash smoke

本轮先回放 `paper_all/real.txt` 8 条真实 session，结果仍为 `failure_count=0`、`stage_mismatch_sessions=[]`。剩余 warning-only 人工项仍是 `0d7e88d8...` 的参考文献正文引用源稿修改，以及 `a0acabcf...` 的摘要/签名资产输入；没有修正源稿或资产时不静默修改正文。

选择任务位于 `paper/frontend` 规则报告展示边界：`frontend/test/rules-issue-view-smoke.mjs` 现在把 `/api/engine-contract` 的 `format_rules.rule_issue_view_structured_fields` hash/status 放进真实形状 fixture，并继续使用 `2a12ac37...` 的 `Keywords:` / `Key Words:` 冒号 raw failure。smoke 断言 React 只渲染 engine `issue_view.expected/actual` 与 `failure_details.expected/actual`，不把 `raw_failure` 片段泄漏到 issue card。React 仍不解析规则 ID、DOCX 事实或 failure 字符串。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:rules
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 warning-only replay rule issue contract

本轮先回放 `paper_all/real.txt` 8 条真实 session，初始仍为 `failure_count=0`、`stage_mismatch_sessions=[]`。剩余 warning-only 人工项仍是 `0d7e88d8...` 的参考文献正文引用源稿修改，以及 `a0acabcf...` 的摘要/签名资产输入；没有修正源稿或资产时不静默修改正文。

选择任务位于 `paper/backend` 真实回放门禁：`backend/scripts/replay_real_sessions.py` 现在先读取 `/api/engine-contract`，并把 `format_rules.rule_issue_view_structured_fields` 的 definition/schema/source/hash/`string_parsing_allowed=false` 等字段写入每个真实 session 行。若 warning-only session 仍可下载但该 engine-owned issue-view contract 缺失或允许字符串解析，replay 会失败。FastAPI 仍只做 contract 透传和回放断言，不解释规则语义或 DOCX 事实。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend python -m pytest backend/test/test_real_session_replay_script.py -q
cd /Volumes/Apple/code/tools/paper && python -m py_compile backend/scripts/replay_real_sessions.py backend/test/test_real_session_replay_script.py
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 rule issue-view contract diagnostics

本轮先回放 `paper_all/real.txt` 8 条真实 session，结果为 `failure_count=0`、`stage_mismatch_sessions=[]`。剩余 warning-only 人工项仍是 `0d7e88d8...` 的参考文献正文引用源稿修改，以及 `a0acabcf...` 的摘要/签名资产输入；没有修正源稿或资产时不静默修改正文。

选择任务位于 `paper/frontend` 只读诊断面板：规则库诊断页现在展示 `/api/engine-contract` 透传的 `format_rules.rule_issue_view_structured_fields` 摘要，包括 schema、来源字段、结构化字段计数、`string_parsing_allowed=false`、contract hash 和 checksum algorithm。React 只读展示 engine contract，不解析 `raw_failure`、规则 ID 或 DOCX 事实。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:workflow
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend python -m pytest backend/test/test_engine_contract.py backend/test/test_engine_contract_script.py -q
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 real replay selected structured issue details

本轮先回放 `paper_all/real.txt` 8 条真实 session，结果为 `failure_count=0`、`stage_mismatch_sessions=[]`。剩余 warning-only 人工项仍是 `0d7e88d8...` 的参考文献正文引用源稿修改，以及 `a0acabcf...` 的摘要/签名资产输入；没有修正源稿或资产时不静默修改正文。

选择任务位于 `paper/backend` 真实回放门禁：`backend/scripts/replay_real_sessions.py` 现在对选定的 engine-owned structured rule 做断言。若 `abstract_en.format.keyword_separator` 已命中检查目标或带有 detail，却丢失 `failure_details.expected/actual`，真实回放会失败并输出 `selected_rule_structured_details_missing`；纯 `abstract_en_keywords_target_not_found` 且 `checked_target_count=0` 的情况不误报。当前真实 `2a12ac37...` 回放显示 `rule_issue_selected_structured_rule_count=1`、`rule_issue_selected_structured_detail_count=1`。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend python -m pytest backend/test/test_real_session_replay_script.py -q
cd /Volumes/Apple/code/tools/paper && python -m py_compile backend/scripts/replay_real_sessions.py backend/test/test_real_session_replay_script.py
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 stale structure timeout after generated delivery

本轮先回放 `paper_all/real.txt` 8 条真实 session：无 endpoint 硬失败，但 `a5c23c19-6803-4cbc-a90d-abb170cc54e0` 暴露 stage drift。该 session 的预览、下载、规则报告和生成稿复检均已 clear，但一个历史 `run_structure_ai_review_batch` 超时任务在恢复时把 session 写回 `structure_ai_review_failed`，导致 fixes 链接被推荐回 structure。

修复位于 `paper/backend` 编排层：结构复核旧任务仍会被标记为 `failed / TaskTimeoutError`，但如果 session 已存在生成/复检下游交付，任务恢复不再覆盖 session 状态；workflow 恢复也在 engine 已确认 fixes ready 时忽略旧本地 timeout gate。后端不解释结构语义，只按任务时序和 engine workflow state 维护阶段。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend python -m pytest backend/test/test_workflow_stage_state_contract.py backend/test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_structure_ai_review_progress_timeout_updates_session_gate backend/test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_interrupted_structure_ai_review_timeout_recovers_session_gate backend/test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_stale_structure_timeout_does_not_regress_generated_session -q
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

结果：目标 25 项回归通过；真实 8-session 回放 `failure_count=0`、`stage_mismatch_sessions=[]`。剩余 warning-only 人工输入项仍是 `0d7e88d8...` 参考文献正文引用源稿修改，以及 `a0acabcf...` 摘要/签名资产输入。

## 2026-05-28 structure AI review provider timeout recovery

本轮检查真实 structure 链接 `41ba465b-3253-4c2f-9bb1-b150a85a307b`：结构复核任务 `8d1a3efe...` 卡在 DeepSeek API socket，任务 progress 已声明 `timeout=300`，但后端只按 worker deadline/lease `600` 秒恢复，导致 session 长时间停在 `structure_ai_review_running`。

修复位于 `paper/backend` 任务恢复层：`recover_task_execution_state()` 现在识别 AI/provider progress timeout，把 running 或历史 interrupted 的结构复核任务落为 `failed / TaskTimeoutError / task_timeout`，并把 session 写成 `structure_ai_review_failed`，附带 `structure_ai_review_gate.reason=structure_ai_review_timeout`。后端仍不解释章节结构语义，只维护任务、session 和 gate 状态。

真实 session 已用同一恢复入口验证：`41ba465b...` 当前为 `structure_ai_review_failed`，gate `blocked`，timeout `300/provider_progress_timeout`。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend python -m pytest backend/test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_structure_ai_review_progress_timeout_updates_session_gate backend/test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_interrupted_structure_ai_review_timeout_recovers_session_gate -q
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend python -m pytest backend/test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_active_task_times_out_and_updates_session_status backend/test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_inline_task_timeout_stops_action_at_progress_boundary backend/test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_structure_ai_review_progress_timeout_updates_session_gate backend/test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_interrupted_structure_ai_review_timeout_recovers_session_gate -q
cd /Volumes/Apple/code/tools/paper && python -m py_compile backend/app/services/tasks.py backend/test/test_task_timeline_contract.py
```

## 2026-05-28 rule issue-view structured-field contract

本轮先回放 `paper_all/real.txt` 8 条真实 session，仍为 `failure_count=0`、`stage_mismatch_sessions=[]`。剩余 warning-only 人工项保持不变：`0d7e88d8...` 参考文献正文引用源稿修改，`a0acabcf...` 摘要/签名资产输入。

选择任务位于 engine/backend contract 边界：`paper-formater` 新增 `rule-issue-view-structured-fields.v1`，Web `/api/engine-contract` 只读透传为 `format_rules.rule_issue_view_structured_fields`，并由 `backend/scripts/setup_backend.sh --check` 调用 engine compare CLI 做漂移检查。FastAPI/React 不解析 `raw_failure`，只消费 engine 产出的 `issue_view.expected/actual` 与 `failure_details.expected/actual`。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater && PYTHONPATH=src python -m pytest tests/test_rule_issue_view.py -q
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src python -m pytest backend/test/test_engine_contract.py backend/test/test_engine_contract_script.py -q
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 frontend rule issue expected/actual smoke

本轮先回放 `paper_all/real.txt` 8 条真实 session，结果仍为 `failure_count=0`、`stage_mismatch_sessions=[]`；剩余 warning-only 人工项仍是 `0d7e88d8...` 的参考文献正文引用源稿修改，以及 `a0acabcf...` 的摘要/签名资产输入。真实 `2a12ac37...` 继续在回放摘要中暴露 `rule_issue_structured_expected_actual_count=1`。

选择任务位于 `paper/frontend`：新增 `frontend/test/rules-issue-view-smoke.mjs` 和 `npm run smoke:rules`。smoke 使用真实 `abstract_en.format.keyword_separator` 的 `Keywords: ...` / `Key Words: ...` 形状构造 `/rule-report` 的 engine-owned `issue_view`，执行 `extractRuleIssues()`，并断言规则页模型直接保留结构化 expected/actual 与 `failure_details.expected/actual`，不会回退到按冒号拆分 `raw_failure`。React 仍只读展示 `issue_view`，不解释规则 ID、DOCX 事实或 failure 字符串。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend && npm run smoke:rules
cd /Volumes/Apple/code/tools/paper/frontend && npm run build
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 real replay rule issue structured counts

本轮先回放 `paper_all/real.txt` 8 条真实 session，结果仍为 `failure_count=0`、`stage_mismatch_sessions=[]`；剩余 warning-only 人工项仍是 `0d7e88d8...` 的参考文献正文引用源稿修改，以及 `a0acabcf...` 的摘要/签名资产输入。

选择任务位于 `paper/backend`：真实回放脚本现在额外请求 `/api/sessions/{session_id}/rule-report`，并从 engine-owned `issue_view` 只读统计 `rule_issue_count`、`rule_issue_rule_count`、`rule_issue_failure_detail_count`、`rule_issue_structured_detail_count` 和 `rule_issue_structured_expected_actual_count`。后端不解析 DOCX、规则 ID 或 failure 字符串，只让真实回归摘要直接暴露结构化字段是否还在。当前真实 `2a12ac37...` 回放显示 `rule_issue_structured_expected_actual_count=1`，覆盖上一轮英文关键词 expected/actual 契约。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend python -m pytest backend/test/test_real_session_replay_script.py -q
cd /Volumes/Apple/code/tools/paper && python -m py_compile backend/scripts/replay_real_sessions.py backend/test/test_real_session_replay_script.py
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 backend issue-view structured detail fixture

本轮先回放 `paper_all/real.txt` 8 条真实 session，结果为 `failure_count=0`、`stage_mismatch_sessions=[]`，session/preview/generated-comparison/download/history/tasks 均可恢复；剩余仍只有 `0d7e88d8...` 的参考文献正文引用人工 warning，以及 `a0acabcf...` 的摘要/签名人工材料 warning。

选择任务位于 `paper/backend`：为真实 `2a12ac37...` 英文关键词 issue wording 追加后端恢复 fixture。`/api/sessions/{session_id}/rule-report` 继续把规则报告交给 `paper-formater` 的 `build_rule_issue_view()`，后端不解析 failure 字符串；新增测试锁定当 engine report 同时包含 `expected=Keywords: ...` failure 字符串和 `failure_details.expected/actual` 时，返回 issue view 必须保留完整 `Keywords: movie recommendation; ...; Java language` 与 `Key Words: ...`，不能退回冒号分割 fallback。

验证：

```bash
cd /Volumes/Apple/code/tools/paper && python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend python -m pytest backend/test/test_rule_report_paths.py -q
```

## 2026-05-28 real 2a12ac37 English keywords issue wording

本轮处理真实 rules 页面反馈：`abstract_en.format.keyword_separator` 在英文摘要第 73 行的 expected/actual 提示不清晰。根因在 engine 输出：failure 字符串中包含 `expected=Keywords: ...`，展示层会把 `Keywords:` 冒号误拆，导致页面只显示 `expected：Keywords` 和正文碎片。

修复位于 `paper-formater`：英文关键词格式规则现在结构化输出 `failure_details.expected` / `failure_details.actual`，`rule_issue_view` 优先用结构化字段展示。FastAPI/React 无语义变更，继续只读展示 engine 产物。真实 `2a12ac37-e2e7-49d1-9357-3dd10245d20b` 重跑后，行 73 显示为 `应改为“Keywords: movie recommendation; review community platform; Spring Boot framework; MySQL database; Java language”。`，当前值显示完整 `Key Words: ...`。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater && PYTHONPATH=src python -m pytest tests/test_rule_engine.py tests/test_rule_issue_view.py -q
cd /Volumes/Apple/code/tools/paper-formater && PYTHONPATH=src python -m paper_formater.cli check-formats --results-dir /Volumes/Apple/code/tools/paper/backend/.data/sessions/2a12ac37-e2e7-49d1-9357-3dd10245d20b/artifacts --timeout 60
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
cd /Volumes/Apple/code/tools/paper && PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 template-fill post-check metadata contract

本轮先用 TestClient 回放 `paper_all/real.txt` 8 条真实 session，`failure_count=0`、`stage_mismatch_sessions=[]`；剩余仍是 `0d7e88d8...` 参考文献正文引用和 `a0acabcf...` 摘要/签名资产 warning-only 人工输入项，下载按 `ready_with_warnings` 放行。

选择任务位于 `paper-formater`：模板填充 `post_check_plan` 现在有 engine-owned `template-fill-post-check-metadata.v1` contract。FastAPI `/api/engine-contract` 只读透传 `template_generation_readiness.post_check_metadata` 摘要和 hash，并且 `backend/scripts/setup_backend.sh --check` 调用 engine compare CLI 做漂移校验；React 不需要解析模板生成 draft、规则 ID 或正文内容。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater && PYTHONPATH=src python -m pytest tests/test_template_generation_readiness_contract.py -q
PYTHONPATH=backend:../paper-formater/src python -m pytest backend/test/test_engine_contract.py backend/test/test_engine_contract_script.py -q
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 generated-format locator attribution helper split

本轮先用 TestClient 回放 `paper_all/real.txt` 8 条真实 session，`failure_count=0`、`stage_mismatch_sessions=[]`；剩余仍是 `0d7e88d8...` 参考文献正文引用和 `a0acabcf...` 摘要/签名资产 warning-only 人工输入项，下载按 `ready_with_warnings` 放行。

选择任务位于 `paper-formater`：生成稿复检的 locator attribution 计数、Markdown 摘要和 display contract helper 已从 oversized `generation/generated_format_compare.py` 拆到独立 `generation/generated_format_locator_attribution.py`。FastAPI/React 无语义变更，继续通过 engine contract 和 comparison artifact 只读消费 `locator_attribution` 字段，不解析 failure 字符串。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater && PYTHONPATH=src python -m pytest tests/test_generated_format_locator_attribution_counts.py tests/test_generated_format_compare.py -q
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 二级章节内容标题层级护栏

本轮真实问题来自 structure 链接 `ae9e768d-9a3a-4259-bab9-6ed0eeae1d43`：`2.4数据库技术` 下的 `SQLite 数据库`、`SQLAlchemy ORM 框架` 被旧 AI 内容结构复核建议成 `section_heading`。原因在 `paper-formater` 的内容结构 allowed roles 过宽，`section` 目标仍允许同级二级标题角色；FastAPI/React 只展示该 engine 输出，不在 Web 层改语义。

修复位于 `paper-formater`：`content-structure-markdown-extension-tags.v1` 现在按 `chapter` / `section` / `subsection` 目标拆分 allowed roles，`section` 目标只允许内部标题候选 `subsection_heading`，并在归一化层兜底纠正旧/越界 `section_heading`。Web 仍通过 `/api/engine-contract` 只读暴露摘要，前端无需自行判断标题层级。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater && PYTHONPATH=src python -m pytest tests/test_content_structure_contract.py tests/test_structure_single_review.py -q
backend/scripts/setup_backend.sh --check
```

## 2026-05-28 内容结构 Markdown 扩展标签 contract

本轮先用 TestClient 回放 `paper_all/real.txt` 8 条真实 session，`failure_count=0`、`stage_mismatch_sessions=[]`；剩余仍是 `0d7e88d8...` 参考文献正文引用和 `a0acabcf...` 摘要/签名资产 warning-only 人工输入项，下载按 `ready_with_warnings` 放行。

选择任务位于 `paper-formater`：内容结构复核的 `source_markdown` node allowed roles 现在由 engine-owned `content-structure-markdown-extension-tags.v1` contract 统一定义。FastAPI `/api/engine-contract` 只读透传 `content_structure_ai.markdown_extension_tags` 摘要，包括 role 分组计数、禁止正文返回和 contract hash；React 不应自行派生论文媒体/代码标签语义。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater && PYTHONPATH=src python -m pytest tests/test_content_structure_contract.py tests/test_structure_single_review.py -q
PYTHONPATH=backend:../paper-formater/src python -m pytest backend/test/test_engine_contract.py -q
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 媒体绑定 fallback 证据 ID

本轮先用 TestClient 回放 `paper_all/real.txt` 8 条真实 session，`failure_count=0`、`stage_mismatch_sessions=[]`；剩余仍是 `0d7e88d8...` 参考文献正文引用和 `a0acabcf...` 摘要/签名资产 warning-only 人工输入项，下载按 `ready_with_warnings` 放行。

选择任务位于 `paper-formater`：媒体绑定规则在缺少结构树 group/index 时，现在会为 `caption_binding_summary` 和 nearby scan fallback 输出 `locator_evidence.rule_tree_evidence_ids`。FastAPI/React 无语义变更，后续只读展示这些 engine-owned 证据 ID，不能解析规则 failure 字符串来恢复图/表/公式绑定语义。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater && PYTHONPATH=src python -m pytest tests/test_rule_engine.py tests/test_generated_format_compare.py -q
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 四级标题降级为正文列表契约

本轮先用 TestClient 回放 `paper_all/real.txt` 8 条真实 session，`failure_count=0`、`stage_mismatch_sessions=[]`；剩余仍是 `0d7e88d8...` 参考文献正文引用和 `a0acabcf...` 摘要/签名资产 warning-only 人工输入项，下载按 `ready_with_warnings` 放行。

选择任务位于 `paper-formater`：三级标题正文下的 `2.1.1.1` / `2.1.1.2` 这类四级显示标题现在降级为 `body_list_group`，并保留 `inline_subheading_level4` 证据。FastAPI/React 无语义变更，继续只读消费 engine 产物。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater && PYTHONPATH=src python -m pytest tests/test_prose_span_resume.py tests/test_body_list_markers.py -q
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 chaptermap.v2 标题候选压缩摘要

本轮先用 TestClient 回放 `paper_all/real.txt` 8 条真实 session，`failure_count=0`、`stage_mismatch_sessions=[]`；剩余仍是 `0d7e88d8...` 参考文献正文引用和 `a0acabcf...` 摘要/签名资产 warning-only 人工输入项，下载均按 `ready_with_warnings` 或 `ready` 放行。

选择任务位于 `paper-formater`：`chaptermap.v2` 新增 1/2/3 级标题候选压缩摘要，并让章节结构 AI task/prompt 直接携带该 engine-owned 摘要。摘要只含标题候选元数据和计数，不含正文段落列表或正文内容；FastAPI/React 无语义变更，继续只读消费 engine artifact 与 contract。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater && PYTHONPATH=src python -m pytest tests/test_chapter_map_v2.py tests/test_structure_chapter_review.py tests/test_chapter_structure_ai_contract.py -q
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 paragraph_units 媒体邻接题注 fixture

本轮先用 TestClient 回放 `paper_all/real.txt` 8 条真实 session，`failure_count=0`、`stage_mismatch_sessions=[]`；剩余仍是 `0d7e88d8...` 参考文献正文引用和 `a0acabcf...` 摘要/签名资产 warning-only 人工输入项，下载均按 `ready_with_warnings` 或 `ready` 放行。

选择任务位于 `paper-formater`：补齐 `paragraph_units` 同时覆盖正文、图/图题、表/表题、公式/公式题的 contract fixture。回归固定媒体邻接关系由 engine 输出 `media_boundary_facts` 和 summary 计数，Web 仍只读消费 artifact 摘要，不解析 DOCX、正文或题注语义。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater && PYTHONPATH=src python -m pytest tests/test_paragraph_units.py::ParagraphUnitsTest::test_media_caption_boundaries_keep_body_and_all_media_types_separate -q
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 章节结构 AI 正文边界漂移校验

本轮先回放 `paper_all/real.txt` 8 条真实 session：`failure_count=0`、`stage_mismatch_sessions=[]`、无 active task；剩余仍是 warning-only 人工输入项：`0d7e88d8...` 的参考文献正文引用，以及 `a0acabcf...` 的英文摘要关键词、签名图片和签名文本。

选择任务：让 Web 编排层可以只读审计 engine 的章节结构 AI 正文边界是否漂移。`paper-formater` 新增 `chapter-structure-ai-body-boundary.v1` contract 和 compare CLI；`/api/engine-contract` 现在透传 body-boundary schema、禁返字段计数、review artifact 数、canonical hash 和 checksum，`backend/scripts/setup_backend.sh --check` 会执行 engine-owned compare。FastAPI 不解析 prompt、正文或章节语义。

验证：

```bash
PYTHONPATH=backend:../paper-formater/src python -m pytest backend/test/test_engine_contract.py backend/test/test_engine_contract_script.py -q
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

结果：新增章节结构 AI body-boundary drift check 10 个字段全 match；真实 8-session 回放仍为 `failure_count=0`、`stage_mismatch_sessions=[]`。

## 2026-05-28 真实 2a12ac37 中文摘要字体误报回归

本轮处理用户给出的 rules 链接 `2a12ac37-e2e7-49d1-9357-3dd10245d20b`。页面把中文摘要行 63 整段报为 `abstract_zh_body.style.latin_font_times_new_roman` 失败，但真实英文/数字片段只有 `Spring Boot`、`Java`、`MySQL`，且源稿 run 级字体已经是 `Times New Roman`。

修复位于 `paper-formater`：规则现在按英文/数字字符 span 判定字体，真正失败时输出 `chars=start-end` 与片段文本；`rule_issue_view` 展示具体片段，Web 后端/前端仍只消费 engine 产物，不解析 DOCX 或 failure 字符串来推断字体语义。

验证：

```bash
PYTHONPATH=src python -m pytest tests/test_rule_engine.py tests/test_rule_issue_view.py -q
PYTHONPATH=/Volumes/Apple/code/tools/paper-formater/src python -m paper_formater.cli check-formats --results-dir /Volumes/Apple/code/tools/paper/backend/.data/sessions/2a12ac37-e2e7-49d1-9357-3dd10245d20b/artifacts --use-ai --providers deepseek-api --timeout 60
backend/scripts/setup_backend.sh --check
```

结果：真实 session 中该规则重跑为 `passed`、`failures=[]`；完整 rules 报告保持 AI 规则 `used=4`、无 blocked。

## 2026-05-28 真实 2a12ac37 英文关键词 target 丢失回归

同一真实 rules 链接继续反馈第 73 行有 `Key Words: movie recommendation; review community platform; Spring Boot framework; MySQL database; Java language`，但页面显示 `abstract_en_keywords_target_not_found`。修复仍在 `paper-formater`：结构树投影现在识别 `Key Words:` 作为英文关键词 target，Web 后端/前端不补规则语义。

真实重跑后 `abstract_en.format.keyword_separator` 已从 target missing 变成定位到 line/block 73 的真实格式问题，expected 为 `Keywords: movie recommendation; review community platform; Spring Boot framework; MySQL database; Java language`；英文关键词内容覆盖和关键词前空行规则均能命中 target。

验证：

```bash
PYTHONPATH=src python -m pytest tests/test_structure_tree_queries.py::StructureTreeQueriesTests::test_front_matter_projection_recognizes_key_words_keyword_line tests/test_rule_engine.py::RuleEngineTests::test_abstract_en_keywords_format_accepts_key_words_projection_from_structure_tree -q
PYTHONPATH=src python -m paper_formater.cli check-formats --results-dir /Volumes/Apple/code/tools/paper/backend/.data/sessions/2a12ac37-e2e7-49d1-9357-3dd10245d20b/artifacts --use-ai --providers deepseek-api --timeout 60
backend/scripts/setup_backend.sh --check
```

## 2026-05-28 真实章节结构 AI payload 压缩回归

本轮先回放 `paper_all/real.txt` 8 条真实 session：`failure_count=0`、`stage_mismatch_sessions=[]`、无 active task；剩余仍是 warning-only 人工输入项：`0d7e88d8...` 的参考文献正文引用，以及 `a0acabcf...` 的英文摘要关键词、签名图片和签名文本。没有修正后源 DOCX 或签名资产时，不在 Web 或 engine 中静默改正文/资产。

选择任务：完成 engine 侧“压缩结构候选不得包含全文正文”的最小回归。`paper-formater` 的章节结构整体 AI prompt 现在带 `holistic-prompt-compression.v1` 摘要，声明正文上下文只保留每个 owner 首尾段、正文只取首行并统计省略段数；FastAPI/React 无语义变更，只继续透传和展示 engine 产物。

验证：

```bash
PYTHONPATH=src python -m pytest tests/test_structure_holistic_review.py tests/test_structure_chapter_review.py -q
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 真实语义层 contract 回归

本轮先回放 `paper_all/real.txt` 8 条真实 session：`failure_count=0`、`stage_mismatch_sessions=[]`、无 active task；剩余仍是 warning-only 人工输入项：`0d7e88d8...` 的参考文献正文引用，以及 `a0acabcf...` 的英文摘要关键词、签名图片和签名文本。没有修正后源 DOCX 或签名资产时，不在 Web 或 engine 中静默改正文/资产。

选择任务：完成 engine 侧“通用 Markdown-like 节点与论文媒体标签保持区分”的最小回归。`paper-formater` 现在把 `figure_body`、`figure_caption`、`table_caption`、`formula_body`、`formula_caption` 等论文扩展标签归到独立 `thesis_media_label` 摘要层；Web 侧无语义变更，只能通过 `/api/engine-contract` 与结构摘要只读消费。

验证：

```bash
PYTHONPATH=src python -m pytest tests/test_structure_tree_queries.py tests/test_paper_structure_tree.py tests/test_structure_contract.py -q
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

## 2026-05-28 真实公式 paragraph_units 拆分回归

本轮先回放 `paper_all/real.txt` 8 条真实 session。`failure_count=0`、`stage_mismatch_sessions=[]`、无 active task；剩余仍是 warning-only 人工输入项：`0d7e88d8...` 的参考文献正文引用，以及 `a0acabcf...` 的英文摘要关键词、签名图片和签名文本。没有修正后源 DOCX 或签名资产时，本轮不在 Web 或 engine 中静默改正文/资产。

选择任务：完成 task list 中的 engine fixture，证明 public normalized-facts 里的正文旁 display formula 会在 `paragraph_units` 阶段拆为独立正文 unit 和公式 object unit。修复在 `paper-formater`，保留 `object_kind=formula` 的 media atom 类型与 `[formula:obj-...]` 投影；FastAPI/React 无语义变更。

验证：

```bash
PYTHONPATH=src python -m pytest tests/test_paragraph_units.py -q
PYTHONPATH=src python -m pytest tests/test_structure_contract.py tests/test_paper_structure_tree.py tests/test_paragraph_units.py -q
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

结果：engine paragraph unit 测试 24 项通过；结构契约/结构树/paragraph unit 组合测试 88 项通过；backend setup/engine contract drift 检查通过；真实 8-session 回放仍为 `failure_count=0`。

## 2026-05-28 真实 real.txt 阶段漂移回归

本轮先回放 `paper_all/real.txt` 8 条真实 session。所有 session、preview、generated-comparison、download、history 和 task timeline 检查均通过，`failure_count=0`；剩余只有 warning-only 人工输入项：`0d7e88d8...` 的参考文献正文引用，以及 `a0acabcf...` 的英文摘要关键词、签名图片和签名文本。

发现：`real.txt` 中 `a0acabcf...` 仍带 `stage=structure`、`47107fee...` 仍带 `stage=rules`，但后端恢复的 `current_stage/recommended_stage` 都已经是 `fixes`。这不是下载阻断，但会让后续自动化从旧阶段语义恢复真实任务。

处理：`backend/scripts/replay_real_sessions.py` 的摘要新增 `stage_mismatch_sessions`，只报告 link stage 与后端恢复 stage 的漂移，不把 warning-only 手工整改误判为失败；同时将 wrapper `real.txt` 中这两条链接改为 `stage=fixes`。

验证：

```bash
PYTHONPATH=backend python -m pytest backend/test/test_real_session_replay_script.py -q
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
python -m py_compile backend/scripts/replay_real_sessions.py backend/test/test_real_session_replay_script.py
backend/scripts/setup_backend.sh --check
```

结果：回放脚本测试 7 项通过；真实 8 session 回放 `failure_count=0`、`stage_mismatch_sessions=[]`；backend setup 与 engine contract drift 检查通过。后续仍需等待修正后源 DOCX 或签名资产后，再比较 `manual_resolution_source` post-checks。

## 2026-05-28 真实 451674ba 刷新闭环

本轮继续 `paper_all/real.txt` 真实回归，优先处理旧 session `451674ba-e796-4de6-870a-286665453874`：它仍停在 structure，旧 `chapter-structure-ai-review.json` 保留两个章节编号 blocker，但之前的 engine 修复已经证明同一 DOCX 用当前解析逻辑可得到正确第 4 章结构。

处理方式不是手工改旧 artifact，而是通过 FastAPI 编排重新提交同一 document `c6a8e73af579a6c1` 的 parse，生成新 session `b0fbe6a5-dec2-49d4-a02c-b957069b7b80`。新 session 使用当前 `paper-formater` 与真实 DeepSeek 结构复核，随后自动跑 rules、generate 和 generated-review；Web 侧没有新增章节语义解析。

结果：新 session 已进入 `current_stage=fixes` / `recommended_stage=fixes`；结构 gate ready，章节整体复核 `issue_count=0`，内容结构复核 44/44 `keep_current`；第 4 章结构为 `4.1 -> 4.1.1/4.1.2`、`4.2 -> 4.2.1...4.2.7`、`4.3 -> 4.3.1...4.3.3`；generated comparison 为 `unresolved_rule_count=0`、`new_failed_rule_count=0`，预览 `download_ready=true`，下载接口返回 200。

验证：

```bash
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_PARSE_AI_ENABLED=0 PAPER_WEB_STRUCTURE_AI_REVIEW_ENABLED=1 python - <<'PY'
from fastapi.testclient import TestClient
from app.main import app
client = TestClient(app)
resp = client.post('/api/documents/c6a8e73af579a6c1/parse', params={'token': 'qd2E4ASMWBNkCJLX_d9LUcvOdxu69JhM'})
print(resp.status_code, resp.json()['session_id'])
PY
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
backend/scripts/setup_backend.sh --check
```

`paper_all/real.txt` 已改为指向新 session `b0fbe6a5...&stage=fixes`，避免后续自动化继续围绕旧 structure artifact 重复排查。

## 2026-05-28 真实章节编号解析回归

本轮继续回归 `paper_all/real.txt`，选择 `451674ba-e796-4de6-870a-286665453874` 的 structure 阶段阻断。真实回放仍为 `failure_count=0`，但该 session 保留旧 `chapter-structure-ai-review.json`，当前页面仍停在 structure，未生成 DOCX 属于预期状态。

根因定位在 engine：真实 DOCX 的 `para-0277` 文本为 `4.1协同过滤推荐算法的核心思想以及算法逻辑`，但 Word 样式是 `heading 3`；旧 `chaptermap.v2` 先信样式，误把它当三级标题，导致 `para-0279` 与 `para-0304` 的整体章节复核出现两个需要人工确认的编号错位 blocker。

修复在 `paper-formater`：点分文本编号现在优先于错误 heading 样式，且 `4.2.管理员功能实现` 这种编号后多一个点的真实格式会解析为二级编号 `4.2`，但仍不会把 `4.1.1` 误截成 `4.1`。Web 侧没有新增语义解析。

验证：

```bash
PYTHONPATH=src python -m pytest tests/test_chapter_map_v2.py tests/test_structure_chapter_review.py -q
PYTHONPATH=src python -m paper_formater.cli build-structure --docx /Volumes/Apple/code/tools/paper/backend/.data/documents/c6a8e73af579a6c1/协同过滤推荐算法的电影推荐与评论社区平台-备\(9\).docx --student real-451674ba --output-dir /tmp/paper-451674ba-structure-after-heading-fix
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

结果：engine 结构测试 44 项通过；真实 DOCX 隔离重跑后第 4 章结构为 `4.1 -> 4.1.1/4.1.2`、`4.2`、`4.3`；backend setup/engine-contract 检查通过；8 条真实 session 回放 `failure_count=0`。后续需要用当前 engine 重新触发 `451674ba...` 的结构解析/复核并持久化新 artifact，然后再跑 rules/generate/download。

补充分析：`holistic:para-0304` 的远端详情仍来自旧 artifact，`source_paragraphs[0].node_number=4.1`、文本为 `4.2.管理员功能实现`，因此当前页面阻断仍然是合理的旧结构矛盾。直接用当前 `paper-formater` 模块重放同一份 `paragraph-units.json` 时，第 4 章已变为 `4.1 -> 4.1.1/4.1.2`、`4.2`、`4.3`，说明需要的是刷新 live session 的 parse/review artifact，而不是在 Web 中解释章节语义。

同轮在 engine 修正一个展示契约细节：旧 diff 的 `changed_fields` 把 before/after 同为 `section_heading` 的变化误报成 `role + title`，现在由 `paper-formater` 按实际 role、level、title 差异输出，纯标题/编号显示差异只会给前端 `["title"]`。

## 2026-05-28 真实结构阻断 diff 展示回归

本轮将 `paper_all/real.txt` 追加真实结构链接 `451674ba-e796-4de6-870a-286665453874`。真实 API 回放显示该 session 仍处于 `current_stage=structure`、`recommended_stage=structure`，结构 gate 被 `structure_review_pending` 阻断，`chapter_review_issue_count=2`，任务时间线已完成且无 active task。

阻断判断：当前阻断是 engine-owned 的章节结构 AI 复核结果。`chapter-structure-ai-review.json` 中两个 blocker 分别是 `holistic:para-0279` 和 `holistic:para-0304`，均为 `needs_human_review`、`requires_user_confirmation=true`，`structure_tree_compare.status=changed`，且 `diffs[].blocking=true`。它们都是同一自然段上的标题编号/标题文本差异：本地结构为 `4.1.1 协同过滤算法的核心思想` 与 `4.2.管理员功能实现`，AI 候选分别为 `4.1 协同过滤推荐算法的核心思想以及算法逻辑` 和 `4.2 管理员功能实现`。在未人工确认采用 AI 或保留本地结构前，阻断是正确的。

展示修复：前端 holistic 结构复核详情原本只展示 AI reason、目标 ID 和操作，没有使用已经存在的 `structure_tree_compare.before/after/diffs`，所以用户看到的信息不够，也会误以为没有 diff。本轮只在展示层补齐：整体结构复核建议现在展示“当前本地结构”“AI 候选结构”和差异摘要；engine diff 仍由 `paper-formater` 生成，React 不重新计算结构语义。

同时调整真实回放脚本：`stage=structure` 且 workflow 仍推荐停留在 structure 时，没有 generated comparison/download 属于预期状态，不再按 fixes 阶段交付失败处理。

验证：

```bash
PYTHONPATH=backend python -m pytest backend/test/test_real_session_replay_script.py
node frontend/test/workflow-ui-smoke.mjs
cd frontend && npm run build
python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
backend/scripts/setup_backend.sh --check
```

结果：脚本单测 6 项、workflow smoke 11 项、React/Vite build、backend setup/engine contract 检查均通过；真实 8 session 回放 `failure_count=0`。后续优先处理该 session 的人工确认/应用闭环：确认采用 AI 结构或保留本地结构后，重新跑规则检查。

## 2026-05-28 真实任务时间线回放回归

本轮先用 `backend/scripts/replay_real_sessions.py` 回放 `paper_all/real.txt` 7 条真实 session。session、preview、generated-comparison、download、document history 和新增的 task timeline 检查均返回 200，`failure_count=0`。剩余 warning-only 项仍为 `0d7e88d8...` 的参考文献正文引用人工整改，以及 `a0acabcf...` 的英文摘要关键词、签名图片和签名文本人工整改；均按 `ready_with_warnings` 放行下载。

选择任务：补齐真实回放脚本的任务时间线覆盖。脚本现在会请求 `/api/sessions/{id}/tasks`，输出 `task_count`、`active_task_count`、`interrupted_task_count` 和最近任务阶段，并把 queued/running 的 active 任务计入失败；历史 `interrupted/task_lease_expired` 只单独报告，不再误当作前端 active 状态。真实回放中 `a5c23c19...` 保留 1 个 2026-05-27 的 interrupted 结构复核任务，但 active 为 0，恢复、预览和下载链路不受影响。

验证：

```bash
PYTHONPATH=backend python -m pytest backend/test/test_real_session_replay_script.py
python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
backend/scripts/setup_backend.sh --check
```

结果：脚本单测 5 项通过，backend setup/engine contract 检查通过，真实 7 session 回放 `failure_count=0`。后续若仍没有修正后源 DOCX/签名资产，继续优先处理真实恢复链路中不需要人工内容输入的小型 contract 回归。

## 2026-05-28 真实恢复错误可见性回归

本轮先用 `backend/scripts/replay_real_sessions.py` 回放 `paper_all/real.txt` 7 条真实 session：session、preview、generated-comparison、download 和 document history 均返回 200，`failure_count=0`。剩余 warning-only 项仍为 `0d7e88d8...` 的 `manual_reference_citation_update`，以及 `a0acabcf...` 的英文摘要关键词、签名图片和签名文本人工整改；均按 `ready_with_warnings` 放行下载。

选择任务：固化恢复历史检查报告时陈旧 missing-session 错误的展示边界。前端现在把 `isStaleRestoredSessionError` 移到 `workflowSupport.ts` 并用可执行 smoke 覆盖：只有同时已有 session 和有效 preview 时，`session not found or expired` / `artifact not found: session.json` 才会从全局错误栏隐藏；其它 artifact 错误或 preview 尚未恢复时仍继续展示。React 只处理展示层错误可见性，不解释后端 session/task/artifact 语义。

验证：

```bash
node frontend/test/document-history-smoke.mjs
node frontend/test/workflow-ui-smoke.mjs
cd frontend && npm run build
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

结果：document history smoke、workflow UI smoke 11 项、React/Vite build、backend setup/engine contract 检查和真实 7 session 回放均通过，真实回放 `failure_count=0`。后续若仍没有修正后源 DOCX/签名资产，继续优先处理真实恢复链路中不需要人工内容输入的小型 contract 回归。

## 2026-05-28 真实 paragraph_units 恢复元数据回归

本轮先用 `backend/scripts/replay_real_sessions.py` 回放 `paper_all/real.txt` 7 条真实 session：session、preview、generated-comparison、download 和 document history 均返回 200，`failure_count=0`。剩余 warning-only 项仍为 `0d7e88d8...` 的 `manual_reference_citation_update`，以及 `a0acabcf...` 的英文摘要关键词、签名图片和签名文本人工整改；均按 `ready_with_warnings` 放行下载。

选择任务：让 session 恢复 payload 暴露 active paper-structure-tree 的 paragraph-unit artifact 元数据。`/api/sessions/{id}` 现在返回 `structure_artifact_metadata.active_paper_structure_tree`，只包含结构树来源、schema、`paragraph-units.json` 是否参与、以及 `media_split_candidates` / `media_bindings` / figure/table/formula group 的计数和来源字段；不返回候选明细、`proposed_units` 或正文片段。FastAPI 只做 artifact 元数据汇总，不解释段落或媒体语义。

验证：

```bash
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python -m unittest -v backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_session_restore_exposes_paragraph_unit_artifact_metadata_only
python -m py_compile backend/app/api/sessions.py backend/test/test_parse_progress_contract.py
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

结果：目标回归、py_compile、backend setup/engine contract 检查和真实 7 session 回放均通过；真实回放 `failure_count=0`。后续仍需等待修正后源 DOCX 或签名资产，才能完成 `a0acabcf...` 的 corrected-source rerun post-check 对比。

## 2026-05-28 真实人工 warning 回放诊断

本轮先用 `backend/scripts/replay_real_sessions.py` 回放 `paper_all/real.txt` 7 条真实 session：session、preview、generated-comparison、download 和 document history 均返回 200，`failure_count=0`。剩余 warning-only 项现在可在回放 JSON 中直接看到 engine-owned 人工整改分组：`0d7e88d8...` 为 `manual_reference_citation_update`，规则 `reference_entries.content.cited_in_body`；`a0acabcf...` 为 `manual_abstract_rewrite`、`signature_asset_import`、`signature_text_completion`，覆盖英文摘要关键词、签名图片和签名区文本。

选择任务：让真实回放报告记录人工整改类型、规则 ID 和 post-check，而不是只输出 warning 计数。`backend/scripts/replay_real_sessions.py` 现在从 generated comparison 的 `manual_resolution_plan.groups` 透传 `resolution_type`、`rule_ids`、`post_checks`、`allow_ai_suggestion`；这只是回归诊断输出，不在 FastAPI 或 React 中解释规则语义。

验证：

```bash
cd backend
PYTHONPATH=. python -m unittest discover -s test -p 'test_real_session_replay_script.py' -v
cd ..
python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
backend/scripts/setup_backend.sh --check
```

结果：回放脚本单测 5 项通过；真实 7 session 回放 `failure_count=0`，两个 warning session 均带人工整改分组和 post-check；backend setup/engine contract 检查通过。后续仍需等待修正后源 DOCX 或签名资产，才能完成 `a0acabcf...` 的 corrected-source rerun 对比。

## 2026-05-28 真实 engine-contract 漂移门禁回归

本轮先用 `backend/scripts/replay_real_sessions.py` 回放 `paper_all/real.txt` 7 条真实 session：session、preview、generated-comparison、download 和 document history 均返回 200，`failure_count=0`。剩余真实项仍是 `0d7e88d8...` 的 1 个参考文献正文引用人工 warning 和 `a0acabcf...` 的 5 个摘要/签名人工 warning，均按 `ready_with_warnings` 放行下载。

选择任务：固化 `/api/engine-contract` 的离线漂移门禁。`backend/scripts/setup_backend.sh --check` 现在调用 `backend/scripts/verify_engine_contract.py`：先只读构建 backend contract JSON，再交给 engine-owned `compare-generated-format-locator-attribution-markdown-display-contract` 与 `compare-generated-format-manual-resolution-plan-contract` 校验 hash 和字段形状。FastAPI 不解析 generated-format artifact 或规则语义；漂移失败只作为 setup/check 门禁暴露。

验证：

```bash
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python -m unittest -v backend.test.test_engine_contract_script backend.test.test_engine_contract
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

结果：新增脚本/engine contract 回归 4 项通过；setup check 中 locator display 11 字段、manual resolution plan 14 字段均 `match`；真实 7 session 回放 `failure_count=0`。后续若仍没有修正后源 DOCX/签名资产，继续优先处理真实恢复链路中不需要人工内容输入的小型 contract 回归。

## 2026-05-28 真实 stale 链接错误契约回归

本轮先用 `backend/scripts/replay_real_sessions.py` 回放 `paper_all/real.txt` 7 条真实 session：session、preview、generated-comparison、download 和 document history 均返回 200，`failure_count=0`。剩余真实项仍是 `0d7e88d8...` 的 1 个参考文献正文引用人工 warning 和 `a0acabcf...` 的 5 个摘要/签名人工 warning，均按 `ready_with_warnings` 放行下载。

选择任务：固化 stale session link 的预览/下载错误契约。后端 session 授权现在在 session 仍存在但 document 记录已丢失时，把底层 `document.json` 缺失归一为稳定的 `session not found or expired`，避免 `/preview` 和 `/download` 把存储文件名或 artifact 细节泄露给前端。FastAPI 只做 session/document 状态和 token 授权编排，不解释 engine artifact 语义。

验证：

```bash
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python -m unittest -v backend.test.test_generated_delivery_contract
python -m py_compile backend/app/storage/filesystem.py backend/test/test_generated_delivery_contract.py
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

结果：generated delivery 契约 5 项、py_compile、backend setup/engine contract 检查和真实 7 session 回放均通过，真实回放 `failure_count=0`。后续继续优先处理 `real.txt` 恢复链路中不需要人工源稿/签名资产的小型 API/UI/contract 回归。

## 2026-05-28 真实结构页自然段落证据展示回归

本轮先用 `backend/scripts/replay_real_sessions.py` 回放 `paper_all/real.txt` 7 条真实 session：session、preview、generated-comparison、download 和 document history 均返回 200，`failure_count=0`。剩余真实项仍是 `0d7e88d8...` 的 1 个参考文献正文引用人工 warning 和 `a0acabcf...` 的 5 个摘要/签名人工 warning，均按 `ready_with_warnings` 放行下载。

选择任务：固化结构页对自然段落证据规模的只读展示。后端 `/api/engine-contract` 已经只读透传 engine-owned `paragraph_units` 摘要，前端现在把该 contract 传入结构页并展示 schema、拆分模型、边界源、独立对象、禁止项和计数字段。React 只消费后端汇总，不解析 `paper_structure_tree` artifact 或正文内容。

验证：

```bash
node frontend/test/workflow-ui-smoke.mjs
cd frontend && npm run build
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

结果：workflow UI smoke 11 项、React/Vite build、backend setup/engine contract 检查和真实 7 session 回放均通过，真实回放 `failure_count=0`。后续继续优先处理 `real.txt` 恢复链路中不需要人工源稿/签名资产的小型 API/UI/contract 回归。

## 2026-05-28 真实生成产物缺失下载门禁展示回归

本轮先用 `backend/scripts/replay_real_sessions.py` 回放 `paper_all/real.txt` 7 条真实 session：session、preview、generated-comparison、download 和 document history 均返回 200，`failure_count=0`。剩余真实项仍是 `0d7e88d8...` 的 1 个参考文献正文引用人工 warning 和 `a0acabcf...` 的 5 个摘要/签名人工 warning，均按 `ready_with_warnings` 放行下载。

选择任务：固化前端下载页对后端硬门禁 `generated_docx_missing` 的展示。后端已有回归证明“复检比较已清但 generated DOCX 产物缺失”必须阻断下载；前端现在把 `preview.summary.download_block_reason` 传入下载状态面板，显示“生成产物缺失”，并明确即使生成稿复检已清，也必须重新生成或恢复产物后才能下载。React 只展示后端交付门禁，不推断 generated comparison 或 artifact 语义。

验证：

```bash
node frontend/test/workflow-ui-smoke.mjs
cd frontend && npm run build
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python -m unittest -v backend.test.test_generated_delivery_contract.GeneratedDeliveryContractTests.test_download_blocks_when_comparison_is_clear_but_generated_docx_is_missing
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

结果：workflow UI smoke 11 项、React/Vite build、目标后端交付门禁回归、backend setup/engine contract 检查和真实 7 session 回放均通过，真实回放 `failure_count=0`。后续继续优先处理 `real.txt` 恢复链路中不需要人工源稿/签名资产的小型 API/UI/contract 回归。

## 2026-05-28 真实分享链接恢复选中回归

本轮先用 `backend/scripts/replay_real_sessions.py` 回放 `paper_all/real.txt` 7 条真实 session：session、preview、generated-comparison、download 和 document history 均返回 200。剩余真实项仍是 `0d7e88d8...` 的 1 个参考文献正文引用人工 warning 和 `a0acabcf...` 的 5 个摘要/签名人工 warning，均按 `ready_with_warnings` 放行下载。

选择任务：固化前端分享链接恢复的 selected session 契约。后端 document history 已支持 `selected_session_id`，前端现在在恢复 `?document_id=...&session_id=...&stage=fixes` 时把该 session 透传给 `/api/documents/{document_id}/sessions`，并用后端确认的 selected session 更新本地历史 `last_session_id`，避免 document history 加载后回落到最新报告。React 只处理恢复/选中状态，不解释 session 或 engine 语义。

验证：

```bash
node frontend/test/document-history-smoke.mjs
node frontend/test/workflow-ui-smoke.mjs
cd frontend && npm run build
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

结果：document history smoke、workflow UI smoke 11 项、React/Vite build、backend setup/engine contract 检查和真实 7 session 回放均通过，真实回放 `failure_count=0`。后续若仍没有修正后源 DOCX/签名资产，继续优先处理真实恢复链路中的小型 UI/API/contract 回归。

## 2026-05-28 真实人工整改 plan contract 摘要回归

本轮先用 `backend/scripts/replay_real_sessions.py` 回放 `paper_all/real.txt` 7 条真实 session：session、preview、generated-comparison、download 和 document history 均返回 200。剩余真实项仍是 `0d7e88d8...` 的 1 个参考文献正文引用人工 warning 和 `a0acabcf...` 的 5 个摘要/签名人工 warning，均按 `ready_with_warnings` 放行下载。

选择任务：固化 `manual_resolution_plan` 的 engine-owned contract 摘要。`paper-formater` 新增 `build-generated-format-manual-resolution-plan-contract`，声明 JSON/Markdown 输出、状态值、分组字段、`rule_ids` / `post_checks` 列表字段、post-check 来源和 canonical hash；后端 `/api/engine-contract` 只读透传该摘要，前端规则库诊断页只显示摘要，不解析 generated-format artifact 或规则语义。

验证：

```bash
PYTHONPATH=src python -m pytest tests/test_generated_format_compare.py::GeneratedFormatCompareTest::test_manual_resolution_plan_contract_exports_group_and_post_check_shape tests/test_generated_format_compare.py::GeneratedFormatCompareTest::test_manual_resolution_plan_groups_manual_generated_actions -q
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python -m unittest -v backend.test.test_engine_contract.BackendEngineContractTests.test_engine_contract_endpoint_returns_summary_only
node frontend/test/workflow-ui-smoke.mjs
npm run build
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

结果：目标 engine/backend/frontend 检查、React/Vite build、backend setup/engine contract 检查和真实 7 session 回放均通过，真实回放 `failure_count=0`。后续仍优先等待或接入修正后源 DOCX/签名资产，再用 `manual_resolution_source` 对照 post-checks 做真实后验收。

## 2026-05-28 真实回归 TestClient 脚本化

本轮先用新增 `backend/scripts/replay_real_sessions.py` 回放 `paper_all/real.txt` 7 条真实 session：session、preview、generated-comparison、download 和 document history 均返回 200。`0d7e88d8...` 仍是 1 个参考文献正文引用人工 warning，`a0acabcf...` 仍是 5 个摘要/签名人工 warning；两者均为源 DOCX/签名资产人工输入问题，当前按 `ready_with_warnings` 放行下载，其余 session clear。

选择任务：把每轮临时复制的真实 TestClient 回放固化为后端脚本和轻量单测。脚本只验证恢复、预览、生成稿复检、下载授权和 document history 选中 session 链接，不解释规则语义；warning-only 人工整改仍不算回放失败，HTTP 错误或 history 未选中才失败。

验证：

```bash
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python -m unittest -v backend.test.test_real_session_replay_script
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python backend/scripts/replay_real_sessions.py --real-txt /Volumes/Apple/code/tools/paper_all/real.txt
```

结果：脚本单测 3 项通过，真实 7 session 回放 `failure_count=0`。后续自动化可直接复用该脚本作为真实回归入口；若仍无修正后源 DOCX/签名资产，继续处理真实恢复链路中可验证的小型 contract 回归。

## 2026-05-28 真实历史恢复陈旧错误展示回归

本轮先用本地 TestClient 回放 `paper_all/real.txt` 7 条真实 session：session、preview、generated-comparison、download 和 document history 均返回 200。剩余真实问题仍是 `0d7e88d8...` 的参考文献正文引用人工 warning 和 `a0acabcf...` 的摘要/签名人工 warning；没有修正后源 DOCX 或签名资产前，Web 不自动改正文或生成资产。

选择任务：补齐前端历史恢复 smoke，覆盖预览已恢复后陈旧 `session not found or expired` / `artifact not found: session.json` 错误不再继续占据全局错误栏。前端现在只在已有 session 且 preview 已成功恢复时隐藏这类陈旧恢复错误；其它错误仍照常展示。React 只做展示层错误收敛，不解释后端 session 状态或 engine artifact 语义。

验证：

```bash
node frontend/test/workflow-ui-smoke.mjs
node frontend/test/document-history-smoke.mjs
npm run build
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python <real.txt TestClient replay>
```

结果：workflow UI smoke 11 项、document history smoke、React/Vite build、backend setup/engine contract 检查和真实 7 session 回放均通过。任务池已补充下一批小型 engine/backend/frontend 契约切片；下次若仍没有修正后源 DOCX，继续优先处理真实恢复链路中的小型 contract 回归。

## 2026-05-28 真实人工整改后验收展示回归

本轮先用本地 TestClient 回放 `paper_all/real.txt` 7 条真实 session：session、preview、generated-comparison、download 和 document history 均返回 200。`a0acabcf...` 仍是 5 个摘要/签名源稿或资产 warning，当前没有修正后源 DOCX 可继续真实重传；其它 session 均可恢复并下载。

选择任务：补齐修正后源 DOCX 重传后的前端后验收展示。后端已在 `/api/sessions/{session_id}` 暴露 `manual_resolution_followup`，前端现在把该只读 contract 带入生成/下载 workflow，并显示源人工项数量、已清理/仍剩余规则、生成稿新增规则/结构计数和 post-check 列表。React 不解释摘要、签名、参考文献规则语义，只展示后端对照结果。

验证：

```bash
node frontend/test/generation-lib-smoke.mjs
node frontend/test/workflow-ui-smoke.mjs
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python -m unittest -v backend.test.test_manual_resolution_followup_contract
npm run build
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python <real.txt TestClient replay>
```

结果：generation-lib smoke、workflow UI smoke 11 项、manual resolution follow-up 后端契约 2 项、React/Vite build 和真实 7 session 回放通过。后续若仍没有修正后源 DOCX/签名资产，继续优先处理真实恢复链路中不需要人工内容输入的小型契约回归。

## 2026-05-28 真实人工整改 warning 展示回归

本轮先用本地 TestClient 回放 `paper_all/real.txt` 7 条真实 session：session、preview、generated-comparison、download 和 document history 均返回 200。`0d7e88d8...` 仍为 1 个参考文献正文引用人工 warning，`a0acabcf...` 仍为 5 个摘要/签名人工 warning；两者 `download_ready=true`、`download_block_reason=ready_with_warnings`，其余 session 为 ready。

选择任务：补齐前端生成/下载页对 warning-only 人工整改与 blocking 人工整改的展示契约。人工整改路径在后端已允许下载时显示“建议人工核对”和非阻断状态；只有后端预览未授权下载时才显示“待人工处理”的阻断状态。React 仍只读消费后端 `preview.summary.download_ready` 与 engine/backend 透出的 `manual_resolution_plan`，不解释摘要、签名或参考文献规则语义。

验证：

```bash
node frontend/test/workflow-ui-smoke.mjs
node frontend/test/generation-lib-smoke.mjs
npm run build
backend/scripts/setup_backend.sh --check
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python <real.txt TestClient replay>
```

结果：workflow UI smoke 11 项、generation-lib smoke、React/Vite build 和 backend setup/engine contract 检查均通过；真实 7 session 仍可恢复、预览和下载。后续若没有修正后源 DOCX/签名资产，继续优先选择真实恢复链路中的小型展示/API/engine contract 回归。

## 2026-05-28 真实 interrupted 结构复核任务恢复回归

本轮先回放 `paper_all/real.txt` 7 条真实 session：session、preview、generated-comparison、download 和 document history 恢复均返回可用。`0d7e88d8...` 仍为 1 个参考文献正文引用人工 warning，`a0acabcf...` 仍为 5 个摘要/签名人工 warning；两者均是源 DOCX/签名资产人工输入问题，后端按 `ready_with_warnings` 放行下载，未发现新的生成稿阻断。

选择任务：固化历史结构复核 worker 被 lease 标记为 `interrupted` 后不能继续覆盖 engine-ready artifact 的恢复契约。新增后端回归创建真实 `run_structure_ai_review_batch` interrupted task record，并验证 `/api/session_utils.workflow_stage_state` 仍信任 engine workflow 的 clean structure gate、开放 rules 阶段。FastAPI 只做任务状态和 engine artifact 合并，不解释结构语义。

验证：

```bash
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python -m unittest -v backend.test.test_workflow_stage_state_contract.WorkflowStageStateContractTests.test_engine_ready_structure_state_ignores_interrupted_review_task_record
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python <real.txt TestClient replay>
```

结果：目标回归通过；真实 7 session 回放均可恢复、预览和下载。后续若仍没有修正后源 DOCX/签名资产，继续优先选择真实恢复链路中可验证的后端/前端小契约。

## 2026-05-28 真实历史恢复链接回归

本轮先回放 `paper_all/real.txt` 7 条真实 session：session/preview/generated-comparison/download 均返回可用；`0d7e88d8...` 仍为 1 个参考文献正文引用人工 warning，`a0acabcf...` 仍为 5 个摘要/签名人工 warning，均按 `ready_with_warnings` 放行下载，未发现新的生成稿阻断。

选择任务：补齐 document-level 历史恢复 endpoint 对真实分享 URL 的链接契约。`/api/documents/{document_id}/sessions` 现在可接收 `selected_session_id`，校验该 session 属于当前 document，并返回带 token 的 `document` / `sessions` / `selected_session` API links；每个 session 摘要也带只读 `links.session`。FastAPI 只负责 token/归属校验和链接编排，不解释 session 状态或 engine 语义。

验证：

```bash
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python -m unittest -v backend.test.test_history_restore_performance_contract.HistoryRestorePerformanceContractTests.test_document_sessions_returns_tokenized_links_for_selected_session
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python <real.txt document sessions TestClient replay>
```

结果：目标回归通过；真实 7 条 `document_id + token + session_id` 链接均返回 200，并返回对应 selected session link。后续若没有修正后源 DOCX，继续优先固化真实恢复链路中可验证的小型 API/UI 契约。

## 2026-05-28 真实人工整改重传后验收回归

本轮先按 `paper_all/real.txt` 回放 7 条真实 session：preview/download 均返回 200。`0d7e88d8-6331-40f2-90bf-5c45fa9caeb0` 仍为 1 个参考文献正文引用人工 warning，`a0acabcf-9eb3-48d9-854f-4f429cad8f8e` 仍为 5 个摘要/签名人工 warning；两者 `generated_comparison_blocking_count=0`，后端按 `ready_with_warnings` 放行下载。没有修正后源 DOCX 或签名资产前，Web 不自动改正文或生成签名。

选择任务：补齐修正后源 DOCX 重传的后端后验收摘要。上传/重复文件新建检查报告时已持久化 `manual_resolution_source`，现在 `/api/sessions/{session_id}` 恢复新 session 时会只读输出 `manual_resolution_source` 和 `manual_resolution_followup`：用源人工整改组的 `rule_ids` / `post_checks` 对照当前 generated comparison，标记 `clear`、`manual_actions_remaining`、`generated_rules_new_failures` 或结构不一致。FastAPI 只做 session/artifact 状态对比，不解释摘要、签名或参考文献规则语义。

验证：

```bash
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python -m unittest -v backend.test.test_manual_resolution_followup_contract backend.test.test_workflow_stage_state_contract.WorkflowStageStateContractTests.test_session_endpoint_preserves_manual_resolution_rules_and_post_checks
python -m py_compile backend/app/api/sessions.py backend/test/test_manual_resolution_followup_contract.py
backend/scripts/setup_backend.sh --check
```

结果：目标后端恢复契约 3 项通过，真实 `a0acabcf...` 恢复仍无 `manual_resolution_source`（尚未真实重传修正稿），preview 为 `preview_item_count=160`、`download_ready=true`、`ready_with_warnings`。下次若有修正后源 DOCX，应优先用该 `manual_resolution_followup` 对照原人工整改规则号和 post-check，判断摘要/签名/引用整改是否已清理。

## 2026-05-28 真实预览块数恢复 smoke 回归

本轮先回放 `paper_all/real.txt` 7 条真实 session：session/preview/generated-comparison/download 均返回可用。`0d7e88d8...` 保持 1 个参考文献正文引用人工 warning，`a0acabcf...` 保持 5 个摘要/签名人工 warning；二者 `new_failed_rule_count=0` 且后端按 `ready_with_warnings` 允许下载。这些剩余项需要修正源 DOCX 或导入签名资产，不在 Web 层静默改正文或生成资产。

选择任务：固化真实 generated session 恢复后在线预览不为空的前端 smoke。生成/下载面板现在只读展示后端 `preview.summary.preview_item_count`，交付状态条和下载状态卡都显示“在线预览”块数，避免以后 API 允许下载但页面恢复预览计数丢失。React 不解析结构树 artifact，不判断论文语义。

验证：

```bash
node frontend/test/workflow-ui-smoke.mjs
npm run build
backend/scripts/setup_backend.sh --check
```

结果：workflow UI smoke、React/Vite build 和 backend setup/engine contract 检查均通过。后续若仍没有修正后源 DOCX/签名资产，继续优先补真实恢复链路中的小型 UI/API 回归。

## 2026-05-28 真实新增失败下载门禁回归

本轮先回放 `paper_all/real.txt` 7 条真实 session：preview/download 均返回 200。`0d7e88d8...` 仍是 1 个参考文献正文引用人工 warning，`a0acabcf...` 仍是 5 个摘要/签名人工 warning；两者 `new_failed_rule_count=0`，后端继续允许 `ready_with_warnings` 下载。

发现：后端 delivery gate 将 `new_failed_rule_count` 归入 warning 计数，理论上会让生成稿新增规则失败在已有 DOCX 时被放行下载。修复后 `new_failed_rule_count` 进入 blocking 计数；只有源稿与生成稿共同存在、且由 engine 标成 manual resolution 的 unresolved/manual actions 才作为 warning 放行。FastAPI 只做交付门禁分类，不解释规则语义。

验证：

```bash
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline python -m unittest -v backend.test.test_generated_delivery_contract
python -m py_compile backend/app/services/generated_delivery.py backend/test/test_generated_delivery_contract.py
```

结果：generated delivery 契约 4 项通过，真实 7 session 回放仍保持当前交付状态。后续若真实 generated review 出现 `generated_rules_new_failures`，下载应返回 `generated_comparison_blocking`，而不是 `ready_with_warnings`。

## 2026-05-28 真实确认结构树 range 预览恢复回归

本轮先回放 `paper_all/real.txt` 7 条真实 session：preview/download 均返回 200。`0d7e88d8...` 保持 1 个参考文献正文引用人工 warning，`a0acabcf...` 保持 5 个摘要/签名人工 warning；这些仍需要人工修正源 DOCX 或导入签名资产，Web 层不自动改正文或生成资产。

选择任务：固化 `a0acabcf...` 已暴露过的确认结构树预览恢复路径。后端新增回归覆盖历史 session 只持久化 `structure_application.paper_structure_tree_path`，结构树节点没有 `source_refs`、仅有 `range.start_block/end_block` 时，preview 仍用确认后结构树恢复内容和块号，并保持下载门禁由 generated DOCX 状态决定。FastAPI 只做 session/artifact 恢复展示，不解释论文结构语义。

验证：

```bash
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 python -m unittest -v backend.test.test_preview_recovery_contract
```

结果：新增 preview recovery 回归 1 项通过。后续继续 `real.txt:a0acabcf...` 的修正后源 DOCX 重传/签名资产导入闭环；没有修正后源稿前，优先处理真实路径中可固化的恢复、交付和展示契约小任务。

## 2026-05-28 真实下载门禁缺失产物回归

本轮先回放 `paper_all/real.txt` 7 条真实 session：preview/download 均返回 200。`0d7e88d8...` 保持 1 个正文引用人工整改 warning，`a0acabcf...` 保持 5 个摘要/签名人工整改 warning；二者均为源稿内容/资产输入，不在 Web 层自动改正文或生成签名。

选择任务：补后端下载授权回归，覆盖 generated comparison 已 clear 但 `generated-docx-batch.json` 指向的 DOCX 文件缺失的情况。此前 `/download` 会先被底层文件查找抛出 404，绕过交付门禁；现在先判断产物存在，再统一返回结构化 409，`code=generated_docx_missing`、`reason=generated_docx_missing`。FastAPI 只负责交付状态与授权错误一致性，不解释 engine 复检语义。

验证：

```bash
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline python -m unittest -v backend.test.test_generated_delivery_contract
```

结果：generated delivery 后端契约 3 项通过。后续继续真实队列；若没有人工修正源 DOCX，优先补已观察真实路径的恢复/下载/UI smoke 小回归。

## 2026-05-28 真实结构复核恢复摘要回归

本轮继续真实回放 `paper_all/real.txt` 第一条 fixes session `d7ef3b03-4e21-428b-b375-c64163128077`。发现 workflow stage state 已正确清掉 stale nested `content_review`，但 `/api/sessions/{session_id}` 的公开 `session.structure_ai_review_gate.summary` 仍直接摘要持久化 session gate，导致 reload 后还能看到旧 `content_review.issue_count=1`。

处理：后端 session 恢复摘要现在在 workflow structure gate 已 ready 且章节/内容复核 issue 均为 0 时，同步清理公开 `structure_ai_review_gate.summary` 中的旧 `chapter_review` / `content_review` 嵌套摘要和 issue 计数，并保留 `resolved_issue_count` 审计。FastAPI 只做状态恢复展示一致性，不解释 engine 结构语义。

验证：

```bash
python -m unittest -v backend.test.test_workflow_stage_state_contract.WorkflowStageStateContractTests.test_session_reload_clears_stale_nested_review_summary backend.test.test_workflow_stage_state_contract.WorkflowStageStateContractTests.test_engine_ready_structure_state_removes_stale_nested_review_issues backend.test.test_workflow_stage_state_contract.WorkflowStageStateContractTests.test_structure_confirmation_clears_stale_engine_chapter_issue_summary
python -m py_compile backend/app/api/sessions.py backend/app/api/session_utils.py
backend/scripts/setup_backend.sh --check
```

真实 `d7ef3b03...` API 回放：`session.structure_ai_review_gate.summary.content_review` 已移除，`content_issue_count=0`、`chapter_content_review_issue_count=0`；preview 返回 `preview_ready`、`download_ready=true`、`generated_rules_compared`、`preview_item_count=127`，下载接口返回 200。

## 2026-05-28 真实同块图题绑定 fixture 回归

本轮先回放 `paper_all/real.txt` 7 条真实 session，preview/download 均返回 200。`0d7e88d8...` 仍是 1 个正文引用人工 warning，`a0acabcf...` 仍是 5 个摘要/签名人工 warning；没有修正后源 DOCX 前，Web/engine 都不自动改正文或生成签名资产。

选择任务：`47107fee-f6e1-4398-a357-d0faf45eca04` 当前已 clear，本轮补 engine fixture 固化同块 `object_ref + 图题文本` 的真实形状。`paper-formater` 现在有回归覆盖：结构树投影将该形状提升为 `figure_caption`，保留 `图标题` 样式、run 级 `图标题 字符` 证据和 `image_count`，并让图题样式规则与图题绑定规则继续通过 `figure_groups+media_bindings`。同轮把中文摘要西文字体旧测试对齐当前 `fail_on_style_conflict=true` 契约。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater
PYTHONPATH=src python -m pytest tests/test_rule_engine.py -q
PYTHONPATH=src python -m pytest tests/test_format_rule_targets.py::FormatRuleTargetTest::test_latin_font_rule_rejects_run_style_conflict_even_when_run_is_times tests/test_structure_tree_queries.py::StructureTreeQueriesTests::test_project_content_map_promotes_content_sequence_caption_with_object_ref tests/test_structure_tree_queries.py::StructureTreeQueriesTests::test_generation_items_project_style_and_style_rfonts_from_structure_tree -q
cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

结果：规则引擎 68 项和目标结构查询/字体契约 3 项通过；真实 7 session API 回放仍可预览/下载；backend setup/engine contract 检查通过。

## 2026-05-28 真实公式题注复检定位归因回归

本轮先回放 `paper_all/real.txt` 7 条真实 session，preview/download 均返回 200。`5dc817de-92c9-49d8-b265-831a309425ef` 已 clear：`unresolved_rule_count=0`、`new_failed_rule_count=0`、`manual_resolution_plan.status=clear`；`0d7e88d8...` 仍有 1 个正文引用人工 warning，`a0acabcf...` 仍有 5 个摘要/签名人工 warning。

处理边界：本轮代码改动在 `paper-formater`，为 `formula_caption.numbering.chapter_sequence` 等题注编号规则补结构化 locator evidence，并让生成稿复检的 resolved/repair report 透传 `locator_attribution`。FastAPI/React 继续只读展示 engine contract，不解析 failure 字符串、不自动改正文或生成签名资产。

验证：

```bash
cd /Volumes/Apple/code/tools/paper-formater
python -m pytest tests/test_caption_heading_and_format.py tests/test_generated_format_compare.py -q
python -m py_compile src/paper_formater/rules/format_rules.py src/paper_formater/generation/generated_format_compare.py
cd /Volumes/Apple/code/tools/paper
backend/scripts/setup_backend.sh --check
```

结果：目标 engine 测试 63 项通过；真实 7 session API 回放均可预览/下载；backend setup/engine contract 检查通过。下一轮继续真实 warning 队列，若没有修正后源 DOCX，则优先选择不需要人工内容输入的 engine contract 小任务。

## 2026-05-28 真实参考文献人工整改历史恢复回归

本轮先回放 `paper_all/real.txt` 7 条真实 session，preview/download 均返回 200。`0d7e88d8-6331-40f2-90bf-5c45fa9caeb0` 仍有 1 个 `reference_entries.content.cited_in_body` 人工源稿整改 warning，`a0acabcf-9eb3-48d9-854f-4f429cad8f8e` 仍有 5 个摘要/签名人工 warning；这些项都不在 Web 层自动改正文或生成资产。

发现：从历史会话恢复时，`/api/sessions/{session_id}` 的轻量 generated comparison 摘要把 `manual_resolution_plan.groups[].rule_ids` 和 `post_checks` 压成 `{count: n}`。前端从历史报告恢复时能看到“人工补齐正文引用”动作，但缺少规则号和后验收门禁，用户无法核对本次人工整改成功标准。

处理：后端生成复检摘要现在对白名单字段 `rule_ids` / `post_checks` 保留字符串数组；仍对其它大列表做计数摘要，避免恢复 payload 膨胀。前端 generation-lib smoke 补充参考文献人工整改组断言，React 仍只读展示 engine/backend 透出的规则号与 post-check，不解释参考文献规则语义。

验证：

```bash
python -m unittest -v backend.test.test_workflow_stage_state_contract.WorkflowStageStateContractTests.test_session_endpoint_preserves_manual_resolution_rules_and_post_checks backend.test.test_workflow_stage_state_contract.WorkflowStageStateContractTests.test_session_endpoint_preserves_generated_structure_issue_details
node frontend/test/generation-lib-smoke.mjs
npm run smoke:workflow
backend/scripts/setup_backend.sh --check
```

真实 `0d7e88d8...` 恢复回放返回 `rule_ids=["reference_entries.content.cited_in_body"]`、post-check 为 `body_citation_present_after_manual_fix` / `rerun_same_format_rule` / `compare_generated_format_new_failed_zero`，preview 仍为 `download_ready=true`、`ready_with_warnings`，下载返回 1436834 bytes。后续继续按任务池处理 `5dc817de...` 公式题注规范化生成后验收 fixture。

## 2026-05-28 真实人工整改重传上下文回归

本轮继续回放 `paper_all/real.txt` 中 `a0acabcf-9eb3-48d9-854f-4f429cad8f8e`。当前真实 preview/download 均返回 200，`download_block_reason=ready_with_warnings`，generated comparison 保持 5 项 manual resolution warning、0 个新增问题、0 个结构阻断；这些项仍是摘要/签名文本/签名图片的人工源稿输入，不在 Web 层自动改写正文或生成签名资产。

发现：前端已有“上传修正后的源 DOCX”入口，但新上传或重复文件新建检查报告时，后端 session 没有持久化“这次重传来自哪个 generated comparison 的人工整改计划”。后续无法把修正后解析/规则/生成/复检结果和原人工整改组建立审计关系。

处理：后端上传和 `document parse` 入口现在可接收只读 `manual_resolution_source_session_id` 上下文，验证源 session token 后，把 engine 输出的 `manual_resolution_plan` 压缩保存到新 session 的 `manual_resolution_source`；task context 只记录 source session 和人工项数量，不写入 token。前端从生成复检页进入重传时随上传/重复文件新建报告传递该上下文。边界保持：React 不解释规则语义，FastAPI 只做 session/task 持久化，engine contract 仍来自 `paper-formater`。

验证：

```bash
python -m unittest -v backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_manual_generated_remediation_upload_persists_source_context backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_manual_generated_remediation_parse_persists_source_context_for_duplicate_document backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_upload_document_auto_starts_check_report_parse_task
npm run smoke:workflow
npm run build
backend/scripts/setup_backend.sh --check
```

真实 `a0acabcf...` 回放仍为 `item_count=226`、`preview_item_count=160`、`download_ready=true`、`ready_with_warnings`，下载返回 2410467 bytes。后续继续优先做修正后源 DOCX 的后验收闭环：用 `manual_resolution_source` 对照新会话的规则/生成复检结果，证明摘要/签名资产 post-check 被清理或继续提示。

## 2026-05-28 真实 warning-only 下载恢复回归

本轮先按 `paper_all/real.txt` 回放 7 条真实 session。当前 preview/download 均返回 200；其中 `0d7e88d8-6331-40f2-90bf-5c45fa9caeb0` 和 `a0acabcf-9eb3-48d9-854f-4f429cad8f8e` 保持 `download_ready=true`、`download_block_reason=ready_with_warnings`，剩余项为人工源稿内容/资产 warning，不在 Web 层自动改写正文或生成签名资产。

处理：补充后端回归，确认 preview 从 `generated-format-comparison.json` hydrate warning-only comparison 后，不仅当次允许下载，还会把最新 `generated_rules_unresolved` 状态、comparison path 和 warning 摘要保存回 `session.json`。FastAPI 仍只做 artifact/session 持久化一致性；engine 语义和人工整改分类继续由 `paper-formater` 输出。

验证：

```bash
python -m unittest -v backend.test.test_generated_delivery_contract
backend/scripts/setup_backend.sh --check
```

后续：继续优先做 `a0acabcf...` 的受控源 DOCX 重传/签名资产导入闭环；当前真实任务无下载阻断。

## 2026-05-28 真实预览内容恢复回归

本轮继续回放 `paper_all/real.txt` 中 `a0acabcf-9eb3-48d9-854f-4f429cad8f8e`。真实 preview/download 结果为 `download_ready=true`、`download_block_reason=ready_with_warnings`、`generated_comparison_warning_count=5`，下载接口返回 200；剩余项仍是摘要/签名类人工输入 warning，不在 Web 层自动改写正文或生成签名资产。

发现：preview API 虽返回 200，但 `item_count=0`、`preview_item_count=0`，页面在线预览为空。根因是后端 preview 只遍历带 `source_refs` 的结构树内容节点，而真实新结构树主要通过 `range.start_block/end_block` 保留块定位。后端现在在 `source_refs` 不存在时使用结构树 `range` 做展示 fallback，只恢复预览内容，不解释论文语义。

前端同时把人工整改卡片和下载结论改为跟随后端 preview 的 `download_ready` / `generated_comparison_blocking_count`：后端允许下载时显示 warning，后端未授权下载时显示交付门禁，避免固定写死“人工项不阻断下载”。

验证：

```bash
python -m unittest -v backend.test.test_generated_delivery_contract
npm run smoke:workflow
npm run build
backend/scripts/setup_backend.sh --check
```

真实 `a0acabcf...` 预览回放恢复为 `item_count=226`、`preview_item_count=160`，下载仍为 `ready_with_warnings`。后续继续优先做受控签名资产导入/摘要改写审批闭环。

## 2026-05-28 真实 structure-ready 全流程回归

本轮继续跑 `paper_all/real.txt` 中两个停在 `structure_ready` 的真实 session。`0d7e88d8-6331-40f2-90bf-5c45fa9caeb0` 已通过后端 API 完成规则检查、生成、生成稿复检和预览；模板生成清掉 5 类源稿格式问题，剩余 `reference_entries.content.cited_in_body` 是源稿与生成稿共同的 `missing_body_citation:[1]`。`a5c23c19-6803-4cbc-a90d-abb170cc54e0` 完整链路清空，preview 返回 `download_ready=true`、`download_block_reason=ready`。

处理边界：本轮代码改动在 `paper-formater`，把参考文献引用缺口标成 engine-owned `manual_reference_citation_update` 人工路径；FastAPI 和 React 仍只透传 generated comparison/manual plan，不自动补正文引用或删除参考文献。

验证：

```bash
PAPER_WEB_TASK_BACKEND=inline python <TestClient replay for 0d7e... and a5c...>
cd /Volumes/Apple/code/tools/paper && backend/scripts/setup_backend.sh --check
```

后续：`0d7e...` 剩余项需要人工更新源 DOCX 后重跑；不要在 Web 层静默改论文内容。

## 2026-05-28 真实下载就绪回归

本轮继续按 `paper_all/real.txt` 回归真实全流程。当前 `a0acabcf-9eb3-48d9-854f-4f429cad8f8e` 的 generated-format comparison 仍有 5 个人工整改提示、0 个新增问题、0 个结构阻断；后端交付策略已把这类人工项作为 warning 展示。

发现：前端 `App.tsx` 仍把 `workflow.generated` 当作 `canDownload` 兜底，`GeneratePage` 又用 `preview.summary.download_ready || canDownload` 计算下载状态。这样在预览未刷新或后端明确未授权下载时，页面可能仅凭“已生成”状态把 DOCX 按钮显示为可下载。浏览器真实回放还发现，刷新预览成功后，后台恢复/轮询中的旧 `session not found or expired` 可能残留在全局错误栏。

处理：下载按钮现在只跟随后端 `preview.summary.download_ready`，`GeneratedWorkflowPanel` 也要求 backend ready 与 `canDownload` 同时为真才启用链接；已有当前 session 时隐藏 stale missing-session 噪声。人工整改和规则风险仍作为 engine/backend 已透出的提示展示，React 不解释规则语义。

验证：

```bash
npm run smoke:workflow
npm run smoke:generation
npm run build
backend/scripts/setup_backend.sh --check
```

后续：继续沿 `real.txt` 检查下一条真实任务；若只有人工源稿内容/资产提示且后端返回 `ready_with_warnings`，下一轮切到任务池中的结构树/模板扩充小任务。

## 2026-05-28 真实结构摘要一致性回归

本轮继续按 `paper_all/real.txt` 做真实全流程回放。前序 fixes session 已下载就绪；继续检查 `47107fee-f6e1-4398-a357-d0faf45eca04` 时发现，生成稿复检和下载都已 clear，但 `/api/sessions/{session_id}` 的 workflow structure summary 仍暴露旧 `chapter_review_issue_count=1`，同时 gate 又显示 ready。

发现：这是后端恢复摘要合并问题，不是 engine 语义问题。该 session 已通过 `structure-confirmation.json` 和 `structure-confirmation-application.json` 确认并应用结构，`session.json` 也记录 resolved issue；但 workflow 合并时仍保留 engine 旧 artifact 中的 `chapter_review_gate_status=blocked` 与 chapter issue 计数，可能让 Web 在已完成流程中显示矛盾的结构复核风险。

处理：后端在本地结构确认/应用已 ready 且结构 gate 已 resolved 时，把 workflow structure source 归一为 ready，并清零旧 chapter/content issue summary，同时保留 `resolved_issue_count` 审计。FastAPI 仍只处理 workflow/session 摘要一致性，不解释 DOCX 或结构语义。

验证：

```bash
conda run -n base python -m unittest -v backend.test.test_workflow_stage_state_contract.WorkflowStageStateContractTests.test_structure_confirmation_clears_stale_engine_chapter_issue_summary backend.test.test_workflow_stage_state_contract.WorkflowStageStateContractTests.test_engine_ready_structure_state_removes_stale_nested_review_issues
python -m py_compile backend/app/api/session_utils.py
```

真实 API 回放 `47107fee...` 后，`facts.chapter_review_issue_count=0`、`facts.chapter_content_review_issue_count=0`，structure source 的 chapter/content gate 均为 `ready`，preview `download_ready=true`。

## 产品化架构原则

后续 Web 产品按“引擎事实层、后端编排层、前端确认层”分工：

1. 引擎事实层：`paper-formater` 负责 DOCX 解析、结构确认派生、规则执行、修复 DSL preview/apply、模板生成、生成稿验收和 AI evidence/lane audit。
2. 后端编排层：FastAPI 负责受控上传、session、task、artifact 路径、AI provider 配置、审批记录、预览和下载；路由只调用稳定 service API。
3. 前端确认层：React 工作台负责展示结构、规则报告、修复 diff、AI evidence 和任务状态，并收集用户确认；前端不判断规则是否通过。

核心工作流固定为：

```text
upload -> structure parse -> rule report -> repair paper
       -> generated-format compare -> download paper
```

用户侧主流程固定为：

```text
上传论文 -> 结构解析 -> 规则检查报告 -> 修复论文 -> 查看对比报告 -> 下载论文
```

内容修复、AI 审计、规则库排查、主动标记和规则/修复候选治理均是支撑能力，不进入默认主流程。

论文和解析流程的用户侧入口固定为：

1. `document_id` 是论文入口，由上传文件内容哈希派生；同一文件重复上传进入同一个论文历史列表页。
2. `session_id` 是某一次解析流程入口，响应和历史摘要同时暴露 `parse_run_id=session_id`；同一个 `document_id` 下可以有多次解析、规则检查、修复和生成历史。
3. 论文链接使用 `?document_id=...&token=...` 恢复论文和解析历史；解析流程链接使用 `?document_id=...&session_id=...&token=...` 恢复某一次流程。
4. `task_id` 仍只表示后台任务，不作为用户侧论文入口。
5. 前端上传前会先用浏览器 WebCrypto 计算 SHA-256，预查同名 `document_id`；如果完整 hash 一致，则跳过 multipart 上传并直接进入历史列表。
6. 后端上传接口仍会重新计算 SHA-256，作为最终去重和可信记录边界。
7. 新上传的论文记录生成 `share_token`；新记录的论文、解析流程、任务和下载接口要求携带 token。旧本地记录没有 token 时暂时兼容放行。

用户主动标记问题走候选治理流：

```text
user mark -> AI candidate rule/fix -> review -> patch preview
          -> promotion plan -> merge package -> acceptance gate
```

正式规则库和修复库的变更仍发生在 `paper-formater` 仓库；Web 仓库只能展示候选、生成草案、触发验收门和保存用户决策。

## 第一阶段目标

1. 后端通过 editable install 依赖 `../paper-formater`。
2. 打通上传 Word -> 解析 -> 结构展示 -> 用户确认 -> 规则检查 -> 报告展示。
3. 会话和产物先保存到本地文件系统，后续再替换为数据库和对象存储。
4. 暂不实现真实在线协同编辑；修复审批和下载在第二阶段完成。

## 2026-05-27 真实结构复核回归

本轮真实任务状态恢复回归：

1. 先按 `real.txt` 复跑第一条真实 fixes session `d7ef3b03-4e21-428b-b375-c64163128077` 的 generated-format comparison；当前 engine 重跑后生成稿复检清空为 `unresolved_rule_count=0`、`new_failed_rule_count=0`、`remaining_action_queue=0`，预览/下载 API 返回 `download_ready=true`、`generated_rules_compared`。
2. 继续检查后两条 structure session，发现 `0d7e88d8-6331-40f2-90bf-5c45fa9caeb0` 与 `a5c23c19-6803-4cbc-a90d-abb170cc54e0` 的 engine workflow 已是 `structure_ready=true`，但公开 session status 仍可能停在旧的 `structure_ai_review_blocked/running`。
3. 后端恢复层现在在 engine structure gate 已 ready 且无真实 queued/running 复核任务时，把旧结构复核状态刷新为 `structure_ready`；已中断的旧任务不再阻止恢复，真正仍在 queued/running 的任务仍保留运行态。

验证：目标 workflow atomicity 单测 4 项通过；真实 `0d7e88d8...` 与 `a5c23c19...` API 回放均返回 `status=structure_ready`、`structure_ready=true`、`allowed_stages=["structure","rules"]`。后续优先继续 `a0acabcf...` 的 5 个人工摘要/签名资产门禁，或在用户补源 DOCX 后重跑完整生成复检。

## 2026-05-27 真实恢复摘要一致性回归

本轮继续按 `real.txt` 回归真实全流程。当前状态：

1. `d7ef3b03-4e21-428b-b375-c64163128077`：结构、规则、生成稿复检均 ready，preview `download_ready=true`，下载接口 `200`。
2. `0d7e88d8-6331-40f2-90bf-5c45fa9caeb0` 与 `a5c23c19-6803-4cbc-a90d-abb170cc54e0`：后端恢复链路返回 `structure_ready=true`，可进入规则阶段。
3. `a0acabcf-9eb3-48d9-854f-4f429cad8f8e`：结构/规则/生成 ready，下载接口 `200`；剩余 5 项为 engine 标记的人工输入 warning，不再阻断下载。

发现并修复：`d7ef3b03...` 虽然结构 gate 已 ready，但 `workflow_stage_state.gates.structure.summary` 中仍带旧嵌套 `content_review.issue_count=1`，可能让 Web 展示出现“结构已通过但内容复核仍有问题”的矛盾。后端恢复层现在只在结构 gate ready 且 flat 章节/内容 issue 均为 0 时清理旧嵌套 review issue 摘要，并保留 `resolved_issue_count` 决策审计。

验证：目标 workflow state 单测 5 项通过，`py_compile` 通过，`backend/scripts/setup_backend.sh --check` 通过；真实 `d7ef3b03...` HTTP 回放返回 `chapter_content_review_issue_count=0`、`content_issue_count=0`、无嵌套 `content_review`，且 preview/download 仍为 ready/200。下一轮继续优先拆解真实生成稿 warning 中是否还有可由 engine 规则修复的误报；若均为人工源稿输入，则切到下一条真实任务。

本轮生成稿人工整改上传回归：

1. 继续 `real.txt` 中 `a0acabcf-9eb3-48d9-854f-4f429cad8f8e`，真实 generated-comparison API 仍为 `generated_rules_unresolved`、`unresolved_rule_count=5`、`new_failed_rule_count=0`、`manual_action_count=5`，预览 `download_ready=false`，直接下载返回 409。
2. 复查完整链路后确认后端下载门禁没有绕过；当前缺口在人工整改入口：从生成复检页点击“上传修正后的源 DOCX”后，上传页没有保留本轮 engine `manual_resolution_plan` 的整改上下文。
3. 前端现在在进入上传页时只读携带人工整改摘要，展示本轮需要处理的人工项数量和 engine 分组，提醒重传后会新建检查报告并重新进入解析、规则检查、生成和复检；React 仍不解释签名/摘要规则，不自动生成签名或改写正文。

验证：真实 session API 回放通过，下载继续阻断；`npm run smoke:workflow`、`npm run smoke:generation`、`npm run build`、后端 generated delivery 回归和 `backend/scripts/setup_backend.sh --check` 均通过。后续继续优先做更细的受控签名资产导入/摘要改写审批闭环。

本轮生成稿人工整改复核门禁回归：

1. 继续 `real.txt` 中 `a0acabcf-9eb3-48d9-854f-4f429cad8f8e`，真实 API 回放仍为 `generated_rules_unresolved`、`unresolved_rule_count=5`、`new_failed_rule_count=0`、`manual_action_count=5`，下载继续阻断。
2. 发现前端人工整改卡片只给动作分组和下一步，未把 engine `manual_resolution_plan.groups[].rule_ids/post_checks` 展示给用户；人工重传源 DOCX 前无法直接看到本轮成功标准。
3. 前端现在把人工整改计划解析迁到 `lib/generation`，只读展示每组对应规则和复核门禁：摘要关键词检查、签名图片资产检查、签名区文本检查；React 仍不解释签名或摘要语义，不生成签名图片，不改写正文。

验证：真实 session API 回放通过；本地 Browser 回放确认人工整改卡片展示 rule id 与 post-check，点击“回到源规则检查”能切换到规则页且 console 无错误；`npm run smoke:generation`、`npm run smoke:workflow`、`npm run build`、`backend/scripts/setup_backend.sh --check`、`git diff --check` 均通过。后续继续优先做真正的受控源 DOCX 重传/签名资产导入或摘要改写审批闭环。

本轮生成稿人工整改入口回归：

1. 继续 `real.txt` 中 `a0acabcf-9eb3-48d9-854f-4f429cad8f8e`，真实 API 回放确认 `generated_rules_unresolved`、`unresolved_rule_count=5`、`new_failed_rule_count=0`、`manual_action_count=5`，预览仍为 `download_ready=false`。
2. 剩余问题都需要人工改源稿或补签名资产；前端人工整改路径现在提供“上传修正后的源 DOCX”和“回到源规则检查”两个受控入口，用户处理后进入既有上传/解析/规则/生成/复检链路。
3. React 仍只读消费 engine `manual_resolution_plan`，不解释签名或摘要规则，不自动生成签名图片，也不静默改写论文正文。

验证：真实 session API 回放通过；`npm run smoke:workflow`、`npm run build`、`backend.test.test_generated_delivery_contract` 和 `backend/scripts/setup_backend.sh --check` 均通过。后续继续优先做真正的签名资产导入/摘要改写审批细化；当前下载门禁保持阻断。

本轮生成稿人工整改路径回归：

1. 继续 `real.txt` 中 `a0acabcf-9eb3-48d9-854f-4f429cad8f8e`，真实 generated-format artifact 仍为 `unresolved_rule_count=5`、`new_failed_rule_count=0`，剩余项均需要人工输入。
2. `paper-formater` 现在在 comparison summary 中输出 engine-owned `manual_resolution_plan`：摘要人工改写 1 项、签名图片资产导入 2 项、签名区固定文本补齐 2 项。
3. 前端生成复检页只读展示“人工整改路径”分组，提示这些项处理后必须重新解析、规则检查、生成和复检；React/FastAPI 不解释规则语义，也不自动生成签名或改写正文。

验证：真实 `compare-generated-format --use-ai --providers deepseek-api` 重跑保持 5/0/5 计数并写入人工路径；`npm run smoke:workflow`、`npm run smoke:generation`、`npm run build`、backend generated delivery/恢复目标测试和 `backend/scripts/setup_backend.sh --check` 均通过。后续优先做受控源 DOCX 重传/签名资产导入闭环。

本轮生成稿人工门禁展示回归：

1. 继续 `real.txt` 中 `a0acabcf-9eb3-48d9-854f-4f429cad8f8e`，真实 generated-format artifact 当前为 `unresolved_rule_count=5`、`new_failed_rule_count=0`，剩余项均需要人工批准。
2. 前端对比报告现在从 engine 透出的 `fix_gate`/`requires_human_approval` 只读生成行级门禁标签；签名图片显示“需人工批准 / 补齐签名资产”，英文摘要关键词显示“需人工批准 / 人工改写摘要/关键词 / 可由 AI 给出建议”。
3. React 不解释规则语义、不自动改写摘要、不生成签名资产；下载门禁继续由 generated comparison 风险决定。

验证：`npm run smoke:generation`、`npm run smoke:workflow`、`npm run build` 通过；真实 session 浏览器回放显示 10 个展开后的人工处理行均带门禁标签，console 无错误。后续继续优先补人工导入/重传闭环，而不是绕过这些人工门禁。

本轮生成稿复检 session 恢复回归：

1. 继续 `real.txt` 中 `a0acabcf-9eb3-48d9-854f-4f429cad8f8e`，真实 generated-format artifact 已更新为 5 个 remaining action：英文摘要关键词、两类签名文本和两类签名图片，且 `new_failed_rule_count=0`。
2. 后端 session 记录仍保存上一轮旧摘要（8 个 remaining action、6 个 unresolved），导致只读恢复链路可能显示旧风险数量；这属于 FastAPI 持久化恢复问题，不是 engine comparison 结果问题。
3. `/api/sessions/{session_id}` 与 `/api/sessions/{session_id}/generated-comparison` 现在统一从最新 `generated-format-comparison.json` hydration 并保存回 session；真实回放后 session 持久化为 `generated_rules_unresolved`、5 个 unresolved、0 个 new failed。

验证：目标 backend unittest 2 项通过，真实 session generated-comparison 回放后计数为 5/0/5，`backend/scripts/setup_backend.sh --check` 通过。

后续：同一 session 剩余问题均为人工内容/资产门禁；下轮优先做签名图片/摘要改写的受控导入或审批入口，不能在 Web 层静默生成正文或签名资产。

本轮生成稿复检整改队列回归：

1. 继续 `real.txt` 中 `a0acabcf-9eb3-48d9-854f-4f429cad8f8e`，确认 `abstract_en.content.keywords_in_abstract` 是源稿和生成稿共同存在的内容缺口，不能在 Web 层自动改写。
2. `paper-formater` 的 generated-format comparison 现在在 `remaining_action_queue` 中透出 `fix_gate`、`fix_strategy`、`auto_apply_fix` 和 `requires_human_approval`；FastAPI/React 仍只读消费 engine summary，不解释规则语义。
3. 真实重跑后 `new_failed_rule_count=0`，剩余 `unresolved_rule_count=6`；下载接口继续返回 409 `generated_comparison_not_clear`，blocking_count=6。

验证：`paper-formater` generated-format comparison 测试 52 项通过，真实 `compare-generated-format --use-ai --providers deepseek-api` 重跑通过，`backend/scripts/setup_backend.sh --check` 通过。

后续：下一轮优先检查 `table_caption.binding.nearby_table`，判断续表题 blocker 是源 DOCX 缺真实表格对象还是 engine 表格 group 归属漏识别。

本轮生成稿复检补充回归：

1. 继续 `real.txt` 中 `a0acabcf-9eb3-48d9-854f-4f429cad8f8e`，由 `paper-formater` 修正中文摘要关键词 AI 判定边界后重跑 generated-format comparison。
2. 真实 comparison 从 `new_failed_rule_count=1` 降为 `0`；结构仍对齐，生成稿失败规则数从 7 降为 6。
3. FastAPI 继续只读消费 engine comparison：预览摘要显示 `download_ready=false`、`generated_comparison_status=generated_rules_unresolved`、`generated_comparison_blocking_count=6`；直接下载仍返回 409 `generated_comparison_not_clear`。

验证：`compare-generated-format --use-ai --providers deepseek-api` 真实重跑通过，`backend/scripts/setup_backend.sh --check` 通过。

后续：同一 session 下一轮优先分析剩余 `abstract_en.content.keywords_in_abstract` unresolved；签名文本/图片和续表题绑定仍保持阻断，不在 Web 层绕过。

本轮生成稿复检回归：

1. 对 `real.txt` 中 `a0acabcf-9eb3-48d9-854f-4f429cad8f8e` 重启 backend 后重跑 structure retry，engine 当前 prompt 返回 `content_review.issue_count=0`，后端继续推进 rules、generate 与 generated-review。
2. 生成稿复检从 2 个 new failed 收敛到 1 个；`figure_body.binding.nearby_figure_caption` 已由 `paper-formater` 在 generated-format 规则层按重复媒体身份去重解决。
3. 下载接口在 comparison 未清空时仍返回 409 `generated_comparison_not_clear`，说明 FastAPI 下载门禁继续只读消费 engine comparison，不在 Web 层补语义。

验证：真实 generated-review task 完成，`backend/scripts/setup_backend.sh --check` 通过。

后续：继续处理剩余 `abstract_zh.content.keywords_in_abstract` new failed；该问题应在 engine 侧解决源/生成 AI 关键词判定一致性。

本轮补充恢复回归：

1. 真实 session `a5c23c19-6803-4cbc-a90d-abb170cc54e0` 的最新 `chapter-content-ai-review.json` 已由 engine 重算为 `issue_count=0`，但 `session.json` 仍保留旧 `status=structure_ai_review_running`、旧 `structure_ai_review_gate.summary.content_review.issue_count=1`。
2. 后端 workflow state 合并现在只让仍处于 `queued/running` 的活跃结构复核任务覆盖 engine-ready 状态；已中断的旧任务和旧 session status 不再覆盖 engine workflow state 的 ready/0 issue 事实。
3. 真实 API 回放确认 `/api/sessions/{session_id}` 与 `/api/sessions/{session_id}/structure` 均返回 `structure_ready=true`、`chapter_content_review_issue_count=0`，且不再暴露旧嵌套 `content_review` 摘要。

验证：目标 workflow-stage 单测通过；真实 `a5c23c19...` session API 回放通过；`backend/scripts/setup_backend.sh --check` 通过。整份 workflow-stage 测试文件仍有既有 fixture 错误，`test_session_endpoint_preserves_generated_structure_issue_details` 访问 `summary.results[0]` 时命中对象键，不属于本轮改动。

后续：继续按 `real.txt` 检查 `a0acabcf-9eb3-48d9-854f-4f429cad8f8e` 的 3 个真实内容结构阻塞：无序号列表建议、媒体/题注结构和章节内容归属/角色形状。

本轮补充回归：

1. 本轮 engine 在 `chapter-content-ai-review.json` summary 中新增真实会话级 `regex_only_diff` 分类计数，FastAPI/React 仍只读消费 engine artifact，不解析论文语义。
2. 通过后端 retry 重跑 `0d7e88d8-6331-40f2-90bf-5c45fa9caeb0`，新摘要显示剩余 2 个阻断均为 `source_refs_or_anchor_shape`。
3. `a5c23c19-6803-4cbc-a90d-abb170cc54e0` 本地存在 stale running task，手动 retry 被去重挡住；本轮未改后端状态存储，改由 engine 直接重跑真实 artifacts，结果 `ready/0`。
4. `a0acabcf-9eb3-48d9-854f-4f429cad8f8e` 直接 engine 重跑后仍有 3 个阻断，分类为无序号列表建议、媒体结构和普通结构形状。

验证：`paper-formater` 结构复核测试 89 项通过，`backend/scripts/setup_backend.sh --check` 通过。

后续：Web 侧下一步只需修复 stale task 去重/恢复边界；结构语义问题继续在 `paper-formater` 建最小回归。

补充回归：

1. 重启本地 `paper-backend` 后重跑 `real.txt` 中 `a5c23c19-6803-4cbc-a90d-abb170cc54e0` 的 structure 复核任务。
2. 本轮 engine 修复后，表题/表格相关阻断从 3 个归零，该会话 structure gate 从 4 个阻断降到 1 个。
3. Web 仍只触发 `/api/sessions/{session_id}/structure/ai-review/retry` 并消费 engine 返回的 gate；没有在 FastAPI 或 React 中新增论文语义判断。

验证：`paper-formater` 结构复核测试 94 项通过，`backend/scripts/setup_backend.sh --check` 通过。

后续：继续处理剩余媒体拆分问题，优先看图片节点 role/source_refs 和图题文字截断。

本轮用 `paper_all/real.txt` 的 3 条 structure 会话重新触发结构复核重跑。三个后台任务均完成且仍停在 structure gate，说明剩余问题来自 engine 内容结构复核结论，不是 FastAPI 任务队列或前端恢复状态。

发现：

1. 剩余阻塞混合了媒体拆分、`source_refs` 标注、无序号列表建议和真实章节归属错误。
2. 已在 `paper-formater` 修正 `default_review_action=accept_current` 的误标边界，避免 Web 把仍有其它结构 diff 的 `regex_only_diff` 误读成可自动保留当前。
3. 下一轮应继续按类别拆分真实阻塞；FastAPI/React 仍只消费 engine contract，不在 Web 层补论文语义。

验证：`backend/scripts/setup_backend.sh --check` 通过，`engine contract: ok`。

## 第二阶段目标

1. 支持 AI/规则修复候选队列。
2. 支持逐项用户批准、拒绝或修改修复输入。
3. 支持生成 DOCX、规则复跑、在线预览和下载。
4. 支持用户主动标记问题，并把问题转成规则候选和修复候选。

## 2026-05-27 generated-format locator attribution checksum

本轮把 `paper-formater` 新增的 generated-format locator attribution Markdown 展示限制指纹接入 `/api/engine-contract`。后端只透传 `display_contract_hash` 与 `checksum_algorithm`，不解析 generated-format comparison artifact 或重建 Markdown 截断策略。

完成：

1. `backend/app/api/system.py` 在 `generated_format.locator_attribution_markdown_display` 下透传 engine-owned checksum 字段。
2. `backend/test/test_engine_contract.py` 固定 hash 格式与 checksum algorithm，防止后端摘要丢失漂移判断依据。

验证：

```bash
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_engine_contract.py
backend/scripts/setup_backend.sh --check
```

结果：后端 engine contract 测试 2 项通过；部署脚本 check-only 通过，`engine contract: ok`。

## 2026-05-27 generated-format locator attribution Markdown 展示限制

本轮把后端 `/api/engine-contract` 已透传的 generated-format locator attribution Markdown 展示限制接到前端规则库诊断页。React 只读展示 engine-owned contract 字段，不解析 generated-format comparison artifact 或 failure 字符串。

完成：

1. `frontend/src/types/workflow.ts` 增加 `generated_format.locator_attribution_markdown_display` 类型。
2. `frontend/src/pages/RuleCatalogPage.tsx` 新增“生成复检定位 Markdown 展示限制”指标卡，展示 definition、schema、source、Markdown 输出数量、boundary fact id 展示上限、溢出标记和原始 JSON 字段。
3. `frontend/test/workflow-ui-smoke.mjs` 固定只读展示契约。

验证：

```bash
cd frontend && npm run smoke:workflow
cd frontend && npm run build
backend/scripts/setup_backend.sh --check
```

结果：前端 smoke 与生产构建通过；后端部署脚本 check-only 通过，`engine contract: ok`。

## 2026-05-06 Web 改造总计划

本仓库不再把“做一个 Web 页面”视为目标，而是把 `paper-formater` 引擎能力产品化为受控工作流。后续实施拆成两个并行工作面：

1. 主流程工作面：上传论文、结构解析、规则检查报告、修复论文、查看对比报告、下载论文。
2. 治理工作面：规则库只读目录、AI 审计、主动标记候选治理、规则/修复晋级与验收门。

对应的仓库边界固定为：

1. `paper/backend`：FastAPI 编排层，只处理 API、任务、artifact、审批记录、预览和下载。
2. `paper/frontend`：React + Vite 工作台，只处理交互、展示、确认和 handoff。
3. `../paper-formater`：解析、规则、修复 DSL、模板生成、生成稿验收和 AI 审计引擎。

### 第一优先级：规则与修复设计优先

Web 改造先依赖引擎层稳定，而不是先堆页面。优先顺序固定为：

1. 规则目标、证据契约、执行策略稳定。
2. 修复方案文档 DSL、preview/apply、post-check 稳定。
3. 后端只消费稳定引擎 API。
4. 前端再围绕这些 API 组织流程和状态。

### 第二优先级：前后端与引擎分离

约束如下：

1. FastAPI 路由不解释格式规则，不写 OOXML，不解析 Markdown 修复表格。
2. React 页面不判定规则通过/失败，不生成修复补丁，不绕过审批。
3. 与论文结构、规则、修复、模板相关的正式定义都保留在 `paper-formater/docs/`。

### 第三优先级：测试落点固定

后续测试统一保留在各项目目录下：

1. `paper-formater/tests`
2. `paper/backend/test`
3. `paper/frontend/test`

每轮实现必须至少补一项对应层级的自动验证，并把简要结果写回相关 README。

### 2026-05-08 六段主流程恢复计划

用户确认当前重点主流程调整为：

```text
上传论文 -> 结构解析 -> 规则检查报告 -> 修复论文 -> 查看对比报告 -> 下载论文
```

计划：

1. 前端主导航恢复六段业务链路，不再把结构解析隐藏在检查页，也不把对比报告和下载混成一个末页。
2. `structure`、`rules`、`fixes`、`generate` 继续复用现有 stage；新增或重标 stage 时保持分享链接兼容。
3. 修复页保留内容修复折叠区，生成修复版论文仍是主动作。
4. 对比报告页展示生成后规则对比，下载页展示产物状态和 DOCX 下载入口。
5. 后端和 `paper-formater` 语义不迁移到前端；本轮主要调整 React/Vite 编排和 README 契约。
6. 实施后运行前端 smoke/build、后端部署检查，并提交独立改动。

### 2026-05-08 六段主流程恢复结果

已完成：

1. `paper/frontend` 顶部主流程恢复为：论文上传、结构解析、规则检查报告、修复论文、对比报告、下载论文。
2. `frontend/src/types/workflow.ts` 新增 `download` stage；`frontend/src/app/workflowSupport.ts` 将 `generate` 定义为对比报告，将下载作为独立末段。
3. `frontend/src/app/App.tsx` 改为从主流程 stage 定义渲染六段导航，辅助工作区仍独立折叠。
4. `frontend/src/pages/GeneratePage.tsx` 支持 `compare/download` 两种视图：对比报告展示未解决/新增/已解决问题，下载论文展示产物和下载状态。
5. `frontend/src/app/useWorkflowController.ts` 调整新解析完成和生成完成后的跳转：新解析进入结构解析，生成/生成后复查进入对比报告；旧 `session_id` 链接仍默认进入规则检查报告。
6. `frontend/test/workflow-ui-smoke.mjs` 固定六段主流程和下载 stage，避免后续回退为三入口或把对比下载混成一个页面。

验证：

```bash
cd paper/frontend && npm run smoke:workflow
cd paper/frontend && npm run smoke:mobile-layout
cd paper/frontend && npm run build
cd paper && backend/scripts/setup_backend.sh --check
```

二次分析：本轮只调整 Web 前端编排和 README 契约，不改变后端 API 或 `paper-formater` 引擎语义。当前工作区仍有用户既有的生成后对比相关未提交改动，本次提交只应包含六段主流程相关文件。

### 2026-05-08 结构解析 tab 暂时隐藏结果

用户补充：结构解析仍属于主流程事实阶段，但结构复核功能已经融合到规则检查报告，因此独立结构解析 tab 暂时从顶部主导航隐藏。

已完成：

1. 顶部主流程导航展示为：论文上传、规则检查报告、修复论文、对比报告、下载论文。
2. 保留 `structure` stage 和结构页，确保旧链接、内部回退和结构维护动作仍可用。
3. 新建解析和解析任务完成后默认进入规则检查报告，而不是独立结构解析页。
4. `frontend/test/workflow-ui-smoke.mjs` 固定结构解析 tab 隐藏、stage 保留和下载 stage 边界。

二次分析：结构解析事实没有被移除，只是从显式 tab 变成规则报告的前置事实和局部复核来源。后端 API 与 `paper-formater` 引擎语义未变。

### 2026-05-08 分享链接 stage 语义修复结果

本轮修复新主流程下的分享链接 stage 语义。

已完成：

1. `frontend/src/app/workflowSupport.ts` 增加 URL stage 映射：`compare -> generate` 用于读取，`generate -> compare` 用于写出。
2. `structure` 旧链接仍可恢复结构页，但新生成分享链接会规范化为 `stage=rules`。
3. `rules`、`fixes`、`download` 保持原 stage 名。
4. `frontend/test/workflow-ui-smoke.mjs` 固定 URL 读写映射，防止对比报告再次写回 `stage=generate` 或隐藏结构页被新分享链接暴露。

验证：

```bash
cd paper/frontend && npm run smoke:workflow
cd paper/frontend && npm run build
cd paper && backend/scripts/setup_backend.sh --check
```

二次分析：内部 stage 继续复用现有 `generate`，只在 URL 层对用户暴露 `compare`。这能保持旧链接兼容，同时让新主流程的分享链接表达更清晰。

### 2026-05-10 结构对比 changed 二次归类

本轮目标是把离线重判定后的 `compare=changed` 从“全量人工确认”转为“分类复核”，减少无效阻断。

已完成：

1. 后端在 `structure_review_adjustment` 中新增 `compare_change_profile`（`diff_type_counts`、`changed_field_counts`、`dominant_field`），覆盖单条复核与批量复核持久化路径。
2. 规则页展示新增“主要差异/主要字段/关键字段”元信息，用户可直接按 `field_changed`、`split_changed`、`extra_from_ai`、`missing_from_ai` 排序处理。
3. `structure_review_hint` 文案同步携带差异聚类摘要，结构阻断建议更可执行。

下一步策略：

1. 先按 `changed_field_counts.role` 和 `changed_field_counts.owner` 处理结构语义一致性问题（通常是高价值）。
2. 其次处理 `split_changed`/`extra_from_ai`，多为边界归并或 OCR 分段误差。
3. 最后回头确认只剩下低风险的 `field_changed.numbering_raw` 与空洞块位，用于规则复跑前的最终门控。

验收提醒：

该 session 已验证粗阻断可从 40 降到 29，当前阶段只推进这 29 条 changed 的二次归类与批量复核，不再重复跑全量 AI。

## 2026-05-06 本轮执行记录

本轮没有新增新的业务页面或后端接口，先完成了产品化收束：

1. 统一了 `paper-formater`、`paper/backend`、`paper/frontend` 的职责说明。
2. 明确“规则与修复设计优先于 Web 页面继续扩张”的实施顺序。
3. 固定测试目录落点，补后端测试入口，为后续 HTTP smoke 和服务契约测试留出位置。
4. 继续要求每轮实现完成后在 README 记录简要日志，并独立提交 commit。

本轮分析：

1. 当前代码最不缺的是页面和命令，最缺的是阶段边界持续保持一致。
2. 只要 `paper-formater` 的规则 DSL 与修复 DSL 稳定，FastAPI 和 React 可以持续重构而不伤主业务。
3. 如果边界不先固定，后续加入在线预览、下载、候选治理和 AI 修复时，复杂度会继续落到前端页面与路由函数上。

本轮验证：

1. `PYTHONPATH=paper-formater/src python3 -m unittest paper-formater/tests/test_fix_definition_markdown_contract.py paper-formater/tests/test_fix_dsl.py`
2. `cd paper/backend && python3 -m unittest discover -s test`
3. `cd paper/frontend && npm run smoke:workflow`

结果：三组验证通过；前端 workflow smoke 14 项通过。当前仍未执行真实浏览器截图 smoke 和后端 HTTP 联调 smoke。

### 2026-05-06 修复 DSL 契约同步记录

本轮 Web 仓库未修改 API 或前端页面，只同步记录 sibling 引擎仓库的修复方案契约变化：

1. `../paper-formater` 的纯文档修复 DSL 已新增 `approval_policy` 与 `post_checks`。
2. FastAPI 后端仍只负责调用引擎 API 和保存审批记录，不在路由中推断修复审批策略或复跑规则。
3. 后续后端编排可以从 catalog/audit 读取这两个字段，把修复后复跑任务显式排入 task flow。

验证：

```bash
cd paper
backend/scripts/setup_backend.sh --check
```

结果：后端部署脚本 check-only 通过，FastAPI、Uvicorn、multipart 和 `app.main` 均可导入。

### 2026-05-06 主动标记治理后端契约计划

本轮继续补“用户主动标记问题 -> AI/规则候选 -> 候选治理”的后端可靠性。当前 Web 已有主动标记页面和治理阶段条，后端也已有候选导出、回放、patch、审阅包、晋级计划、合并包和验收门 endpoint；需要用测试固定这些 endpoint 的权限、session 持久化和任务 result 恢复契约。

执行计划：

1. 在 `paper/backend/test` 新增用户标记治理契约测试，不跑真实 AI，不读取真实 DOCX。
2. 用 TestClient 构造最小 document/session，并 mock `formatter_service` 的候选治理能力。
3. 校验无 token 访问会被拒绝，带 token 的创建、审核、导出草案、回放、patch、审阅包、晋级计划、合并包和验收门会写回 session。
4. 校验任务时间线默认隐藏 result，`include_result=true` 时可恢复治理任务结果。
5. 不在 FastAPI 路由里解释候选规则、修复 DSL 或 AI 输出，只验证编排层契约。

### 2026-05-06 主动标记治理后端契约结果

已完成：

1. 新增 `backend/test/test_user_mark_governance_contract.py`。
2. 测试覆盖主动标记创建、候选读取、候选审核、草案导出、样本回放、patch 预览、审阅包、晋级计划、合并包和验收门。
3. 写接口和只读候选接口均验证 share token 保护；无 token 创建标记返回 403。
4. 每个治理阶段结果都会写回 session 对应字段，供刷新、分享链接和前端治理阶段条恢复。
5. task timeline 默认隐藏 result，`include_result=true` 时可恢复 `gate_user_mark_merge_acceptance` 的完整 result。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_user_mark_governance_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：新增契约测试通过；后端 8 项测试通过；后端部署脚本 check-only 通过；diff 空白检查通过。

二次分析：

1. 这次守住的是 Web 编排层：token、session、task 和恢复契约，而不是候选规则或修复方案的语义正确性。
2. `paper-formater` 仍是用户标记 AI 规则化和修复候选治理的唯一执行者；FastAPI 只保存引擎产物路径、摘要和用户决策。
3. 下一步更有价值的是用真实 DOCX 和真实用户标记跑 HTTP smoke，确认候选草案回放和验收门在样本产物上可复现。

### 2026-05-06 格式规则契约同步记录

本轮 Web 仓库不改 API 或页面，只同步记录 sibling 引擎仓库的格式规则入库门禁：

1. `../paper-formater` 新增 `validate-format-rule-contract`，校验正式格式规则的目标选择器、证据契约、检查方法、执行策略和修复策略。
2. `build-format-rule-catalog` 现在携带 `validation` 与 `summary.definition_valid`，后端可把该结果透传给规则库只读页。
3. AI 主判定规则在无 AI 可用时必须阻断交付，Web 不应在 FastAPI 路由或 React 页面中自行改写该语义。

验证：

```bash
cd paper
backend/scripts/setup_backend.sh --check
```

结果：后端部署脚本 check-only 通过，FastAPI、Uvicorn、multipart 和 `app.main` 均可导入。

### 2026-05-06 生成后验证前端映射测试记录

本轮不改 FastAPI API、React 页面和 `paper-formater` 引擎逻辑，只给生成下载闭环补前端行为 smoke：

1. `paper/frontend/test/generation-lib-smoke.mjs` 直接调用 `src/lib/generation.ts`，验证生成后规则对比 payload 会被转换为下载前验证行。
2. 测试覆盖已自动解决、仍未解决和新增问题，重点检查章节、小节、题注、文本片段、角色和块号证据。
3. `paper/frontend/package.json` 新增 `npm run smoke:generation`，与 workflow smoke 分离，便于后续单独验证生成页纯函数边界。

验证：

```bash
cd paper/frontend
npm run smoke:generation
npm run smoke:workflow
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：前端生成映射 smoke、workflow smoke、Vite build 和后端部署脚本 check-only 均通过。

二次分析：

1. 该测试守住的是 Web 前端展示层证据不丢失，不替代后端 HTTP smoke 或真实 DOCX 回放。
2. 生成页仍只消费后端 comparison payload，不解释格式规则、不执行修复、不读取服务器本地路径。

### 2026-05-06 修复后置复跑计划前端展示

本轮把上一轮已落盘到 session 的 `fix_post_check_plan` 推进到修复处理页展示。执行计划是：先读取 `paper-formater` README 和自动化记忆确认后置复跑计划已由引擎产出，再让 React 只消费后端 session/task result，不在前端解释规则或修复 DSL。

已完成：

1. `frontend/src/types/workflow.ts` 新增 `FixPostCheckPlanPayload`，并把 `session.fix_post_check_plan` 与修复复跑 task result 中的 `application.post_check_plan` 类型化。
2. `FixesPage` 新增“后置复跑计划”区域，展示计划状态、涉及学生、规则复查项、审计复查项和跳过来源提示。
3. `App` 优先传入 session 中持久化的 `fix_post_check_plan`，没有恢复 session 时回退到当前修复复跑 task result。
4. Workflow smoke 增加后置复跑计划源码契约检查，防止该展示再次从修复页消失。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build

cd ..
python3 -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：workflow smoke 14 项通过，React/Vite 生产构建通过，后端契约测试 2 项通过，后端部署脚本 check-only 通过。

### 2026-05-07 模板生成就绪契约计划

本轮继续补 Web 主流程的生成下载边界：后端已经能展示模板契约摘要，但生成按钮真正需要的是“确认结构 + 批准修复 + 生成后验收”的就绪契约。该契约仍由 `../paper-formater` 产出，FastAPI 只透传摘要。

执行计划：

1. 在 `../paper-formater` 增加 `template-generation-readiness-contract`。
2. `paper/backend` 把契约纳入 `/api/engine-contract`，只暴露计数、门禁和边界，不暴露本地路径。
3. 后端契约测试固定生成就绪门禁：确认结构、批准修复、生成后规则对比、预览下载边界和 AI 不直连生成器。
4. 本轮不新增前端页面；React 继续消费统一的 engine contract。

### 2026-05-07 模板生成就绪契约结果

已完成：

1. `/api/engine-contract` 新增 `template_generation_readiness` 摘要。
2. 后端只透传 `../paper-formater` 的生成就绪契约，暴露确认结构、批准修复、生成后检查、预览下载边界和 AI 修复边界。
3. `backend/test/test_engine_contract.py` 增加契约断言，防止生成就绪信息从 engine contract 中丢失。
4. 本轮未改前端页面；生成页后续可继续消费统一 engine contract。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_engine_contract.py
backend/scripts/setup_backend.sh --check
```

结果：后端 engine contract 测试通过；后端部署脚本 check-only 通过。

二次分析：Web 现在能看到“为什么生成可用/不可用”的契约事实，但仍没有把模板填充规则、AI 内容修复或生成后验收写入 FastAPI 路由。下一步更有价值的是让前端生成页把该 readiness 摘要转成生成前门禁提示。

### 2026-05-06 顶部任务甘特图需求分析

用户反馈前端页面顶部的任务进度状态应采用甘特图方式展示。当前 `TaskStatusPanel` 展示的是“当前/最近任务 + 进度事实 + 历史任务列表”，适合读最新状态，但不适合判断任务先后、耗时、卡点和多任务重叠。

需求拆分：

1. 第一阶段先做任务级甘特图：每个 task 以 `created_at -> completed_at|updated_at|now` 绘制时间条，按任务创建时间排序，展示 `queued/running/completed/failed/blocked` 状态。
2. 第二阶段再做阶段级甘特图：需要后端持久化 progress event 序列，才能展示 `content_map_running`、`ai_provider_call_start/end`、`chapter_map_running`、`generate_document` 等阶段条。
3. 顶部默认显示紧凑甘特图和当前任务摘要，历史明细折叠；移动端改为横向滚动时间轴或任务列表降级。
4. 任务条点击后展示原有 progress facts、错误、AI provider、Prompt 类型和计数字段，保留现有可诊断信息。
5. 前端只展示后端 task/timeline 数据，不推断论文结构、规则结果或修复语义。

### 2026-05-06 结构解析任务超时分析与止血

本轮排查本地 `backend/.data/tasks` 中最近的 `parse_document` 失败记录，确认失败集中在 `use_ai=true` 且 provider 为 `deepseek-api` 的结构解析任务。失败 progress 多数停在 `prose_span:*`，例如 `prose_span:abstract_zh`、`prose_span:section:3.3`、`prose_span:references`，说明 DOCX 基础解析不是主因，主要耗时来自上传后默认执行的内容理解型 AI prose span 识别。

解决方案分两层：

1. 立即止血：上传和恢复解析默认不启用解析 AI，让结构页先稳定产出 `content-map` 与 `chapter-map`。
2. 可配置启用：新增 `PAPER_WEB_PARSE_AI_ENABLED`，需要更细内容理解时再显式打开。
3. 保留 AI 能力：规则检查、AI 审计、AI 修复仍继续使用原有 AI 配置，不因结构解析止血而整体关停。
4. 后续治理：如果要让解析 AI 成为默认能力，应增加阶段级 progress event、每篇论文 AI 调用预算、单 prompt 限流和可取消的进程级 worker。

本轮实现：

1. 后端新增 `PAPER_WEB_PARSE_AI_ENABLED`，默认 `false`。
2. `POST /api/documents/{document_id}/parse` 和 `POST /api/sessions/{session_id}/parse/resume` 改用 `default_parse_ai_options()`。
3. 后端解析契约测试固定默认 parse `ai_options.use_ai == false`。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py backend/test/test_task_timeline_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-parse-ai-config-pycache conda run -n base python -m py_compile backend/app/core/config.py backend/app/services/ai_options.py backend/app/api/documents.py backend/app/api/sessions.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=thread PAPER_WEB_TASK_THREAD_WORKERS=1 conda run -n base python backend/scripts/smoke_parse_progress.py --timeout 300 --poll 0.2
backend/scripts/setup_backend.sh --check
```

结果：9 项后端 parse/task 契约测试通过；语法检查通过；真实 DOCX 解析 progress smoke 通过，最终 progress 为 `parse_artifacts_ready` 且 `use_ai=false`；后端部署脚本 check-only 通过。

二次分析：这不是放弃 AI 解析，而是把 AI 从“进入结构页前的默认阻塞路径”移到“可配置/可审计路径”。当前最重要的是结构解析主流程稳定，内容理解型修正应通过结构确认、AI 审计或后续显式 AI 复核进入。

### 2026-05-06 结构页单项 AI 复核实现

本轮按新需求把结构页“退修”主动作改为“AI复核”。复核不是整篇论文级任务，而是单个结构对象：二级正文、三级正文、表格或图像。

已完成：

1. sibling `../paper-formater` 新增单项结构复核 service，限制目标类型并构造局部 evidence packet。
2. 后端新增 `POST /api/sessions/{session_id}/structure/ai-review`，调用 `formatter_service.review_structure_item()` 并把结果保存到 session 的 `structure_ai_reviews`。
3. 前端结构树把“退修”按钮替换为“AI复核”，只允许二级/三级正文节点触发。
4. 前端论文阅读区对表格和图像块新增行内“AI复核”按钮。
5. 前端展示 AI 复核摘要和最近结果；AI 建议只展示，不自动应用结构。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py backend/test/test_task_timeline_contract.py
cd frontend
npm run smoke:workflow
npm run build
```

结果：10 项后端 parse/task 测试通过；workflow smoke 16 项通过；React/Vite build 通过。

二次分析：`AI复核` 现在替代了结构树里的退修入口，但旧的 `needs_revision` 数据模型和退修转标记接口暂时保留，用于兼容历史确认记录。下一步应实现“采用 AI 建议”审批，把 `suggested_updates` 转成结构确认 `field_updates` 或专门 overlay。

### 2026-05-06 修复 DSL 执行契约 Web 展示计划

本轮 sibling `../paper-formater` 新增 `fix-dsl-execution-contract`，用于说明纯文档修复方案如何从 Markdown 编译、校验、预览、审批、应用并形成后置复跑计划。Web 仓库的任务是透传和展示该契约，而不是解释 Markdown 表格或重写修复执行器。

执行计划：

1. 后端 `/api/engine-contract` 增加 `fix_dsl_contract` 摘要，只暴露状态、审批策略分布、post-check 分布和执行车道分布。
2. 后端契约测试固定该摘要，防止 Web 继续只展示修复计数而丢失执行边界。
3. 前端规则库辅助页增加“修复 DSL 执行契约”只读面板和分布图。
4. Workflow smoke 固定页面文案，防止前端回退为自行解释规则或修复文档。

### 2026-05-06 修复 DSL 执行契约 Web 展示结果

已完成：

1. `backend/app/api/system.py` 汇总 `formatter_service.get_fix_dsl_execution_contract()`。
2. `/api/engine-contract` 新增 `fix_dsl_contract`，包含 `status`、`auto_apply_after_preview_count`、`ai_approval_required_count`、`human_approval_required_count`、`approval_policy_counts`、`post_check_counts` 和 `approval_gates`。
3. `backend/test/test_engine_contract.py` 固定契约 ID、ready 状态、AI 审批数和缺失 post-check 为 0。
4. `frontend/src/pages/RuleCatalogPage.tsx` 展示修复 DSL 执行契约、修复审批门禁和修复后置复查。
5. `frontend/test/workflow-ui-smoke.mjs` 固定只读展示边界。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_engine_contract.py
cd frontend && npm run smoke:workflow && npm run build
cd .. && backend/scripts/setup_backend.sh --check
```

结果：后端 engine contract 测试通过；前端 workflow smoke 16 项通过；Vite build 通过；后端部署脚本 check-only 通过。

二次分析：

1. Web 现在能展示“纯文档修复方案如何被专用引擎执行”的产品边界，用户不需要到引擎仓库翻 DSL 才能理解审批与复跑来源。
2. FastAPI 仍只调用 `formatter_service`，React 仍只展示摘要；Markdown 编译、修复语义、preview/apply 和 post-check 计划仍归 `paper-formater`。
3. 下一步更适合把该契约接入修复处理页的诊断区，而不是把修复库编辑能力放进主流程页面。

二次分析：

1. 前端展示的复跑范围完全来自引擎 DSL 应用产物和后端 session，不反推格式规则。
2. 修复页现在能回答“应用后会复查什么”，但实际复跑执行仍由后端既有应用、生成、验收和生成后规则对比任务负责。
3. 剩余缺口是真实 DOCX HTTP smoke：需要断言 `fix_post_check_plan` 从应用任务落盘后，刷新/分享 session 仍能在修复页恢复展示。

### 2026-05-06 AI 审计待处理规则筛选同步

本轮聚焦 AI 相关能力的 Web 展示准确性。`paper-formater` 已经把 AI 规则 readiness、issues 和 warnings 明确返回给后端；Web 前端此前用 `readiness !== "ready"` 判断待处理规则，会把 `ready_for_ai_primary_judgement`、`ready_for_ai_assisted_review` 等健康状态误列为需处理。

已完成：

1. `paper/frontend/src/lib/rules.ts` 新增 `filterActionableAiRuleReadinessItems`。
2. `AiAuditPage` 只展示 `needs_rule_design_repair`、存在 issues 或存在 warnings 的 AI 规则。
3. Workflow smoke 增加契约检查，确保前端不再把所有 `ready_for_*` readiness 当成异常。
4. 本轮不修改 FastAPI API、`paper-formater` 规则定义、AI provider 调用、修复 DSL 或生成下载链路。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build

cd ..
python3 -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check

cd ../paper-formater
PYTHONPATH=src python3 -m unittest tests/test_format_rule_contract.py tests/test_fix_dsl.py
```

结果：前端 workflow smoke 15 项通过，React/Vite build 通过，后端契约测试 2 项通过，后端部署脚本 check-only 通过，引擎规则契约和修复 DSL 相关测试 5 项通过。

二次分析：

1. “规则判定是否需要 AI”仍由 `paper-formater` 的 execution policy 和 readiness audit 决定。
2. Web 只修正展示筛选，避免用户在 AI 审计页处理无需处理的规则。
3. 下一步更有价值的是补真实 HTTP smoke，确认 AI readiness、AI evidence audit 和 AI lane audit 在 session 恢复后保持一致。

### 2026-05-06 全流程 HTTP Smoke 可复现计划

当前后端已有 `backend/scripts/smoke_full_workflow.py`，但默认只查找 `out/*/*.docx` 真实学生样本；当前工作区没有 `out` 目录，导致默认运行不可复现。本轮先补 smoke 的样本选择边界，不改 API、不改前端页面、不改 `paper-formater` 引擎逻辑。

执行计划：

1. `smoke_full_workflow.py` 继续优先使用 `out/*/*.docx` 学生论文。
2. 没有学生样本时，回退到 sibling `../paper-formater/广州科技职业技术大学.docx` 或历史模板 DOCX，确保仍用真实 `.docx` 文件走 FastAPI TestClient。
3. smoke 覆盖上传、解析、结构读取、规则检查、修复 preview、生成、校验、在线预览和下载。
4. README 记录本轮结果和剩余风险；后端部署脚本继续作为每轮调整后的必跑检查。

### 2026-05-06 全流程 HTTP Smoke 可复现结果

已完成：

1. `backend/scripts/smoke_full_workflow.py` 默认样本选择改为“学生论文优先、模板 DOCX 回退”。
2. 无 `out` 目录时，本轮自动回退到 `../paper-formater/广州科技职业技术大学.docx`，仍通过 FastAPI TestClient 上传真实 `.docx` 文件。
3. smoke 已跑通上传、解析、结构读取、规则检查、修复 preview、生成、校验、在线预览和下载。
4. 修正 smoke 生成结果摘要，正确识别 `/generate` task result 中嵌套的 `generation.summary`。

本轮 smoke 结果摘要：

1. 解析内容块 117 个，章节 2 个。
2. 规则报告 1 份，问题 19 个，其中结构阻断 1 个、内容风险 12 个、可规则修复 6 个。
3. 修复 preview 3 项，其中 `preview_ready` 1 项、`blocked` 2 项，修复定义有效。
4. 生成 1 份 DOCX，校验 1 份有效，预览 `download_ready=true`，下载返回 953244 字节。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_full_workflow.py --timeout 300 --poll 0.5
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：全流程 smoke 通过；后端 6 项测试通过；部署脚本 check-only 通过。

二次分析：

1. 该 smoke 现在能在没有学生样本的干净工作区复现 Web 后端主流程。
2. 模板 DOCX 回退只能证明 FastAPI 编排和真实 DOCX I/O 可用，不替代 10 名学生样本批量回放。
3. 下一步应在可访问 `out/<学生姓名>/` 样本的环境运行同一脚本，并考虑增加 `--apply-preview-ready` 覆盖修复应用复跑分支。

### 2026-05-06 修复复跑 HTTP Smoke 计划

上一轮 full workflow smoke 已覆盖上传、解析、规则、修复 preview、生成、验收、预览和下载，但修复应用分支仍只是脚本可选项，没有进入本轮验证结论。本轮目标是把“针对规则报告逐一修复、修复后生成并复查”的后端闭环补成可重复 smoke。

执行计划：

1. 启用 `backend/scripts/smoke_full_workflow.py --apply-preview-ready`，批准全部正式 DSL `preview_ready` 修复项。
2. 断言 `apply-preview-and-rerun` 任务实际应用至少 1 项修复。
3. 断言引擎返回的 `application.post_check_plan` 会写入 `session.fix_post_check_plan`。
4. 断言 `GET /api/sessions/{session_id}/tasks?include_result=true` 可恢复同一份后置复跑计划。
5. 继续验证生成、验收、生成后规则对比、在线预览和下载。

### 2026-05-06 修复复跑 HTTP Smoke 结果

已完成：

1. `backend/scripts/smoke_full_workflow.py` 在 `--apply-preview-ready` 分支新增 `fix_post_check_plan` session 恢复和任务结果恢复断言。
2. 本轮默认使用 `../paper-formater/广州科技职业技术大学.docx` 回退样本，完成上传、解析、规则、修复 preview、应用修复、生成、验收、生成后规则对比、预览和下载。
3. smoke 摘要新增 `fix_rerun.post_check_plan`，用于观察修复后复跑范围。

本轮 smoke 结果摘要：

1. 修复 preview 3 项，其中 `preview_ready` 1 项、`blocked` 2 项。
2. `apply-preview-and-rerun` 应用 1 项修复，生成 1 份 DOCX，校验 1 份有效。
3. `post_check_plan.status=ready`，规则复查 1 项，审计复查 1 项。
4. 生成后对比：源稿失败规则 11 个，生成稿失败规则 6 个，已解决 5 个，未解决 6 个，新增失败 0 个。
5. 在线预览 `download_ready=true`，下载返回 953244 字节。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_full_workflow.py --timeout 300 --poll 0.5 --apply-preview-ready
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：修复复跑 full workflow smoke 通过；后端 6 项测试通过；部署脚本 check-only 通过。

二次分析：

1. 这次验证补上了规则修复 DSL 从 preview 到应用、生成、验收、生成后规则对比的 Web 后端闭环。
2. `fix_post_check_plan` 的来源仍是 `paper-formater` 引擎应用产物，FastAPI 只保存和恢复，不解释修复 DSL 或规则定义。
3. 剩余风险仍是样本覆盖：当前使用模板 DOCX 回退样本，真实学生论文批量回放仍应在 `out/<学生姓名>/` 可用时执行。

### 2026-05-06 修复页 DSL 诊断接入计划

上一轮 `fix-dsl-execution-contract` 已经进入规则库辅助页，但修复处理页仍只能看到 catalog/audit 的计数，不能在用户逐项确认修复时说明审批门禁和后置复查来源。本轮把该契约接入修复处理页诊断区：

1. `FixesPage` 只读接收 `engineContract.fix_dsl_contract`，展示状态、预览后应用、AI 审批、人工审批、审批策略和 post-check 分布。
2. 诊断区继续作为折叠高级信息，不把规则库维护动作放回主修复流程。
3. 前端不解析 `docs/fix-rule-definition.md`，不推断规则或修复语义，只消费后端 `/api/engine-contract` 摘要。
4. Workflow smoke 固定该展示边界，防止主修复页以后丢失修复 DSL 审批与复查来源。
5. 完成后运行前端 smoke/build、后端测试和 `backend/scripts/setup_backend.sh --check`。

### 2026-05-06 修复页 DSL 诊断接入结果

已完成：

1. `frontend/src/app/App.tsx` 向 `FixesPage` 传入 `workflow.engineContract`。
2. `FixesPage` 的“修复能力诊断”新增“修复 DSL 执行契约”面板，展示契约状态、预览后应用、AI 审批、人工审批、审批策略、post-check 和执行车道分布。
3. 页面文案明确该信息来自后端引擎契约，前端不解释 Markdown 修复表格。
4. `frontend/test/workflow-ui-smoke.mjs` 固定该诊断区和只读边界。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build

cd ..
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：前端 workflow smoke 16 项通过，Vite build 通过；后端 10 项测试通过；部署脚本 check-only 通过并输出 `engine contract: ok`；diff 空白检查通过。

二次分析：

1. 修复处理页现在能在用户逐项采用修复前显示“谁能应用、谁需要审批、修完复查什么”。
2. 该展示仍是折叠诊断信息，不改变主流程的预览、采用、复跑和生成按钮。
3. FastAPI 与 React 仍只消费 `paper-formater` 暴露的契约摘要，修复 DSL 的编译、校验、preview/apply 和 post-check 仍归引擎执行。

### 2026-05-06 结构页 UI 简化结果

根据用户反馈，本轮只做前端 UI 减法：

1. `StructurePage` 删除底部“原始结构 JSON”折叠区，结构页只保留解析状态、结构阅读区、结构树和退修标记摘要。
2. `App` 删除主流程底部交接导航，不再展示“上一步 / 当前步骤 / 下一步 / 交接条件”。
3. Workflow smoke 改为防回归检查，确保结构页不再渲染原始结构 JSON，App shell 不再渲染底部主流程交接条。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build

cd ..
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：前端 workflow smoke 16 项通过，Vite build 通过；后端 10 项测试通过；部署脚本 check-only 通过并输出 `engine contract: ok`；diff 空白检查通过。

### 2026-05-06 结构页运行中状态修正结果

用户反馈解析任务运行中时，结构解析页顶部状态仍显示“等待上传并解析论文”。原因是顶部 `structureStatusText()` 只根据是否已有 `structure` 判断，没有接入当前 `parse_document` 任务。

已完成：

1. `StructurePage` 先计算最新 `parse_document` 任务和 `parseTaskStatus`，再生成顶部状态。
2. 当结构尚未加载但解析任务存在时，顶部“当前状态”优先显示 `parseTaskStatus.title`，例如“解析任务排队中”“解析任务仍在运行”“解析任务失败”或“解析已完成，结构尚未加载”。
3. Workflow smoke 增加源码契约检查，防止顶部状态再次绕过解析任务状态。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build

cd ..
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
git diff --check
```

### 2026-05-06 结构页状态展示去重结果

用户反馈结构解析页面同时存在顶部阶段展示、全局任务状态、页面内解析任务状态，形成重复的主流程和任务状态表达。本轮继续做 UI 减法：

1. App shell 删除“当前阶段说明”和“推荐操作顺序”两块顶部提示，只保留顶部主流程导航作为唯一主流程入口。
2. `TaskStatusPanel` 删除内部五步 `workflowProgress`，只展示当前/最近任务、任务进度事实和历史任务记录。
3. `StructurePage` 删除页面内独立“解析任务状态”卡片，解析运行中/失败/完成但未加载的标题继续合并到结构概览“当前状态”。
4. Workflow smoke 改为防回归检查，确保主流程不再在 App shell 和任务面板中重复展示，结构页不再渲染第二个解析任务状态卡片。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build

cd ..
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：前端 workflow smoke 16 项通过，Vite build 通过；后端 10 项测试通过；部署脚本 check-only 通过并输出 `engine contract: ok`；diff 空白检查通过。

二次分析：

1. 结构解析页现在只有一个页面状态入口：结构概览中的“当前状态”；任务进度事实统一交给全局任务面板。
2. 删除重复的阶段说明后，顶部主流程导航成为唯一的主流程跳转控件，减少上传、结构、规则、修复、生成之间的说明噪音。
3. 该改动不改变 FastAPI API、任务 schema、`paper-formater` 结构解析、规则检查、修复 DSL 或模板生成逻辑。

### 2026-05-06 主动标记真实报告 HTTP Smoke 计划

本轮继续补用户主动标记治理流的真实 HTTP 验证。此前后端已有 mocked 契约测试，能固定 token、session 和 task timeline；但还缺从真实 DOCX 解析、真实规则报告问题出发，创建用户标记并跑候选治理阶段的可重复 smoke。

执行计划：

1. 新增 `backend/scripts/smoke_user_mark_governance.py`，默认样本选择沿用全流程 smoke 的“学生论文优先、模板 DOCX 回退”策略。
2. 通过 FastAPI TestClient 完成上传、解析、规则检查和规则报告读取，从 `issue_view` 中选取一个真实问题作为用户主动标记目标。
3. 创建用户标记后，使用引擎返回的候选 ID 逐项接受规则候选和修复候选。
4. 继续调用导出草案、样本回放、patch 预览、审阅包、晋级计划、合并包和验收门。
5. smoke 只验证 Web 编排、session 恢复和任务时间线，不在 FastAPI 中解释候选规则、修复 DSL 或 AI 输出。
6. 完成后运行新增 smoke、后端测试、前端 smoke/build 和 `backend/scripts/setup_backend.sh --check`。

### 2026-05-06 主动标记真实报告 HTTP Smoke 结果

已完成：

1. 新增 `backend/scripts/smoke_user_mark_governance.py`。
2. smoke 默认复用“学生论文优先、模板 DOCX 回退”样本策略；本轮使用 `../paper-formater/广州科技职业技术大学.docx`。
3. 脚本完成上传、解析、规则检查、规则报告读取，并从真实 `issue_view` 选择 `cover_major_class.value.non_empty` 问题创建用户标记。
4. 引擎生成 1 条规则候选和 1 条 AI 修复候选；脚本通过 HTTP endpoint 接受两条候选。
5. 导出草案、样本回放、patch 预览、审阅包、晋级计划、合并包和验收门均通过 Web endpoint 执行，并验证 session 与 task timeline 可恢复。

本轮 smoke 摘要：

1. 规则报告问题 19 个：结构阻断 1 个、内容风险 12 个、可规则修复 6 个。
2. 候选类型：`semantic_rule` + `ai_fix`。
3. 样本回放 2 项均为 `ready_for_patch`，patch 预览生成 1 条规则 patch 和 1 条修复 patch。
4. 晋级计划中规则候选被阻断，原因是 `check_method still uses candidate_requires_implementation`。
5. 验收门状态为 `blocked`，阻断项包括晋级计划仍有 blocked item，以及下一版修复定义未通过 DSL 校验。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_user_mark_governance.py --timeout 300 --poll 0.5
```

结果：主动标记真实报告 HTTP smoke 通过。

二次分析：

1. Web 后端现在能证明“规则报告问题 -> 用户标记 -> 候选治理 -> 合并验收门”的编排链路可恢复。
2. 验收门阻断是合理结果：AI/用户候选不能因为 Web 端审核通过就直接进入正式规则库或修复库。
3. 下一步应把候选规则的 `candidate_requires_implementation` 设计成专门的实现队列，避免用户误解为验收门故障。

### 2026-05-06 后端会话恢复 Smoke 计划

本轮继续补 Web 后端恢复链路验证。目标不是新增业务 API，而是把已有 session、task、AI audit 和修复后置复跑计划的恢复行为做成可重复 smoke。

执行计划：

1. 新增 `backend/scripts/smoke_session_restore.py`，使用 FastAPI `TestClient` 构造最小 document/session/task/artifact。
2. 验证无 token 访问 session、task timeline 和 AI audits 会返回 403。
3. 验证带 token 访问时，`fix_post_check_plan`、AI evidence audit、AI lane audit 和包含 result 的任务时间线可以恢复。
4. 该 smoke 不依赖真实 DOCX，不替代 full workflow smoke；它只保护刷新/分享链接后的后端状态恢复契约。
5. 完成后运行 `python3 -m unittest discover -s backend/test`、新增 smoke、`backend/scripts/setup_backend.sh --check`，并把结果写回 README。

### 2026-05-06 后端会话恢复 Smoke 结果

本轮已完成轻量 HTTP smoke：

1. 新增 `backend/scripts/smoke_session_restore.py`。
2. smoke 使用 TestClient 构造最小 document/session/task/artifact，覆盖 session 恢复、任务时间线恢复和 AI audit 恢复。
3. 无 token 访问 `GET /api/sessions/{session_id}`、`GET /api/sessions/{session_id}/tasks`、`GET /api/sessions/{session_id}/ai-audits` 均被拒绝。
4. 带 token 恢复时，`fix_post_check_plan`、AI evidence audit、AI lane audit 和 `include_result=true` 的任务结果均可读取。
5. 该改动不改变 FastAPI endpoint schema，不改变 React 页面，也不改变 `../paper-formater` 引擎规则、修复 DSL、模板生成或 AI 审计能力。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_session_restore.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：session restore smoke 通过；后端 6 项测试通过；部署脚本 check-only 通过；diff 空白检查通过。系统 `python3` 缺少 FastAPI，直接运行时会被 smoke 依赖检查拦截，因此后端 HTTP 验证按 README 约定使用 conda `base`。

二次分析：

1. 这次补的是刷新和分享链接恢复风险，不替代真实 DOCX 全流程 smoke。
2. 修复后置复跑计划仍由 `paper-formater` 修复 DSL 应用产物提供，后端只持久化和透传。
3. AI evidence/lane audit 仍由引擎生成，Web 后端只做 token 鉴权、artifact 读取和恢复。

### 2026-05-06 后端任务时间线契约记录

本轮继续补 Web 编排层的可验证边界，不改前端页面和 `../paper-formater` 引擎：

1. `paper/backend/test/test_task_timeline_contract.py` 新增 FastAPI TestClient 契约测试。
2. 测试覆盖 `GET /api/sessions/{session_id}/tasks` 必须携带 share token。
3. 测试覆盖任务列表默认只返回摘要和 `has_result`，只有 `include_result=true` 时才返回完整 task result。
4. 测试覆盖 `GET /api/tasks/{task_id}` 继续按任务 context 关联的 session/document 校验 token。

结果分析：

1. 任务时间线现在更适合作为前端任务面板和会话恢复的稳定数据源。
2. 任务结果默认隐藏，避免 React 页面在列表态误消费引擎内部 artifact。
3. 后端仍只做 session/task/artifact 编排，不解释格式规则、修复 DSL 或 OOXML。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：后端 4 项契约测试通过；部署脚本 check-only 通过。

### 2026-05-06 解析进度 HTTP Smoke 结果

本轮补齐真实 DOCX 解析期间的进度轮询和恢复验证：

1. 新增 `backend/scripts/smoke_parse_progress.py`，使用 `PAPER_WEB_TASK_BACKEND=thread` 上传真实 `.docx` 并发起解析。
2. smoke 验证 `/api/tasks/{task_id}` 可轮询 parse progress，完成后最终阶段为 `parse_artifacts_ready`。
3. smoke 验证 `/api/sessions/{session_id}/tasks` 默认 timeline 会保留 progress 且隐藏 result。
4. smoke 验证 `include_result=true` 时同一条 parse task 可恢复完整 result，同时 progress 与 task 详情一致。
5. 运行过程中发现 thread 后端并发读写 task JSON 时可能读到空文件，已把 `backend/app/storage/filesystem.py::write_json` 改为临时文件写入后原子 replace。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=thread PAPER_WEB_TASK_THREAD_WORKERS=1 PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_parse_progress.py --timeout 300 --poll 0.2
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest backend/test/test_task_timeline_contract.py backend/test/test_parse_progress_contract.py
```

结果：解析进度 smoke 通过；最终 progress 包含 `manifest_path`、`content_map_path`、`chapter_map_path`、batch 产物路径和 `use_ai=false`；相关任务契约测试 4 项通过。

二次分析：

1. Web 后端现在能证明真实解析期间的 progress 可通过 task 详情和 session timeline 恢复，不再只依赖 mocked progress 单测。
2. 原子写修复属于 Web 编排层基础设施，不改变 `paper-formater` 的解析、规则、修复 DSL 或模板生成逻辑。
3. 当前 smoke 使用模板 DOCX 回退样本；有 `out/<学生姓名>/` 样本时会优先使用学生论文。

### 2026-05-06 AI provider 解析进度 HTTP Smoke 结果

本轮把解析进度 smoke 扩展到受控 AI provider 分支，并同步修复 sibling 引擎仓库的 progress callback 传播：

1. `../paper-formater` 的 `PaperFormatterService.parse_document(progress_callback=...)` 现在会把同一个回调传入内容解析和章节解析的 AI provider 路径。
2. `backend/scripts/smoke_parse_progress.py` 新增 `--ai-stub`，使用本地 `codex-cli` stub 返回 JSON，不依赖真实外部 provider。
3. smoke 断言轮询期间能看到 `ai_provider_call_start/end`。
4. smoke 断言最终 task progress、session timeline 和 `include_result=true` 恢复结果都保留 `provider=codex-cli`、`prompt_type` 和 `timeout`。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=thread PAPER_WEB_TASK_THREAD_WORKERS=1 conda run -n base python backend/scripts/smoke_parse_progress.py --timeout 300 --poll 0.02 --ai-stub
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：AI stub 解析进度 smoke 通过；后端契约测试通过；部署脚本 check-only 通过。

二次分析：

1. Web 编排层现在能恢复真实 AI provider 调用阶段，不再只恢复本地解析阶段。
2. 本地 stub 只验证进度、provider 元数据和 session 恢复；真实 DeepSeek/Codex/Gemini 的质量与超时仍需在有凭据环境单独验证。
3. 该改动继续保持功能与 Web 框架分离：FastAPI 不解释 AI 输出，React 只消费任务 progress facts。

## 当前进展

已落地：

1. FastAPI 后端骨架和本地文件系统会话存储。
2. 上传、解析、结构读取、结构确认、规则运行、规则报告读取。
3. 修复任务生成、修复队列读取、单项批准/拒绝、已批准修复应用。
4. 修复方案 DSL 定义校验和只读预览。
5. 修复方案 Markdown 文档由 `paper-formater` 编译为 JSON DSL，Web 只消费编译、校验和预览结果。
6. DOCX 生成、验收和受控下载。
7. 用户主动标记问题，生成规则候选和修复候选草案。
8. React + Vite 前端工作台骨架，覆盖上传、结构、规则、修复、标记和生成六个视图。
9. AI 修复建议可转换为同形 preview 项，进入逐项勾选、应用、生成、验收和复跑闭环。
10. AI evidence packet 审计可在 Web 修复页触发，作为真实 provider 启用前的证据质量门禁。
11. AI 规则判定就绪审计可在 Web 规则页触发，用于区分确定性规则、AI 辅助规则和 AI 主判定规则的定义完整性。
12. Web 后端高风险写接口已改为 Pydantic 请求模型，覆盖结构确认、生成、修复审批、AI preview、用户标记、候选晋级、合并包和验收门。
13. React API 客户端已定义与后端 Pydantic schema 对齐的请求类型，关键写接口调用点显式声明 request body。
14. React 工作台共享响应/视图类型已拆入 `frontend/src/types/workflow.ts`，为后续 `pages/` 与 `components/` 拆分建立边界。
15. React 入口已拆为挂载层与 App shell：`frontend/src/main.tsx` 只挂载应用，工作台主体位于 `frontend/src/app/App.tsx`。
16. 上传页与结构确认页已拆入 `frontend/src/pages/`；结构树、论文阅读区和结构复核列表已拆入 `frontend/src/components/structure/`。
17. 结构视图纯函数已拆入 `frontend/src/lib/structure.ts`，用于构建结构树、提取复核项、渲染目录/列表/表格/签名等只读展示模型。
18. 规则报告页已拆入 `frontend/src/pages/RulesPage.tsx`，规则页派生函数已拆入 `frontend/src/lib/rules.ts`。
19. 修复审批页已拆入 `frontend/src/pages/FixesPage.tsx`，App shell 继续只保留修复相关 API action、选择状态和生成复跑编排。
20. 修复方案执行能力审计已接入，Web 可展示每条正式修复方案对应的确定性执行器、AI 建议队列、人工/资产阻断或不可执行状态。
21. 规则页内部展示已拆入 `frontend/src/components/rules/`，规则库摘要、AI readiness 摘要和规则报告 drilldown 只消费 props，不调用 API 或解释规则定义。
22. 会话级 AI 审计恢复接口已落地，刷新页面后可从 session artifact 恢复 AI evidence audit 与 AI lane audit。
23. 论文级解析历史已接入：上传后停留在论文页，列出该 `document_id` 下全部解析流程，用户可选择历史流程或发起新的解析。
24. 前端已支持论文链接和解析流程链接恢复；跨机器访问同一后端时，可通过 `document_id/session_id` URL 参数进入对应历史或流程。
25. 前端上传预检已接入：重复文件在发送上传请求前即可发现，并直接进入已有论文历史列表。
26. 分享 token 边界已接入：新上传记录返回 `share_token`，前端分享链接携带 token，后端读取论文、session、task 和下载时校验 token。
27. 后续任务 context 已补齐 `document_id` 和 `paper_id`，便于从任务聚合到论文。
28. 前端顶部导航已按主业务流程与辅助工作区分组：上传、结构解析、规则检查、修复处理、生成下载为主流程，AI 审计和主动标记为辅助入口。
29. 前端当前阶段说明已展示阶段目标和建议下一步，用于降低不同流程页面之间的认知干扰。
30. 主动标记页已拆成“提交问题”和“规则治理”两个互斥模式，普通用户默认只处理问题提交和候选审核，规则维护链路集中在治理模式。
31. 规则检查页已聚焦当前论文检查报告；格式规则库改为辅助工作区里的单独只读页面。
32. 修复处理页已聚焦可修复违规问题：可修复项逐条展示 before/after 并由用户确认采用，不可修复项置灰展示。
33. 规则检查页重新聚焦论文检查报告：只负责运行规则、生成待修复任务、进入修复处理或进入生成，不再承载逐项修复采用和复跑。
34. 前端新增无依赖 workflow smoke，覆盖主流程导航、规则页到修复页 handoff、生成下载页职责和 README 流程指引。
35. 规则检查页顶部按钮已收敛为运行规则、生成待修复任务、进入修复处理、进入生成；规则库和 AI 配置移入诊断折叠区。
36. 结构页已重命名为结构解析，并把顶部确认区收敛为当前状态、解析概览和确认/派生细节三组。
37. 顶部任务状态已从默认历史时间线改为主流程工作流状态条，突出当前执行任务和每个主流程节点状态。
38. 生成下载页已收敛为生成后验证、产物状态、未解决与新增问题和折叠诊断，在线预览暂时隐藏，避免把生成成功误读为格式通过。
39. 顶部导航已改为主流程常驻、辅助工作区折叠，避免 AI 审计、规则库和主动标记干扰标准论文处理流。
40. 普通生成任务已改为生成、验收、生成后规则对比的复合契约，前端按已解决、仍未解决和新增问题展示生成后验证。
41. 辅助工作区进入后会自动展开并保留当前辅助页高亮，避免辅助页被折叠导航隐藏。
42. 前端新增“当前步骤边界”栏，逐页说明本页只处理什么、不处理什么、完成后交接到哪里。
43. 生成下载页“未解决与新增问题”表格补充定位信息和问题对象，尽量展示章节、小节、块号、题注和文本片段。
44. 前端新增“AI 修复”辅助页，AI 证据审计和 AI 建议预览不再出现在修复处理主页面。
45. 主流程页新增前置“进入条件”提示，用户进入页面即可看到当前步骤是否等待、需处理或可继续。
46. 格式规则库只读页已改为辅助目录：展示页面边界、规则库概览、分类/执行方式/AI 使用/AI 就绪分布和规则卡片，不承载当前论文规则运行或修复生成。
47. 上传页新增“上传解析处理台”，把入口状态拆成论文记录、解析流程和结构交接三段，避免用户在上传页混淆历史流程选择与结构解析。
48. 结构解析页已移除独立“待复核解析项”列表，结构确认入口聚焦解析概览、论文阅读区、结构树和状态指标。
49. 结构解析页已移除底部确认摘要、确认阻断、派生摘要和派生产物卡片，确认/派生状态只保留在顶部指标里。
50. 上传页补充长文件名、长链接和解析历史行的布局保护，源码级约束移动端单列和长文本换行。
51. 前端已移除顶部“当前步骤边界”和“进入条件”小部件，只保留推荐操作顺序和底部主流程交接。

尚未落地：

1. 异步任务队列和长任务进度流。
2. 预览从当前只读 HTML/Markdown iframe 继续升级到更接近 Word 分页效果的渲染。
3. 数据库、对象存储和用户账号。
4. 候选规则自动生成正式规则 patch 前的样本回放/coverage audit 流程。
5. 可用依赖环境下的 HTTP smoke test。
6. 生成页继续从 `frontend/src/app/App.tsx` 拆入 `pages/` 与 `components/`。
7. 分享链接的访问控制；当前本地阶段只依赖不可猜测 ID 和同一后端存储。
8. 规则页、修复页和主动标记页内部仍需继续按“问题处理台、审批台、治理台”重排信息密度。
9. 主动标记治理模式仍需继续拆成阶段条，并补真实浏览器 smoke 截图验证。
10. 规则库只读页仍需补真实浏览器跳转 smoke 和规则条目长文本截图验证。
11. 修复审批页仍需补真实浏览器逐项确认、置灰不可用状态和复跑按钮状态 smoke。
12. 规则检查页到修复处理页 handoff、跳过修复进入生成、生成页下载链路仍需补浏览器 smoke。
13. 当前 workflow smoke 是源码/文案契约检查，不替代浏览器点击、布局和后端联调验证。
14. 规则页按钮收敛后仍需真实浏览器检查桌面和移动宽度下按钮换行与折叠区可发现性。
15. 结构解析页仍需真实浏览器截图检查桌面和移动宽度下顶部概览、按钮换行和待复核列表信息密度。
16. 任务状态工作流条仍需真实浏览器截图检查桌面和移动宽度下节点压缩、长文案截断和折叠历史入口可发现性。
17. 生成下载页仍需真实浏览器截图检查桌面和移动宽度下状态卡、未解决/新增问题表格和下载入口。
18. 辅助工作区折叠导航仍需真实浏览器截图检查桌面和移动宽度下展开、收起、当前辅助页高亮和返回主流程后的折叠行为。
19. 当前步骤边界栏仍需真实浏览器截图检查桌面三列和移动单列换行效果。
20. 上传页仍需真实浏览器截图检查长文件名、长分享链接和解析历史行；当前沙箱禁止 Vite 监听本地端口。

## 2026-05-06 生成下载页组件边界计划

本轮继续优化主业务流程最后一步。目标不是新增生成能力，而是把前端生成下载页的职责拆清楚：页面负责主动作和最终组合，生成后验证数据整理进入 `frontend/src/lib/`，下载前风险展示进入 `frontend/src/components/generation/`。

执行计划：

1. 保持 `paper-formater`、FastAPI API、任务状态和下载接口不变。
2. 把生成后对比 payload 到用户可读风险行的转换移入纯函数，便于单测和后续后端联调。
3. 把生成后验证摘要、产物状态、未解决/新增问题表格和已解决问题表格拆成专用组件。
4. 更新前端 README 与 workflow smoke，记录页面边界并防止页面主体重新承载原始 failure 解析。
5. 完成后运行 `npm run smoke:workflow`、`npm run build` 和 `git diff --check`。

## 2026-05-06 生成下载页组件边界结果

已完成：

1. `frontend/src/lib/generation.ts` 承载生成后对比 payload 的只读派生逻辑。
2. `frontend/src/components/generation/GenerationStatusCards.tsx` 承载生成后验证与产物状态摘要。
3. `frontend/src/components/generation/GeneratedIssueTable.tsx` 承载未解决、新增和已解决问题表格。
4. `frontend/src/pages/GeneratePage.tsx` 只保留生成、下载、组件组合和诊断 JSON 折叠区。
5. `frontend/test/workflow-ui-smoke.mjs` 增加生成页边界检查，确保页面仍聚焦“未解决与新增问题”和下载前风险。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 9 项通过；React/Vite 生产构建通过；diff 空白检查通过。没有改动 FastAPI 后端、下载接口、任务流或 `paper-formater` 引擎。

剩余风险：

1. 仍需真实浏览器检查生成下载页在桌面和移动宽度下的长文案换行。
2. 仍需真实 DOCX 生成结果回放，确认 `failure_details` 丰富 payload 在表格中都能转成用户可读定位。

## 2026-05-06 上传页解析入口处理台结果

本轮继续围绕主流程清晰度处理入口页：上传页不再只展示文件输入和解析历史，而是先告诉用户当前处于论文记录、解析流程和结构交接的哪一步。

已完成：

1. `frontend/src/pages/UploadPage.tsx` 新增“上传解析处理台”，分为论文记录、解析流程、结构交接三段。
2. 处理台根据现有前端状态显示等待上传、上传处理中、已建立论文记录、需要选择历史流程、尚未发起解析和可交接结构解析。
3. `frontend/src/styles.css` 复用规则处理台的紧凑卡片样式，并补移动端单列布局。
4. `frontend/test/workflow-ui-smoke.mjs` 增加上传页契约检查。
5. 没有改动 FastAPI 后端、`paper-formater` 引擎、上传去重、session 恢复、任务轮询或结构解析逻辑。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器上传页截图 smoke。

二次分析：

1. 上传页现在只回答“有没有论文记录、有没有选中解析流程、能否交接结构解析”，不会把结构确认或规则检查提前混入入口页。
2. 该改动继续保持功能与 Web 框架分离：前端只读已有 controller 状态并展示下一步，不解释 DOCX、规则或修复 DSL。
3. 剩余风险是视觉层：仍需真实浏览器检查桌面三列和移动单列下长链接、长文件名与解析历史按钮是否换行自然。

## 2026-05-06 结构解析页移除待复核解析项结果

根据用户反馈，本轮移除结构解析页中的独立“待复核解析项”区域，让结构页只保留解析概览、论文阅读区、结构树、状态指标和诊断 JSON。

已完成：

1. `frontend/src/pages/StructurePage.tsx` 删除 `StructureReviewList` 渲染，页面不再出现“待复核解析项”列表。
2. 删除 `frontend/src/components/structure/StructureReviewList.tsx`，避免后续重新接回第二套结构复核入口。
3. `frontend/src/app/workflowSupport.ts` 和 `frontend/src/app/App.tsx` 的结构阶段文案改为围绕解析概览、论文阅读区和结构树。
4. `frontend/src/pages/UploadPage.tsx` 的结构交接提示同步改为结构确认入口，不再承诺展示待复核项。
5. `frontend/test/workflow-ui-smoke.mjs` 增加负向检查，确认结构页不再渲染 `StructureReviewList` 或“待复核解析项”。
6. 没有改动 FastAPI 后端、`paper-formater` 结构解析、结构确认 API、规则检查、修复 DSL 或生成逻辑。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 14 项通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器结构页截图 smoke。

二次分析：

1. 结构解析页现在只通过结构树做审阅和确认，减少“结构树”和“待复核列表”两个入口之间的认知分叉。
2. `extractStructureReviewItems` 和 `allStructureConfirmableItems` 仍保留在视图纯函数中，供全部接受和结构确认 payload 使用；本轮只是移除独立列表 UI。
3. 剩余风险是视觉层：仍需真实浏览器检查结构树节点按钮、状态指标和长章节标题在移动宽度下的换行效果。

## 2026-05-06 结构解析页移除底部确认摘要结果

根据用户反馈，本轮继续收敛结构解析页，移除页面靠近底部的确认/派生摘要卡片，避免结构确认后的调试信息干扰主流程判断。

已完成：

1. `frontend/src/pages/StructurePage.tsx` 删除“确认摘要”和“确认阻断”卡片。
2. `frontend/src/pages/StructurePage.tsx` 删除“派生摘要”和“派生产物”卡片。
3. 顶部结构概览仍保留确认状态、派生状态和确认进度，用于判断是否可进入规则检查。
4. `frontend/test/workflow-ui-smoke.mjs` 增加负向检查，确认结构页不再渲染这四个底部摘要标题。
5. 没有改动 FastAPI 后端、`paper-formater` 结构确认、确认应用、派生产物生成、规则检查或生成逻辑。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 14 项通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器结构页截图 smoke。

二次分析：

1. 结构页现在只在顶部展示可行动状态，底部不再重复展示原始确认/派生摘要。
2. 结构确认和确认应用的底层产物仍会写入并被后续规则检查消费；本轮只是移除前端主流程中的摘要卡片。
3. 剩余风险是视觉层：仍需真实浏览器检查结构页底部删除卡片后，退修标记结果和原始结构 JSON 是否仍位于合理的诊断位置。

## 2026-05-06 移除顶部流程说明小部件结果

根据用户反馈，本轮移除前端页面顶部的“本页只处理、本页不处理、完成后交接”以及“进入条件、当前页面”小部件，减少主流程页面顶部信息密度。

已完成：

1. `frontend/src/app/App.tsx` 删除 `stepBoundary` 区块。
2. `frontend/src/app/App.tsx` 删除 `WorkflowEntryReadiness` 组件和渲染入口。
3. `frontend/src/styles.css` 删除 `stepBoundary` 和 `workflowEntryReadiness` 样式及移动端引用。
4. `frontend/test/workflow-ui-smoke.mjs` 改为负向检查，确认这些顶部小部件不会回归。
5. 底部“主流程交接”仍保留，继续展示上一步、当前步骤、下一步和交接条件。
6. 没有改动 FastAPI 后端、`paper-formater` 引擎、任务状态、规则报告、修复队列或生成逻辑。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 14 项通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器页面截图 smoke。

二次分析：

1. 页面顶部现在只保留阶段说明和推荐操作顺序，信息层级更轻。
2. 交接条件仍在底部主流程交接条中，避免完全丢失流程状态判断。
3. 剩余风险是视觉层：仍需真实浏览器检查删除这些顶部区块后页面首屏高度和工作区起始位置。

## 2026-05-06 修复处理页主动作收敛计划

本轮继续处理主业务流程清晰度。修复处理页当前把确定性修复、AI 辅助修复、修复库诊断和生成入口放得过近，容易让普通用户误以为 AI 审计是每次修复必做步骤。

执行计划：

1. 修复处理页顶部只展示主线动作：生成修复预览、应用已确认修复并复跑、生成论文。
2. AI 证据审计和 AI 建议预览下沉到独立折叠区，作为内容理解型问题的辅助能力。
3. 增加修复处理进度摘要，把待处理、可修复、已选择、复跑状态前置。
4. 维持后端 API、任务状态、修复 DSL、AI evidence audit 和 AI preview 数据结构不变。
5. 更新前端 workflow smoke 和 README 使用指引。

## 2026-05-06 修复处理页主动作收敛结果

已完成：

1. 修复处理页主动作收敛为生成修复预览、应用已确认修复并复跑、生成论文。
2. 新增修复处理进度摘要，优先展示当前待处理量、可预览量、已确认量和复跑状态。
3. AI 证据审计和 AI 建议预览下沉到“AI 辅助修复”折叠区，继续要求用户确认。
4. 修复库能力诊断保持折叠展示，仍用于调试规则/修复定义覆盖情况。
5. Workflow smoke 增加修复页职责检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 10 项通过；React/Vite 生产构建通过；diff 空白检查通过。

剩余风险：

1. 未运行真实浏览器桌面和移动截图 smoke。
2. 需要在真实修复队列上检查长规则名、长 before/after 文案和 AI 折叠区的换行效果。

## 2026-05-06 主流程交接条件提示计划

本轮继续优化主业务流程清晰度。底部“主流程交接”已经解决页面末尾不知道去哪里的问题，但它目前没有告诉用户下一步是否已经具备条件，容易把“可点击下一页”和“当前步骤已完成”混在一起。

执行计划：

1. 保持 FastAPI API、任务状态、`paper-formater` 引擎、格式规则、修复 DSL、AI preview 和生成下载接口不变。
2. 在 `frontend/src/app/App.tsx` 中为主流程交接条增加状态提示：等待上传、等待解析、待提交结构确认、待运行规则、待生成修复队列、待确认修复、可进入生成、可下载等。
3. 状态提示只读取现有 controller state，不引入新的跨页面业务判断或后端字段。
4. 辅助工作区继续不展示主流程交接条，避免 AI 审计、AI 修复、规则库和主动标记干扰标准论文处理流。
5. 更新 `frontend/README.md` 和 `frontend/test/workflow-ui-smoke.mjs`，把交接条从“静态导航”升级为“导航 + 条件提示”的契约。

## 2026-05-06 主流程交接条件提示结果

已完成：

1. `frontend/src/app/App.tsx` 新增 `buildHandoffReadiness`，为上传、结构解析、规则检查、修复处理和生成下载派生交接条件。
2. 主流程交接条新增“交接条件”卡片，区分等待、需处理和可继续三类状态。
3. 上传页提示等待解析/选择流程/可进入结构解析；结构页提示提交或应用结构确认；规则页提示运行规则、生成待修复任务或进入修复处理；修复页提示生成预览、应用复跑或进入生成；生成页提示生成、查看验证或下载。
4. 辅助工作区仍不展示主流程交接条，AI 审计、AI 修复、规则库和主动标记不参与交接条件。
5. Workflow smoke 增加交接条件契约检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 12 项通过；React/Vite 生产构建通过；diff 空白检查通过。

剩余风险：

1. 未运行真实浏览器桌面和移动截图 smoke。
2. 交接条件目前只读取前端已加载状态；如果用户直接跳页但相关 artifact 尚未恢复，提示会要求刷新或回到前序动作。

## 2026-05-06 主流程交接导航计划

本轮继续围绕前端主业务流程做小步优化。当前五步主流程已经拆开，但页面完成后的“去哪里”主要依赖顶部导航和说明文案；用户在页面底部处理完列表、报告或修复项后，仍要回到顶部寻找下一步。

执行计划：

1. 保持 `paper-formater` 引擎、FastAPI 后端、任务状态、规则报告、修复预览和生成下载 API 不变。
2. 在 React App shell 为主流程页增加统一的流程交接条，明确显示上一步、当前步骤和下一步。
3. 交接条只在上传、结构解析、规则检查、修复处理、生成下载五个主流程页展示；辅助工作区继续通过折叠导航进入。
4. 更新 `web/frontend/README.md` 的使用指引，说明页面底部也可按交接条推进流程。
5. 更新 workflow smoke，防止交接条缺失或错误出现在辅助页面。

## 2026-05-06 主流程交接导航结果

已完成：

1. `frontend/src/app/App.tsx` 新增 `WorkflowHandoff`，在主流程页面底部统一展示上一步、当前步骤和下一步。
2. 交接条的相邻步骤来自现有 `stages` 定义，不在页面组件里重复维护流程顺序。
3. 辅助工作区页面不渲染交接条，避免 AI 审计、规则库和主动标记被误读为主流程必经步骤。
4. `frontend/src/styles.css` 增加桌面三列、移动单列布局，保持工作台式紧凑展示。
5. `frontend/test/workflow-ui-smoke.mjs` 增加交接条和辅助页面隔离检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 10 项通过；React/Vite 生产构建通过；diff 空白检查通过。真实浏览器 smoke 未完成：当前沙箱拒绝 Vite 监听 `127.0.0.1`/`::1` 端口，Codex in-app browser 也未发现可用 IAB 后端。

剩余风险：

1. 需要在可用浏览器环境检查交接条桌面三列、移动单列和长中文文案换行。
2. 后续可按真实操作数据决定是否把下一步按钮改成带条件状态，例如规则报告未生成时提示先运行规则。

## 2026-05-06 主动标记治理阶段条计划

本轮继续围绕“主流程清晰、支撑流程不干扰主流程”推进。主动标记页已经拆成“提交问题”和“规则治理”两个模式，但治理模式仍把导出草案、样本回放、patch 预览、审阅包、晋级计划、合并包和验收门排列成一组按钮，用户很难判断当前治理链路停在哪一步。

执行计划：

1. 保持 `paper-formater` 规则候选、修复候选、草案导出、回放、patch、合并包和验收门 API 不变。
2. 在 `web/frontend` 的主动标记治理模式增加阶段条，把七个治理动作按顺序展示为未开始、当前可执行、已完成或阻断。
3. 将当前阶段摘要前置展示，明确下一步动作、前置依赖和该阶段产物，降低治理按钮之间的互相干扰。
4. 更新 `web/frontend/README.md` 使用指引和 workflow smoke，防止治理模式回退成纯按钮堆叠。
5. 完成后运行 `npm run smoke:workflow`、`npm run build` 和 `git diff --check`。

## 2026-05-06 主动标记治理阶段条结果

已完成：

1. `frontend/src/pages/MarksPage.tsx` 的规则治理模式新增“规则治理阶段条”，按导出草案库、样本回放、patch 预览、导出审阅包、晋级计划、合并包、验收门展示状态。
2. 当前治理阶段前置展示下一步动作、依赖和产物；按钮只有在前置产物存在时可执行。
3. 原来的治理动作 toolbar 已移除，普通“提交问题”模式仍只保留问题表单、候选规则和候选修复审核。
4. `frontend/src/styles.css` 增加桌面双栏与移动单栏布局，避免七个治理动作挤在一个横向按钮组里。
5. `frontend/test/workflow-ui-smoke.mjs` 增加主动标记治理阶段条契约检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 11 项通过；React/Vite 生产构建通过；diff 空白检查通过。没有改动 FastAPI 后端、`paper-formater` 引擎、候选治理 API、规则定义或修复 DSL。

二次分析：

1. 该改动继续把标准论文处理主流程和规则库候选治理分离；主动标记仍是辅助工作区，不会出现在五步主流程中。
2. 阶段条比按钮组更符合候选规则入库的真实顺序，能减少“直接点合并包/验收门”的误用。
3. 剩余风险是未运行真实浏览器桌面和移动截图 smoke；长中文依赖说明和阶段卡片按钮仍需在真实 viewport 下检查。

## 2026-05-06 规则库只读页目录化体验计划

本轮继续处理辅助工作区和主流程的边界。规则库已经移出规则检查页，但只读页目前仍是摘要 JSON 加长表格，用户需要自己从规则 ID、分类、执行器和 AI 使用方式里判断规则覆盖重点，容易把它误当成规则检查或维护页面。

执行计划：

1. 保持 FastAPI `/api/rules/catalog`、`paper-formater` 规则定义、AI readiness 和规则检查流程不变。
2. 在 `frontend/src/pages/RuleCatalogPage.tsx` 中增加只读目录视图：按分类、执行方式、AI 使用方式和修复覆盖展示规则库概览。
3. 增加本页边界提示，明确规则库页只用于理解正式规则覆盖，不运行当前论文规则、不生成修复队列、不修改正式库。
4. 将规则条目从无上下文长表格改为可扫描卡片，优先展示规则 ID、分类、等级、执行策略、AI 使用方式、修复覆盖和描述。
5. 更新 `frontend/README.md` 使用指引与 workflow smoke，防止规则库页重新变成 JSON/长表格或混入主流程动作。

## 2026-05-06 规则库只读页目录化体验结果

已完成：

1. `frontend/src/pages/RuleCatalogPage.tsx` 增加“本页只做/本页不做/完成后”边界提示，明确规则库页不检查当前论文、不生成修复队列、不写正式规则库。
2. 规则库摘要改为目录分布：规则库概览、分类目录、执行方式、AI 使用方式和 AI 就绪状态。
3. 规则条目从长表格改成只读卡片，展示规则 ID、描述、分类、等级、结构节点、执行策略、AI 使用、就绪状态和修复覆盖。
4. `frontend/src/styles.css` 增加桌面双列/三列与移动单列样式，为后续真实浏览器长文本截图 smoke 做准备。
5. `frontend/test/workflow-ui-smoke.mjs` 增加规则库页只读和辅助边界检查，阻止“运行规则”“生成待修复任务”回到规则库页。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 13 项通过；React/Vite 生产构建通过；diff 空白检查通过。没有改动 FastAPI 后端、`paper-formater` 引擎、格式规则定义、修复 DSL、规则检查任务或 AI readiness 接口。

二次分析：

1. 主流程边界更清楚：规则检查页负责当前论文报告，规则库页只解释正式规则覆盖。
2. 规则设计视角更清楚：目录分布能快速看出 deterministic/AI/human 规则占比和修复覆盖缺口，但不在前端解释规则语义。
3. 剩余风险仍是真实浏览器桌面/移动截图 smoke 未完成，长规则描述和修复覆盖徽标需要在真实 viewport 下检查换行。

## 2026-05-05 论文历史入口结果

已完成：

1. 后端新增 `GET /api/documents/{document_id}/sessions`，按更新时间返回同一论文的全部解析流程摘要。
2. 后端新增 `GET /api/sessions/{session_id}`，用于分享链接按解析流程恢复 session 摘要和完整 session 状态。
3. 前端上传后不再自动解析；上传只进入论文页并加载历史列表。
4. 前端新增“发起解析”和历史流程选择，选择后恢复结构、规则、修复、AI 审计、标记、预览和任务历史。
5. 前端 URL 参数支持 `document_id` 和 `session_id`，用于论文历史页和解析流程页分享。

验证：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-document-history-pycache python3 -m py_compile $(find app -name '*.py' -print)
conda run -n base python - <<'PY'
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)
print(client.get("/api/health").status_code)
PY

cd ../frontend
npm run build
```

结果：后端 Python 编译通过；FastAPI TestClient 可加载 app；前端 TypeScript/Vite 生产构建通过。未运行真实浏览器分享链接 smoke。

二次分析：

1. `document_id` 保持内容哈希语义，适合把重复上传导向同一论文历史。
2. `session_id` 保持流程语义，适合承载结构确认、规则检查、修复、生成和下载状态。
3. 后续如需外部分享，应增加登录或 share token，否则知道 ID 的访问者可以读取同一后端上的论文内容。

## 2026-05-05 重复上传预检结果

已完成：

1. 前端上传前使用 `crypto.subtle.digest("SHA-256", file.arrayBuffer())` 计算文件 hash。
2. 前端用 `sha256.slice(0, 16)` 得到候选 `document_id`，先请求 `GET /api/documents/{document_id}`。
3. 如果后端存在论文记录且完整 `sha256` 一致，前端跳过 `POST /api/documents`，直接加载 `GET /api/documents/{document_id}/sessions`。
4. 页面显示重复文件提示，用户仍可在历史列表中选择旧流程或点击“发起解析”创建新流程。
5. 后端上传接口不变，继续作为可信 hash 计算和去重兜底。

验证：

```bash
cd web/frontend
npm run build
cd ..
git diff --check
```

结果：前端 TypeScript/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器大文件上传预检 smoke。

## 2026-05-05 分享权限与任务归属结果

已完成：

1. 新上传论文记录生成 `share_token`，重复上传同一文件沿用已有 token。
2. `GET /api/documents/{document_id}`、`GET /api/documents/{document_id}/sessions`、`GET /api/sessions/{session_id}`、session 产物接口、task 查询和下载接口均校验 token。
3. 前端 API 客户端会把 URL 中的 `token` 自动追加到 `/api/` 请求；下载 URL 也会携带 token。
4. 论文链接和解析流程链接均包含 token。
5. 所有会话级任务 context 通过 `task_context_for_session()` 写入 `session_id`、`document_id` 和 `paper_id`；解析任务也写入 `paper_id`。
6. session 摘要返回 `parse_run_id=session_id`，兼容产品语义。

验证：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-share-token-pycache python3 -m py_compile $(find app -name '*.py' -print)
conda run -n base python - <<'PY'
# FastAPI TestClient smoke:
# token 缺失访问 document/session/task 返回 403；
# 携带正确 token 返回 200。
PY

cd ../frontend
npm run build
cd ..
git diff --check
```

结果：后端编译通过；token smoke 通过；前端构建通过；diff 空白检查通过。未运行真实浏览器跨机器分享链接 smoke。

边界说明：

1. 当前 token 是本地文件系统记录里的随机 bearer token，不是用户账号体系。
2. 旧数据没有 `share_token` 时暂时兼容放行，避免破坏已有本地调试数据。
3. 任何拿到 token 的人仍可访问对应论文，生产化还需要账号、过期时间或可撤销分享记录。

## 2026-05-05 未生成预览 500 修复结果

已完成：

1. 修复 `latest_generated_docx()` 对空 `generated_docx_batch_path` 的处理，避免 `Path("")` 变成当前目录 `.`。
2. 生成批次路径缺失、为空、指向目录或非文件时统一返回 404 语义，由预览服务转换为 `download_ready=false`。
3. 批次内单条生成稿路径为空或不是文件时跳过，不再把目录当成可下载 DOCX。
4. 新增 `backend/scripts/smoke_preview_without_generation.py`，覆盖有 content-map 但还未生成 DOCX 时 preview 返回 200。

验证：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-preview-pycache python3 -m py_compile $(find app scripts -name '*.py' -print)
conda run -n base python scripts/smoke_preview_without_generation.py
```

结果：预览接口在未生成稿时返回 `preview_ready`，`summary.generated=false`，`summary.download_ready=false`；缺 token 仍返回 403。未运行真实浏览器预览页 smoke。

## 2026-05-05 AI 审计恢复结果

已完成：

1. 后端新增 `GET /api/sessions/{session_id}/ai-audits`，只读恢复会话中已落盘的 AI evidence audit 与 AI lane audit。
2. 恢复接口读取 session 记录的 artifact JSON，不重新运行 AI provider、不解析格式规则、不执行修复 DSL。
3. 前端新增 `AiAuditRestorePayload`，缓存会话恢复时调用 `loadAiAudits()`。
4. AI 审计页刷新后可继续展示 evidence summary、lane summary 和 lane 列表。

验证：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-ai-audit-restore-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
conda run -n base python -c "... get_session_ai_audits smoke ..."
cd ../frontend
npm run build
rg "ai-audits|loadAiAudits|AiAuditRestorePayload" src -n
```

结果：后端编译和 AST 解析通过；函数级 smoke 能从临时 session 读回 AI evidence 与 `rule_judgement` lane；前端生产构建通过。未运行真实浏览器刷新 smoke。

二次分析：

1. Web 边界保持不变：FastAPI/React 只恢复引擎产物，不重判规则。
2. AI 能力链路更完整：规则 readiness、证据质量和分层车道不再只依赖浏览器内存。
3. 下一步可补浏览器 smoke，覆盖上传、运行 AI 审计、刷新页面、恢复 AI 审计页。

## 2026-05-05 规则报告组件化结果

已完成：

1. 新增 `frontend/src/components/rules/RuleCatalogSummary.tsx`，展示正式格式规则库摘要和只读分布 JSON。
2. 新增 `frontend/src/components/rules/AiRuleReadinessSummary.tsx`，展示 AI 规则判定 readiness 摘要。
3. 新增 `frontend/src/components/rules/RuleReportDrilldown.tsx`，承载论文块高亮、失败项分组、处理建议和“转为标记”入口。
4. `frontend/src/pages/RulesPage.tsx` 收敛为页面 action、选中规则状态、派生数据和组件组装，当前为 `106` 行。
5. `frontend/src/lib/rules.ts` 新增 `RuleIssueGroup` 类型，继续只做规则报告到前端视图模型的纯函数派生。

验证：

```bash
cd web/frontend
npm run build
cd ..
rg "RuleCatalogSummary|AiRuleReadinessSummary|RuleReportDrilldown|RuleIssueGroup|components/rules" frontend/src -n
wc -l frontend/src/pages/RulesPage.tsx frontend/src/components/rules/*.tsx frontend/src/lib/rules.ts
```

结果：React/Vite 生产构建通过；静态检查确认新规则组件、规则分组类型和页面接入存在。未运行 live FastAPI/browser 规则报告联调。

二次分析：

1. 论文结构解析：规则 drilldown 只用结构树定位和高亮论文块，不改 `content-map/chapter-map`。
2. 格式规则分析：规则库摘要、AI readiness 和会话规则报告仍来自后端/`paper-formater`，前端不复制规则判定。
3. 模板生成与内容填充：本轮不触发生成；修复队列和模板生成仍由既有页面 action 调用后端。
4. Web 框架分离：规则页组件不调用 API、不解析规则 JSON、不计算修复覆盖，页面只负责组装。
5. AI 能力：AI readiness 摘要被独立展示，便于后续区分 deterministic、ai_assisted、ai_primary 和 human_required。

## 2026-05-05 任务轮询复查结果

复查结果：当前 `frontend/src/app/useWorkflowController.ts` 中 `apply_preview_fixes_and_rerun` 完成监听已经是单一分支，不存在重复嵌套的 `lastTask.result` 判断，本轮没有进行代码改动。

验证：

```bash
cd web/frontend
npm run build
rg "apply_preview_fixes_and_rerun|loadPreview|setRepairRerun" src/app src/components -n
cd ../backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-task-polling-check-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
```

结果：前端生产构建通过；后端 Python 编译和 AST 解析通过；静态检查确认修复复跑完成后仍会写入 `repairRerun`、刷新预览并更新任务面板。未运行 live FastAPI/browser DOCX 复跑联调。

## 2026-05-05 修复复跑任务链计划

当前解析、规则检查、生成和验收已经进入可切换 task backend；下一步把修复页的 `apply-preview-and-rerun` 从同步复合请求改为后台任务链。该任务链仍只调用 `paper-formater` service API，不在 Web 层解释修复 DSL、格式规则、OOXML 或 AI 输出。

执行目标：

1. 后端提交 `apply_preview_fixes_and_rerun` 后台任务，任务内部按应用修复、生成 DOCX、验收生成稿和规则对比顺序执行。
2. 任务失败写入 session `fix_rerun_failed` 与 task error。
3. 前端收到 `task_id` 后展示任务状态，完成后读取 task result，刷新预览和下载状态。
4. AI preview 仍必须由用户选择批准后才能进入任务链。

## 2026-05-05 修复复跑任务链结果

已完成：

1. 后端 `POST /api/sessions/{session_id}/fixes/apply-preview-and-rerun` 已改为后台任务接受态。
2. 任务内部继续只调用 `paper-formater` service：应用修复、生成 DOCX、验收生成稿、规则对比。
3. session 状态新增修复复跑阶段：`fix_rerun_queued`、`applying_preview_fixes`、`generating_after_fix`、`validating_after_fix`、`comparing_generated_rules` 和 `fix_rerun_failed`。
4. 前端在任务完成后才设置修复复跑结果并刷新在线预览；下载就绪仍以后端 preview 结果为准。
5. 任务状态面板已展示修复复跑任务的进度、完成和失败文案。

验证：后端 Python 编译和 AST 解析通过，前端 `npm run build` 通过，静态检查确认任务链和前端刷新联动存在。未运行 live FastAPI/browser smoke。

## 2026-05-05 上传规则 Smoke 结果

本轮新增 `backend/scripts/smoke_upload_rules.py`，把 Web 第一阶段核心链路固化为可重复脚本：上传真实 `.docx`、提交解析任务、读取结构、提交规则任务、读取规则报告，并校验后端返回 `issue_view`。

执行结果：

1. 系统 `python3` 环境缺 `fastapi`、`starlette` 和 `python-multipart`，smoke 按设计以退出码 `2` 报出环境依赖缺失。
2. README 推荐的 conda `base` 后端环境可用，`scripts/setup_backend.sh --check` 通过。
3. 使用 `PAPER_WEB_TASK_BACKEND=inline conda run -n base python scripts/smoke_upload_rules.py --docx '../../out/陈亮新/陈亮新-毕业设计说明书(4).docx' --timeout 240` 跑通真实上传、解析、规则和报告读取。
4. smoke 输出解析任务 `completed`、规则任务 `completed`、`1` 份规则报告、`16` 个 `issue_view` 问题，分组为结构阻断 `1`、可规则修复 `15`。
5. 后端 app/scripts Python 编译通过，AST 解析通过。
6. 前端 `npm run build` 通过。

二次分析：

1. Web 仓库边界保持不变：smoke 只调用 HTTP API，不直接调用 `paper-formater` 引擎 service。
2. 规则报告展示所需 `issue_view` 已进入 smoke 验收条件，后续问题列表可读性不再只依赖静态历史报告。
3. 下一个最小可验证目标是扩展到修复 preview、生成、验收、在线预览和下载，并补浏览器工作台交互 smoke。

## 2026-05-05 修复库目录化计划

当前 Web 修复页已经能生成修复队列、预览 DSL 修复、审计 AI evidence、预览 AI 建议、逐项选择并应用复跑；缺口是用户在进入某个会话前看不到正式修复库本身的覆盖边界。本轮新增只读修复库 catalog，把 `paper-formater` 的修复 DSL 摘要展示到 Web，但不让 Web 解释 Markdown 或规则细节。

执行目标：

1. 后端新增 `GET /api/fix-definition/catalog`，返回正式修复库的统计和条目摘要。
2. 后端只调用 `PaperFormatterService.get_fix_definition_catalog()`，不得在 FastAPI 路由中解析 `fix-rule-definition.md` 或复制 DSL 校验逻辑。
3. 前端 controller 启动时加载 catalog，并传给修复页。
4. 修复页展示规则数、风险、操作类型、自动应用、AI 修复入口和人工确认数量，以及前若干修复规则。
5. 保持现有上传、解析、规则检查、修复预览、生成和下载 endpoint 兼容。

验证计划：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-fix-catalog-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
cd ../frontend
npm run build
rg "fix-definition/catalog|FixDefinitionCatalog|修复库|risk_counts|operation_type_counts" ../backend/app src -n
```

## 2026-05-05 修复库目录化结果

已完成：

1. `web/backend/app/api/system.py` 新增 `GET /api/fix-definition/catalog`。
2. 后端 endpoint 只调用 `formatter_service.get_fix_definition_catalog()`，不解析 Markdown、不复制 DSL 校验逻辑、不写 task JSON。
3. `web/frontend/src/types/workflow.ts` 新增 `FixDefinitionCatalogPayload` 与 item 类型。
4. `web/frontend/src/app/useWorkflowController.ts` 启动时加载 catalog，并提供手动刷新 action。
5. `web/frontend/src/pages/FixesPage.tsx` 展示修复库规则数、覆盖规则数、定义有效性、自动应用、AI 候选、需确认、风险分布、操作类型和前若干规则条目。

当前 catalog 显示正式修复库：`4` 条修复规则覆盖 `4` 个格式规则，其中 `2` 条低风险确定性规则可自动应用，`2` 条高风险 `suggest_text` 规则必须进入 AI/人工确认。

验证：

```bash
cd web/backend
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
cd ../frontend
npm run build
rg "fix-definition/catalog|FixDefinitionCatalog|修复库|risk_counts|operation_type_counts" ../backend/app src -n
```

结果：后端 Python 编译通过，AST 解析通过，静态 route 检查通过，前端 React/Vite 生产构建通过，静态检查确认 endpoint、类型和页面展示存在。未运行 live FastAPI/browser smoke。

二次分析：

1. 论文结构解析：Web 仍只展示修复库元数据，结构解析继续由 `paper-formater` 的 content/chapter/template map 产物负责。
2. 格式规则分析：规则报告可与 catalog 的 `format_rule_id` 对齐，用户能区分“有规则修复方案”“需要 AI/人工确认”和“尚未覆盖”。
3. 模板生成与内容填充：catalog 不触发生成；只有用户选择 preview 项并应用复跑后，模板生成才消费修复后的结构层产物。
4. Web 框架分离：FastAPI/React 没有解析 Markdown 或执行修复 DSL，只展示引擎 service 返回的只读结果。
5. AI 能力：AI 修复入口现在在修复库层可见，但仍被 approval gate 阻断，不能自动写入生成稿。

## 2026-05-05 格式规则库目录化计划

当前 Web 规则页已经能运行某个会话的规则检查，并展示 AI readiness 审计；修复页也能展示正式修复库 catalog。缺口是用户在运行规则前看不到正式格式规则库本身，不清楚规则覆盖哪些 `node_id`、采用哪些执行器、哪些需要 AI/人工确认、哪些已有正式修复方案。本轮补只读格式规则 catalog。

执行目标：

1. 后端新增 `GET /api/rules/catalog`，返回正式格式规则库摘要和规则条目。
2. 后端只调用 `PaperFormatterService.get_format_rule_catalog()`，不得在 FastAPI 路由中解析 `format-rule-definition.json`、复制 AI readiness 规则或计算修复覆盖。
3. 前端 controller 启动时加载 catalog，并传给规则页。
4. 规则页展示规则总数、分类、层级、执行器、AI 使用方式、readiness、修复覆盖数量和前若干规则条目。
5. 保持上传、解析、结构确认、规则运行、AI readiness、修复、标记、生成、预览和下载 endpoint 兼容。

验证计划：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-format-rule-catalog-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
cd ../frontend
npm run build
rg "rules/catalog|FormatRuleCatalog|格式规则库|check_method_counts|readiness_counts" ../backend/app src -n
```

## 2026-05-05 格式规则库目录化结果

已完成：

1. `web/backend/app/api/system.py` 新增 `GET /api/rules/catalog`。
2. 后端 endpoint 只调用 `formatter_service.get_format_rule_catalog()`，不解析 `format-rule-definition.json`、不复制 AI readiness 逻辑、不计算修复覆盖。
3. 前端 controller 使用现有 `FormatRuleCatalogPayload` 和 `loadFormatRuleCatalog` 启动加载能力，把 catalog 提供给规则页。
4. `web/frontend/src/pages/RulesPage.tsx` 展示格式规则库摘要：规则数、节点数、修复覆盖、未覆盖、执行器分布、AI 使用分布、readiness 分布、分类分布和前若干规则条目。
5. 上传、解析、结构确认、规则运行、AI readiness、修复、标记、生成、预览和下载 endpoint 均保持兼容。

当前 catalog 显示正式规则库：`100` 条格式规则覆盖 `58` 个结构节点，其中 `90` 条确定性规则、`3` 条 AI 辅助规则、`1` 条 AI 主判定规则、`6` 条人工复核规则；正式修复库覆盖 `4` 条格式规则。

验证：

```bash
cd paper-formater
PYTHONPYCACHEPREFIX=/tmp/paper-format-rule-catalog-pycache python3 -m py_compile src/paper_formater/format_rule_catalog.py src/paper_formater/services.py src/paper_formater/cli.py
PYTHONPATH=src python3 -m paper_formater.cli build-format-rule-catalog --docs-dir docs --output /tmp/paper-format-rule-catalog.json
python3 -m json.tool /tmp/paper-format-rule-catalog.json >/tmp/paper-format-rule-catalog.pretty.json
cd ../web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-format-rule-catalog-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
cd ../frontend
npm run build
rg "rules/catalog|FormatRuleCatalog|格式规则库|check_method_counts|readiness_counts" ../backend/app src -n
```

结果：引擎 touched 模块编译通过，CLI catalog 输出通过 JSON 校验，service smoke 通过；Web 后端编译和 AST 解析通过；前端 React/Vite 生产构建通过；静态检查确认 endpoint、类型、controller 和规则页展示存在。未运行 live FastAPI/browser smoke。

二次分析：

1. 论文结构解析：Web 现在能展示规则依赖的 `node_id` 和证据字段，帮助定位结构解析缺口；仍不在 Web 中解析论文结构。
2. 格式规则分析：规则页从“只看某篇论文失败项”升级为“先看正式规则库，再运行会话规则报告”，更适合规则设计和 AI/传统判定边界治理。
3. 模板生成与内容填充：catalog 不触发生成；模板生成仍只消费确认结构、批准修复和生成后验收结果。
4. Web 框架分离：FastAPI/React 只展示 `paper-formater` service 产物，没有复制规则分类、AI readiness 或修复覆盖算法。
5. 用户标记与 AI 能力：未覆盖规则可作为用户标记转规则/修复候选的治理入口，但正式写库仍需要人工审核、样本回放、patch preview、合并包和验收门。

## 2026-05-05 修复方案执行能力审计计划

当前 Web 能展示正式修复库 catalog，也能在会话内生成 DSL/AI preview 并走人工审批。缺口是用户在进入具体论文修复前，无法判断正式修复库中每条方案是否有对应执行后端，哪些只是 AI 建议或人工阻断。本轮接入 `paper-formater` 的只读修复执行能力审计。

执行目标：

1. 后端新增 `GET /api/fix-definition/execution-audit`，返回正式修复 DSL 的执行车道、支持状态和阻断原因。
2. 后端只调用 `PaperFormatterService.audit_fix_execution()`，不得在 FastAPI 中解析 Markdown、复制 DSL schema 或硬编码 strategy 支持矩阵。
3. 前端 controller 启动时加载 execution audit，并提供手动刷新 action。
4. 修复页在正式修复库摘要旁展示执行车道分布、不可执行数量和前若干规则的执行能力。
5. 保持上传、解析、规则检查、修复 preview、AI preview、应用复跑、预览和下载 endpoint 兼容。

验证计划：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-fix-execution-audit-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
cd ../frontend
npm run build
rg "fix-definition/execution-audit|FixExecutionAudit|执行能力|execution_lane_counts|unsupported_count" ../backend/app src -n
```

## 2026-05-05 修复方案执行能力审计结果

已完成：

1. `web/backend/app/api/system.py` 新增 `GET /api/fix-definition/execution-audit`。
2. 后端 endpoint 只调用 `formatter_service.audit_fix_execution()`，不解析 Markdown、不读取 `fix-rule-definition.json`、不复制执行器支持矩阵。
3. `web/frontend/src/types/workflow.ts` 新增 `FixExecutionAuditPayload` 与 item 类型。
4. `web/frontend/src/app/useWorkflowController.ts` 启动时加载 execution audit，并在“刷新修复库”时同时刷新 catalog 与 audit。
5. `web/frontend/src/pages/FixesPage.tsx` 展示执行车道分布、执行支持、不可执行、规则执行器、AI 队列、人工/资产阻断和前若干规则的执行能力。

当前正式修复库执行审计显示：`4` 条修复方案全部被引擎支持，其中 `2` 条进入确定性 preview 执行器，`2` 条进入 AI 建议队列，`0` 条不可执行。

验证：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-fix-execution-audit-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
cd ../frontend
npm run build
cd ..
rg "fix-definition/execution-audit|FixExecutionAudit|执行能力|execution_lane_counts|unsupported_count|audit_fix_execution" backend/app frontend/src -n
```

结果：Web 后端编译通过，AST 解析通过；前端 React/Vite 生产构建通过；静态检查确认 endpoint、类型、controller 和修复页展示存在。当前基础 Python 环境缺 `fastapi`，未运行 live FastAPI/TestClient smoke。

二次分析：

1. “如何解析论文结构”：Web 只展示执行能力，不改变结构解析和结构确认流程。
2. “如何制定格式规则并分析是否符合规则”：修复能力现在能和规则 catalog、规则报告一起观察，用户可区分“规则失败但已有确定性修复”“规则失败需 AI/人工”和“规则失败尚无执行后端”。
3. “如何根据解析结构生成模板并填充内容”：执行审计不触发 preview 或生成；只有用户选择 preview 项并应用复跑后，模板生成才消费修复后的结构层产物。
4. “AI 能力完善”：AI 修复方案在 Web 中明确标记为 AI 队列和需确认，前端没有自动应用入口。
5. “Web 框架分离”：FastAPI/React 只消费 `paper-formater` service 返回的只读对象，执行车道策略仍由引擎统一维护。

## 2026-05-05 AI Readiness 任务化计划

当前 Web 后端的解析、结构确认、规则运行、修复、主动标记、生成和验收都已经进入统一 task lifecycle；剩余缺口是全局 `GET /api/rules/ai-readiness` 仍通过兼容 `save_task` 直接写 completed 记录。AI readiness 是判断哪些格式规则可确定性执行、哪些需要 AI 辅助、哪些必须人工确认的入口，也应该写入 `running -> completed/failed` 任务状态。

执行目标：

1. 将 `web/backend/app/api/system.py` 的 AI readiness 审计迁入 `run_tracked_task`。
2. 任务 `kind` 保持 `audit_ai_rule_readiness`，`context` 标记为全局规则审计，`phase` 标记为 `audit_ai_rule_readiness`。
3. 保持 endpoint 路径和响应形状 `{task_id, result}` 不变，前端无需改 API。
4. 保留 `/api/health` 与 `/api/fix-definition/validation` 的轻量只读语义，不为它们制造无意义任务记录。
5. Web 只记录审计任务状态，AI readiness 的规则分类、阻断条件和证据仍由 `paper-formater` 引擎提供。

验证计划：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-ai-readiness-task-pycache python3 -m py_compile $(find app -name '*.py' -print)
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
assert 'save_task' not in text
assert 'run_tracked_task' in text
assert 'audit_ai_rule_readiness' in text
print('ai readiness task route static ok')
PY
rg "save_task|run_tracked_task|audit_ai_rule_readiness" app/api app/services -n
```

## 2026-05-05 AI Readiness 任务化结果

已完成：

1. `backend/app/api/system.py` 的 `/api/rules/ai-readiness` 已迁入 `run_tracked_task`。
2. 返回结构仍为 `{task_id, result}`，前端 `auditAiRuleReadiness` 无需改 endpoint 或响应解析。
3. 任务 `kind` 仍为 `audit_ai_rule_readiness`，`context` 写入 `scope=global` 与 `artifact=format-rule-definition`，不会污染会话任务时间线。
4. `/api/health` 与 `/api/fix-definition/validation` 保持轻量只读接口，不写任务记录。
5. `backend/app/services/tasks.py` 删除了已无调用者的 `save_task` 兼容 helper，当前 routed task writer 统一使用 `run_tracked_task`。

验证：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-ai-readiness-task-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
python3 - <<'PY'
from pathlib import Path
system = Path('app/api/system.py').read_text()
tasks = Path('app/services/tasks.py').read_text()
assert 'save_task' not in system
assert 'def save_task' not in tasks
assert 'run_tracked_task' in system
assert 'audit_ai_rule_readiness' in system
print('ai readiness task route static ok')
PY
rg "save_task|def run_tracked_task|audit_ai_rule_readiness|context=.*global" app/api app/services -n
```

结果：后端 Python 编译通过，AST 解析通过，静态检查确认 AI readiness 使用统一 task runner，且 `save_task` 已无路由调用和定义。本轮未运行 HTTP `TestClient` smoke，原因仍是当前基础 Python 环境缺少 FastAPI 运行时依赖。

二次分析：

1. 论文结构解析：本轮不改变结构解析，但 AI readiness 任务化后，结构解析、规则运行、AI 审计和修复任务都能被同一任务状态模型表达。
2. 格式规则分析：AI readiness 审计失败现在会落盘为 failed task，前端可把“AI 规则能力门禁失败”和“论文格式规则不合格”分开展示。
3. 模板生成与内容填充：模板生成前的 AI 规则策略检查可通过最近任务面板追踪；模板填充仍只消费确认后的结构与批准后的修复结果。
4. Web 框架分离：FastAPI 仍只做任务编排，规则执行策略和 AI readiness 判定仍来自 `paper-formater`。
5. 剩余风险：任务执行仍是同步请求；下一步应引入后台执行器，并让前端按最近任务和会话任务时间线做自动轮询或 SSE。

## 2026-05-05 前端任务状态面板计划

后端已经为解析、结构确认、规则检查、修复预览、AI 审计、主动标记、模板生成和验收写入统一 task JSON，但前端目前只显示全局 `处理中`，没有展示最近任务的 `kind/status/phase/context/error`。本轮先补一个只读任务状态面板，保持同步 API 不变，为后续异步队列和轮询进度流预留前端状态模型。

执行目标：

1. 前端记录最近一次返回的 `task_id`，并通过 `GET /api/tasks/{task_id}` 读取任务记录。
2. 在 App shell 顶部增加最近任务摘要，显示任务类型、状态、阶段和更新时间。
3. 提供手动刷新最近任务按钮；不引入 WebSocket、SSE 或新依赖。
4. 任务面板只展示 Web 后端任务记录，不解释 `paper-formater` 规则报告、修复 DSL 或 DOCX 生成细节。
5. 保持现有 endpoint 与页面流兼容，后端本轮不改。

验证计划：

```bash
cd web/frontend
npm run build
rg "TaskStatusPanel|lastTask|/api/tasks" src -n
```

## 2026-05-05 前端任务状态面板结果

已完成：

1. `frontend/src/types/workflow.ts` 新增 `TaskRecord`，表达后端 task JSON 的稳定前端视图。
2. `frontend/src/app/useWorkflowController.ts` 记录最近返回的 `task_id`，并通过 `GET /api/tasks/{task_id}` 读取任务详情。
3. 解析、结构确认、规则运行、AI readiness、修复建议、修复预览、AI 证据审计、修复应用、用户标记、候选治理、生成和验收都会更新最近任务。
4. 新增 `frontend/src/components/tasks/TaskStatusPanel.tsx`，在 App shell 顶部展示最近任务的状态、类型、阶段、更新时间和错误摘要。
5. 本轮没有改后端 endpoint、任务模型、`paper-formater` 引擎、规则 DSL、修复 DSL 或模板生成逻辑。

验证：

```bash
cd web/frontend
npm run build
rg "TaskStatusPanel|lastTask|/api/tasks|taskStatus" src -n
```

结果：React/Vite 生产构建通过，静态检查确认任务面板、controller 状态、任务 endpoint 和样式入口存在。未运行浏览器端真实后端联调。

二次分析：

1. 论文结构解析：上传解析和结构确认任务现在会在前端留下最近任务记录，后续异步解析时可以复用同一个展示面板。
2. 格式规则分析：规则运行、AI readiness 和修复预览失败可以通过任务状态与规则报告分开展示，避免把系统失败误认为格式不合格。
3. 模板生成与内容填充：生成后紧接验收时，最近任务会更新到验收记录；用户能看到最终可下载前的最后一个系统动作。
4. 修复方案设计：任务面板只展示执行元数据，不解释 DSL preview、AI evidence packet 或候选合并内容，继续保持 Web 框架与引擎能力分离。
5. 剩余风险：当前仍是手动刷新和同步任务；下一步应在后端异步化后加入轮询或 SSE，并把任务历史列表从“最近一次”扩展为“会话任务时间线”。

## 2026-05-05 会话任务时间线计划

当前前端只能展示最近一次任务。论文 Web 工作流实际需要串联上传解析、结构确认、规则检查、AI 审计、修复预览、主动标记、模板生成和验收；如果只看最近任务，用户无法判断某个报告或生成稿来自哪一轮操作。本轮补会话级任务时间线，仍保持同步 API 和文件系统存储，不引入队列、数据库或新依赖。

执行目标：

1. 后端新增 `GET /api/sessions/{session_id}/tasks`，按任务 `context.session_id` 返回最近任务列表。
2. 任务查询只读取 Web 后端 task JSON，不解释 `paper-formater` 的规则报告、修复 DSL、AI evidence packet 或 DOCX 产物。
3. 前端 controller 在记住最近任务后刷新会话任务列表，并在切换/加载 session 后可手动刷新。
4. `TaskStatusPanel` 从“最近任务”升级为“最近任务 + 会话任务时间线”只读视图。
5. 本轮不做自动轮询、SSE、WebSocket、异步执行器或持久数据库；时间线先服务审计和用户确认。

验证计划：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-task-timeline-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
cd ../frontend
npm run build
rg "list_session_tasks|taskHistory|/tasks|TaskStatusPanel" ../backend/app frontend/src -n
```

## 2026-05-05 会话任务时间线结果

已完成：

1. `backend/app/services/tasks.py` 新增 `list_session_tasks(session_id, limit=50)`，从现有 task JSON 中按 `context.session_id` 汇总任务。
2. `backend/app/api/sessions.py` 新增 `GET /api/sessions/{session_id}/tasks`，先校验 session 存在，再返回 `{session_id, tasks}`。
3. `frontend/src/types/workflow.ts` 新增 `TaskHistoryPayload`，前端不复制或解释后端任务内部产物。
4. `frontend/src/app/useWorkflowController.ts` 新增 `taskHistory` 和 `loadTaskHistory`，在解析、结构加载和记录最近任务后刷新时间线。
5. `frontend/src/components/tasks/TaskStatusPanel.tsx` 从最近任务摘要扩展为最近任务 + 会话任务时间线，最多展示最近 8 条。
6. `frontend/src/styles.css` 补齐时间线布局，并修正 App shell 行定义，避免任务面板挤占 tabs/workspace 布局。

验证：

```bash
cd web/backend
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
cd ../frontend
npm run build
cd ..
rg "list_session_tasks|/tasks|taskHistory|TaskStatusPanel|TaskHistoryPayload|taskTimeline" backend/app frontend/src -n

## 2026-05-05 任务执行模式与前端轮询结果

本轮继续补齐 Web 长任务体验，但仍不改变 `paper-formater` 的论文解析、格式规则、修复 DSL、AI 判定或模板生成逻辑。

已完成：

1. `backend/app/services/tasks.py` 的 task JSON 增加 `execution.mode`，当前统一写为 `inline`，明确任务仍在 HTTP 请求内同步执行。
2. `frontend/src/types/workflow.ts` 同步增加 `TaskRecord.execution` 类型。
3. `frontend/src/app/useWorkflowController.ts` 在最近任务为 `queued/running` 时自动轮询 `/api/tasks/{task_id}`，并刷新 `/api/sessions/{session_id}/tasks`。
4. `frontend/src/components/tasks/TaskStatusPanel.tsx` 展示执行模式和自动刷新状态；手动刷新按钮保留。
5. 本轮未引入队列、数据库、SSE、WebSocket 或新依赖，endpoint 路径和响应形状保持兼容。

验证：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-task-execution-mode-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
cd ../frontend
npm run build
rg "isTaskPolling|autoRefresh|执行：|自动刷新中|execution\\?|setInterval|queued" src -n
```

二次分析：

1. 论文结构解析：结构解析仍由 `paper-formater` 执行；轮询只让解析任务未来后台化后可在 Web 中持续可见。
2. 格式规则分析：规则运行、AI readiness 和修复预览的执行状态可与规则报告结论继续分开展示。
3. 模板生成与内容填充：生成和验收如果迁入后台队列，前端已有最近任务和会话时间线的刷新机制。
4. 修复方案设计：纯文档修复方案、专用解析执行器、preview diff 和审批边界未变；Web 只读取任务元数据。
5. AI 能力：AI evidence audit、AI preview 和规则 readiness 后续可进入后台任务，不影响正式规则库写入仍需人工审核与验收门。
```

结果：后端 Python 编译通过，AST 解析通过，session tasks endpoint 静态检查通过，React/Vite 生产构建通过，关键 API、controller 状态、组件和样式均可静态检出。未运行真实上传 DOCX 的浏览器联调。

二次分析：

1. 论文结构解析：解析、结构确认、结构确认应用和结构退修标记导出能进入同一会话时间线，用户可以回看结构层动作顺序。
2. 格式规则分析：规则运行、AI readiness、修复预览和候选验收门可以通过任务状态与格式报告分开展示，避免把执行失败误判为规则不合格。
3. 模板生成与内容填充：生成、验收、预览前动作都能留在时间线里，后续下载前可追溯生成稿来自哪一轮修复和验收。
4. 修复方案设计：时间线仍只展示 Web 任务元数据，不解释纯文档 DSL、preview diff、AI 修复建议或 OOXML。
5. 剩余风险：当前任务列表通过扫描本地 JSON 文件实现，只适合第一阶段；引入数据库/队列后应保留 API schema，但把查询迁入持久化任务表，并补自动轮询或 SSE。

## 2026-05-05 长任务状态模型计划

在线解析、规则检查、修复预览、AI 审计、模板生成和验收都会逐步变成长任务。当前后端虽然返回 `task_id`，但任务记录只在同步调用完成后写入 `completed` 状态，不能表达运行中、失败原因、进度阶段或与 document/session 的关系。本轮先补最小可审计任务模型，不引入 Celery、数据库或新依赖。

执行目标：

1. 在 `web/backend/app/services/tasks.py` 建立统一任务 lifecycle：`running`、`completed`、`failed`。
2. 任务记录包含 `kind`、`status`、`created_at`、`updated_at`、`completed_at`、`context`、`progress`、`result` 和 `error`。
3. 解析、结构确认、规则运行、生成和验收这些主 workflow action 先使用统一 task runner；后续 fixes/user-marks 可按同样方式迁移。
4. 路由仍保持同步响应和现有 endpoint 兼容；这一步只改变任务记录质量，为后续异步队列和前端进度轮询做准备。
5. 失败时任务 JSON 必须落盘，`GET /api/tasks/{task_id}` 能读取错误摘要；路由继续按 FastAPI 异常语义向前端返回失败。

验证计划：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-task-model-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
rg "run_tracked_task|status.*running|status.*failed|context" app/services app/api -n
```

## 2026-05-05 长任务状态模型结果

已完成：

1. `backend/app/services/tasks.py` 新增 `create_task`、`complete_task`、`fail_task` 和 `run_tracked_task`。
2. 新任务记录会先写入 `running`，成功后更新为 `completed`，异常时更新为 `failed` 并保留 `type/message/status_code`。
3. `POST /api/documents/{document_id}/parse` 已写入 `document_id` 和预生成 `session_id` context。
4. `structure-confirmations`、`structure-confirmations/apply`、`structure-confirmations/export-revision-marks`、`rules/run`、`generate` 和 `validate` 已接入统一 runner。
5. 旧 `save_task` 保留为兼容包装，当前 fixes、system 和 user-marks 路由仍可继续写 completed 任务；后续可逐步迁移到 `run_tracked_task`。

验证：

```bash
cd web/backend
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

结果：后端 Python 文件编译通过，AST 解析通过；静态检查确认主 workflow 已经使用 `run_tracked_task`，并确认 fixes/system/user-marks 仍保留兼容 `save_task` 路径。本轮未运行 FastAPI HTTP smoke，因为当前基础 Python 环境仍缺 `fastapi` 依赖。

二次分析：

1. 论文结构解析：解析动作现在即使仍是同步执行，也会在开始时写入带 `document_id/session_id` 的任务记录；后续改成后台执行时不需要重塑 API 返回形状。
2. 格式规则分析：规则运行失败会落盘为 `failed` task，前端可以把“任务失败”与“规则检查报告中的不合格”分开展示。
3. 模板生成与内容填充：生成和验收都进入同一任务 lifecycle，为预览、下载和复跑报告串联提供状态基础。
4. Web 框架分离：任务状态仍由 `web/backend` 编排，论文解析、规则判定、修复 DSL 和 DOCX 生成仍留在 `paper-formater`。
5. 剩余风险：这不是完整异步队列；长任务仍会占用请求。下一步应把 fixes/user-marks 路由迁入 runner，再引入后台执行器和前端轮询进度组件。

## 2026-05-05 生成页拆分计划

本轮继续前端框架拆分，聚焦模板生成、验收结果和下载入口：

1. 将生成结果、下载入口、生成 JSON 摘要展示迁入 `frontend/src/pages/GeneratePage.tsx`。
2. `frontend/src/app/App.tsx` 继续保留 `generate` action、生成状态和下载 URL 计算，页面只通过 props 展示结果。
3. 生成页只展示 Web 后端与 `paper-formater` 返回的生成/验收产物，不解释模板填充规则、不直接读取本地文件、不绕过受控下载接口。
4. 保持 `/api/sessions/{session_id}/generate`、`/validate` 和 `/download` 路径不变。
5. 验证以 `npm run build`、行数检查和关键入口静态检查为主，不改 FastAPI 后端接口。

## 2026-05-05 生成页拆分结果

已完成：

1. `frontend/src/pages/GeneratePage.tsx` 承载生成结果、下载入口和生成 JSON 摘要。
2. `frontend/src/app/App.tsx` 从 `565` 行降到 `543` 行，仍保留生成 action、验收 action 和受控下载 URL 计算。
3. `GeneratePanel` 已从 App shell 移除，生成页继续复用 `frontend/src/components/common.tsx` 的 `JsonPreview`。
4. 本轮未修改 FastAPI 后端接口，也未改变 `paper-formater` 的模板填充、验收或规则复跑能力。

验证：

```bash
cd web/frontend
npm run build
cd ..
wc -l frontend/src/app/App.tsx frontend/src/pages/GeneratePage.tsx frontend/src/pages/MarksPage.tsx frontend/src/pages/FixesPage.tsx
rg "GeneratePage|GeneratePanel|/generate|/validate|/download|生成结果|下载 DOCX" frontend/src -n
```

结果：React/Vite 生产构建通过；静态检查确认生成、验收、下载接口仍在 App workflow action 中，生成页展示入口已迁出；本轮未运行后端 HTTP smoke。

## 2026-05-05 Workflow Controller 拆分结果

本轮完成前端工作流 controller 拆分，继续落实“功能与 Web 框架分离”：

1. 新增 `frontend/src/app/useWorkflowController.ts`，集中承载上传、解析、结构确认、规则运行、修复预览、AI 审计、主动标记、生成、验收和下载 URL 等 workflow state/action。
2. `frontend/src/app/App.tsx` 收敛为 `137` 行，只负责 topbar、tabs、错误提示和页面组件装配。
3. 关键编排接口仍在 controller 中：`structure-confirmations`、`fixes/apply-preview-and-rerun`、`user-marks/gate-merge`。
4. 新增 `frontend/src/pages/AiAuditPage.tsx`，把 AI 规则就绪审计与 AI 修复证据审计从规则/修复页面中抽成独立阶段展示。
5. 页面组件继续只通过 props 展示 `paper-formater` service 产物并提交用户动作，不解释论文结构、规则 DSL、修复 DSL 或 AI evidence packet。
6. 本轮未修改 FastAPI 后端接口，也未修改 `paper-formater` 解析、规则、修复、AI 候选或模板生成逻辑。

验证：

```bash
cd web/frontend
npm run build
wc -l src/app/App.tsx src/app/useWorkflowController.ts src/pages/AiAuditPage.tsx
rg "structure-confirmations|fixes/apply-preview-and-rerun|user-marks/gate-merge|useWorkflowController|export const stages|stage === \"ai\"|AI 审计|export default function App" src/app src/pages -n
```

结果：React/Vite 生产构建通过；`App.tsx` 为 `137` 行，`useWorkflowController.ts` 为 `494` 行，`AiAuditPage.tsx` 为 `94` 行；关键 API 编排已集中在 controller。

二次分析：

1. 论文结构解析：前端 controller 只触发上传解析、结构确认和确认层应用；结构对象仍由 `paper-formater` 生成并通过确认派生产物进入后续规则/生成流程。
2. 格式规则与合规分析：规则运行、AI 规则 readiness、失败规则转标记都集中在 controller；规则判定仍来自引擎产物，React 不参与判定。
3. 模板生成与内容填充：生成与验收仍是受控 workflow action，页面只展示生成结果和下载入口；模板填充规则不进入 React。
4. AI 能力：AI 规则审计和 AI evidence audit 仍分散在规则/修复页展示，下一步应新增独立 AI 审计视图，把 deterministic、ai_assisted、ai_primary、human_required 与证据完整性放到同一个决策面板。

## 2026-05-05 AI 审计页计划

Workflow controller 已集中规则 AI readiness 与修复 evidence audit action，但 UI 仍把 AI 相关结果分散在规则页和修复页。本轮补一个独立 AI 审计阶段：

1. 新增 `frontend/src/pages/AiAuditPage.tsx`，统一展示 AI 规则判定边界、AI evidence packet 质量、目标定位和应用车道摘要。
2. 在 workflow 阶段加入 `ai`，从规则审计和修复证据审计完成后跳转到 AI 审计页。
3. AI 审计页只展示 `paper-formater` 审计产物，不调用 provider、不解释规则、不生成修复内容。
4. 保持现有 FastAPI endpoint 不变：`/api/rules/ai-readiness` 与 `/api/sessions/{session_id}/ai/evidence-audit`。
5. 验证以 `npm run build` 和关键字符串静态检查为主。

## 2026-05-05 AI 审计页结果

已完成：

1. `frontend/src/pages/AiAuditPage.tsx` 已落地，集中展示 AI 规则摘要、AI 证据摘要和未就绪规则列表。
2. `frontend/src/types/workflow.ts` 的 `Stage` 增加 `ai`。
3. `frontend/src/app/useWorkflowController.ts` 的 AI 规则审计和证据审计完成后进入 `ai` 阶段。
4. `frontend/src/app/App.tsx` 接入 AI 审计页，页面仍只通过 props 接收 controller action 和审计产物。

验证：

```bash
cd web/frontend
npm run build
rg "AiAuditPage|AI 审计|/api/rules/ai-readiness|ai/evidence-audit" src -n
```

结果：React/Vite 生产构建通过；本轮未修改 FastAPI 后端、未运行浏览器端真实后端联调。

## 2026-05-05 AI 审计页执行结果

本轮完成 AI 能力工作台的第一步集中展示：

1. 新增 `frontend/src/pages/AiAuditPage.tsx`，集中展示 AI 规则 readiness 与 AI evidence audit。
2. 工作流阶段新增 `AI 审计` tab；运行 `AI 规则审计` 或 `AI 证据审计` 后自动切到该页。
3. `AiAuditPage` 展示规则状态、规则数、规则就绪分布、证据状态、AI 任务数、证据就绪分布、规则边界和证据边界。
4. 未就绪规则会以列表方式暴露 `readiness`、`rule_id`、`engine`、`ai_usage`、issues 和 warnings，便于区分 deterministic、ai_assisted、ai_primary 和 human_required 后续治理入口。
5. 页面仍只消费后端返回的审计产物，不判断规则、不调用 AI provider、不修改规则库或修复库。

验证：

```bash
cd web/frontend
npm run build
wc -l src/app/App.tsx src/app/useWorkflowController.ts src/pages/AiAuditPage.tsx src/types/workflow.ts
rg "AI 审计|AiAuditPage|/api/rules/ai-readiness|/ai/evidence-audit|setStage\\(\"ai\"\\)" src -n
```

结果：React/Vite 生产构建通过；`AiAuditPage.tsx` 为 `93` 行；前端工作流阶段、审计 endpoint 和自动切页静态检查通过。

## 2026-05-05 workflow controller 拆分计划

本轮继续前端框架分离，聚焦 `frontend/src/app/App.tsx` 中仍保留的 workflow state 与 API action：

1. 将上传、结构确认、规则运行、修复 preview、主动标记治理、生成和下载相关 state/action 迁入 `frontend/src/app/useWorkflowController.ts`。
2. `App.tsx` 收敛为工作台 shell，只负责 topbar、阶段 tab、错误提示和页面 props 组装。
3. 页面组件继续只通过 props 触发用户动作，不直接调用 `api/client.ts`。
4. Web 仍不解释论文结构、格式规则、修复 DSL、AI 候选或模板生成语义；这些逻辑继续由 `paper-formater` 和后端 service 产物驱动。
5. 保持现有 API 路径、请求体和响应类型不变，本轮不修改 FastAPI 后端。

验证计划：

```bash
cd web/frontend
npm run build
wc -l src/app/App.tsx src/app/useWorkflowController.ts
rg "structure-confirmations|fixes/apply-preview-and-rerun|user-marks/gate-merge|export function useWorkflowController" src/app -n
```

预期结果：React/Vite 构建通过，`App.tsx` 行数明显下降，关键 workflow endpoint 全部迁入 controller hook。

## 2026-05-05 workflow controller 拆分结果

已完成：

1. 新增 `frontend/src/app/useWorkflowController.ts`，承载阶段状态、会话状态、结构确认、规则运行、修复 preview、主动标记治理、生成、下载 URL、忙碌状态和错误处理。
2. `frontend/src/app/App.tsx` 从 `543` 行降到 `137` 行，只保留工作台 shell、阶段 tab、页面切换和 props 组装。
3. 关键 workflow endpoint 已集中到 controller hook：`structure-confirmations`、`fixes/apply-preview-and-rerun`、`user-marks/gate-merge`、`generate` 和 `validate`。
4. `frontend/src/pages/AiAuditPage.tsx` 已承载独立 AI 审计阶段，展示 AI 规则 readiness 和 AI evidence audit 摘要。
5. 页面组件仍只消费 props，不直接调用 `api/client.ts`；FastAPI 后端接口与 `paper-formater` 引擎能力未改变。

验证：

```bash
cd web/frontend
npm run build
wc -l src/app/App.tsx src/app/useWorkflowController.ts src/pages/AiAuditPage.tsx
rg "structure-confirmations|fixes/apply-preview-and-rerun|user-marks/gate-merge|export function useWorkflowController|stage === \"ai\"|AI 审计|export default function App" src/app src/pages -n
```

结果：React/Vite 生产构建通过；`App.tsx` 为 `137` 行，`useWorkflowController.ts` 为 `494` 行，`AiAuditPage.tsx` 为 `94` 行；静态检查确认关键 endpoint 已迁入 controller hook，AI 审计阶段可渲染。本轮未启动 dev server，也未运行 FastAPI HTTP smoke。

## 2026-05-05 规则页拆分计划

本轮继续前端框架拆分，先从规则报告页入手：

1. 将规则报告、AI readiness drilldown 和“规则转标记”入口迁入 `frontend/src/pages/RulesPage.tsx`。
2. 将失败/阻断规则提取、阻断计数和规则转 `UserMarkDraft` 的逻辑迁入 `frontend/src/lib/rules.ts`。
3. `frontend/src/app/App.tsx` 只保留规则相关 API action 与状态传递，不再内联规则页展示逻辑。
4. Web 仍不解释格式规则；规则结论、AI readiness 和 fix policy 均来自 `paper-formater` service 产物。
5. 验证以 `npm run build` 和静态边界检查为主，不改 FastAPI 后端接口。

## 2026-05-05 规则页拆分结果

已完成：

1. `frontend/src/pages/RulesPage.tsx` 承载规则报告、AI readiness drilldown、AI evidence 摘要和“转为标记”入口。
2. `frontend/src/lib/rules.ts` 承载 `blockedCount`、失败/阻断规则提取和规则转 `UserMarkDraft` 的纯函数。
3. `frontend/src/app/App.tsx` 从 `1227` 行降到 `987` 行，仍只负责规则 API action 与状态传递。
4. 基础展示部件统一从 `frontend/src/components/common.tsx` 复用。

验证：

```bash
cd web/frontend
npm run build
```

结果：React/Vite 生产构建通过；本轮未修改后端接口，未运行 HTTP smoke。

## 2026-05-05 修复页拆分计划

本轮继续前端框架拆分，聚焦修复审批页：

1. 将修复队列、DSL preview、AI evidence audit、AI preview、逐项勾选和应用复跑摘要迁入 `frontend/src/pages/FixesPage.tsx`。
2. `frontend/src/app/App.tsx` 继续保留 `previewFixes`、`previewAiFixes`、`auditAiEvidence`、`applyPreviewFixes` 和 `generate` 等 workflow action。
3. 修复页只展示 `paper-formater` service 产物，不解释修复 DSL、不编辑 OOXML、不绕过用户确认。
4. 保持 API 路径、请求体、响应结构和 UI 文案不变。
5. 验证以 `npm run build`、行数检查和关键入口静态检查为主。

## 2026-05-05 修复页拆分结果

已完成：

1. `frontend/src/pages/FixesPage.tsx` 承载修复审批 UI、证据审计摘要、preview 列表和复跑摘要。
2. `frontend/src/app/App.tsx` 从 `987` 行降到 `881` 行，仍只负责修复相关 API action 与状态传递。
3. `frontend/src/components/common.tsx` 的 `Metric` 与 `SummaryCard` 继续作为跨页展示部件复用。
4. 本轮未修改 FastAPI 后端接口，也未改变 `paper-formater` 的规则或修复执行器。

验证：

```bash
cd web/frontend
npm run build
wc -l src/app/App.tsx src/pages/FixesPage.tsx src/pages/RulesPage.tsx src/pages/StructurePage.tsx src/main.tsx
rg "FixesPage|修复审批|fixes/apply-preview-and-rerun|AI 证据审计|预览 DSL 修复" src/app/App.tsx src/pages/FixesPage.tsx -n
```

结果：React/Vite 生产构建通过；`FixesPage` 与修复复跑入口静态检查通过；本轮未运行后端 HTTP smoke。

## 2026-05-05 标记页拆分计划

本轮继续前端框架拆分，聚焦用户主动标记与候选晋级流：

1. 将主动标记表单、规则/修复候选列表、草案导出、样本回放、patch 预览、审阅包、晋级计划、合并包和验收门展示迁入 `frontend/src/pages/MarksPage.tsx`。
2. 将候选流只读摘要部件迁入 `frontend/src/components/marks/`，避免 `App.tsx` 继续承载标记候选的展示细节。
3. `frontend/src/app/App.tsx` 继续保留用户标记相关 API action、候选流状态和阶段切换，页面只通过 props 触发既有 action。
4. Web 仍不解释候选规则、修复 DSL 或合并包语义；所有候选生成、回放、patch、晋级、合并和验收门均由 `paper-formater` service 产物驱动。
5. 验证以 `npm run build`、行数检查和关键入口静态检查为主，不改 FastAPI 后端接口。

## 2026-05-05 标记页拆分结果

已完成：

1. `frontend/src/pages/MarksPage.tsx` 承载主动标记表单、候选摘要、候选列表和候选晋级工具栏。
2. `frontend/src/components/marks/CandidateList.tsx` 承载规则/修复候选审核列表。
3. `frontend/src/components/marks/CandidateFlowSummaries.tsx` 承载 patch skipped 详情、晋级计划、合并包和验收门只读摘要。
4. `frontend/src/app/App.tsx` 从 `881` 行降到 `565` 行，仍保留用户标记相关 API action、候选流状态和阶段切换。
5. 本轮未修改 FastAPI 后端接口，也未改变 `paper-formater` 的规则、修复 DSL、AI 候选或合并验收逻辑。

验证：

```bash
cd web/frontend
npm run build
wc -l src/app/App.tsx src/pages/MarksPage.tsx src/components/marks/*.tsx src/pages/FixesPage.tsx
rg "MarksPage|user-marks/gate-merge|主动标记|patch 预览|验收门" src -n
```

结果：React/Vite 生产构建通过；`MarksPage`、候选列表、patch 预览、合并包和验收门入口静态检查通过；本轮未运行后端 HTTP smoke。

## 修复方案 DSL 预览

后端新增只读预览边界：

1. `GET /api/fix-definition/validation`：调用 `paper-formater` 校验 `docs/fix-rule-definition.json`。
2. `POST /api/sessions/{session_id}/fixes/preview`：基于当前 session 的规则失败报告和 `content-map` 生成 `fix-plan-preview.json/md`。

预览不会修改 `content-map` 或 DOCX。低风险确定性修复可生成 before/after；语义改写、真实资产缺失和高风险修复只返回阻断原因，后续仍需要用户确认和应用阶段。

## 用户标记候选流

用户在结构、规则或预览中标记问题后，后端调用 `paper-formater` 的 service API 生成草案：

1. `source_mark`：用户标记本身。
2. `rule_candidate`：待审规则候选。
3. `fix_candidate`：待审修复候选，类型为 `rule_fix` 或 `ai_fix`。

候选默认是 `draft`，只保存在 session artifact 中；不能直接写入正式规则库，也不能直接修改生成稿。

当前已补齐候选草案导出：

1. 用户可将规则候选和修复候选审核为 `accepted`、`needs_revision` 或 `rejected`。
2. `POST /api/sessions/{session_id}/user-marks/export-drafts` 会把 `accepted` 候选导出为草案库文件。
3. 导出文件仍是待审草案，不覆盖 `paper-formater` 的正式规则定义或修复定义。
4. 下一步需要对草案跑样本回放和 coverage audit，再生成可人工审阅的正式规则 patch。

## 本地开发顺序

Python 后端统一使用 conda `base` 环境。

1. 安装引擎：

   ```bash
   conda activate base
   cd ../paper-formater
   python3 -m pip install -e . --no-build-isolation --no-use-pep517
   ```

2. 安装并启动后端：见 `backend/README.md`。
3. 启动前端：见 `frontend/README.md`。

## 修复方案 DSL 审批应用

后端已新增审批应用边界：

1. `POST /api/sessions/{session_id}/fixes/apply-preview`：接收 `approved_preview_ids` 或 `approve_all_preview_ready`，调用 `paper-formater` 的 `apply_fix_plan`。
2. 应用结果保存到 session 的 `fix_dsl_application`，生成接口优先消费其 `content_map_overrides`。
3. Web 仍不直接修改 `content-map.json`；引擎只写 `content-map.approved-dsl-fixes.json` 这类派生产物。

前端修复页现在能展示 DSL preview 摘要表，并支持逐项勾选 `preview_ready` 项、查看 before/after，并触发应用后生成与复跑。

## DSL 修复逐项确认与复跑

已新增完整闭环接口：

```text
POST /api/sessions/{session_id}/fixes/apply-preview-and-rerun
```

请求体提交用户勾选的 `approved_preview_ids`。后端按顺序调用 `paper-formater` service：

1. 应用已批准 DSL preview，写入派生 `content-map`。
2. 使用派生结构生成 DOCX。
3. 验收生成 DOCX。
4. 解析生成稿、复跑格式规则，并比较源稿与生成稿规则报告。

前端修复页已改为逐项勾选，显示 before/after，并在应用后展示应用、生成、验收、复跑四段摘要。规则比较仍在 `paper-formater` 内执行，Web 不解释格式规则。

## AI 建议 preview 流

规则定义前置审计接口：

```text
GET /api/rules/ai-readiness
```

该接口读取 `paper-formater/docs/format-rule-definition.json`，统计 `execution_policy.engine`、`ai_usage`、规则 readiness、issue 和 warning。它不运行 AI provider、不执行格式检查、不修改正式规则库。前端规则页展示规则数、engine 分布、就绪分布和问题摘要；AI primary 内容理解规则必须先通过该定义审计，再进入失败证据包审计、AI 建议、用户审批和模板生成复跑。

前置审计接口：

```text
POST /api/sessions/{session_id}/ai/evidence-audit
```

该接口只检查 AI 任务包的 evidence、目标定位、结构复核候选和模板填充应用车道，不调用 provider。前端修复页展示审计摘要后，再让用户决定是否继续预览 AI 建议。

新增接口：

```text
POST /api/sessions/{session_id}/fixes/ai-preview
```

后端调用 `PaperFormatterService.build_repair_suggestions` 与 `PaperFormatterService.preview_ai_suggestions`，把 AI 建议转成与 DSL preview 同形的项。前端修复页新增“预览 AI 建议”按钮，并展示来源与风险。

边界：

1. AI preview 必须由用户逐项勾选，不能被批量自动应用。
2. 应用后仍写入派生 `content-map`，再进入生成、验收和规则复跑。
3. 当前环境未配置真实 AI provider；已有建议文件的接入和安全门禁已在 `paper-formater` 合成流中验证。

## 候选草案样本回放

用户标记候选导出后，Web 现在可以触发只读样本回放：

```text
POST /api/sessions/{session_id}/user-marks/replay-drafts
```

执行边界：

1. 后端只调用 `PaperFormatterService.replay_user_mark_candidate_drafts`。
2. 回放报告由 `paper-formater` 生成，包含目标定位、重复 ID 风险、晋级要求、后置检查和 coverage audit 摘要。
3. 前端标记页新增“样本回放”按钮，并展示回放项、可生成 patch、需修订和阻断数量。
4. 回放不会修改正式规则库或修复库；`ready_for_patch` 只代表可以生成待审 patch 预览。

当前验证：后端 `py_compile` 通过，前端静态检查通过；由于环境缺 FastAPI 和前端依赖，仍未运行 HTTP smoke test 或 `npm run build`。

## 规则 readiness drilldown

规则页现在不只展示 AI 规则审计汇总，还能把失败/阻断规则与 `paper-formater` 返回的规则级 readiness 条目关联起来：

1. `GET /api/rules/ai-readiness` 继续作为只读接口使用，返回 summary、audit artifact 路径和规则级 `rules` 列表。
2. React 规则页展示失败/阻断规则列表，点击规则后显示 execution policy、AI readiness、AI contract 摘要和 fix policy 摘要。
3. 如果用户已经运行 AI evidence packet 审计，规则详情里会同时展示 evidence audit 的总体状态、readiness、issue 和 target locator 分布。
4. 前端只展示 service 产物，不解释规则语义、不修改规则库、不触发自动修复。

当前验证：Web 后端 `py_compile` 通过，前端静态检查确认 `AiRuleReadinessItem`、`ruleDrilldown`、`extractRuleRows`、`evidence_packet_audit` 存在；由于 `frontend/node_modules` 尚未安装，未完成 `npm run build`。

## 候选 patch 晋级计划

审阅包导出后，Web 现在可以生成只读晋级计划：

```text
POST /api/sessions/{session_id}/user-marks/plan-promotion
```

执行边界：

1. 后端只调用 `PaperFormatterService.plan_user_mark_patch_promotion`。
2. 晋级计划写入 `candidate-drafts/review-package/candidate-promotion-plan.json/md`。
3. 计划展示可人工合并数量、阻断数量、阻断原因和 skipped issues/warnings。
4. React 标记页新增“晋级计划”按钮，并展开 skipped 详情，仍不提供正式合并按钮。
5. 正式规则库和修复库保持只读；`candidate_requires_implementation` 会阻断候选规则直接晋级。

当前验证：`paper-formater` 合成 service 流通过，Web 后端 `py_compile` 通过，前端静态检查通过；由于环境缺 FastAPI 和前端依赖，仍未运行 HTTP smoke test 或 `npm run build`。

## 候选 patch 合并包

晋级计划后，Web 现在可以生成只读合并包：

```text
POST /api/sessions/{session_id}/user-marks/build-merge-package
```

执行边界：

1. 后端只调用 `PaperFormatterService.build_user_mark_patch_merge_package`。
2. 合并包写入 session artifact 的 `candidate-drafts/review-package/merge-package/`。
3. 合并包只生成 `format-rule-definition.next.json` 与 `fix-rule-definition.next.json`，不覆盖 `paper-formater/docs` 正式定义。
4. React 标记页新增“合并包”按钮，展示写入 next 的项、合并阻断项和晋级计划阻断项。
5. Web 不提供正式合并按钮；开发者仍需审阅 next 定义并复跑 coverage audit、样本回放、DOCX 验收和生成稿规则比较。

当前验证：`paper-formater` 合成 service 流通过，Web 后端 `py_compile` 与 AST parse 通过，前端静态检查通过；由于环境缺 FastAPI 和前端依赖，仍未运行 HTTP smoke test 或 `npm run build`。

## 候选合并验收门

合并包之后，Web 现在可以触发只读验收门：

```text
POST /api/sessions/{session_id}/user-marks/gate-merge
```

执行边界：

1. 后端只调用 `PaperFormatterService.gate_user_mark_merge_acceptance`。
2. 验收门读取合并包中的 `format-rule-definition.next.json` 与 `fix-rule-definition.next.json`。
3. 验收门检查 next JSON、重复 ID、修复 DSL、晋级计划阻断项和 coverage audit 回归。
4. React 标记页新增“验收门”按钮，展示状态、阻断、警告、修复 DSL 有效性和 coverage regression。
5. Web 仍不提供正式规则库写入按钮；开发者需人工审阅 next 定义并单独提交正式库改动。

当前验证：`paper-formater` 合成 service 流返回 `gate_status=blocked`，原因是候选规则仍被晋级计划阻断；Web 后端 `py_compile` 通过，前端静态检查通过。当前环境仍缺 FastAPI 和前端依赖，未运行 HTTP smoke test 或 `npm run build`。

## 规则 drilldown 转主动标记

规则页现在支持从失败/阻断规则详情预填用户标记：

1. 用户运行规则报告并选择失败或阻断规则。
2. 点击“转为标记”后，前端切到“标记”页，并预填来源、目标、问题类型、问题描述、期望、当前表现和证据。
3. 预填目标包含 `rule_id`、`node_id`、`category`、`level`、`status`、`student` 和 `check_method_type`。
4. 预填证据包含规则 readiness 和 AI evidence packet audit 摘要；用户可编辑后再生成候选。
5. 后端接口未新增，仍复用 `POST /api/sessions/{session_id}/user-marks`；Web 不直接写规则库或修复库。

当前验证：前端静态检查确认 `UserMarkDraft`、`buildRuleMarkDraft`、`parseStructuredInput` 和“转为标记”存在；后端 `py_compile` 与 AST parse 通过。当前 `frontend/node_modules` 缺失，未运行 `npm run build`。

## 候选 patch 预览

样本回放输出 `ready_for_patch` 后，Web 现在可以触发只读 patch 预览：

```text
POST /api/sessions/{session_id}/user-marks/preview-patches
```

执行边界：

1. 后端只调用 `PaperFormatterService.preview_user_mark_candidate_patches`。
2. 预览只读取候选草案和回放报告，输出规则 patch、修复 patch 和 skipped 摘要。
3. 预览不会修改 `paper-formater/docs/format-rule-definition.json` 或 `paper-formater/docs/fix-rule-definition.json`。
4. 前端标记页新增“patch 预览”按钮，并展示规则 patch、修复 patch 和跳过数量。

当前验证：后端 `py_compile` 与 AST parse 通过，前端静态检查通过；由于环境缺 FastAPI 和前端依赖，仍未运行 HTTP smoke test 或 `npm run build`。

## 候选 patch 审阅包

patch 预览后，Web 现在可以导出人工审阅包：

```text
POST /api/sessions/{session_id}/user-marks/export-review-package
```

执行边界：

1. 后端只调用 `PaperFormatterService.export_user_mark_patch_review_package`。
2. 审阅包写入当前 session artifact 的 `candidate-drafts/review-package/`。
3. 审阅包包含规则 patch、修复 patch、回放结果、skipped 详情、coverage 摘要和建议提交说明。
4. 前端标记页新增“导出审阅包”按钮，并展示审阅规则、审阅修复、审阅阻断和审阅退修数量。
5. 审阅包仍是只读产物，不合并正式规则库、不修改 DOCX。

当前验证：后端 `py_compile` 通过，前端静态检查通过；由于环境缺 FastAPI 和前端依赖，仍未运行 HTTP smoke test 或 `npm run build`。

## 结构确认层

结构页现在不再把“确认结构”作为纯 session 状态处理，而是提交到 `paper-formater` 的结构确认层：

```text
GET /api/sessions/{session_id}/structure-confirmations
POST /api/sessions/{session_id}/structure-confirmations
```

执行边界：

1. 后端只调用 `PaperFormatterService.read_structure_confirmation` 与 `PaperFormatterService.confirm_structure`。
2. 确认报告写入 session artifact 的 `structure-confirmation.json/md`。
3. React 结构页聚焦论文阅读区和结构树，支持节点级“接受/退修/标记”、全部接受和确认状态摘要。
4. 确认层只做 gate 和审计，不改写 `content-map.json` 或 `chapter-map.json`。
5. 后续规则检查和模板生成若要消费确认结果，应通过新的派生结构产物，而不是读取 Web session 字段。

当前验证：`paper-formater` 合成 service 流确认无 decision 时 blocked、覆盖 review_id 后 ready；Web 后端 `py_compile` 与 AST parse 通过，前端静态检查通过。当前环境仍缺 FastAPI 和前端依赖，未运行 HTTP smoke test 或 `npm run build`。

## 结构确认派生层

结构确认现在可以进一步应用为引擎派生产物：

```text
POST /api/sessions/{session_id}/structure-confirmations/apply
```

执行边界：

1. 后端只调用 `PaperFormatterService.apply_structure_confirmation`。
2. `paper-formater` 在学生目录写入 `content-map.confirmed.json` 与 `chapter-map.confirmed.json`。
3. Web session 只保存 `structure_application` 的 gate、summary、blockers 和 override 路径。
4. 后续 `rules/run`、`fixes/preview` 和 `generate` 会优先传入确认派生层 override。
5. React 结构页新增“应用确认层”，显示派生摘要与产物路径；前端不解释结构路径或修改解析 JSON。

当前验证：`paper-formater` 合成 service 流通过，Web 后端 `py_compile` 与 AST parse 通过，前端 `npm run build` 通过。当前 `python3` 环境仍缺 FastAPI，未运行 HTTP smoke test。

## 论文结构树

结构页现在以树形方式展示完整论文切分结果：

1. 顶层展示前置部分、各章和后置部分。
2. 章节内按节、小节递归展开，默认只显示分隔点标题和块范围。
3. 用户按需展开节点后，页面显示该节点直属的 `content_map.items` 内容块。
4. 每个分隔点标题右侧提供确认、退修和标记动作。
5. 分隔点确认保留边界编辑扩展字段，后续可接入在线修改标题块、起止块和结构类型。

当前验证：前端结构树静态检查通过，`npm run build` 通过。

## 结构退修转主动标记

结构确认后，Web 现在可以把退修项导出为主动标记候选：

```text
POST /api/sessions/{session_id}/structure-confirmations/export-revision-marks
```

执行边界：

1. 后端只调用 `PaperFormatterService.export_structure_revision_marks`。
2. 引擎读取 `structure-confirmation.json`，只处理 `review_status=needs_revision` 的 decision。
3. 每个退修项生成 `source_mark`、规则候选和修复候选，候选仍为 `draft`。
4. 导出按 `decision_id` 幂等去重，重复点击只返回 skipped，不重复创建候选。
5. React 结构页新增“退修转标记”按钮和摘要展示，后续审核、回放、patch 预览、合并包和验收门仍在“标记”页完成。

当前验证：`paper-formater` 合成 service 流覆盖 created/skipped；Web 后端 `py_compile`、AST parse 和 conda base TestClient 基础 smoke 通过；前端 `npm run build` 通过。

## 前端 Workflow Controller

前端页面拆分后的跨页编排已从 App shell 下沉到 controller hook：

1. `frontend/src/app/useWorkflowController.ts` 负责上传、解析加载、结构确认、规则运行、修复预览、AI evidence audit、主动标记候选流、生成和下载 URL 等 workflow 状态与 action。
2. `frontend/src/app/App.tsx` 只负责应用外壳、阶段 tabs 和页面 props 组装，当前为 `137` 行。
3. 页面与组件仍保持展示/用户输入边界，不解释 `paper-formater` 的结构解析、格式规则、修复 DSL、AI 候选或模板填充细节。
4. 关键后端调用仍集中在 controller：`structure-confirmations`、`fixes/apply-preview-and-rerun`、`user-marks/gate-merge`。
5. 本轮未修改 FastAPI 路由或 `paper-formater` 引擎接口。

当前验证：`frontend npm run build` 通过；静态检查确认 controller hook 和关键 API 路径存在。

## 前端 AI 审计页

AI 相关能力已从规则页/修复页的局部摘要推进为独立阶段：

1. `frontend/src/types/workflow.ts` 新增 `ai` 阶段，顶部工作流 tabs 增加“AI 审计”。
2. `frontend/src/pages/AiAuditPage.tsx` 展示 AI 规则 readiness、AI evidence audit、未就绪规则、证据定位和应用车道摘要。
3. 规则页触发 `AI 规则审计`、修复页触发 `AI 证据审计` 后都会跳转到 AI 审计页。
4. AI 审计页只展示 `paper-formater` 产物，并触发既有后端审计 endpoint；不修改正式规则库、修复库、DOCX 或模板生成结果。
5. 该页面为后续区分 deterministic、ai_assisted、ai_primary、human_required 规则执行策略预留统一决策面板。

当前验证：`frontend npm run build` 通过；静态检查确认 `AiAuditPage`、`ai` stage 和 `setStage("ai")` 路径存在。

## 在线预览最小闭环计划

当前 Web 已支持生成 DOCX、验收和下载，但“在线预览”尚未落地。本轮补一个只读预览闭环：

1. 后端新增 `GET /api/sessions/{session_id}/preview`，返回 HTML 预览字符串和摘要。
2. 预览只读取 session artifact、确认结构、生成摘要和验收摘要，不修改 DOCX、不解释格式规则、不执行修复 DSL。
3. 前端生成页新增“刷新预览”入口和 iframe 展示区；下载 DOCX 仍走受控 `download` endpoint。
4. 第一版预览是审阅视图，不承诺 Word 像素级版式一致；它用于快速核对结构、内容填充、规则/验收状态和下载是否已就绪。
5. 后续如需 PDF/图片级预览，应在后端新增独立渲染服务，并继续保持 React 只消费受控预览产物。

验证计划：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-preview-pycache python3 -m py_compile $(find app -name '*.py' -print)
cd ../frontend
npm run build
rg "/preview|previewHtml|在线预览|srcDoc" src -n
```

## 在线预览最小闭环结果

已完成：

1. 后端新增 `backend/app/services/preview.py`，把当前 session 的 `content-map`、生成摘要和验收摘要组装成只读 HTML 审阅预览。
2. 后端新增 `GET /api/sessions/{session_id}/preview`，返回 `{session_id, result}`，不修改 DOCX、不执行规则、不运行修复 DSL。
3. 前端 `useWorkflowController` 新增 `preview` 状态与 `loadPreview` action；生成与修复复跑后会尝试刷新预览。
4. `GeneratePage` 增加“刷新预览”按钮、在线预览 iframe 和下载状态摘要；下载仍走 `/api/sessions/{session_id}/download`。
5. `PreviewPayload` 已写入 `frontend/src/types/workflow.ts`，页面继续只消费 Web API 产物。

验证：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-preview-pycache python3 -m py_compile $(find app -name '*.py' -print)
cd ../frontend
npm run build
rg "/preview|preview\\?|在线预览|srcDoc|build_session_preview" backend/app frontend/src -n
```

结果：后端 Python 编译通过，React/Vite 生产构建通过，静态检查确认 preview endpoint、controller action 和 iframe 展示均存在。当前 Python 环境缺 `fastapi`，未完成 TestClient HTTP smoke。

二次分析：

1. 论文结构解析：预览读取当前确认/修复后的 `content-map` override，展示结构化内容块；它不重新解析 DOCX，也不绕过结构确认层。
2. 格式规则分析：预览只展示生成/验收摘要，不判定格式合规；规则结论仍来自 `paper-formater` 的规则报告与生成后复跑。
3. 模板生成与填充：预览跟随生成 action 刷新，下载仍以真实 DOCX 为准；第一版预览是审阅视图，不是 Word 版式渲染器。
4. 修复方案设计：预览不执行修复，只展示已批准修复应用后的派生产物；修复仍必须走 preview diff、用户确认、应用和复跑。
5. Web 框架分离：后端 preview service 是 Web presentation 层，前端只消费 HTML 字符串；`paper-formater` 没有新增 Web 专属渲染逻辑。

## 修复与用户标记任务追踪计划

上一轮后端已经让解析、结构确认、规则运行、生成和验收进入统一 `running -> completed/failed` 任务模型，但修复队列、AI evidence audit、DSL/AI preview、用户主动标记和候选治理仍通过兼容 `save_task` 直接写 completed 记录。它们同样会影响修复报告、规则库候选和最终生成稿，失败时也需要被前端区分为“任务失败”而不是“规则不合格”。

执行目标：

1. 将 `web/backend/app/api/fixes.py` 的修复建议生成、AI 证据审计、DSL/AI preview、preview 应用、preview 应用并复跑、人工审批和已批准修复应用迁入 `run_tracked_task`。
2. 将 `web/backend/app/api/user_marks.py` 的主动标记、候选审核、草案导出、样本回放、patch preview、审阅包、晋级计划、合并包和验收门迁入 `run_tracked_task`。
3. 每个任务 `context` 至少记录 `session_id`，候选审核和修复审批额外记录 `candidate_type/candidate_id` 或 `fix_id`。
4. Endpoint 路径、请求 schema 和响应结构保持兼容；前端仍可用已有 `task_id` 读取任务状态。
5. 不引入队列、数据库或新依赖；这一步只补齐任务记录质量，为后续真正异步化和进度轮询做准备。

验证计划：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-fix-mark-tasks-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
rg "save_task|run_tracked_task|context=|phase=" app/api app/services -n
```

二次分析关注点：

1. 论文结构解析：结构确认仍是修复和生成前置门；本轮不改变结构解析产物，只让后续修复/标记动作可追踪。
2. 格式规则分析：修复 preview 和 AI evidence audit 失败会落盘为 failed task，避免与规则报告中的失败项混淆。
3. 模板生成与内容填充：preview 应用并复跑会在同一任务中串联应用、生成、验收和生成后规则对比，便于前端展示修复闭环状态。
4. 用户主动标记与 AI 能力：用户标记候选流的每一步都进入任务状态，为“AI 生成候选、人工审核、验收门”提供可恢复的审计轨迹。

## 修复与用户标记任务追踪结果

已完成：

1. `backend/app/api/fixes.py` 已将修复建议生成、AI evidence audit、DSL preview、AI preview、preview 应用、preview 应用并复跑、人工审批和已批准修复应用迁入 `run_tracked_task`。
2. `backend/app/api/user_marks.py` 已将主动标记、候选审核、草案导出、样本回放、patch preview、审阅包、晋级计划、合并包和验收门迁入 `run_tracked_task`。
3. 修复审批任务 `context` 包含 `session_id/fix_id`；候选审核任务 `context` 包含 `session_id/candidate_type/candidate_id`；其他修复与标记任务至少包含 `session_id`。
4. Endpoint 路径、请求 schema 和 `{session_id, task_id, result}` 响应形状保持不变；前端无需跟随本轮后端内部迁移改接口。
5. `app/services/tasks.py` 的兼容 `save_task` 仍保留；当前仅 `system.py` 的只读 AI readiness 审计继续使用它，便于后续单独迁移。

验证：

```bash
cd web/backend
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
rg "save_task|run_tracked_task|context=|phase=" app/api app/services -n
```

结果：后端 Python 编译通过，AST 解析通过，静态检查确认修复和用户标记 router 已脱离 `save_task`。本轮未运行 HTTP `TestClient` smoke，原因仍是当前基础 Python 环境缺少 FastAPI 运行时依赖。

二次分析：

1. 论文结构解析：结构确认、结构应用和结构修订标记已经是可追踪任务；修复和标记任务接入后，结构低置信度对象转标记、再转规则候选的链路更容易回溯。
2. 格式规则分析：规则运行失败、修复预览失败和 AI evidence 不足现在都能落盘为任务失败或审计结果，前端可以把系统执行错误、规则不通过和 AI 阻断分开展示。
3. 模板生成与内容填充：`apply-preview-and-rerun` 现在作为一个可追踪任务串联修复应用、DOCX 生成、验收和生成后规则对比，适合后续替换为后台任务。
4. 修复方案设计：纯文档 DSL 的编译、preview、审批和应用仍由 `paper-formater` 执行；Web 只负责把每个阶段变成可查询任务，不解释修复操作。
5. 用户主动标记与 AI 能力：主动标记候选从创建、审核、导出、回放、晋级、合并到验收门都具备任务轨迹。下一步应把 `system.py` 的 AI readiness 审计也迁入 runner，并在前端加任务轮询/失败详情面板。

## 会话任务时间线轻量化结果

已完成：

1. `backend/app/services/tasks.py` 新增 `summarize_task()`，会话任务列表默认剥离完整 `result`，只返回任务元数据和 `has_result`。
2. `GET /api/sessions/{session_id}/tasks` 增加 `limit` 与 `include_result` 参数，默认返回轻量时间线；单任务详情 `GET /api/tasks/{task_id}` 继续返回完整任务 JSON。
3. `frontend/src/app/useWorkflowController.ts` 的会话时间线请求改为 `?limit=12`。
4. `frontend/src/types/workflow.ts` 新增 `TaskRecord.has_result`，`TaskStatusPanel` 在时间线中标记有完整结果的任务。
5. 本轮未修改 `paper-formater` 引擎、规则库、修复 DSL、模板生成或 AI 审计产物。

验证：

```bash
cd web/backend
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
assert 'limit: int = 50' in sessions
assert 'summarize_task' in tasks
assert 'has_result' in tasks
print('task summary static ok')
PY
cd ../frontend
npm run build
rg "tasks\\?limit=12|has_result|有结果|TaskHistoryPayload" src -n
```

结果：后端 Python 编译、AST 解析和静态契约检查通过；前端 React/Vite 生产构建通过，静态检查确认轻量时间线请求和 `has_result` 展示存在。当前仍未运行 live FastAPI/browser smoke。

二次分析：

1. 论文结构解析：时间线只展示解析任务状态，不再在列表响应里携带完整结构解析结果。
2. 格式规则分析：规则报告仍由 `/rule-report` 展示；时间线只区分任务成功、失败、运行阶段和是否存在结果。
3. 模板生成与内容填充：生成和验收任务可在时间线追踪，完整结果仍通过单任务详情、预览和下载入口获取。
4. Web 框架分离：任务摘要是 Web 编排层视图，没有把规则、修复 DSL 或 DOCX 产物复制到前端时间线。

## 2026-05-05 规则 API 路由拆分计划

当前 `web/backend` 已经拆成 documents、sessions、fixes、user_marks、tasks 和 system，但规则相关 endpoint 仍分散在两个位置：会话级 `/api/sessions/{session_id}/rules/run` 与 `/rule-report` 在 `sessions.py`，全局 `/api/rules/catalog` 与 `/ai-readiness` 在 `system.py`。这会让后续规则库治理、AI 判定策略和规则报告页继续跨模块扩展。

本轮目标：

1. 新增 `backend/app/api/rules.py`，集中承载规则 catalog、AI readiness、会话规则运行和会话规则报告。
2. 保持现有 HTTP 路径不变，前端不修改 endpoint。
3. `sessions.py` 只保留会话结构、生成、验收、预览和下载编排。
4. `system.py` 收敛为 health、修复定义 validation 和修复定义 catalog。
5. 路由仍只调用 `PaperFormatterService` 和任务 runner，不解释格式规则 JSON、不复制 AI readiness 逻辑、不读取 DOCX OOXML。

验证计划：

```bash
cd web/backend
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
cd ../frontend
npm run build
```

二次分析关注点：

1. 论文结构解析：规则运行仍消费确认后的结构覆盖，不改变结构解析产物。
2. 格式规则分析：规则 API 形成独立路由边界，便于后续添加规则库回放、规则候选晋级和 AI 判定策略。
3. 模板生成与内容填充：生成与预览仍留在 session 路由，规则路由不触发 DOCX 生成。
4. Web 框架分离：FastAPI 路由边界更接近前端页面边界，规则页不再依赖 system/sessions 内部混合职责。

## 2026-05-05 规则 API 路由拆分结果

已完成：

1. 新增 `backend/app/api/rules.py`，集中承载 `GET /api/rules/catalog`、`GET /api/rules/ai-readiness`、`POST /api/sessions/{session_id}/rules/run` 和 `GET /api/sessions/{session_id}/rule-report`。
2. `backend/app/api/sessions.py` 移除了规则运行和规则报告函数，继续保留结构确认、结构退修导出、生成、验收、预览和下载。
3. `backend/app/api/system.py` 移除了规则 catalog 和 AI readiness，仅保留 health、修复定义 validation 和修复定义 catalog。
4. `backend/app/main.py` 注册 `rules.router`，现有前端 endpoint 不变。
5. 新规则路由只调用 `formatter_service`、`run_tracked_task` 和 session artifact 读写，没有解释规则定义、AI readiness 或 OOXML。

验证：

```bash
cd web/backend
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
cd ../frontend
npm run build
```

结果：后端 Python 编译通过，AST 解析通过，静态路由拆分检查通过，前端 React/Vite 生产构建通过。未运行 live FastAPI/browser smoke。

二次分析：

1. 论文结构解析：结构解析和结构确认仍在 session 路由；规则运行只消费确认后的结构覆盖，未改变 `paper-formater` 产物。
2. 格式规则分析：规则 catalog、AI readiness、规则运行和报告读取现在有统一 API 边界，更适合继续扩展规则库回放、候选晋级和 AI 判定策略。
3. 模板生成与内容填充：生成、验收、预览和下载仍在 session 路由；规则路由不会直接生成 DOCX 或填充模板。
4. 修复方案设计：修复 DSL 和修复库 catalog 保持在修复/定义边界，规则路由只负责格式规则判定与报告。
5. AI 能力：AI readiness 继续通过任务 runner 记录 `running -> completed/failed`，但 readiness 算法仍在 `paper-formater` service 内部。

## 2026-05-05 AI 分层审计接入结果

已完成：

1. 后端新增 `POST /api/sessions/{session_id}/ai/lane-audit`，用于会话级 AI 分层审计。
2. endpoint 只调用 `PaperFormatterService.audit_ai_lanes()`，不在 Web 中复制结构解析、规则判定、修复 DSL 或用户标记候选逻辑。
3. AI 分层审计进入统一 task lifecycle，任务 `kind=audit_ai_lanes`，`context.session_id` 可追踪。
4. 前端 AI 审计页新增“审计 AI 分层”，展示分层状态、风险分布和结构解析、规则判定、模板填充修复、用户标记学习等 lane。
5. 现有 AI 规则 readiness、AI evidence packet、修复 preview、用户标记、生成和下载 endpoint 保持兼容。

验证：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-ai-lane-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
cd ../frontend
npm run build
cd ..
rg "ai/lane-audit|audit_ai_lanes|AiLaneAuditPayload|审计 AI 分层|aiLaneAudit" backend/app frontend/src -n
```

结果：后端 Python 编译通过，AST 解析通过；前端 React/Vite 生产构建通过；静态检查确认 endpoint、controller、类型和页面入口均存在。未运行 live FastAPI/browser smoke。

二次分析：

1. 论文结构解析：AI 分层审计只展示 parse gate、低置信度结构和人工确认风险，不替代 `content-map/chapter-map`。
2. 格式规则分析：规则 lane 展示 deterministic、ai_assisted、ai_primary 的治理边界，正式通过/失败仍来自规则报告。
3. 模板生成与内容填充：模板填充修复 lane 展示 preview、AI 批准和复跑风险，不直接生成 DOCX。
4. 用户标记与规则学习：用户标记 lane 展示候选审核、样本回放、patch、合并包和验收门状态，不自动写正式规则库。
5. Web 框架分离：FastAPI 和 React 只展示 service 返回的审计对象，AI lane 风险与 next_action 仍由 `paper-formater` 计算。

## 2026-05-05 规则检查异步线程框架结果

已完成：

1. 后端任务模型支持 `queued -> running -> completed/failed`。
2. `backend/app/services/tasks.py` 新增可替换的任务执行后端边界，当前实现为 `ThreadTaskExecutionBackend`。
3. 新增配置 `PAPER_WEB_TASK_BACKEND`，当前默认 `thread`；预留 `rabbitmq/broker` 后端入口，后续可替换为消息队列而不改变 task JSON 和 `/api/tasks/{task_id}`。
4. `POST /api/sessions/{session_id}/rules/run` 现在先把 session 标记为 `rules_running`，提交后台线程任务后立即返回 `task_id`。
5. 后台任务完成后写入 session 的 `rules` 摘要；失败时 task 进入 `failed`，session 标记为 `rules_failed`。
6. 前端继续通过任务轮询显示规则检查进度，并在 `run_rules` 任务完成后自动读取规则报告。

验证：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-async-rules-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
cd ../frontend
npm run build
cd ..
rg "submit_tracked_task|ThreadTaskExecutionBackend|PAPER_WEB_TASK_BACKEND|rules_running|queued|run_rules" backend/app frontend/src -n
```

结果：后端 Python 编译和 AST 解析通过；前端 React/Vite 生产构建通过；静态检查确认线程任务后端、配置、规则入队和前端轮询联动存在。未运行 live FastAPI/browser smoke。

## 2026-05-05 解析任务异步线程框架计划

规则检查已经接入 `submit_tracked_task`，但上传后的论文解析仍通过 `run_tracked_task` 在请求内同步执行。解析是整个 Web 工作流的第一步，也是最容易变成长任务的动作；如果它继续同步返回完整解析结果，前端轮询和会话任务时间线无法覆盖“解析中”状态。

本轮执行目标：

1. 将 `POST /api/documents/{document_id}/parse` 迁入同一个可切换 task backend，返回 `queued/running` 接受态。
2. 后端在提交解析任务前先创建最小 session 记录，状态标记为 `parse_queued`，使会话任务时间线可以在解析完成前读取。
3. 解析线程完成后再写入 `parse`、`artifacts_dir`、`student` 和最终 status；失败时写入 `parse_failed`。
4. 前端上传后不立即读取结构产物，而是进入结构页等待最近任务轮询；当 `parse_document` 任务完成后自动加载结构。
5. 保持 `paper-formater` 的结构解析、规则定义、修复 DSL 和模板生成逻辑不变；Web 只改变任务编排与状态展示。

验证计划：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-async-parse-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
cd ../frontend
npm run build
cd ..
rg "submit_tracked_task|parse_queued|parse_failed|parse_document|loadStructure" backend/app frontend/src -n
```

## 2026-05-05 解析任务异步线程框架结果

已完成：

1. `POST /api/documents/{document_id}/parse` 已从 `run_tracked_task` 迁入 `submit_tracked_task`。
2. 后端提交解析任务前会先写入最小 session：`document_id`、`session_id`、`parse_queued`、预期 `artifacts_dir` 和 `student`。
3. 后台解析线程启动后把 session 标记为 `parse_running`，完成后补齐 `parse`、`artifacts_dir`、`student` 和最终解析 status。
4. 解析失败会写入 task `failed`，同时把 session 标记为 `parse_failed`。
5. `GET /api/sessions/{session_id}/structure` 在解析产物未完成时返回 `409 parse task has not completed`，避免前端读取半成品 artifact。
6. 前端上传后进入结构页并显示任务状态；只有 `parse_document` task completed 后才自动读取结构。

验证：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-async-parse-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
cd ../frontend
npm run build
cd ..
rg "submit_tracked_task|parse_queued|parse_failed|parse_document|loadStructure|parse task has not completed" backend/app frontend/src -n
```

结果：后端 Python 编译通过，AST 解析通过；前端 React/Vite 生产构建通过；静态检查确认解析任务入队、session 状态、结构读取阻断和前端完成后加载结构的联动存在。未运行 live FastAPI/browser DOCX 上传 smoke。

二次分析：

1. 论文结构解析：结构解析现在具备 `queued/running/completed/failed` 可审计状态，但结构事实仍完全来自 `paper-formater` 的 `content-map/chapter-map` 等产物。
2. 格式规则分析：规则检查必须等待解析任务完成；未完成解析会被结构 API 阻断，不会误读为空规则报告。
3. 模板生成与内容填充：生成链路未改变，仍依赖确认后的结构和批准后的修复派生产物；本轮只让生成前的解析基础状态可追踪。
4. Web 框架分离：FastAPI 只负责 session/task 编排，React 只负责任务轮询与页面切换，不解释 DOCX、规则或修复 DSL。
5. 剩余风险：后台执行仍是本进程线程池，不适合生产级任务恢复；下一步应把结构确认、生成和验收也迁入 `submit_tracked_task`，再替换为持久队列后端。

## 2026-05-05 生成与验收异步任务计划

解析和规则检查已经进入可切换 task backend，但模板生成与验收仍在 HTTP 请求内同步完成。生成 DOCX 会消费确认后的结构、已批准修复和模板填充规则；验收会读取生成产物并产出预览/下载前的质量证据，因此也应具备 `queued/running/completed/failed` 状态。

本轮执行目标：

1. `POST /api/sessions/{session_id}/generate` 改为提交 `generate_document` 后台任务并立即返回任务接受态。
2. `POST /api/sessions/{session_id}/validate` 改为提交 `validate_document` 后台任务并立即返回任务接受态。
3. 前端生成按钮只提交生成任务；当 `generate_document` 任务完成后再自动提交验收任务。
4. 当前 `validate_document` 任务完成后，前端刷新在线预览并停留在生成页。
5. 保持 `paper-formater` 的模板生成、DOCX 校验、规则复跑和下载能力不变；Web 只改变任务编排。

验证计划：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-async-generate-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
cd ../frontend
npm run build
cd ..
rg "submit_tracked_task|generate_document|validate_document|loadPreview|validatedGenerationTaskId" backend/app frontend/src -n
```

## 2026-05-05 生成与验收异步任务结果

已完成：

1. `POST /api/sessions/{session_id}/generate` 已迁入 `submit_tracked_task`，返回 `generate_document` 的任务接受态。
2. `POST /api/sessions/{session_id}/validate` 已迁入 `submit_tracked_task`，返回 `validate_document` 的任务接受态。
3. 后端生成任务会写入 `generate_queued -> generating -> generated/failed`，失败时标记 `generate_failed`。
4. 后端验收任务会写入 `validate_queued -> validating -> validated/failed`，失败时标记 `validate_failed`。
5. 前端生成按钮现在只提交生成任务；`generate_document` 完成后自动提交验收，`validate_document` 完成后刷新在线预览。
6. 生成页下载按钮现在优先以 preview 的 `download_ready` 为准，刷新恢复后不再只依赖内存中的 `generated` 状态。

验证：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-async-generate-pycache python3 -m py_compile $(find app -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for path in sorted(Path('app').rglob('*.py')):
    ast.parse(path.read_text())
print('ast ok')
PY
cd ../frontend
npm run build
cd ..
rg "submit_tracked_task|generate_document|validate_document|loadPreview|validatedGenerationTaskId|download_ready" backend/app frontend/src -n
```

结果：Web 后端编译和 AST 解析通过；前端 React/Vite 生产构建通过；静态检查确认生成/验收任务提交、前端自动验收、预览刷新和下载就绪判断均存在。未运行真实 DOCX 的 live FastAPI/browser 生成 smoke。

二次分析：

1. 论文结构解析：生成仍依赖已确认结构和修复派生产物，本轮不改解析事实。
2. 格式规则分析：验收继续由 `paper-formater` 输出，Web 只追踪任务状态，不自行判断合规。
3. 模板生成与内容填充：生成和验收现在都具备可轮询任务状态，在线预览/下载只在任务完成后刷新。
4. Web 框架分离：FastAPI 只负责 task/session 编排，React 只负责轮询和用户界面，模板填充仍在引擎层。
5. 剩余风险：后台任务仍是本进程线程池；`fixes/apply-preview-and-rerun` 仍把应用、生成、验收、对比合并在一个同步任务中，后续可继续拆成可观测子任务。

## 2026-05-05 规则问题视图接入结果

Web 已接入 `paper-formater` 引擎生成的 `issue_view`：

1. `GET /api/sessions/{session_id}/rule-report` 返回 `{batch, reports, issue_view}`。
2. 后端通过 `formatter_service.build_rule_issue_view(reports)` 对当前规则报告即时派生可读问题视图，兼容历史 session。
3. 前端 `extractRuleIssues()` 优先使用 `report.issue_view.issues`，仅在旧 payload 缺失时走原本的本地 fallback。
4. Web 页面继续只展示问题、定位、期望/当前、证据、修复路径和“转为标记”入口，不在 React 内新增规则失败解释。

验证：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-issue-view-all-pycache python3 -m py_compile $(find app -name '*.py' -print)
cd ../frontend
npm run build
cd ../..
rg "issue_view|build_rule_issue_view|normalizeBackendIssue" web/backend/app web/frontend/src paper-formater/src -n
```

结果：Web 后端 Python 编译通过；前端 React/Vite 生产构建通过；静态检查确认后端 issue view 接入、前端优先消费和 fallback 均存在。未运行 live browser 上传规则报告 smoke。

二次分析：

1. 论文结构解析：规则问题定位由 `paper-formater` 输出，Web 只按 `block_indexes` 高亮论文内容。
2. 格式规则分析：FastAPI 不解释规则是否通过，只转发引擎的规则报告和问题视图。
3. 模板生成与内容填充：修复页后续可直接引用稳定 `issue_id` 与修复路径，减少前端模型漂移。
4. AI 能力完善：AI/人工确认路径由引擎视图标记，Web 负责确认和候选入库流程。

## 2026-05-05 完整工作流 Smoke 计划

上一轮 `scripts/smoke_upload_rules.py` 只覆盖上传、解析、规则运行和 `issue_view`。本轮新增完整工作流 smoke，验证 Web 编排层可以继续走到修复预览、模板生成、生成稿验收、在线预览和下载。

执行目标：

1. 新增 `backend/scripts/smoke_full_workflow.py`。
2. 脚本只通过 FastAPI `TestClient` 调用 HTTP API，不直接调用 `paper-formater` service。
3. 流程固定为 `upload -> parse task -> structure -> rules task -> rule-report -> fixes/preview -> generate task -> validate task -> preview -> download`。
4. 修复 preview 只检查 DSL preview 可生成，不自动批准或应用修复，不触发 AI provider。
5. 生成与验收均通过 task API 轮询，避免回退到同步长请求假设。

验证命令：

```bash
cd web/backend
PAPER_WEB_TASK_BACKEND=inline conda run -n base python scripts/smoke_full_workflow.py \
  --docx '../../out/陈亮新/陈亮新-毕业设计说明书(4).docx' \
  --timeout 240
```

该 smoke 成功后，Web 的最小验收范围从“能展示规则报告”扩展为“能生成可预览、可下载的修复前生成稿”。逐项修复应用、AI 修复建议和浏览器端交互 smoke 仍是后续增量。

## 2026-05-05 完整工作流 Smoke 结果

已完成：

1. 新增 `backend/scripts/smoke_full_workflow.py`。
2. 脚本通过 FastAPI `TestClient` 调用 HTTP API，覆盖上传、解析任务、结构读取、规则任务、规则报告、修复 DSL preview、生成任务、验收任务、在线预览和下载。
3. 脚本默认 `PAPER_WEB_TASK_BACKEND=inline` 与 `PAPER_WEB_AI_ENABLED=0`，用于确定性离线验收，不触发 AI provider。
4. 系统 `python3` 缺依赖时按设计以退出码 `2` 提示 `fastapi/starlette/python-multipart` 缺失。
5. conda `base` 环境使用真实样本跑通完整链路。

真实 smoke 摘要：

```text
sample: out/陈亮新/陈亮新-毕业设计说明书(4).docx
parse/rules/generate/validate: completed
structure: 287 content items, 6 chapters
rule report: 16 issues, 1 structural blocker, 15 rule-fixable
fix preview: fix_plan_preview_ready, preview_count=0
generation: generated_count=1, blocked_count=0
validation: valid_count=1, invalid_count=0
generated metrics: 28 drawings, 11 tables, 32 captions, 32 bound captions
preview/download: download_ready=true, docx bytes=1931096
```

分析：

1. Web 的最小确定性产品闭环已经从规则报告扩展到可预览、可下载的生成稿。
2. `preview_count=0` 暴露的是修复库覆盖不足，而不是 Web 编排失败；正式修复 DSL 需要继续按高频问题补齐。
3. AI provider 验证应拆成单独 smoke，避免外部网络或密钥状态影响确定性回归。
4. 下一步最有价值的是浏览器工作台 smoke 和修复 DSL 覆盖扩展。

## 2026-05-05 续表题注修复 Preview 复测结果

`paper-formater` 已新增正式修复 DSL：`fix.table_caption.normalize_continued_caption_text`。Web 仓库未新增规则或修复逻辑，只通过既有 FastAPI service 重新消费引擎能力。

复测命令：

```bash
cd web/backend
PAPER_WEB_TASK_BACKEND=inline conda run -n base python scripts/smoke_full_workflow.py \
  --docx '../../out/陈亮新/陈亮新-毕业设计说明书(4).docx' \
  --timeout 240
```

结果摘要：

```text
parse/rules/generate/validate: completed
structure: 287 content items, 6 chapters
rule report: 16 issues, 1 structural blocker, 15 rule-fixable
fix preview: fix_plan_preview_ready, preview_count=2, preview_ready=2
generation: generated_count=1, blocked_count=0
validation: valid_count=1, invalid_count=0
preview/download: download_ready=true, docx bytes=1931096
```

分析：

1. Web 现在能通过正式修复 DSL 展示陈亮新样本的两个续表题注 `preview_ready` 项。
2. FastAPI/React 边界保持不变；Web 仍不解释续表规则，也不在路由或组件中硬编码修复。
3. 本次 smoke 仍未自动批准并复跑修复后生成稿；下一步应补浏览器或 HTTP 层的“选择 preview -> 应用修复 -> 生成 -> 验收”回归。

## 2026-05-05 修复复跑 Smoke 扩展计划

`paper-formater` 已把续表题注和图题编号纳入正式修复 DSL，Web 侧需要补一个 HTTP 层回归，证明修复 preview 不只是可展示，还能通过既有任务 API 完成批准、应用、生成、验收和生成后规则对比。

执行目标：

1. `backend/scripts/smoke_full_workflow.py` 新增 `--apply-preview-ready`。
2. 默认 smoke 继续只覆盖 preview、生成、验收、预览和下载；启用参数后额外调用 `/fixes/apply-preview-and-rerun`。
3. 修复复跑只批准正式 DSL 返回的 `preview_ready` 项，不调用 AI provider，不在脚本中解释规则。
4. 脚本输出新增 `fix_rerun` 摘要，包括应用数、生成数、验收数和 generated-format 对比状态。
5. 启用参数时如果没有应用任何修复，脚本应失败，避免空跑。

验证命令：

```bash
cd web/backend
PAPER_WEB_TASK_BACKEND=inline conda run -n base python scripts/smoke_full_workflow.py \
  --docx '../../out/陈亮新/陈亮新-毕业设计说明书(4).docx' \
  --timeout 240 \
  --apply-preview-ready
```

## 2026-05-05 修复复跑 Smoke 结果

已完成：

1. `backend/scripts/smoke_full_workflow.py` 新增 `--apply-preview-ready`。
2. 脚本现在会携带上传返回的 `share_token` 访问后续 document、session、task、preview 和 download API。
3. 启用 `--apply-preview-ready` 时，脚本会批准全部正式 DSL `preview_ready` 项，并等待 `apply_preview_fixes_and_rerun` 任务完成。
4. 输出新增 `fix_rerun` 摘要，包含 application、generation、validation 和 generated-format comparison。
5. 若启用修复复跑但没有实际应用任何修复，脚本会失败。

验证：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-full-smoke-rerun-pycache python3 -m py_compile $(find app scripts -name '*.py' -print)
python3 - <<'PY'
import ast
from pathlib import Path
for base in [Path('app'), Path('scripts')]:
    for path in sorted(base.rglob('*.py')):
        ast.parse(path.read_text(encoding='utf-8'))
print('ast ok')
PY
PAPER_WEB_TASK_BACKEND=inline conda run -n base python scripts/smoke_full_workflow.py \
  --docx '../../out/陈亮新/陈亮新-毕业设计说明书(4).docx' \
  --timeout 240 \
  --apply-preview-ready
cd ../frontend
npm run build
cd ..
git diff --check
```

结果摘要：

```text
parse/rules/apply-rerun/generate/validate: completed
structure: 287 content items, 6 chapters
rule report: 16 issues, 1 structural blocker, 15 rule-fixable
fix preview: preview_count=2, preview_ready=2
fix rerun application: application_count=2, applied=2
validation: valid_count=1, invalid_count=0
comparison: source_failed=6, generated_failed=1, resolved=5, unresolved=1, new_failed=0
preview/download: download_ready=true, docx bytes=1931096
```

分析：

1. Web HTTP 层现在能验证“展示修复 preview”之后的批准、应用、生成、验收和规则复跑闭环。
2. 修复复跑没有在 Web 层新增规则解释，仍通过 `paper-formater` DSL 与 service API 完成。
3. smoke 修正了脚本遗漏 token 的问题，后续 Web 回归会覆盖当前分享权限模型。
4. 仍剩 1 条 generated-format 未解决规则，下一步应从 comparison 的 remaining action queue 继续补 DSL 或 AI/人工确认。

## 2026-05-05 修复复跑 Smoke 清零复测

`paper-formater` 已修正生成稿封面题目右列样式和封面字段规则取证；Web 仓库没有新增封面规则、修复规则或路由逻辑，只通过既有 FastAPI service 重新消费引擎能力。

复测命令：

```bash
cd web/backend
PAPER_WEB_TASK_BACKEND=inline conda run -n base python scripts/smoke_full_workflow.py \
  --docx '../../out/陈亮新/陈亮新-毕业设计说明书(4).docx' \
  --timeout 240 \
  --apply-preview-ready
cd ../frontend
npm run build
```

结果摘要：

```text
parse/rules/apply-rerun/generate/validate: completed
rule report: 15 issues, 1 structural blocker, 14 rule-fixable
fix preview: preview_count=2, preview_ready=2
fix rerun application: application_count=2, applied=2
validation: valid_count=1, invalid_count=0
comparison: source_failed=5, generated_failed=0, resolved=5, unresolved=0, new_failed=0
all_source_failures_resolved=true
preview/download: download_ready=true, docx bytes=1931096
```

分析：

1. Web HTTP 层的确定性修复复跑链路现在能把陈亮新样本的源失败规则全部清零，且没有生成新增失败。
2. 封面样式问题已在 `paper-formater` 的模板生成和规则取证层解决；Web 继续只负责上传、任务、确认、预览和下载。
3. 下一步仍是浏览器工作台 smoke，覆盖前端实际点击“选择 preview -> 应用修复并复查”的交互路径。

## 2026-05-05 规则页运行态与 AI 可用性提示

线上反馈：规则页点击“运行规则”后没有持续展示运行中状态，并且看起来 AI 规则没有执行。排查部署地址：

```text
https://oslua.com:20014/?document_id=39da9241bf6f3fec&token=...&session_id=4286c023-bed2-4863-a3f0-e47c104dc177
```

诊断结果：

1. `run_rules` 任务实际已创建并完成，任务后端为 `thread`。
2. 前端按钮只依赖全局 `busy`，而 `busy` 只覆盖提交 HTTP 请求的短时间；任务提交成功后，后台任务仍在跑，但按钮已经恢复“运行规则”。
3. 该 session 的规则报告显示 AI 规则确实被尝试执行：`ai_review_counts.used=5`。
4. 部署环境 `/api/health` 显示 `deepseek_api_key_configured=false`，规则报告中的 provider 错误为 `missing DEEPSEEK_API_KEY`，因此 `abstract_zh_en.ai.semantic_consistency` 被 `blocked_by_ai_unavailable` 阻断。

修复：

1. 规则页现在使用 task 状态派生 `rulesRunning`，只要最近任务或任务时间线中存在 `run_rules` 的 `queued/running`，按钮就显示“规则检查中”并禁用。
2. `AI 规则审计` 按钮同样使用 `audit_ai_rule_readiness` 任务状态显示“AI 审计中”。
3. 规则页从报告中的 `ai_review` 聚合 provider 错误；若 AI 被尝试但不可用，会显示黄色提示，例如 `missing DEEPSEEK_API_KEY`。

验证：

```bash
cd web/frontend
npm run build
```

结果：TypeScript 与 Vite build 通过。

## 2026-05-05 前端控制器支撑层计划

下一步继续缩小 React 工作台控制器，但先只拆框架支撑工具，不改变用户流程：

1. 新增 `frontend/src/app/workflowSupport.ts`，集中阶段定义、localStorage cache、分享 URL 参数、分享链接生成、文件 SHA-256 和重复论文预检。
2. `frontend/src/app/useWorkflowController.ts` 保留 workflow 状态与 action 编排，不再直接实现 URL/cache/hash 这类框架工具。
3. `frontend/src/app/App.tsx` 继续只消费 controller 返回值和 `stages`；页面与组件不直接读取缓存或 URL。
4. Web 仍只调用后端 API，论文解析、规则判定、修复方案执行和模板生成继续由 `paper-formater` 提供。

验证目标：

```bash
cd web/frontend
npm run build
rg "workflowSupport|readWorkflowCache|sha256File|workflowShareUrl|stages" src/app src -n
cd ..
git diff --check
```

## 2026-05-05 前端控制器支撑层结果

已完成：

1. 新增 `frontend/src/app/workflowSupport.ts`，承载阶段定义、workflow cache、分享 URL 参数、分享链接生成、文件 SHA-256 和重复论文预检。
2. `frontend/src/app/useWorkflowController.ts` 改为导入支撑 helper，继续负责 workflow 状态、任务轮询、API action 和阶段切换。
3. `useWorkflowController.ts` 从 `1171` 行降到 `1066` 行；新增支撑模块为 `124` 行。
4. `App.tsx`、页面组件、API client、后端 endpoint 和 `paper-formater` 引擎均未做行为变更。

验证：

```bash
cd web/frontend
npm run build
wc -l src/app/useWorkflowController.ts src/app/workflowSupport.ts src/app/App.tsx
rg "workflowSupport|readWorkflowCache|sha256File|workflowShareUrl|stages" src/app src -n
cd ..
git diff --check
```

结果：React/Vite 生产构建通过；静态检查确认 controller 已消费支撑模块；diff 空白检查通过。

分析：

1. 这一步继续推进 Web 框架分离，只拆浏览器缓存、URL 和上传预检工具。
2. 论文解析、规则判定、修复 DSL、AI evidence、模板生成和验收仍全部由 `paper-formater` 与 FastAPI service API 提供。
3. 下一步可继续拆 `useWorkflowController.ts` 内的 task polling/status selector，或按结构、规则、修复、标记和生成 action 分组。

## 2026-05-11 结构解析页信息密度结果

用户反馈原结构确认页按钮多、指标松散，不利于判断下一步。本轮只改 React 展示层和使用指引，不改变 FastAPI endpoint 或 `paper-formater` 引擎产物。

已完成：

1. 主流程阶段名和页面标题从“结构确认”调整为“结构解析”。
2. 顶部按钮改为刷新解析、接受全部可确认项、提交结构确认、应用确认结果、退修项转标记。
3. 顶部 11 个散点指标收敛为当前状态/确认进度、解析概览、确认与派生细节。
4. 独立待复核列表已从结构解析页移除，结构树成为结构审阅的唯一主入口。
5. `npm run smoke:workflow` 增加结构解析页契约检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：7 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。

剩余风险：还没有做真实浏览器截图 smoke，移动端按钮换行和结构树/论文阅读区密度仍需实机复核。

## 2026-05-11 任务状态工作流化结果

用户反馈顶部任务状态多为历史任务，不能表达当前执行状态和整条流程。本轮只改 React 展示层，不改变后端 task API、任务存储或 controller 状态模型。

已完成：

1. `TaskStatusPanel` 优先选择 queued/running 任务作为“当前执行”，没有运行中任务时才展示最近任务。
2. 新增主流程工作流状态条：上传解析、结构解析、规则检查、修复处理、生成下载。
3. 每个节点从当前任务和会话任务历史中取最新相关任务，展示未开始、当前页面、进行中、需处理、已完成。
4. 原会话任务时间线移入“历史任务记录”折叠区，作为调试入口保留。
5. `npm run smoke:workflow` 增加任务状态工作流契约检查。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：8 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。

剩余风险：未运行真实浏览器截图 smoke，仍需检查不同宽度下流程节点、当前任务卡和历史折叠入口是否清晰。

## 2026-05-06 生成下载页收敛结果

本轮继续处理主流程清晰度：生成下载页作为最后一步，只展示生成前检查、产物状态、在线预览、下载前风险和诊断折叠，不再承载修复审批或规则库排查。

已完成：

1. `frontend/src/pages/GeneratePage.tsx` 顶部新增生成前检查和产物状态。
2. 下载前风险列表保留严重级别、修复状态、规则、位置和问题。
3. 已有修复预览但尚未采用/复跑的问题继续显示为下载风险，提示回规则页处理。
4. 原始生成 JSON 移入折叠诊断区。
5. `frontend/test/workflow-ui-smoke.mjs` 增加生成页职责检查。
6. `frontend/README.md` 的生成页使用指引已同步更新。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：8 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。

剩余风险：未运行真实浏览器截图 smoke，仍需检查生成页在桌面和移动宽度下的状态卡、风险表格与预览区域。

## 2026-05-06 辅助入口折叠结果

本轮继续处理主流程清晰度：标准论文处理当前常驻展示上传、结构解析、规则检查、修复处理和生成下载五步；AI 审计、规则库和主动标记保留为辅助工作区折叠入口。早期四步方案已被后续规则/修复拆页取代，修复处理不再属于辅助入口。

已完成：

1. `frontend/src/app/App.tsx` 将辅助工作区从常驻按钮组改为 `details` 折叠面板。
2. `frontend/src/app/workflowSupport.ts` 后续已恢复五步主流程：修复处理为第 4 步，生成下载为第 5 步。
3. `frontend/src/styles.css` 补充折叠辅助入口、桌面右对齐和移动端单列样式。
4. `frontend/test/workflow-ui-smoke.mjs` 增加辅助入口折叠契约检查。
5. `frontend/README.md` 的业务使用指引已同步记录计划、结果和验证。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：9 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。

剩余风险：未运行真实浏览器截图 smoke，仍需检查辅助入口在桌面和移动宽度下的展开、收起、长文案和当前辅助页高亮。

## 2026-05-06 辅助页当前状态展开结果

本轮继续优化主流程和辅助流程的边界：辅助入口默认折叠用于降低干扰，但进入规则库、AI 审计或主动标记后，导航需要自动展开，才能让用户看到当前辅助页位置。

已完成：

1. `frontend/src/app/App.tsx` 增加 `supportOpen` 状态，当前阶段属于辅助工作区时自动展开辅助导航。
2. 主流程页仍可手动展开/收起辅助工作区；辅助入口没有重新变成主流程常驻按钮。
3. `frontend/test/workflow-ui-smoke.mjs` 增加辅助页展开契约，并要求 README 记录五步主流程取代早期四步方案。
4. `frontend/README.md` 修正早期四步/修复辅助入口说明，补充当前五步主流程基线和本轮结果。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：9 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器辅助页导航截图 smoke。

## 2026-05-06 生成页问题优先结果

本轮继续处理生成下载页的信息优先级：在线预览暂时隐藏，页面主视觉改为生成后规则对比中的仍未解决问题和新增问题，避免用户看到“可下载”后忽略格式风险。

已完成：

1. `frontend/src/pages/GeneratePage.tsx` 移除可见的“刷新预览”按钮和在线预览 iframe/空预览区。
2. 生成后验证卡片改为展示待处理问题总数、仍未解决、新增问题、已自动解决和对比状态。
3. 产物状态卡片移除在线预览/预览块数，改为下载状态、问题总数和“预览暂不展示”。
4. 页面新增“未解决与新增问题”主面板；已自动解决问题折叠显示，作为诊断信息。
5. `frontend/src/styles.css` 修复 metric 卡片长状态值溢出，避免截图中的 `generated_rules...` 遮挡相邻卡片。
6. `frontend/test/workflow-ui-smoke.mjs` 和 `frontend/README.md` 已更新到生成页问题优先契约。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：9 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器截图 smoke。

## 2026-05-06 生成页问题定位补充结果

本轮继续完善生成下载页的问题清单：用户需要知道未解决或新增问题具体落在哪个章节、表标题、图标题或文本片段，而不是只看到规则 ID 和失败数量。

已完成：

1. `frontend/src/pages/GeneratePage.tsx` 将生成后问题表格改为状态、定位信息、规则、问题对象、说明。
2. 定位信息优先读取结构化字段，例如 `chapter_title`、`section_title`、`caption_text`、`table_title`、`figure_title` 和 `block_index`。
3. 当前生成后对比 payload 只有 `failures` 字符串时，前端会解析 `chapter`、`section`、`block`、`text`、`actual` 和 `expected` 作为辅助定位。
4. 问题对象列会汇总题注、文本片段、块号、角色、节点和失败对象数。
5. 说明列追加失败示例，帮助判断是章节结构、表题、图题、题注绑定还是文本格式问题。
6. `frontend/src/styles.css` 调整生成问题表格列宽，让定位和对象列获得更多空间。
7. `frontend/test/workflow-ui-smoke.mjs` 和 `frontend/README.md` 已补定位信息契约。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：9 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。未运行真实浏览器截图 smoke。

## 2026-05-06 普通生成后验证契约计划

生成论文的主任务契约调整为：模板生成后必须自动验收、重新解析生成稿、重新运行格式规则，并与源论文规则报告对比。生成页后续展示“已自动解决、仍未解决、新增问题”，规则页不再把缺少 DSL preview 的格式问题直接标成不可修复。

执行计划：

1. 后端 `/api/sessions/{session_id}/generate` 复合执行生成、验收和 `compare_generated_rules()`。
2. session 写入 `generation`、`validation` 和 `generated_rule_comparison`。
3. 前端 `GeneratePage` 消费生成任务 result 中的 comparison summary，替代当前源问题下载风险列表。
4. 规则页无 preview 的格式问题文案改为“生成后验证/模板生成预计修复”。
5. 保持修复 DSL、AI 建议和主动标记候选治理边界不变。

## 2026-05-06 普通生成后验证契约结果

本轮继续处理主流程清晰度：生成下载页不再把源论文格式问题直接展示为下载前风险，而是等待普通生成任务完成后的生成稿验收和源/生成规则对比。

已完成：

1. `backend/app/api/sessions.py` 的普通生成接口生成 DOCX 后自动执行 `validate_document()` 和 `compare_generated_rules()`。
2. 生成任务 result 统一返回 `generation`、`validation` 和 `comparison`，session 同步落盘 `generated_rule_comparison`。
3. `frontend/src/pages/GeneratePage.tsx` 改为展示“生成后验证”，按“已自动解决、仍未解决、新增问题”呈现对比结果。
4. `frontend/src/components/rules/RuleReportDrilldown.tsx` 中无 preview 的问题改为“模板生成预计修复/生成后验证”文案。
5. `frontend/test/workflow-ui-smoke.mjs` 和 `frontend/README.md` 已更新到新主流程契约。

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

剩余风险：未运行真实浏览器生成页截图 smoke；生成后规则对比需要真实 DOCX 样本端到端回放确认。

## 2026-05-06 生成后验证恢复与任务文案结果

本轮补齐生成后验证契约的刷新恢复体验：用户通过解析流程链接或刷新页面恢复 session 时，生成页应继续展示已落盘的 `generation`、`validation` 和 `generated_rule_comparison`。

已完成：

1. `frontend/src/types/workflow.ts` 为 session 状态补充生成、验收和生成后规则对比字段。
2. `frontend/src/app/useWorkflowController.ts` 在恢复 session 时回填生成页状态。
3. `frontend/src/components/tasks/TaskStatusPanel.tsx` 补充普通生成任务的验收、对比和生成后规则状态文案。
4. `frontend/src/pages/GeneratePage.tsx` 的区域可访问标签改为“生成后验证与产物状态”。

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

## 2026-05-06 生成复核异步任务计划

生成论文后的复核包含 DOCX 验收、生成稿解析、格式规则复跑和源/生成规则对比，耗时和失败边界都不同于模板生成。本轮把“生成”和“生成后复核”拆成两个异步任务，避免一个 `generate_document` task 同时承担产物生成与复核报告职责。

执行计划：

1. `/api/sessions/{session_id}/generate` 只负责排队普通生成任务；生成任务完成后自动提交 `review_generated_document` 异步任务。
2. 新增或复用后端复核动作：`review_generated_document` 执行 `validate_document()` 和 `compare_generated_rules()`，session 保存 `validation` 与 `generated_rule_comparison`。
3. 生成任务 result 返回 `review_task_id`，前端收到生成任务完成后切换追踪复核任务。
4. 任务状态面板把 `review_generated_document` 归入生成下载步骤，并展示“正在验收生成稿/正在对比生成前后规则报告/生成后规则对比完成”等状态。
5. 生成页继续只消费最终 comparison，不把复核任务拆成新的主流程页面。

## 2026-05-06 生成复核异步任务结果

已完成：

1. `backend/app/api/sessions.py` 新增 `review_generated_document` 任务动作和 `/api/sessions/{session_id}/generated-review` 重试入口。
2. `/generate` 的异步任务现在只负责生成 DOCX；生成成功后自动提交 `review_generated_document`，并在生成任务 result 中返回 `review_task_id`。
3. `review_generated_document` 独立执行 `validate_document()` 与 `compare_generated_rules()`，继续写入 session 的 `validation` 和 `generated_rule_comparison`。
4. `frontend/src/app/useWorkflowController.ts` 在生成任务完成后切换追踪 `review_task_id`；复核任务完成后回填 comparison 并刷新预览。
5. `TaskStatusPanel` 把复核任务归入“生成下载”步骤，并补充复核状态文案。
6. Workflow smoke 增加复核任务契约检查。

验证：

```bash
cd web/backend
PYTHONPYCACHEPREFIX=/tmp/paper-web-review-task-pycache python3 -m py_compile $(find app scripts -name '*.py' -print)

cd ../frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：后端 Python 编译通过；9 个 workflow smoke 检查通过；React/Vite 生产构建通过；diff 空白检查通过。

剩余风险：未用真实 DOCX 样本跑 HTTP 端到端，仍需确认生成 task 完成、复核 task 排队、复核完成后生成页三类问题列表刷新的实际时序。

## 2026-05-06 AI 辅助修复拆流计划

本轮继续处理主业务流程互相干扰的问题。修复处理页当前已经把 AI 审计与 AI 建议下沉到折叠区，但它们仍和“生成一键修复预览、逐项采用、应用复跑、生成论文”出现在同一页面，普通用户容易把 AI 审计误解为每次修复必须执行的主动作。

执行计划：

1. 保持 `paper-formater` 引擎、FastAPI endpoint、修复队列、修复 DSL、AI evidence audit 和 AI preview 数据结构不变。
2. 在前端辅助工作区新增“AI 修复”入口，专门承载 AI 证据审计和 AI 建议预览。
3. 修复处理页只保留规则修复预览、逐项采用、应用复跑和生成论文；AI 建议生成后仍回到修复处理页逐项确认采用。
4. 更新前端使用指引，明确 AI 修复是内容理解型问题的支撑流程，不是五步主流程的必经步骤。
5. 更新 workflow smoke，防止 AI 证据审计和 AI 建议按钮重新回到修复处理主页面。

## 2026-05-06 AI 辅助修复拆流结果

已完成：

1. `frontend/src/app/workflowSupport.ts` 新增辅助阶段“AI 修复”，位于辅助工作区，不参与五步主流程交接条。
2. `frontend/src/pages/AiRepairPage.tsx` 新增 AI 修复页，承载 AI 证据审计、AI 建议预览、支撑状态和回到修复处理的交接。
3. `frontend/src/pages/FixesPage.tsx` 移除 AI 辅助折叠区，主页面只保留规则修复预览、逐项采用、应用复跑、生成论文和修复库诊断。
4. `frontend/test/workflow-ui-smoke.mjs` 增加 AI 修复辅助页契约，并检查修复处理页不再包含 AI 审计/AI 建议按钮。
5. 本轮没有修改 FastAPI 后端、`paper-formater` 引擎、修复 DSL、AI evidence audit 或 AI preview API。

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

1. 主流程现在更清晰：修复处理页负责“确认并应用”，AI 修复页负责“生成可审阅建议”，两者通过“回到修复处理”交接。
2. AI 建议仍写入同形 preview，最终采用和复跑不绕过用户确认，符合规则+AI辅助+用户确认的修复边界。
3. 剩余风险是未运行真实浏览器截图 smoke；需要检查辅助工作区新增入口在桌面和移动宽度下的折叠、展开和当前页高亮表现。

## 2026-05-06 规则页 AI 诊断收敛计划

当前规则检查页已经聚焦当前论文报告，但 AI readiness 摘要仍默认展开在主内容区。普通用户只想知道当前论文哪些规则失败、是否阻断、下一步进入修复还是生成；AI 配置细节应作为诊断能力存在，不应抢占报告阅读路径。

执行计划：

1. 保持 FastAPI endpoint、任务状态、`paper-formater` 规则执行和 AI readiness payload 不变。
2. 将 `AiRuleReadinessSummary` 移入规则页“诊断与高级操作”折叠区。
3. 规则页主区域继续保留当前论文检查指标、AI 运行错误提示、问题 drilldown、生成待修复任务和进入修复处理。
4. 更新前端使用指引，明确 AI 配置检查属于诊断路径，不是规则检查主线。
5. 更新 workflow smoke，防止 AI readiness 摘要重新出现在规则页主报告区。

## 2026-05-06 规则页 AI 诊断收敛结果

已完成：

1. `frontend/src/pages/RulesPage.tsx` 将 `AiRuleReadinessSummary` 移入“诊断与高级操作”折叠区。
2. 规则检查页主区域继续保留当前论文检查指标、AI 运行错误提示、问题 drilldown、生成待修复任务、进入修复处理和进入生成。
3. `frontend/test/workflow-ui-smoke.mjs` 增加规则页隔离检查，要求 AI readiness 摘要位于诊断区之后。
4. 本轮没有修改 FastAPI 后端、`paper-formater` 引擎、规则报告 payload、AI readiness payload、修复队列或生成链路。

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

1. 规则页现在更符合“检查报告 -> 生成待修复任务 -> 修复处理”的主线，AI 配置排障不会默认打断报告阅读。
2. AI 运行错误提示仍保留在主区域，因为它解释当前论文报告中的 AI 阻断原因；AI readiness 明细作为诊断信息折叠。
3. 剩余风险是未运行真实浏览器截图 smoke；需要检查折叠区展开后 AI readiness 长文本在桌面和移动宽度下的换行。

## 2026-05-06 主流程入口条件前置计划

本轮继续处理关键阻塞点：主流程页面虽然已经拆开，但前置条件主要在底部交接条展示，用户进入页面后仍可能先看到空状态或禁用按钮，再反推缺少哪一步。

执行计划：

1. 保持 `paper-formater`、FastAPI API、任务状态、修复 DSL、AI preview 和生成下载链路不变。
2. 在前端 App shell 中新增主流程“进入条件”提示，放在页面内容之前。
3. 进入条件复用底部 `buildHandoffReadiness` 派生逻辑，避免顶部和底部判断分叉。
4. 只对上传、结构解析、规则检查、修复处理、生成下载展示；辅助工作区继续隔离。
5. 更新前端 README 与 workflow smoke，并完成 build 与 diff 检查。

## 2026-05-06 主流程入口条件前置结果

已完成：

1. `frontend/src/app/App.tsx` 新增 `WorkflowEntryReadiness`，展示进入条件、状态说明和当前页面下一步。
2. `frontend/src/styles.css` 增加入口条件双列/单列布局和 ready/waiting/attention 状态样式。
3. `frontend/test/workflow-ui-smoke.mjs` 增加入口条件契约检查。
4. 本轮没有修改 FastAPI 后端、`paper-formater` 引擎、规则报告、修复队列、AI 建议或生成接口。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：workflow smoke 12 项通过；React/Vite 生产构建通过；diff 空白检查通过。

剩余风险：仍需真实浏览器截图 smoke，重点检查入口条件在桌面和移动宽度下的换行、状态色和与顶部边界提示的视觉层级。

## 2026-05-11 规则检查页处理台计划

本轮继续处理关键阻塞点：主流程已经拆成上传、结构解析、规则检查、修复处理和生成下载，但规则检查页顶部仍容易把“运行规则、读报告、生成修复队列、进入修复处理”呈现成并列动作。用户需要先看到当前页处在检查链路的哪一段，再决定下一步。

执行计划：

1. 保持 `paper-formater`、FastAPI API、规则报告、AI readiness、修复队列和生成链路不变。
2. 在前端规则检查页新增“规则检查处理台”，按检查输入、报告结果、修复交接三段展示状态。
3. 处理台只解释当前论文检查流程，不展示正式规则库维护入口，不承载逐项修复审批。
4. 规则库和 AI 配置检查继续放在诊断折叠区。
5. 更新前端 README、workflow smoke，并运行 smoke、build 和 diff 检查。

## 2026-05-11 规则检查页处理台结果

已完成：

1. `frontend/src/pages/RulesPage.tsx` 新增“规则检查处理台”，把规则页拆成检查输入、报告结果和修复交接三段状态。
2. 处理台明确提示结构确认缺失、规则检查运行中、报告未生成、待修复任务未生成和可进入修复处理等状态。
3. `frontend/src/styles.css` 新增三段处理台的 ready、waiting、attention 状态样式，移动端跟随单列布局。
4. `frontend/test/workflow-ui-smoke.mjs` 增加规则页处理台契约检查。
5. 本轮没有修改 FastAPI 后端、`paper-formater` 引擎、规则报告 payload、修复队列或生成下载链路。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
git diff --check
```

结果：workflow smoke 12 项通过；React/Vite 生产构建通过；diff 空白检查通过。

二次分析：

1. 主流程规则页现在先回答“我能否检查、检查结果是什么、是否能交接修复”，再让用户进入报告 drilldown。
2. 规则库和 AI 配置仍作为诊断能力存在，没有回到主流程顶部。
3. 剩余风险是未运行真实浏览器截图 smoke，尤其需要看移动端三段卡片的换行和视觉权重。

## 2026-05-06 生成问题章节定位补证结果

已完成：

1. `paper-formater` 规则失败明细补齐 `chapter_title/section_title`，与原有 `chapter/section` 兼容字段并存。
2. 生成后规则对比继续传递 `failure_details`，Web 生成下载页可优先展示章节、小节、题注、文本片段和角色。
3. 前端“未解决与新增问题”表格列名调整为“问题对象（含章节）”，缺少章节证据时明确提示回到结构解析确认。
4. 本轮没有改变 FastAPI API 路径、任务状态、下载接口、规则判定逻辑、修复 DSL 或 AI 建议审批流程。

验证：

```bash
cd ../paper-formater
PYTHONPATH=src python3 -m unittest tests.test_format_rule_targets tests.test_rule_issue_view tests.test_generated_format_compare

cd ../web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

结果：引擎相关 `unittest` 9 项通过；Web workflow smoke 14 项通过；React/Vite 生产构建通过；Web diff 空白检查通过。

二次分析：

1. Web 仍只展示后端/引擎传来的证据，不在 React 中反推章节归属。
2. 如果仍出现“章节：未定位”，应优先检查结构解析、确认应用和生成后规则报告，而不是在前端补业务推断。
3. 剩余风险是缺少真实 DOCX 端到端回放和浏览器截图 smoke。

## 2026-05-06 生成问题右侧论文定位结果

根据用户反馈，生成下载页已在“未解决与新增问题”右侧恢复只读论文内容，用于辅助定位问题发生的位置。

已完成：

1. `GeneratePage` 接入 `PaperMarkdownPreview` 和 `buildPaperStructureTree`，右侧展示来自结构解析结果的论文内容。
2. 未解决/新增问题行可点击选择；规则结果中的 `failure_details.block_index` 或 failure 串中的 `block:N` 会转成高亮块。
3. 右侧定位面板显示当前问题、定位块和提示，说明高亮只辅助定位，正式结论仍以规则报告为准。
4. 本轮没有修改 FastAPI 后端、`paper-formater` 引擎、规则判定、修复 DSL、AI 建议或下载接口。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

二次分析：

1. “论文内容”复用结构解析产物，不在生成页重新解析 DOCX。
2. “问题位置”来自引擎失败证据中的块号，不由前端猜测章节或段落。
3. 剩余风险是仍需真实浏览器截图检查桌面左右分栏、移动端单列和长表格内容滚动。

## 2026-05-06 生成问题列表列收敛结果

根据用户反馈，生成下载页左侧“未解决与新增问题”列表显示不全，本轮收敛问题表格列宽。

已完成：

1. `GeneratedIssueTable` 删除“定位信息”和“规则”两列。
2. 表格现在只显示“状态、问题对象（含章节）、说明”，把章节、题注、片段和失败对象集中放在核心列里。
3. 右侧论文内容辅助定位保留；点击问题行仍会高亮对应论文块。
4. Workflow smoke 增加负向检查，防止“定位信息”和“规则”列回到生成问题列表。

验证：

```bash
cd web/frontend
npm run smoke:workflow
npm run build
cd ..
git diff --check
```

二次分析：定位信息和规则 ID 没有从数据模型删除，只是不再占用左侧列表列宽；需要定位时看右侧论文内容，需要查规则细节时仍以生成诊断 JSON 和规则报告为准。

## 2026-05-06 修复后置复跑计划同步

本轮同步 sibling 引擎仓库 `../paper-formater` 的修复应用产物变化：`apply-approved-fix-plan` 现在会在 `fix-plan-application.json/.md` 输出 `post_check_plan`，把每个已应用或已等值修复对应的格式规则复跑项和审计复跑项显式列出。

Web 仓库侧调整：

1. `paper/backend` 在 `apply-preview-and-rerun` 任务中保存 `fix_post_check_plan` 到 session。
2. 后端仍按既有闭环执行应用修复、生成 DOCX、验收和生成后规则对比，不在路由中解释 Markdown DSL。
3. 前端本轮不改页面；后续如需展示复跑范围，应消费 session 中的 `fix_post_check_plan` 或任务 result。

验证：

```bash
cd ../paper-formater
PYTHONPATH=src python3 -m unittest discover -s tests

cd ../paper
PYTHONPYCACHEPREFIX=/tmp/paper-web-post-check-pycache python3 -m py_compile backend/app/api/fixes.py
backend/scripts/setup_backend.sh --check
```

结果：引擎全量 `unittest` 25 项通过；后端 `fixes.py` 编译通过；后端部署脚本 check-only 通过。

二次分析：

1. Web 后端开始记录引擎给出的后置复跑计划，但暂未新增前端展示。
2. 当前任务流仍复跑生成稿验收和生成后规则对比；下一步可把 `post_check_plan.rule_checks` 用于更细粒度的任务进度和报告展示。
3. 既有未提交的 `frontend/package-lock.json` 仍未触碰。

## 2026-05-06 上传到规则 Smoke Token 边界

本轮修正后端轻量 HTTP smoke：`backend/scripts/smoke_upload_rules.py` 现在按当前 `share_token` 安全边界执行上传、解析、结构读取和规则报告读取。

已完成：

1. 上传后要求响应包含 `share_token`。
2. 无 token 调用解析和结构读取时断言返回 `403`。
3. 有 token 时继续执行 `parse -> structure -> rules -> rule-report`。
4. 任务查询也携带 token，避免 smoke 绕过后端任务读取授权。

验证计划：

```bash
cd paper
PYTHONPYCACHEPREFIX=/tmp/paper-web-smoke-token-pycache python -m py_compile backend/scripts/smoke_upload_rules.py
conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：脚本语法编译通过；conda `base` 下后端 3 项测试通过；后端部署脚本 check-only 通过。当前 `/Volumes/Apple/code/tools/out` 下没有可用 `.docx` 样本，因此未执行真实上传 smoke。

二次分析：该 smoke 仍只覆盖上传到规则检查的轻量路径；完整生成、下载和修复复跑继续由 `backend/scripts/smoke_full_workflow.py` 覆盖。

## 2026-05-06 AI 审计恢复契约

本轮补后端契约测试，守住 AI evidence audit 与 AI lane audit 的 session 恢复边界。改动只发生在 `paper/backend/test`，不改 FastAPI API、React 页面、`paper-formater` 引擎、规则定义或修复 DSL。

已完成：

1. 新增 `backend/test/test_ai_audit_restore_contract.py`。
2. 验证 `GET /api/sessions/{session_id}/ai-audits` 无 token 返回 `403`。
3. 验证有 token 时后端能从 session 中记录的引擎产物路径恢复 evidence audit、lane audit、summary、report 和 markdown 路径。
4. 验证 lane audit 恢复时透传 `lanes`，供前端 AI 审计页刷新/分享恢复展示。

验证：

```bash
cd paper/backend
conda run -n base python -m unittest discover -v -s test

cd ../frontend
npm run smoke:workflow

cd ..
backend/scripts/setup_backend.sh --check
```

结果：conda `base` 下后端 5 项测试通过；前端 workflow smoke 15 项通过；后端部署脚本 check-only 通过。系统默认 `python3` 未安装 FastAPI 时仍会跳过 HTTP 契约测试，这是当前环境边界。

二次分析：

1. AI evidence/lane audit 的正式判断仍来自 `paper-formater` 产物，Web 只负责授权读取和恢复展示。
2. AI readiness 当前仍是全局规则库审计，不绑定单个 session；后续如果要恢复展示，应设计独立的 latest/read-only audit endpoint，而不是把全局规则状态塞进论文 session。
3. 下一步更有价值的是浏览器 smoke，覆盖刷新/分享链接后 AI 审计页能恢复 evidence 与 lane audit。

## 2026-05-06 后置复跑计划任务恢复契约

本轮继续补 Web 后端契约测试，不改 `paper-formater` 引擎、React 页面、规则定义或修复 DSL。

已完成：

1. `paper/backend/test/test_task_timeline_contract.py` 增加修复复跑任务 timeline 测试。
2. 默认任务列表继续隐藏完整 result，只暴露 `has_result`。
3. 显式 `include_result=true` 时可恢复 `apply_preview_fixes_and_rerun` 的 `application.post_check_plan`。
4. session 摘要仍可恢复 `fix_post_check_plan`，与任务 result 路径形成双保险。

验证：

```bash
cd paper
conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：后端 6 项测试通过；部署脚本 check-only 通过；diff 空白检查通过。

二次分析：这次补的是 Web 编排恢复契约，不是完整 DOCX 端到端回放。后续仍应在可用真实样本时运行 `backend/scripts/smoke_full_workflow.py --apply-preview-ready`，覆盖上传、解析、规则、修复、生成、验收和下载闭环。

## 2026-05-06 引擎契约健康检查

本轮完成 Web 后端到 `paper-formater` 的只读契约健康检查，目标是让部署检查覆盖规则、修复和模板前置条件，而不是只验证 FastAPI import。

已完成：

1. `paper/backend/app/api/system.py` 新增 `GET /api/engine-contract`。
2. `paper/backend/scripts/setup_backend.sh --check` 新增引擎契约校验，当前输出 `engine contract: ok`。
3. `paper/backend/test/test_engine_contract.py` 覆盖接口状态、规则/修复有效性、unsupported 修复数和路径不泄露。
4. sibling `paper-formater` 不改引擎代码，只继续作为规则 catalog、修复 DSL 和执行审计的来源。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
git diff --check

cd ../paper-formater
PYTHONPATH=src python3 -m unittest tests/test_format_rule_contract.py tests/test_fix_definition_markdown_contract.py tests/test_fix_dsl.py
git diff --check
```

结果：后端 7 项测试通过；后端部署脚本 check-only 通过；引擎规则契约和修复 DSL 相关 6 项测试通过；diff 空白检查通过。

结果分析：这次强化的是 Web 与引擎之间的部署边界。规则是否通过、修复如何执行、模板如何填充仍在 `paper-formater`；Web 后端只负责把引擎契约汇总成可部署、可诊断的状态。

## 2026-05-06 引擎契约前端展示计划

本轮继续围绕“功能与 Web 框架分离”推进，不新增规则解释逻辑。后端已有 `/api/engine-contract`，下一步让前端辅助工作区展示该只读契约状态，帮助用户在运行论文流程前确认规则库、修复库和模板前置条件是否可用。

执行计划：

1. 在前端工作流 controller 中读取 `/api/engine-contract`，与规则目录、修复目录、执行审计一样作为辅助状态加载。
2. 在“格式规则库”辅助页增加“引擎契约健康检查”区域，只展示后端汇总结果，不解释 `paper-formater/docs` 内部定义。
3. 展示范围限定为模板存在、格式规则契约、修复 DSL、修复目录和修复执行器支持度。
4. Workflow smoke 增加契约展示检查，防止后续把该部署边界从前端页面移除。
5. 完成后运行前端 smoke/build、后端测试和 `backend/scripts/setup_backend.sh --check`。

## 2026-05-06 引擎契约前端展示结果

已完成：

1. `paper/frontend` 初始化时静默读取 `/api/engine-contract`。
2. “格式规则库”辅助页新增“引擎契约健康检查”，展示模板、格式规则契约、修复 DSL、修复 catalog 和修复执行器支持度。
3. 规则库页新增“刷新引擎契约”按钮，只重新请求后端汇总接口。
4. Workflow smoke 增加前端契约展示检查，覆盖 controller、页面和 App 传参。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build

cd ..
PYTHONPATH=backend PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：前端 workflow smoke 15 项通过；React/Vite 生产构建通过；后端 7 项测试通过；后端部署脚本 check-only 通过并输出 `engine contract: ok`；diff 空白检查通过。

二次分析：

1. 该展示属于部署和规则库辅助信息，不属于单篇论文主流程；用户仍需在规则检查页运行当前论文报告。
2. 前端不解释 `paper-formater/docs` 中的规则 JSON 或修复 Markdown，只消费后端汇总后的只读状态。
3. 后续更有价值的是把浏览器截图 smoke 补齐，确认规则库页在桌面和移动宽度下仍可扫描。

## 2026-05-06 规则判定分层契约同步计划

本轮继续围绕 AI 与传统规则的边界做产品化收束。`paper-formater` 已能从正式格式规则库中区分确定性规则、AI 辅助复核、AI 主判定和人工复核；Web 侧只需要把这些摘要展示为只读诊断，不在 FastAPI 或 React 中解释规则定义。

执行计划：

1. 引擎规则 catalog 输出 `analysis_lane_counts`、`fix_intent_lane_counts` 和 `post_check_policy_counts`。
2. 后端 `/api/engine-contract` 透传这些摘要，仍不暴露 `docs/*.json` 路径或规则原文。
3. 前端“格式规则库”页展示规则判定车道、规则修复意图和后置复查分布。
4. 补引擎、后端和前端 smoke，最后运行后端部署脚本 `backend/scripts/setup_backend.sh --check`。

## 2026-05-06 规则判定分层契约同步结果

已完成：

1. `../paper-formater` 的规则目录新增判定车道、修复意图和后置复查策略摘要。
2. `paper/backend` 的 `/api/engine-contract` 新增只读分层计数，并补路径不泄露与分层计数契约测试。
3. `paper/frontend` 的规则库辅助页新增“规则判定车道”“规则修复意图”“判定车道”“修复意图”“后置复查”分布展示。

验证：

```bash
cd ../paper-formater
PYTHONPATH=src python3 -m unittest -v tests/test_format_rule_contract.py

cd ../paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_engine_contract.py

cd frontend
npm run smoke:workflow
```

结果：引擎格式规则契约 4 项通过；后端引擎契约测试通过；前端 workflow smoke 15 项通过。

二次分析：

1. 这次让 Web 能看到“哪些规则走本地判定、哪些规则走 AI 判定、哪些修复必须用户确认”，但 Web 仍不执行这些规则。
2. AI 内容修复仍必须走建议、preview、用户确认和复跑，不允许因页面展示了 AI 车道就自动应用。
3. 下一步可把真实 DOCX full workflow smoke 与该规则分层摘要一起纳入部署报告。

## 2026-05-06 AI 车道全流程 Smoke 计划

本轮继续补“AI 用在哪里、由谁执行、如何恢复展示”的闭环验证。已有单元契约能证明 `/api/sessions/{session_id}/ai-audits` 可恢复 AI lane audit，但完整上传到下载 smoke 还没有把 AI 车道审计纳入同一条论文会话。

执行计划：

1. 扩展 `backend/scripts/smoke_full_workflow.py`，增加可选 `--audit-ai-lanes`。
2. 在上传、解析、规则检查之后触发 `POST /api/sessions/{session_id}/ai/lane-audit`，不调用 AI provider，只运行引擎本地 lane audit。
3. 校验审计任务完成后，`GET /api/sessions/{session_id}/ai-audits` 能按 token 恢复 `lanes`。
4. 在 smoke 摘要中输出 AI lane status、lane count 和风险分布，便于部署报告一眼看到 AI 分层状态。
5. 保持 FastAPI 只负责编排和恢复，不解释 lane 的 gate、approval、risk 或 next_action。

## 2026-05-06 AI 车道全流程 Smoke 结果

已完成：

1. `backend/scripts/smoke_full_workflow.py` 新增 `--audit-ai-lanes`。
2. 完整 smoke 在规则检查后触发 `audit_ai_lanes` task，并通过 session token 恢复 `ai_lane_audit.lanes`。
3. smoke 摘要现在输出 AI lane task 状态、lane count、状态分布、风险分布和每条 lane 的 gate。
4. 本轮没有改前端页面、正式规则、修复 DSL 或 `paper-formater` 引擎代码。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_full_workflow.py --audit-ai-lanes --timeout 300 --poll 0.5
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：完整 smoke 使用 `../paper-formater/广州科技职业技术大学.docx` 回退样本通过；解析 117 个内容块、2 个章节，规则报告 19 个问题，修复 preview 3 项，生成和校验均完成，下载 DOCX 返回 953244 字节。AI lane audit 返回 4 条 lane，整体状态 `needs_review`，状态分布为 `active=2`、`needs_review=1`、`ready=1`，风险分布为 `low=2`、`medium=2`。后端 8 项测试通过；部署脚本 check-only 通过并输出 `engine contract: ok`。

二次分析：

1. 这次补齐的是部署级 smoke，而不是 AI 内容质量评估；它证明同一论文 session 能串起引擎 lane audit、任务持久化和 token 恢复。
2. `template_fill_repair` 为 `needs_review` 是符合预期的边界：AI 内容修复仍必须走 preview、用户确认和后置复查。
3. 后续可以把 `--audit-ai-lanes --apply-preview-ready` 组合成更重的 nightly smoke，同时覆盖 AI 分层、修复应用、生成后规则对比和下载。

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

1. `backend/scripts/smoke_full_workflow.py` 在 `--audit-ai-lanes` 开启时，会在下载完成后再次恢复 `GET /api/sessions/{session_id}/ai-audits`。
2. smoke 断言最终恢复的 `ai_lane_audit.lanes` 数量与首次审计结果一致。
3. 摘要新增 `ai_lane_final_audit`，用于对比修复复跑、生成、验收、预览和下载之后的 AI 车道恢复状态。
4. 本轮没有修改 `paper-formater` 引擎规则、修复 DSL、AI provider 或前端页面。

验证：

```bash
cd paper
PYTHONPYCACHEPREFIX=/tmp/paper-web-combined-smoke-pycache python -m py_compile backend/scripts/smoke_full_workflow.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_full_workflow.py --audit-ai-lanes --apply-preview-ready --timeout 300 --poll 0.5
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：脚本语法检查通过；后端 8 项测试通过；组合 full workflow smoke 通过。回退样本为 `../paper-formater/广州科技职业技术大学.docx`，解析 117 个内容块、2 个章节，规则报告 19 个问题；AI lane audit 首次和最终均恢复 4 条 lane；批准并应用 1 项 `preview_ready` 修复；后置复跑计划 `status=ready`，生成和验收通过，下载 DOCX 可用。

二次分析：

1. 这轮证明 AI lane audit 是 session artifact，可跨修复复跑和生成下载链路恢复，不需要重新运行 AI 审计。
2. `template_fill_repair` 仍为 `needs_review`，符合当前设计：内容理解型修复必须经过 preview、用户确认和后置复查。
3. 当前组合 smoke 使用模板 DOCX 回退样本，真实学生论文样本的批量差异仍应放到后续样本回放或 nightly smoke。

### 2026-05-06 修复后 AI 车道显式复跑 Smoke 计划

上一轮已证明 AI lane audit 可跨修复复跑和生成下载恢复，但还没有验证“修复后重新评估 AI 车道风险”必须是显式任务。本轮继续保持 Web 编排层边界，不新增业务 API，只扩展后端 full workflow smoke：

1. `smoke_full_workflow.py` 新增 `--rerun-ai-lanes-after-repair` 参数。
2. 该参数必须与 `--audit-ai-lanes --apply-preview-ready` 同时使用，避免误把 AI 车道复跑变成默认流程。
3. 完成解析、规则、AI lane audit、修复 preview、批准修复、生成、验收、预览和下载后，再显式调用一次 `POST /api/sessions/{session_id}/ai/lane-audit`。
4. 校验复跑后的 `ai_lane_audit.lanes` 仍能通过 token 从 session artifact 恢复。
5. 不调用外部 AI provider，不解释规则 DSL，不改变正式规则库、修复库或前端页面。

### 2026-05-06 修复后 AI 车道显式复跑 Smoke 结果

已完成：

1. `backend/scripts/smoke_full_workflow.py` 抽出 `_run_ai_lane_audit()`，初次审计和显式复跑共用同一套任务、恢复和 lane 数量断言。
2. 新增 `--rerun-ai-lanes-after-repair`，并在 argparse 阶段要求同时传入 `--audit-ai-lanes` 和 `--apply-preview-ready`。
3. smoke 摘要新增 `ai_lane_rerun_task_status` 和 `ai_lane_rerun_audit`。
4. 组合 smoke 在下载完成后显式复跑 AI lane audit，首次、最终恢复和复跑均为 4 条 lane。

验证：

```bash
cd paper
PYTHONPYCACHEPREFIX=/tmp/paper-web-ai-rerun-smoke-pycache python -m py_compile backend/scripts/smoke_full_workflow.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_full_workflow.py --audit-ai-lanes --apply-preview-ready --rerun-ai-lanes-after-repair --timeout 300 --poll 0.5
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：脚本语法检查通过；组合 full workflow smoke 通过；后端 8 项测试通过；部署脚本 check-only 通过。回退样本仍为 `../paper-formater/广州科技职业技术大学.docx`；修复后 AI lane 显式复跑任务完成，状态仍为 `needs_review`，风险分布仍为 `low=2`、`medium=2`。

二次分析：

1. 修复后的 AI 车道重新评估现在是可见、可测、可选择的 smoke 分支，不是预览、下载或 session 恢复的隐式副作用。
2. 当前模板样本复跑后 `template_fill_repair` 仍需复核，说明确定性 DSL 修复只解决部分格式问题，内容理解型修复仍必须走 AI 建议、用户确认和后置复查。
3. 后续若要把该能力产品化，应在后端任务流中保留显式“复跑 AI 车道审计”动作，并由前端辅助工作区触发，而不是放入主流程默认按钮。

### 2026-05-06 Web 前端统一 Loading 反馈结果

本轮按“状态层统一、按钮组件统一、页面逐步接入”的方案补齐前端加载中反馈：

1. `frontend/src/app/useWorkflowController.ts` 新增动作 loading registry，按 `actionId` 记录当前执行动作。
2. `frontend/src/components/common.tsx` 新增 `LoadingButton` 和 `Spinner`。
3. App shell 新增顶部 loading bar 和当前动作状态 pill。
4. 主流程与辅助工作区高频按钮均接入 `loadingActions`，包括上传解析、结构确认、规则运行、修复预览、应用复跑、生成、AI 审计、主动标记治理。
5. workflow smoke 新增统一 loading 契约检查，防止后续页面回退到无反馈按钮。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build

cd ..
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：前端 workflow smoke 16 项通过；React/Vite build 通过；后端部署脚本 check-only 通过。

二次分析：按钮 loading 只表达“前端动作正在提交”，后台长任务仍由 task panel 展示进度和结果。这个拆法避免前端猜测规则检查、修复复跑或生成验收是否成功。

### 2026-05-06 全局按钮点击转圈阴影结果

本轮继续补前端按钮反馈的最后一层：所有未禁用普通按钮点击后，都有短暂转圈和阴影背景。

已完成：

1. `frontend/src/app/App.tsx` 新增 `markClickedButton`，通过 `onClickCapture` 统一捕获按钮点击。
2. `frontend/src/styles.css` 新增 `clickSpinning`、`clickShadowFade` 和按钮阴影背景。
3. 已处于 `isLoading` 的异步按钮不会重复叠加短点击动画。
4. workflow smoke 固定全局点击反馈契约。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build

cd ..
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：前端 workflow smoke 16 项通过；React/Vite build 通过；后端部署脚本 check-only 通过。

二次分析：这次覆盖的是“点击已收到”的体感反馈，不改变任何 API、任务状态、规则判定或修复执行逻辑。真实耗时仍由 `LoadingButton` 与任务面板负责。

### 2026-05-06 模板填充契约可见化结果

本轮补齐三条主线里的“模板生成与内容填充”可见性。`../paper-formater` 新增模板填充契约目录，Web 后端只透传摘要，前端只在规则库辅助页只读展示。

已完成：

1. 后端 `/api/engine-contract` 新增 `template-fill-contract` 摘要。
2. 前端规则库辅助页展示模板填充契约、填充车道和生成门禁。
3. 后端测试确认模板生成依赖结构确认、修复批准和生成后规则对比。
4. 前端 smoke 确认页面不会只显示“模板存在”，而能展示模板填充边界。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
cd frontend && npm run smoke:workflow && npm run build
cd ..
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：后端 8 项测试通过；前端 workflow smoke 16 项通过；React/Vite build 通过；部署脚本 check-only 通过。

二次分析：这次没有改变上传、解析、规则检查、修复或生成 API 的业务行为，只把模板生成前置条件和后置验收从引擎契约层透出。后续如果生成页要展示“为何暂不能生成”，应消费该契约和 session 状态，而不是在 React 里解释模板规则。

### 2026-05-06 AI 能力契约可见化结果

本轮接入 sibling `../paper-formater` 新增的 `ai-capability-contract`。该契约是静态设计目录，不调用外部 AI provider，也不读取当前论文样本；它用于说明结构解析、格式规则判定、模板填充修复三条主线中 AI 与传统规则的职责边界。

已完成：

1. 后端 `/api/engine-contract` 新增 `ai_capability` 摘要。
2. 后端契约测试固定结构解析 3 条车道、AI 规则数、AI primary 规则数和 AI 填充修复车道。
3. 前端规则库辅助页新增“AI 能力契约”，展示结构车道、AI 规则、AI 主判定和 AI 填充修复。
4. 前端新增 AI 能力判定车道、使用方式和就绪状态分布。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
cd frontend && npm run smoke:workflow && npm run build
cd ..
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：后端 8 项测试通过；前端 workflow smoke 16 项通过；React/Vite build 通过；部署脚本 check-only 通过。

二次分析：Web 现在能展示 AI/规则分工，但仍只消费引擎摘要。结构确认、规则报告、修复 preview、用户审批和生成后对比仍是执行闭环，不能被该契约替代。

### 2026-05-06 任务进度恢复展示结果

本轮继续补解析阶段级 progress 的 Web 可见性，重点不是新增后端字段，而是让刷新或分享链接恢复后的任务面板不丢失已有进度证据。

已完成：

1. 顶部任务面板新增“当前任务进度详情”，展示阶段、AI provider、Prompt 类型、超时和超时阈值。
2. 历史任务记录同步展示同一组 progress 字段，恢复 session timeline 时也能看到解析卡点。
3. Workflow smoke 固定任务面板必须保留 progress 元数据展示。
4. 本轮不改 `paper-formater` 进度契约，不在 React 中推断解析阶段，只展示后端 task JSON 中已有字段。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build

cd ..
backend/scripts/setup_backend.sh --check
```

结果：前端 workflow smoke 16 项通过；React/Vite build 通过；后端部署脚本 check-only 通过。

结果分析：结构页仍负责解释 parse task 的详细状态，顶部任务面板负责跨页面和恢复场景下的最小可诊断信息。这样用户不在结构页时也能判断任务是卡在本地解析、AI provider 调用，还是已经进入超时回收。

### 2026-05-06 解析对象计数贯通结果

本轮按上一条分析补齐解析对象计数，从 `paper-formater` 引擎 progress 贯通到 FastAPI task/timeline，再到 React 任务面板和结构页展示：

1. 引擎在 `content_map_done`、`chapter_map_done` 和 `parse_artifacts_ready` 上报内容块、结构项、章节、图表对象和待复核计数。
2. 后端只持久化和透传这些字段，并在真实 DOCX `smoke_parse_progress.py` 中断言 task、timeline 和 `include_result=true` 都能恢复。
3. 前端只读展示这些计数，帮助用户区分“任务完成但解析对象异常少”和“任务仍在 AI/provider 或章节解析阶段”。
4. 本轮没有改变规则判定、修复 DSL、AI 修复、模板生成或下载逻辑。

验证：

```bash
cd paper-formater
PYTHONPATH=src python3 -m unittest tests/test_parse_progress_contract.py tests/test_ai_capability_contract.py tests/test_format_rule_contract.py tests/test_template_contract_catalog.py

cd ../paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=thread PAPER_WEB_TASK_THREAD_WORKERS=1 conda run -n base python backend/scripts/smoke_parse_progress.py --timeout 300 --poll 0.2
cd frontend && npm run smoke:workflow && npm run build
cd ..
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：引擎 11 项契约测试通过；后端 10 项测试通过；真实 DOCX 解析进度 smoke 通过；前端 workflow smoke 16 项和 Vite build 通过；部署脚本 check-only 通过。真实 smoke 使用 `../paper-formater/广州科技职业技术大学.docx`，最终恢复 `content_block_count=127`、`content_item_count=117`、`chapter_count=2`、`non_body_item_count=13`。

二次分析：对象计数强化的是解析结构的可观测性，不是新的规则结论。下一步更有价值的是把这组计数放进真实浏览器移动宽度 smoke，确认任务面板和结构页的 facts 在窄屏下不会挤压。

### 2026-05-06 结构解析契约可见化结果

本轮接入 sibling `../paper-formater` 新增的 `structure-parse-contract`。该契约补齐三条主线中的第一条：结构解析的证据产物、progress 阶段、对象计数字段、确认门禁和 AI 边界。

已完成：

1. 后端 `/api/engine-contract` 新增 `structure` 摘要，只透传结构契约计数和产物阶段分布。
2. 后端契约测试固定结构产物数、证据产物数、解析阶段、AI progress 阶段、确认门禁和对象计数字段。
3. 前端规则库辅助页新增“结构解析契约”，展示结构产物、证据产物、解析阶段和确认门禁。
4. 前端新增“结构产物阶段”分布，继续只读展示后端摘要，不读取 `content-map` 或 `chapter-map`。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
cd frontend && npm run smoke:workflow && npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：后端 10 项测试通过；前端 workflow smoke 16 项通过；React/Vite build 通过；后端部署脚本 check-only 通过。

二次分析：Web 现在能在同一个引擎契约页展示结构解析、格式规则、修复 DSL、模板填充和 AI 能力。结构契约仍是设计目录，不能代替单篇论文的结构确认；规则检查、修复 preview 和模板生成仍必须消费确认后的结构派生产物。

### 2026-05-06 生成页模板契约展示计划

当前后端已经把 `template-fill-contract` 透传到 `/api/engine-contract`，规则库辅助页也能看到模板摘要。但生成下载页作为“根据解析结构生成模板并填充内容”的最终操作面，还没有把生成门禁和填充车道放到用户当前上下文里。

执行计划：

1. 生成页只读消费已有 `engineContract`，不新增后端 API。
2. 展示模板生成门禁、模板填充车道和 AI 填充就绪分布。
3. 明确生成页不解释模板规则、不操作 OOXML、不替代结构确认、修复审批或生成后规则对比。
4. 更新 frontend workflow smoke，固定该展示边界。

### 2026-05-06 生成页模板契约展示结果

已完成：

1. `App.tsx` 将 `workflow.engineContract` 传入生成页。
2. `GeneratePage` 新增“模板生成契约”只读区域，展示封面字段、签名槽位、保留对象、AI 填充修复、生成门禁和填充车道。
3. 样式增加响应式契约网格，移动宽度下改为单列。
4. Workflow smoke 固定生成页必须保留模板契约面板，并继续声明不解释模板规则或直接修改 DOCX。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build
```

结果：workflow smoke 16 项通过；React/Vite 生产构建通过。

二次分析：这次把后端已经透传的模板契约从规则库辅助页带到生成下载页，但仍没有把模板规则解释权放到 React。生成是否可交付仍以结构确认、修复批准、生成后验证、预览和下载状态为准。

### 2026-05-06 AI 规则入库门禁可见化结果

本轮接入 sibling `../paper-formater` 新增的 `ai-rule-readiness-contract`，用于补足“哪些规则适合传统匹配、哪些规则需要 AI 判定、AI 判定失败时如何阻断”的 Web 诊断视图。

已完成：

1. 后端 `/api/engine-contract` 新增 `ai_rule_readiness` 摘要，透传状态、规则数、执行引擎分布、AI 使用分布、就绪分布、issue/warning 分布和门禁说明。
2. 后端契约测试固定 AI 主判定规则、确定性规则和 `block delivery` 门禁。
3. 前端规则库辅助页新增“AI 规则入库门禁”，展示设计问题、治理告警和 AI 规则执行引擎分布。
4. Workflow smoke 固定该页面仍是只读目录，不运行当前论文检查，不生成修复队列，不写规则库。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
cd frontend && npm run smoke:workflow && npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：后端 10 项测试通过；前端 workflow smoke 16 项通过；React/Vite build 通过；后端部署脚本 check-only 通过。

二次分析：这次只增强规则库辅助页的诊断能力。正式规则含义、AI 契约和修复策略仍来自 `paper-formater`；FastAPI 只透传摘要，React 只展示，不在页面里解释或改写规则。

### 2026-05-06 移动布局契约 Smoke 计划

上一轮二次分析多次指向真实浏览器和移动宽度验证。本轮先补一个前端静态布局契约 smoke，固定关键页面在窄屏下必须具备单列、换行和横向溢出承载规则，避免任务进度、结构解析、规则库契约、修复后置复跑和生成页模板契约在手机宽度挤压。

执行计划：

1. 在 `paper/frontend/test` 新增移动布局 smoke，读取 CSS 和关键页面源码，不引入新的浏览器依赖。
2. 覆盖任务进度 facts、结构阅读区、规则库目录、模板契约、修复后置复跑、治理阶段条、生成问题定位和表格/JSON 容器。
3. 在 `package.json` 增加独立 `npm run smoke:mobile-layout`，并让 workflow smoke 继续保持纯源码契约。
4. 验证后更新 `paper/README.md`、`paper/frontend/README.md` 和 sibling `paper-formater/readme.md` 的结果与二次分析。

### 2026-05-06 移动布局契约 Smoke 结果

已完成：

1. `paper/frontend/test/mobile-layout-smoke.mjs` 新增 5 项静态布局契约检查。
2. `paper/frontend/package.json` 新增 `npm run smoke:mobile-layout`。
3. 移动宽度 CSS 补齐 `taskStatusCurrent`、`taskStatusMeta`、`taskError`、`previewHeader` 和 `contractDistribution p` 的换行/单列规则。
4. smoke 覆盖任务进度 facts、结构阅读区、规则库目录、修复后置复跑、治理阶段条、模板契约、生成问题定位和 JSON/表格容器。

验证：

```bash
cd paper/frontend
npm run smoke:mobile-layout
npm run smoke:workflow
npm run build

cd ..
backend/scripts/setup_backend.sh --check
```

结果：移动布局 smoke 5 项通过；workflow smoke 16 项通过；React/Vite build 通过；后端部署脚本 check-only 通过并输出 `engine contract: ok`。

二次分析：这次补的是前端布局契约和窄屏 CSS，不改变上传、解析、规则检查、修复 DSL、AI 治理、模板生成或下载 API。后续真正的浏览器截图 smoke 可以直接复用这些受保护的关键区域。

### 2026-05-06 模板交付契约 Web 透传计划

本轮接入 sibling `../paper-formater` 扩展后的 `template-fill-contract.delivery_contract`，补齐“结构解析后如何生成模板、填充内容、验收并提供预览下载”的 Web 可见边界。

执行计划：

1. 后端 `/api/engine-contract` 增加模板生成输入、填充对象、输出产物、交付门禁、预览下载边界和 AI 修复边界计数。
2. 前端 `EngineContractPayload` 类型同步这些字段。
3. 规则库页和生成下载页展示模板交付摘要，继续只读消费后端契约。
4. 后端契约测试和前端 workflow smoke 固定：Web 不解释模板 DOCX、不执行 OOXML 修改、不绕过结构确认、修复审批和生成后对比。

### 2026-05-06 模板交付契约 Web 透传结果

已完成：

1. `/api/engine-contract` 的 `template` 摘要新增生成输入、填充对象、输出产物、交付门禁、预览下载边界和 AI 修复边界计数。
2. `EngineContractPayload.template` 同步新增这些字段。
3. 规则库页模板摘要新增交付门禁和输出产物计数。
4. 生成下载页“模板生成契约”新增生成输入、填充对象、输出产物、交付门禁、预览下载边界和 AI 修复边界。
5. Web 仍只读展示后端引擎契约，不解释模板 DOCX、不直接操作 OOXML。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_engine_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest discover -v -s backend/test
cd frontend && npm run smoke:workflow && npm run smoke:mobile-layout && npm run build
cd ..
backend/scripts/setup_backend.sh --check
git diff --check
```

结果：后端 10 项测试通过；workflow smoke 16 项通过；移动布局 smoke 5 项通过；React/Vite build 通过；后端部署脚本 check-only 通过并输出 `engine contract: ok`。

二次分析：这次补的是模板生成交付边界的 Web 可见性。当前论文是否能下载仍由生成任务、DOCX 验收、生成后格式对比和 session 状态决定；React 只显示引擎摘要，FastAPI 只透传计数。

### 2026-05-06 后端 paper-formater 路径配置结果

针对 CLI 从非仓库根目录运行时出现相对 `docs` 路径失效的问题，本轮检查并加固 Web 后端路径配置。

结论与改动：

1. 后端不会受启动 cwd 影响：`PaperFormatterService` 接收的是绝对 `PAPER_FORMATER_DOCS_DIR`。
2. 现有风险是部署拓扑假设：默认要求 `paper` 与 `paper-formater` 是 sibling 目录。
3. 新增 `PAPER_WEB_WORKSPACE_ROOT`、`PAPER_WEB_PAPER_FORMATER_ROOT`、`PAPER_WEB_PAPER_FORMATER_SRC`、`PAPER_WEB_PAPER_FORMATER_DOCS_DIR`，支持非 sibling 部署。
4. 后端测试固定默认引擎路径为绝对路径，并验证环境变量覆盖生效。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_repo_contract.py backend/test/test_engine_contract.py
backend/scripts/setup_backend.sh --check
```

结果：后端路径/引擎契约测试 5 项通过；部署脚本 check-only 通过并输出 `engine contract: ok`。

二次分析：本地 Web 后端没有 CLI 的相对 docs 问题。若未来独立部署后端，只需配置 `PAPER_WEB_PAPER_FORMATER_ROOT` 或 `PAPER_WEB_PAPER_FORMATER_DOCS_DIR`。

### 2026-05-06 同 session 继续结构解析结果

针对结构解析超时后只能新建 session、导致 AI 重复调用的问题，本轮接入同 session 继续解析。

已完成：

1. 后端新增 `POST /api/sessions/{session_id}/parse/resume`。
2. 该接口复用原 session 的 `artifacts_dir`，继续调用 `formatter_service.parse_document()`。
3. 前端结构页在最近解析任务失败且结构未生成时显示“继续解析”按钮。
4. 继续解析的 task context 标记 `resumed=true`，便于任务时间线区分。
5. 前端 workflow smoke 固定 `/parse/resume`、`onResumeParse` 和 `structure.resumeParse`。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest backend/test/test_parse_progress_contract.py
cd frontend && npm run build && node test/workflow-ui-smoke.mjs
cd ..
backend/scripts/setup_backend.sh --check
```

结果：后端解析进度与 resume HTTP 测试通过；workflow smoke 16 项通过；React/Vite build 通过；后端部署脚本 check-only 通过。

二次分析：当前续跑依赖 sibling `paper-formater` 的 `prose-span-map.json` 检查点能力。它解决同 session 失败后的继续解析，不等价于全局 AI 缓存；如果用户重新点“开始解析”生成新 session，仍会按新 session 流程执行。

### 2026-05-06 异步任务执行层超时结果

针对原有 timeout 只在轮询时改 task JSON、不能停止后台线程的问题，本轮把超时前移到任务执行层。

已完成：

1. task 启动时写入 `execution.deadline_at` 和 `timeout_enforced_by=worker_deadline`。
2. `update_task_progress()` 在写进度前检查 deadline，超过后抛 `TaskTimeoutError`。
3. inline/thread worker 捕获 `TaskTimeoutError` 后将任务标记为失败，并停止执行后续 action 代码。
4. `complete_task()` 在写 completed 前再次检查 deadline，避免无进度长任务超时后仍 completed。
5. 默认 AI provider timeout 会被限制到不超过 task timeout，避免单次 provider 调用大于任务上限。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest backend/test/test_task_timeline_contract.py backend/test/test_parse_progress_contract.py
backend/scripts/setup_backend.sh --check
```

结果：6 项 task timeline/parse progress 测试通过；后端部署脚本 check-only 通过。

二次分析：Python 线程不能被安全强杀，所以当前方案是合作式 deadline。它能保证任务在进度边界、下一次 AI 调用前和完成写入前停止，不再只是前端查询时改状态。若未来需要强隔离终止，应把长任务迁移到独立进程或队列 worker，由 supervisor 按 deadline kill worker process。

### 2026-05-06 同 session parse resume 并发保护结果

针对用户连续点击“继续解析”可能提交多个 resume task、共用同一 `artifacts_dir` 写 `prose-span-map.json` 的问题，本轮增加 session 级 parse 提交锁。

已完成：

1. 新增 `session_task_lock(session_id, "parse")`，使用原子 lock 文件保护短临界区。
2. 新增 `find_active_session_task(session_id, "parse_document")`，查找同 session 已有 queued/running 解析任务。
3. `/api/sessions/{session_id}/parse/resume` 在 lock 内先查 active task；若存在，直接返回该 task，不再提交新任务。
4. 返回 payload 增加 `deduplicated=true`，前端可识别这是重复点击命中的已有任务。
5. lock 只保护“查找/创建任务”的临界区，不覆盖整个解析过程，避免长时间持锁。

方案分析：

1. 文件锁可行，当前采用原子 lock 文件，适合本地文件型 session/task 存储。
2. 如果后续改数据库，应使用唯一约束或事务行锁，例如 `(session_id, kind, active=true)` 唯一索引。
3. 如果后续改 RabbitMQ/Celery，应使用任务幂等 key 或 Redis `SET NX EX` 分布式锁。
4. 如果部署成多机器共享文件系统，文件锁可靠性取决于底层 FS；那时更推荐 Redis/数据库锁。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest backend/test/test_parse_progress_contract.py backend/test/test_task_timeline_contract.py
backend/scripts/setup_backend.sh --check
```

结果：7 项 parse/task 测试通过；后端部署脚本 check-only 通过。

### 2026-05-06 parse runtime lock 生命周期绑定结果

针对“线程异常终止但文件锁未清理”的风险，本轮把解析运行期 lock 和 worker action 生命周期绑定。

已完成：

1. `session_task_lock()` 支持 `owner`，lock 文件第一行写入 owner。
2. 释放 lock 时先校验 owner，只有当前 owner 匹配才删除，避免误删其他 task 的 lock。
3. `parse/resume` 的 worker action 全程持有 `.parse-runtime.lock`，owner 为 `task:{task_id}`。
4. formatter 执行完成、失败或超时异常离开 action 时，`finally` 自动释放运行期 lock。
5. 已有提交去重锁仍只保护短临界区；运行期 lock 单独表达 artifacts_dir 正在被某个解析线程持有。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest backend/test/test_parse_progress_contract.py backend/test/test_task_timeline_contract.py
backend/scripts/setup_backend.sh --check
```

结果：7 项 parse/task 测试通过；后端部署脚本 check-only 通过。

二次分析：当前运行期 lock 可覆盖 Python 异常、超时异常和正常返回；如果整个进程被 kill，`finally` 不会执行，此时依赖 stale lock 清理。真正强保证仍需要进程级 worker/supervisor 或 Redis/数据库锁租约。

### 2026-05-06 下一轮未解决风险记录

本轮已补同 session resume、执行层 timeout、提交去重锁和运行期 lock，但仍保留以下风险，下一轮优先处理：

1. **全局 AI 缓存未实现**：当前只复用同 session 的 `prose-span-map.json` 检查点。新建 session 后仍会重新请求 AI。下一轮应设计 `doc_sha256 + prompt_type + prompt_hash + model/provider` 缓存。
2. **线程无法强杀**：当前是合作式 deadline。正在阻塞的单次 HTTP/CLI 调用只能等 provider timeout 返回。若要强保证，需要独立进程 worker 或队列 worker，并由 supervisor kill process。
3. **lockfile 不是内核文件锁**：当前锁是 `O_CREAT|O_EXCL` 原子 lock 文件，不是 `flock/fcntl`。单机本地文件存储可用；多实例或不可靠共享文件系统应改 Redis/数据库锁。
4. **stale lock 仍是兜底策略**：进程被 `kill -9`、机器掉电时 `finally` 不会执行，runtime lock 会残留到 stale 清理。下一轮应加 lock lease/heartbeat，或者迁移到支持 TTL 的 Redis 锁。
5. **parse lock 只覆盖 resume**：新建 `/api/documents/{document_id}/parse` 仍总是创建新 session。若同一文档重复点击“开始解析”，仍可能并发跑多个 session。下一轮需要 document 级 parse 去重策略。
6. **checkpoint 只覆盖 prose-span**：`content_block_review`、`chapter_skeleton_review`、规则 AI 和修复 AI 还没有统一缓存/续跑。
7. **artifact 写入缺少跨进程事务**：`prose-span-map.json` 是增量写，但没有版本化事务日志。多进程异常交错时仍可能需要人工检查 artifact 完整性。
8. **前端未展示 deduplicated/reused 细节**：后端已经返回 `deduplicated`、`ai_provider_call_skipped` 和 `reused_container_count`，但 UI 还没有清晰展示“已复用多少 AI 调用”。
9. **缺真实长文档 resume smoke**：当前主要是 mocked HTTP 单测和静态 smoke。下一轮应补真实 DOCX 的中断/续跑 smoke，验证已完成容器确实不再请求 AI。
10. **任务系统仍是文件型实现**：当前 JSON task/session 适合本地开发。生产化应评估 SQLite/PostgreSQL + worker queue，减少文件扫描、锁和恢复复杂度。

下一轮建议顺序：先做 document/session 级任务幂等与 Redis/DB 锁方案评审，再做全局 AI cache，最后补真实 DOCX resume smoke。

### 2026-05-06 接续解析缺失 session 处理结果

针对前端“继续解析”报 `{"detail":"artifact not found: session.json"}` 的问题，本轮做了收敛处理。

已完成：

1. `get_session()` 对缺失 session 统一返回 `session not found or expired`，不再暴露内部 artifact 文件名。
2. `/api/tasks/{task_id}` 在 task context 的 session 已丢失时，允许退回到同 context 的 `document_id` 做 share token 校验，避免历史任务轮询被缺失 session 卡死。
3. 前端 API client 会解析 FastAPI JSON `detail`，错误消息不再展示整段 JSON。
4. 前端“继续解析”遇到缺失 session 时清空 stale session/cache，回到上传/历史解析入口，并提示重新选择会话或重新发起结构解析。

二次分析：

1. 用户给出的 session `64439ad0-8b6f-4b9b-849b-a112a07b74b8` 本地文件存在，且 document token 匹配，说明报错更可能来自旧缓存 session 或历史 task 轮询。
2. 这个修复不自动创建新 session；继续解析必须基于真实存在的 session。这样可以避免误把已过期状态继续写入新目录。
3. 后续仍建议补“历史 task 指向缺失 session”的 UI 标识，以及 document 级“重新解析”入口文案。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest backend/test/test_parse_progress_contract.py backend/test/test_task_timeline_contract.py
node frontend/test/workflow-ui-smoke.mjs
npm run build --prefix frontend
backend/scripts/setup_backend.sh --check
```

结果：9 项后端 parse/task 测试通过；16 项前端 workflow smoke 通过；前端生产构建通过；后端部署脚本 check-only 通过。

### 2026-05-06 结构页按钮简化结果

本轮按结构解析页按钮简化方案调整前端。

已完成：

1. 页头主流程只保留 `接受全部并提交确认` 和 `应用确认结果`。
2. 删除独立 `接受全部可确认项` 按钮；提交动作继续调用 `confirmStructure(allConfirmableItems)`，由现有逻辑批量接受并提交。
3. `刷新解析`、`继续解析` 移入当前状态卡，作为解析维护动作。
4. `退修项转标记` 移入结构详情卡的退修治理区，不再和主流程按钮并列。
5. 移除前端不再使用的 `acceptAllStructureReviewItems` 暴露和 `onAcceptAll` 传参。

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

二次分析：本轮只调整结构页交互层，不改 FastAPI 结构确认、应用确认和退修转标记接口。确认与应用仍是两个后端门禁动作；前端只是把“接受全部”和“提交确认”合并为一个可理解的主操作。

### 2026-05-07 worker 异步调度通信方案记录

为避免 FastAPI `--reload` 热重启中断长任务，后续应新增独立 worker 模式。Web 与 worker 不直接共享线程或进程内对象，而是通过“任务记录 + 队列 + 共享 artifacts”通信。

方案要点：

1. FastAPI 只负责鉴权、创建或复用 task、写入 `queued` 状态，并把 `task_id` 投递到队列。
2. worker 独立进程消费 `task_id`，读取 task/session/document，获取 session/document lock，执行 `paper-formater`，并持续写入 progress、heartbeat、result 和 session 状态。
3. 前端仍只访问 FastAPI，通过 `GET /api/tasks/{task_id}` 和 session task timeline 查询状态；不直接访问 worker。
4. 本地开发保留两个进程：`uvicorn app.main:app --reload --port 8000` 和 `python -m app.worker`。Web 热重启不影响 worker。
5. 第一阶段可沿用文件型 task/session/artifacts，加一个 worker 轮询/claim 机制；中期迁移到 Redis/RQ 或 Celery + SQLite/PostgreSQL。
6. 任务通信接口应收敛为 `submit_task`、`claim_task`、`heartbeat_task`、`update_task_progress`、`complete_task`、`fail_task`、`requeue_interrupted_tasks`。
7. 任务可靠性依赖 `idempotency_key`、worker heartbeat、lock lease/TTL 和 checkpoint/resume；线程内 timeout 与 lockfile 只作为本地开发兜底。

下一步实现顺序：先抽象 task backend 为 `inline/thread/worker` 三种模式，再实现文件型 worker claim + heartbeat，最后引入 Redis/DB 队列与锁租约。

### 2026-05-07 后端阶段级进度恢复计划

本轮优先补齐任务内部阶段事实的持久化：后端 task 记录将保留 `progress_events` 事件列表，解决刷新、分享链接恢复或历史任务查看时只能看到最后一个 `progress.phase` 的问题。

范围边界：

1. 源头仍是 `paper-formater` 的 `progress_callback` 阶段事实。
2. FastAPI 只负责持久化、鉴权和查询透传，不解释解析或规则语义。
3. React/Vite 本轮不改 UI；后续全局任务看板可直接读取阶段事件绘制任务内甘特图。
4. 验证重点放在后端 timeline、单 task 查询和超时恢复契约。

### 2026-05-07 后端阶段级进度恢复结果

本轮完成 `progress_events` 后端契约：

1. 新建任务、进度回调和任务超时都会持久化阶段事件。
2. session task timeline 默认返回阶段事件，但继续隐藏大体积 `result`。
3. `include_result=true` 与单 task 查询保留同一阶段事件列表，支持历史报告和分享链接恢复。
4. 去重返回的 active task payload 同步包含 `progress_events`，避免继续解析时前端只能看到最后阶段。

验证结果：

```bash
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest backend/test/test_task_timeline_contract.py backend/test/test_parse_progress_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
npm run smoke:workflow --prefix frontend
npm run smoke:mobile-layout --prefix frontend
npm run build --prefix frontend
backend/scripts/setup_backend.sh --check
```

结果：10 项聚焦后端 task/parse 契约测试通过；17 项后端全量测试通过；前端 workflow smoke 9 项、移动布局 smoke 5 项和 React/Vite build 通过；后端部署脚本 check-only 通过，engine contract ok。

二次分析：这一步为顶部任务看板的“任务内阶段甘特图”提供后端事实源。Web 仍只透传和展示，解析结构、规则判定、修复方案和模板填充的业务语义继续留在 `paper-formater`。

### 2026-05-07 结构确认两步交互澄清结果

本轮修复结构解析页中“提交确认”和“应用确认”容易混淆的问题。

已完成：

1. 页头主按钮改为 `接受全部并生成确认记录` 与 `应用确认并进入规则检查`。
2. 提交确认后不再自动跳转到规则检查页，用户会留在结构解析页完成第二步应用。
3. 当确认记录已经 `ready` 但尚未应用时，提交按钮禁用，只保留应用动作，避免重复提交。
4. 任务状态文案同步区分“生成结构确认记录”和“应用确认到流程”。
5. workflow smoke 固定该交互边界，防止后续又把提交确认当作完成闭环。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run build

cd ..
backend/scripts/setup_backend.sh --check
```

结果：workflow smoke 16 项通过；React/Vite build 通过；后端部署脚本 check-only 通过。

二次分析：后端仍保留两个门禁接口，前端只把操作语义讲清楚。第一步生成可审计确认记录，第二步才把确认结果写入后续规则检查和生成下载可用的结构层。

### 2026-05-07 结构确认按钮短文案结果

本轮按用户反馈继续压缩结构解析页按钮文案：

1. 第一按钮从 `接受全部并生成确认记录` 改为 `确认无误`。
2. 第二按钮从 `应用确认并进入规则检查` 改为 `下一步`。
3. 底层行为不变：`确认无误` 仍生成结构确认记录，`下一步` 仍应用确认结果后进入规则检查。

### 2026-05-07 结构确认下一步门禁结果

本轮继续补齐“只有确认无误后才能下一步”的入口门禁：

1. 主流程导航在结构确认应用前禁用规则检查、修复处理和生成下载。
2. 如果缓存或历史状态恢复到后续主流程，但结构确认尚未应用，前端会自动退回结构解析页。
3. 规则运行、生成修复队列和生成论文的 action 增加结构确认应用检查，避免绕过页面按钮直接触发。
4. 规则页的生成待修复任务和进入生成按钮也依赖结构确认应用完成。

验证：workflow smoke 16 项通过；React/Vite build 通过；后端部署脚本 check-only 通过。

### 2026-05-07 两段式主流程改造计划

本轮按新的产品主线收束 Web 工作台：主流程只保留“论文检查”和“论文修复”。顶部任务甘特图/任务看板保持全局不变，作为解析、规则检查、内容修复、规则修复、格式修复、生成复查的执行状态层；看板下面才是当前报告、修复或下载内容。

新的检查流程：

```text
上传论文 -> 解析结构 -> 执行规则检查 -> 问题归类 -> 生成检查报告
```

结构确认不再作为用户主流程阻断步骤。报告页必须能展示结构证据与结构风险，并提供“复核结构并刷新报告”的回退闭环。

新的修复流程：

```text
内容修复确认 -> 自动规则修复 -> 自动格式修复 -> 生成稿复查 -> 预览下载
```

规则修复和格式修复都自动执行，但必须分开执行、分开记录、分开展示阶段结果。内容修复涉及语义改动，继续逐项用户确认。生成稿必须复跑解析和规则检查，并输出新旧问题对比：原问题已解决、未解决、新出现问题和内容修复保留情况。

执行优先级：

1. 更新 README，固定两段式主流程、报告入口和修复边界。
2. 前端主导航从多步骤收束为“论文检查 / 论文修复”，辅助工作区继续承载规则库、AI 审计、AI 修复和主动标记。
3. 上传页改为论文详情/历史报告入口；每个历史报告对应 `session_id`。
4. 报告页保持左论文、右问题列表布局，增加修复入口；结构 AI 复核和标记问题作为论文标题/内容块旁的上下文动作。
5. 修复页以内容修复为主，预览下载页展示未修复内容问题、未修复规则/格式问题、新出现问题和下载状态。
6. 补前端 smoke 固定两段式导航、历史报告、报告修复入口、全局任务看板和修复页边界。

### 2026-05-07 前端阶段级甘特图计划

本轮把顶部全局任务看板从任务级时间线推进到任务内阶段级甘特图。数据源只使用后端 task timeline 中已经持久化的 `progress_events`，前端负责展示阶段、耗时、provider、prompt 和对象计数，不根据阶段名推断论文是否合格。

范围边界：

1. `paper-formater` 仍只输出 `progress_callback` 阶段事实，不引入 Web 状态模型。
2. FastAPI 后端本轮不新增 API，只继续透传 `progress_events`。
3. React/Vite 在顶部任务看板展示选中任务的阶段条，帮助用户判断解析、规则检查、修复复查、生成复核是否卡在哪个阶段。
4. 对缺少多阶段事件的任务，前端只显示已有事件，不模拟阶段。
5. workflow smoke 固定 `progress_events` 消费边界和阶段事实展示。

### 2026-05-07 前端阶段级甘特图结果

本轮完成顶部任务看板的任务内阶段级甘特图：

1. `TaskRecord` 类型新增 `progress_events`，与后端 timeline 和单 task 查询返回一致。
2. `TaskStatusPanel` 在任务级甘特图下展示选中任务的阶段时间线，阶段起止来自相邻 `progress_events.at`，最后阶段以任务结束或当前时间为终点。
3. 阶段行展示阶段标签、起止时间、耗时，以及 provider、prompt、超时、内容块、结构项、章节和图表对象等事实。
4. 对只有一个事件或缺少细分事件的任务，只显示已存在事件，不补虚拟阶段。
5. 移动端保持横向滚动，避免阶段 facts 挤压全局任务看板。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：workflow smoke 9 项通过；移动布局 smoke 5 项通过；React/Vite build 通过；后端部署脚本 check-only 通过，engine contract ok。

二次分析：阶段级甘特图把后端已持久化的 `progress_events` 变成可恢复的可视状态，刷新和分享链接恢复后仍能看到任务卡在哪个阶段。业务结论仍来自结构确认、规则报告、修复复跑和生成稿对比，不由前端根据阶段名推断。

### 2026-05-07 长任务阶段事件源头计划

本轮继续补齐后端长任务的阶段事实源头，让顶部全局任务看板能展示规则检查、规则/格式修复、生成稿复查等任务内部阶段，而不是只看到任务开始和结束。

范围边界：

1. `paper-formater` 仍负责规则检查、修复 DSL、模板生成和生成稿复查语义。
2. FastAPI action 只在调用引擎前后写入 `progress_events`，记录正在读取规则、应用修复、生成 DOCX、验证输出、复查生成稿等阶段事实。
3. React/Vite 本轮不改 UI；已有阶段级甘特图会自动消费新增事件。
4. 验证重点放在 `apply-preview-and-rerun` 与 `generate/review` 任务的 timeline 恢复契约。

### 2026-05-07 长任务阶段事件源头结果

本轮完成后端长任务阶段事件源头：

1. 规则检查任务新增 `rules_prepare_inputs`、`rules_engine_running`、`rules_report_persisting`、`rules_report_ready`。
2. 修复并复跑任务新增应用修复、生成修复稿、验证修复稿、生成稿规则对比的 running/done 阶段。
3. 生成任务新增生成 DOCX 与提交生成稿复查任务的阶段事件。
4. 生成稿复查任务新增验证输出和规则对比阶段事件。
5. 后端契约测试固定这些事件通过 task timeline 和 `include_result=true` 可恢复。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest backend/test/test_repo_contract.py backend/test/test_task_timeline_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
cd frontend && npm run smoke:workflow && npm run smoke:mobile-layout && npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：10 项聚焦后端 timeline/repo 契约测试通过；18 项后端全量测试通过；前端 workflow smoke 9 项、移动布局 smoke 5 项和 React/Vite build 通过；后端部署脚本 check-only 通过，engine contract ok。

二次分析：这次补的是 FastAPI orchestration 边界的真实阶段事实，前端已有阶段级甘特图无需改动即可展示。业务判断仍来自 `paper-formater` 的规则报告、修复 DSL、模板生成和生成稿对比；Web 只记录并透传阶段。

### 2026-05-07 主动标记治理阶段事件计划

本轮继续补齐“用户主动标记问题 -> AI 规则候选 -> AI/规则修复候选 -> 候选治理”的任务内阶段事实。上一轮已经覆盖规则检查、修复复跑、模板生成和生成稿复查；主动标记治理链路仍只有任务开始和结束，刷新后难以判断卡在候选生成、草案导出、样本回放、patch 预览、审阅包、晋级计划、合并包还是验收门。

执行计划：

1. 在 `paper/backend/app/api/user_marks.py` 的每个治理 action 中写入 `progress_events`。
2. 阶段事件只记录 Web 编排事实：准备输入、调用引擎、保存 session、产物就绪；不解释候选规则、修复 DSL 或 AI 输出语义。
3. 补后端契约测试，固定 `create_user_mark` 与 `gate_user_mark_merge_acceptance` 等治理任务可通过 task timeline 恢复阶段事件。
4. 前端本轮不改 UI；顶部阶段级甘特图会直接消费新增事件。
5. 结果完成后同步 `paper-formater/readme.md`，说明引擎仍是主动标记候选治理的语义来源。

### 2026-05-07 主动标记治理阶段事件结果

已完成：

1. `create_user_mark` 写入候选输入准备、引擎候选生成、候选摘要返回、session 持久化和候选就绪事件。
2. `review_user_mark_candidate` 写入审核输入准备、引擎审核更新、审核摘要返回、session 持久化和审核就绪事件。
3. 草案导出、样本回放、patch 预览、审阅包、晋级计划、合并包和验收门都写入 running/done 阶段事件。
4. 阶段事件只携带状态、候选数量、草案数量和依赖产物是否存在，不携带本地 artifact 绝对路径。
5. `backend/test/test_user_mark_governance_contract.py` 固定主动标记治理任务的 `progress_events` 可从 task timeline 恢复。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_user_mark_governance_contract.py
```

结果：主动标记治理契约测试 1 项通过；`git diff --check` 通过。

二次分析：这次补的是治理工作流的可观测性，不改变候选规则、候选修复或验收门语义。前端已有阶段级甘特图会直接展示这些事件；如果后续真实 AI 规则生成耗时，需要继续在引擎 callback 或更细的后端 action 源头补 provider/prompt 事实。

### 2026-05-07 AI 修复建议阶段事件计划

本轮继续补顶部阶段甘特图的数据源。上一轮已经覆盖规则检查、修复复跑、生成、生成稿复查和用户主动标记治理；仍缺少 `fixes/ai-preview` 这类 AI 修复建议任务的 provider/prompt 边界。

执行计划：

1. 在后端 `preview_ai_suggestion_fixes` action 内拆出任务输入准备、AI 修复任务构造、provider 调用、建议结果、preview 和 session 持久化阶段。
2. 阶段事件只记录 provider 列表、prompt 类型、timeout、任务数量、建议数量和状态，不保存密钥、全文 prompt 或本地自由路径。
3. 新增后端契约测试，固定 `preview_ai_suggestion_fixes` 的 `progress_events` 可从 task timeline 恢复。
4. 不改 `paper-formater` AI 修复语义；FastAPI 仍只调用 `PaperFormatterService` 并保存引擎产物摘要。

### 2026-05-07 AI 修复建议阶段事件结果

已完成：

1. `preview_ai_suggestion_fixes` 写入输入准备、AI repair task 构造/复用、provider 调用、建议生成、preview 生成、session 持久化和 ready 阶段。
2. provider 阶段只记录 `use_ai`、`providers`、`prompt_type=ai_repair_suggestion` 和 `timeout`，不落密钥、完整 prompt 或响应正文。
3. 建议和 preview 阶段记录 `suggestion_count`、`preview_count`、`status_counts` 等轻量事实，供顶部阶段甘特图恢复。
4. `backend/test/test_task_timeline_contract.py` 新增 AI 修复建议 timeline 契约测试，固定 `progress_events` 与 `include_result=true` 恢复。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
```

结果：后端 task timeline 契约测试 7 项通过。

二次分析：这次补齐的是 AI 修复建议任务的可观测性。前端阶段甘特图可以判断耗时发生在 evidence/task、provider、preview 还是 session 保存阶段；是否采纳 AI 修复仍由人工确认和 `paper-formater` 修复 DSL/AI 审计闭环决定。

### 2026-05-07 AI 规则就绪审计阶段事件计划

本轮继续补“AI 规则生成/规则治理”相关的任务可观测性。当前 `/api/rules/ai-readiness` 会触发规则就绪审计并返回 task，但 task timeline 仍只有开始和结束，无法区分加载规则定义、审计 AI 规则契约、写入审计产物和审计完成。

执行计划：

1. 在 `paper/backend/app/api/rules.py` 为 `audit_ai_rule_readiness` 写入阶段级 `progress_events`。
2. 阶段事件只记录规则数量、执行引擎分布、AI 使用分布、就绪分布、issue/warning 分布和审计状态。
3. 不记录本地绝对 artifact 路径、密钥、完整规则定义或 AI prompt；该审计不调用 provider。
4. 新增后端 task timeline 契约测试，固定 `/api/rules/ai-readiness` 的阶段事件可恢复。
5. 完成后同步 `paper-formater/readme.md`，说明规则就绪语义继续由引擎契约维护，FastAPI 只记录审计阶段事实。

### 2026-05-07 AI 规则就绪审计阶段事件结果

已完成：

1. `/api/rules/ai-readiness` 现在写入输入准备、引擎审计运行、引擎审计完成、审计产物持久化和 ready 阶段事件。
2. 阶段事件携带 `rule_count`、`engine_counts`、`ai_usage_counts`、`readiness_counts`、`issue_counts`、`warning_counts` 和审计状态。
3. 审计产物阶段只记录 `has_audit` 与 `has_markdown`，不把本地 artifact 绝对路径写入 `progress_events`。
4. `backend/test/test_task_timeline_contract.py` 增加 AI 规则就绪审计 timeline 契约测试，固定 `/api/tasks/{task_id}` 可恢复这些阶段事实。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
```

结果：8 项 task timeline 契约测试通过。

二次分析：这次补的是全局规则库治理任务的可观测性，不是单篇论文规则检查，也不是 AI provider 调用。规则 AI 就绪语义仍由 `paper-formater` 的 `ai-rule-readiness-contract` 和写入式 audit 维护；Web 后端只把审计阶段和摘要事实持久化给任务看板。

### 2026-05-07 任务 heartbeat/lease 计划

本轮继续推进后端任务恢复模型。当前 task 已有 deadline timeout 和阶段级 `progress_events`，但还缺少 worker 存活事实；后续独立 worker 或多实例部署时，前端只能看到任务长期 running，无法区分正在执行、刚刷新阶段、还是 worker 进程已经失联。

执行计划：

1. 在 task `execution` 中记录 `worker_id`、`heartbeat_at`、`lease_seconds` 和 `lease_expires_at`。
2. `start_task()`、`update_task_progress()` 和显式 heartbeat 都刷新 lease，便于任务看板和恢复审计查看 worker 存活边界。
3. 本轮先不把 lease 过期自动改成失败，避免 AI/provider 阻塞调用在没有独立 worker 心跳线程前被误判；最终失败仍由现有 deadline timeout 负责。
4. 新增后端 timeline 契约测试，固定 task summary、单 task 查询和 `include_result=true` 都能恢复 heartbeat/lease 字段。
5. 不改 `paper-formater` 语义，不改前端 UI；前端已有任务看板会随 execution 字段自然获得这些事实。

### 2026-05-07 任务 heartbeat/lease 结果

已完成：

1. `TASK_HEARTBEAT_LEASE_SECONDS` 新增环境配置，默认 120 秒。
2. task `execution` 现在包含 `worker_id`、`heartbeat_at`、`lease_seconds` 和 `lease_expires_at`。
3. `create_task(status="running")`、`start_task()`、`update_task_progress()` 和新增 `heartbeat_task()` 都会刷新 heartbeat/lease。
4. task timeline、单 task 查询和 `include_result=true` 保持透传 `execution`，前端任务看板可恢复 worker 存活事实。
5. lease 本轮只作为观测与未来 worker 恢复依据，不替代已有 deadline timeout，不自动把阻塞中的任务判失败。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
PYTHONPYCACHEPREFIX=/tmp/paper-task-heartbeat-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/services/tasks.py backend/app/core/config.py
backend/scripts/setup_backend.sh --check
```

结果：task timeline 契约测试 8 项通过；后端全量测试 20 项通过；任务服务与配置语法检查通过；后端部署脚本 check-only 通过，engine contract ok。

二次分析：任务记录现在能回答“哪个 worker 最近什么时候还活着、lease 到何时失效”。下一步若要真正支持独立 worker 恢复，应在文件/队列型 backend 中实现 claim、周期 heartbeat、lease 过期重入队或标记 interrupted；Web 层仍只读取 task 状态，不直接管理 worker。

### 2026-05-07 任务 lease claim 与中断恢复计划

本轮继续完善 FastAPI 后端任务恢复控制面。上一轮已经持久化 `worker_id`、`heartbeat_at`、`lease_seconds` 和 `lease_expires_at`，但任务启动仍直接写 running，缺少可审计的 claim 边界；worker 失联后也只能等 deadline timeout，无法在任务看板中区分“执行超时”和“lease 过期、可由 worker 恢复”。

执行计划：

1. 在 `paper/backend/app/services/tasks.py` 增加 task lease claim 入口，只有 queued/interrupted 或 lease 已过期的 running task 可被 worker claim。
2. claim 成功后刷新 heartbeat/lease、写入 worker id，并追加 `task_claimed` 阶段事件。
3. 增加 lease 过期中断扫描：running task 超过 `lease_expires_at` 但尚未超过 deadline 时标记为 `interrupted`，追加 `task_lease_expired` 事件，保留 task result 为空，供后续 worker 重新 claim。
4. inline/thread 后端执行入口改为先 claim，再执行 action；deadline timeout 仍负责最终失败。
5. 新增后端契约测试，固定 claim、lease 过期 interrupted、重新 claim 和 timeline 恢复行为。

### 2026-05-07 任务 lease claim 与中断恢复结果

已完成：

1. `backend/app/services/tasks.py` 新增 `claim_task_lease()`，queued/interrupted task 可以被 worker claim，lease 已过期的 running task 会先进入 interrupted 再被重新 claim。
2. claim 成功写入 `task_claimed` 阶段事件，并刷新 `worker_id`、`heartbeat_at` 和 `lease_expires_at`。
3. 新增 `recover_task_execution_state()` 与 `interrupt_expired_task_leases()`，刷新 timeline 或显式扫描时可把 lease 过期但未 deadline timeout 的 running task 标记为 `interrupted`。
4. lease 过期写入 `TaskLeaseExpiredError` 与 `task_lease_expired` 阶段事件；deadline timeout 仍写入 failed，不被 lease 中断替代。
5. inline/thread backend 都改为先 claim 再执行 action，避免绕过 worker lease 事实。
6. `backend/test/test_task_timeline_contract.py` 增加 claim、lease interrupted、reclaim 和 timeline 恢复契约测试。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
```

结果：9 项 task timeline 契约测试通过。

二次分析：后端现在能区分三种状态：正常 running、deadline timeout failed、worker lease expired interrupted。当前仍没有外部 broker 或持久化 action registry，因此 interrupted task 的自动续跑能力还停留在控制面；后续若接独立 worker，需要把可序列化任务 payload 与 claim/reclaim 循环补齐。

### 2026-05-07 任务 dispatch payload 计划

本轮继续推进后端 worker 化的下一步。当前 task 已有 heartbeat/lease、claim/reclaim 和 interrupted 状态，但异步任务的执行输入仍只存在于当前进程的 Python callable 中；这意味着独立 worker 或 broker 只能看到 task id，无法从持久化记录恢复“应该执行哪个动作、针对哪个 session/document”。

执行计划：

1. 为 `submit_tracked_task` 创建可序列化的 dispatch 元数据，记录 schema、action、kind、context、payload 和 message id。
2. 在 `.data/task_messages/{task_id}.json` 写入 broker-ready 消息文件，先作为文件型 broker 边界，不引入 RabbitMQ。
3. claim、complete、fail 和 lease interrupted 时同步更新 dispatch/message 状态，便于任务看板和后续 worker 审计判断消息生命周期。
4. dispatch payload 只保存 session/document id、action 名称和轻量参数，不保存 share token、密钥、完整 prompt 或本地绝对 artifact 路径。
5. 新增后端契约测试，固定 task summary、单 task 查询、message 文件和 interrupted 恢复中的 dispatch 状态。

### 2026-05-07 任务 dispatch payload 结果

已完成：

1. `backend/app/core/config.py` 增加 `TASK_MESSAGES_DIR`，文件型 broker 消息默认写入 `.data/task_messages`。
2. `backend/app/storage/filesystem.py` 增加 `task_message_path()`，统一 task message 文件路径。
3. `backend/app/services/tasks.py` 为异步 task 增加 `dispatch` 元数据，schema 固定为 `paper_web_task_dispatch.v1`。
4. `submit_tracked_task` 默认使用 task context 生成脱敏 dispatch payload，也支持路由后续传入更窄的 action payload。
5. `claim_task_lease()`、`complete_task()`、`fail_task()`、deadline timeout 和 lease interrupted 会同步更新 task dispatch 与 message 文件状态。
6. dispatch 脱敏会过滤 `token`、`share_token`、`*_token`、`*_key`、`prompt`、`response`、`path`、`*_path` 和 `artifacts_dir`。
7. `backend/test/test_task_timeline_contract.py` 新增 dispatch message 契约，并扩展 lease interrupted 测试覆盖 message 状态。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
```

结果：10 项 task timeline 契约测试通过。

二次分析：本轮补齐的是 worker/broker 可读取的任务输入事实和消息生命周期，不等于已经实现跨进程自动执行。后续独立 worker 可以从 `.data/task_messages/{task_id}.json` 读取 action/context/payload 并走 claim/reclaim；真正执行仍需要引入 action registry 或 broker 消费循环。

### 2026-05-07 任务 action registry 计划

本轮继续推进后端 worker 化，但只补可序列化 action 的分发边界，不把具体论文解析、规则检查、修复或生成语义搬进 Web worker。当前 task message 已有 `action` 和脱敏 `payload`，缺少的问题是：后端无法判断某个 action 是否可执行，也没有从 `.data/task_messages/{task_id}.json` 解析并绑定到 handler 的统一入口。

执行计划：

1. 在 `backend/app/services/tasks.py` 增加 action handler registry，支持注册、查询和根据 dispatch message 解析 handler。
2. dispatch 元数据补充 `handler_status`，区分 `registered` 与 `unregistered`，让 worker 在 claim 前能判断是否可执行。
3. 保持 inline/thread 现有 callable 执行路径兼容；本轮不强制所有路由立刻迁移到 registry。
4. 新增后端契约测试，固定已注册 action 可解析、未注册 action 会被明确阻断、message/timeline 不泄露敏感字段。
5. 后续独立 worker 的文件消息 claim 循环应只调用 registry，不在 worker 里硬编码 route 或 engine 细节。

### 2026-05-07 任务 action registry 结果

已完成：

1. `backend/app/services/tasks.py` 新增 `TaskActionNotRegisteredError`、`register_task_action()`、`unregister_task_action()`、`registered_task_actions()`、`resolve_task_dispatch_handler()` 和 `execute_task_dispatch()`。
2. dispatch message 新增 `handler_status`，创建、claim、complete、fail 和 interrupted 状态更新时都会反映 action 当前是否已注册。
3. `execute_task_dispatch(task_id)` 可以读取 `.data/task_messages/{task_id}.json`，按 action registry 找到 handler，并把 dispatch 与 task id 传给 handler。
4. 未注册 action 会抛出明确的 `TaskActionNotRegisteredError`，不会按字符串动态 import 或执行任意 Python 名称。
5. `backend/test/test_task_timeline_contract.py` 增加 action registry 契约，覆盖注册、解析、执行、注销阻断和 token/prompt 脱敏。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
```

结果：11 项 task timeline 契约测试通过。

二次分析：本轮把文件型 task message 从“可读取的调度描述”推进到“可绑定 handler 的调度描述”。这仍不是完整独立 worker；现有业务路由仍通过 inline/thread callable 执行。下一步若继续 worker 化，应补文件消息扫描、claim/reclaim 循环和周期 heartbeat，再逐步把高价值长任务注册为可重放 action。

### 2026-05-07 文件 worker tick 计划

本轮继续推进后端 worker 化的最小可执行闭环。上一轮已经有 task message、lease claim 和 action registry，但缺少一个从 `.data/task_messages` 扫描消息、claim task、调用注册 handler 并回写完成/失败状态的 worker tick。

执行计划：

1. 在 `backend/app/services/tasks.py` 增加文件 worker tick，只处理 `queued` 与 `interrupted` message。
2. worker tick 先刷新过期 lease，再按 message/task 的 dispatch 状态 claim task。
3. claim 成功后通过 action registry 执行 handler，成功写 `completed`，失败写 `failed`，未注册 action 使用明确错误。
4. 保持 inline/thread callable 路径兼容；本轮只补文件型 worker 控制面，不把具体论文业务路由迁移进 worker。
5. 新增后端契约测试，固定扫描顺序、执行结果、失败状态、未注册 action 阻断和消息脱敏。

### 2026-05-07 文件 worker tick 结果

已完成：

1. `backend/app/services/tasks.py` 新增 `run_task_worker_once()`，按 `.data/task_messages/*.json` 扫描 `queued` 与 `interrupted` dispatch message。
2. worker tick 启动时先调用 lease 过期扫描，再对每条候选 message 调用 `claim_task_lease()`，不会绕过 worker lease。
3. claim 成功后通过 `execute_task_dispatch()` 调用已注册 action handler，成功后 `complete_task()` 写入 result 和 message `completed`。
4. handler 异常或未注册 action 会走 `fail_task()`，task/message 均落为 `failed`，错误类型保留为 `TaskActionNotRegisteredError` 等明确类型。
5. `backend/test/test_task_timeline_contract.py` 增加文件 worker tick 契约，覆盖注册 handler 成功执行、未注册 action 失败、worker id、message 生命周期和敏感字段脱敏。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
```

结果：13 项 task timeline 契约测试通过。

二次分析：后端现在具备文件型 worker 的单次可执行闭环：message -> claim -> registry handler -> complete/fail。它仍不是常驻 worker，也没有把解析、规则检查、修复复跑等业务 action 注册为可重放 handler；下一步应补 worker loop/heartbeat，再挑选长任务逐步迁移。

### 2026-05-07 文件 worker loop 计划

本轮继续完善 Web 后端 worker 控制面，把上一轮的单次 `run_task_worker_once()` 包装成可停止的循环能力，但仍不迁移具体论文解析、规则检查、修复复跑或生成复查业务 action。

执行计划：

1. 在 `paper/backend/app/services/tasks.py` 增加文件 worker loop，按固定间隔调用单次 worker tick。
2. loop 每轮记录 tick 汇总、空闲轮次、处理数量和失败数量，便于后续后台进程或 CLI 调用时观测。
3. 支持 `max_ticks`、`idle_sleep_seconds` 和 `stop_event`，测试与未来进程托管都能可控停止。
4. 保持所有执行仍通过 action registry，不根据 message 字符串动态导入业务代码。
5. 新增后端契约测试，固定多轮扫描、空闲停止、失败统计和 worker id 透传。

### 2026-05-07 文件 worker loop 结果

已完成：

1. `paper/backend/app/services/tasks.py` 新增 `run_task_worker_loop()`，循环复用 `run_task_worker_once()`。
2. loop 支持 `worker_id`、`limit_per_tick`、`idle_sleep_seconds`、`max_ticks`、`stop_event` 和 `keep_last_ticks`。
3. 为避免误启动无限循环，调用方必须提供 `max_ticks` 或 `stop_event`。
4. loop 返回 `tick_count`、`idle_ticks`、`processed_count`、`failed_count`、`skipped_count`、`interrupted_count`、`stop_reason` 和最近 tick 明细。
5. `backend/test/test_task_timeline_contract.py` 增加 worker loop 契约测试，覆盖多轮处理、空闲 tick、统计汇总和 worker id 透传。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
PYTHONPYCACHEPREFIX=/tmp/paper-worker-loop-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/services/tasks.py
backend/scripts/setup_backend.sh --check
```

结果：task timeline 契约测试 14 项通过；后端全量测试 26 项通过；`tasks.py` 语法检查通过；后端部署脚本 check-only 通过，engine contract ok。

二次分析：后端现在具备可停止的文件 worker 循环，但还没有独立进程入口、业务 action 注册表或长任务迁移。下一步应先补 worker 启动脚本或管理入口，再选择解析、规则检查、修复复跑和生成复查这些长任务逐步注册为可重放 handler。

### 2026-05-07 文件 worker 启动入口计划

本轮继续完善 Web 后端 worker 控制面。当前已有 dispatch message、action registry、单次 tick 和可停止 loop，但还没有一个可直接由部署脚本、进程管理器或开发者手动调用的启动入口。

执行计划：

1. 在 `paper/backend/scripts` 增加文件 worker 启动脚本，复用 `app.services.tasks.run_task_worker_loop()`。
2. 脚本支持单次扫描、有限 tick 和常驻模式；常驻模式必须能被 SIGINT/SIGTERM 停止。
3. 参数暴露 `worker_id`、每轮 limit、空闲 sleep、保留 tick 数和 JSON 输出，便于后续 systemd/supervisor 接入。
4. 本轮不迁移具体解析、规则检查、修复复跑或生成复查 action，仍只补 worker 管理入口。
5. 新增后端测试固定 CLI 参数到 loop 参数的映射，避免脚本绕开 action registry 或自己解释 task message。

### 2026-05-07 文件 worker 启动入口结果

已完成：

1. 新增 `backend/scripts/run_task_worker.py`，作为文件型 worker 的后端脚本入口。
2. 脚本默认执行一次 bounded tick；`--max-ticks` 可执行有限循环，`--forever` 会创建 stop event 并响应 SIGINT/SIGTERM。
3. 支持 `--worker-id`、`--limit`、`--idle-sleep`、`--keep-last-ticks` 和 `--json`，输出的是 `run_task_worker_loop()` 汇总。
4. 新增 `backend/test/test_task_worker_script.py`，固定默认单轮、常驻 stop event、参数映射和非法参数阻断。
5. 本轮没有迁移任何具体业务 action；脚本仍只通过既有 action registry 执行 dispatch handler。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_worker_script.py backend/test/test_task_timeline_contract.py
PYTHONPATH=backend conda run -n base python backend/scripts/run_task_worker.py --once --json
```

结果：worker 脚本测试与 task timeline 契约测试共 17 项通过；脚本单次运行成功，当前无待处理 message，返回 idle tick。

二次分析：后端现在具备可由命令行或进程管理器启动的文件 worker 入口。它仍是控制面能力，不代表解析、规则检查、修复复跑或生成复查已经可跨进程重放；下一步应先登记业务 action 的 payload 与幂等边界，再逐个迁移。

### 2026-05-07 AI 规则就绪审计 worker action 计划

本轮开始把具体业务任务迁移到文件 worker action registry，但先选择风险最小的全局只读任务：`audit_ai_rule_readiness`。该任务只审计规则库定义和 AI 判定门禁，不绑定单篇论文、不保存用户 token、不调用 AI provider，适合作为业务 action worker 化的第一条样板。

执行计划：

1. 将 `/api/rules/ai-readiness` 的审计逻辑抽成可复用 handler，并注册到 task action registry。
2. endpoint 仍保持现有同步/线程执行兼容，但 dispatch action 必须显式使用 `audit_ai_rule_readiness`。
3. 文件 worker 可从 `.data/task_messages/{task_id}.json` claim 该 action，执行同一套进度事件和审计结果写回。
4. dispatch payload 只保留 `scope`、`artifact` 等轻量事实，不保存本地路径、密钥、prompt 或 provider 响应。
5. 在 `backend/test` 增加契约，固定 registered handler、worker 执行、progress events 和敏感字段脱敏。

### 2026-05-07 AI 规则就绪审计 worker action 结果

已完成：

1. `backend/app/api/rules.py` 新增 `AUDIT_AI_RULE_READINESS_ACTION` 与共享 handler，API 和文件 worker 共用同一套审计逻辑。
2. 模块加载时通过 `register_task_action()` 注册 `audit_ai_rule_readiness`，worker 不需要按字符串动态导入业务代码。
3. `/api/rules/ai-readiness` 创建 task 时写入显式 dispatch，`handler_status=registered`，payload 仅包含 `scope=global` 和 `artifact=format-rule-definition`。
4. 文件 worker 执行该 action 时继续写入 `ai_rule_readiness_inputs_ready`、`ai_rule_readiness_engine_running`、`ai_rule_readiness_engine_done`、`ai_rule_readiness_audit_persisted` 和 `ai_rule_readiness_ready`。
5. `backend/test/test_task_timeline_contract.py` 增加 worker action 契约，覆盖注册状态、文件 worker 执行、result 恢复、阶段事件和敏感字段脱敏。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
```

结果：task timeline 契约测试 15 项通过。

二次分析：这是第一条真实业务 action 的 worker 化样板，但仍保持低风险：它是全局规则库审计，不触碰 session 写回、DOCX 产物或用户确认状态。后续迁移解析、规则检查、修复复跑和生成复查前，需要逐一补清楚 payload、幂等写回和失败恢复边界。

### 2026-05-07 worker action smoke 计划

本轮继续推进后端 worker 化，但先补真实文件消息执行路径的 smoke，而不是直接迁移 `run_rules`。当前 `audit_ai_rule_readiness` 已是第一条可重放业务 action，需要一个开发/CI 可执行脚本证明：不经过 API 路由，也能创建 broker message、由文件 worker claim、执行注册 handler、写回 result，并保持 dispatch 脱敏。

执行计划：

1. 在 `paper/backend/scripts` 新增 worker action smoke，默认创建 `audit_ai_rule_readiness` queued task。
2. smoke 直接调用文件 worker 单次 tick，校验 task completed、message completed、worker id、阶段事件和审计摘要。
3. 校验 dispatch/message 中不包含 token、prompt、密钥或本地 artifact 路径。
4. 在 `paper/backend/test` 增加脚本级测试，使用 mock 引擎结果固定 smoke 断言边界。
5. 本轮仍不迁移 `run_rules`，避免在 session 幂等写回和失败恢复边界未补齐前扩大风险。

### 2026-05-07 worker action smoke 结果

已完成：

1. 新增 `backend/scripts/smoke_task_worker_action.py`，默认创建 `audit_ai_rule_readiness` queued task，并写入显式 dispatch message。
2. smoke 通过 `run_task_worker_once()` 执行真实文件 worker 路径，覆盖 message -> claim -> action registry handler -> completed task/message。
3. smoke 校验 `task_claimed`、`ai_rule_readiness_inputs_ready`、`ai_rule_readiness_engine_running`、`ai_rule_readiness_engine_done`、`ai_rule_readiness_audit_persisted` 和 `ai_rule_readiness_ready` 阶段事件。
4. smoke 校验 result 可恢复、worker id 落盘、message `handler_status=registered`、dispatch 不包含 token、prompt、密钥或本地 artifact 路径。
5. 新增 `backend/test/test_task_worker_action_smoke.py`，用 mock 引擎结果固定脚本级断言和清理行为。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_worker_action_smoke.py backend/test/test_task_worker_script.py backend/test/test_task_timeline_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-worker-action-smoke-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/scripts/smoke_task_worker_action.py backend/test/test_task_worker_action_smoke.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_task_worker_action.py --json
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
```

结果：worker action smoke 真实执行通过，规则数 `102`，审计结果 `ready_with_warnings`；新增脚本测试和 worker 聚焦测试 19 项通过；后端全量测试 31 项通过。

二次分析：这次补的是 worker 化样板的真实文件路径验证，仍没有把 `run_rules`、解析、修复复跑或生成复查迁移到 worker。下一步迁移 session 任务前，应先定义可序列化 payload、幂等写回、token 边界和失败恢复策略。

### 2026-05-07 规则检查 worker action 计划

本轮继续推进后端 worker 化，选择第一条绑定 session 的长任务：`run_rules`。目标不是改变规则判定，而是让规则检查具备可由文件 worker claim/replay 的 dispatch 边界。

执行计划：

1. 将 `/api/sessions/{session_id}/rules/run` 的规则检查逻辑抽成共享 handler，API 与文件 worker 共用同一套 session 写回和 progress events。
2. dispatch payload 只保存 `session_id` 和轻量 flags，不保存 share token、prompt、密钥、artifact 绝对路径或 provider 响应。
3. session 写回必须在后端 task lock 内完成，失败时把 session 标记为 `rules_failed`，成功时保存 `session.rules` 和规则状态。
4. API 入口继续执行 token 校验；worker 重放不携带 token，只根据已授权 API 创建的 session task 执行。
5. 在 `paper/backend/test` 增加 worker action 契约，覆盖注册状态、文件 worker 执行、幂等写回、token 脱敏和失败恢复。

### 2026-05-07 规则检查 worker action 结果

已完成：

1. `backend/app/api/rules.py` 新增 `RUN_RULES_ACTION`，并注册 `handle_run_rules_dispatch()` 到 action registry。
2. `/api/sessions/{session_id}/rules/run` 与文件 worker 共用 `_run_rules_for_session(session_id, task_id)`，阶段事件保持为 `rules_prepare_inputs -> rules_engine_running -> rules_report_persisting -> rules_report_ready`。
3. API 创建 task 时写入显式 dispatch payload：仅 `session_id`，不保存 token、prompt、密钥或 artifact 路径。
4. 规则检查写回被 `session_task_lock(session_id, "rules-runtime")` 包住；成功保存 `session.rules` 和规则状态，异常时保存 `rules_failed`。
5. `backend/test/test_task_timeline_contract.py` 增加成功与失败两条 worker action 契约，覆盖 worker id、session 写回、result 恢复、阶段事件和脱敏。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
```

结果：task timeline 契约测试 17 项通过；后端全量测试 33 项通过。

二次分析：`run_rules` 现在是第一条可由文件 worker 重放且会写 session 的业务 action。token 边界仍在 API 入口和任务查询端点，worker message 只承载 session id；下一步迁移解析、修复复跑或生成复查时，应沿用同样的共享 handler、session lock 和脱敏 dispatch 结构。

### 2026-05-07 解析 worker action 计划

本轮继续沿着 Web 后端 worker 化推进，选择上传后的第一条重任务：`parse_document`。目标不是改变论文结构解析语义，而是让初次解析和超时恢复都能通过同一个注册 action 被文件 worker 重放。

执行计划：

1. 将初次解析和 `/parse/resume` 的执行体抽到共享后端服务函数，API 只负责鉴权、创建 session 和提交 task。
2. 注册 `parse_document` action，worker dispatch payload 仅保存 `session_id` 与轻量 resume 标记，不保存 token、prompt、密钥、DOCX 路径或 artifacts 路径。
3. 共享 handler 在 `parse-runtime` session lock 内读取已授权 session/document 记录、写入 `parse_running`、保存结构解析结果，并在异常时标记 `parse_timeout` 或 `parse_failed`。
4. 保留已有结构解析进度事实，包括 named phases、AI provider/prompt/timeout 和对象计数。
5. 增加后端契约测试，覆盖文件 worker 执行、session 写回、result 恢复、阶段事件和 dispatch 脱敏。

### 2026-05-07 解析 worker action 结果

已完成：

1. 新增 `backend/app/services/parse_tasks.py`，集中承载 `parse_document` 共享执行体和 worker dispatch handler。
2. 初次解析 `/api/documents/{document_id}/parse` 和恢复解析 `/api/sessions/{session_id}/parse/resume` 现在复用 `run_parse_for_session()`。
3. `parse_document` 已注册为文件 worker action；dispatch payload 只保存 `session_id` 和可选 `resume` 标记。
4. 解析执行在 `parse-runtime` session lock 内运行，成功写回 `session.parse`，失败写回 `parse_timeout` 或 `parse_failed`。
5. 结构解析进度事件继续保留 `parse_running`、AI provider/prompt/timeout 和对象计数事实。
6. `backend/test/test_parse_progress_contract.py` 新增 worker action 契约，覆盖 worker id、session 写回、result 恢复、阶段事件和脱敏。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-parse-worker-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/services/parse_tasks.py backend/app/api/documents.py backend/app/api/sessions.py backend/test/test_parse_progress_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：解析聚焦测试 6 项通过；后端全量测试 34 项通过；语法检查通过；部署脚本 check-only 通过，engine contract ok。

二次分析：解析、规则检查和 AI 规则就绪审计现在都具备文件 worker action 路径。当前仍未迁移修复复跑和生成复查；下一步应继续复用共享 handler、session lock、脱敏 dispatch 和失败恢复结构。

### 2026-05-07 修复复跑 worker action 计划

本轮继续迁移会写 session 的长任务，选择 `apply_preview_fixes_and_rerun`。目标不是改变修复 DSL、模板生成或生成稿复查语义，而是让“应用修复 -> 生成 -> 验证 -> 规则对比”可以通过文件 worker 重放。

执行计划：

1. 将 endpoint 内部 action 抽成共享 handler，API 与 worker 共用同一套阶段事件和 session 写回。
2. API 入口继续负责 token 校验，并把本次复跑请求保存到 session；worker dispatch payload 仅保存 `session_id`。
3. handler 在 `fix-rerun-runtime` session lock 内读取 `artifacts_dir`、`fix_preview`、结构修正覆盖和复跑请求，不信任 dispatch 中的路径字段。
4. 成功时保存 `fix_dsl_application`、`fix_post_check_plan`、`generation`、`validation` 和 `generated_rule_comparison`；失败时保存 `fix_rerun_failed`。
5. 增加后端契约测试，覆盖 worker claim、result 恢复、post-check plan、阶段事件、dispatch 脱敏和失败恢复。

### 2026-05-07 修复复跑 worker action 结果

已完成：

1. `backend/app/api/fixes.py` 新增 `APPLY_PREVIEW_AND_RERUN_ACTION`，并注册 `handle_apply_preview_and_rerun_dispatch()`。
2. `/api/sessions/{session_id}/fixes/apply-preview-and-rerun` 现在只负责 token 校验、保存 `fix_rerun_request` 和提交 task。
3. API 与文件 worker 共用 `_apply_preview_fixes_and_rerun_for_session()`，复用原有 apply/generate/validate/compare 阶段事件。
4. worker dispatch payload 仅保存 `session_id`，不保存 share token、prompt、密钥或 artifact 路径。
5. 修复复跑执行在 `fix-rerun-runtime` session lock 内完成，成功写回 `fix_post_check_plan`、生成结果和生成稿规则对比，失败写回 `fix_rerun_failed`。
6. `backend/test/test_task_timeline_contract.py` 新增成功与失败两条 worker action 契约。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-fix-rerun-worker-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/api/fixes.py backend/test/test_task_timeline_contract.py
```

结果：task timeline 契约测试 19 项通过；语法检查通过。

二次分析：修复复跑现在和解析、规则检查一样具备文件 worker 重放路径。修复 DSL、模板生成、生成稿验证和规则对比语义仍由 `paper-formater` 执行；Web 后端只负责已授权 session 的任务编排、阶段事件、session 写回和失败恢复。

### 2026-05-07 生成与生成稿复查 worker action 计划

本轮继续迁移会写 session 的长任务，覆盖 `generate_document` 与 `review_generated_document`。目标不是改变模板填充、DOCX 校验或生成稿规则对比，而是让“生成论文 -> 生成稿复查”可以通过文件 worker 重放。

执行计划：

1. 为生成任务和生成稿复查任务注册显式 action，API 与 worker 共用后端执行函数。
2. API 入口继续负责 token 校验，并把本次生成选项保存到 session；worker dispatch payload 只保存 `session_id`。
3. 生成执行函数在 session lock 内读取 `artifacts_dir`、结构修正覆盖和已保存生成选项，不信任 dispatch 中的路径字段。
4. 生成成功后仍提交生成稿复查任务；复查任务也写入显式 dispatch，可被文件 worker 单独 claim/replay。
5. 后端测试覆盖 worker 文件 message 路径、生成/复查 session 写回、阶段事件、失败状态和 dispatch 脱敏。

### 2026-05-07 生成与生成稿复查 worker action 结果

已完成：

1. `backend/app/api/sessions.py` 新增 `GENERATE_DOCUMENT_ACTION` 与 `REVIEW_GENERATED_DOCUMENT_ACTION`，并注册到 task action registry。
2. `generate_document` endpoint 现在只负责 token 校验、保存 `generation_request` 和提交 task；API 与 worker 共用 `_generate_document_for_session()`。
3. 生成 worker dispatch payload 只保存 `session_id`，不保存 share token、template 路径、prompt、密钥或 artifact 路径。
4. 生成成功后仍提交独立 `review_generated_document` task，复查 task 也带显式 dispatch，可被 worker 单独重放。
5. `_review_generated_document_action()` 增加 `generated-review-runtime` session lock 和失败状态写回。
6. `backend/test/test_task_timeline_contract.py` 新增生成 worker 成功路径和复查 worker 失败路径契约。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-generate-worker-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/api/sessions.py backend/test/test_task_timeline_contract.py
```

结果：task timeline 契约测试 21 项通过；语法检查通过。

二次分析：解析、规则检查、修复复跑、生成和生成稿复查都已具备文件 worker action 路径。下一步如果继续 worker 化，应优先评估用户标记治理链路的各 action 是否也需要跨进程重放，而不是再增加前端推断。

### 2026-05-07 用户标记候选 worker action 计划

目标：把用户主动标记治理链路中最核心的“创建候选”和“审核候选”迁移成可由文件 worker 重放的 session 绑定 action，同时保持 AI/规则候选生成语义仍由 `paper-formater` 提供。

实施点：

1. 新增 `create_user_mark` 与 `review_user_mark_candidate` 显式 action，并注册到 task action registry。
2. API 入口继续负责 token 校验；创建候选时把用户标记请求保存到 session，审核候选时把候选类型、ID 和审核请求保存到 session。
3. worker dispatch payload 只保存 `session_id`，不保存 share token、prompt、密钥、artifact 路径或候选产物路径。
4. 共享执行函数在 session lock 内读取已保存请求，调用 `formatter_service.create_user_mark()` 或 `formatter_service.review_user_mark_candidate()`，并写回 `session.user_mark_candidates`。
5. 后端测试覆盖文件 worker claim、session 写回、阶段事件、result 恢复、失败恢复和 dispatch 脱敏。

### 2026-05-07 用户标记候选 worker action 结果

已完成：

1. `backend/app/api/user_marks.py` 新增 `CREATE_USER_MARK_ACTION` 与 `REVIEW_USER_MARK_CANDIDATE_ACTION`，并注册到 task action registry。
2. `/api/sessions/{session_id}/user-marks` 现在保存 `user_mark_create_request` 后提交显式 dispatch，API 与 worker 共用 `_run_create_user_mark_for_session()`。
3. `/api/sessions/{session_id}/user-marks/{candidate_type}/{candidate_id}/review` 现在保存 `user_mark_review_request` 后提交显式 dispatch，API 与 worker 共用 `_run_review_user_mark_candidate_for_session()`。
4. 两个 worker dispatch payload 都只保存 `session_id`，不保存 share token、prompt、密钥、artifact 路径或候选产物路径。
5. 创建候选和审核候选分别使用独立 session runtime lock；成功写回 `user_mark_candidates`，失败写回 `user_mark_candidate_failed` 或 `user_mark_review_failed`。
6. `backend/test/test_user_mark_governance_contract.py` 新增 worker action 成功和失败契约，并同步调整既有 HTTP 流程断言为 accepted task payload。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_user_mark_governance_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-user-mark-worker-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/api/user_marks.py backend/test/test_user_mark_governance_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
```

结果：用户标记治理聚焦测试 3 项通过；后端全量测试 40 项通过；语法检查通过。

二次分析：用户主动标记的候选创建和审核已经具备文件 worker 重放路径，和解析、规则检查、修复复跑、生成/复查保持同一控制面模型。后续可继续迁移草案导出、回放、patch 预览、审阅包、晋级计划、合并包和验收门，但这些 action 需要逐个保存请求快照，避免 worker message 携带路径。

### 2026-05-07 用户标记治理后半段 worker action 计划

本轮继续补齐用户主动标记治理链路，把草案导出、草案回放、patch 预览、审阅包、晋级计划、合并包和验收门迁移为可由文件 worker 重放的 action。目标不是改变 AI 生成规则/修复候选的语义，而是让治理产物链路也具备和解析、规则检查、修复复跑、生成一致的跨进程恢复边界。

实施点：

1. 为 7 个治理阶段注册显式 action，并把 endpoint 内部闭包抽成共享执行函数。
2. API 入口继续负责 token 校验，并把本次请求快照写入 session；worker dispatch payload 只保存 `session_id`。
3. 共享执行函数在 session lock 内读取请求快照和上游 session 结果，不信任 dispatch 中的路径字段。
4. 成功时写回对应 `user_mark_*` session 字段，失败时写入可恢复失败状态。
5. 后端测试覆盖文件 worker claim、阶段事件、session 写回、result 恢复和 dispatch 脱敏。

### 2026-05-07 用户标记治理后半段 worker action 结果

已完成：

1. `backend/app/api/user_marks.py` 新增 7 个治理阶段 action，并注册到 task action registry。
2. 草案导出、草案回放、patch 预览、审阅包、晋级计划、合并包和验收门 endpoint 现在只负责鉴权、保存请求快照和提交 task。
3. API 与文件 worker 共用后端执行函数；worker dispatch payload 只包含 `session_id`，不携带 token、prompt、密钥或候选产物路径。
4. 共享 handler 从 session 读取请求快照、上游治理产物和 `artifacts_dir`，在 session lock 内写回对应 `user_mark_*` 结果。
5. 前端用户标记治理按钮改为从完成后的 task result 读取 summary，适配默认 thread 后端和文件 worker 异步路径。
6. `backend/test/test_user_mark_governance_contract.py` 新增治理后半段 worker action 契约；`smoke_user_mark_governance.py` 同步从 task result 恢复阶段结果。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_user_mark_governance_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-user-mark-governance-worker-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/api/user_marks.py backend/test/test_user_mark_governance_contract.py backend/scripts/smoke_user_mark_governance.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
cd paper/frontend && npm run smoke:workflow
cd paper/frontend && npm run build
backend/scripts/setup_backend.sh --check
```

结果：用户标记治理聚焦测试 4 项通过；后端全量测试 41 项通过；前端 workflow smoke 9 项和 React/Vite build 通过；部署脚本 check-only 通过，engine contract ok。

二次分析：用户主动标记治理链路现在从候选创建、审核到草案/patch/晋级/合并/验收门都具备文件 worker 重放路径。规则候选与修复候选语义仍归 `paper-formater`，Web 后端只保留已授权 session 的编排、请求快照、阶段事件和失败恢复。

### 2026-05-07 文件 worker 后端 smoke 计划

本轮继续验证用户主动标记治理链路，但重点从“单个 action 可被文件 worker 重放”推进到“HTTP 入口可以选择文件 worker 后端并由 smoke 驱动 worker 消费任务”。当前 task 服务已经有 `task_messages`、worker claim 和 action registry，但 API 的 `PAPER_WEB_TASK_BACKEND` 还缺少只排队不内联执行的 file 模式，导致真实 HTTP smoke 不能覆盖跨进程执行路径。

实施点：

1. 新增 `PAPER_WEB_TASK_BACKEND=file`，API 提交 task 后只写 task/message，不在请求线程执行。
2. `smoke_user_mark_governance.py` 增加 file-worker 模式，轮询 task 时主动 tick 文件 worker 并从 `/api/tasks/{task_id}` 恢复 result。
3. smoke 覆盖上传、解析、规则报告、真实规则报告 issue、用户标记候选、审核、草案/patch/晋级/合并/验收门。
4. 后端测试固定 file backend 的 accepted payload、worker id、result 恢复和 dispatch 脱敏。
5. `paper-formater` 只同步 Web 控制面边界，不承接 worker backend 或 share token 语义。

### 2026-05-07 文件 worker 后端 smoke 结果

已完成：

1. `PAPER_WEB_TASK_BACKEND=file` 已可用，FastAPI 入口只创建 queued task 和 dispatch message。
2. 文件 worker 通过既有 `run_task_worker_once()` claim message 并执行已注册 action，完成后 task timeline 可恢复 result、worker id 和阶段事件。
3. `smoke_user_mark_governance.py` 支持 `--task-backend file`，真实串起上传、解析、规则报告、用户标记、候选审核、草案/patch/晋级/合并/验收门。
4. 后端契约测试固定 file backend 不携带 token、prompt、密钥或 artifact 路径。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py backend/test/test_user_mark_governance_contract.py
PYTHONPATH=backend PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_user_mark_governance.py --task-backend file --timeout 300 --poll 0.05
```

结果：聚焦后端测试 26 项通过；file backend 用户标记治理 smoke 通过。该 smoke 使用 `../paper-formater/广州科技职业技术大学.docx`，从真实 rule-report issue `cover_major_class.value.non_empty` 创建候选，最终 acceptance gate 为 `blocked`，原因是候选仍含未实现项且 next fix definition 未通过 DSL 校验。

二次分析：用户主动标记治理现在不仅有 action 级文件 worker 契约，也有真实 HTTP smoke 覆盖跨任务恢复路径。`blocked` 是当前样本的健康治理结果，说明 Web 没有把未验收候选静默写入正式规则库或修复库。

### 2026-05-07 完整流程 file backend smoke 计划

本轮继续验证文件 worker 后端，但从用户标记专项 smoke 扩展到完整论文处理主流程。目标是让上传、解析、规则检查、修复预览、生成/验证、预览和下载在 `PAPER_WEB_TASK_BACKEND=file` 下也能被真实 HTTP smoke 串起来。

实施点：

1. `smoke_full_workflow.py` 增加 `--task-backend file` 与 `--worker-id`，等待 task 时主动 tick 文件 worker。
2. 补齐 `validate_document` 的显式 worker action，避免完整流程中验证任务只能依赖 inline/thread 闭包执行。
3. file backend 下 smoke 校验完成 task 的 `execution.worker_id`，确保结果来自文件 worker claim/replay。
4. 保持 dispatch payload 脱敏边界：worker message 只保存已授权 session id，不保存 token、prompt、密钥或本地路径。
5. 增加后端测试覆盖 full workflow smoke 的 file backend 轮询与 worker id 校验。

### 2026-05-07 完整流程 file backend smoke 结果

已完成：

1. `validate_document` 注册为显式 worker action，API 与文件 worker 共用 session 写回函数。
2. `smoke_full_workflow.py` 支持 `--task-backend file` 与 `--worker-id`，等待 task 时主动调用文件 worker tick。
3. file backend 下完成的解析、规则检查、生成和验证 task 都校验 `execution.worker_id`。
4. 完整 smoke 在 file backend 下跑通上传、解析、规则检查、修复预览、生成、验证、在线预览和下载。
5. 规则检查页移除重复的三段处理台，页面主体收敛为标题动作区、折叠诊断、论文阅读区和问题列表，避免和顶部任务看板/报告 drilldown 重复。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_full_workflow_smoke_script.py backend/test/test_task_timeline_contract.py
PYTHONPATH=backend PAPER_WEB_AI_ENABLED=0 conda run -n base python backend/scripts/smoke_full_workflow.py --task-backend file --timeout 300 --poll 0.05
cd frontend && npm run smoke:workflow && npm run build
```

结果：后端聚焦测试 25 项通过；完整 file backend smoke 通过，样本结构项 `117`、章节 `2`、规则问题 `19`、生成 DOCX 可下载；前端 workflow smoke 9 项和 Vite build 通过。

二次分析：完整主流程现在不仅能 inline/thread 执行，也能通过文件 worker 的 queued message 路径恢复 task result。UI 收敛不改变后端接口，只减少规则页重复说明，把执行状态交给顶部任务看板，把问题阅读交给报告工作台。
### 2026-05-07 上传页处理台去冗余计划

本轮继续按“论文上传、论文检查、论文修复”三步主流程收敛前端。当前主导航已经改为三步，但上传页仍展示三段 `uploadWorkflowConsole`，与顶部任务看板、历史报告列表和 README 中“主流程页面顶部不再额外展示处理台”的边界重复。

执行计划：

1. 删除上传页三段状态处理台，仅保留上传动作、当前论文元信息和历史检查报告入口。
2. 把上传页的状态判断收敛到按钮可用性、空状态和历史报告列表，不再重复解释论文记录、解析流程和报告交接。
3. 更新前端 workflow smoke，固定上传页不再出现 `uploadWorkflowConsole`。
4. 同步更新 `paper/frontend/README.md` 与 `paper-formater/readme.md`，明确这是 Web 展示层去冗余，不改变解析、规则或模板语义。

### 2026-05-07 上传页处理台去冗余结果

已完成：

1. `frontend/src/pages/UploadPage.tsx` 删除三段 `uploadWorkflowConsole` 和 `buildUploadWorkflowSteps()`。
2. `frontend/src/styles.css` 删除上传处理台相关样式和移动端网格降级规则。
3. 上传页现在只保留上传控件、新建检查报告、论文/流程链接和历史检查报告列表。
4. `frontend/test/workflow-ui-smoke.mjs` 固定上传页不再出现处理台、三段状态卡或 `报告交接` 文案。
5. `frontend/README.md` 将业务指引从旧五步主流程同步为“论文上传、论文检查、论文修复”三步主流程。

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

二次分析：本轮只收敛 Web 展示层。上传页不再重复解释任务状态，异步状态继续由顶部任务看板承载；结构解析、规则判定、修复 DSL 和模板生成语义仍由 `paper-formater` 提供。

### 2026-05-07 修复页指标去冗余计划

本轮继续收敛三步主流程中的“论文修复”页。当前修复页顶部已经有 `repairProgress` 四格说明内容问题、可确认建议、已确认内容和生成复查，但其下方又紧接一组 `compactMetrics` 重复展示内容问题、可确认建议、未能修复和已确认内容；这会和顶部任务看板、后置复跑计划、内容修复列表形成重复状态面。

执行计划：

1. 修复页主工作区只保留一处内容修复状态摘要。
2. 删除主区重复 `compactMetrics`，将“未能修复”合并进 `repairProgress`，让后续的未能修复列表承担详细解释。
3. 保留折叠诊断区中的规则库、修复 DSL 和执行审计指标，因为这些属于辅助诊断，不是主流程状态重复。
4. 更新 `workflow-ui-smoke`，固定修复页不再出现主区重复指标块。
5. 变更只发生在 Web 展示层，不改后端 API、不改 `paper-formater` 解析、规则、修复 DSL 或模板生成语义。

### 2026-05-07 修复页指标去冗余结果

已完成：

1. `frontend/src/pages/FixesPage.tsx` 删除主修复区紧邻 `repairProgress` 的重复 `compactMetrics`。
2. `repairProgress` 四格调整为内容问题、可确认建议、未能修复、已确认内容。
3. 未能修复数量继续来自 `blockedRows.length || skippedCount`，详细原因仍在“未能修复的问题”列表中展示。
4. 修复库、修复 DSL、执行审计和生成复查详情仍保留在折叠诊断或下方结果区，没有挪到主流程状态区。
5. `frontend/test/workflow-ui-smoke.mjs` 固定修复页主区只保留 `repairProgress`，防止重复指标回归。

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

二次分析：本轮只收敛 Web 展示层。修复页主区现在把“要确认什么”放在最前面，把任务时间线交给顶部任务看板，把规则库和 DSL 细节放到折叠诊断，结构解析、规则判定、修复 DSL 和模板生成语义仍归 `paper-formater`。

### 2026-05-07 规则检查 worker lease 修复结果

用户反馈：结构解析后运行规则时报错 `task worker lease expired before completion; another worker may claim it`。定位为 Web task 控制面租约过短：file worker 默认 lease 为 120 秒，但规则检查可能运行超过 120 秒；任务 timeout 为 600 秒，导致任务还没到真正超时就被轮询恢复逻辑标记为 `interrupted`。

已完成：

1. `backend/app/services/tasks.py` 让任务 lease 至少覆盖 `timeout_seconds`，避免长规则检查被 120 秒默认 lease 提前打断。
2. `backend/test/test_task_timeline_contract.py` 增加长规则检查契约，固定 `timeout=600`、`lease=120` 时 claim 后实际 lease 至少为 600。
3. `backend/README.md` 记录定位、修复和验证结果。

验证：

```bash
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_task_timeline_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-task-lease-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/services/tasks.py backend/test/test_task_timeline_contract.py
backend/scripts/setup_backend.sh --check
```

结果：task timeline 契约测试 24 项通过；语法检查通过；后端部署脚本 check-only 通过，engine contract ok。

二次分析：这是 Web worker lease 策略问题，不是规则库或 `paper-formater` 规则引擎失败。真正超时仍由 `TASK_TIMEOUT_SECONDS` 控制。

### 2026-05-07 解析与规则检查任务编排结果

本轮按“解析任务”和“规则检查任务”分离的要求调整 Web 编排：解析和规则检查各自拥有 task timeout 配置；解析完成且结构产物落盘后，后端自动提交独立的规则检查 task；用户仍可手工发起规则检查。

并发保护：解析 runtime 与规则 runtime 共用 `parse-rules-runtime` session lock。手工运行规则时若解析仍 active，则不提交并发规则任务；恢复解析时若规则检查仍 active，则返回 409。这样可以避免同一 session 的 artifacts 工作目录被解析和规则检查同时写入。

验证：后端 parse/task timeline 契约测试通过，前端 workflow/mobile smoke 与 build 通过，`backend/scripts/setup_backend.sh --check` 通过。

### 2026-05-07 session 工作目录任务互斥结果

本轮把互斥范围从“解析/规则检查”扩展为 session 工作目录级别。`parse_document`、`run_rules`、`apply_preview_fixes_and_rerun`、`generate_document`、`review_generated_document`、`validate_document` 共享 `session-workspace-runtime` runtime lock，并在提交入口统一检查同一 session 下是否已有 active 工作目录任务。

结果：解析、规则检查、内容修复、论文生成这些会读写同一 artifacts 目录的任务不会并发执行。若用户手工触发另一个任务，后端返回当前 active task，并通过 `blocked_by` 告知被哪个任务阻塞。生成后的自动复查会在生成锁释放后再提交，避免自锁。

验证：后端 parse/task/repo 契约测试 37 项通过，后端 py_compile 通过，`backend/scripts/setup_backend.sh --check` 通过。

### 2026-05-07 规则增补流程准备

本轮先做分析和文档准备，不改 Web API。规则库补充入口仍是 `标记问题`，但后续必须把“用户描述的问题”拆成可审计候选，而不是直接写正式规则库。

Web 侧职责：

1. 标记问题时收集用户描述、期望、当前状态、论文定位、选中文本、规则报告 issue 和 AI 覆盖证据。
2. 调用 `paper-formater` 生成规则候选与修复候选。
3. 展示 AI 对规则类型的判定：格式规则、内容规则、AI 判定规则或仅人工审阅。
4. 展示修复策略判定：DSL 规则修复、AI 建议修复、模板生成修复或仅人工审阅。
5. 继续走候选草案、回放、patch 预览、审阅包、晋级计划、合并包和验收门，不在前端或 FastAPI 中直接修改正式规则库。

规则增补的核心边界：

1. 格式规则：可由结构化证据和确定性条件判断，通常可生成 DSL 规则修复或模板生成修复。
2. 内容规则：涉及语义完整性、事实表述、摘要/章节覆盖关系，必须保留 AI 建议与用户确认。
3. AI 判定规则：必须声明 AI 输入证据、输出 schema、provider 失败策略和人工复核门禁。

引擎侧流程已记录在 `paper-formater/readme.md` 的“规则增补流程分析与准备”章节。后续实现时，FastAPI 只保存 session/task 状态和调用引擎 service；React 只展示候选、证据和审批动作。

验证：

```bash
cd paper
backend/scripts/setup_backend.sh --check
```

### 2026-05-07 规则增补解析流程实施计划

本轮继续把规则增补从“文档方案”推进到可展示的候选闭环。前端、后端和 `paper-formater` 的职责保持分离：

1. `paper-formater`：解析用户标记，输出规则类型、判定理由、证据要求、检查方法提案、修复策略、风险和后置检查。
2. FastAPI 后端：继续只保存请求快照、task 进度、候选摘要和引擎产物路径；阶段事件补充 `rule_type` 与 `fix_strategy`，不在后端重写分类逻辑。
3. React/Vite 前端：在主动标记页展示“规则类型判定”和“修复策略判定”，让用户审核候选，而不是直接写正式规则库。
4. 治理流程：候选仍需通过现有审核、草案导出、样本回放、patch 预览、审阅包、晋级计划、合并包和验收门。

本轮验证重点是：候选 store 能恢复新增字段；后端 task timeline 能看到分类事实；前端 smoke 能防止候选页退回只展示旧 `candidate_kind/fix_kind`。

### 2026-05-07 规则增补解析流程实施结果

已完成：

1. `paper-formater` 用户标记解析输出规则类型、判定理由、证据要求、检查方法提案、修复策略、风险和后置检查。
2. 后端 `create_user_mark` task timeline 记录 `rule_type`、`fix_strategy` 和 `risk`，但 dispatch payload 仍只含 `session_id`。
3. 前端主动标记页的候选列表展示“规则类型判定”和“修复策略判定”，审核按钮仍只提交候选审核状态。
4. 候选治理后续步骤保持不变：审核、草案导出、回放、patch 预览、审阅包、晋级计划、合并包和验收门。

验证：

```bash
cd paper-formater && PYTHONPATH=src python3 -m unittest -v tests/test_user_mark_classification.py
cd paper && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_user_mark_governance_contract.py
cd paper/frontend && npm run smoke:workflow
```

结果：引擎分类测试 2 项通过；后端用户标记治理契约测试 4 项通过；前端 workflow smoke 9 项通过。

二次分析：这一步把“标记问题”变成可审阅的规则增补候选，不改变正式入库门禁。后续可以继续补真实 AI provider 的分类解释，但当前字段结构已经能支撑前端确认和后端恢复。

### 2026-05-07 规则增补包实施计划

本轮继续补规则增补流程的阅读和恢复体验。目标是用户提交标记后，前端看到一条完整“规则增补包”，后端能恢复增补包 summary，解析流程仍由 `paper-formater` 负责。

计划：

1. `paper-formater` 在候选 store 中增加 `supplement_packages`，组合用户标记、分类结果、规则候选、修复候选和下一步治理动作。
2. 后端 `user_mark_candidates.summary` 保存引擎返回的 `supplement_summary`，task 阶段事件记录 `supplement_package_count`。
3. 前端主动标记页增加“增补解析结果”区域，展示规则类型分布、修复策略分布、风险分布和最新增补包。
4. 不改变正式入库链路；审核、回放、patch、合并包和验收门继续沿用现有治理动作。

### 2026-05-07 规则增补包实施结果

已完成：

1. `paper-formater` 候选 store 生成 `supplement_packages` 和 `supplement_summary`。
2. 后端 task timeline 记录 `supplement_package_count`，session summary 保存引擎返回的增补统计。
3. 前端主动标记页新增“增补解析结果”，展示规则类型分布、修复策略分布、风险分布和最新增补包。
4. 增补包只读展示；候选审核和正式入库仍走既有治理流程。

验证：

```bash
cd paper-formater && PYTHONPATH=src python3 -m unittest -v tests/test_user_mark_classification.py
cd paper && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_user_mark_governance_contract.py
cd paper/frontend && npm run smoke:workflow && npm run build
```

结果：引擎增补包测试 2 项通过；后端用户标记治理契约测试 4 项通过；前端 workflow smoke 9 项和 Vite build 通过。

二次分析：现在“标记问题”入口的输出更接近产品工作台：先解释问题如何被解析，再展示候选规则/修复，最后进入治理链路。Web 仍不写正式规则库。

### 2026-05-07 规则详情编辑页实施计划

当前规则库页只展示前 80 条规则卡片摘要，用户需要查看 `selector`、`check_method.params`、`execution_policy` 等完整规则定义时只能回到 `paper-formater/docs/format-rule-definition.json`。本轮新增 Web 规则详情编辑能力，但继续保持功能与 Web 框架分离：

1. `paper-formater` 增加按 `rule_id` 读取完整规则、更新完整规则 JSON、更新后执行 `validate_format_rule_contract` 的引擎侧函数。
2. FastAPI 新增 `GET /api/rules/catalog/{rule_id}` 与 `PUT /api/rules/catalog/{rule_id}`，只做请求校验、调用引擎 service、返回验证结果；不在后端解释规则语义。
3. React/Vite 新增规则详情编辑页，从规则库卡片进入，展示完整 JSON 编辑器、保存按钮、契约验证结果和返回规则库入口。
4. 保存失败时不写入正式规则文件；保存成功后刷新规则库和引擎契约。
5. 测试分别放在 `paper-formater/tests`、`paper/backend/test`、`paper/frontend/test`。

### 2026-05-07 规则详情编辑页实施结果

已完成：

1. `paper-formater` 新增完整规则详情读取与单规则更新能力，更新前执行完整 `validate_format_rule_contract`，契约失败不写正式规则文件。
2. FastAPI 新增 `GET /api/rules/catalog/{rule_id}` 和 `PUT /api/rules/catalog/{rule_id}`，只做请求校验和引擎 service 调用。
3. 前端新增 `规则详情` 辅助页，规则库卡片可进入详情，详情页展示摘要、完整 JSON 编辑器、保存按钮和契约验证结果。
4. 保存成功后自动刷新规则库和引擎契约；保存失败时保留编辑内容并展示错误。
5. 新增 `paper-formater/tests/test_format_rule_detail_edit.py` 与 `paper/backend/test/test_rule_catalog_editor.py`，前端 smoke 固定详情页入口和边界。

验证：

```bash
cd paper-formater
PYTHONPATH=src python3 -m unittest -v tests/test_format_rule_detail_edit.py tests/test_format_rule_contract.py

cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_rule_catalog_editor.py
cd frontend && npm run smoke:workflow && npm run smoke:mobile-layout && npm run build
cd .. && backend/scripts/setup_backend.sh --check
```

结果：引擎规则详情测试和规则契约测试通过；后端规则编辑接口测试通过；前端 workflow smoke、移动端 smoke、Vite build 和后端部署脚本 check-only 均通过。

二次分析：现在规则库页用于浏览，规则详情页用于查看和提交单条规则修改。规则定义仍由 `paper-formater` 负责校验和写回，FastAPI 只是控制面，React 只做编辑和结果展示。

### 2026-05-07 规则管理主流程治理结果

已完成：

1. 规则库页补“新增规则”入口，用户用自然语言描述规则，并选择目标节点与分类。
2. 后端 `POST /api/rules/draft` 调用引擎生成可编辑规则 JSON 草案；草案带指引、默认契约字段和验证结果。
3. 后端 `POST /api/rules/catalog` 支持新增正式规则，写入前仍由 `paper-formater` 跑完整规则契约校验；失败不写文件。
4. 后端 `POST /api/sessions/{session_id}/rules/test` 支持在当前检查报告的解析数据上运行单条规则，不写规则库、不运行整套规则。
5. 规则详情页新增“测试规则”，展示测试状态、通过/失败/阻断数量和单规则报告 JSON。
6. 前端规则管理主流程现在是：规则库列表 -> 查看/编辑详情 -> 保存修改；或自然语言新增 -> 生成草案 -> 编辑详情 -> 保存新增 -> 当前检查报告测试规则。

验证：

```bash
cd paper-formater
PYTHONPATH=src python3 -m unittest -v tests/test_format_rule_detail_edit.py tests/test_format_rule_contract.py

cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_rule_catalog_editor.py
cd frontend && npm run smoke:workflow && npm run build
```

结果：引擎规则管理测试 8 项通过；后端规则管理接口测试 3 项通过；前端 workflow smoke 和 Vite build 通过。

二次分析：这轮把规则管理从“只读目录 + JSON 编辑”推进到可操作主流程。AI 辅助新增目前采用稳定的本地草案生成，不依赖外部 provider；规则是否可正式保存和能否在测试数据上运行，仍由引擎契约和单规则测试决定。

### 2026-05-07 规则管理 UI 主流程收敛结果

已完成：

1. 规则库页顶部新增四步主流程：搜索规则、编辑详情、新增草案、测试规则。
2. 规则列表新增搜索框，支持按 `rule_id`、节点、分类、描述、执行方式、AI 使用和就绪状态过滤。
3. 规则库诊断从默认展开的大块内容改为折叠区，避免压住规则列表和新增入口。
4. 规则详情页顺序调整为：规则摘要、规则 JSON、测试数据校验、契约校验结果。
5. `workflow-ui-smoke` 固定四步流程、搜索框、折叠诊断和详情页顺序。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：前端 workflow smoke、移动端 smoke、Vite build 和后端部署脚本 check-only 均通过。

二次分析：这轮不新增规则语义，只整理规则管理页面的信息架构。规则管理主路径更靠前，诊断和原始 JSON 留在辅助区，用户能更快完成“找规则/新增规则/编辑/测试”的闭环。

### 2026-05-07 规则编辑指引强化结果

已完成：

1. 新增规则面板补充“等级”选择，用户可在自然语言草案阶段明确 `required`、`recommended` 或 `warning`。
2. 规则详情页新增“编辑指引”，按定位目标、证据输入、检查方法、执行策略、契约校验和测试数据六项提示规则是否具备可编辑基础。
3. 指引只检查关键字段是否齐备，不解释规则语义；保存是否合法仍以后端和 `paper-formater` 规则契约校验为准。
4. 自然语言草案返回的 `guidance` 会在详情页展示，作为用户继续补全规则 JSON 的操作提示。
5. `workflow-ui-smoke` 固定等级选择、编辑指引、字段提示、契约校验和样式边界。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：前端 workflow smoke、移动端 smoke、Vite build 和后端部署脚本 check-only 均通过。

二次分析：这轮继续收敛规则管理主流程。用户现在能从“自然语言描述 -> 草案 -> 编辑指引 -> 保存校验 -> 测试数据运行”完成闭环；Web 仍只提供工作台和指引，不把规则定义能力搬进前端。

### 2026-05-07 规则测试样例集主流程结果

已完成：

1. 后端新增 `GET /api/rules/test-datasets`，从 `paper-formater` 获取固定规则测试样例集目录。
2. 后端新增 `POST /api/rules/test`，接收单条规则和 `dataset_id`，在固定样例集上运行规则，不依赖当前 session。
3. 规则详情页的测试区新增“测试数据来源”，支持在“固定样例集”和“当前检查报告”之间切换。
4. 固定样例集展示样例描述、内容块数量和章节数量，测试结果展示实际使用的数据来源。
5. 规则新增/修改主流程现在可以在没有上传论文的情况下先用固定样例验证规则是否能运行。

验证：

```bash
cd paper-formater
PYTHONPATH=src python3 -m unittest -v tests/test_format_rule_detail_edit.py tests/test_format_rule_contract.py

cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline PAPER_WEB_AI_ENABLED=0 conda run -n base python -m unittest -v backend/test/test_rule_catalog_editor.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
cd frontend && npm run smoke:workflow && npm run smoke:mobile-layout && npm run build
cd .. && backend/scripts/setup_backend.sh --check
```

结果：引擎规则测试 9 项通过；后端规则管理接口测试 3 项通过，全量后端测试 52 项通过；前端 workflow smoke、移动端 smoke、Vite build 和部署脚本 check-only 均通过。

二次分析：规则管理闭环更稳了。规则列表负责发现规则，详情页负责编辑和指引，新增入口负责生成草案，测试区负责用固定样例或当前论文验证运行结果；规则语义与测试执行仍由 `paper-formater` 承担。

### 2026-05-07 结构 AI 复核正文分段结果

针对真实链接中的 session `cf35843e-6759-457b-b82d-5c7e82ba7655`，`2.1.1 业务概述` 的单点 AI 复核没有发现正文内容问题。复盘结果是：Web 调用的结构复核任务只让引擎判断结构对象是否合理，证据包没有正文分段级发现，且长正文摘要会截断后半段。

已完成：

1. `paper-formater` 的单点结构复核证据包新增 `content_segments`，结构对象是 section/subsection 时会对正文内容分段。
2. AI 复核 prompt 要求逐段审查标题归属、相邻章节混入、跑题、语病、称谓错配和分段边界。
3. AI 复核结果 schema 新增 `content_segment_findings`，用于记录段落级问题。
4. 后端 session 持久化保持完整 suggestion，`content_segment_findings` 会随 `structure_ai_reviews` 保存。
5. 前端结构页新增“正文分段复核发现”，显式展示 AI 返回的段落级问题，不只展示原始 JSON。

验证：

```bash
cd paper-formater
PYTHONPATH=src python3 -m unittest -v tests/test_structure_single_review.py

cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
cd frontend && npm run smoke:workflow && npm run smoke:mobile-layout && npm run build
cd .. && backend/scripts/setup_backend.sh --check
```

结果：引擎单点结构复核测试 3 项通过；后端 parse/structure contract 测试 7 项通过；前端 workflow smoke、移动端 smoke、Vite build 和部署脚本 check-only 均通过。

二次分析：AI 复核思路应拆为两层：第一层确认结构边界和 owner；第二层对当前小节正文做 AI 分段与主题/语义审查。2.1.1 这种问题属于第二层，不能只靠结构标题匹配来判定。

### 2026-05-07 论文内容旁单条 AI 复核结果

已完成：

1. 论文内容阅读区的标题和正文块旁增加 AI 复核入口，正文块复用所属章节/小节作为复核对象。
2. 新增 `structureReview` 单条复核页，从论文内容旁进入，展示复核对象、AI 结果、正文分段发现和原始数据。
3. 单条复核页支持运行 AI 复核；结果仍调用既有 `POST /api/sessions/{session_id}/structure/ai-review`，不新增 Web 语义判断。
4. 用户可选择“采用AI结果”或“标记为需修改”；保存后写入本地结构确认 decision 并返回结构页。
5. 若 AI verdict 为 `keep_current`，采用结果保存为 `accepted`；其他 verdict 保存为 `needs_revision`，后续仍需提交结构确认并复跑规则。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：前端 workflow smoke、移动端 smoke、Vite build 和部署脚本 check-only 均通过。

二次分析：复核入口现在贴近用户看到的问题位置。像 `2.1.1` 正文切割或正文内容异常，用户不需要先去结构树里找节点，而是在论文内容旁进入单条复核，确认后回到结构页统一提交。

### 2026-05-07 正文列表块旁 AI 复核入口结果

用户指出论文内容中 `#137 · subsection_heading 2.1.1业务概述` 下方的 `#138 · subsection_body` 也应有 `AI复核` 按钮。复盘发现该块虽然是 `subsection_body`，但由于正文包含 `（一）/（1）` 多行列表，前端先走列表渲染分支；列表分支此前只显示 block meta，没有挂正文复核按钮。

已完成：

1. `PaperMarkdownPreview` 的 `paperListBlock` 分支接入与普通正文段落相同的 `nodeReviewItem`。
2. 当列表块角色仍属于 `section_body/subsection_body/body_list_group/body` 等正文对象时，meta 行显示 `AI复核`。
3. 点击列表块旁按钮仍进入单条结构复核页，复用所属章节/小节的 `chapter_map` 复核对象，不在前端新增语义判断。
4. `workflow-ui-smoke` 固定列表块也包含正文旁复核入口，避免后续回退。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：前端 workflow smoke、移动端布局 smoke、Vite build 和后端部署脚本 check-only 均通过。

二次分析：正文复核入口必须跟随“用户看到的内容块”，而不是只跟随普通段落渲染分支。旧 session 中 `#138 · subsection_body` 因为包含多行列表被渲染为列表块，所以需要在列表块 meta 上同样暴露 `AI复核`。

### 2026-05-07 报告页章节标题 AI 复核入口结果

用户询问报告页面的论文内容中，章节标题是否能加 `AI复核` 按钮。复盘发现论文内容组件本身已经支持标题旁按钮，但报告页只传了顶部“AI复核结构”入口，没有把单条复核回调传给 `PaperMarkdownPreview`。

已完成：

1. `RuleReportDrilldown` 接收 `onAiReview`、`aiReviews` 和 `loadingActions`，并传给报告页左侧论文内容组件。
2. `RulesPage` 将单条复核入口透传到报告 drilldown。
3. `App` 在报告页传入 `workflow.openStructureReviewItem`，报告页章节标题旁点击 `AI复核` 可直接进入单条复核页。
4. 复核结果状态复用 `session.structure_ai_reviews`，已复核的标题按钮会显示既有状态。
5. `workflow-ui-smoke` 固定报告页论文内容也接入单条 AI 复核入口。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：前端 workflow smoke、移动端布局 smoke、Vite build 和后端部署脚本 check-only 均通过。

二次分析：报告页左侧论文内容和结构页应使用同一套单条复核入口。顶部“AI复核结构”适合回到结构页总览，但用户看到某个章节标题时，应能直接从标题旁进入单条复核。

### 2026-05-07 AI 单条复核弹窗化结果

用户反馈 AI 复核页面信息杂乱，建议点击 `AI复核` 后用单独弹窗页面承载。复盘真实 session `cf35843e-6759-457b-b82d-5c7e82ba7655` 的 `2.1.1` 复核结果，页面同时展示对象详情、状态、AI 结论、15 个分段空发现、用户确认和原始数据，主次不清。

已完成：

1. `StructureReviewPage` 改为弹窗式工作台：灰色遮罩、居中复核窗口、顶部对象标题和主动作、底部确认动作。
2. 左侧只保留对象类型、块号、AI 状态、用户确认四个关键状态。
3. 主区域突出 AI 建议、置信度、Provider 和建议说明。
4. `content_segment_findings` 只展开有 `issue/reason/description/evidence_text/suggested_action` 的可处理发现；只有 `segment_id` 的空分段不再逐条刷屏。
5. 原始 JSON、分段总数和保存说明折叠到“高级信息”。
6. 移动端弹窗自动降为单列布局。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：前端 workflow smoke、移动端布局 smoke、Vite build 和后端部署脚本 check-only 均通过。

二次分析：单条复核页的核心任务是“看 AI 建议并确认是否采用”。对象路径、原始 JSON、逐段原始数据应作为辅助信息折叠；空分段不能占据主要阅读区，否则用户会误以为每段都有问题。

### 2026-05-07 报告页问题列表收起结果

用户要求报告页问题列表支持向右收起，便于查看论文内容。当前报告页左侧论文、右侧问题列表并排显示，右侧 sticky 面板会长期占用 320-420px 宽度，阅读论文正文时空间不足。

已完成：

1. `RuleReportDrilldown` 新增 `issuePaneCollapsed` 状态。
2. 问题列表标题栏新增“收起”按钮。
3. 收起后 `ruleReportLayout` 切换为单列，论文内容占满主区域。
4. 收起状态下显示 `展开问题列表` 小按钮，可恢复右侧问题面板。
5. `workflow-ui-smoke` 固定收起状态、恢复按钮和样式契约。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：前端 workflow smoke、移动端布局 smoke、Vite build 和后端部署脚本 check-only 均通过。

二次分析：报告 drilldown 的主阅读对象是论文内容，问题列表应能临时退到一边。折叠后保留恢复按钮，比切换页面或隐藏入口更适合边读边查。

### 2026-05-07 结构 AI 复核 unsupported target 兜底结果

用户反馈 `POST /api/sessions/{session_id}/structure/ai-review` 对 `front_matter` 返回 500。复盘后确认引擎当前只支持 `section/subsection/table/figure/image` 单条复核，`front_matter` 属于前置区分组，不应由前端展示局部 AI 复核按钮。

已完成：

1. 前端统一通过 `canAiReviewStructureNode()` 判断章节树节点是否可复核。
2. 论文预览区和结构树只对二级/三级正文结构节点展示 `AI复核`，不再对 `front_matter/chapter/back_matter` 发起无效请求。
3. 后端将引擎抛出的 unsupported target `ValueError` 转为 400，避免 ASGI 500。
4. 后端测试覆盖 unsupported target 不改变 session 复核状态；前端 smoke 固定按钮展示边界。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
cd frontend && npm run smoke:workflow && npm run smoke:mobile-layout && npm run build
cd .. && backend/scripts/setup_backend.sh --check
```

二次分析：局部 AI 复核入口必须跟引擎支持的对象类型保持一致。前端负责隐藏不支持的入口，后端负责把绕过前端的无效请求转成可读的 400。

### 2026-05-07 结构 AI 复核调用层拦截结果

用户再次看到 `unsupported single structure review target_type: front_matter`，说明旧页面状态或弹窗对象仍可能绕过按钮层，直接调用 `openStructureReviewItem()` 或 `reviewStructureItem()`。

已完成：

1. 前端新增 `canAiReviewStructureTargetType()` 和 `canAiReviewStructureItem()`，把可复核目标统一限制为 `section/subsection/table/figure/image`。
2. `openStructureReviewItem()` 与 `reviewStructureItem()` 增加硬拦截，不支持的对象只显示前端错误提示，不再发送 `/structure/ai-review` 请求。
3. 单条复核弹窗识别不支持对象，禁用“运行AI复核”并提示从正文标题、表格或图片旁进入。
4. `workflow-ui-smoke` 固定按钮层、调用层和弹窗层三道边界。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && backend/scripts/setup_backend.sh --check
```

二次分析：只隐藏按钮不够，单页应用可能保留旧选中对象。AI 复核必须在“展示入口、打开入口、执行请求”三层都校验目标类型。

### 2026-05-07 修复队列缺失空态结果

用户访问 `GET /api/sessions/{session_id}/fixes` 时返回 `{"detail":"artifact not found: approved-content-fixes.json"}`。复盘发现该接口默认读取 `approved-content-fixes.json`，但该文件只有生成修复队列后才会存在；早期 session 或尚未生成修复建议的 session 不应报 404。

已完成：

1. `GET /api/sessions/{session_id}/fixes` 在审批队列文件不存在时返回稳定空队列。
2. 空队列状态为 `approval_queue_missing`，`queue_count/pending/approved` 均为 0，`items` 为空数组。
3. 接口不修改 session 状态，不伪造修复队列产物。
4. 新增后端契约测试，覆盖未生成 `approved-content-fixes.json` 的 session 可正常打开修复页。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_fixes_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：修复页需要能承载“尚未生成队列”的初始状态。缺失 `approved-content-fixes.json` 是流程状态，不是 artifact 异常。

### 2026-05-07 规则检查按钮事件参数修复结果

用户访问到 `/api/sessions/[object%20Object]/rules/run`，说明前端把对象错误地拼成了 session id。复盘发现 `RulesPage` 使用 `onClick={onRun}`，React 会把 click event 作为第一个参数传给 `workflow.runRules(sessionId = ...)`，导致 event 对象被当成 session id。

已完成：

1. 规则检查按钮改为 `onClick={() => onRun()}`。
2. AI 检查按钮同步改为 `onClick={() => onRunAi()}`，避免同类 `[object Object]` URL。
3. `workflow-ui-smoke` 固定规则检查和 AI 检查按钮必须显式零参数调用。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && backend/scripts/setup_backend.sh --check
```

二次分析：带默认参数的 controller 方法不能直接作为 React event handler 传入；否则事件对象会覆盖默认 session id。

### 2026-05-07 AI 单条复核接口诊断结果

用户反馈 `structure/ai-review` 有问题，并给出接口 URL。线上排查结果：该接口是 POST，直接 GET URL 返回 405；POST 空 body 返回 422；带合法 target 的 POST 可完成复核，但 DeepSeek 调用约 47 秒，task 里只有泛化阶段，不利于判断卡点。

已完成：

1. `GET /api/sessions/{session_id}/structure/ai-review` 返回用法说明、示例 body 和支持的 target 类型，不再只显示 Method Not Allowed。
2. `POST /structure/ai-review` 缺少 target、source 或 path 时返回 400 可读错误，不进入任务执行。
3. 单条复核任务增加阶段事件：`structure_ai_review_target_ready`、`structure_ai_review_provider_running`、`structure_ai_review_done`。
4. 后端契约测试覆盖 GET 用法说明、空 body、非法 source、合法复核阶段事件和 unsupported target。

验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
cd frontend && npm run smoke:workflow && npm run smoke:mobile-layout && npm run build
cd .. && backend/scripts/setup_backend.sh --check
```

二次分析：单条 AI 复核本身能完成，但接口对错误访问方式不友好，且长时间 provider 调用缺少阶段事实。先把诊断面补齐，后续若仍觉得等待体验不好，再把单条复核改成真正异步接受态。

### 2026-05-07 结构 AI 复核职责收敛结果

用户明确指出：结构解析里的 AI 复核不是检查正文内容问题，而是让 AI 复核段落结构划分、标题层级、图标题、表标题和图表对象归属。复盘确认此前 prompt 和前端文案把“正文内容问题/称谓错配”混入结构复核，导致职责边界不清。

已完成：

1. `paper-formater` 单条结构复核 prompt 改为只复核结构解析：段落边界、标题层级、列表层级、图题/表题和对象绑定。
2. prompt 禁止判断正文观点、事实正确性、措辞、语病和内容称谓问题。
3. 结构复核输出的 issue type 收敛为结构类问题，如 `list_level_error`、`caption_type_error`、`caption_object_binding_error`、`role_misclassified`。
4. 后端测试不再使用“称谓错配”样例，改为结构列表层级复核样例。
5. 前端结构页和单条复核弹窗文案从“正文分段复核发现”改为“结构分段复核发现”。

验证：

```bash
cd paper-formater && PYTHONPATH=src python3 -m unittest -v tests/test_structure_single_review.py
cd ../paper && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
cd frontend && npm run smoke:workflow && npm run smoke:mobile-layout && npm run build
cd .. && backend/scripts/setup_backend.sh --check
```

二次分析：结构复核和内容规则/内容修复必须分开。结构复核只产生“结构解析是否需要调整”的建议，正文内容表达问题应进入规则报告、AI 内容规则或用户主动标记链路。

### 2026-05-07 单条复核展示 AI 建议划分结果

用户反馈 AI 复核已返回段落划分，但单条复核界面没有展示。复盘发现前端主界面只展示 `content_segment_findings`，其它结构建议只能在高级 JSON 里查看；引擎归一化也未明确保留 `proposed_segments` 等字段。

已完成：

1. `paper-formater` 结构复核 schema 新增并持久化 `proposed_segments`、`block_role_updates`、`caption_bindings`。
2. 单条复核弹窗新增“AI 建议划分”，展示 AI 建议的结构片段、角色、归属、块范围、列表层级和原因。
3. 弹窗新增“结构调整建议”，展示块角色调整、图题/表题绑定和结构发现。
4. 前端类型补充结构复核建议字段，`workflow-ui-smoke` 固定展示契约。

验证：

```bash
cd paper-formater && PYTHONPATH=src python3 -m unittest -v tests/test_structure_single_review.py
cd ../paper/frontend && npm run smoke:workflow && npm run smoke:mobile-layout && npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
backend/scripts/setup_backend.sh --check
```

二次分析：单条复核页面应把 AI 建议划分作为主结果展示，而不是要求用户展开原始 JSON。旧结果如果没有 `proposed_segments`，仍会展示 `suggested_updates` 作为兼容。

### 2026-05-07 采纳 AI 结构复核后更新内容展示结果

用户要求：单条复核展示 AI 结构后，如果 AI 结构与原结构不同，用户采纳 AI 复核结果时，应更新论文对应章节的内容展示。

已完成：

1. 前端新增 `applyStructureReviewSuggestionToStructure()`，把 `proposed_segments` 和 `block_role_updates` 应用到当前结构展示副本。
2. “采用AI结果”按钮会传入 `applyAiSuggestion=true`，不再只是保存确认状态。
3. controller 在保存采纳结果时读取当前 session 的 AI suggestion，更新 `structure.content_map.items` 的显示角色、归属、文本片段和块范围。
4. 返回结构页后，`buildPaperStructureTree()` 会基于更新后的结构副本重建论文内容展示。
5. 该更新只影响当前 Web 结构确认视图，不自动写回引擎 artifact；后续仍需提交结构确认并复跑规则。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：采纳 AI 结果应先改变用户正在确认的结构视图，让用户能看到“采用后会怎样”。真正写入解析产物仍应走结构确认/应用流程，避免 AI 自动改底层 artifact。

### 2026-05-07 报告页单条 AI 复核不切换工作台结果

用户要求取消报告页面的全局 `AI复核结构` 按钮，并且从论文内容旁点击单条 `AI复核` 后，右侧问题列表保持原样，不跳到论文结构树。

已完成：

1. 报告页顶部取消“复核结构并刷新报告”入口。
2. 报告 drilldown 论文标题区取消 `AI复核结构` 按钮。
3. 右侧问题详情取消“复核结构”按钮，保留“转为标记”。
4. 单条复核从 `structureReview` 流程阶段改为全局弹窗状态，打开、运行、保存都不再切换当前 `stage`。
5. 从报告页论文内容旁点击 `AI复核` 时，底层仍停留在报告工作台，右侧问题列表和收起状态不被重置。
6. `workflow-ui-smoke` 增加负向契约，防止报告页重新出现全局结构复核入口或单条复核再次变成流程阶段。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：报告页里的结构复核应是“贴着论文内容块的局部弹窗”，不是跳转到结构树的全局回退。全局结构页仍保留在主流程里，但报告页不再主动把用户带过去。

### 2026-05-07 单条复核关闭不刷新报告内容结果

用户反馈：单条 AI 复核弹窗关闭后，论文内容页面会被刷新，导致目录展开、滚动位置或阅读状态被重置。

已完成：

1. `RulesPage` 增加 `React.memo` 边界。
2. 新增 `areRulesPagePropsEqual()`，只比较报告页真正依赖的数据、运行状态和加载状态。
3. 弹窗打开/关闭引起的 `selectedStructureReviewItem` 状态变化不再触发报告页和论文预览重新渲染。
4. 保留 `aiReviews`、`structure`、`report`、`loadingActions` 等数据变化的正常刷新：运行 AI 复核返回结果或采纳 AI 结构后，页面仍会按业务数据更新。
5. `workflow-ui-smoke` 固定报告页 memo 边界，防止以后把单条弹窗状态重新耦合进报告页。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：关闭弹窗是 UI 层状态，不应该刷新报告阅读区。报告页只应在报告、结构、AI 复核结果或加载状态真正变化时刷新。

### 2026-05-07 问题列表收起后可恢复结果

用户反馈：报告页右侧问题列表点击“收起”后，列表消失且找不到恢复入口。

已完成：

1. `RuleReportDrilldown` 将“展开问题列表”按钮移动到折叠布局首位，不再排在长论文内容之后。
2. 恢复按钮增加 `aria-label="展开右侧问题列表"`，明确它恢复右侧问题列表。
3. `.issuePaneRestore` 改为固定浮层，桌面端固定在右侧，移动端固定在底部右侧。
4. `workflow-ui-smoke` 固定恢复按钮必须在论文预览之前渲染，并具备固定浮层样式。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：收起右侧列表不能把恢复入口放在论文正文流之后。恢复入口应是稳定可见的控制按钮，否则长论文场景下用户会以为功能丢失。

### 2026-05-07 单条 AI 复核弹窗全屏浮层结果

用户反馈：单条 AI 复核页面无法正常弹出。复盘确认弹窗遮罩此前仍是普通文档流元素，渲染在报告工作区之后；论文内容很长时，弹窗会落到页面下方，看起来像没有弹出。

已完成：

1. `.structureReviewOverlay` 改为 `position: fixed`，使用 `inset: 0` 覆盖当前视口。
2. 遮罩层 `z-index` 调整为 `80`，高于问题列表恢复浮层。
3. 移除文档流式最小高度和圆角遮罩，让单条复核始终以真正 modal 方式居中弹出。
4. `workflow-ui-smoke` 固定单条复核遮罩必须具备 fixed 全屏层级。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：单条复核是局部弹窗，不应该进入页面文档流。只要它跟随正文流排版，长论文场景就会再次出现“点了但没弹出”的错觉。

### 2026-05-07 问题列表恢复入口回到标题操作区结果

用户反馈：问题列表收起后，恢复入口建议放在原“标记问题”按钮所在位置，不要悬浮；同时取消之前的顶部“标记问题”按钮展示。

已完成：

1. `RuleReportDrilldown` 移除标题区的“标记问题”按钮。
2. 问题列表收起后，在论文内容标题操作区显示“展开问题列表”。
3. `.issuePaneRestore` 取消固定悬浮定位，恢复为标题操作区内的普通按钮。
4. 右侧问题详情里的“转为标记”保留，作为针对当前选中问题的处理入口。
5. `workflow-ui-smoke` 固定恢复按钮位于 `headerActions` 内，并禁止顶部“标记问题”按钮回归。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：报告页顶部操作区应该只保留当前阅读布局相关的控制。主动标记问题属于选中问题的处理动作，继续放在右侧详情区更清晰。

### 2026-05-07 单条 AI 复核采用效果局部预览结果

用户要求：单条 AI 复核运行后，需要在弹窗中展示“采用 AI 复核后的效果”，类似当前论文内容展示，但只展示 AI 返回的那部分结构划分。

已完成：

1. `StructureReviewPage` 新增 `AiAppliedStructurePreview`，读取 `proposed_segments` 生成局部论文预览。
2. 局部预览只展示 AI 返回的结构片段，不渲染整篇论文。
3. 标题类片段按 `section_heading/subsection_heading` 渲染为二级/三级标题；正文类片段按论文正文块样式渲染。
4. 每个片段展示块号范围、建议角色、归属和列表层级，帮助用户判断采纳后的结构边界。
5. 原“AI 建议划分”字段卡片保留在局部预览下方，作为明细证据。
6. `workflow-ui-smoke` 固定局部预览入口和样式契约。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：AI 建议字段适合审计，但用户确认采纳前更需要看到“采用后会怎么显示”。局部预览只消费 `proposed_segments`，保持单条复核聚焦，不把整篇论文塞进弹窗。

### 2026-05-07 单条 AI 复核内容两态预览结果

用户继续细化：进入单条复核界面时，应像论文内容展示一样单独展示本次 AI 复核的内容；运行 AI 复核后，该内容区替换为 AI 建议内容。

已完成：

1. 论文内容区正文块触发 `AI复核` 时，复核对象会携带当前 block 文本、块号、role、kind 和段落文本。
2. `StructureReviewPage` 新增 `ReviewContentPreview`，作为弹窗内固定的复核内容区。
3. AI 未运行或未返回建议时，内容区展示“当前复核内容”。
4. AI 返回 `proposed_segments` 后，同一内容区替换为“AI 建议内容”。
5. AI 建议内容只渲染本次返回的片段，不展示整篇论文。
6. 原字段明细仍保留在下方，作为审计信息。
7. `workflow-ui-smoke` 固定两态文案、当前内容预览、AI 建议预览和正文块携带 `selected_text` 的契约。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：单条复核的主界面应围绕“本次复核对象”展开。先展示当前内容，再用 AI 建议替换同一区域，比同时展示两套内容更接近用户确认动作。

### 2026-05-07 单条 AI 复核上下对比简化结果

用户反馈单条复核界面不够简洁，要求删除复核内容展示下方的 `AI 建议 / keep_current / 置信度 / Provider` 摘要块，改为上方是复核前内容、下方是 AI 复核后内容，方便对比。

已完成：

1. `StructureReviewPage` 删除 `reviewVerdictPanel` 摘要卡。
2. 单条复核弹窗不再展示 `AI 建议`、`置信度`、`Provider` 三列摘要。
3. `ReviewContentPreview` 改为固定上下对比：上方“复核前”，下方“AI 复核后”。
4. 未运行 AI 时只显示复核前内容；AI 返回后在下方显示 AI 建议片段。
5. 结构建议字段明细继续保留在对比区下方，作为高级审计信息。
6. `workflow-ui-smoke` 增加负向契约，防止摘要卡和 Provider/置信度主界面回归。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：用户确认 AI 结构建议时，最重要的是对比“当前解析”和“AI 建议”。Provider、置信度和 verdict 可以留在高级 JSON 中，不应占据主阅读区。

### 2026-05-07 单条 AI 复核前内容按论文样式展示结果

用户反馈：单条复核界面上方“复核前”的内容展示效果与论文内容区不一致；列表正文被合并成大段文本，无法像论文内容中那样显示为 `#138 · subsection_body` 下的有序列表。

已完成：

1. `PaperMarkdownPreview` 的正文/列表块复核入口保留章节节点标题，不再用选中正文覆盖单条复核弹窗标题。
2. 复核入口把当前 block 的列表项、列表有序状态、块号、role、kind 写入 `evidence`。
3. `StructureReviewPage` 的“复核前”预览读取 `selected_list_items`，按 `paperListBlock` + `paperList` 渲染。
4. 非列表内容仍按论文正文块样式渲染，保持当前段落预览逻辑。
5. `workflow-ui-smoke` 固定标题保留、列表 evidence 和复核前列表渲染契约。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：单条复核弹窗不是独立排版系统，应尽量消费论文内容区已经识别出的 block 语义。列表块如果只传纯文本，用户会看到与论文内容区不同的结构，从而难以判断 AI 建议是否真的改善了段落划分。

### 2026-05-07 单条 AI 复核去除重复分段明细结果

用户要求：单条 AI 复核界面去掉“结构分段发现”和“AI 建议划分”部分，让弹窗保持简洁。

已完成：

1. `StructureReviewPage` 移除主界面中的“AI 建议划分”字段卡片区。
2. `StructureReviewPage` 移除主界面中的“结构分段发现”列表区。
3. 保留上方“复核前 / AI 复核后”对比区，继续作为用户采纳 AI 结果的主判断区域。
4. 保留折叠的高级信息，便于排查时查看原始 `item/review/decision` 数据。
5. `workflow-ui-smoke` 增加负向检查，防止两块重复明细回归。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：`proposed_segments` 已经在“AI 复核后”的局部论文预览中表达，继续在下方重复展示字段卡会把确认界面重新拉回调试面板。结构分段发现同理，应留给高级信息或日志，而不是占据主流程。

### 2026-05-07 单条 AI 复核视口级对比弹窗结果

用户建议：由于 AI 复核需要对比复核前和 AI 复核后的内容，单条复核弹窗应接近屏幕大小，方便检查对比。

已完成：

1. `.structureReviewModal` 改为使用 `calc(100vw - 20px)` 与 `calc(100vh - 20px)`，桌面端接近全屏显示。
2. `.structureReviewOverlay` 缩小外边距，保留遮罩和边界感，但把主要空间让给对比内容。
3. `.structureReviewModalBody` 避免整体滚动，主内容区独立滚动，页头和底部操作保持稳定。
4. 宽屏下 `.reviewCompareStack` 改为左右两列，让“复核前 / AI 复核后”并排对比。
5. 移动端仍保持视口内弹窗和单列布局，避免横向挤压。
6. `workflow-ui-smoke` 固定视口级尺寸和宽屏双列对比契约。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：单条复核的核心是比较结构调整前后。弹窗如果继续限制在中等宽度，会让长段落和列表反复换行，用户需要上下滚动才能判断差异；视口级弹窗和宽屏双列更符合确认场景。

### 2026-05-07 单条 AI 复核三栏对比结果

用户要求：单条 AI 复核界面需要同时展示论文原文、复核前采用正则方式划分的结构展示，以及 AI 复核后的内容结构展示；原文换行信息不能丢，复核前后要能清晰对比。

已完成：

1. `PaperMarkdownPreview` 在复核对象 `evidence` 中补充 `selected_original_lines`，优先保存当前 block 的原始段落行。
2. `StructureReviewPage` 新增 `OriginalReviewContentPreview`，以“论文原文”栏展示原文证据。
3. 原文栏使用 `pre.reviewOriginalText` 与 `white-space: pre-wrap`，保留换行信息并避免横向溢出。
4. 原“复核前”改为“复核前（正则划分）”，继续按当前结构解析结果渲染列表、正文和块号。
5. “AI 复核后”继续渲染 AI 返回的局部结构片段。
6. 宽屏下 `.reviewCompareStack` 改为三列，形成“论文原文 / 正则划分 / AI 复核后”的对照工作台；窄屏保持单列顺序。
7. `workflow-ui-smoke` 固定三栏文案、原文换行保留、`selected_original_lines` 和三列布局契约。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：原文、当前结构和 AI 结构是三种不同证据，不能只用结构化视图互相替代。原文栏负责证明换行和原始列表边界，正则划分栏负责暴露当前解析问题，AI 栏负责展示采纳后的结构效果。

### 2026-05-07 单条 AI 复核三栏移动端适配结果

用户提醒：三栏对比界面需要注意移动端适配，不能在小屏上挤压或丢失对比关系。

已完成：

1. 移动端 `.reviewCompareStack` 强制单列，按“论文原文 / 复核前（正则划分） / AI 复核后”顺序纵向展示。
2. 移动端 `.aiAppliedPaperPreview` 限制为 `max-height: 48vh`，每个对比栏内部滚动，避免长文本撑开整个弹窗。
3. 移动端弹窗头部、主体和底部统一收紧 padding，保留视口内可用空间。
4. 移动端侧栏基础信息改为两列紧凑展示，减少占用高度。
5. 原文栏在移动端降低字号和行高，但继续保持 `white-space: pre-wrap` 的换行语义。
6. `mobile-layout-smoke` 新增单条复核移动端契约，固定三段文案、单列布局、预览高度和原文行高。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：桌面端适合三栏并排，移动端不应压缩成三列。移动端的正确形态是稳定纵向阅读流，每一栏内部可滚动，用户仍能按同一顺序完成原文、当前划分、AI 建议的判断。

### 2026-05-07 引擎保留 Word 正文列表编号标签结果

用户反馈：`paper-formater` 对下属内容划分仍有问题，`（一）用户`、`（1）用户特征：` 这类正文多级列表被错误展示/划分为 `用户`、`用户特征：`，说明 Word 编号标签在解析证据中丢失。

已完成：

1. `paper-formater` 的 `normalized_text_view` 改为合并 `list_label`，让规则猜测和 AI 复核证据能看到 `（一）用户`、`（1）用户特征：`。
2. `content_map` 对正文列表项保留带编号文本，并新增 `body_list_label/body_list_marker_kind` 标签定义。
3. 聚合后的 `body_list_group` 记录 `body_list_labels/body_list_marker_kinds`，多级列表组保留各层编号证据。
4. `paper-formater` 新增 Word 自动编号场景测试，防止正文列表标签再次被剥离。

验证：

```bash
cd paper-formater
PYTHONPATH=src python3 -m unittest discover -s tests
cd ../paper
backend/scripts/setup_backend.sh --check
```

二次分析：Web 三栏复核中的“论文原文”必须依赖引擎保留真实编号标签，而不是前端猜测。旧 session 仍需重新解析后才能刷新这些结构证据。

### 2026-05-07 单条 AI 复核后内容展示兜底结果

用户反馈：单条 AI 复核界面中“AI 复核后”的内容没有正确展示。

复盘原因：前端此前只读取 `suggestion.proposed_segments[*].text/evidence_text` 渲染 AI 后结构。但真实复核结果可能出现两种情况：AI 返回了 `segment_id/block_start/block_end` 但没有逐项带 `text`；或者 provider 没有返回可用 `proposed_segments`，但本次 task 中的 `evidence_packet.content_segments` 已经有完整分段证据。此时界面会缺内容或只显示 reason。

已完成：

1. `StructureReviewPage` 的 `AI 复核后` 预览可从 `review.task.evidence_packet.content_segments` 按 `segment_id` 或 block 范围补全片段文本。
2. 当 `proposed_segments` 为空但 task 有 `content_segments` 时，右侧仍展示“本次 AI 复核使用的分段证据”，避免 AI 后栏消失。
3. `body_list_group` 或带正文列表标记的片段改为按多行结构展示，不再压成单段 reason。
4. 多行普通正文使用 `pre-wrap` 保留换行，避免 AI 后结构丢失段落边界。
5. `workflow-ui-smoke` 固定 `taskContentSegments`、`taskContentSegmentText`、`aiAppliedDisplaySegments` 和列表行样式契约。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：AI 后预览的核心目标是让用户看到“AI 是按哪些结构片段在建议”。如果 provider 输出缺少直接文本，前端应复用同一次复核 task 的证据包补齐展示，而不是把 UI 降级成空白或调试 reason。

### 2026-05-07 单条 AI 复核去除左侧状态栏结果

用户要求：简化 AI 单条复核页面，去掉左侧分栏中的对象类型、块号、AI 状态和用户确认信息。

已完成：

1. `StructureReviewPage` 移除 `structureReviewSide` 左侧状态栏。
2. 单条复核弹窗主体改为单列，三段对比区直接占满主体宽度。
3. 删除 `.structureReviewSide` 桌面和移动端样式。
4. `workflow-ui-smoke` 增加负向检查，防止对象类型、AI 状态、用户确认等左侧分栏信息回归。
5. `mobile-layout-smoke` 同步移除侧栏移动端契约。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：这些状态信息在三栏对比工作台中已经不是主任务。去掉左侧分栏后，用户视线集中在“原文 / 正则划分 / AI 复核后”和底部确认动作上。

### 2026-05-07 采纳 AI 复核 task 分段写回结果

用户反馈：单条 AI 复核界面本身已经能正确展示 AI 后结构，但点击“采用AI结果”后，论文内容展示没有把被复核部分替换为 AI 复核后的分段结果。

复盘原因：展示层已支持从 `review.task.evidence_packet.content_segments` 补齐 AI 分段文本；但采纳链路仍只读取 `suggestion.proposed_segments`。真实 provider 结果可能没有返回可直接写回的 `proposed_segments.text`，甚至只在本次 task 证据包里保留完整分段，因此采纳时会变成空写回。

已完成：

1. `saveStructureReviewDecision()` 采纳 AI 时传入完整 `StructureAiReviewPayload`，不再只传 `suggestion`。
2. `applyStructureReviewSuggestionToStructure()` 新增 `reviewProposedSegments()`，优先使用 `suggestion.proposed_segments`，缺文本时按 `segment_id` 或 block 范围从 task 证据包补齐。
3. 当 `proposed_segments` 为空但 task 有 `content_segments` 时，采纳链路会把 task 分段转换为可写回的结构片段，并替换当前论文内容展示。
4. 写回后的 `structure_display_override` 记录 `proposed_segment_source`，区分来自 `suggestion_proposed_segments` 还是 `task_content_segments`。
5. `workflow-ui-smoke` 固定采纳链路必须消费完整 review payload 和 task 分段兜底函数。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：AI 单条复核的“展示”和“采纳”必须使用同一份分段事实。否则用户在弹窗里看到的是正确 AI 结构，采纳时却只执行空的 `proposed_segments`，论文内容区就不会变化。

### 2026-05-07 混合正文列表证据分析与修正结果

用户提供的复核对象显示：`selected_text` 保留了完整原文，但 `selected_list_items` 把“用户发布帖子ER图对应的关系模型：”“管理员发布公告 ER 图对应的关系模型：”这类普通说明行也纳入了有序列表项，导致单条复核前展示和 AI 证据都把混合正文块错误理解成单一列表。

复盘原因：`listBlockFromContentItem()` 只要识别到 `body_list_group` 或至少两个列表标记，就把整块按列表渲染，并对所有行执行 `stripListMarker()`。这会误伤“列表项 + 普通说明句 + 列表项”的混合正文块。

已完成：

1. `listBlockFromContentItem()` 增加混合块保护：只有所有非空行都有明确列表标记时，才生成 `paperListBlock` 和 `selected_list_items`。
2. 含普通说明行的混合正文块不再生成 `selected_list_items`，AI 单条复核会收到完整 `selected_text/selected_paragraph_texts`，让 AI 重新判断结构分段。
3. `.paperParagraph` 增加 `white-space: pre-wrap`，混合正文块回退为普通正文展示时仍保留原始换行。
4. `workflow-ui-smoke` 固定 `markerCount < lines.length` 的混合块保护，避免后续再次把说明行强行列表化。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

二次分析：这种块不是“纯列表”，而是正文结构里嵌套了多个局部列表。前端不应在复核前提前把它压成一个 ordered list；正确做法是保留原文换行和段落证据，让 AI 复核输出更细的结构划分。

### 2026-05-07 第5章标题丢失与代码块误判修正结果

用户反馈：session `6cfb7b43-1cfb-444d-846b-2e63d204964e` 中 `4.9` 识别错误，丢失了 `第5章 系统测试`，问题在于代码框被错误识别为图片。

复盘原因：真实产物中 block 392 同时包含 SQL 代码和 `第5章 系统测试`，并带 `has_drawing=true`。旧规则把整个 block 判为 `figure_body`，章节骨架只看到后续 `5.1/5.2/5.3`，但没有看到第5章标题，于是把这些二级标题挂到第4章下面。

已完成：

1. `paper-formater` 将 SQL/代码文本优先识别为 `code_table`，避免被 `has_drawing` 强制判为 `figure_body`。
2. 引擎支持同一 Word 段落内的标题 run 拆分：block 392 会产出 `code_table(section:4.9)` 与 `chapter_heading(chapter:5)`。
3. 章节骨架识别支持段落内嵌标题 run，`第5章 系统测试` 不再依赖整段文本以标题开头。
4. 回归测试覆盖带 drawing 的代码段和代码段后嵌入章标题两种场景。

验证：

```bash
cd paper-formater
PYTHONPATH=src python3 -m unittest -v tests/test_content_map_heading.py
cd ../paper
PYTHONPATH=../paper-formater/src python3 - <<'PY'
from pathlib import Path
from paper_formater.content_map import build_content_map
from paper_formater.ai_chapter_map import build_rule_chapter_map
p = Path('backend/.data/documents/b7586963a5a96dc0/202241010112-黄信霖-计算机应用工程本科9班-基于SpringBoot的深圳龙田停车场系统设计与实现(定稿)(1).docx')
cm = build_content_map(p, 'sample')
ch = build_rule_chapter_map(p, 'sample', content_map=cm)
print([(c['number'], c['title'], c['start_block'], c['end_block'], [s['number'] for s in c.get('sections', [])]) for c in ch['chapters']])
PY
cd paper
backend/scripts/setup_backend.sh --check
```

二次分析：旧 session 产物不会自动变化，需要重新解析该论文后才会刷新 `content-map.json/chapter-map.json`。修正后的结果里，第4章结束于 block 391，第5章从 block 392 开始，`5.1/5.2/5.3` 归入第5章。

### 2026-05-07 段内章节标题误判风险收紧结果

用户指出：仅凭段内出现 `第5章` 字样来拆标题不够通用，普通正文中出现“第五章/第5章”也可能被误判。

已完成：

1. `paper-formater` 已收紧段内标题拆分条件：必须是段内换行后的独立 run，且 run 具备标题格式证据。
2. 标题格式证据要求黑体字体槽，并且有加粗或 28 半磅字号以上；普通正文 run 不满足。
3. 拆分上下文要求标题前半段像代码片段；普通正文中引用 `第5章` 不会触发 `chapter_heading`。
4. 测试新增正文负例，防止普通正文里的 `第5章` 被提升为章节标题。

验证：

```bash
cd paper-formater
PYTHONPATH=src python3 -m unittest -v tests/test_content_map_heading.py
cd ../paper
PYTHONPATH=../paper-formater/src python3 - <<'PY'
from pathlib import Path
from paper_formater.content_map import build_content_map
from paper_formater.ai_chapter_map import build_rule_chapter_map
p = Path('backend/.data/documents/b7586963a5a96dc0/202241010112-黄信霖-计算机应用工程本科9班-基于SpringBoot的深圳龙田停车场系统设计与实现(定稿)(1).docx')
cm = build_content_map(p, 'sample')
ch = build_rule_chapter_map(p, 'sample', content_map=cm)
print([(c['number'], c['title'], c['start_block'], c['end_block'], [s['number'] for s in c.get('sections', [])]) for c in ch['chapters']])
PY
```

二次分析：现在不是“看到第 N 章就切”，而是要求代码上下文、Word 换行、run 级标题格式同时成立。这样能保住 4.9 的真实错误修复，同时降低正文引用章节名时的误判风险。

### 2026-05-07 段内标题判定改为行级版式结果

用户进一步明确：不应要求标题前半段必须像代码片段；应按段落内某一行是否是 `第五章/第5章` 标题文本，并且最终字体、大小等与标题样式定义类似来判断。

已完成：

1. `paper-formater` 移除了段内章节标题恢复对 SQL/代码前缀的依赖。
2. 新判定保留三个核心条件：段内换行后的独立 run、run 文本匹配正式标题编号、run 具备标题版式证据。
3. 标题版式证据要求黑体字体槽，并且有加粗或标题字号；普通正文中提到 `第5章` 仍不会误判。
4. 测试新增非代码前缀正例，确认普通正文后一行若具备标题样式，也可恢复为章节标题。

验证：

```bash
cd paper-formater
PYTHONPATH=src python3 -m unittest -v tests/test_content_map_heading.py
cd ../paper
PYTHONPATH=../paper-formater/src python3 - <<'PY'
from pathlib import Path
from paper_formater.content_map import build_content_map
from paper_formater.ai_chapter_map import build_rule_chapter_map
p = Path('backend/.data/documents/b7586963a5a96dc0/202241010112-黄信霖-计算机应用工程本科9班-基于SpringBoot的深圳龙田停车场系统设计与实现(定稿)(1).docx')
cm = build_content_map(p, 'sample')
ch = build_rule_chapter_map(p, 'sample', content_map=cm)
print([(c['number'], c['title'], c['start_block'], c['end_block'], [s['number'] for s in c.get('sections', [])]) for c in ch['chapters']])
PY
```

二次分析：这版规则把“前文是否代码”从必要条件中拿掉，改为依赖 Word run 的最终版式证据。它更贴近论文结构本身：标题行只要在段落内部仍保留标题字体、字号、加粗等特征，就可被识别。

## 2026-05-07 用户反馈已解决问题列表

本节汇总本轮连续反馈中已经处理完成的问题，作为后续回归检查清单。后续每次用户提问如果被确认是 bug、功能细化、功能增补或交互调整，完成后必须把该事项追加到本节或新增同名日期小节，并记录对应回归验证命令。

1. 中文摘要英文/数字字体规则说明已厘清：OOXML 的 `ascii` / `hAnsi` 表示西文字体声明，`missing` 表示英文数字未显式声明 Times New Roman；问题不是文本内容错误，而是字体属性缺失。
2. 规则管理主流程已治理：规则列表、规则详情、规则修改、新增规则、自然语言生成规则草案、规则测试入口已整理为独立主流程。
3. 结构 AI 复核职责已收敛：只复核段落划分、标题层级、列表层级、图题/表题、图表对象归属，不再判断正文内容表达问题。
4. 结构复核 prompt 已修正：禁止把称谓错配、语病、观点和事实问题混入结构解析复核。
5. 多级列表解析规则已修正：二级标题和三级标题下正文允许多级嵌套列表，正文列表一级为 `（1）`，二级为 `1）`，不再强行压平为单级列表。
6. 论文内容中的章节标题和正文块已支持局部 `AI复核`，包括类似 `2.1.1` 标题与其正文块。
7. `front_matter` 等不支持对象已前后端拦截，避免继续触发 `unsupported single structure review target_type`。
8. `/fixes` 缺失 `approved-content-fixes.json` 时的恢复链路已处理，避免直接暴露 artifact not found。
9. `/api/sessions/[object Object]/rules/run` 这类事件对象误传 URL 的问题已修复，前端 handler 改为显式零参数调用。
10. 单条 AI 复核结果已展示 AI 返回的结构划分：`proposed_segments`、`block_role_updates`、`caption_bindings`、`structure_findings` 都进入主界面。
11. 采纳 AI 结构复核后，当前论文内容展示会立即应用 AI 建议划分，并同步更新对应 `chapter_map` 节点范围；正文块号不会覆盖章节标题块；底层 artifact 仍走结构确认与规则复跑流程。
12. 报告页已取消全局 `AI复核结构` 按钮，保留论文内容旁的局部单条复核入口。
13. 从报告页点击单条 `AI复核` 后，右侧问题列表不再切换为论文结构树。
14. 单条 AI 复核弹窗关闭后不再刷新论文内容页面，不重置目录、滚动和阅读状态。
15. 单条 AI 复核弹窗已改为真正 fixed 全屏 modal，避免长论文页面中弹窗排到正文底部。
16. 问题列表支持收起和恢复；恢复入口最终放在论文内容标题操作区，即原顶部“标记问题”按钮位置。
17. 顶部“标记问题”按钮已取消展示，右侧问题详情中的“转为标记”保留为当前问题的处理入口。
18. 问题列表收起恢复入口不再悬浮，避免遮挡正文或与单条复核弹窗层级冲突。
19. README 维护约定已补充：后续用户反馈型 bug 修复后，必须同步写入“用户反馈已解决问题列表”，避免修复只存在于提交记录中。
20. 2.1.1 单条 AI 复核采纳后未整合进论文本身结构划分的问题已修复：采纳时会把 AI 建议的 block 范围写入对应小节 `chapter_map.start_block/end_block`，并向上扩展父级章节范围。
21. README 维护约定已扩展：后续功能细化、功能增补和交互调整也必须同步写入 README，避免只有 bug 才进入回归清单。
22. 采纳 AI 后同步更新论文内容展示的链路已收紧：正文块复核携带的 block index 仅作为选中内容证据，不再写成 `chapter_map.title_block`，避免采纳后结构标题和内容归属异常。
23. 单条 AI 复核内容两态预览已补充：进入弹窗先展示当前复核内容，AI 返回后替换为 AI 建议片段。
24. 单条 AI 复核界面已简化为上下对比：删除主界面的 AI 建议/置信度/Provider 摘要卡，上方显示复核前，下方显示 AI 复核后。
25. 单条 AI 复核“复核前”展示已对齐论文内容区：列表块按 `paperListBlock` 渲染，章节标题不再被正文覆盖。
26. 单条 AI 复核界面已去掉重复明细区：“结构分段发现”和“AI 建议划分”不再占据主界面，保留复核前/AI 复核后对比作为主流程。
27. 单条 AI 复核弹窗已改为视口级对比工作台：桌面接近全屏，宽屏下复核前与 AI 复核后并排展示。
28. 单条 AI 复核界面已改为三栏对比：论文原文保留换行，复核前展示正则划分结构，AI 复核后展示建议结构。
29. 单条 AI 复核三栏对比已补移动端适配：小屏按三段纵向展示，每段内部滚动，避免挤压和遮挡底部操作。
30. `paper-formater` 已保留 Word 正文列表编号标签：`（一）用户`、`（1）用户特征：` 不再因 `list_label` 位于 OOXML numbering 而被展示成无编号文本。
31. 单条 AI 复核后内容展示已补兜底：缺少 `proposed_segments.text` 时从 task 分段证据补齐，列表片段按多行结构展示。
32. 单条 AI 复核左侧状态栏已移除：对象类型、块号、AI 状态和用户确认不再占用主对比区空间。
33. 单条 AI 复核采纳链路已补 task 分段写回兜底：弹窗中可见的 AI 后结构，在点击“采用AI结果”后会同步替换论文内容展示。
34. 混合正文块不再强制转为单一有序列表：普通说明行不会进入 `selected_list_items`，原文换行会保留给 AI 复核重新分段。
35. `4.9` 后嵌入代码段的 `第5章 系统测试` 不再丢失：SQL 代码块不会被 `has_drawing` 强制判为图片，段落内标题 run 会进入章节骨架。
36. 段内章节标题拆分已收紧：普通正文中出现 `第5章` 不会误判为章节，必须具备独立标题 run 与标题版式证据。
37. 段内章节标题判定已改为行级版式：不再要求前半段像代码，只要独立标题 run 的字体、字号、加粗等接近标题样式即可识别。

回归验证建议：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd .. && PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```
### 2026-05-07 Times New Roman 西文字体规则同步记录

本轮 sibling `paper-formater` 调整 7 条 `*.style.latin_font_template_derived` 规则语义。Web 后端和前端不解释字体规则，只继续透传引擎规则报告、修复队列和 engine contract。

同步边界：

1. 论文中英文和数字的实际西文字体必须为 `Times New Roman`。
2. run 未显式定义 `ascii/hAnsi` 时，可继承样式的 `Times New Roman`。
3. run 显式非 Times 字体会失败；run 与样式字体定义冲突也会失败。
4. 摘要区不再要求 run 必须显式声明 `ascii/hAnsi`，只要可继承 Times 且不冲突即可通过。

同步验证：

```bash
cd paper-formater
PYTHONPATH=src python3 -m unittest discover -s tests
cd ../paper
backend/scripts/setup_backend.sh --check
```

结果：`paper-formater` 全量测试 87 项通过；后端部署脚本 check-only 通过，engine contract ok。
### 2026-05-07 Times New Roman 规则 ID 同步记录

本轮 sibling `paper-formater` 删除旧的 `*.style.latin_font_template_derived` 规则 ID，并改为清晰的 `*.style.latin_font_times_new_roman` 规则 ID。Web 层只同步规则编辑器测试引用，不解释规则语义。

同步边界：

1. 旧规则 ID 不再出现在规则定义、规则描述或后端规则编辑器测试中。
2. 新规则 ID 保持原覆盖区域：章引导正文、节正文、小节正文、正文列表、中文摘要正文、英文摘要正文、英文摘要关键词。
3. 判定逻辑仍来自引擎：英文/数字实际字体为 `Times New Roman`，且 run 字体设置不得与样式定义冲突。

同步验证：

```bash
cd paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_rule_catalog_editor.py
backend/scripts/setup_backend.sh --check
```

结果：后端规则编辑器测试 3 项通过；部署脚本 check-only 通过，engine contract ok。
### 2026-05-07 报告页底部处理建议移除记录

本轮按用户反馈收敛报告页右侧问题列表：移除列表底部“处理建议”详情区，只保留问题列表与定位能力。

同步边界：

1. 报告页不再在问题列表底部展示问题详情、建议动作、AI/修复状态、原始规则和转为标记按钮。
2. 修复动作仍通过报告页顶部“进入论文修复”交接到修复页。
3. 前端 smoke 固定该区域不再回归。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：前端 smoke、移动端布局 smoke、Vite build 和后端部署脚本 check-only 均通过。

### 2026-05-08 分享链接子页面记录

本轮按用户要求修复分享链接不记录当前子页面的问题。旧链接只有 `document_id`、`token`、`session_id` 时继续默认进入论文检查；需要分享论文修复页时，链接会显式携带 `stage=fixes`。

同步边界：

1. 分享链接新增可选 `stage` 参数，值复用前端 `Stage` 定义。
2. `session_id` 存在但无 `stage` 时默认进入 `rules`，兼容旧链接。
3. `session_id + stage=fixes` 进入论文修复页。
4. 非法 `stage` 被忽略并回退默认检查页。
5. 前端 URL 与流程链接随当前 stage 更新，后端接口和 session artifact 契约不变。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：前端 smoke、移动端布局 smoke、Vite build 和后端部署脚本 check-only 均通过。

### 2026-05-08 论文修复页生成优先简化记录

本轮按用户反馈简化论文修复页面：去除“生成下载”页的模板生成契约展示，修复页主流程突出“生成修复版论文”，内容修复改为可选流程并默认折叠。

同步边界：

1. 前端修复页顶部只保留“生成修复版论文”为主动作。
2. 内容修复建议保留 before/after 确认能力，但默认折叠；未确认的语义内容不会自动写入。
3. “生成下载”页不再展示模板生成契约，不再把模板契约作为普通用户修复流程的一部分。
4. 修复 DSL 诊断、后置复跑计划继续保留在折叠诊断区，供排查使用。
5. 本轮只调整 Web 信息架构，不改变 `paper-formater` 引擎契约和后端 API 编排。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：前端 workflow smoke、移动端布局 smoke、Vite build、后端 55 项测试、diff 空白检查和后端部署脚本 check-only 均通过。

### 2026-05-07 检查报告双折叠恢复面板记录

本轮按用户确认实现检查报告双折叠恢复态：论文内容和问题列表都折叠后，不留空白页面，也不只依赖边缘竖条，而是展示中间恢复面板。

同步边界：

1. 双折叠状态显示“论文检查报告”恢复面板。
2. 面板只提示“论文内容已收起 · 问题列表已收起”。
3. 面板只提供 `展开论文` 和 `展开问题列表` 两个恢复动作。
4. 不新增处理建议、规则报告摘要或修复入口，保持报告页主流程简洁。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：前端 smoke、移动端布局 smoke、Vite build 和后端部署脚本 check-only 均通过。

### 2026-05-07 检查报告正文标题与导航一致记录

本轮按用户反馈调整论文检查报告正文标题展示：正文区不再直接展示 `cover` 等内部结构名，而是与内容导航使用同一套标题显示规则。

同步边界：

1. `cover` 在论文正文中显示为“封面”。
2. 中文摘要、英文摘要、目录、参考文献、致谢、附录等技术节点与内容导航保持一致。
3. 普通章节/节/小节标题仍走原有章节标题格式化。
4. 仅调整前端展示，不改变后端结构解析数据和引擎契约。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：前端 smoke、移动端布局 smoke、Vite build 和后端部署脚本 check-only 均通过。

### 2026-05-07 检查报告论文折叠记录

本轮按用户反馈调整论文检查报告布局：论文内容可以整体折叠到左边，目录仍属于论文内容内部；移动端默认折叠论文，只优先展示问题列表。

同步边界：

1. 前端报告页新增论文整体折叠状态，桌面默认展开，移动端默认折叠。
2. 目录不提升为报告页外层栏位，继续保留在 `PaperMarkdownPreview` 内部。
3. 论文整体折叠后，正文和目录都不可见；展开论文后，目录仍可单独折叠到左边。
4. 问题列表收起能力保留，和论文折叠状态互相独立。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：前端 smoke、移动端布局 smoke、Vite build 和后端部署脚本 check-only 均通过。

### 2026-05-07 最近历史报告默认进入记录

本轮调整论文格式化工作台入口：在已有论文且存在历史检查报告时，默认恢复最近一次报告并进入“论文检查”，上传页只作为上传、新建报告和手动切换历史报告入口。

同步边界：

1. 前端工作流控制层按 session `updated_at/created_at` 选择最近报告。
2. URL 或缓存只有 `document_id` 时，会自动恢复该论文的最近报告。
3. 重复上传已有论文时，如果存在历史报告，直接进入最近报告；没有历史报告才停留在上传页提示新建。
4. 后端接口不新增语义，仍复用 `/api/documents/{document_id}/sessions` 与 `/api/sessions/{session_id}`。

验证：

```bash
cd paper/frontend
npm run smoke:workflow
npm run smoke:mobile-layout
npm run build
cd ..
backend/scripts/setup_backend.sh --check
```

结果：前端 smoke、移动端布局 smoke、Vite build 和后端部署脚本 check-only 均通过。

### 2026-05-08 导师签名顺序反转 bug 记录

用户反馈链接 `https://oslua.com:20014/?document_id=b7586963a5a96dc0&token=...&session_id=6cfb7b43-1cfb-444d-846b-2e63d204964e` 中，论文获取到的 2 个导师签名顺序反了。

定位结论：

1. 这是 `paper-formater` 的签名槽位分配问题，不是 React 展示或 FastAPI 路由问题。
2. 原始文档在 `paper/backend/.data/documents/b7586963a5a96dc0/`，结构解析可识别作者 1 个、导师 2 个签名图片。
3. 当前引擎按 Word 锚点顺序分配右侧导师签名，没有优先按浮动图片纵向视觉位置排序，导致上方导师签名进入第二导师槽位。

执行计划：

1. 在 `paper-formater` 中修复导师签名视觉顺序分配，并增加回归测试。
2. Web 层保持透传引擎解析与生成结果，不在前端/后端重排签名槽位。
3. 修复后运行引擎测试、Web 后端测试和 `backend/scripts/setup_backend.sh --check`，并在两个 README 记录结果。

### 2026-05-08 导师签名顺序反转修复同步

本轮修复在 sibling `paper-formater` 完成，Web 仓库只记录边界和验证结果。

已完成：

1. 引擎签名槽位分配改为优先按导师浮动签名图片的纵向视觉坐标排序。
2. 对 `document_id=b7586963a5a96dc0` 的原始 DOCX 重跑结构解析后，两个签名页的导师槽位均变为上方签名进入 `advisor_signature_image_1`，下方签名进入 `advisor_signature_image_2`。
3. FastAPI 与 React 不做额外签名重排，继续消费引擎输出，保持功能与 Web 框架分离。

验证：

```bash
cd ../paper-formater
PYTHONPATH=src python3 -m unittest -v tests/test_signature_image_slots.py
PYTHONPATH=src python3 -m unittest discover -s tests
cd ../paper
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest discover -s backend/test
backend/scripts/setup_backend.sh --check
```

结果：引擎聚焦测试、引擎全量测试、Web 后端测试和后端部署脚本 check-only 均通过。

二次分析：旧 session artifact 不会因为代码修改自动刷新。用户当前链接对应报告若仍显示旧顺序，需要在 Web 端重新解析该论文或重新生成修复版论文，让新的 `signature_image_slots` 写入后续生成链路。

### 2026-05-08 规则报告统一命名同步

用户反馈“论文修复页点击生成修复版论文后，没有再次执行规则检查流程，也没有对比新增/已解决问题”。定位后确认后端已经提交 `review_generated_document`，但生成后对比结果显示 `source_format_report_missing`：源论文普通规则报告是 `format-check-report-non_ai.json`，而对比器读取 canonical `format-check-report.json`。

本轮基础修复：

1. sibling `paper-formater` 已统一规则报告文件名：无论 `rule_scope=all/non_ai/ai`，都写 `format-check-report.json` 和 `format-check-batch.json`。
2. Web 后端 `_combined_rule_batches()` 的默认 fallback 改为 canonical `format-check-batch.json`。
3. 当 `rules` 与 `ai_rules` 指向同一个 canonical batch path 时，后端读取时去重，避免报告列表重复。
4. 新增后端契约测试，固定 canonical batch path 去重行为。

后续注意：独立 AI 规则任务与普通规则任务仍需要更清晰的合并策略。当前先修复“生成后对比找不到源规则报告”的基础问题；如果 AI 规则单独运行并写入同一目录，canonical 报告会代表最近一次规则执行。

### 2026-05-08 生成后对比显式源报告与缺失态展示记录

在规则报告统一命名之后，继续补齐三项生成后对比增强。

已完成：

1. sibling `paper-formater` 的生成后对比器支持源报告候选：显式 batch path 优先，其次 `format-check-report.json`，再 fallback 到 `format-check-report-non_ai.json`，存在 `format-check-report-ai.json` 时合并参与对比。
2. Web 后端生成复核任务在普通生成和“应用内容修复并复跑”两条链路中，都把当前 session 的 `rules.format_check_batch_path` 传给 `formatter_service.compare_generated_rules()`。
3. 前端生成页识别 `source_format_report_missing`，不再把它展示成“暂无待处理”；页面会显示“源规则报告缺失，无法对比旧问题和新增问题”，并提示先重新运行论文检查。
4. 增加 Web 后端测试，确认生成复核和修复复跑会传递 `source_format_batch_path`；增加前端 smoke 保护缺失态文案。

二次分析：这轮解决的是“对比是否可信”的显式状态。生成后规则检查运行失败或源报告缺失时，页面必须表达为对比受阻，而不是无问题。旧 session 若已有缺失状态，需要重新运行论文检查并重新生成，才能写入新的 comparison。

### 2026-05-08 AI 规则追加更新语义同步

用户确认采用最小实现：同一 session 工作目录内任务互斥，因此规则报告不需要分目录。`format-check-report.json` 是当前累计主报告。

同步语义：

1. “开始检查/再次检查”运行 `non_ai`，引擎 replace canonical 报告，旧 AI 结果会被清掉。
2. “运行AI检查”运行 `ai`，引擎打开已有 canonical 报告，按 `rule_id` 更新或追加 AI 规则结果，不覆盖非 AI 结果。
3. 生成后对比继续读取当前 canonical 源报告；如果用户重新跑了非 AI 但没有重新跑 AI，则对比源报告只包含最新非 AI 规则结果。
4. Web 后端无需分目录或额外合并任务，继续依赖 session 工作目录互斥保证读写顺序。

二次分析：这版降低了实现复杂度，也符合用户主流程。前端后续可以在任务状态上明确“AI 检查未运行/已补充”，但报告数据源仍然是一份 canonical 主报告。

### 2026-05-08 重复 AI 检查替换 AI 子集同步

用户指出 AI 检查如果运行两次，后一轮可能无法删除前一轮已经解决或不再产出的 AI 问题。本轮 sibling `paper-formater` 已把 AI 写入语义从 append 改为 replace AI subset。

同步语义：

1. “运行AI检查”会先删除 canonical 报告中所有旧 AI rule_id 结果。
2. 再写入本次 AI 规则结果。
3. 非 AI 规则结果不受影响。
4. “开始检查/再次检查”仍然重建非 AI 报告，并清掉旧 AI。

二次分析：Web 后端不需要新增 API，只要继续保证同一 session 工作目录任务互斥即可。前端看到的仍是一份当前累计报告，不需要区分第一次 AI 还是第二次 AI。

### 2026-05-08 规则报告论文内容 AI 复核按钮补齐记录

用户反馈分享链接 `session_id=6cfb7b43-1cfb-444d-846b-2e63d204964e&stage=rules` 中，规则报告左侧论文内容里的“第6章 结论与展望”和“参考文献”没有 AI 修复/复核按钮。

定位结论：

1. 前端 `canAiReviewStructureNode()` 只允许 `section/subsection`，第 6 章没有下级小节时无法生成单条 AI 复核入口。
2. 参考文献在 `PaperMarkdownPreview` 中走 `reference_entries` 专用渲染分支，该分支只展示条目文本，没有注入复核按钮。
3. 后端诊断入口仍只声明 `section/subsection/table/figure/image`，与需要复核章级、后置内容边界的真实场景不一致。

已完成：

1. Web 前端允许 `chapter/back_matter/references/acknowledgements` 进入单条结构 AI 复核。
2. 章标题、参考文献标题和参考文献条目都复用同一个内联 `AI复核` 按钮，不新增解释卡片，保持规则报告主流程简洁。
3. 后端 `/structure/ai-review` 诊断返回的 `supported_target_types` 同步扩展。
4. sibling `paper-formater` 已扩展单条复核引擎 target type，保证按钮点击后能生成 AI 证据包，而不是只做前端展示。

真实 session 验证：

```text
chapter_map:chapters[4] chapter [452, 464] content_items=9 content_segments=5
chapter_map:back_matter[0] references [465, 479] content_items=3 content_segments=15
content_map:items[421] references [466, 466] content_items=1 content_segments=14
```

二次分析：这里的按钮仍属于“结构 AI 复核/边界复核”，不是直接自动改论文内容。第 6 章和参考文献的问题需要先通过复核确认结构边界和条目归属，再交给规则修复或内容修复流程处理。

### 2026-05-08 参考文献目录有节点但内容异常同步记录

用户继续反馈同一链接中，论文定位目录里有“参考文献”，但内容为空或表现异常。Web 仓库侧通过接口和本地 artifact 对齐后，现象如下：

1. `/api/sessions/6cfb7b43-1cfb-444d-846b-2e63d204964e/structure` 返回的 `chapter_map.back_matter` 已有 `references`，范围 `465-479`。
2. 同一结构返回的 `content_map.items` 中，`reference_entries` 聚合块从 `466` 开始，但旧 `covered_block_indices` 同时覆盖了参考文献 `466-478` 和致谢正文 `480-485`。
3. 因此 Web 的目录和内容不是同一个层面的缺失：目录节点存在，内容项边界错误，导致参考文献节点内容挂载表现不稳定。

处理结果：

1. sibling `paper-formater` 已修复 `致 谢` 这种带空格致谢标题的内联切分。
2. 使用原始 DOCX 重跑引擎后，参考文献条目只覆盖 `466-478`，致谢标题和正文分别成为 `480`、`481-485` 的独立内容项。
3. Web 层不做临时拆分，继续消费引擎输出，避免前端重复论文结构语义。

二次分析：旧 session 不会自动刷新已写入的 `content-map.json`。该链接要看到修复后的参考文献内容边界，需要重新解析该论文或创建新 session。

### 2026-05-08 参考文献 AI 复核结果错误分析同步

用户反馈在旧 session 上刚执行参考文献 AI 复核后，AI 复核结果没有正确识别参考文献列表，并把致谢正文中的“首先、其次”等内容划成不同段落。

定位结论：

1. Web 后端产物中本次复核文件是 `single-structure-review-chapter-map-back-matter-0-.task.json` 和 `.json`。
2. task 目标正确指向 `back_matter[0]`，即参考文献区域 `[465, 479]`。
3. 但旧 `content-map` 的 `reference_entries` 聚合块仍携带致谢内容，`paragraph_texts` 包含 13 条参考文献、`致 谢` 以及致谢正文。
4. 旧复核证据包把 13 条参考文献压成一个超长 segment，却把致谢正文按普通中文句子拆成多个 segment；这会天然误导 AI，让它更容易关注“首先、其次”等正文段落，而不是参考文献列表结构。

处理结果：

1. sibling `paper-formater` 已增加结构复核证据包护栏：`reference_entries` 优先按 `paragraph_texts` 和 `[n]` 编号拆分，segment 中带 `role` 和编号 marker。
2. 使用该旧 session 重建复核 task 后，`[1]` 到 `[13]` 已分别成为独立 reference segment，“首先/其次/同时/最后”不再被句子级拆碎。
3. Web 层仍不修补旧 artifact；如果要在该链接上获得可信复核结果，需要先重新解析，让新的 content-map 消除致谢污染，再重新执行参考文献 AI 复核。

二次分析：这次复核错误是“旧解析污染 + 复核证据包切分策略”共同造成，不是单纯前端显示问题。FastAPI 和 React 只应展示/提交引擎产物，结构复核输入质量必须在 `paper-formater` 中保证。

### 2026-05-08 参考文献标题级别 AI 复核契约同步

用户再次运行参考文献 AI 复核后，结果仍未正确拆分参考文献，并询问 AI 是否可能正确返回“参考文献是一级标题”。

定位结论：

1. 最新 artifact 仍是 `single-structure-review-chapter-map-back-matter-0-.task.json`，task 中 `target_type=back_matter`。
2. 复核提示类型为 `single_structure_review:back_matter`，而不是 `single_structure_review:references`。
3. 旧 schema 没有 `heading_level`，也没有 `references_title/reference_entries` 这些参考文献专用角色；AI 只能把混入的致谢正文写成 `subsection_body` 一类普通正文角色。
4. 因此旧结果不是前端渲染问题，而是 Web 传参和 engine schema 都没有给 AI 一个正确表达标题级别的出口。

处理结果：

1. sibling `paper-formater` 已修正：`back_matter[0]` 的 role 是 `references` 时，engine 会提升为 `target_type=references`，并在 schema/prompt 中允许 `references_title`、`reference_entries`、`heading_level=1`。
2. 前端结构树已保留后置结构专用类型：参考文献节点发送 `target_type=references`，致谢节点发送 `target_type=acknowledgements`，不再泛化为 `back_matter`。
3. `workflow-ui-smoke` 固定该契约，避免后续 UI 简化时再次把后置节点类型抹平。

验证：

```bash
cd frontend && npm run smoke:workflow
cd frontend && npm run build
```

二次分析：AI 可以正确返回“参考文献是一级标题”，但必须以结构化字段返回：`role=references_title`、`heading_level=1`。旧 session 要得到可信结果，需要重新解析并确保后端进程加载最新 `paper-formater` 后，再重新运行参考文献 AI 复核。

### 2026-05-08 移动端主流程连续编号结果

用户 review 移动端主流程后，确认修复隐藏结构解析 tab 后的数字跳号问题。

已完成：

1. 前端主流程按钮显示序号改为按可见按钮列表重新计算，移动端和桌面端都显示连续 `1-5`。
2. 内部 `structure` stage 和原始 order 保留，不影响旧链接、分享链接兼容、解析完成后的规则报告交接。
3. 前端移动布局 smoke 增加连续编号契约，避免后续再次暴露 `1/3/4/5/6`。

二次分析：这次只修正用户可见流程表达。隐藏结构解析后，产品主线应像一条连续路径，而不是把后台事实阶段的编号泄漏给用户。

### 2026-05-08 结构 AI 复核分割点优先同步

用户建议先约定 AI 复核只返回分割点或偏移位置，输入侧暂时仍发送所有相关论文原文。

处理结果：

1. sibling `paper-formater` 已将单条结构 AI 复核输出契约调整为 `split_points` 优先。
2. Web 后端仍透传 engine 的 task/result，不解释分割点语义。
3. 前端结构复核弹窗优先展示“建议分割点”，包括 `segment_id`、`block_index`、`offset`、切分前后文本、左右角色和原因。
4. 若 AI 只返回 `split_points`、不返回 `proposed_segments`，前端不会再用 task 分段自动合成“AI 复核后结构”并应用，避免把分割点建议误当成完整内容图谱。

验证：

```bash
cd frontend && npm run smoke:workflow
cd frontend && npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：这个版本先降低 AI 输出复杂度，减少 completion/reasoning token。输入仍保留完整相关原文，后续再做第二阶段输入裁剪或边界窗口化。

### 2026-05-08 采用 AI 复核结果结构应用检查

用户要求检查“采用 AI 复核结果”之后，是否能正确更新论文结构。

定位结论：

1. 旧前端在点击“采用AI结果”后，只调用 `applyStructureReviewSuggestionToStructure()` 更新当前页面内存中的结构展示。
2. 后续 `confirmStructure()` 提交给后端的 decision 没有携带 AI suggestion。
3. 因此后端结构确认和 engine 应用确认时，只能标记该结构项已接受，不能把 AI 切割后的 `proposed_segments` 写入 confirmed content-map。
4. 结果是页面预览看起来更新，但规则检查、模板生成和下载可能仍使用未应用 AI 切割结果的结构产物。

处理结果：

1. 前端 `saveStructureReviewDecision()` 在 `applyAiSuggestion=true` 时，会把 `review.suggestion` 写入 decision 的 `ai_review_suggestion`。
2. sibling `paper-formater` 已在结构确认应用阶段读取 `ai_review_suggestion.proposed_segments`，并写入 confirmed content-map。
3. 后端仍不解释 AI 结构语义，只负责接收 decision 并调用 engine。
4. `workflow-ui-smoke` 增加前端提交 `ai_review_suggestion` 的契约断言。

验证：

```bash
cd frontend && npm run smoke:workflow
cd frontend && npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：采用 AI 结果后，正确链路应是“前端预览 + decision 携带 AI suggestion + engine 应用到 confirmed content-map”。只改前端展示不够，后续规则和生成必须读取 confirmed 产物。

### 2026-05-08 参考文献 AI 复核输入包现象同步

用户在旧链接上继续检查参考文献 AI 复核，发现传给 AI 的内容既有重复，又不是完整原文，而是切割后的碎片。

定位结论：

1. 旧 artifact 的单条复核 task 同时发送 `content_items[*].text` 和 `content_segments[*].text`，同一参考文献内容被重复放入 prompt。
2. `content_items[*].text` 是 compact 摘要，旧参考文献块会被截断，因此用户看到的不是完整原文。
3. `content_segments` 又按参考文献条目和句子切分；当旧 `content-map` 已把致谢混进 `reference_entries` 时，“首先/其次”等致谢正文会变成多个碎片，误导 AI 的结构判断。

处理结果：

1. sibling `paper-formater` 已把单条结构复核输入改为“元数据 + 完整原文证据”。
2. Web 后端仍只负责调用 engine 和保存 task/result，不在 FastAPI 层重新解释论文结构。
3. 前端展示逻辑可继续消费 `proposed_segments/split_points`，不需要为了这次输入修正增加页面逻辑。

真实 session 重建验证：

```text
session_id=6cfb7b43-1cfb-444d-846b-2e63d204964e
target_type=references
content_items_have_text=false
content_segment_count=2
block-466-original role=reference_entries char_count=1885 paragraph_count=19
block-466-original contains [13] and 致 谢
```

二次分析：旧 session 的历史 task/result 不会自动变更；需要后端加载新的 `paper-formater` 后重新运行参考文献 AI 复核，才会生成新的输入包。旧解析污染仍然存在，但新输入包会把污染块作为完整原文交给 AI，让 AI 返回原文 offset 分割点。

### 2026-05-08 参考文献 AI 输入压缩与高级信息拆分

用户继续指出：高级信息不是纯 AI 结果，且丢给 AI 的内容应包含当前正文证据和当前论文目录结构，同时避免冗余碎片。

处理结果：

1. sibling `paper-formater` 已为 `target_type=references` 压缩 AI 输入：参考文献标题、参考文献条目、致谢标题、致谢正文四类证据。
2. AI task 新增 `evidence_packet.current_paper_outline`，给 AI 当前论文目录/结构轮廓，用于判断参考文献和致谢的相邻后置结构归属。
3. 引擎 normalize 会把 AI 的混合/碎片输出归一成合法结构：`references_title`、`reference_entries`、`acknowledgements_title`、`acknowledgements_body`。
4. 前端高级信息从混合 `{ item, review, decision }` 改为四个折叠块：AI 输入 task、AI 输出 suggestion、用户决策 decision、复核对象 item。

真实 session 重建验证：

```text
session_id=6cfb7b43-1cfb-444d-846b-2e63d204964e
target=references
content_segment_count=4
outline_back=[references, acknowledgements]
```

二次分析：这次修复的是“AI 输入/输出边界”。FastAPI 仍只转发 engine task/result；React 只把输入、输出和决策拆清楚展示，不解释论文结构语义。

### 2026-05-08 结构 AI 复核 task 恢复

用户反馈分享链接恢复后，高级信息中的“AI 输入 task”丢失。

定位结论：

1. `paper-formater` service 返回的单条结构复核结果包含 `task`。
2. FastAPI 在即时响应中返回了 `task`，但写入 `session.structure_ai_reviews` 时只保存了 `task_path`、`suggestion_path` 和 `suggestion`。
3. 刷新页面或通过分享链接恢复时，前端只拿到 session 中的 `structure_ai_reviews`，因此高级信息里的 `review.task` 变成空对象。

处理结果：

1. 后端 `POST /api/sessions/{session_id}/structure/ai-review` 持久化 `task`。
2. `GET /api/sessions/{session_id}` 和 `GET /api/sessions/{session_id}/structure` 对旧 session 做兼容：若 review 只有 `task_path` 且文件存在，自动读取 task 回填到返回 payload。
3. 后端测试覆盖新运行持久化 task，以及旧 session 通过 `task_path` 恢复 task。

验证：

```bash
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
PYTHONPYCACHEPREFIX=/tmp/paper-session-hydrate-pycache PYTHONPATH=backend conda run -n base python -m py_compile backend/app/api/sessions.py backend/test/test_parse_progress_contract.py
backend/scripts/setup_backend.sh --check
```

二次分析：高级信息是审计面板，不能只依赖即时响应。session 恢复、分享链接和规则报告页复用时，都应能从持久化 task 或 task_path 还原 AI 输入证据。

### 2026-05-08 采用 AI 复核后结构更新修正

用户在规则报告弹窗中点击“采用AI结果”后，发现论文结构似乎没有正确更新。

定位结论：

1. “采用AI结果”原来会根据 AI `verdict` 生成 decision；当 AI 返回 `suggest_change` 时，前端把采用动作保存成 `needs_revision`。
2. `needs_revision` 与“采用”语义冲突，后续结构确认/应用会阻塞或跳过 AI 的 `proposed_segments`。
3. `/api/sessions/{session_id}/structure` 已有 `structure_application.content_map_overrides/chapter_map_overrides` 时，仍返回原始 parse artifact，刷新后论文内容会回到旧结构。
4. 恢复 session 时没有把既有 `structure_confirmation.decisions` 放回前端状态，后续只改一条决策时容易丢掉全量确认上下文。

处理结果：

1. 前端“采用AI结果”固定保存为 `accepted`，并继续携带 `ai_review_suggestion`。
2. `loadStructure()` 会从后端确认记录恢复已有 decisions，确保增量采用 AI 建议时保留原全量结构确认。
3. 规则报告弹窗采用 AI 建议后，会立即提交结构确认、应用 confirmed content-map，并刷新当前结构视图。
4. 后端 `/structure` 优先返回已应用的 confirmed content-map/chapter-map，并在 `structure_sources` 中标记来源。
5. 后端增加回归测试，确认结构接口会读取 `structure_application` 的 override 产物。

验证：

```bash
PYTHONPATH=backend PAPER_WEB_TASK_BACKEND=inline conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
cd frontend && npm run smoke:workflow
```

二次分析：采用 AI 复核结果不能只是弹窗内预览。页面状态、结构确认 decision、confirmed content-map 和后续规则检查必须指向同一份结构事实。

### 2026-05-08 修复页合并对比与下载

用户要求在后端主流程不变的情况下，合并前端的“修复论文、对比报告、下载论文”，并建议“修复状态”默认折叠。

处理结果：

1. 后端 workflow 不变，仍使用既有 `/fixes/*`、`/generate`、`/preview`、`/download` 接口。
2. 顶部主流程隐藏 `generate/download` 两个 stage，只展示 `论文上传 -> 规则检查报告 -> 修复论文`。
3. 旧分享链接兼容：`stage=compare`、`stage=generate`、`stage=download` 会进入 `stage=fixes`。
4. 生成、验收、修复复跑完成后前端停留在 `fixes`，不再跳到独立“对比报告”页。
5. `FixesPage` 内嵌生成后复查与下载区域，集中展示未解决/新增问题、论文定位、下载状态和 DOCX 下载入口。
6. “修复状态”改为默认折叠的 `details`，只在 summary 上保留待处理数量和可选内容建议数量。

浏览器复核：

```text
主流程：1 论文上传 / 2 规则检查报告 / 3 修复论文
修复状态：默认折叠
修复页内展示：复查与下载、未解决与新增问题、下载状态
```

验证：

```bash
cd frontend && npm run build
cd frontend && npm run smoke:workflow
cd frontend && npm run smoke:mobile-layout
backend/scripts/setup_backend.sh --check
```

二次分析：这次只合并前端工作台视图，不改变后端任务边界。对比报告和下载不再作为主流程页面暴露，而是作为“修复论文”交付状态的一部分呈现，减少用户在最终阶段的跳转成本。

### 2026-05-08 生成稿章标题新增问题误报修复同步

用户在修复页分析 `chapter_title.style.heading_1` 时看到：论文 `202241010112-黄信霖...` 的 `第3章 系统设计` 被展示为生成后问题，失败示例同时包含 `actual=none` 和 `actual=图片位置`。

定位结论：

1. 这条不是生成稿真实新增样式错误，而是 sibling `paper-formater` 的生成后 trace 定位错误。
2. 生成稿模板使用 Word 自动编号，真实段落文本是 `系统设计` / `结论与展望`，样式是 `heading 1`。
3. 旧 trace 用源文本 `第3章 系统设计` 直接匹配生成稿文本，无法识别自动编号等价关系。
4. 目录条目曾通过 compact 匹配抢占 `系统设计` heading 块；第6章还误连到空文本图片段，才出现 `actual=图片位置`。

处理结果：

1. sibling `paper-formater` 已新增 `heading_number_normalized` trace 策略。
2. 生成后对比会按 heading 角色去掉源标题编号，再匹配生成稿的 heading 文本和样式。
3. compact fallback 增加角色/样式兼容约束，目录项不能占用 heading，普通文本不能匹配图片段。

真实 session 临时复查：

```text
block 177 第3章 系统设计 -> generated block 120 系统设计 / heading 1
block 452 第6章 结论与展望 -> generated block 372 结论与展望 / heading 1
chapter_title.style.heading_1 -> passed
```

二次分析：旧页面上的已生成 comparison artifact 不会自动变更；需要用新版 engine 重新执行生成稿规则对比，或重新生成/复查修复版论文，前端才会展示修正后的结果。

### 2026-05-08 生成稿章节与列表编号 trace 同步

用户补充要求全局 review 章节和列表编号都要处理同类问题。处理结果在 sibling `paper-formater` 完成，Web 主流程不变：

1. 章节标题继续通过 `heading_number_normalized` 识别“源文本含编号、生成稿由 Word 自动编号展示”的等价关系。
2. 列表段落新增 `list_marker_normalized`，用于识别 `body_list_group` 源文本带 `（1）/1./一、` 等编号、生成稿正文不带编号的场景。
3. trace 顺序为 `bookmark -> exact_text -> heading_number_normalized -> list_marker_normalized -> compact_text`；bookmark 仍是最高优先级。
4. 真实 session 中现有列表块目前由 bookmark 命中；新策略主要保护后续重新生成/复查时编号进入 Word 自动编号系统的情况。

验证：

```bash
cd ../paper-formater && PYTHONPATH=src conda run -n base python -m py_compile src/paper_formater/generated_format_fast.py tests/test_generated_format_fast.py
cd ../paper-formater && PYTHONPATH=src conda run -n base python -c '...manual generated_format_fast tests...'
backend/scripts/setup_backend.sh --check
```

二次分析：前端无需新增展示逻辑。生成后规则报告只消费 engine 产出的 generated content-map；只要重新执行生成稿复查，列表和章节编号归一化后的定位结果会自然反映到“修复论文”的对比结果中。

### 2026-05-08 修复页新增问题逐条复核分类

用户要求逐一复核右侧窗体中的“新增问题”是否真新增、错误检查或之前遗漏。处理结果：

1. 当前旧页面 artifact 中 8 条“新增问题”均不能判定为真实生成新增。
2. `section_title.style.heading_2`、`subsection_title.style.heading_3`、`acknowledgements_body.style.ack_body`、`acknowledgements_title.style.ack_title`、`chapter_summary.title.pattern` 属于错误检查/旧 artifact 定位问题；sibling `paper-formater` 已修正 trace 回填和自动编号 heading label。
3. `abstract_zh.content.keywords_in_abstract`、`abstract_en.content.keywords_in_abstract`、`figure_caption.numbering.figure_prefix` 属于源报告未检查同一规则导致的之前遗漏，不应标为“新增问题”。
4. 前端新增第三类状态“源稿未检查”，在修复页风险统计和问题表中与“仍未解决”“新增问题”分开展示。
5. 重新执行 generated-format 对比后，本样例临时复跑结果为 `new_failed_rule_count=0`、`source_unchecked_failed_rule_count=3`、`unresolved_rule_count=8`、`resolved_rule_count=10`。

验证：

```bash
cd ../paper-formater && PYTHONPATH=src conda run -n base python -m unittest -v tests/test_generated_format_compare.py
cd frontend && npm run smoke:generation
cd frontend && npm run smoke:workflow
cd frontend && npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：右侧窗体需要表达“风险来源”，而不是把所有生成后出现的失败都压成“新增”。真正的新增必须满足源报告已执行同一规则且未失败；源报告没跑过的规则失败，应提示用户先补齐源稿规则检查或按“源稿未检查”处理。

### 2026-05-08 主流程任务原子性检查

用户要求统一梳理主流程各任务之间的原子性。处理结果在后端完成，前端主流程不变：

1. 主流程长任务统一纳入 session workspace 串行边界：解析、规则检查、AI 规则检查、修复并复跑、生成、生成后复查、验收。
2. 结构确认应用现在也会检查活跃 workspace task，并在写 `structure_application` 时持有同一 runtime lock。
3. `parse/resume` 与其它主流程入口统一：遇到活跃 workspace task 时返回 blocked payload，方便前端任务面板展示阻塞来源。
4. 后端新增原子性契约测试，防止后续新增主流程入口绕过 workspace lock 或 active task 检查。
5. 明确单独 `generate_document` 的原子边界只到 DOCX 生成；最终交付状态仍以 `review_generated_document` 或 `apply_preview_fixes_and_rerun` 的 generated-format comparison 为准。

验证：

```bash
PYTHONPATH=backend conda run -n base python -m unittest -v backend/test/test_workflow_atomicity_contract.py
backend/scripts/setup_backend.sh --check
```

二次分析：当前 Web 主流程可以继续保持三步展示，但后端任务边界要按“工作区事实一致性”管理。凡是会改变结构、规则、生成稿或生成后对比事实的任务，都必须在同一 session workspace 互斥域内完成。

### 2026-05-08 修复页右侧新增问题缓存修复

用户反馈重跑论文生成后，右侧窗体仍显示 7 个新增问题。定位结果：

1. sibling `paper-formater` 当前生成后对比逻辑已经能把样例归类为 `new_failed_rule_count=0`，源稿未检查项不再混入新增问题。
2. 页面恢复链路读取的是 `session.generated_rule_comparison`，而真实最新结果写在 `artifacts/generated-format-comparison.json`。
3. 旧 session 缓存没有随 artifact 更新，导致右侧窗体继续显示旧的 7 个新增。

处理结果：

1. 后端 session 恢复接口新增 generated comparison hydrate，优先使用最新 artifact 回填 session 缓存。
2. 右侧窗体无需新增前端判断，刷新或分享链接恢复时即可拿到最新分类。
3. 对该现象补后端回归测试，防止生成后对比 artifact 与 session 缓存再次分叉。

验证：

```bash
PYTHONPATH=backend conda run -n base python -m unittest -v backend/test/test_workflow_atomicity_contract.py
PYTHONPATH=backend conda run -n base python -m py_compile backend/app/api/sessions.py backend/test/test_workflow_atomicity_contract.py
backend/scripts/setup_backend.sh --check
```

二次分析：这个问题不是“新增问题仍为 7”的引擎判定错误，而是恢复态缓存过期。主流程上的事实来源应以 artifact 为准，session 中的摘要只是恢复和展示缓存。

### 2026-05-08 修复页论文默认收起

用户要求论文修复页面的论文内容默认收起。处理结果：

1. 修复页嵌入式复查区域默认收起论文正文，只保留“论文”展开按钮。
2. 独立对比报告页不受影响，仍按原有桌面/移动端默认逻辑展示。
3. 前端 smoke 增加默认收起契约。

验证：

```bash
cd frontend && npm run smoke:workflow
cd frontend && npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：修复页主流程需要先呈现状态和待处理问题，论文正文是定位辅助，默认收起更符合“主流程简洁清晰、边界清晰”的 UI 目标。

### 2026-05-08 源稿未检查问题修复路径

用户询问修复页右侧窗体中“源稿未检查”的处理方式。定位结论：

1. 当前样例生成稿检查有 102 条规则结果，源稿检查报告只有 97 条规则结果。
2. `abstract_en.content.keywords_in_abstract`、`abstract_zh.content.keywords_in_abstract`、`chapter_summary.title.pattern`、`figure_caption.numbering.figure_prefix` 在生成稿失败，但源稿报告没有运行同一规则。
3. 因此这不是生成稿新增问题，而是源稿基线缺失，需要先重新检查源论文。

处理结果：

1. 修复页问题区新增“源稿未检查不是生成稿新增问题”的说明。
2. 增加“回到规则检查”入口，用户可先复跑源论文规则检查。
3. 复跑源稿规则后，再重新生成或复查修复版论文，生成后对比会基于新基线重新分类。

验证：

```bash
cd frontend && npm run smoke:workflow
cd frontend && npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：源稿未检查的修复目标不是直接改 DOCX，而是修复对比基线。Web 层只提供处理入口和说明，规则检查仍由 `paper-formater` 引擎执行。

### 2026-05-08 生成稿后置内容缺失复核

用户反馈修复页右侧窗体生成的论文目录缺少参考文献/致谢，且致谢正文仍然丢失。定位结果：

1. 当前会话生成确实使用了 `content-map.confirmed.json`，不是旧解析结果。
2. AI 复核已把 `chapter-map.confirmed.json` 拆成 `references` 与 `acknowledgements` 两个后置区域。
3. 问题在 `paper-formater` 生成器：内联切分后的致谢正文仍保留原始 `block_index=466`，但致谢区域为 `start_block=480,end_block=486`，按区间过滤会丢掉正文。

处理结果：

1. 修复点放在 `paper-formater`，Web 后端主流程不变。
2. 使用修复后的 engine 重新生成当前 session 的 DOCX，并回写 `session.generation`。
3. 直接检查生成稿 DOCX XML，目录中存在 `参考文献`、`致谢`，正文末尾存在 `致谢` 标题和 `本论文的最终完成...` 等致谢正文段落。

验证：

```bash
conda run -n base env PYTHONPATH=backend python -c '...formatter_service.generate_document(...)...'
python - <<'PY'
# inspect generated-template.docx word/document.xml for TOC and acknowledgement body
PY
```

二次分析：Web 侧要继续只消费引擎结果；这类丢正文问题属于结构确认结果与模板生成器取块策略之间的契约问题，应在 `paper-formater` 中补生成契约和回归测试。

### 2026-05-08 源稿未检查基线补齐

用户指出“回到规则检查报告重新检查源论文”只是处理入口，真正问题是源文件规则检查漏跑了右侧窗体中的部分规则。定位结果：

1. 当前源稿普通规则报告只有 97 条规则，生成稿复查报告有 102 条规则。
2. `abstract_zh.content.keywords_in_abstract`、`abstract_en.content.keywords_in_abstract`、`figure_caption.numbering.figure_prefix`、`chapter_summary.title.pattern` 被定义为 `ai_assisted`，旧 `non_ai` scope 将它们整体排除。
3. 这些规则有本地硬预筛或结构判断，不应从源稿普通基线中消失。

处理结果：

1. 修复点在 `paper-formater`：`non_ai/deterministic` scope 只排除 `ai_primary`，保留 `ai_assisted` 的本地检查结果。
2. Web 后端主流程不变，重新跑源稿规则检查和生成后对比后，当前 session 的 `source_unchecked_failed_rule_count=0`。
3. 摘要关键词和图题编号问题已重新进入“仍未解决”基线，不再停留在“源稿未检查”。

验证：

```bash
conda run -n base env PYTHONPATH=backend python -c '...run_rules(rule_scope="non_ai") and compare_generated_rules(...)...'
backend/scripts/setup_backend.sh --check
```

二次分析：Web 提供“回到规则检查报告”的入口是必要的，但基线完整性必须由 engine 的规则 scope 保证。普通源稿检查不能跳过带本地判定能力的 AI-assisted 规则。

### 2026-05-08 正文子列表解析修复记录

用户反馈当前结构解析把 block 139 的正文列表整体合并：

```text
（一）用户
（1）用户特征
```

导致一级/二级列表复用同一个 `body_list_group`。定位结果：

1. Web 只展示 engine 的 `content-map`，问题源头在 `paper-formater` 的 prose span 本地规则。
2. 旧规则找到第一个正文列表 marker 后，把后续连续列表区整体作为一个 `body_list_group`，没有拆子列表，也没有持久化 `list_level`。
3. 修复阶段如果继续按正则猜层级，会误修三级以上列表，因此修复边界必须依赖解析出的 `list_level`。

处理结果：

1. `paper-formater` 已按正文列表 marker 拆分连续列表区，当前样例临时复跑中 block 139 为 `list_level=0`，block 140/141 等子项为 `list_level=1`。
2. `content-map` 会保留 `body_list_label`、`body_list_marker_kinds`、`list_level` 和证据。
3. 模板修复器只修复明确前两级的正文列表编号样式，未知层级和三级以上保持原样。

验证：

```bash
PYTHONPATH=src conda run -n base python -m unittest -v tests/test_prose_span_resume.py tests/test_content_map_heading.py tests/test_format_rule_targets.py
backend/scripts/setup_backend.sh --check
```

二次分析：当前页面 session 的 `content-map.confirmed.json` 是旧确认产物；这次 engine 修复生效后，需要重新解析并重新确认结构，新的子列表层级才会进入规则检查、修复和生成。

### 2026-05-08 生成稿动态目录后置标题修复

用户反馈生成论文目录仍少了参考文献与致谢，但模板目录中有。定位结果：

1. 当前生成稿 XML 的静态目录段落已包含 `参考文献` 和 `致谢`。
2. 正文末尾也已生成 `参考文献` 与 `致谢`。
3. 缺失原因是动态 TOC 字段刷新：正文后置标题使用自定义样式 `参考文献标题/致谢标题`，此前没有 `outlineLvl`，而生成稿设置了 `updateFields=true`，预览器或 Word 刷新目录时会按大纲级别重建目录并排除这两个标题。

处理结果：

1. 修复点在 `paper-formater`：生成 back matter 标题段落时写入 `outlineLvl=0`。
2. 当前 session 已用修复后的 engine 重新生成。
3. 检查生成稿 DOCX XML：目录静态行仍有 `参考文献/致谢`，正文后置标题分别为 `style=参考文献标题 outlineLvl=0`、`style=致谢标题 outlineLvl=0`。

验证：

```bash
PYTHONPATH=src conda run -n base python -m unittest -v tests/test_template_toc_back_matter.py
conda run -n base env PYTHONPATH=backend python -c '...formatter_service.generate_document(...)...'
backend/scripts/setup_backend.sh --check
```

二次分析：这不是模板目录文字缺失，也不是 back matter 内容没生成，而是目录字段刷新依据没有覆盖自定义后置标题样式。后端主流程不变，目录兼容性由 engine 生成的 DOCX 结构保证。

### 2026-05-08 生成稿 3.5.1/3.5.2 VML 图片缺失修复

用户反馈右侧窗体生成的论文中，`3.5.1` 下的图片全部丢失。定位结果：

1. 当前 session 的确认版 `content-map.confirmed.json` 中，`3.5.1` 有正文 block 252 与图题 block 254，但缺少中间图片对象 block 253。
2. 源 DOCX 直接检查发现这些图片是 `w:pict/v:imagedata` 引用的 `.emf` 图片，不是普通 `w:drawing/a:blip`。
3. 因此 Web 右侧窗体不是主动丢图，而是沿用了 engine 产出的旧结构：图题存在，图片段落没有进入 `content-map`，生成器也缺少 VML 复制能力。

处理结果：

1. 修复点在 `paper-formater`：解析器支持 VML/EMF 图片段落，模板生成器支持复制并重写 VML 图片关系。
2. 当前 session 已补齐确认版结构中的缺失 `figure_body`，包括 block `253/258/262/266/270/274/278` 等，并用本地修复后的 engine 重新生成论文。
3. 生成稿检查结果显示正文位置已带回图片关系，例如 `3.5.1` 下方空图段落引用 `media/body-paragraph-253-1.emf`，`3.5.2` 下方连续引用 `media/body-paragraph-258-1.emf`、`media/body-paragraph-262-1.emf`、`media/body-paragraph-266-1.emf` 等。

验证：

```bash
conda run -n base env PYTHONPATH=/Volumes/Apple/code/tools/paper/backend:/Volumes/Apple/code/tools/paper-formater/src python -c '...formatter_service.generate_document(...content_map_overrides=current_content_map_overrides(session))...'
backend/scripts/setup_backend.sh --check
```

二次分析：右侧窗体展示的是生成稿产物，当前问题应在引擎解析和生成层修复。后续如果后端服务进程仍使用旧安装包，需要重启或重新安装本地 `paper-formater`，否则页面重新点击生成仍可能调用旧逻辑。

### 2026-05-08 论文内容导航标题展示修复

用户反馈识别目录结构中“第1章 绪论”显示成“章1”，小节名称也不符合论文标题格式。定位结果：

1. 当前 session 的 `chapter-map.json` 中第 1 章数据正确：`number=1`、`title=绪论`；小节也正确保存为 `number=1.1`、`title=研究背景与意义`。
2. 问题在前端结构树展示：旧逻辑把结构类型前缀直接拼进 label，形成 `章 1`、`节 1.1`、`小节 1.1.1`。
3. 这类技术标签不应展示给用户，论文内容导航应显示论文标题格式。

处理结果：

1. 前端章节节点显示为 `第n章`。
2. 节和小节节点显示为原始编号，不再带 `节/小节` 前缀。
3. 浏览器刷新后已验证论文内容导航显示 `第1章 绪论`、`1.1 研究背景与意义`。

验证：

```bash
npm run smoke:workflow
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：解析结构本身没有退化；这次修复保持后端和 engine 数据契约不变，只修正 Web 对 `number/title/kind` 的呈现方式。

### 2026-05-08 规则页正文同段多级列表解析修复

用户反馈新 session `a104b8b6-9d73-4042-98b4-27a079a24c8d` 的规则页右侧仍显示 `2.1.1` 中 block 139 为一个 `body_list_group`，内容同时包含：

```text
（一）用户

（1）用户特征
```

定位结果：

1. 该 session 的 `content-map.json` 中 block 139 确实是单个 `body_list_group`，`list_level` 为空，文本包含 `（一）用户`、`（1）用户特征`、`（2）核心需求`、`（二）商户` 等整段列表。
2. 根因在 `paper-formater`：上一轮只拆跨 block 的列表，这次样例是同一个 DOCX 段落 block 内有多个行首 marker。
3. Web 右侧只是展示 engine 结构结果，没有额外合并列表。

处理结果：

1. 修复 `paper-formater` 同段内正文列表 marker 切分。
2. 已用本地修复后的 engine 重跑当前 session 的结构解析和规则检查。
3. 当前 session 结构验证：
   - block 139：`list_level=0`，`label=（一）`，`text=（一）用户`
   - block 140：`list_level=1`，`label=（1）`，`text=（1）用户特征...`
   - block 141/142：继续为二级列表
   - block 143：`list_level=0`，`label=（二）`
   - block 147：`list_level=0`，`label=（三）`

验证：

```bash
PYTHONPATH=src conda run -n base python -m unittest -v tests/test_prose_span_resume.py tests/test_content_map_heading.py tests/test_format_rule_targets.py
conda run -n base env PYTHONPATH=/Volumes/Apple/code/tools/paper/backend:/Volumes/Apple/code/tools/paper-formater/src python -c '...write_content_artifacts(...); write_chapter_artifacts(...); formatter_service.run_rules(...)...'
backend/scripts/setup_backend.sh --check
```

二次分析：这类问题属于解析粒度不足，不应交给前端或规则修复阶段补猜。当前 session 已更新为新的细粒度 `content-map`，规则页刷新后应看到拆分后的正文列表结构。

### 2026-05-08 AI 复核弹窗空结果 UI 修复

用户反馈规则页右侧 AI 复核界面中，下部存在冗余的“AI 单条复核”入口；复核后没有返回内容时，窗体下方一片空白。

处理结果：

1. 前端结构复核弹窗移除可见的“AI 单条复核”标签，弹窗语义改为“结构复核”。
2. “AI 复核后”区域固定存在，保证原文、复核前、复核后三栏边界稳定。
3. 当 AI 未返回 `proposed_segments` 且无可展示证据分段时，渲染空白结果表格，列头为“片段 / 建议角色 / 归属 / 说明”，内容为“暂无 AI 复核结果。”。
4. 当前浏览器页已验证：打开 AI 复核弹窗后显示 `dialog "结构复核"`、`AI 复核后` 和空结果表格，不再出现可见的 `AI 单条复核`。

验证：

```bash
npm run smoke:workflow
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：这是纯 Web 展示体验修复，不改变后端 AI 复核接口和结构应用流程。空结果也要有稳定占位，避免用户误判为页面卡住或渲染失败。

### 2026-05-08 AI 复核采用结果端到端落盘

用户指出“采用 AI 结果”后需要同步写后端，而不是只改前端。

处理结果：

1. `paper-formater` 增加单条 AI 结构复核应用能力，写出 confirmed content/chapter map。
2. FastAPI 增加 `POST /api/sessions/{session_id}/structure/ai-review/apply`，把采用结果登记到 `session.structure_application`。
3. React 在采用 AI 结果后调用该接口，并刷新 `/structure`，确保当前页面、规则检查、修复生成共用后端结构事实。
4. 保留整份结构确认主流程不变；单条 AI 采用只是补齐“用户已确认的局部结构事实”。

验证：

```bash
PYTHONPATH=src conda run -n base python -m unittest -v tests/test_structure_derivation.py tests/test_structure_single_review.py
PYTHONPATH=backend conda run -n base python -m unittest -v backend/test/test_parse_progress_contract.py
npm run smoke:workflow
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：这是一次跨 engine/backend/frontend 的一致性修复。Web 展示可以即时反馈，但采用后的权威状态必须回到后端 artifact，否则后续生成论文仍会基于旧结构。

### 2026-05-08 生成稿图片缺失复核

用户反馈右侧窗体生成稿中 `图2.1`、`图2.2` 图片丢失，并要求逐一复核图片是否丢失。

处理结果：

1. `paper-formater` 生成后对比增加 `figure_asset_preservation`，逐个图题复核源稿图片对象是否在生成稿保留。
2. 缺失时新增问题 `figure_asset.preservation.source_image_present`，不再只依赖题注绑定规则间接暴露。
3. 当前 session 已重新写入生成后对比：`missing_generated_figure_count=12`，包括 `图2.1` 和 `图2.2`。
4. 前端对该规则按 `failure_details` 展开为逐图行，右侧窗体不再把多张缺失图片折叠成一条规则行。
5. 前端恢复流程改为以 session 中最新生成后对比为准，并标记恢复阶段加载的最近任务，避免旧任务 result 覆盖右侧窗体。

验证：

```bash
PYTHONPATH=src conda run -n base python -m unittest -v tests/test_generated_format_compare.py tests/test_vml_image_support.py
npm run smoke:workflow
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：本次丢图根因是当前 session 使用旧解析产物，旧 content-map 未识别 VML/OLE/Visio 图片。当前 analyzer 已能识别这些图片，但生成后仍需要独立图片保真复核，防止旧解析或未来解析遗漏静默进入下载稿。

### 2026-05-08 AI 复核合并正文多级列表修复

用户反馈新 session `8834a56c-09e1-47db-bfb2-20ee4a538aee` 中，右侧 AI 复核后仍未正确切分 `2.1.1` 下的多级列表：

```text
（一）用户
（1）用户特征
```

定位结果：

1. 当前基础 `content-map` 仍有一个粗粒度 block 141 `body_list_group`。
2. AI 复核返回的 `proposed_segments` 也把整个列表作为一个 `body_list_group`，`reason` 认为它是“包含二级嵌套列表”的合理结构。
3. 问题不在前端展示，而在 engine 的 AI 单条复核标准化缺少确定性兜底。

处理结果：

1. `paper-formater` 的 AI 单条复核 prompt 增加列表拆分硬约束。
2. AI 输出标准化阶段增加本地后处理：合并的 `body_list_group` 会按行首 marker 强制拆分。
3. 当前 session 的既有 AI 复核结果已重新标准化，刷新后弹窗 `AI 复核后` 已显示：
   - `（一）用户`：`0级列表`
   - `（1）用户特征`：`1级列表`
   - 后续 `（2）（3）（二）（三）` 也按层级拆分
4. 浏览器已验证弹窗中可见拆分后的 `AI 复核后` 片段。

验证：

```bash
PYTHONPATH=src conda run -n base python -m unittest -v tests/test_structure_single_review.py
backend/scripts/setup_backend.sh --check
```

二次分析：这次不是 Web 展示层问题。AI 可以辅助判断边界，但正文列表 marker 的层级规则应由 engine 标准化兜底，避免模型把“嵌套关系正确”误解为“结构项可以合并”。

### 2026-05-08 上传后自动规则检查与自动生成

用户要求新建解析流程后不再停在“手工触发规则检查”，而是自动完成：

```text
上传论文 -> 初次解析完成 -> 自动规则检查 -> 自动进入论文修复 -> 自动生成修复版论文
```

处理结果：

1. 后端已有 `auto_after_parse` 规则任务，前端在解析任务完成后会读取该自动规则任务并继续轮询。
2. `run_rules` 完成后，前端自动刷新规则报告、进入“修复论文”，并触发 `generate_document`。
3. 规则检查报告页暂时隐藏“运行 AI 检查”和“进入论文修复”，报告页只保留规则报告阅读与手动再次检查。
4. 主流程说明更新为规则报告自动交接到论文修复，生成修复版论文成为规则完成后的默认动作。

验证：

```bash
npm run smoke:workflow
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：自动链路应由任务状态驱动，而不是靠按钮串联。解析后规则任务仍由后端提交，前端只负责识别任务、轮询完成态并执行下一步交接，避免重复创建规则任务。

### 2026-05-08 当前 session 右侧新增问题清零

用户要求修复当前浏览器右侧窗体新增问题。

处理结果：

1. 根因在 `paper-formater`：生成稿正文标题 `2.1.2Vite` 缺空格，并被生成后二次解析误归为 `toc`，触发 `toc_entries.structure.generated_entries` 假新增。
2. engine 已修复标题空格规范化和目录规则目标收敛。
3. 当前 session `5190233c-ebb4-475f-917f-3a906a098576` 已重新执行生成后规则对比并刷新 session 缓存：
   - `status=generated_rules_unresolved`
   - `new_failed_rule_count=0`
   - `generated_failed_rule_count=5`
   - `new_failed_rule_ids=[]`

验证：

```bash
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline conda run -n base python -c "from app.api.sessions import _review_generated_document_action; payload=_review_generated_document_action('5190233c-ebb4-475f-917f-3a906a098576'); print(payload['comparison']['status'], payload['comparison']['summary']['new_failed_rule_count'])"
backend/scripts/setup_backend.sh --check
```

二次分析：Web 侧无需新增展示分支；只要后端 session hydrate 和当前 artifact 都读取最新生成后对比，右侧窗体会自然从“新增问题”退回到“未解决旧问题”。

### 2026-05-08 生成按钮 `[object Object]` 会话 ID 修复

用户反馈浏览器控制台出现：

```text
/api/sessions/[object%20Object]/generate?token=... 404
```

定位结果：

1. `generate(sessionId = session?.session_id)` 允许接收 `sessionId` 参数。
2. 修复页和对比页按钮使用 `onClick={onGenerate}`，React 点击时会把 MouseEvent 作为第一个参数传入。
3. MouseEvent 被模板字符串拼入 URL 后变成 `[object Object]`，导致后端查找不存在的 session 并返回 404。

处理结果：

1. `useWorkflowController.generate()` 只接受字符串 session id；非字符串参数统一回退到当前 `session.session_id`。
2. 修复页和对比/下载页生成按钮全部改为 `onClick={() => onGenerate()}`，不再透传点击事件。
3. `workflow-ui-smoke` 增加断言，固定生成按钮必须零参数调用，并检查 URL 使用 `targetSessionId`。

验证：

```bash
npm run smoke:workflow
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：这是前端事件处理边界问题，不是后端路由问题。后端 404 是正确反馈；真正需要修的是按钮回调不能把 React 事件对象当业务参数传入。

### 2026-05-08 生成前 parse_ready 门禁失败修复记录

用户反馈修复页生成 DOCX 时出现：

```text
Document is not parse_ready; refusing to generate docx.
```

定位结果：

1. Web session `5190233c-ebb4-475f-917f-3a906a098576` 的解析和规则检查均已完成。
2. 后端生成流程读取的是结构确认后的 `content-map.confirmed.json`。
3. confirmed map 中 AI 拆分出来的两个 `section:2.1` 结构项共享了同一个旧 `prose_span`，导致生成器门禁拒绝继续。

处理结果：

1. 根因修复在 `paper-formater`：AI 结构建议生成项不再继承被拆分源项的旧字符跨度。
2. 当前 session 已重新应用已接受的结构建议，`content-map.confirmed.json + chapter-map.confirmed.json` 实时门禁为 `parse_ready=true`。
3. 已从后端生成任务路径复验，任务完成且生成结果为 `generated`，`generated_count=1`，并提交了生成后复核任务。

验证：

```bash
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline conda run -n base python -c "from app.api.sessions import _generate_document_for_session, GENERATE_DOCUMENT_ACTION; from app.services.tasks import run_tracked_task; sid='5190233c-ebb4-475f-917f-3a906a098576'; task,result=run_tracked_task(GENERATE_DOCUMENT_ACTION, lambda task_id: _generate_document_for_session(sid, task_id), context={'session_id': sid}, phase=GENERATE_DOCUMENT_ACTION); print({'task_status': task.get('status'), 'result_status': result.get('status'), 'review_task_id': result.get('review_task_id')})"
backend/scripts/setup_backend.sh --check
```

二次分析：Web 层这次不需要放宽生成条件。`parse_ready` 是生成前硬门禁，正确做法是修复结构确认产物的事实来源，而不是让后端跳过门禁。

### 2026-05-08 2.1.2 内容丢失修复记录

用户反馈当前修复页中 `2.1.2` 内容丢失。定位结果：

1. session `5190233c-ebb4-475f-917f-3a906a098576` 的原始解析内容仍包含完整 `2.1.2Vite` 与 Vite 正文。
2. 丢失发生在 AI 结构确认建议落盘后：AI 给出的 split offset 不准，confirmed map 出现 `Vu` / `e 3` 断裂文本。
3. 同一源 block 被拆成多个合成项后，模板填充的 block 去重也可能跳过第二个合成段，放大为生成稿缺正文。

处理结果：

1. 根因修复在 `paper-formater`：用原文锚点校正 AI offset，把“标题 + 正文”拆成独立 heading/body，并允许同一源 block 的多个 AI 合成段参与填充。
2. 当前 session 已重新归一化结构建议，confirmed map 现在包含：
   - `subsection:2.1.1` 正文：完整 Vue/TypeScript 段落；
   - `subsection:2.1.2` 标题：`2.1.2Vite`；
   - `subsection:2.1.2` 正文：完整 Vite 段落。
3. 已重新走后端生成任务，结果为 `generated`，`generated_count=1`；生成稿抽取文本确认存在 `Vite 是新一代前端构建工具...`，生成后新增失败数仍为 `0`。

验证：

```bash
PYTHONPATH=backend:../paper-formater/src PAPER_WEB_TASK_BACKEND=inline conda run -n base python -c "from app.api.sessions import _generate_document_for_session, GENERATE_DOCUMENT_ACTION; from app.services.tasks import run_tracked_task; sid='5190233c-ebb4-475f-917f-3a906a098576'; task,result=run_tracked_task(GENERATE_DOCUMENT_ACTION, lambda task_id: _generate_document_for_session(sid, task_id), context={'session_id': sid}, phase=GENERATE_DOCUMENT_ACTION); print({'task_status': task.get('status'), 'result_status': result.get('status'), 'review_task_id': result.get('review_task_id')})"
backend/scripts/setup_backend.sh --check
```

二次分析：Web 页面无需特殊补洞；只要 confirmed map 和生成输入恢复正确，论文展示、生成 DOCX、生成后对比会读取同一份干净结构。

### 2026-05-08 Section 复核覆盖全部子内容记录

用户指出：对 `2.1 前端技术栈` 做 AI 复核时，应包括 `2.1` 下面所有内容，而不是只复核某个局部段落。

处理结果：

1. 根因修复在 `paper-formater`：单项结构复核 task 的 block range 改为递归合并当前节点及其子节点范围。
2. 对 section 目标，AI evidence packet 会覆盖该 section 下所有 subsection 标题和正文。
3. 当前 session `5190233c-ebb4-475f-917f-3a906a098576` 已验证 `chapters[1].sections[0]` 即 `2.1 前端技术栈` 的复核范围：
   - `block_range=[92,97]`
   - 包含 `2.1.1`
   - 包含 `2.1.2Vite`
   - 包含完整 Vite 正文
   - 不包含下一节 `2.2`

验证：

```bash
PYTHONPATH=paper-formater/src python3 - <<'PY'
from pathlib import Path
from paper_formater.structure_single_review import build_single_structure_review_task
session_id = "5190233c-ebb4-475f-917f-3a906a098576"
task = build_single_structure_review_task(
    Path("paper/backend/.data/sessions") / session_id / "artifacts",
    target={"source": "chapter_map", "path": "chapters[1].sections[0]", "target_type": "section"},
)
print(task["target"]["block_range"])
PY
backend/scripts/setup_backend.sh --check
```

二次分析：Web 侧继续发送 section 节点目标即可；复核上下文完整性由 engine 保证。

### 2026-05-08 Chapter skeleton 约束 content-map 记录

用户指出：`2.1.2Vite` 单独一行且已在 `chapter-map` 中识别为三级标题，因此应先用章节骨架约束正文结构，而不是依赖 AI 复核后修正。

处理结果：

1. 根因修复在 `paper-formater`：新增 `chapter-map.title_block` 反向约束 `content-map` 的 reconciliation。
2. 解析流程中 `write_chapter_artifacts()` 生成 `chapter-map` 后，会把已确认的 heading block 作为硬边界回写 `content-map.json` 和 `content-map.md`。
3. 当前 session `5190233c-ebb4-475f-917f-3a906a098576` 的原始 `content-map.json` 已修正：
   - block `96` 为 `subsection_heading / subsection:2.1.2 / 2.1.2 Vite`
   - block `97` 为 `subsection_body / subsection:2.1.2`
   - `parse_ready=True`

验证：

```bash
PYTHONPATH=src conda run -n base python -m unittest -v tests.test_content_map_heading
backend/scripts/setup_backend.sh --check
```

二次分析：这是“chapter skeleton first”重构的第一步。Web 不需要补逻辑；刷新结构/重新规则检查时会读取修正后的 engine 产物。

### 2026-05-08 Chapter skeleton reconciliation 进度记录

继续完善 skeleton-first 过渡实现。`paper-formater` 现在不仅会用 `chapter-map.title_block` 回写 `content-map`，还会在解析进度和返回 summary 中暴露修正计数。

新增可观测字段：

1. `chapter_heading_reconciliation_split_item_count`
2. `chapter_heading_reconciliation_restored_heading_count`

这些字段会出现在 `content_map_done`、`chapter_map_done`、`parse_artifacts_ready` 任务进度里，也会进入 `parse_document.summary.chapter_heading_reconciliation` 和 `content-map-batch.json`。

验证：

```bash
PYTHONPATH=src conda run -n base python -m unittest -v tests.test_parse_progress_contract tests.test_structure_contract tests.test_content_map_heading
backend/scripts/setup_backend.sh --check
```

二次分析：Web 页面暂时不需要新增交互，但后续任务状态栏可以直接展示“章节骨架恢复标题边界数”，便于解释为什么 content-map 在 chapter-map 后发生了变化。

### 2026-05-08 前端展示 skeleton reconciliation 计数

继续完善 chapter skeleton first 过渡实现。上一轮 engine 已经在解析进度中暴露：

1. `chapter_heading_reconciliation_split_item_count`
2. `chapter_heading_reconciliation_restored_heading_count`

本轮把这两个字段接到 Web 可见层：

1. `TaskStatusPanel` 的任务进度事实新增“骨架拆分”“恢复标题”。
2. `StructurePage` 顶部解析状态事实同步显示这两个计数。
3. 后端 parse progress 测试固定这两个字段会被 task progress 持久化。
4. 移动端 smoke 固定任务事实区包含 reconciliation 字段，避免后续 UI 清理时误删。

验证：

```bash
npm run smoke:mobile-layout
npm run build
PYTHONPYCACHEPREFIX=/tmp/paper-pycache PYTHONPATH=backend:../paper-formater/src conda run -n base python -m unittest -v backend.test.test_parse_progress_contract
backend/scripts/setup_backend.sh --check
```

二次分析：Web 现在不只是“解析完成/失败”，还能解释章节骨架对 content-map 做了多少确定性修正。后续如果用户看到结构变动，可以从任务面板直接看到恢复标题数量。

### 2026-05-09 结构 AI 复核采用后自动流转

用户要求结构复核采用 AI 结果后，自动进入规则检查，并在规则检查后自动进入论文生成。

已完成：

1. 后端单条 `structure/ai-review/apply` 在结构 gate ready 后自动提交 `run_rules`。
2. 前端采用 AI 结果后会记录自动规则任务，任务完成后沿用既有自动链路进入“修复论文”并触发 `generate_document`。
3. 普通结构确认应用 ready 后也自动触发规则检查，避免同一结构确认流程有两套交接行为。
4. 自动规则任务新增 trigger：`auto_after_structure_ai_review_apply`。

验证：

```bash
npm run smoke:workflow
npm run build
PYTHONPYCACHEPREFIX=/tmp/paper-pycache conda run -n base python -m unittest backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_ai_review_auto_submits_rules_when_gate_ready backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_ai_review_persists_backend_overrides
backend/scripts/setup_backend.sh --check
```

二次分析：结构 AI 复核采用后的下一步应是任务链推进，而不是让用户再手工点规则和生成。规则判定与论文生成仍由 engine/backend task 执行，前端只追踪任务并切换主流程。

### 2026-05-09 主流程规则检查并入 AI

用户要求规则检查阶段自动加入 AI 检查，论文生成后的规则再次检查也加入 AI 检查，同时保持顺利执行时自动进入下一步。

已完成：

1. 后端 `run_rules` 默认执行 `rule_scope=all` 且 `use_ai=true`，主流程规则报告包含 AI 规则结果。
2. 修复后重新生成、单独生成后的生成稿复核都改为 `use_ai=true`。
3. 前端任务面板将 `run_rules` 展示为“检查格式与 AI 规则”，自动交接逻辑不变。
4. 顺利路径仍为：规则检查完成 -> 自动进入修复论文 -> 自动生成论文 -> 自动复核生成稿。

验证：

```bash
npm run smoke:workflow
npm run build
PYTHONPYCACHEPREFIX=/tmp/paper-pycache conda run -n base python -m unittest backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_parse_success_auto_submits_independent_rules_task backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_parse_success_runs_structure_ai_review_before_rules_when_enabled backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_ai_review_auto_submits_rules_when_gate_ready backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_run_rules_worker_action_writes_session_and_sanitizes_dispatch backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_fix_rerun_worker_action_writes_session_and_sanitizes_dispatch backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_generate_and_review_tasks_expose_stage_events
backend/scripts/setup_backend.sh --check
```

二次分析：AI 规则现在属于默认质量门。只要 AI provider、结构 gate 和规则任务本身顺利完成，前端继续自动推进；如果 AI 调用失败或 gate 阻断，任务和报告会停下来暴露原因。

### 2026-05-09 自动执行流程 review 与补丁

本轮梳理自动主流程，并按代码 review 结果补齐两个交接缺口。当前顺利路径应为：

```text
上传论文
-> parse_document 结构解析
-> run_structure_ai_review_batch 结构 AI 复核（受 PAPER_WEB_STRUCTURE_AI_REVIEW_ENABLED 控制）
-> run_rules(rule_scope=all, use_ai=true) 格式规则与 AI 规则检查
-> generate_document 生成修复版论文
-> review_generated_document 生成稿验收、规则复核、AI 复核与源/生成对比
-> generated_rule_comparison 最终问题列表
```

review 结论：

1. 后端主链路已经采用独立 task 串联，且 `parse_document`、`run_structure_ai_review_batch`、`run_rules`、`generate_document`、`review_generated_document` 共享 session 工作目录互斥锁，避免同一工作目录并发写产物。
2. 规则检查和生成稿复核当前不是拆成“普通规则 task + AI 规则 task”，而是在同一个 `run_rules` / `review_generated_document` 中以 `use_ai=true` 合并执行。这是当前最小实现，任务列表更短，但 AI 慢时整个规则任务会一起等待。
3. 已修复前端自动追踪缺口：结构 AI 复核开启后，解析任务返回 `auto_structure_ai_review_task_id`，前端现在会先追踪结构复核 task，再从结构复核结果中追踪 `auto_rules_task_id`，避免漏掉规则检查完成后自动生成。
4. 已修复人工结构确认交接缺口：`structure-confirmations/apply` 在结构 gate ready 后会返回 `gate_status=ready` 并自动提交 `run_rules`，与采用结构 AI 建议后的行为保持一致。
5. 当前最终问题列表仍以后端 `generated_rule_comparison` 为准；前端只展示“已解决、仍未解决、新增、源稿未检查”等对比语义，不解释规则判定本身。

验证：

```bash
npm run smoke:workflow
npm run build
PYTHONPYCACHEPREFIX=/tmp/paper_backend_pycache PYTHONPATH=/Volumes/Apple/code/tools/paper/backend conda run -n base python -m unittest \
  paper.backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_parse_success_runs_structure_ai_review_before_rules_when_enabled \
  paper.backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_ai_review_auto_submits_rules_when_gate_ready \
  paper.backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_confirmation_auto_submits_rules_when_gate_ready \
  paper.backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_generate_and_review_tasks_expose_stage_events
backend/scripts/setup_backend.sh --check
```

二次分析：自动流程现在更接近“用户上传后等待最终报告”的产品形态。后续如果要把 AI 检查拆成可见子任务，应先定义报告合并与旧问题清理策略；当前实现优先保证同一工作目录串行、最终报告可对比、前端不会漏追踪任务。

### 2026-05-09 URL stage 优先恢复

用户反馈链接已经携带 `stage`，不应再自动进入最近一次历史规则报告页，而应按 URL 中的 `stage` 和 `session_id` 展示。

已完成：

1. 前端恢复共享链接时，若 URL 只有 `document_id` 而没有 `session_id`，只恢复文档与历史列表，不再自动选择最近 session。
2. URL 明确带 `stage` 时，不再用本地缓存的 stage 覆盖当前链接意图。
3. 从 session 恢复出来的最近历史任务只用于展示和轮询，不再触发“历史任务 completed -> 自动跳转/生成”的副作用。
4. 仍保留用户上传重复文件后进入最近历史报告的产品入口，该行为属于上传动作，不属于共享链接恢复。

验证：

```bash
npm run smoke:workflow
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：共享链接恢复应是幂等读操作，不能消费历史任务的 completed 状态。后续自动推进只应来自本次页面内新提交或仍在运行的任务。

### 2026-05-09 上传后不自动进入历史报告

用户要求上传论文后，如果该论文已有历史执行记录，也不再自动跳转最近记录。

已完成：

1. 上传论文后仍会刷新历史检查报告列表，但不会自动选择最近 session。
2. 重复文件或已有历史记录时，页面停留在“论文上传”，提示用户从历史检查报告中选择或新建检查报告。
3. 保留历史列表手动选择入口，避免误进入旧规则报告或旧修复结果。

验证：

```bash
npm run smoke:workflow
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：上传动作应只完成“文件选择/历史发现”，不应替用户决定使用哪一次历史执行。历史 session 的进入必须由 URL `session_id` 或用户点击历史报告触发。

### 2026-05-09 规则页再次检查先刷新结构阻断

用户反馈规则检查报告页点击“再次检查”后未执行 AI 规则。定位结果：当前 session 仍处于 `structure_ai_review_gate` 阻断状态，`/rules/run` 会在规则引擎前直接返回 `rules_blocked_by_structure_ai_review`，因此既不会执行普通格式规则，也不会执行 AI 规则。

已完成：

1. `/api/sessions/{session_id}/rules/run` 在发现结构 AI gate 未 ready 时，不再提交空转的 `run_rules`。
2. 该接口会先提交 `run_structure_ai_review_batch`，返回 `rerouted_from=run_rules`、`rerouted_to=run_structure_ai_review_batch`。
3. 结构复核通过后沿用既有自动链路提交 `run_rules(rule_scope=all,use_ai=true)`，确保 AI 规则进入主流程。
4. 新增后端契约测试固定“规则页再次检查遇到结构阻断时先重跑结构复核”的行为。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-pycache conda run -n base python -m unittest backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_run_rules_reruns_structure_ai_review_when_structure_gate_is_blocked backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_run_rules_worker_action_writes_session_and_sanitizes_dispatch
backend/scripts/setup_backend.sh --check
```

二次分析：AI 规则没有执行不是 `run_rules` 默认参数问题，而是旧结构阻断 gate 提前拦截。规则页的“再次检查”应能刷新上游结构 gate；只有结构 gate 通过后，格式规则与 AI 规则才有可靠输入。

### 2026-05-09 结构解析/AI 复核中禁用规则检查

用户要求结构解析、AI 结构复核过程中，规则检查应处于不可用状态。

已完成：

1. 前端工作流状态新增 `isParseTaskRunning` 和 `isStructureAiReviewTaskRunning`。
2. 顶部主流程“规则检查报告”入口在结构解析或结构 AI 复核运行中禁用。
3. 规则报告页“开始检查/再次检查”按钮在结构解析或结构 AI 复核运行中禁用，并显示具体原因。
4. `workflow-ui-smoke` 增加状态与文案契约断言。

验证：

```bash
npm run smoke:workflow
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：后端已能阻断并发任务，但 UI 也必须提前表达不可用状态，避免用户在结构输入尚未稳定时误触规则检查。

### 2026-05-09 批量结构复核采用 AI 结果走后端合并

用户指出批量 AI 复核发现问题后，采用 AI 结果应走 AI 合并流程，并补测试，避免与单条复核采用流程不一致。

已完成：

1. 前端结构复核弹窗的“采用AI结果”统一直接调用 `/structure/ai-review/apply`。
2. 不再先走前端本地结构预览和结构确认提交分支，避免批量 issue 与单条复核采用路径不一致。
3. 弹窗文案改为“后端合并并刷新结构”，明确采用后会刷新结构并继续后续检查。
4. 新增后端契约测试，固定批量 `chapter_structure_ai_review_batch` 产物也会调用同一 `formatter_service.apply_structure_ai_review`，合并 overrides 并解除 gate。
5. `workflow-ui-smoke` 固定前端采用 AI 结果走后端持久化 apply 的契约。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-pycache conda run -n base python -m unittest backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_batch_structure_ai_review_uses_same_backend_merge_flow backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_ai_review_persists_backend_overrides
npm run smoke:workflow
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：批量和单条可以有不同的发现来源，但“采用 AI 结果”必须进入同一个后端合并/override/gate 更新流程；否则用户处理了批量阻断项，后续规则检查仍可能读取旧结构。

### 2026-05-10 规则报告透出结构上下文来源

继续按新解析结构主线完善后续规则分析流程。engine 已经在规则报告中写入 `structure_context_summary`，但 Web 后端合并普通规则与 AI 规则批次时没有保留 `structure_context_counts`，导致前端无法判断本次规则检查和 AI 规则到底消费的是 confirmed structure tree、parsed structure tree，还是旧的 content/chapter map 投影。

已完成：

1. 后端 `_combined_rule_batches()` 合并普通规则批次与 AI 规则批次时保留并累加 `structure_context_counts`。
2. 新增后端契约测试，固定非 AI 与 AI 两个批次合并后仍能看到 confirmed structure tree 的计数。
3. 规则报告页增加一行轻量提示：`规则结构来源：已确认结构树 / 解析结构树 / 兼容 content-map / chapter-map`。

验证：

```bash
PYTHONPYCACHEPREFIX=/tmp/paper-structure-context-web-pycache PYTHONPATH=backend conda run -n base python -m unittest -v backend.test.test_rule_report_paths
npm run build
backend/scripts/setup_backend.sh --check
```

二次分析：这一轮不把 Web 层变成结构解释器，只展示 engine 已经产出的结构上下文摘要。这样能快速发现“AI 规则是否真的基于确认后的结构树执行”，同时保持规则语义仍在 `paper-formater` 内。

### 2026-05-10 结构复核差异与规则阻断联动复用

当前状态判断：单项复核与规则报告仍走同一后端语义链路，本轮补齐“结构复核对比结果”与“规则阻断提示”的链路可见性，避免再次出现只显示 JSON 不便操作的问题。

已完成：

1. 后端 `sessions.py` 与 `parse_tasks.py` 持久化 `structure_review_adjustment`，并按 `review_id` 收敛到会话字段 `structure_review_adjustments`，用于规则页定位与统计。
2. 后端 `rules.py` 在规则报告注入 `structure_ai_review_adjustment` 与 `structure_review_totals`，并为阻断 issue 补齐 `structure_review_hint`，支持用户从规则列表直接理解结构复核优先级。
3. 前端 `StructureReviewPage.tsx` 修正 “结构树对比建议” JSX 绑定错误并补全 `deriveStructureCompareAction`，支持 `same/changed/blocked/unknown` 不同动作建议显示。
4. 前端 `RuleReportDrilldown.tsx` 增加 `StructureReviewHint` 展示区域；issue 点击仍保持问题列表联动，不改变底层修复语义。

验证：

```bash
npm run build
npm run smoke:workflow
backend/scripts/setup_backend.sh --check
```

二次分析：本轮仍保持语义边界：Web 只做提示和流程闭环；AI 判定与规则再跑仍通过 `paper-formater` + FastAPI 编排执行。下一步建议聚焦 `structure_tree_compare` 字段契约（`same/changed` 语义与规则建议动作映射）与对应 smoke 断言常量化。

### 2026-05-20 自动规则检查后的生成编排下沉

针对 session `f4f8352a-3b61-407c-9d70-db46a69a273c` 停在规则报告页的问题，定位到主流程推进依赖前端 `useEffect`：自动结构复核触发的 `run_rules` 完成后，前端会提交生成任务；但直接打开分享链接或刷新恢复时，最新完成任务会被标记为 restored，副作用被抑制，导致流程停在 `rules_ready`。

已完成：

1. 后端 `run_rules` 增加自动触发来源识别，仅对 `auto_after_parse`、`auto_after_structure_ai_review_passed`、`auto_after_structure_confirmation_apply` 这类自动规则任务继续提交 `generate_document`。
2. 手动运行规则保持原行为，不在后端强制生成，避免改变人工复跑规则的语义。
3. `parse_tasks._submit_auto_rules_task()` 将 trigger 传递给规则任务，保证文件队列/worker 重放也能恢复完整自动流程。
4. 增加后端任务契约测试，固定自动规则任务完成后会提交生成任务，并记录 `rules_auto_generate_submitting/submitted` 进度事件。

验证：

```bash
conda run -n base python -m unittest backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_run_rules_worker_action_writes_session_and_sanitizes_dispatch backend.test.test_task_timeline_contract.BackendTaskTimelineContractTests.test_auto_run_rules_submits_generate_task_after_rules_ready backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_parse_success_runs_structure_ai_review_before_rules_when_enabled backend.test.test_parse_progress_contract.BackendParseProgressContractTests.test_apply_structure_confirmation_auto_submits_rules_when_gate_ready
python -m py_compile backend/app/api/rules.py backend/app/services/parse_tasks.py backend/test/test_task_timeline_contract.py backend/test/test_parse_progress_contract.py
backend/scripts/setup_backend.sh --check
```

二次分析：关键流程推进不能依赖前端恢复时的副作用。前端可以继续展示和补偿，但自动工作流的下一步任务提交必须由后端任务编排持久化，才能保证分享链接、刷新、worker 重放和无前端在线时行为一致。

### 2026-05-20 本地论文历史列表

针对“曾经上传的论文可从列表选择”的需求，新增浏览器本地论文历史索引。该索引只保存可恢复的论文元数据，不缓存 Word 文件本体，也不新增服务器全局文档列表，避免扩大文档可见范围。

已完成：

1. 前端新增 `paper-web-document-history-v1` localStorage 索引，记录 `document_id`、`filename`、`sha256`、`share_token`、最近 session、最近状态和打开时间。
2. 上传成功、打开分享链接恢复、加载论文 session、选择历史报告时都会更新本地历史。
3. 上传页新增“曾经上传的论文”列表，可选择论文加载其历史检查报告，也可仅从本地历史移除记录。
4. 选择历史论文时使用该论文自己的 `share_token` 调用后端；若记录失效或 token 不可用，会标记记录失效并提示重新上传。
5. 不改变现有上传后自动新建检查报告、选择历史 session、分享链接恢复流程。

验证：

```bash
cd frontend
npm run smoke:workflow
npm run build
```

二次分析：这是前端本地索引能力，不是服务端文档检索能力。后端仍只通过已知 `document_id + share_token` 访问文档，符合当前分享权限模型。

### 2026-05-20 本地论文历史容错修正

针对代码 review 发现的历史缓存脆弱点，本轮把“本地历史”明确收敛为非阻断便利功能：缓存写入失败不能影响上传/恢复，历史论文恢复不能把后端会话加载失败伪装成“没有历史报告”。

已完成：

1. `localStorage` 写入失败时静默降级，避免隐私模式、容量限制等浏览器异常中断主流程。
2. 从历史论文恢复时，文档记录与 session 列表必须都加载成功；404、not found 或 token 失效才标记该历史项失效。
3. 已标记失效的历史项仍允许点击重试，避免一次瞬时网络失败导致用户无法恢复论文。
4. 新增 `smoke:document-history`，固定历史写入、去重、失效标记、移除与写入失败降级行为。

验证：

```bash
cd frontend
npm run smoke:document-history
npm run smoke:workflow
npm run build
cd ..
conda run -n base backend/scripts/setup_backend.sh --check
```

二次分析：历史列表不是权威数据源，不能参与任务状态判定；它只负责提供最近访问入口，真正的可恢复性仍由后端 `document_id + share_token` 与 session 查询结果决定。

### 2026-05-22 单条结构复核通过后同步清理阻断 gate

排查 session `6701a864-1598-4c8b-9c3d-954e8fdff30e` 的结构复核列表后确认，5.4.1 与 5.5.1 单条复核重跑后已返回 `diffs=[]` 且 `requires_user_confirmation=false`，但后端只保存新的单条复核结果，没有同步从 `structure_ai_review_gate.issues` 移除旧阻断项，导致前端列表继续展示陈旧问题。

已完成：

1. 单条结构复核结果保存时，如果结果不再需要人工确认，立即按 `review_id` 清理结构复核 gate 中对应 issue。
2. 保留仍需人工确认的复核项，不改变需要人工处理的结构阻断语义。
3. 新增后端契约测试，固定“旧 gate 阻断项经过单条复核转为无需确认后自动变为 ready”的状态流。

验证：

```bash
conda run -n base python -m pytest backend/test/test_parse_progress_contract.py::BackendParseProgressContractTests::test_single_structure_ai_review_persists_on_session backend/test/test_parse_progress_contract.py::BackendParseProgressContractTests::test_single_structure_ai_review_resolves_gate_when_confirmation_no_longer_required backend/test/test_parse_progress_contract.py::BackendParseProgressContractTests::test_apply_structure_ai_review_persists_backend_overrides -q
backend/scripts/setup_backend.sh --check
```

结果：相关 3 个后端契约测试通过，后端 setup/engine contract 检查通过。

### 2026-05-22 生成稿专属图片环绕修复展示

根据 engine 侧约束，`wrapSquare` 四周型图片不能在上传原稿或结构事实层直接改为嵌入型，否则会改变原文档排版位置；该转换只允许发生在生成 DOCX 写出阶段。

已完成：

1. 修复页将 `generation_only` 预览项单独计入“生成稿修复”，不再归入“未能修复”。
2. 生成稿修复说明明确“不回写源稿或结构事实”，与 engine 的 generation-only 修复车道保持一致。
3. 修复状态网格改为自适应列数，避免新增状态分组后布局挤压。

验证：

```bash
cd frontend
npm run smoke:workflow
npm run build
```

结果：工作流 smoke `11 workflow smoke checks passed`，前端 production build 通过。

### 2026-05-22 历史检查报告恢复性能优化

排查历史 session 恢复慢的问题后确认，瓶颈不在前端 localStorage：本地历史只保存精简 document/session 元数据。慢点来自后端文件存储缺少索引：

1. `/api/documents/{document_id}/sessions` 会遍历全部 session JSON，并对每个文件完整 `json.loads`。
2. `/api/sessions/{session_id}/tasks` 会遍历全部 task JSON，并对每个文件完整 `json.loads`。
3. 当前本地 `.data` 已有 436 个 session、1657 个 task；session 目录约 5.4G，task 目录约 1.2G，大型 AI 任务 JSON 单文件可超过 10MB。

已完成：

1. session 列表扫描先读取 JSON 前 64KB，命中 `document_id` 后才完整解析对应 session。
2. task timeline 扫描先读取 JSON 前 64KB，命中 `session_id` 后才完整解析对应 task。
3. 新增后端性能契约测试，使用无关的大型损坏 JSON 固定“无关大文件不能被完整解析”的行为。

验证：

```bash
cd backend
conda run -n base python -m pytest test/test_history_restore_performance_contract.py -q
conda run -n base python -m pytest test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_session_task_timeline_requires_token_and_hides_result_by_default -q
conda run -n base bash scripts/setup_backend.sh --check
```

结果：新增测试 `2 passed`，timeline 契约测试 `1 passed`，后端 setup/engine contract 检查通过。本地复测 `910d5706-2565-4645-a92b-541e4f08228e`：tasks 接口约 `3.99s -> 0.24s`，document sessions 接口约 `4.25s -> 0.80s`。剩余恢复成本主要来自 session summary 和 structure payload 本身较大。

### 2026-05-22 恢复接口轻量化与详情懒加载

继续分析大 session 恢复性能后确认，`/api/sessions/{session_id}` 和 `/api/sessions/{session_id}/structure` 的主要体积不是结构树，而是完整 session 中重复携带 `structure_ai_review_gate`、`structure_ai_reviews`、`generated_rule_comparison` 和生成摘要大对象。

已完成：

1. session summary 和 structure 接口默认返回轻量 session：保留状态、阶段、路径、规则/生成/结构复核摘要，不再返回完整 `structure_ai_reviews`、完整 gate raw 证据、完整 generated comparison。
2. `chapter_structure_phase.gate` 改为摘要 gate，只保留计数和可展示 issue 摘要，不嵌入完整 AI 证据。
3. 新增 `/api/sessions/{session_id}/structure/reviews/{review_id}`，结构复核详情打开时再按需拉完整 review。
4. 新增 `/api/sessions/{session_id}/generated-comparison`，生成稿问题明细只在修复/生成页面需要时按需加载。
5. 前端打开结构复核详情时懒加载 review；恢复 fixes/generate 相关页面时再加载完整 generated comparison。

验证：

```bash
cd backend
conda run -n base python -m pytest test/test_history_restore_performance_contract.py -q
conda run -n base python -m pytest test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_session_task_timeline_requires_token_and_hides_result_by_default -q
conda run -n base bash scripts/setup_backend.sh --check
cd ../frontend
npm run smoke:workflow
npm run build
```

结果：后端性能契约测试 `3 passed`，timeline 契约测试 `1 passed`，后端 setup/engine contract 检查通过，前端 smoke `11 workflow smoke checks passed`，前端 build 通过。本地复测大 session `910d5706-2565-4645-a92b-541e4f08228e`：session summary 约 `9.3MB -> 24KB`，structure 约 `14.1MB -> 341KB`，完整 generated comparison 详情接口约 `2.26MB` 且只在需要时加载。

### 2026-05-28 生成稿复检问题列表恢复

回归 `real.txt` 新增 fixes 链接 `5dc817de-92c9-49d8-b265-831a309425ef` 后确认：生成稿规则复检本身已发现 `formula_caption.numbering.chapter_sequence`，但 session 恢复摘要把 `remaining_action_queue` 压缩为计数，导致修复页首屏可能看不到“自动修复但仍未解决”的生成稿问题。

已完成：

1. 后端 session summary 在继续保持轻量化的同时，保留 generated comparison 的展示必要明细。
2. 前端 fixes 队列刷新时同步完整 session 到 `generated` 状态，避免只使用压缩摘要。
3. 前端 smoke 固定 `manual_resolution_plan.clear` + 自动修复型 unresolved 问题仍显示为问题行。

验证：

```bash
cd /Volumes/Apple/code/tools/paper/frontend
npm run smoke:generation
npm run build
cd /Volumes/Apple/code/tools/paper
conda run -n base python -m unittest backend.test.test_history_restore_performance_contract backend.test.test_fixes_contract
backend/scripts/setup_backend.sh --check
```

结果：前端 generation smoke 和 build 通过；后端 5 项契约测试通过；后端 setup/engine contract 检查通过。

### 2026-05-28 fixes 页摘要关键词章节定位兜底

回放真实链接 `document_id=c6a8e73af579a6c1` / `session_id=2a12ac37-e2e7-49d1-9357-3dd10245d20b` 的 fixes 阶段后确认：源规则报告已经有 `英文摘要 / 行 73 / block 73`，但历史 `generated-format-comparison.json` 是早于关键词 target 修复生成的，`resolved_rules` 里仍保留旧的 `abstract_en_keywords_target_not_found` 且 `failure_details=[]`。前端生成稿复检表只能从 comparison item 推导位置，于是掉到 `未提供章节定位`。

处理：前端展示层不解析 failure 字符串，不补 engine 规则语义；仅在 comparison item 已提供 `node_id=abstract_en_keywords`、`abstract_en_body` 等摘要节点时，用现有 UI label 兜底显示 `位置：英文关键词/英文摘要`，target 也显示 `结构范围：英文关键词/英文摘要`。如果同时有真实 block 证据，仍保留 `位置：块 N`。

验证：

```bash
node frontend/test/generation-lib-smoke.mjs
cd frontend && npm run build
backend/scripts/setup_backend.sh --check
```

结果：真实 `2a12ac37...` 的旧 comparison artifact 经当前前端映射后，`abstract_en.format.keyword_separator` 与 `abstract_en.spacing.blank_line_before_keywords` 显示为 `位置：英文关键词`，不再出现 `未提供章节定位` 或 `章节：未定位`。

### 2026-05-29 结构 AI 一键采用后的历史确认阻断收敛

回放真实结构复核 session `cc570d5b-6000-45b5-96ff-366c1f9050b2` 后确认：一键采用 AI 结构后，当前 `structure_ai_review_gate` 已经 `ready` 且 issue 数为 0，但 `structure-confirmation.json` 仍按历史 review item 统计为 `review_item_count=6 / covered=5 / uncovered=1`，导致前端继续看到 1 个结构阻断。

处理：后端 `confirm_structure` 在写 session 状态前会先根据 accepted decision 清理当前 `structure_ai_review_gate`，然后只在“当前 gate 已 ready、唯一 blocker 是 `structure review items remain unconfirmed`”时，把 session-facing confirmation 摘要收敛为 `gate_status=ready`。engine artifact 不被改写，前端仍只展示后端提供的状态，不推断结构语义。

验证：

```bash
PYTHONPATH=backend python -m pytest backend/test/test_parse_progress_contract.py -k "confirm_structure_acceptance_resolves_structure_ai_review_gate or confirm_structure_reconciles_stale_uncovered_review_item_after_ai_apply" -q
python -m py_compile backend/app/api/sessions.py backend/test/test_parse_progress_contract.py
backend/scripts/setup_backend.sh --check
```

结果：新增回归覆盖 `holistic:para-0323` 已采用、剩余 5 项 accepted 后 confirmation artifact 仍报告历史未覆盖项的场景；session 状态收敛为 `structure_confirmed`，结构 gate/confirmation 均为 `ready`，不再暴露 1 个虚假阻断。

### 2026-05-29 历史结构复核问题列表恢复

review 加载历史 session 后问题列表为空的根因在恢复轻量化边界：`/api/sessions/{session_id}` 按设计不返回完整 `structure_ai_reviews`，`/api/sessions/{session_id}/structure` 只为当前 `gate.issues` 生成 compact previews。历史 session 如果已经把 `structure_ai_review_gate` 收敛到 `ready` 且 `issues=[]`，但仍保留可展示的 stored review 记录，前端就没有 `structure_ai_review_previews` 来构造列表。

处理：后端 `/structure` 在保持 session summary 轻量的前提下，继续优先返回 gate issue 对应 previews，并在剩余容量内从 stored `structure_ai_reviews` 补齐最多 50 条 compact preview。完整 AI review 仍只通过 `/structure/reviews/{review_id}` 按需读取；前端不解析 session 大对象，也不推断结构语义。

验证：

```bash
python -m pytest backend/test/test_history_restore_performance_contract.py::HistoryRestorePerformanceContractTests::test_structure_restore_previews_stored_reviews_when_gate_issues_are_empty -q
python -m pytest backend/test/test_history_restore_performance_contract.py -q
node frontend/test/structure-lib-smoke.mjs
backend/scripts/setup_backend.sh --check
```

结果：新增回归证明 gate issues 为空、stored review 存在时，`/structure` 返回 compact `structure_ai_review_previews`，但 `/api/sessions/{session_id}` 仍不暴露完整 `structure_ai_reviews`；恢复性能边界和前端列表入口同时保留。

### 2026-05-29 结构页解析维护入口收敛

结构解析页原本同时展示 `刷新解析` 和 `继续解析`，但两者语义不同：`刷新解析` 只是重新读取当前 session 的 `/structure` 结果，`继续解析` 会提交 `/parse/resume` 续跑任务。把它们并排放在主结构页会让普通刷新、失败恢复和重新执行混在一起。

处理：

1. 结构页只保留 `刷新解析`，并限定在结构 payload 缺失、解析任务已完成但结构尚未加载、或解析任务仍 active 且前端没有自动刷新时显示。
2. 删除结构页 `继续解析` 按钮和 `onResumeParse` 属性传递。
3. 保留前端 controller 的 `resumeParse()` 与后端 `POST /api/sessions/{session_id}/parse/resume`，作为后续统一错误重试入口的底层动作。

统一出错重试入口设计约束：

1. 入口位置应归一到全局任务/错误区域，而不是散落在结构、规则、修复、生成页面。
2. 入口只展示当前最合适的一个主动作：刷新当前 artifact、重试失败 task、继续解析、重新运行结构 AI、重新运行规则、重新生成、或回到上传/历史选择。
3. 页面内只保留状态解释和局部只读刷新；会启动任务的恢复动作统一由任务/错误入口发起。
4. 动作来源必须来自 backend/task/session 状态，不由 React 解析 engine 语义；前端只做状态到动作的映射。
5. 下一步实现应先抽出 `WorkflowRecoveryAction` 描述模型，再把 `resumeParse()`、`retryStructureAiReview()`、`runRules()`、`generateDocument()` 等挂到同一个 action renderer。

验证：

```bash
node frontend/test/workflow-ui-smoke.mjs
cd frontend && npm run build
backend/scripts/setup_backend.sh --check
```

### 2026-05-29 统一出错重试入口落地

本轮完成从前端到后端的统一恢复入口。失败恢复现在由 backend 根据 task/session/workflow gate 状态选择动作，frontend 只展示一个全局 `从失败处继续` 入口，不再由各页面各自发明重试按钮。

处理：

1. 新增 `POST /api/sessions/{session_id}/recover`，优先跟踪仍 active 的任务；否则从最近 failed/interrupted/timed_out 或业务 blocked 的任务恢复。
2. backend 统一映射恢复动作：解析失败继续 `/parse/resume`，结构复核失败重试批量结构 AI，规则失败在结构未 ready 时先回到结构复核，否则重跑规则；生成、生成稿复核、校验和修复重跑分别从对应任务继续。
3. 复用既有 route 提交逻辑，抽出 backend helper，避免 `/recover` 复制 parse/rules/fixes/generate 的编排细节。
4. 前端全局任务面板显示 `从失败处继续`，调用 `/recover` 后根据 `result.recovery_action.id` 切换到结构、规则或修复阶段。
5. 保留 `/parse/resume`、`/structure/ai-review/retry` 等后端接口和测试，作为统一入口下的底层能力。

验证：

```bash
python -m py_compile backend/app/api/sessions.py backend/app/api/rules.py backend/app/api/fixes.py backend/test/test_task_timeline_contract.py
python -m pytest backend/test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_structure_ai_review_retry_submits_batch_task backend/test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_workflow_recover_resumes_failed_parse_from_unified_endpoint backend/test/test_task_timeline_contract.py::BackendTaskTimelineContractTests::test_workflow_recover_reroutes_failed_rules_to_structure_when_gate_not_ready -q
node frontend/test/workflow-ui-smoke.mjs
cd frontend && npm run build
backend/scripts/setup_backend.sh --check
```

结果：统一入口已覆盖解析续跑和规则失败回到结构复核两个关键回归；前端 smoke 锁定全局按钮和 `/recover` 调用。未做浏览器视觉 QA，后续如出现具体样例页面上的按钮显示异常，再补真实页面截图回归。
