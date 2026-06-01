from __future__ import annotations

from typing import Any

from app.core.config import (
    AI_CODEX_COMMAND,
    AI_DEEPSEEK_API_KEY,
    AI_DEEPSEEK_BASE_URL,
    AI_DEEPSEEK_MODEL,
    AI_DEEPSEEK_THINKING_TYPE,
    AI_DASHSCOPE_API_KEY,
    AI_DASHSCOPE_BASE_URL,
    AI_DASHSCOPE_MODEL,
    AI_DASHSCOPE_THINKING_TYPE,
    AI_ENABLED,
    AI_GEMINI_COMMAND,
    AI_PROVIDERS,
    AI_TIMEOUT,
    PARSE_AI_ENABLED,
    STRUCTURE_AI_REVIEW_ENABLED,
    TASK_TIMEOUT_SECONDS,
)

from paper_formater import AiOptions


def default_ai_options() -> AiOptions:
    return build_ai_options(use_ai=AI_ENABLED)


def default_parse_ai_options() -> AiOptions:
    return build_ai_options(use_ai=PARSE_AI_ENABLED)


def build_ai_options(*, use_ai: bool) -> AiOptions:
    provider_timeout = AI_TIMEOUT
    if TASK_TIMEOUT_SECONDS > 0:
        provider_timeout = min(provider_timeout, TASK_TIMEOUT_SECONDS)
    return AiOptions(
        use_ai=use_ai,
        providers=AI_PROVIDERS,
        codex_command=AI_CODEX_COMMAND,
        gemini_command=AI_GEMINI_COMMAND,
        deepseek_api_key=AI_DEEPSEEK_API_KEY,
        deepseek_base_url=AI_DEEPSEEK_BASE_URL,
        deepseek_model=AI_DEEPSEEK_MODEL,
        deepseek_thinking_type=AI_DEEPSEEK_THINKING_TYPE,
        dashscope_api_key=AI_DASHSCOPE_API_KEY,
        dashscope_base_url=AI_DASHSCOPE_BASE_URL,
        dashscope_model=AI_DASHSCOPE_MODEL,
        dashscope_thinking_type=AI_DASHSCOPE_THINKING_TYPE,
        timeout=provider_timeout,
    )


def ai_runtime_summary() -> dict[str, Any]:
    return {
        "use_ai": AI_ENABLED,
        "providers": list(AI_PROVIDERS),
        "deepseek_base_url": AI_DEEPSEEK_BASE_URL,
        "deepseek_model": AI_DEEPSEEK_MODEL,
        "deepseek_thinking_type": AI_DEEPSEEK_THINKING_TYPE,
        "deepseek_api_key_configured": bool(AI_DEEPSEEK_API_KEY),
        "dashscope_base_url": AI_DASHSCOPE_BASE_URL,
        "dashscope_model": AI_DASHSCOPE_MODEL,
        "dashscope_thinking_type": AI_DASHSCOPE_THINKING_TYPE,
        "dashscope_api_key_configured": bool(AI_DASHSCOPE_API_KEY),
        "parse_use_ai": PARSE_AI_ENABLED,
        "structure_ai_review_enabled": STRUCTURE_AI_REVIEW_ENABLED,
        "timeout": min(AI_TIMEOUT, TASK_TIMEOUT_SECONDS) if TASK_TIMEOUT_SECONDS > 0 else AI_TIMEOUT,
        "configured_timeout": AI_TIMEOUT,
        "task_timeout_seconds": TASK_TIMEOUT_SECONDS,
    }
