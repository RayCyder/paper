# paper project task list

This list keeps future automation slices small, verifiable, and aligned with the engine/backend/frontend boundary.

## Current real-session queue

- [x] `link:41ba465b... stage=structure` recover structure AI review timeout so provider-progress timeout no longer leaves the session running.
- [ ] `link:41ba465b... stage=structure` rerun structure AI review after provider/network stability is confirmed, then continue to rules only after the structure gate is clear.
- [x] `real.txt:451674ba...` rerun structure parse/review with current engine, persist the refreshed artifacts, then run rules/generate after the structure gate is clear.
- [x] `real.txt:451674ba...` verify `holistic:para-0304` blocker detail against current engine replay; fix engine diff metadata so unchanged heading roles are not reported as `changed_fields: role`.
- [x] `real.txt:a0acabcf...` restore generated preview items from confirmed structure-tree `range` fallback; verify preview/download with real artifacts.
- [x] `real.txt:a0acabcf...` persist controlled source-DOCX reupload context for manual abstract/signature remediation without editing thesis content in Web.
- [x] `real.txt:a0acabcf...` expose backend follow-up status for corrected-source reruns by comparing `manual_resolution_source` rule IDs with the new generated comparison.
- [ ] `real.txt:a0acabcf...` compare corrected-source rerun results against `manual_resolution_source` post-checks after a real reupload.
- [x] `real.txt:a5c23c19...` prevent stale structure-review timeout tasks from pulling a generated-clear fixes session back to structure.
- [x] `real.txt:a0acabcf...` add a backend regression for warning-only generated comparison staying downloadable after preview hydration.
- [x] `real.txt:0d7e88d8...` keep reference citation gap as manual source fix and verify UI wording when reopened from history.
- [x] `real.txt:5dc817de...` preserve formula caption normalization as a generation post-check fixture.
- [x] `real.txt:47107fee...` add a replay fixture for same-block figure caption binding with run-level style evidence.
- [x] `real.txt:d7ef3b03...` add a recovery fixture proving stale nested review summaries stay cleared after session reload.
- [x] `real.txt` report URL stage drift in the replay summary and keep canonical links aligned with recovered backend stages.

## Engine-owned slices

- [x] Add a chaptermap.v2 heading candidate compression summary for 1/2/3 heading candidates without body text.
- [x] Add a content-structure Markdown extension tags contract for AI-visible node roles without body text output.
- [x] Add a paragraph-unit contract fixture for figure/table/formula separation with captions adjacent to body text.
- [x] Add a structure-tree fixture for list items under third-level headings, including AI demotion guard evidence.
- [x] Add a generated-format comparison fixture for warning-only manual actions versus blocking manual actions.
- [x] Add a structure-tree projection regression that `Key Words:` remains an `abstract_en_keywords` rule target.
- [x] Add a rule-engine regression that Chinese abstract Latin font issues report exact character spans instead of whole paragraphs.
- [x] Add rule-tree evidence IDs for media binding fallbacks used by figure/table caption rules.
- [x] Add template-fill post-check metadata for formula captions normalized during DOCX generation.
- [x] Add a repair DSL preview fixture that rejects content-changing reference citation edits without manual approval.
- [x] Add a contract snapshot for `manual_resolution_plan` groups and post-checks.
- [x] Split any oversized generated-format comparison helper before adding another rule family.

## Backend-owned slices

- [x] Add a task timeline regression for structure AI provider timeout converting running/interrupted task state into a blocked structure gate.
- [x] Persist preview hydration summaries after loading generated comparison artifacts from disk.
- [x] Add a session recovery regression for confirmed tree fallback when `source_refs` are absent but `range` exists.
- [x] Add a session recovery regression for manual remediation follow-up status after source-DOCX reupload.
- [x] Add a task-state regression that interrupted historical structure-review tasks cannot override engine-ready artifacts.
- [x] Add a download authorization regression that rejects missing generated DOCX even when comparison is clear.
- [x] Add a history endpoint regression for document-level links with token and selected `session_id`.
- [x] Keep `/api/engine-contract` read-only and fail-fast when engine contract hashes drift.
- [x] Add a session restore regression that exposes `paragraph_units` artifact metadata without backend parsing paragraph semantics.
- [x] Add a preview/download error-contract regression that stale history links never leak raw artifact filenames.
- [x] Add a real replay summary regression for stale `real.txt` link stages after a session has advanced.
- [ ] Add a task timeline regression that generated-preview hydration clears missing-session UI errors only after a valid preview artifact.
- [x] Add a backend fixture that restores `issue_view` expected/actual fields from an engine report without parsing failure strings.
- [ ] Add a backend session-summary regression that keeps rule `failure_details` available after history restore.
- [ ] Add a backend generated-comparison regression that preserves engine issue-view text when warning-only manual groups are hydrated.
- [x] Add an `/api/engine-contract` smoke for rule issue-view structured-field availability once the engine exports the contract.
- [x] Add a replay summary field for rules-report structured issue counts so real regressions are visible without opening JSON artifacts.
- [x] Add a backend drift diagnostic test for missing `rule_issue_view_structured_fields` summary paths.
- [ ] Add a backend session-history fixture that compares restored rule issue-view hashes before and after `/rule-report` hydration.
- [x] Add a backend replay assertion that warning-only sessions still expose `rule_issue_view_structured_fields` from `/api/engine-contract`.
- [ ] Add a backend `/rule-report` fixture that preserves issue-view top-level summary counts after session restore.
- [x] Add a backend replay assertion that issue-view contract hashes are present beside structured expected/actual counts.
- [ ] Add a backend generated-comparison fixture linking manual-resolution post-check groups to rule issue summaries without parsing rule semantics.
- [x] Add a backend task timeline summary that reports total token usage per task without exposing full task results.
- [x] Add an engine/backend generated-comparison regression that keeps source synthetic heading placeholders as warning-only manual follow-up instead of resolved template repairs.
- [x] Add an engine structure-rule regression that keeps `4.1.1管理员功能实现 [310-310]` as an empty third-level heading failure while `4.1.2 用户管理 [311-321]` passes.

## Frontend-owned slices

- [x] Add a UI smoke check for preview content count after restoring a real generated session.
- [x] Add a UI smoke check that download buttons require backend `preview.summary.download_ready`.
- [x] Add a UI smoke check for warning-only manual remediation copy versus blocking remediation copy.
- [x] Add a history restore smoke check that hides stale `session not found` errors after preview recovery.
- [x] Add a compact report view for manual remediation groups without interpreting rule semantics.
- [x] Add a share-link smoke check that restoring `stage=fixes` keeps the recovered session selected after document history loads.
- [x] Add a structure page smoke check that paragraph-unit evidence counts are displayed from backend summaries only.
- [x] Add a generation page smoke check that missing generated DOCX errors stay blocking even when comparison is clear.
- [x] Add an executable smoke check that stale restored-session errors hide only after session and preview restore.
- [x] Add a rules-page smoke check that `abstract_en.format.keyword_separator` shows full structured expected/actual text.
- [x] Add a rules-page smoke check that expected text containing `Keywords:` is not split by punctuation fallback parsing.
- [x] Add a compact issue-card fixture that prefers engine `failure_details` over derived failure-string fragments.
- [x] Add a fixes-page generation smoke check that stale resolved abstract keyword rows use `node_id` scope labels instead of `未提供章节定位`.
- [x] Remove structure-page paragraph-unit evidence copy that exposed backend contract fields instead of user-facing review actions.
- [x] Keep the structure AI batch retry button visible when the current visible task is `run_structure_ai_review_batch`.
- [x] Rewrite reference-citation manual remediation copy as source-DOCX steps, with rule IDs and post-checks hidden in technical details.
- [x] Clarify real `f0b764249d8bcc6a stage=structure` structure blocker details by rendering `blocks/local/ai` role diffs and changed source block text.
- [x] Render real structure blocker role changes as red deletion and green addition diff rows in the structure review list.
- [x] Remove non-actionable structure review list AI prompt copy once block-level visual diffs are available.
- [x] Add source-context windows to structure review list diffs so users can decide without opening detail.
- [x] Clarify role-only structure diffs for thesis media labels, e.g. formula caption to figure caption with unchanged text.
- [x] Render holistic structure review title diffs from before/after units, e.g. `4.2.1 电影管理` to `4.1.3 电影管理`.
- [x] Prefetch blocked holistic review details so structure lists show diff rows before opening an individual item.
- [x] Keep structure review card titles on the current before-tree title until AI changes are accepted.
- [ ] Add a mobile rules-page smoke check for long expected/actual issue text wrapping without overlap.
- [x] Add a diagnostics-page fixture showing structured issue counts from backend summaries only.
- [x] Add a diagnostics-page smoke that displays rule issue-view structured-field contract status read-only.
- [x] Add a rules-page smoke that keeps issue-card expected/actual stable when backend contract hashes are present.
- [ ] Add a rules-page smoke for multiple issue-view issues preserving engine text while frontend sorting stays metadata-only.
- [ ] Add a mobile rules-page smoke for long issue location/evidence text wrapping without overlap.
- [x] Display task-level `token_usage_summary` in the global task panel without parsing full task results.
- [x] Expand generated-structure field mismatch rows with source/generated before-after values from backend `field_changes`.
- [x] Make every generated-comparison risk warning-only for download; only missing generated DOCX remains a hard delivery blocker.

## Cross-boundary small slices

- [x] Add an engine fixture proving `paragraph_units` separates display formulas from adjacent body text before structure inference.
- [x] Add an engine fixture proving generic Markdown-like nodes and thesis media labels remain distinct in `paper_structure_tree`.
- [x] Add an engine AI payload regression that compressed structure candidates never include full document body text.
- [x] Add an engine/backend drift check for chapter-structure AI body-boundary contract hashes.
- [ ] Add a backend/frontend contract smoke for `manual_resolution_followup.post_checks` display after corrected-source reruns.
- [x] Add a README-backed command snippet for replaying all `real.txt` links through TestClient session/preview/download/history checks.
- [x] Add a contract snapshot for template-fill post-check metadata before the next rule family is added.
- [ ] Add a backend/frontend smoke for template-fill post-check metadata display from `/api/engine-contract`.
- [x] Add an engine/backend contract slice for rule issue-view structured expected/actual field summaries.
- [x] Add a real-session replay assertion that selected rules retain structured detail fields after `check-formats`.
- [x] Add a cross-boundary fixture proving Web can display rule issue text without interpreting rule IDs or DOCX facts.
- [x] Add an engine-owned content-structure target role scope fixture while Web keeps the contract read-only.
- [ ] Add a contract drift check for issue-view fields before expanding natural-language rule candidates.
- [ ] Add a README-backed acceptance gate for source-DOCX reruns that change issue-view wording but not rule status.
- [ ] Add an engine/backend contract slice for structured `failure_details` coverage by rule family.
- [x] Add a Web smoke proving `raw_failure` fallback is hidden when structured expected/actual exists.
- [ ] Add a backend/frontend smoke that compares `/rule-report` issue-view summary counts with `/api/engine-contract` issue-view schema status.
- [ ] Add an engine/backend fixture proving issue-view summary counts stay stable when issue rows are reordered by workflow rank.

## Documentation and governance

- [ ] Keep README real-session logs concise and move reusable work items into this task list.
- [x] Document source-DOCX reupload acceptance gates before implementation.
- [x] Document which manual actions are content edits, asset imports, or rule false-positive follow-ups.
- [x] Record every real replay command and observed blocker before changing the next layer.

## Completed 2026-05-29

- [x] Empty heading content rule: real upload link `bba2a1e6...` is now in `paper_all/real.txt`; sibling `paper-formater` added `body.structure.no_empty_heading_content` so 1/2/3-level headings must contain allowed content or child headings by level. The current real tree checks 53 headings and fails only `4.1.1管理员功能实现 [310-310]`, while `4.1.2 用户管理 [311-321]` passes because it owns body/media/code content.
- [x] Generated placeholder manual follow-up: real fixes link `bba2a1e6...` had a true `4.2 标题占位符` source-structure issue that disappeared after generated reparse because synthetic metadata is source-only. Sibling `paper-formater` now keeps `body.structure.no_synthetic_missing_parent_heading` in `unresolved_rules` / `remaining_action_queue` / `manual_resolution_plan` with block 323 expected/actual details; Web receives it as a warning-only manual source-DOCX follow-up, and download remains 200.
- [x] Generated download warning-only gate: real fixes link `bba2a1e6...` was blocked because backend delivery still counted generated structure/new/blocked/skipped comparison risks as `generated_comparison_blocking`. Delivery status now treats all generated-comparison risks and missing comparison as warnings when a generated DOCX exists; preview returns `download_ready=true` / `ready_with_warnings`, and download returns 200. Missing generated DOCX remains the only hard delivery blocker.
- [x] Generated structure field mismatch wording: real fixes link `bba2a1e6...` exposed two generated-structure title drifts where backend already returned `field_changes.title.before/after`, but the fixes page only said `title` changed. The frontend generation mapper now renders user-facing before/after text such as `标题：源稿「研究目标：」，生成稿「研究目标」` without interpreting structure semantics.
- [x] Generated structure title colon normalization: the same real fixes link showed source titles `研究目标：` / `研究内容：` versus generated titles without colons. Since chapter titles cannot contain colons, sibling `paper-formater` now treats trailing `:` / `：` removal on `chapter/section/subsection` titles as engine-owned normalization rather than structure drift; Web remains read-only over refreshed comparison artifacts.
- [x] Synthetic parent heading rule locator: real rules link `bba2a1e6...` showed `body.structure.no_synthetic_missing_parent_heading` as “当前检查对象” with the wrong bound paper position. Sibling `paper-formater` now emits block-scoped structured details tied to the first real child heading, so Web displays `第4章 系统实现 / 4.2.1 电影管理 / 行 323` and remains read-only over engine issue-view fields.

## Completed 2026-05-28

- [x] Structure review natural diff display: the structure review list now renders each changed block as natural red/green text lines such as `- SQLite 数据库` and `+ 2.5 SQLite 数据库` when engine-owned numbering/display fields exist. If numbering is absent, React only falls back to a role suffix and does not infer heading numbers. The list no longer shows previous/next context rows or the list-level `查看详情` action.
- [x] Structure diff block gutter: structure blocker diff rows now show block indexes as a weak Git-style gutter before the `-` / `+` marker, e.g. `112 - SQLite 数据库`, while keeping the block label out of the code text. Mobile Browser QA verified real `ae9e768d...` rows for blocks 112 and 116.
- [x] Structure diff mobile visual smoke: `mobile-layout-smoke` now locks the mobile structure diff contract around natural text rows, no `当前：正文` / `AI：二级标题` labels, no previous/next context rows, no `查看详情`, and preserved red/green diff backgrounds. Browser QA also verified the real `ae9e768d...` structure page at 390px width.
- [x] Structure role-only media-label diff display: real session `5326b33f...` showed a no-text-change blocker where block 166 changed only from `formula_caption` to `figure_caption`. The structure diff now exposes thesis media labels as `图2.1皮尔逊公式图（公式标题）` -> `图2.1皮尔逊公式图（图标题）`, while keeping Web read-only over engine roles.
- [x] Holistic structure title diff display: real session `fc21f8de...` showed holistic blockers whose `diffs[].before/after` only carried role strings while the actual title change lived in `structure_tree_compare.before/after.structure_tree.unit.title`. The list now renders the same Git-style rows for holistic review, e.g. `323 - 4.2.1 电影管理` / `323 + 4.1.3 电影管理`, and accepts `shared_source_content.paragraphs/shared_text` as source context.
- [x] Holistic structure detail prefetch: real session `2f7f6c66...` showed `/structure` gate rows without full compare payloads, so the list still could not render diff until an item was opened. `loadStructure()` now prefetches up to 12 blocked gate review details and stores them in `session.structure_ai_reviews`, with workflow smoke coverage for the preload path.
- [x] Structure card title current-state display: real session `cc570d5b...` showed gate `target.title` already using the AI candidate `4.1.3 电影管理`. Tree-first cards now prefer `before.structure_tree.unit.title` for the card title, so the unaccepted state remains `4.2.1 电影管理` while the diff shows the proposed `4.1.3 电影管理`.
- [x] Structure blocked gate after partial apply: the same `cc570d5b...` session had `structure_application.gate_status=ready/applied` from one accepted review while `workflow_stage_state.gates.structure` and `chapter_structure_phase` still reported 5 blockers. Structure page advancement now requires application ready and a non-blocked workflow structure gate, keeping the problem list and one-click AI adoption visible until all blockers are resolved.
- [x] Compact structure gate issue extraction: the same `cc570d5b...` session returned the remaining 5 blockers as compact gate issues with `issue.path / issue.review_id / issue.title / block_indexes` rather than legacy `issue.raw.target.path`. `extractChapterStructureGateItems()` now preserves those compact rows so the structure page can render all 5 blockers, preload their review details, and keep the bulk decision toolbar visible while the chapter gate is blocked.
- [x] Structure gate review previews: `/structure` now returns a top-level `structure_ai_review_previews` map for compact blocked gate issues, containing only list-safe review compare payloads. This lets the structure list render all 5 real diffs and enable AI adoption without exposing full `structure_ai_reviews` or AI prompt text in the session summary.
- [x] Structure confirmation stale uncovered item reconciliation: real session `cc570d5b...` showed that after one-click AI adoption the current structure AI gate was ready, but `structure-confirmation.json` still counted one historical uncovered review item. Backend confirmation now reconciles only this stale session-facing blocker after all current gate issues are resolved; engine artifacts remain unmodified and Web stays display-only.
- [x] Task token usage summary: backend task completion now stores `token_usage_summary` by aggregating engine/provider `token_usage` records from task results and progress events. Session task timelines and single task reads expose the summary even when full result payloads stay hidden, so the global task board can show per-task total token cost without parsing engine artifacts in React.
- [x] Task token usage frontend display: the global task panel now reads only `token_usage_summary` to show current-task `Token N` / `估算 Token N`, selected-task AI consumption facts, and compact history totals. Tasks without token records remain visually silent instead of showing misleading zeroes.
- [x] Real replay issue-view contract hash gate: after a clean 8-session `real.txt` replay, `backend/scripts/replay_real_sessions.py` now requires the `/api/engine-contract` `rule_issue_view_structured_fields` hash/schema whenever a real `/rule-report` row exposes structured expected/actual counts. This keeps issue wording display evidence tied to engine-owned contract status instead of letting backend/frontend trust stale structured fields.
- [x] Frontend workflow cleanup from real-task feedback: structure page no longer shows the paragraph-unit evidence contract panel, `TaskStatusPanel` keeps the structure AI batch retry button available for the current running/queued/failed retryable task, and Generate page explains `manual_reference_citation_update` as concrete source-DOCX steps while keeping rule IDs/post-checks in a folded technical details section.
- [x] Backend issue-view drift diagnostics: after a clean 8-session `real.txt` replay, `backend/scripts/verify_engine_contract.py` now checks required drift-gate hash paths before calling engine compare CLIs. Missing `format_rules.rule_issue_view_structured_fields.contract_hash` now fails setup with a direct `engine contract missing drift fields` diagnostic, while FastAPI remains read-only over engine contract summaries.
- [x] Rules issue-view structured count summary: after a clean 8-session `real.txt` replay, `paper-formater` `issue_view` now exports top-level `rule_count`, `failure_detail_count`, `structured_detail_count`, and `structured_expected_actual_count`. The backend replay script prefers those engine-owned summary fields, and the Rules page diagnostics area displays the backend issue-view summary read-only without parsing `raw_failure`, rule IDs, or DOCX facts.
- [x] Rules issue-view contract-hash smoke: after a clean 8-session `real.txt` replay, `frontend/test/rules-issue-view-smoke.mjs` now includes a real-shaped `/api/engine-contract` `rule_issue_view_structured_fields` hash/status fixture alongside the `2a12ac37...` `Keywords:` raw failure. The smoke proves React keeps issue-card expected/actual text from engine `issue_view`, preserves structured `failure_details`, and does not render `raw_failure` fragments when structured fields exist.
- [x] Warning-only replay issue-view contract gate: after a clean 8-session `real.txt` replay, `backend/scripts/replay_real_sessions.py` now records `/api/engine-contract` `format_rules.rule_issue_view_structured_fields` fields on every real row and fails warning-only sessions if the engine-owned contract is missing, stale, or allows string parsing. This keeps manual remediation sessions tied to structured `failure_details`/`issue_view` contracts while Web remains read-only over engine output.
- [x] Rule issue-view contract diagnostics: after a clean 8-session `real.txt` replay, the rules catalog diagnostics panel now displays `format_rules.rule_issue_view_structured_fields` from `/api/engine-contract` read-only. The smoke locks schema/source/hash/status fields plus `string_parsing_allowed=false`, while React remains display-only and does not parse `raw_failure`, rule IDs, or DOCX facts.
- [x] Real replay selected structured issue details: after a clean 8-session `real.txt` replay, `backend/scripts/replay_real_sessions.py` now fails when selected checked rules such as `abstract_en.format.keyword_separator` lose engine-owned `failure_details.expected/actual`. Target-missing rows with `checked_target_count=0` stay diagnostic-only. Current `2a12ac37...` reports one selected structured rule and one selected structured detail, while the full replay remains `failure_count=0`.
- [x] Stale structure-review timeout after generated delivery: a real `a5c23c19...` replay showed preview/download/generated comparison were clear while an old `run_structure_ai_review_batch` timeout rewrote session recovery to `structure`. Backend task recovery now leaves downstream generated sessions intact when marking the old structure task failed, and workflow stage recovery ignores stale local timeout gates once engine state is `fixes_ready`. Final 8-session replay has `failure_count=0` and `stage_mismatch_sessions=[]`.
- [x] Rule issue-view structured-field contract: after a clean 8-session `real.txt` replay, `paper-formater` now exports `rule-issue-view-structured-fields.v1` and Web `/api/engine-contract` exposes `format_rules.rule_issue_view_structured_fields` read-only. `backend/scripts/setup_backend.sh --check` runs the engine compare CLI, so expected/actual display fields stay engine-owned and React/FastAPI do not parse colon-bearing failure strings.
- [x] Frontend rules issue-view expected/actual smoke: after a clean 8-session `real.txt` replay, `frontend/test/rules-issue-view-smoke.mjs` now executes `extractRuleIssues()` against a real-shaped `abstract_en.format.keyword_separator` issue. It proves React preserves engine `issue_view.expected` / `actual` and `failure_details.expected` / `actual` for `Keywords: ...` / `Key Words: ...`, instead of parsing the colon-bearing `raw_failure`.
- [x] Real replay rule issue structured counts: `backend/scripts/replay_real_sessions.py` now calls `/rule-report` for every real link and adds `rule_issue_*` counts from the engine-owned `issue_view` without parsing DOCX, rule semantics, or failure strings. Current 8-session replay stays `failure_count=0`; `2a12ac37...` reports `rule_issue_structured_expected_actual_count=1`, making the English keywords expected/actual contract visible in the real queue summary.
- [x] Backend issue-view structured detail fixture: after a clean 8-session `real.txt` replay, `backend/test/test_rule_report_paths.py` now locks that restored rule reports for `abstract_en.format.keyword_separator` keep engine-owned `failure_details.expected` / `failure_details.actual` intact. The test uses the real `Keywords: ...` / `Key Words: ...` shape from `2a12ac37...` and proves `/rule-report` delegates issue wording to `paper-formater` instead of parsing the colon-bearing failure string in FastAPI.
- [x] `real.txt:2a12ac37...` English keywords issue wording: `paper-formater` now carries structured `failure_details.expected` / `failure_details.actual` for `abstract_en.format.keyword_separator`, so Web issue views can display the full `Keywords: movie recommendation; ...; Java language` expected text without parsing the colon inside `Keywords:`. Web remains read-only and does not repair or reinterpret keyword semantics.
- [x] Template-fill post-check metadata contract: `paper-formater` now exports `template-fill-post-check-metadata.v1` for `filled-template-draft.figure_caption_numbering_normalization.post_check_plan`; Web `/api/engine-contract` exposes only summary counts/hash and `backend/scripts/setup_backend.sh --check` runs the engine-owned compare CLI.
- [x] Generated-format locator attribution helper split: `paper-formater` moved locator attribution counting, Markdown summary, display contract, and drift compare helpers into `generation/generated_format_locator_attribution.py`. The old generated-format comparison entry points remain compatible; Web/backend still consume engine-owned `locator_attribution` and contract summaries read-only.
- [x] Content-structure target-level heading guard: real session `ae9e768d-9a3a-4259-bab9-6ed0eeae1d43` exposed that `paper-formater` let a `section` target return same-level `section_heading` for content under `2.4数据库技术`. Engine allowed roles are now target-aware, `section` targets expose `subsection_heading` rather than `section_heading`, and Web remains a read-only display of the engine result.
- [x] Content-structure Markdown extension tags contract: `paper-formater` now owns `content-structure-markdown-extension-tags.v1` for AI-visible `source_markdown` node roles, including generic Markdown roles, thesis media/code extensions, front/back matter roles, and body-text forbidden output fields. Web `/api/engine-contract` exposes only summary counts and a hash.
- [x] Media binding fallback rule-tree evidence IDs: `paper-formater` now emits `locator_evidence.rule_tree_evidence_ids` for caption/object binding fallback paths when structure-tree group indexes are unavailable. Web remains read-only over engine output and must not parse generated failure strings to recover figure/table/formula binding semantics.
- [x] Four-level display heading demotion fixture: `paper-formater` now treats `2.1.1.1` / `2.1.1.2` under a third-level heading as `body_list_group` with `inline_subheading_level4` evidence, not as another chapter heading. Web remains read-only over engine artifacts and contract summaries.
- [x] `chaptermap.v2` heading candidate compression summary: `paper-formater` now emits `heading_candidate_compression` for 1/2/3 heading candidates and passes it into chapter-structure AI tasks/prompts. The summary contains only heading metadata and counts, not body paragraph lists or正文 text; Web remains read-only over engine artifacts.
- [x] `paragraph_units` media/caption separation fixture: `paper-formater` now has one regression that runs body prose, figure/figure-caption, table/table-caption, and formula/formula-caption through the same paragraph-unit payload. It locks body prose as independent `prose`, media as object/table units, and adjacency only as `media_boundary_facts`; Web remains read-only over engine summaries.
- [x] Chapter-structure AI body-boundary drift check: `paper-formater` now exports and compares `chapter-structure-ai-body-boundary.v1`, while Web `/api/engine-contract` only exposes schema/count/hash/checksum fields. `backend/scripts/setup_backend.sh --check` runs the engine-owned compare; current 8-session real replay still has `failure_count=0` and only warning-only manual source/asset follow-ups.
- [x] `real.txt:2a12ac37...` English keywords target recovery: `paper-formater` now projects `Key Words:` front-matter lines as `abstract_en_keywords`, so rules report the actual block 73 format issue and expected `Keywords: ...` text instead of `abstract_en_keywords_target_not_found`. Web remains read-only and does not parse keyword prefixes itself.
- [x] `real.txt:2a12ac37...` Chinese abstract Latin font false positive: `paper-formater` now evaluates `abstract_zh_body.style.latin_font_times_new_roman` on English/digit spans only and exposes `chars=start-end` plus fragment text when a span really fails. The real line 63 spans `Spring Boot`, `Java`, and `MySQL` pass because the source run evidence is `Times New Roman`; Web remains read-only and does not parse font semantics.
- [x] Chapter-structure AI payload compression contract: `paper-formater` holistic chapter review prompts now include `holistic-prompt-compression.v1` with body context policy, first-line-only body text policy, and selected/omitted body paragraph counts. The regression proves middle body paragraphs are omitted from the AI prompt while structure candidates remain reviewable; current 8-session real replay still has `failure_count=0` and only warning-only manual source/asset follow-ups.
- [x] `paper_structure_tree` semantic layer boundary: engine now reports thesis-specific media labels (`figure_body`, `figure_caption`, `table_caption`, `formula_body`, `formula_caption`) under `thesis_media_label` instead of `generic_structure`, while Markdown-like chapter/section/paragraph/list/table/code nodes remain generic. Web/backend semantics unchanged; current 8-session real replay still has `failure_count=0` and only warning-only manual source/asset follow-ups.
- [x] `real.txt` stage drift hygiene: real replay now reports `stage_mismatch_sessions` when a saved URL stage differs from the backend-restored `current_stage`, without treating warning-only manual remediation as a failure. The wrapper `real.txt` links for `a0acabcf...` and `47107fee...` now use `stage=fixes`, matching current backend recovery. Current 8-session replay has `failure_count=0`, `stage_mismatch_sessions=[]`; remaining warning-only items are still `0d7e88d8...` reference citation source edit and `a0acabcf...` abstract/signature manual actions.
- [x] `paragraph_units` display-formula split fixture: public normalized-facts now preserves `object_kind=formula` through media atom projection, so a body-text plus display-formula paragraph becomes separate prose and formula object units before structure inference. Verification covered paragraph unit tests, structure contract/tree tests, backend setup/engine drift checks, and the current 8-session real replay.
- [x] `real.txt:451674ba...` refreshed as new session `b0fbe6a5-dec2-49d4-a02c-b957069b7b80`: TestClient parse used current `paper-formater` with real DeepSeek structure review, then auto-ran rules/generation/generated review. The new session is `current_stage=fixes`, structure gate ready, chapter review `issue_count=0`, content review 44/44 `keep_current`, generated comparison has `unresolved_rule_count=0`, `new_failed_rule_count=0`, and download returns 200. `paper_all/real.txt` now points the document link at this refreshed session so later automation does not rediscover the stale `451674ba...` artifact.
- [x] `real.txt:451674ba...` chapter heading numbering parse root cause: `paper-formater` now trusts explicit dotted heading text over wrong Word heading styles and accepts `4.2.` followed by title text as section number `4.2` without truncating real `4.1.1` subsection numbers. Isolated real DOCX `build-structure` now produces chapter 4 as `4.1 -> 4.1.1/4.1.2`, `4.2`, `4.3`; live session artifacts were not overwritten.
- [x] `real.txt:451674ba...` holistic structure blocker diff display: added the new structure link to `real.txt`, verified the two chapter blockers are true `needs_human_review` diffs, rendered holistic `structure_tree_compare.before/after/diffs` in the frontend, and made real replay treat structure-stage missing generated delivery as expected.
- [x] `real.txt` task timeline replay coverage: `backend/scripts/replay_real_sessions.py` now calls `/api/sessions/{id}/tasks`, reports task counts plus latest task phase, fails on queued/running active tasks, and records interrupted historical tasks separately. Current 7-session replay remains `failure_count=0`; `a5c23c19...` has one old `interrupted/task_lease_expired` structure-review task but no active task.
- [x] `real.txt` session restore paragraph-unit metadata: `/api/sessions/{id}` now exposes active paper-structure-tree artifact metadata with `paragraph-units.json` presence and paragraph-unit-derived index counts only. The backend does not return `media_split_candidates` details, proposed units, or正文 text; structure semantics remain engine-owned.
- [x] `real.txt` stale restored-session error visibility: frontend restored-session error hiding now lives in `workflowSupport.ts` with executable smoke coverage proving `session not found or expired` / `artifact not found: session.json` are hidden only after both a session and preview are restored; non-session artifact errors remain visible.
- [x] `/api/engine-contract` drift gate: `backend/scripts/setup_backend.sh --check` now calls `backend/scripts/verify_engine_contract.py`, which exports the backend contract JSON and runs engine-owned compare CLIs for locator-attribution Markdown display and manual-resolution-plan hashes/fields. The endpoint remains read-only; drift failures happen in setup verification, not in React or FastAPI semantic parsing.
- [x] `real.txt` manual warning replay diagnostics: `backend/scripts/replay_real_sessions.py` now includes engine-owned manual resolution group summaries for warning-only sessions, including `resolution_type`, `rule_ids`, `post_checks`, and `allow_ai_suggestion`, so the replay output records whether the remaining work is source content edit, signature asset import, or other manual follow-up without FastAPI interpreting rule semantics.
- [x] `real.txt` structure page paragraph-unit evidence display: structure page now receives backend `/api/engine-contract` summary and renders paragraph-unit schema/count fields without parsing structure artifacts or正文 content; workflow smoke locks the display boundary.
- [x] `real.txt` stale preview/download error contract: backend session authorization now maps missing document records behind stale session links to stable stale-session errors, so `/preview` and `/download` never leak storage filenames such as `document.json`.
- [x] `real.txt` generated DOCX missing delivery display: frontend download readiness now carries backend `download_block_reason`, and `generated_docx_missing` is shown as a hard missing-artifact state even when generated comparison is otherwise clear.
- [x] `real.txt` share-link restore selection: frontend document-history requests now carry backend `selected_session_id`, and restored session links preserve the URL-selected session in local history instead of falling back to the newest report after document history loads.
- [x] `real.txt` manual remediation contract snapshot: `paper-formater` now exports `generated-format-manual-resolution-plan-contract` for `manual_resolution_plan` groups, `rule_ids`, `post_checks`, output locations and canonical hash; Web `/api/engine-contract` only exposes the summary and the frontend diagnostic page displays it read-only.
- [x] `real.txt:0d7e88d8...` reference-citation repair DSL gate: `paper-formater` now defines `fix.reference_entries.manual_body_citation_update` as a manual-only `block_for_asset` rule, and preview/apply regression proves content-changing citation edits are skipped unless the user updates the source DOCX and reruns checks.
- [x] `real.txt:a0acabcf...` manual remediation follow-up UI: corrected-source rerun sessions can now carry backend `manual_resolution_followup` into the generated workflow and render source rule IDs, cleared/remaining rule IDs, counts, and post-checks without React interpreting abstract/signature/reference rule semantics.
- [x] `real.txt:5dc817de...` formula-caption generation follow-up: template-fill draft now records a post-check plan when generation normalizes `formula_caption` numbering, including `formula_caption.numbering.chapter_sequence` and `generated-format-comparison`.
- [x] `real.txt` task-state recovery: a real interrupted `run_structure_ai_review_batch` task record no longer counts as active when engine workflow artifacts are structure-ready, so rules can reopen from recovered sessions.
- [x] `real.txt` document-level restore links: `/api/documents/{document_id}/sessions` now accepts `selected_session_id`, validates that it belongs to the requested document, and returns tokenized document/session links for restoring shared real-session URLs.
- [x] `real.txt` replay script: `backend/scripts/replay_real_sessions.py` now replays every link through session/preview/generated-comparison/download/history endpoints and fails only on endpoint/history recovery errors, while reporting warning-only manual remediation sessions separately.
