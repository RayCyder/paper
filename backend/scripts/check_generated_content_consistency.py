#!/usr/bin/env python3
"""Check whether a generated DOCX preserves the uploaded paper content.

The script accepts the shared Web URL used by the product, locates the local
session artifacts, compares the uploaded DOCX with the generated DOCX, and
prints a concise review report. Differences that are expected for formatting
repair are emitted as review questions instead of being silently accepted.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import zipfile
from collections import Counter
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse
from xml.etree import ElementTree as ET


BACKEND_ROOT = Path(__file__).resolve().parents[1]
DATA_ROOT = BACKEND_ROOT / ".data"
DOCUMENTS_DIR = DATA_ROOT / "documents"
SESSIONS_DIR = DATA_ROOT / "sessions"

WORD_NS = {
    "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}

REVIEW_REQUIRED_EXIT = 2


@dataclass
class ReviewQuestion:
    category: str
    severity: str
    question: str
    evidence: dict[str, Any]


def parse_shared_url(value: str) -> dict[str, str]:
    parsed = urlparse(value)
    query = parse_qs(parsed.query)
    result = {key: values[0] for key, values in query.items() if values}
    missing = [key for key in ("document_id", "session_id") if not result.get(key)]
    if missing:
        raise SystemExit(f"shared URL missing required query fields: {', '.join(missing)}")
    return result


def read_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def uploaded_docx_path(document_id: str) -> Path:
    document_dir = DOCUMENTS_DIR / document_id
    record_path = document_dir / "document.json"
    if record_path.exists():
        record = read_json(record_path)
        candidate = Path(str(record.get("path") or ""))
        if candidate.exists():
            return candidate
    candidates = sorted(document_dir.glob("*.docx"))
    if not candidates:
        raise SystemExit(f"uploaded DOCX not found under {document_dir}")
    return candidates[0]


def generated_docx_path(session_id: str) -> Path:
    batch_path = SESSIONS_DIR / session_id / "artifacts" / "generated-docx-batch.json"
    if not batch_path.exists():
        raise SystemExit(f"generated-docx-batch.json not found: {batch_path}")
    batch = read_json(batch_path)
    for result in batch.get("results") or []:
        if not isinstance(result, dict):
            continue
        candidate = Path(str(result.get("generated_docx_path") or ""))
        if candidate.exists():
            return candidate
    raise SystemExit(f"generated DOCX path not found in {batch_path}")


def generated_comparison_path(session_id: str) -> Path | None:
    candidate = SESSIONS_DIR / session_id / "artifacts" / "generated-format-comparison.json"
    return candidate if candidate.exists() else None


def normalized_facts_path(session_id: str) -> Path | None:
    artifacts_dir = SESSIONS_DIR / session_id / "artifacts"
    matches = sorted(artifacts_dir.glob("*/normalized-facts.json"))
    return matches[0] if matches else None


def docx_parts(path: Path) -> dict[str, Any]:
    with zipfile.ZipFile(path) as archive:
        document_xml = archive.read("word/document.xml")
        media = sorted(name for name in archive.namelist() if name.startswith("word/media/"))
    root = ET.fromstring(document_xml)
    paragraphs: list[str] = []
    table_rows: list[list[str]] = []
    for paragraph in root.findall(".//w:p", WORD_NS):
        text = paragraph_text(paragraph)
        if text.strip():
            paragraphs.append(text)
    for row in root.findall(".//w:tr", WORD_NS):
        cells = [normalize_text("".join(cell.itertext())) for cell in row.findall("w:tc", WORD_NS)]
        if any(cells):
            table_rows.append(cells)
    return {
        "path": str(path),
        "paragraphs": paragraphs,
        "texts": paragraphs + [" | ".join(row) for row in table_rows],
        "table_rows": table_rows,
        "media_count": len(media),
        "media_files": media,
    }


def paragraph_text(paragraph: ET.Element) -> str:
    chunks: list[str] = []
    for text in paragraph.findall(".//w:t", WORD_NS):
        chunks.append(text.text or "")
    return "".join(chunks)


def normalize_text(value: str) -> str:
    value = value.replace("\u3000", " ")
    value = re.sub(r"\s+", " ", value)
    return value.strip()


def semantic_key(value: str) -> str:
    value = normalize_text(value)
    value = re.sub(r"[\s\u3000]+", "", value)
    value = value.replace("：", ":").replace("，", ",").replace("。", ".")
    return value


def text_counter(parts: dict[str, Any]) -> Counter[str]:
    counter: Counter[str] = Counter()
    for text in parts["texts"]:
        key = semantic_key(text)
        if key:
            counter[key] += 1
    return counter


def full_semantic_text(parts: dict[str, Any]) -> str:
    return semantic_key("".join(parts["texts"]))


def source_semantic_missing_samples(session_id: str, generated: dict[str, Any], *, limit: int = 12) -> list[str]:
    facts_path = normalized_facts_path(session_id)
    if facts_path is None:
        return []
    facts = read_json(facts_path)
    generated_text = full_semantic_text(generated)
    started_body = False
    missing: list[str] = []
    for block in facts.get("block_units") or []:
        if not isinstance(block, dict):
            continue
        text = normalize_text(str(block.get("text") or ""))
        if text == "目 录":
            started_body = True
            continue
        if not started_body or not text or block.get("kind") == "content_control":
            continue
        candidates = semantic_candidates_for_source_block(block, text)
        if not candidates:
            continue
        if any(candidate and candidate in generated_text for candidate in candidates):
            continue
        missing.append(text)
        if len(missing) >= limit:
            break
    return missing


def semantic_candidates_for_source_block(block: dict[str, Any], text: str) -> list[str]:
    role = str(block.get("role") or "")
    kind = str(block.get("kind") or "")
    if kind == "table":
        return [semantic_key(part) for part in text.split("|") if len(semantic_key(part)) >= 4]
    if role == "reference_entries" or re.match(r"^\s*[\[［]\s*\d+\s*[\]］]", text):
        stripped = re.sub(r"^\s*[\[［]\s*\d+\s*[\]］]\s*", "", text)
        return [semantic_key(text), semantic_key(stripped)]
    if role == "figure_caption" or re.match(r"^\s*图\s*\d+", text):
        title = re.sub(r"^图\s*\d+(?:[.\-－]\d+)?\s*", "", text).strip()
        return [semantic_key(text), semantic_key(title)]
    if role == "table_caption" or re.match(r"^\s*(?:续表\s*)?表\s*\d+", text):
        title = re.sub(r"^(?:续表\s*)?表\s*\d+(?:[.\-－]\d+)?\s*", "", text).strip()
        return [semantic_key(text), semantic_key(title)]
    key = semantic_key(text)
    return [key] if len(key) >= 8 else []


def sample_texts(parts: dict[str, Any], keys: list[str], *, limit: int = 12) -> list[str]:
    wanted = set(keys)
    samples: list[str] = []
    for text in parts["texts"]:
        if semantic_key(text) in wanted:
            samples.append(text)
        if len(samples) >= limit:
            break
    return samples


def is_expected_generated_addition(text: str) -> bool:
    normalized = normalize_text(text)
    if not normalized:
        return True
    if normalized in {"目 录", "签名缺失"}:
        return True
    if re.fullmatch(r"\d+(\.\d+)*\s+.+\s+\d+", normalized):
        return True
    if normalized.startswith(("图1.1 ", "图3.1 ", "图4.1 ")):
        return True
    return False


def compare_docs(
    source: dict[str, Any],
    generated: dict[str, Any],
    comparison: dict[str, Any] | None,
    *,
    session_id: str,
) -> dict[str, Any]:
    source_counter = text_counter(source)
    generated_counter = text_counter(generated)
    missing_keys = sorted((source_counter - generated_counter).elements())
    added_keys = sorted((generated_counter - source_counter).elements())
    missing_samples = sample_texts(source, missing_keys)
    added_samples = sample_texts(generated, added_keys)
    unexpected_added = [text for text in added_samples if not is_expected_generated_addition(text)]
    semantic_missing = source_semantic_missing_samples(session_id, generated)

    questions: list[ReviewQuestion] = []
    if semantic_missing:
        questions.append(
            ReviewQuestion(
                category="semantic_source_text_missing",
                severity="high",
                question="生成稿缺少这些正文语义文本，是否合理？若不是目录/编号/题注规范化，应修复生成链路。",
                evidence={"sample_count": len(semantic_missing), "samples": semantic_missing},
            )
        )
    elif missing_samples:
        questions.append(
            ReviewQuestion(
                category="layout_level_text_difference",
                severity="medium",
                question="DOCX 低层文本存在差异；当前语义正文未发现缺失，是否接受这些目录重建、封面换行或编号字段变化？",
                evidence={"sample_count": len(missing_samples), "samples": missing_samples},
            )
        )
    if unexpected_added:
        questions.append(
            ReviewQuestion(
                category="unexpected_generated_text",
                severity="medium" if not semantic_missing else "high",
                question="生成稿新增了这些原文中没有的文本，是否合理？",
                evidence={"sample_count": len(unexpected_added), "samples": unexpected_added},
            )
        )
    if generated["media_count"] != source["media_count"]:
        questions.append(
            ReviewQuestion(
                category="media_count_mismatch",
                severity="high",
                question="生成稿图片资源数量与原文不一致，是否存在图片遗漏或模板额外图片？",
                evidence={"source_media_count": source["media_count"], "generated_media_count": generated["media_count"]},
            )
        )

    comparison_summary = summarize_generated_comparison(comparison)
    for rule_id in comparison_summary.get("unresolved_rule_ids", []):
        severity = "high" if "signature" in rule_id or "figure_body.binding" in rule_id else "medium"
        questions.append(
            ReviewQuestion(
                category="unresolved_generated_rule",
                severity=severity,
                question=f"生成后仍未解决规则 `{rule_id}`，这是否可接受？",
                evidence={"rule_id": rule_id},
            )
        )

    return {
        "status": "review_required" if questions else "passed",
        "source": {
            "path": source["path"],
            "paragraph_count": len(source["paragraphs"]),
            "table_row_count": len(source["table_rows"]),
            "media_count": source["media_count"],
            "unique_text_count": len(source_counter),
        },
        "generated": {
            "path": generated["path"],
            "paragraph_count": len(generated["paragraphs"]),
            "table_row_count": len(generated["table_rows"]),
            "media_count": generated["media_count"],
            "unique_text_count": len(generated_counter),
        },
        "diff_summary": {
            "missing_text_occurrence_count": len(missing_keys),
            "added_text_occurrence_count": len(added_keys),
            "semantic_missing_sample_count": len(semantic_missing),
            "semantic_missing_samples": semantic_missing,
            "missing_samples": missing_samples,
            "added_samples": added_samples,
        },
        "generated_comparison": comparison_summary,
        "review_questions": [asdict(question) for question in questions],
    }


def summarize_generated_comparison(comparison: dict[str, Any] | None) -> dict[str, Any]:
    if not comparison:
        return {}
    students = comparison.get("students") if isinstance(comparison.get("students"), list) else []
    first = next((item for item in students if isinstance(item, dict)), {})
    return {
        "generated_structure_issue_count": comparison.get("generated_structure_issue_count"),
        "generated_structure_aligned_count": comparison.get("generated_structure_aligned_count"),
        "unresolved_rule_count": comparison.get("unresolved_rule_count"),
        "new_failed_rule_count": comparison.get("new_failed_rule_count"),
        "missing_generated_figure_count": comparison.get("missing_generated_figure_count"),
        "unresolved_rule_ids": first.get("unresolved_rule_ids") or [],
    }


def write_markdown(report: dict[str, Any], path: Path) -> None:
    lines = [
        "# Generated Content Consistency Report",
        "",
        f"- status: `{report['status']}`",
        f"- source: `{report['source']['path']}`",
        f"- generated: `{report['generated']['path']}`",
        f"- source paragraphs/media: {report['source']['paragraph_count']} / {report['source']['media_count']}",
        f"- generated paragraphs/media: {report['generated']['paragraph_count']} / {report['generated']['media_count']}",
        f"- missing text occurrences: {report['diff_summary']['missing_text_occurrence_count']}",
        f"- added text occurrences: {report['diff_summary']['added_text_occurrence_count']}",
        "",
        "## Review Questions",
    ]
    questions = report.get("review_questions") or []
    if not questions:
        lines.append("- none")
    for index, question in enumerate(questions, start=1):
        lines.extend(
            [
                f"{index}. [{question['severity']}] {question['category']}",
                f"   - {question['question']}",
                f"   - evidence: `{json.dumps(question['evidence'], ensure_ascii=False)}`",
            ]
        )
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="Check generated DOCX content consistency for a shared session URL.")
    parser.add_argument("url", help="Shared Web URL containing document_id and session_id.")
    parser.add_argument("--output-json", type=Path, help="Optional JSON report path.")
    parser.add_argument("--output-md", type=Path, help="Optional Markdown report path.")
    parser.add_argument("--allow-review-required", action="store_true", help="Exit 0 even when review questions exist.")
    args = parser.parse_args()

    shared = parse_shared_url(args.url)
    source = docx_parts(uploaded_docx_path(shared["document_id"]))
    generated = docx_parts(generated_docx_path(shared["session_id"]))
    comparison_path = generated_comparison_path(shared["session_id"])
    comparison = read_json(comparison_path) if comparison_path else None
    report = compare_docs(source, generated, comparison, session_id=shared["session_id"])
    report.update({"document_id": shared["document_id"], "session_id": shared["session_id"]})

    if args.output_json:
        args.output_json.parent.mkdir(parents=True, exist_ok=True)
        args.output_json.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    if args.output_md:
        args.output_md.parent.mkdir(parents=True, exist_ok=True)
        write_markdown(report, args.output_md)

    print(json.dumps(report, ensure_ascii=False, indent=2))
    if report["status"] != "passed" and not args.allow_review_required:
        return REVIEW_REQUIRED_EXIT
    return 0


if __name__ == "__main__":
    sys.exit(main())
