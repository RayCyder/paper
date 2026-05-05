# web frontend

## 技术选型

前端采用 React + Vite。第一阶段重点是工作台式交互，不做营销页。

## 前端业务使用指引

适用对象：论文格式化工作台的操作人员、评审人员和调试人员。前端是业务工作台，只负责上传、展示、确认、审批、预览和下载；论文解析、规则判定、AI 调用、修复执行和文档生成均由后端与 `paper-formater` 引擎完成。

### 总体业务目标

工作台把一篇 Word 论文从“待检查文档”推进到“可下载的格式化结果”。核心业务流是：

```text
上传论文 -> 解析并确认结构 -> 运行格式规则 -> 进入修复处理 -> 预览并审批修复 -> 应用修复并复跑 -> 生成预览与下载
```

当前页面基线是五步主流程：上传、结构解析、规则检查、修复处理、生成下载。AI 审计、规则库和主动标记属于辅助工作区；辅助入口默认折叠，但进入任一辅助页面后会自动展开并保留当前页面高亮，避免用户不知道自己位于哪个支撑流程。

每个主流程页面都需要在页面顶部说明两类导航信息：

1. “当前步骤边界”：本页只处理的业务事项、本页不处理的事项，以及完成后进入哪个页面。
2. “推荐操作顺序”：本页 3 个以内的推荐操作步骤，帮助用户知道先点什么、何时交接到下一页。

这两类提示必须位于主流程导航之后、具体页面内容之前，用来减少结构解析、规则检查、修复处理和生成下载之间的职责混淆。主流程页面底部还应提供统一的“流程交接”条，显示上一步、当前步骤和下一步，让用户处理完当前页内容后不用回到顶部重新判断去向。

其中“AI 审计”和“主动标记”是支撑流程：

1. AI 审计用于确认 AI 相关规则、证据和修复车道是否具备安全执行条件。
2. 主动标记用于把规则没有覆盖、修复库没有覆盖或用户人工发现的问题沉淀为候选规则和候选修复。
3. 主动标记默认停留在“提交问题”；规则治理模式只用于规则/修复候选入库，页面用阶段条展示导出草案库、样本回放、patch 预览、审阅包、晋级计划、合并包和验收门，不能把这些治理动作放回普通提交问题表单。
4. AI 修复用于内容理解型修复建议，入口在辅助工作区；建议生成后必须回到“修复处理”页逐项确认采用。
5. 顶部任务面板用于跟踪上传解析、规则检查、修复复跑、生成等异步任务；看到页面无结果时，优先查看任务面板。
6. 带 `document_id`、`session_id` 和 `token` 的 URL 可恢复会话，不要公开转发给无关人员。

### 1. 上传论文

业务目的：建立论文会话，让后端解析 Word 论文并生成可展示的结构数据。

操作方式：

1. 进入工作台后，如果 URL 没有恢复出历史会话，在“上传”页选择 `.docx` 文件。
2. 点击上传/开始解析后，前端会创建或恢复文档记录，并触发 `parse_document` 任务。
3. 如果任务异步运行，页面会先进入“结构”阶段；等待顶部任务面板显示完成后，前端会自动读取解析结果。
4. 如果同一文件已经上传过，前端会按文件哈希和文档 ID 尝试复用已有文档，避免重复创建。

判断完成：

1. 顶部任务面板显示解析任务完成。
2. “结构”页能看到论文内容、结构树和低置信度复核项。

常见问题：

1. 结构页没有内容：刷新任务状态，确认 `parse_document` 是否完成。
2. 上传后回到空白状态：用带 `document_id`、`session_id` 和 `token` 的链接重新进入。

### 2. 结构解析

业务目的：查看引擎对封面、摘要、目录、章节、图表、参考文献、附录、签名页等结构的解析结果，并确认哪些解析结果可作为后续规则检查和生成下载的事实基础。规则检查和修复都依赖结构定位，结构错了，后续规则结果也会偏。

操作方式：

1. 先看页面顶部的解析概览，确认内容块、章节数、待复核量和结构状态是否符合预期。
2. 左侧阅读只读论文内容，右侧查看结构树和低置信度解析项。
3. 对解析正确的节点点击接受。
4. 对解析错误、证据不足或需要人工说明的节点点击退修或转为标记。
5. 可使用“接受全部可确认项”快速确认明显正确的复核项，但结构复杂或论文样式异常时应逐项检查。
6. 点击“提交结构确认”后，再进入规则检查。

判断完成：

1. 关键论文结构已经确认。
2. 没有明显章节归属错误、图表标题归属错误、摘要/关键词缺失、签名页误判等问题。

注意边界：

1. 结构确认只提交用户决策，不直接修改 DOCX。
2. “转为标记”只是把结构问题转到标记页形成问题草稿，不会直接入正式规则库。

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

1. 出现 `missing DEEPSEEK_API_KEY`：说明 AI 规则已经被调度，但后端缺少 provider 密钥；配置服务端密钥后重新运行规则。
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
        StructureReviewList.tsx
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
10. `src/lib/structure.ts` 只放结构视图纯函数，例如结构树构建、复核项提取、目录/列表/表格/签名识别；它不调用 API、不修改 session artifact、不执行论文格式规则。

当前页面/组件拆分进展：

1. `src/pages/UploadPage.tsx` 承载上传页展示和文件选择事件。
2. `src/pages/StructurePage.tsx` 承载结构确认页组装、结构页局部选择状态和节点滚动联动。
3. `src/components/structure/PaperMarkdownPreview.tsx` 承载只读论文渲染区。
4. `src/components/structure/StructureTree.tsx` 承载右侧结构树与节点级确认/退修/标记按钮。
5. `src/components/structure/StructureReviewList.tsx` 承载低置信度结构复核列表。
6. `src/components/common.tsx` 暂放 `Metric`、`JsonPreview` 和 `SummaryCard`，后续拆规则/修复页时继续复用。
7. `src/pages/RulesPage.tsx` 承载规则报告、AI readiness drilldown、AI evidence 摘要和规则转主动标记入口。
8. `src/lib/rules.ts` 承载规则页纯函数：阻断计数、失败/阻断规则提取和规则转 `UserMarkDraft`。
9. `src/components/rules/` 承载格式规则库摘要、AI readiness 摘要和规则报告 drilldown；组件只消费 props，不调用 API、不解释规则定义。
10. `src/pages/FixesPage.tsx` 承载修复审批、DSL/AI preview、AI evidence 摘要、逐项勾选和应用复跑摘要。
11. `src/pages/MarksPage.tsx` 承载主动标记表单、候选摘要和候选晋级工具栏。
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
2. 每个待复核项支持“接受”“退修”“标记”三个动作。
3. “接受/退修”会写入本地 `StructureDecision`，点击“确认结构”后提交到 `POST /structure-confirmations`。
4. “全部接受”用于快速覆盖所有待复核项；是否可进入下一步仍由 `paper-formater` 判断。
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
2. 线上报告显示 AI 规则被尝试执行，但 DeepSeek API key 未配置，错误只埋在原始 JSON 中，用户容易误判为 AI 没有运行。

实现：

1. `useWorkflowController` 新增 `isRulesTaskRunning` 与 `isAiRuleReadinessTaskRunning`，从 `lastTask` 和 `taskHistory` 判断 `queued/running` 的任务。
2. `RulesPage` 使用上述状态控制按钮文案和禁用态。
3. `lib/rules.ts` 新增 `summarizeAiRuntimeWarnings()`，从规则报告里的 `ai_review.results[].error` 聚合 AI provider 错误。
4. 规则页在 AI 不可用时展示黄色提示，直接显示如 `missing DEEPSEEK_API_KEY` 的原因。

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

结果：workflow smoke 12 项通过；React/Vite 生产构建通过；diff 空白检查通过。

二次分析：

1. 用户刚进入某个主流程页时即可看到是否缺上传、缺解析、缺结构确认、缺规则报告、缺修复队列、缺生成结果或已可下载，不必滚动到底部判断。
2. 因为复用底部交接条件派生逻辑，本轮没有新增一套容易分叉的流程状态判断。
3. 剩余风险是未运行真实浏览器桌面和移动截图 smoke；需要检查入口条件双列/单列、长中文文案和状态色在真实页面中的视觉权重。
