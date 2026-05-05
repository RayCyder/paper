from __future__ import annotations

from app.core.config import PAPER_FORMATER_DOCS_DIR  # noqa: F401 - imports configure engine path first

from paper_formater import GenerationOptions, PaperFormatterService


formatter_service = PaperFormatterService(docs_dir=PAPER_FORMATER_DOCS_DIR)

__all__ = ["GenerationOptions", "formatter_service"]
