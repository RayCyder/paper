from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class StructureConfirmationRequest(BaseModel):
    decisions: list[dict[str, Any]] = Field(default_factory=list)
    notes: str = ""
    confirmed_by: str = "web-user"


class StructureRevisionMarksRequest(BaseModel):
    confirmation_path: str | None = None
    created_by: str = "web-user"


class StructureAiReviewRequest(BaseModel):
    target: dict[str, Any] = Field(default_factory=dict)


class StructureAiReviewApplyRequest(BaseModel):
    review_id: str = ""
    target: dict[str, Any] = Field(default_factory=dict)


class GenerationRequest(BaseModel):
    template_docx: str | None = None
    strict: bool = False
    strict_level: str | None = None
    table_fill_mode: str = "structured-cells"


class AiEvidenceAuditRequest(BaseModel):
    tasks_path: str | None = None


class AiPreviewRequest(BaseModel):
    tasks_path: str | None = None


class ApplyPreviewFixesRequest(BaseModel):
    approved_preview_ids: list[str] = Field(default_factory=list)
    approve_all_preview_ready: bool = False


class ApplyPreviewAndRerunRequest(ApplyPreviewFixesRequest, GenerationRequest):
    pass


class FixApprovalRequest(BaseModel):
    action: str = Field(min_length=1)
    approved_by: str = "web-user"
    human_notes: str = ""
    suggested_fix: Any | None = None


class UserMarkCreateRequest(BaseModel):
    surface: str = Field(min_length=1)
    target: dict[str, Any]
    issue_type: str = Field(min_length=1)
    description: str = Field(min_length=1)
    expected: Any | None = None
    actual: Any | None = None
    evidence: dict[str, Any] = Field(default_factory=dict)
    created_by: str = "web-user"


class UserMarkReviewRequest(BaseModel):
    review_status: str = Field(min_length=1)
    reviewer: str = "web-user"
    notes: str = ""


class UserMarkDraftExportRequest(BaseModel):
    include_statuses: list[str] = Field(default_factory=lambda: ["accepted"])


class UserMarkDraftReplayRequest(BaseModel):
    drafts_dir: str | None = None


class UserMarkPatchPreviewRequest(UserMarkDraftReplayRequest):
    replay_path: str | None = None


class UserMarkReviewPackageRequest(UserMarkPatchPreviewRequest):
    preview_path: str | None = None


class UserMarkPromotionPlanRequest(UserMarkReviewPackageRequest):
    package_path: str | None = None


class UserMarkMergePackageRequest(UserMarkPromotionPlanRequest):
    plan_path: str | None = None


class UserMarkMergeGateRequest(UserMarkDraftReplayRequest):
    plan_path: str | None = None
    merge_package_path: str | None = None
