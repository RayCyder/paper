import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";

const root = new URL("..", import.meta.url);
const sourcePath = new URL("src/lib/generation.ts", root);
const source = readFileSync(sourcePath, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
    verbatimModuleSyntax: false
  }
}).outputText;

const outDir = join(tmpdir(), "paper-web-frontend-generation-smoke");
mkdirSync(outDir, { recursive: true });
const modulePath = join(outDir, "generation.mjs");
writeFileSync(modulePath, compiled);

const {
  buildGeneratedVerificationRows,
  buildGenerationBlockedRows,
  buildGeneratedManualResolutionPlan,
  buildManualResolutionFollowupSummary,
  labelComparisonStatus
} = await import(`file://${modulePath}?t=${Date.now()}`);

const rows = buildGeneratedVerificationRows({
  status: "generated_rules_new_failures",
  summary: {
    results: [
      {
        student: "张三",
        structure_comparison: {
          aligned: false,
          issues: [
            {
              issue_type: "parent_mismatch",
              source_path: "chapters[0].sections[0]",
              generated_path: "chapters[1].sections[0]",
              source_parent_identity_key: "chapter|第1章|绪论",
              generated_parent_identity_key: "chapter|第2章|系统设计",
              source_unit: {
                path: "chapters[0].sections[0]",
                type: "section",
                number: "1.1",
                title: "项目背景及意义",
                start_block: 18
              },
              generated_unit: {
                path: "chapters[1].sections[0]",
                type: "section",
                number: "1.1",
                title: "项目背景及意义",
                start_block: 72
              }
            },
            {
              issue_type: "content_children_mismatch",
              source_path: "back_matter[0]",
              generated_path: "back_matter[0]",
              source_child_count: 10,
              generated_child_count: 20,
              source_unit: {
                path: "back_matter[0]",
                type: "references",
                title: "参考文献",
                start_block: 214
              },
              generated_unit: {
                path: "back_matter[0]",
                type: "references",
                title: "参考文献",
                start_block: 214
              }
            },
            {
              issue_type: "caption_binding_mismatch",
              source_path: "chapters[3].sections[1]",
              generated_path: "chapters[3].sections[1]",
              change_kind: "missing_generated_binding",
              source_unit: {
                path: "chapters[3].sections[1]",
                type: "section",
                number: "4.2",
                title: "核心流程实现",
                start_block: 150
              },
              generated_unit: {
                path: "chapters[3].sections[1]",
                type: "section",
                number: "4.2",
                title: "核心流程实现",
                start_block: 150
              },
              source_binding: {
                key: "figure_caption|图4.2 排课冲突检测流程图|#1",
                caption_role: "figure_caption",
                caption_text: "图4.2 排课冲突检测流程图",
                caption_kind: "figure",
                caption_block_index: 201,
                object_block_index: null,
                object_role: "figure_body",
                bound: false,
                classification: "missing_matching_object",
                reason: "nearby_object_not_found_in_structure_tree"
              },
              generated_binding: {
                bound: false,
                caption_role: "figure_caption",
                object_role: "figure_body"
              }
            }
          ]
        },
        comparison: {
          unresolved_rules: [
            {
              rule_id: "table.caption.font",
              source: {
                rule_id: "table.caption.font",
                failure_count: 1,
                failures: ["rule:table.caption.font:block:18:actual=小四:expected=五号"]
              },
              generated: {
                rule_id: "table.caption.font",
                rule_description: "表标题字体应符合模板要求。",
                failure_count: 2,
                failure_details: [
                  {
                    block_index: 18,
                    chapter_title: "第三章 系统设计",
                    section_title: "3.2 数据表设计",
                    caption_text: "表3-1 用户信息表",
                    text: "表3-1 用户信息表",
                    role: "table_caption"
                  }
                ],
                failures: ["rule:table.caption.font:block:18:actual=小四:expected=五号"]
              }
            },
            {
              rule_id: "reference_entries.content.cited_in_body",
              generated: {
                rule_id: "reference_entries.content.cited_in_body",
                rule_description: "每条参考文献都必须在正文中有对应引用，且正文引用编号不能超出参考文献范围。",
                failure_count: 1,
                failures: ["missing_body_citation:[4]"]
              }
            }
          ],
          new_failed_rules: [
            {
              rule_id: "figure.reference",
              failure_count: 1,
              chapter_title: "第四章 系统实现",
              failure_details: [
                {
                  block_index: 27,
                  section_title: "4.1 登录实现",
                  caption_text: "图4-1 登录流程图",
                  text: "图4-1 登录流程图",
                  role: "figure_caption"
                }
              ],
              failures: ["rule:figure.reference:block:27:text=缺少正文引用"]
            },
            {
              rule_id: "abstract_zh.content.keywords_in_abstract",
              rule_description: "中文摘要应概括主要技术与主要业务。",
              failure_count: 1,
              failures: [
                "block:43:ai_provider=deepseek-api:missing_keywords:教研室管理:reason:缺少直接表述"
              ],
              ai_review: {
                used: true,
                providers: ["deepseek-api"],
                results: [
                  {
                    parsed_json: {
                      issues: ["摘要缺少教研室管理的直接表述"]
                    }
                  }
                ]
              },
              ai_keyword_coverage: [
                {
                  uncovered_keywords: [
                    { keyword: "教研室管理", reason: "缺少直接表述" }
                  ]
                }
              ],
              failure_details: [
                {
                  block_index: 43,
                  chapter_title: "中文摘要",
                  text: "关键词：教研室管理",
                  role: "abstract_zh_keywords"
                }
              ]
            }
          ],
          source_unchecked_failed_rules: [
            {
              rule_id: "abstract.keyword.coverage",
              failure_count: 1,
              chapter_title: "英文摘要",
              failure_details: [
                {
                  block_index: 31,
                  chapter_title: "英文摘要",
                  text: "Key words: Online payment",
                  role: "abstract_en_keywords"
                }
              ],
              failures: ["rule:abstract.keyword.coverage:block:31:text=源报告未检查"]
            }
          ],
          resolved_rules: [
            {
              rule_id: "abstract.keyword.count",
              failure_count: 1,
              failure_details: [
                {
                  line_number: 6,
                  chapter_title: "摘要",
                  text: "关键词数量不足",
                  role: "section_body"
                }
              ]
            }
          ]
        }
      }
    ]
  }
});

assert(rows.length === 9, `expected 9 verification rows, got ${rows.length}`);

const manualPlan = buildGeneratedManualResolutionPlan({
  status: "generated_rules_unresolved",
  summary: {
    manual_resolution_plan: {
      manual_action_count: 3,
      groups: [
        {
          resolution_type: "signature_asset_import",
          action_label: "补齐签名图片资产",
          next_action: "导入或重传包含真实签名图片的源 DOCX，再重新生成并复跑生成稿复检。",
          action_count: 2,
          rule_ids: [
            "copyright_authorization_signatures.images.complete",
            "originality_commitment_signatures.images.complete"
          ],
          post_checks: ["asset_present_after_manual_fix"],
          allow_ai_suggestion: false
        },
        {
          resolution_type: "manual_abstract_rewrite",
          action_label: "人工改写摘要或关键词",
          next_action: "人工确认摘要正文或关键词改写后，重新解析源 DOCX 并复跑规则与生成稿复检。",
          action_count: 1,
          rule_ids: ["abstract_en.content.keywords_in_abstract"],
          post_checks: [
            "compare_generated_format_new_failed_zero",
            "keywords_present_in_after",
            "rerun_same_format_rule"
          ],
          allow_ai_suggestion: true
        }
      ]
    }
  }
});

assert(manualPlan.manualActionCount === 3, "manual plan should preserve engine action count");
assert(manualPlan.groups.length === 2, "manual plan should keep grouped action paths");
assert(manualPlan.groups[0].ruleIds.includes("copyright_authorization_signatures.images.complete"), "manual plan should expose grouped rule ids");
assert(manualPlan.groups[0].postChecks.includes("asset_present_after_manual_fix"), "manual plan should expose post-check gates");
assert(manualPlan.groups[1].allowAiSuggestion === true, "manual abstract group should preserve AI suggestion allowance");

const referenceManualPlan = buildGeneratedManualResolutionPlan({
  status: "generated_rules_unresolved",
  summary: {
    manual_resolution_plan: {
      manual_action_count: 1,
      groups: [
        {
          resolution_type: "manual_reference_citation_update",
          action_label: "人工补齐正文引用",
          next_action: "在正文补对应 [n] 引用，或删除未被正文引用的参考文献条目后，重新解析源 DOCX 并复跑规则与生成稿复检。",
          action_count: 1,
          rule_ids: ["reference_entries.content.cited_in_body"],
          post_checks: [
            "body_citation_present_after_manual_fix",
            "rerun_same_format_rule",
            "compare_generated_format_new_failed_zero"
          ],
          allow_ai_suggestion: true
        }
      ]
    }
  }
});
assert(referenceManualPlan.groups.length === 1, "reference citation manual plan should keep one group");
assert(referenceManualPlan.groups[0].actionLabel === "人工补齐正文引用", "reference citation group should keep engine wording");
assert(referenceManualPlan.groups[0].ruleIds.includes("reference_entries.content.cited_in_body"), "reference citation group should expose rule id after restore");
assert(referenceManualPlan.groups[0].postChecks.includes("body_citation_present_after_manual_fix"), "reference citation group should expose post-check gates after restore");

const headingManualPlan = buildGeneratedManualResolutionPlan({
  status: "generated_rules_unresolved",
  summary: {
    manual_resolution_plan: {
      manual_action_count: 1,
      groups: [
        {
          resolution_type: "source_docx_manual_update",
          action_label: "人工更新源 DOCX",
          next_action: "人工修改源 DOCX 后重新上传或重新解析，不能由生成稿复检自动写入正文。",
          action_count: 1,
          rule_ids: ["body.structure.no_empty_heading_content"],
          post_checks: ["generated-format-comparison", "rerun_same_format_rule"],
          allow_ai_suggestion: false
        }
      ]
    },
    remaining_action_queue: [
      {
        student: "张鹏峰",
        status: "unresolved",
        rule_id: "body.structure.no_empty_heading_content",
        rule_description: "正文结构树中，三级标题下有正文内容。",
        node_id: "body",
        failure_count: 1,
        failures: [
          "block:244:empty_heading_content:level=3:number=4.3.2:title=4.3.2 批量发布与定时发布:next_sibling=4.3.3:next_sibling_block=247"
        ],
        failure_details: [
          {
            chapter_title: "第4章 系统实现",
            section_title: "4.3.2 批量发布与定时发布",
            role: "subsection_heading",
            block_index: 244,
            text: "4.3.2 批量发布与定时发布",
            expected: "三级标题下必须有正文内容。",
            actual: "当前三级标题只有标题块，未发现正文内容，下一同级标题 4.3.3 任务撤销与强制删除 从块 247 开始。"
          }
        ],
        manual_resolution: {
          resolution_type: "source_docx_manual_update",
          next_action: "人工修改源 DOCX 后重新上传或重新解析，不能由生成稿复检自动写入正文。"
        }
      }
    ],
    results: [
      {
        remaining_action_queue: [
          {
            student: "张鹏峰",
            status: "unresolved",
            rule_id: "body.structure.no_empty_heading_content",
            failure_count: 1,
            failures: [
              "block:244:empty_heading_content:level=3:number=4.3.2:title=4.3.2 批量发布与定时发布:next_sibling=4.3.3:next_sibling_block=247"
            ],
            failure_details: [
              {
                chapter_title: "第4章 系统实现",
                section_title: "4.3.2 批量发布与定时发布",
                role: "subsection_heading",
                block_index: 244,
                text: "4.3.2 批量发布与定时发布",
                expected: "三级标题下必须有正文内容。",
                actual: "当前三级标题只有标题块，未发现正文内容，下一同级标题 4.3.3 任务撤销与强制删除 从块 247 开始。"
              }
            ],
            manual_resolution: {
              resolution_type: "source_docx_manual_update"
            }
          }
        ]
      }
    ]
  }
});
assert(headingManualPlan.groups[0].issues.length === 1, "manual plan should dedupe summary and result queue issue details");
assertIncludes(headingManualPlan.groups[0].issues[0].location, "第4章 系统实现");
assertIncludes(headingManualPlan.groups[0].issues[0].target, "4.3.2 批量发布与定时发布");
assertIncludes(headingManualPlan.groups[0].issues[0].expected, "三级标题下必须有正文内容");
assertIncludes(headingManualPlan.groups[0].issues[0].actual, "当前三级标题只有标题块");
assert(!("recommendation" in headingManualPlan.groups[0].issues[0]), "manual issue card should not add another recommendation paragraph");
assert(!("description" in headingManualPlan.groups[0].issues[0]), "manual issue card should not repeat expected/actual in a long description");

const manualFollowup = buildManualResolutionFollowupSummary({
  status: "manual_actions_remaining",
  source_session_id: "a0acabcf-9eb3-48d9-854f-4f429cad8f8e",
  source_manual_action_count: 5,
  source_rule_ids: [
    "abstract_en.content.keywords_in_abstract",
    "originality_commitment_signatures.images.complete"
  ],
  cleared_source_rule_ids: ["abstract_en.content.keywords_in_abstract"],
  remaining_source_rule_ids: ["originality_commitment_signatures.images.complete"],
  post_checks: ["asset_present_after_manual_fix", "rerun_same_format_rule"],
  generated_comparison_status: "generated_rules_unresolved",
  generated_unresolved_rule_count: 1,
  generated_new_failed_rule_count: 0,
  generated_structure_issue_count: 0
});
assert(manualFollowup?.statusLabel === "仍有人工整改项", "manual followup should label backend status without rule semantics");
assert(manualFollowup?.sourceManualActionCount === 5, "manual followup should preserve source action count");
assert(manualFollowup?.clearedSourceRuleIds.includes("abstract_en.content.keywords_in_abstract"), "manual followup should expose cleared source rules");
assert(manualFollowup?.remainingSourceRuleIds.includes("originality_commitment_signatures.images.complete"), "manual followup should expose remaining source rules");
assert(manualFollowup?.postChecks.includes("asset_present_after_manual_fix"), "manual followup should expose backend post-checks");

const structureMismatch = rows.find((item) => item.status === "结构未对齐");
assert(structureMismatch, "missing structure mismatch row");
assertIncludes(structureMismatch.ruleId, "generated_structure.parent_mismatch");
assert(structureMismatch.structureNodeId === "chapters[0].sections[0]", "structure mismatch should point to source structure node");
assertIncludes(structureMismatch.location, "源位置：1.1 项目背景及意义");
assertIncludes(structureMismatch.location, "生成位置：1.1 项目背景及意义");
assert(!structureMismatch.location.includes("chapters[0].sections[0]"), "structure mismatch location should not expose raw source path when numbered location exists");
assertIncludes(structureMismatch.target, "结构类型：section");
assertIncludes(structureMismatch.target, "标题：项目背景及意义");
assertIncludes(structureMismatch.description, "父子归属发生漂移");
assert(structureMismatch.blockIndexes.includes(18), "structure mismatch should keep source block");
assert(structureMismatch.blockIndexes.includes(72), "structure mismatch should keep generated block");

const referenceDrift = rows.find((item) => item.ruleId === "generated_structure.content_children_mismatch");
assert(referenceDrift, "missing content children mismatch row");
assertIncludes(referenceDrift.location, "位置：参考文献");
assert(!referenceDrift.location.includes("back_matter[0] / back_matter[0]"), "reference drift should collapse identical source/generated locations");
assertIncludes(referenceDrift.target, "结构类型：references");
assertIncludes(referenceDrift.target, "源子项数：10");
assertIncludes(referenceDrift.target, "生成子项数：20");
assertIncludes(referenceDrift.description, "参考文献、列表或正文条目被重复、丢失或错序");
assert(referenceDrift.structureNodeId === "back_matter[0]", "reference drift should point to references node");

const captionDrift = rows.find((item) => item.ruleId === "generated_structure.caption_binding_mismatch");
assert(captionDrift, "missing caption binding mismatch row");
assertIncludes(captionDrift.location, "位置：块 201");
assertIncludes(captionDrift.location, "类型：图题");
assertIncludes(captionDrift.location, "题注：图4.2 排课冲突检测流程图");
assertIncludes(captionDrift.target, "结构类型：figure_caption");
assertIncludes(captionDrift.target, "变化：missing_generated_binding");
assertIncludes(captionDrift.target, "判定：missing_matching_object");
assertIncludes(captionDrift.target, "对象块：未找到");
assertIncludes(captionDrift.description, "源论文中的题注「图4.2 排课冲突检测流程图」在生成稿里没有找到对应绑定");
assertIncludes(captionDrift.description, "结构树里没有找到相邻对象");

const queueCaptionDrift = buildGeneratedVerificationRows({
  generated_structure_issue_count: 1,
  new_failed_rule_count: 1,
  unresolved_rule_count: 0,
  remaining_action_queue: [
    {
      student: "王五",
      status: "structure_mismatch",
      rule_id: "generated_structure.caption_binding_mismatch",
      rule_description: "生成稿结构与源论文不一致",
      failure_details: [
        {
          issue_type: "caption_binding_mismatch",
          severity: "blocking",
          binding_key: "figure_caption|5.1 意愿申请测试结果图|#1",
          change_kind: "missing_generated_binding",
          source_binding: {
            key: "figure_caption|5.1 意愿申请测试结果图|#1",
            caption_role: "figure_caption",
            caption_text: "5.1 意愿申请测试结果图",
            owner: "",
            bound: false,
            classification: "missing_matching_object",
            reason: "nearby_object_not_found_in_structure_tree",
            caption_kind: "figure",
            caption_block_index: 235,
            object_block_index: null,
            object_role: "",
            object_owner: ""
          }
        }
      ]
    }
  ]
}).find((item) => item.ruleId === "generated_structure.caption_binding_mismatch");
assert(queueCaptionDrift, "missing queue-backed caption mismatch row");
assertIncludes(queueCaptionDrift.location, "位置：块 235");
assertIncludes(queueCaptionDrift.location, "类型：图题");
assertIncludes(queueCaptionDrift.location, "题注：5.1 意愿申请测试结果图");
assertIncludes(queueCaptionDrift.target, "结构类型：figure_caption");
assertIncludes(queueCaptionDrift.target, "变化：missing_generated_binding");
assertIncludes(queueCaptionDrift.target, "对象块：未找到");
assertIncludes(queueCaptionDrift.description, "源论文中的题注「5.1 意愿申请测试结果图」在生成稿里没有找到对应绑定");
assertIncludes(queueCaptionDrift.description, "结构树里没有找到相邻对象");
assert(!queueCaptionDrift.location.includes("结构路径未提供"), "queue caption mismatch should not fall back to missing path");

const fieldMismatchDrift = buildGeneratedVerificationRows({
  generated_structure_issue_count: 2,
  remaining_action_queue: [
    {
      student: "赵六",
      status: "structure_mismatch",
      rule_id: "generated_structure.field_mismatch",
      rule_description: "生成稿结构单元的标题、编号或角色与源论文不一致",
      failure_details: [
        {
          issue_type: "field_mismatch",
          severity: "blocking",
          path: "chapters[0].sections[2].subsections[0]",
          changed_fields: ["title"],
          field_changes: {
            title: {
              before: "研究目标：",
              after: "研究目标"
            }
          },
          source_unit: {
            path: "chapters[0].sections[2].subsections[0]",
            parent_path: "chapters[0].sections[2]",
            type: "subsection",
            role: "subsection_heading",
            number: "1.3.1",
            title: "研究目标：",
            start_block: 144
          },
          generated_unit: {
            path: "chapters[0].sections[2].subsections[0]",
            parent_path: "chapters[0].sections[2]",
            type: "subsection",
            role: "subsection_heading",
            number: "1.3.1",
            title: "研究目标",
            start_block: 77
          }
        }
      ]
    }
  ]
}).find((item) => item.ruleId === "generated_structure.field_mismatch");
assert(fieldMismatchDrift, "missing field mismatch structure row");
assertIncludes(fieldMismatchDrift.location, "位置：1.3.1 研究目标：");
assertIncludes(fieldMismatchDrift.description, "结构字段与源论文不一致：标题");
assertIncludes(fieldMismatchDrift.description, "标题：源稿「研究目标：」，生成稿「研究目标」");

const groupedStructureRows = buildGeneratedVerificationRows({
  summary: {
    results: [
      {
        student: "赵六",
        structure_comparison: {
          issues: [
            {
              issue_type: "content_children_mismatch",
              root_cause_key: "missing_media_object:section:2.5:figure",
              path: "chapters[1].sections[4]",
              source_child_count: 6,
              generated_child_count: 5,
              source_unit: { path: "chapters[1].sections[4]", type: "section", number: "2.5", title: "协同过滤算法", start_block: 166 },
              generated_unit: { path: "chapters[1].sections[4]", type: "section", number: "2.5", title: "协同过滤算法", start_block: 102 }
            },
            {
              issue_type: "caption_binding_mismatch",
              root_cause_key: "missing_media_object:section:2.5:figure",
              change_kind: "missing_generated_binding",
              source_binding: {
                caption_role: "figure_caption",
                caption_text: "图1.1皮尔逊公式图",
                caption_kind: "figure",
                caption_block_index: 170,
                object_block_index: 169,
                bound: true,
                classification: "bound_structural_link"
              },
              generated_binding: {
                caption_role: "figure_caption",
                caption_text: "图1.1皮尔逊公式图",
                caption_kind: "figure",
                caption_block_index: 105,
                object_block_index: null,
                bound: false,
                classification: "missing_structural_link",
                reason: "structural_link_unbound"
              }
            }
          ]
        }
      }
    ]
  }
});
assert(groupedStructureRows.length === 1, `expected grouped structure root cause row, got ${groupedStructureRows.length}`);
assert(groupedStructureRows[0].failureCount === "2", "grouped structure row should expose related issue count");
assertIncludes(groupedStructureRows[0].description, "同一根因合并 2 个结构检查项");
assertIncludes(groupedStructureRows[0].location, "题注：图1.1皮尔逊公式图");

const unresolved = rows.find((item) => item.status === "仍未解决");
assert(unresolved, "missing unresolved row");
assertIncludes(unresolved.target, "章节：第三章 系统设计");
assertIncludes(unresolved.target, "小节：3.2 数据表设计");
assertIncludes(unresolved.target, "题注：表3-1 用户信息表");
assertIncludes(unresolved.target, "角色：表标题");
assertIncludes(unresolved.description, "实际「小四」");
assertIncludes(unresolved.description, "期望「五号」");
assertIncludes(unresolved.description, "对比：源稿失败 1 项，生成稿仍失败 2 项");
assert(unresolved.blockIndexes.includes(18), "unresolved row should keep block index 18");

const citationIssue = rows.find((item) => item.ruleId === "reference_entries.content.cited_in_body");
assert(citationIssue, "missing reference citation row");
assertIncludes(citationIssue.description, "未引用序号：参考文献 [4]");
assertIncludes(citationIssue.description, "原因：参考文献表中存在条目编号，但正文未出现对应引用编号");
assertIncludes(citationIssue.target, "参考文献引用关系");
assert(!citationIssue.target.includes("章节：未定位"), "reference citation target should not show fake missing chapter location");
assert(!citationIssue.description.includes("。。"), "reference citation row should not duplicate punctuation");
assert(!citationIssue.description.includes("missing body citation"), "reference citation row should not expose raw failure text");

const groupedCitationIssues = buildGeneratedVerificationRows({
  remaining_action_queue: [
    {
      student: "赵六",
      status: "unresolved",
      rule_id: "reference_entries.content.cited_in_body",
      rule_description: "每条参考文献都必须在正文中有对应引用。",
      failure_count: 3,
      failures: [
        "missing_body_citation:[15]",
        "missing_body_citation:[16]",
        "missing_body_citation:[17]"
      ],
      failure_details: []
    }
  ]
}).filter((item) => item.ruleId === "reference_entries.content.cited_in_body");
assert(groupedCitationIssues.length === 1, `expected grouped reference citation row, got ${groupedCitationIssues.length}`);
assert(groupedCitationIssues[0].failureCount === "3", "grouped reference citation row should keep aggregate failure count");
assertIncludes(groupedCitationIssues[0].description, "未引用序号：参考文献 [15]、参考文献 [16]、参考文献 [17]");

const created = rows.find((item) => item.status === "新增问题");
assert(created, "missing new failure row");
assertIncludes(created.target, "章节：第四章 系统实现");

const summaryAndQueueRows = buildGeneratedVerificationRows({
  summary: {
    results: [
      {
        student: "赵六",
        comparison: {
          resolved_rules: [
            {
              rule_id: "table.caption.font",
              generated: {
                rule_id: "table.caption.font",
                failure_count: 0,
                failures: []
              }
            }
          ]
        }
      }
    ],
    remaining_action_queue: [
      {
        student: "赵六",
        status: "unresolved",
        rule_id: "figure_caption.numbering.figure_prefix",
        rule_description: "图标题文本必须使用 `图章号.本章图序号 标题` 格式，不能写成小节编号样式。",
        failure_count: 1,
        failures: [
          "block:251:figure_caption_number_format_invalid:expected=图5.1 系统测试结果图:actual=5.1 系统测试结果图"
        ],
        failure_details: [
          {
            block_index: 251,
            chapter_title: "第5章 系统测试",
            section_title: "5.5 教材选用与审核子系统测试",
            caption_text: "5.1 系统测试结果图",
            text: "5.1 系统测试结果图",
            role: "figure_caption"
          }
        ]
      },
      {
        student: "赵六",
        status: "source_unchecked_failed",
        rule_id: "abstract_en.content.keywords_in_abstract",
        rule_description: "英文摘要关键词应在摘要正文中有支撑。",
        failure_count: 1,
        failures: ["missing_keyword_support:Online payment"]
      }
    ]
  }
});
const summaryQueueUnresolved = summaryAndQueueRows.find((item) => item.ruleId === "figure_caption.numbering.figure_prefix");
assert(summaryQueueUnresolved, "queue-backed unresolved row should survive when summary.results exists");
assertIncludes(summaryQueueUnresolved.target, "题注：5.1 系统测试结果图");
const summaryQueueUnchecked = summaryAndQueueRows.find((item) => item.status === "源稿未检查");
assert(summaryQueueUnchecked, "source_unchecked_failed should map to 源稿未检查");

const autoFixOnlyRows = buildGeneratedVerificationRows({
  status: "generated_rules_unresolved",
  summary: {
    unresolved_rule_count: 1,
    new_failed_rule_count: 0,
    remaining_action_queue: [
      {
        student: "论文",
        status: "unresolved",
        rule_id: "formula_caption.numbering.chapter_sequence",
        rule_description: "公式标题文本必须使用 `公式章号.本章公式序号 标题` 格式。",
        failure_count: 1,
        failures: [
          "block:108:formula_caption_number_format_invalid:expected=公式2.1 皮尔逊公式:actual=公式2.1皮尔逊公式"
        ],
        failure_details: [
          {
            block_index: 108,
            chapter_title: "第2章 相关技术",
            caption_text: "公式2.1皮尔逊公式",
            text: "公式2.1皮尔逊公式",
            role: "formula_caption"
          }
        ],
        fix_gate: {
          disposition: "auto_apply",
          fix_strategy: "rewrite_caption_prefix",
          approval_required: false,
          auto_apply: true
        },
        fix_strategy: "rewrite_caption_prefix",
        auto_apply_fix: true,
        requires_human_approval: false
      }
    ],
    manual_resolution_plan: {
      schema_version: "generated-manual-resolution-plan.v1",
      status: "clear",
      manual_action_count: 0,
      groups: []
    }
  }
});
const autoFixFormulaIssue = autoFixOnlyRows.find((item) => item.ruleId === "formula_caption.numbering.chapter_sequence");
assert(autoFixFormulaIssue, "auto-fixable generated issue should still appear in issue list");
assert(autoFixFormulaIssue.status === "仍未解决", "auto-fixable generated issue remains unresolved until rerun clears it");
assertIncludes(autoFixFormulaIssue.fixGateLabel, "可自动修复");
assertIncludes(autoFixFormulaIssue.location, "题注：公式2.1皮尔逊公式");
assertIncludes(autoFixFormulaIssue.description, "实际「公式2.1皮尔逊公式」");
assertIncludes(created.target, "小节：4.1 登录实现");
assertIncludes(created.target, "题注：图4-1 登录流程图");
assertIncludes(created.target, "角色：图标题");
assert(created.blockIndexes.includes(27), "new failure row should keep block index 27");

const comparisonAndQueueDuplicateRows = buildGeneratedVerificationRows({
  summary: {
    results: [
      {
        student: "陈浩扬",
        comparison: {
          unresolved_rules: [
            {
              rule_id: "reference_entries.content.body_citation_format",
              source: {
                rule_id: "reference_entries.content.body_citation_format",
                failure_count: 1,
                failures: ["block:315:nonstandard_citation_context=参考文献[5]"]
              },
              generated: {
                rule_id: "reference_entries.content.body_citation_format",
                rule_description: "正文引用使用标准 `[n]` 上标引用标记。",
                failure_count: 1,
                failure_details: [
                  {
                    block_index: 269,
                    chapter_title: "第5章 系统测试",
                    section_title: "5.4.2 论文指导与修改闭环子系统测试",
                    caption_text: "表5.4 论文指导与修改闭环核心测试结果",
                    text: "body",
                    role: "表5.4 论文指导与修改闭环核心测试结果 body"
                  }
                ],
                failures: ["block:269:nonstandard_citation_context=参考文献[5]"]
              }
            }
          ]
        }
      }
    ],
    remaining_action_queue: [
      {
        student: "陈浩扬",
        status: "unresolved",
        rule_id: "reference_entries.content.body_citation_format",
        rule_description: "正文引用使用标准 `[n]` 上标引用标记。",
        failure_count: 1,
        failure_details: [
          {
            block_index: 269,
            chapter_title: "第5章 系统测试",
            section_title: "5.4.2 论文指导与修改闭环子系统测试",
            caption_text: "表5.4 论文指导与修改闭环核心测试结果",
            text: "body",
            role: "表5.4 论文指导与修改闭环核心测试结果 body"
          }
        ],
        failures: ["block:269:nonstandard_citation_context=参考文献[5]"]
      }
    ]
  }
}).filter((item) => item.ruleId === "reference_entries.content.body_citation_format");
assert(
  comparisonAndQueueDuplicateRows.length === 1,
  `expected comparison/action queue duplicate citation issue to collapse, got ${comparisonAndQueueDuplicateRows.length}`
);
assertIncludes(comparisonAndQueueDuplicateRows[0].location, "题注：表5.4 论文指导与修改闭环核心测试结果");
assert(
  !comparisonAndQueueDuplicateRows[0].description.includes("对比："),
  "action-queue row should be the primary display source instead of comparison-derived wording"
);

const aiIssue = rows.find((item) => item.ruleId === "abstract_zh.content.keywords_in_abstract");
assert(aiIssue, "missing AI assisted comparison row");
assertIncludes(aiIssue.description, "AI复核：deepseek-api");
assertIncludes(aiIssue.description, "AI未覆盖关键词：教研室管理");
assertIncludes(aiIssue.description, "AI结论：摘要缺少教研室管理的直接表述");
assert(aiIssue.blockIndexes.includes(43), "AI row should keep block index 43");

const abstractSpacingIssue = buildGeneratedVerificationRows({
  status: "generated_rules_compared",
  summary: {
    results: [
      {
        student: "李四",
        comparison: {
          unresolved_rules: [
            {
              rule_id: "abstract_en.spacing.blank_line_before_keywords",
              generated: {
                rule_id: "abstract_en.spacing.blank_line_before_keywords",
                rule_description: "英文关键词前至少隔一个空白段落。",
                failure_count: 2,
                failures: [
                  "block:47:role=abstract_en:text=The system employs the FastAPI asynchron",
                  "block:48:role=abstract_en:text=Functional testing has confirmed that th"
                ],
                failure_details: [
                  {
                    block_index: 47,
                    chapter_title: "英文摘要",
                    text: "The system employs the FastAPI asynchron",
                    role: "abstract_en"
                  },
                  {
                    block_index: 48,
                    chapter_title: "英文摘要",
                    text: "Functional testing has confirmed that th",
                    role: "abstract_en"
                  }
                ]
              }
            }
          ],
          resolved_rules: [],
          new_failed_rules: [],
          source_unchecked_failed_rules: []
        }
      }
    ]
  }
}).filter((item) => item.ruleId === "abstract_en.spacing.blank_line_before_keywords");
assert(abstractSpacingIssue.length === 2, `expected 2 abstract spacing rows, got ${abstractSpacingIssue.length}`);
assert(!abstractSpacingIssue[0].description.includes("续表题注格式差异"), "abstract spacing row should not inherit continued table caption diagnosis");
assert(!abstractSpacingIssue[0].location.includes("论文："), "location column should not include paper name");
assert(abstractSpacingIssue[0].blockIndexes.includes(47), "first abstract spacing row should keep block index 47");
assert(abstractSpacingIssue[1].blockIndexes.includes(48), "second abstract spacing row should keep block index 48");

const sourceUnchecked = rows.find((item) => item.status === "源稿未检查");
assert(sourceUnchecked, "missing source unchecked row");
assertIncludes(sourceUnchecked.target, "章节：英文摘要");
assertIncludes(sourceUnchecked.target, "角色：英文关键词");
assert(!sourceUnchecked.location.includes("论文："), "source unchecked location should not include paper name");
assert(sourceUnchecked.blockIndexes.includes(31), "source unchecked row should keep block index 31");

const chapterStructureIssues = buildGeneratedVerificationRows({
  status: "generated_rules_compared",
  summary: {
    results: [
      {
        student: "王五",
        comparison: {
          unresolved_rules: [
            {
              generated: {
                rule_id: "chapter.structure.required_children",
                rule_description: "每个章节都有标题和至少一个小节。",
                failure_count: 2,
                failures: [
                  "chapter:第1章:missing_child:chapter_title",
                  "chapter:第1章:missing_child:section"
                ],
                failure_details: []
              }
            }
          ],
          resolved_rules: [],
          new_failed_rules: [],
          source_unchecked_failed_rules: []
        }
      }
    ]
  }
}).filter((item) => item.ruleId === "chapter.structure.required_children");
assert(chapterStructureIssues.length === 2, `expected 2 chapter required children rows, got ${chapterStructureIssues.length}`);
assertIncludes(chapterStructureIssues[0].location, "章节 第1章");
assertIncludes(chapterStructureIssues[0].target, "章节：第1章");
assert(!chapterStructureIssues[0].target.includes("未定位"), "chapter required children should not fall back to unresolved target text");
assertIncludes(chapterStructureIssues[0].target, "缺失节点：章节标题");
assertIncludes(chapterStructureIssues[0].description, "章节 第1章缺少规则要求的子节点 章节标题");
assertIncludes(chapterStructureIssues[1].target, "缺失节点：二级标题");
assertIncludes(chapterStructureIssues[1].description, "章节 第1章缺少规则要求的子节点 二级标题");

const backMatterStructureIssue = buildGeneratedVerificationRows({
  status: "generated_rules_compared",
  summary: {
    results: [
      {
        student: "赵六",
        comparison: {
          unresolved_rules: [
            {
              generated: {
                rule_id: "back_matter.structure.required_children",
                rule_description: "后置部分包含参考文献和致谢。",
                node_id: "back_matter",
                failure_count: 1,
                failures: [
                  "missing_child:acknowledgements"
                ],
                failure_details: []
              }
            }
          ],
          resolved_rules: [],
          new_failed_rules: [],
          source_unchecked_failed_rules: []
        }
      }
    ]
  }
}).find((item) => item.ruleId === "back_matter.structure.required_children");
assert(backMatterStructureIssue, "missing back matter required children row");
assertIncludes(backMatterStructureIssue.location, "位置：后置部分");
assertIncludes(backMatterStructureIssue.target, "结构范围：后置部分");
assertIncludes(backMatterStructureIssue.target, "缺失节点：致谢");
assertIncludes(backMatterStructureIssue.description, "后置部分缺少规则要求的子节点 致谢");
assert(!backMatterStructureIssue.target.includes("块 0"), "back matter required children should not degrade to block 0");
assert(!backMatterStructureIssue.target.includes("未落到章节树"), "back matter required children should not use unresolved chapter fallback");

const acknowledgementsStructureIssues = buildGeneratedVerificationRows({
  status: "generated_rules_compared",
  summary: {
    results: [
      {
        student: "郑七",
        comparison: {
          unresolved_rules: [
            {
              generated: {
                rule_id: "acknowledgements.structure.required_children",
                rule_description: "致谢标题和正文均存在。",
                node_id: "acknowledgements",
                failure_count: 2,
                failures: [
                  "missing_child:acknowledgements_title",
                  "missing_child:acknowledgements_body"
                ],
                failure_details: []
              }
            }
          ],
          resolved_rules: [],
          new_failed_rules: [],
          source_unchecked_failed_rules: []
        }
      }
    ]
  }
}).filter((item) => item.ruleId === "acknowledgements.structure.required_children");
assert(acknowledgementsStructureIssues.length === 2, `expected 2 acknowledgements rows, got ${acknowledgementsStructureIssues.length}`);
assertIncludes(acknowledgementsStructureIssues[0].location, "位置：致谢部分");
assertIncludes(acknowledgementsStructureIssues[0].target, "结构范围：致谢部分");
assertIncludes(acknowledgementsStructureIssues[0].target, "缺失节点：致谢标题");
assertIncludes(acknowledgementsStructureIssues[0].description, "致谢部分缺少规则要求的子节点 致谢标题");
assertIncludes(acknowledgementsStructureIssues[1].target, "缺失节点：致谢正文");
assertIncludes(acknowledgementsStructureIssues[1].description, "致谢部分缺少规则要求的子节点 致谢正文");

const referencesStructureIssue = buildGeneratedVerificationRows({
  status: "generated_rules_compared",
  summary: {
    results: [
      {
        student: "孙八",
        comparison: {
          unresolved_rules: [
            {
              generated: {
                rule_id: "references.structure.required_children",
                rule_description: "参考文献标题和条目均存在。",
                node_id: "references",
                failure_count: 1,
                failures: [
                  "missing_child:reference_entries"
                ],
                failure_details: []
              }
            }
          ],
          resolved_rules: [],
          new_failed_rules: [],
          source_unchecked_failed_rules: []
        }
      }
    ]
  }
}).find((item) => item.ruleId === "references.structure.required_children");
assert(referencesStructureIssue, "missing references required children row");
assertIncludes(referencesStructureIssue.location, "位置：参考文献部分");
assertIncludes(referencesStructureIssue.target, "结构范围：参考文献部分");
assertIncludes(referencesStructureIssue.target, "缺失节点：参考文献条目");
assertIncludes(referencesStructureIssue.description, "参考文献部分缺少规则要求的子节点 参考文献条目");

const resolved = rows.find((item) => item.status === "已自动解决");
assert(resolved, "missing resolved row");
assertIncludes(resolved.target, "章节：摘要");
assertIncludes(resolved.target, "角色：正文段落");

assert(labelComparisonStatus("generated_rules_compared", 0) === "已完成", "expected compared status to be complete");
assert(labelComparisonStatus("generated_rules_new_failures", 1) === "有待处理", "expected blocking risk to take precedence");
assert(labelComparisonStatus("generated_structure_mismatch", 0) === "结构未对齐", "expected structure mismatch label");
assert(labelComparisonStatus("generated_structure_blocked", 0) === "结构对比受阻", "expected structure blocked label");

const blockedRows = buildGenerationBlockedRows({
  status: "generation_blocked_by_missing_parse",
  generation: {
    status: "generation_blocked_by_missing_parse",
    summary: {
      reason: "parse_artifacts_missing",
      missing: ["paper_structure_tree_path"]
    }
  }
});
assert(blockedRows.length === 1, `expected one blocked generation row, got ${blockedRows.length}`);
assert(blockedRows[0].status === "生成受阻", "blocked row should be visible as a blocking issue");
assertIncludes(blockedRows[0].target, "paper-structure-tree.json");
assertIncludes(blockedRows[0].description, "重新解析");

const queueBackedRows = buildGeneratedVerificationRows({
  generated_structure_issue_count: 0,
  new_failed_rule_count: 3,
  unresolved_rule_count: 0,
  remaining_action_queue: [
    {
      student: "基于Python的教研室教学任务管理系统设计与实现 (1)",
      status: "new_failed",
      rule_id: "figure_caption.binding.nearby_figure",
      rule_description: "图题与同一章节范围内相邻的图对象绑定，且图对象角色与题注文本一致。",
      node_id: "figure_caption",
      failure_count: 1,
      failures: [
        "figure_caption.binding.nearby_figure:block:201:classification=object_distance_exceeds_window:reason=matching_object_outside_3_blocks:text=图4.2 排课冲突检测流程图"
      ]
    },
    {
      student: "基于Python的教研室教学任务管理系统设计与实现 (1)",
      status: "new_failed",
      rule_id: "table_caption.structure.continued_table_caption",
      rule_description: "跨页拆分的表格后续片段必须有续表题注。",
      node_id: "table_caption",
      failure_count: 2,
      failures: [
        "block:239:missing_continued_caption_before_table:previous_table_block=238",
        "block:245:missing_continued_caption_before_table:previous_table_block=244"
      ]
    },
    {
      student: "基于Python的教研室教学任务管理系统设计与实现 (1)",
      status: "new_failed",
      rule_id: "abstract_zh_en.ai.semantic_consistency",
      rule_description: "英文摘要与中文摘要主题一致。",
      node_id: "abstract_en",
      failure_count: 1,
      failures: [
        "block:51:abstract_length_ratio=7.29:expected=2.00-6.50"
      ]
    }
  ],
  repair_report: {
    items: [
      {
        student: "基于Python的教研室教学任务管理系统设计与实现 (1)",
        status: "resolved_by_template_generation",
        rule_id: "abstract_en_body.style.en_abstract_body",
        rule_description: "英文摘要正文段落使用 `英文摘要内容` 样式。",
        failure_count: 1,
        failures: ["block:46:expected=英文摘要内容:actual=none"]
      }
    ]
  }
});
assert(queueBackedRows.length === 4, `expected 4 queue-backed rows, got ${queueBackedRows.length}`);
const queueFigureIssue = queueBackedRows.find((item) => item.ruleId === "figure_caption.binding.nearby_figure");
assert(queueFigureIssue, "missing queue-backed figure caption issue");
assert(queueFigureIssue.status === "新增问题", "queue-backed figure issue should be treated as new");
assertIncludes(queueFigureIssue.location, "位置：块 201");
assertIncludes(queueFigureIssue.target, "章节：未落到章节树（可先按块 201 回看）");
assertIncludes(queueFigureIssue.description, "同章 3 块窗口内没有找到对应图片对象");

const queueTableIssues = queueBackedRows.filter((item) => item.ruleId === "table_caption.structure.continued_table_caption");
assert(queueTableIssues.length === 2, `expected 2 queue-backed continued table rows, got ${queueTableIssues.length}`);
assertIncludes(queueTableIssues[0].location, "位置：块 239");
assertIncludes(queueTableIssues[0].description, "块 239 的表格前缺少续表标题（上一段表格块 238）");
assertIncludes(queueTableIssues[1].location, "位置：块 245");
assertIncludes(queueTableIssues[1].description, "块 245 的表格前缺少续表标题（上一段表格块 244）");

const queueAbstractIssue = queueBackedRows.find((item) => item.ruleId === "abstract_zh_en.ai.semantic_consistency");
assert(queueAbstractIssue, "missing queue-backed abstract consistency issue");
assertIncludes(queueAbstractIssue.location, "位置：块 51");
assertIncludes(queueAbstractIssue.description, "长度比例为 7.29");

const signatureRows = buildGeneratedVerificationRows({
  status: "generated_rules_unresolved",
  summary: {
    unresolved_rule_count: 4,
    remaining_action_queue: [
      {
        student: "基于Python的教研室教学任务管理系统设计与实现5.9",
        status: "unresolved",
        rule_id: "copyright_authorization_signatures.images.complete",
        rule_description: "版权使用授权书签名区必须包含 3 个图片签名槽：作者签名、指导教师签名 1、指导教师签名 2。",
        node_id: "copyright_authorization_signatures",
        failure_count: 2,
        failures: [
          "missing_signature_image_slot:advisor_signature_image_1",
          "missing_signature_image_slot:advisor_signature_image_2"
        ],
        fix_gate: {
          disposition: "manual_approval_required",
          fix_strategy: "block_for_asset",
          approval_required: true,
          auto_apply: false,
          allow_ai_suggestion: false
        },
        fix_strategy: "block_for_asset",
        auto_apply_fix: false,
        requires_human_approval: true,
        recommended_action: "补齐缺失签名图片资产；不得用自动生成内容绕过交付门禁。"
      },
      {
        student: "基于Python的教研室教学任务管理系统设计与实现5.9",
        status: "unresolved",
        rule_id: "originality_commitment_signatures.complete",
        rule_description: "独创性承诺签名区包含作者签名、指导教师确认签名和两个日期。",
        node_id: "originality_commitment_signatures",
        failure_count: 1,
        failures: ["missing_signature_fragment:指导教师确认签名"],
        fix_gate: {
          disposition: "manual_approval_required",
          fix_strategy: "none",
          approval_required: true,
          auto_apply: false,
          allow_ai_suggestion: false
        },
        auto_apply_fix: false,
        requires_human_approval: true,
        recommended_action: "补齐缺失签名文本；签名页固定资产需要人工确认。"
      },
      {
        student: "基于Python的教研室教学任务管理系统设计与实现5.9",
        status: "unresolved",
        rule_id: "abstract_en.content.keywords_in_abstract",
        rule_description: "英文摘要关键词应在摘要正文中有支撑。",
        node_id: "abstract_en",
        failure_count: 1,
        failures: ["block:50:keyword_not_in_abstract:Visual Analysis"],
        fix_gate: {
          disposition: "manual_approval_required",
          fix_strategy: "manual_rewrite_abstract_or_keywords",
          approval_required: true,
          auto_apply: false,
          allow_ai_suggestion: true
        },
        fix_strategy: "manual_rewrite_abstract_or_keywords",
        auto_apply_fix: false,
        requires_human_approval: true,
        recommended_action: "调整摘要正文或关键词，使每个关键词在摘要中有明确表述。"
      }
    ]
  }
});
assert(signatureRows.length === 4, `expected signature/manual rows to expand to 4 issues, got ${signatureRows.length}`);
const copyrightSignatureImage = signatureRows.find((item) => item.ruleId === "copyright_authorization_signatures.images.complete");
assert(copyrightSignatureImage, "missing copyright signature image issue");
assert(copyrightSignatureImage.status === "仍未解决", "signature assets should stay unresolved");
assertIncludes(copyrightSignatureImage.location, "版权使用授权书签名区");
assert(!copyrightSignatureImage.location.includes("块 0"), "signature issue without block evidence must not fake block 0");
assertIncludes(copyrightSignatureImage.target, "指导教师签名图片 1");
assertIncludes(copyrightSignatureImage.description, "不得用自动生成内容绕过交付门禁");
assertIncludes(copyrightSignatureImage.fixGateLabel, "需人工批准");
assertIncludes(copyrightSignatureImage.fixGateLabel, "补齐签名资产");

const originalitySignatureText = signatureRows.find((item) => item.ruleId === "originality_commitment_signatures.complete");
assert(originalitySignatureText, "missing originality signature text issue");
assertIncludes(originalitySignatureText.location, "独创性承诺签名区");
assertIncludes(originalitySignatureText.target, "指导教师确认签名");
assertIncludes(originalitySignatureText.fixGateLabel, "需人工批准");

const manualAbstractRewrite = signatureRows.find((item) => item.ruleId === "abstract_en.content.keywords_in_abstract");
assert(manualAbstractRewrite, "missing manual abstract keyword issue");
assertIncludes(manualAbstractRewrite.fixGateLabel, "需人工批准");
assertIncludes(manualAbstractRewrite.fixGateLabel, "人工改写摘要/关键词");
assertIncludes(manualAbstractRewrite.fixGateLabel, "可由 AI 给出建议");

const emptyHeadingRows = buildGeneratedVerificationRows({
  status: "generated_rules_unresolved",
  summary: {
    unresolved_rule_count: 1,
    remaining_action_queue: [
      {
        student: "论文",
        status: "unresolved",
        rule_id: "body.structure.no_empty_heading_content",
        rule_description: "正文结构树中，一级标题下有正文或二级标题，二级标题下有正文或三级标题，三级标题下有正文内容。",
        node_id: "body",
        category: "structure",
        level: "required",
        failure_count: 1,
        failures: [
          "block:244:empty_heading_content:level=3:number=4.3.2:title=4.3.2 批量发布与定时发布:next_sibling=4.3.3:next_sibling_block=247"
        ],
        failure_details: [
          {
            chapter: "第4章 系统实现",
            section: "4.3.2 批量发布与定时发布",
            role: "subsection_heading",
            block_index: 244,
            text: "4.3.2 批量发布与定时发布",
            expected: "三级标题下必须有正文内容。",
            actual: "当前三级标题只有标题块，未发现正文内容，下一同级标题 4.3.3 任务撤销与强制删除 从块 247 开始。",
            next_sibling_number: "4.3.3",
            next_sibling_title: "任务撤销与强制删除",
            next_sibling_block: 247
          }
        ],
        fix_gate: {
          disposition: "manual_approval_required",
          fix_strategy: "manual_confirm_or_fill_empty_heading",
          approval_required: true,
          auto_apply: false,
          allow_ai_suggestion: false
        },
        fix_strategy: "manual_confirm_or_fill_empty_heading",
        requires_human_approval: true,
        recommended_action: "人工确认该标题下是否确实缺少正文；若确实缺失，请补写正文、删除标题或并入相邻小节；若源稿已有正文，请回到结构解析证据修正文档归属后复跑。"
      }
    ]
  }
});
assert(emptyHeadingRows.length === 1, `expected one empty heading row, got ${emptyHeadingRows.length}`);
const emptyHeadingIssue = emptyHeadingRows[0];
assertIncludes(emptyHeadingIssue.location, "第4章 系统实现");
assertIncludes(emptyHeadingIssue.location, "4.3.2 批量发布与定时发布");
assertIncludes(emptyHeadingIssue.target, "当前识别：三级标题");
assertIncludes(emptyHeadingIssue.target, "标题块：244");
assertIncludes(emptyHeadingIssue.target, "识别到的子内容：0 项");
assertIncludes(emptyHeadingIssue.target, "下一同级标题：4.3.3 任务撤销与强制删除（块 247）");
assertIncludes(emptyHeadingIssue.description, "问题：4.3.2 批量发布与定时发布 是标题节点");
assertIncludes(emptyHeadingIssue.description, "当前识别：当前三级标题只有标题块");
assertIncludes(emptyHeadingIssue.description, "处理建议：人工确认该标题下是否确实缺少正文");
assertIncludes(emptyHeadingIssue.fixGateLabel, "待确认：标题下无正文");

const queueResolvedIssue = queueBackedRows.find((item) => item.ruleId === "abstract_en_body.style.en_abstract_body");
assert(!queueResolvedIssue, "repair report summary should not appear when comparison or action queue rows exist");

const repairOnlyRows = buildGeneratedVerificationRows({
  repair_report: {
    items: [
      {
        student: "李四",
        status: "resolved_by_template_generation",
        rule_id: "toc_title.style.toc_title",
        rule_description: "目录标题使用 `目录标题` 样式。",
        failure_count: 1,
        failures: ["block:52:expected=目录标题:actual=toc 1"]
      }
    ]
  }
});
const repairOnlyRow = repairOnlyRows.find((item) => item.ruleId === "toc_title.style.toc_title");
assert(repairOnlyRow, "repair report should remain a fallback when comparison rows are absent");
assert(repairOnlyRow.status === "已自动解决", "repair fallback should map to resolved");

const comparisonWithRepairSummaryRows = buildGeneratedVerificationRows({
  results: [
    {
      student: "王五",
      comparison: {
        resolved_rules: [
          {
            rule_id: "abstract_en_body.style.latin_font_times_new_roman",
            rule_description: "英文摘要正文中的英文和数字应使用 Times New Roman。",
            failure_count: 1,
            failure_details: [
              {
                chapter: "英文摘要",
                role: "abstract_en",
                block_index: 46,
                failure: "block:46:run:missing_rFonts"
              }
            ]
          }
        ]
      }
    }
  ],
  repair_report: {
    items: [
      {
        student: "王五",
        status: "resolved_by_template_generation",
        rule_id: "abstract_en_body.style.latin_font_times_new_roman",
        rule_description: "英文摘要正文中的英文和数字应使用 Times New Roman。",
        source_failures: ["block:46:run:missing_rFonts"]
      }
    ]
  }
});
const resolvedRows = comparisonWithRepairSummaryRows.filter((item) => item.ruleId === "abstract_en_body.style.latin_font_times_new_roman");
assert(resolvedRows.length === 1, `expected comparison row to suppress repair summary duplicate, got ${resolvedRows.length}`);
assertIncludes(resolvedRows[0].location, "英文摘要");
assert(!resolvedRows[0].location.includes("未提供章节定位"), "comparison row should preserve source failure details location");

const staleKeywordRows = buildGeneratedVerificationRows({
  results: [
    {
      student: "赵六",
      comparison: {
        resolved_rules: [
          {
            rule_id: "abstract_en.format.keyword_separator",
            rule_description: "英文摘要 Keywords 行应保留 `Keywords: ` 后的一个空格。",
            node_id: "abstract_en_keywords",
            failure_count: 1,
            failures: ["abstract_en_keywords_target_not_found"],
            failure_details: [],
            generated_status: "passed"
          }
        ]
      }
    }
  ]
});
const staleKeywordRow = staleKeywordRows.find((item) => item.ruleId === "abstract_en.format.keyword_separator");
assert(staleKeywordRow, "missing stale keyword comparison row");
assertIncludes(staleKeywordRow.location, "英文关键词");
assert(!staleKeywordRow.location.includes("未提供章节定位"), "abstract keyword node id should provide a readable fixes-page location");
assertIncludes(staleKeywordRow.target, "结构范围：英文关键词");
assert(!staleKeywordRow.target.includes("章节：未定位"), "abstract keyword node id should not fall back to missing chapter target");

console.log("generation lib smoke passed");

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function assertIncludes(value, expected) {
  assert(String(value).includes(expected), `expected ${JSON.stringify(value)} to include ${JSON.stringify(expected)}`);
}
