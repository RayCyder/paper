from __future__ import annotations

import os
import sys
from pathlib import Path


APP_ROOT = Path(__file__).resolve().parents[2]
WEB_ROOT = APP_ROOT.parent
WORKSPACE_ROOT = WEB_ROOT.parent
PAPER_FORMATER_ROOT = WORKSPACE_ROOT / "paper-formater"
PAPER_FORMATER_SRC = PAPER_FORMATER_ROOT / "src"

if PAPER_FORMATER_SRC.exists() and str(PAPER_FORMATER_SRC) not in sys.path:
    sys.path.insert(0, str(PAPER_FORMATER_SRC))

DATA_ROOT = APP_ROOT / ".data"
DOCUMENTS_DIR = DATA_ROOT / "documents"
SESSIONS_DIR = DATA_ROOT / "sessions"
TASKS_DIR = DATA_ROOT / "tasks"
DEFAULT_TEMPLATE_DOCX = PAPER_FORMATER_ROOT / "广州科技职业技术大学.docx"
PAPER_FORMATER_DOCS_DIR = PAPER_FORMATER_ROOT / "docs"
TASK_BACKEND = os.getenv("PAPER_WEB_TASK_BACKEND", "thread")
TASK_THREAD_WORKERS = int(os.getenv("PAPER_WEB_TASK_THREAD_WORKERS", "2"))
