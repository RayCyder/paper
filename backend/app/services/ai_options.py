from __future__ import annotations

from typing import Any

from app.core.config import (
    AI_CODEX_COMMAND,
    AI_DEEPSEEK_API_KEY,
    AI_DEEPSEEK_BASE_URL,
    AI_DEEPSEEK_MODEL,
    AI_ENABLED,
    AI_GEMINI_COMMAND,
    AI_PROVIDERS,
    AI_TIMEOUT,
)

from paper_formater import AiOptions


def default_ai_options() -> AiOptions:
    return AiOptions(
        use_ai=AI_ENABLED,
        providers=AI_PROVIDERS,
        codex_command=AI_CODEX_COMMAND,
        gemini_command=AI_GEMINI_COMMAND,
        deepseek_api_key=AI_DEEPSEEK_API_KEY,
        deepseek_base_url=AI_DEEPSEEK_BASE_URL,
        deepseek_model=AI_DEEPSEEK_MODEL,
        timeout=AI_TIMEOUT,
    )


def ai_runtime_summary() -> dict[str, Any]:
    return {
        "use_ai": AI_ENABLED,
        "providers": list(AI_PROVIDERS),
        "deepseek_base_url": AI_DEEPSEEK_BASE_URL,
        "deepseek_model": AI_DEEPSEEK_MODEL,
        "deepseek_api_key_configured": bool(AI_DEEPSEEK_API_KEY),
        "timeout": AI_TIMEOUT,
    }
