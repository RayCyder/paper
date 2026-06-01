from __future__ import annotations

import os
import sys
from pathlib import Path


def _env_bool(name: str, default: bool) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() not in {"0", "false", "no", "off", ""}


def _env_csv(name: str, default: str) -> tuple[str, ...]:
    raw = os.getenv(name, default)
    return tuple(item.strip() for item in raw.split(",") if item.strip())


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _env_path(name: str, default: Path) -> Path:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return Path(raw).expanduser().resolve()


APP_ROOT = Path(__file__).resolve().parents[2]
WEB_ROOT = APP_ROOT.parent
WORKSPACE_ROOT = _env_path("PAPER_WEB_WORKSPACE_ROOT", WEB_ROOT.parent)
PAPER_FORMATER_ROOT = _env_path("PAPER_WEB_PAPER_FORMATER_ROOT", WORKSPACE_ROOT / "paper-formater")
PAPER_FORMATER_SRC = _env_path("PAPER_WEB_PAPER_FORMATER_SRC", PAPER_FORMATER_ROOT / "src")

if PAPER_FORMATER_SRC.exists() and str(PAPER_FORMATER_SRC) not in sys.path:
    sys.path.insert(0, str(PAPER_FORMATER_SRC))

DATA_ROOT = APP_ROOT / ".data"
DOCUMENTS_DIR = DATA_ROOT / "documents"
SESSIONS_DIR = DATA_ROOT / "sessions"
TASKS_DIR = DATA_ROOT / "tasks"
TASK_MESSAGES_DIR = DATA_ROOT / "task_messages"
DEFAULT_TEMPLATE_DOCX = PAPER_FORMATER_ROOT / "广州科技职业技术大学.docx"
PAPER_FORMATER_DOCS_DIR = _env_path("PAPER_WEB_PAPER_FORMATER_DOCS_DIR", PAPER_FORMATER_ROOT / "docs")
TASK_BACKEND = os.getenv("PAPER_WEB_TASK_BACKEND", "thread")
TASK_THREAD_WORKERS = _env_int("PAPER_WEB_TASK_THREAD_WORKERS", 2)
TASK_TIMEOUT_SECONDS = _env_int("PAPER_WEB_TASK_TIMEOUT_SECONDS", 600)
PARSE_TASK_TIMEOUT_SECONDS = _env_int("PAPER_WEB_PARSE_TASK_TIMEOUT_SECONDS", TASK_TIMEOUT_SECONDS)
RULES_TASK_TIMEOUT_SECONDS = _env_int("PAPER_WEB_RULES_TASK_TIMEOUT_SECONDS", TASK_TIMEOUT_SECONDS)
TASK_HEARTBEAT_LEASE_SECONDS = _env_int("PAPER_WEB_TASK_HEARTBEAT_LEASE_SECONDS", 120)
AI_ENABLED = _env_bool("PAPER_WEB_AI_ENABLED", True)
AI_PROVIDERS = _env_csv("PAPER_WEB_AI_PROVIDERS", "dashscope-api")
AI_CODEX_COMMAND = os.getenv("PAPER_WEB_CODEX_COMMAND", "codex")
AI_GEMINI_COMMAND = os.getenv("PAPER_WEB_GEMINI_COMMAND", "gemini")
AI_DEEPSEEK_API_KEY = os.getenv("PAPER_WEB_DEEPSEEK_API_KEY") or os.getenv("DEEPSEEK_API_KEY")
AI_DEEPSEEK_BASE_URL = os.getenv("PAPER_WEB_DEEPSEEK_BASE_URL", "https://api.deepseek.com")
AI_DEEPSEEK_MODEL = os.getenv("PAPER_WEB_DEEPSEEK_MODEL", "deepseek-v4-flash")
AI_DEEPSEEK_THINKING_TYPE = os.getenv("PAPER_WEB_DEEPSEEK_THINKING_TYPE", "disabled")
AI_DASHSCOPE_API_KEY = os.getenv("PAPER_WEB_DASHSCOPE_API_KEY") or os.getenv("DASHSCOPE_API_KEY")
AI_DASHSCOPE_BASE_URL = os.getenv("PAPER_WEB_DASHSCOPE_BASE_URL", "https://dashscope.aliyuncs.com/compatible-mode/v1")
AI_DASHSCOPE_MODEL = os.getenv("PAPER_WEB_DASHSCOPE_MODEL", "deepseek-v4-flash")
AI_DASHSCOPE_THINKING_TYPE = os.getenv("PAPER_WEB_DASHSCOPE_THINKING_TYPE", "disabled")
AI_TIMEOUT = _env_int("PAPER_WEB_AI_TIMEOUT", 300)
PARSE_AI_ENABLED = _env_bool("PAPER_WEB_PARSE_AI_ENABLED", False)
STRUCTURE_AI_REVIEW_ENABLED = _env_bool("PAPER_WEB_STRUCTURE_AI_REVIEW_ENABLED", True)
