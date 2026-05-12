from __future__ import annotations

import json
from html import escape
from pathlib import Path
from typing import Any

from fastapi import HTTPException

from app.api.session_utils import current_content_map_overrides
from app.storage.filesystem import latest_generated_docx, read_json


def build_session_preview(session: dict[str, Any]) -> dict[str, Any]:
    content_map = _read_current_content_map(session)
    generation = session.get("generation") or {}
    validation = session.get("validation") or {}
    generated_docx = _generated_docx_path(session)
    items = _preview_items(content_map)
    summary = {
        "student": content_map.get("student") or session.get("student"),
        "item_count": len(content_map.get("items") or []),
        "preview_item_count": len(items),
        "generated": bool(generated_docx),
        "generated_docx": str(generated_docx) if generated_docx else "",
        "generation_status": generation.get("status"),
        "validation_status": validation.get("status"),
        "download_ready": bool(generated_docx),
    }
    return {
        "status": "preview_ready",
        "summary": summary,
        "html": _render_preview_html(summary, items, generation, validation),
    }


def _read_current_content_map(session: dict[str, Any]) -> dict[str, Any]:
    overrides = current_content_map_overrides(session) or {}
    if overrides:
        first_override = next(iter(overrides.values()))
        return read_json(Path(first_override))
    parse = session.get("parse") or {}
    structure_tree_path = str(parse.get("paper_structure_tree_path") or "").strip()
    if structure_tree_path:
        tree = read_json(Path(structure_tree_path))
        return _content_map_like_from_structure_tree(tree, session.get("student"))
    path = parse.get("content_map_path")
    if not path:
        raise HTTPException(status_code=404, detail="content map not found for preview")
    return read_json(Path(path))


def _content_map_like_from_structure_tree(tree: dict[str, Any], student: str | None) -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    for node in _walk_structure_nodes(tree.get("root") or {}):
        refs = node.get("source_refs") or []
        if not isinstance(refs, list) or not refs:
            continue
        source_ref = refs[0]
        if not isinstance(source_ref, dict):
            continue
        block_index = source_ref.get("block_index")
        if block_index is None:
            continue
        node_type = str(node.get("type") or "")
        if node_type in {"document", "front_matter", "body", "back_matter", "chapter", "section", "subsection", "title"}:
            continue
        items.append(
            {
                "block_index": block_index,
                "type": node_type,
                "kind": node_type,
                "role": node.get("role"),
                "owner": node.get("owner"),
                "text": node.get("text") or "",
                "source": source_ref.get("type"),
                "block_range": source_ref.get("block_range"),
                "range": node.get("range") or {},
            }
        )
    return {
        "student": student or tree.get("student"),
        "items": items,
    }


def _walk_structure_nodes(node: dict[str, Any]) -> list[dict[str, Any]]:
    nodes = [node]
    for child in node.get("children") or []:
        nodes.extend(_walk_structure_nodes(child))
    return nodes


def _generated_docx_path(session: dict[str, Any]) -> Path | None:
    try:
        return latest_generated_docx(session)
    except HTTPException:
        return None


def _preview_items(content_map: dict[str, Any], *, limit: int = 160) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for item in content_map.get("items") or []:
        text = str(item.get("text") or "").strip()
        if not text and item.get("kind") != "table":
            continue
        items.append(
            {
                "block_index": item.get("block_index"),
                "kind": item.get("kind"),
                "role": item.get("role"),
                "owner": item.get("owner"),
                "text": text or _table_preview(item),
            }
        )
        if len(items) >= limit:
            break
    return items


def _table_preview(item: dict[str, Any]) -> str:
    cells = item.get("source_cells") or []
    texts = [str(cell.get("text") or "").strip() for cell in cells if str(cell.get("text") or "").strip()]
    return " / ".join(texts[:12]) or "[table]"


def _render_preview_html(
    summary: dict[str, Any],
    items: list[dict[str, Any]],
    generation: dict[str, Any],
    validation: dict[str, Any],
) -> str:
    meta = [
        ("学生", summary.get("student") or ""),
        ("生成状态", summary.get("generation_status") or "未生成"),
        ("验收状态", summary.get("validation_status") or "未验收"),
        ("下载", "已就绪" if summary.get("download_ready") else "未就绪"),
    ]
    blocks = "\n".join(_render_item(item) for item in items)
    return f"""<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <style>
    body {{ margin: 0; padding: 28px; color: #1f2933; background: #ffffff; font-family: "Times New Roman", "SimSun", serif; }}
    header {{ border-bottom: 1px solid #d8e0e8; margin-bottom: 22px; padding-bottom: 14px; }}
    h1 {{ margin: 0 0 10px; font-size: 22px; text-align: center; }}
    dl {{ display: grid; grid-template-columns: 88px 1fr; gap: 6px 12px; margin: 0; font-size: 13px; color: #4d6175; }}
    dt {{ font-weight: 700; }}
    dd {{ margin: 0; overflow-wrap: anywhere; }}
    article {{ display: grid; gap: 10px; }}
    section {{ border-bottom: 1px solid #edf1f5; padding: 0 0 10px; }}
    .role {{ color: #607286; font-size: 12px; margin-bottom: 4px; font-family: Arial, "PingFang SC", sans-serif; }}
    .text {{ font-size: 15px; line-height: 1.85; white-space: pre-wrap; overflow-wrap: anywhere; }}
    .chapter_heading .text, .section_heading .text, .subsection_heading .text {{ font-weight: 700; }}
    .chapter_heading .text {{ font-size: 18px; text-align: center; }}
    .table .text {{ border: 1px solid #d8e0e8; padding: 8px; background: #f9fbfc; font-family: Arial, "PingFang SC", sans-serif; }}
  </style>
</head>
<body>
  <header>
    <h1>论文在线审阅预览</h1>
    <dl>{''.join(f'<dt>{escape(str(k))}</dt><dd>{escape(str(v))}</dd>' for k, v in meta)}</dl>
  </header>
  <article>{blocks}</article>
  <script type="application/json" id="generation-summary">{_json_script(generation.get("summary") or {})}</script>
  <script type="application/json" id="validation-summary">{_json_script(validation.get("summary") or {})}</script>
</body>
</html>"""


def _render_item(item: dict[str, Any]) -> str:
    role = str(item.get("role") or item.get("kind") or "content")
    meta = f"#{item.get('block_index', '')} · {role} · {item.get('owner') or ''}"
    return (
        f'<section class="{escape(role)}">'
        f'<div class="role">{escape(meta)}</div>'
        f'<div class="text">{escape(str(item.get("text") or ""))}</div>'
        "</section>"
    )


def _json_script(payload: dict[str, Any]) -> str:
    return json.dumps(payload, ensure_ascii=False).replace("</", "<\\/")
