#!/usr/bin/env python
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

from app.api.system import build_engine_contract


COMPARE_COMMANDS = (
    "compare-chapter-structure-ai-body-boundary-contract",
    "compare-rule-issue-view-structured-fields-contract",
    "compare-generated-format-locator-attribution-markdown-display-contract",
    "compare-generated-format-manual-resolution-plan-contract",
    "compare-template-fill-post-check-metadata-contract",
    "compare-paper-structure-tree-role-vocabulary-contract",
    "compare-validated-structure-patches-contract",
)

REQUIRED_DRIFT_FIELDS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("chapter_structure_ai.body_boundary_contract_hash", ("chapter_structure_ai", "body_boundary_contract_hash")),
    (
        "format_rules.rule_issue_view_structured_fields.contract_hash",
        ("format_rules", "rule_issue_view_structured_fields", "contract_hash"),
    ),
    (
        "generated_format.locator_attribution_markdown_display.display_contract_hash",
        ("generated_format", "locator_attribution_markdown_display", "display_contract_hash"),
    ),
    (
        "generated_format.manual_resolution_plan.plan_contract_hash",
        ("generated_format", "manual_resolution_plan", "plan_contract_hash"),
    ),
    (
        "template_generation_readiness.post_check_metadata.metadata_contract_hash",
        ("template_generation_readiness", "post_check_metadata", "metadata_contract_hash"),
    ),
    (
        "structure.paper_structure_tree.role_vocabulary.role_vocabulary_hash",
        ("structure", "paper_structure_tree", "role_vocabulary", "role_vocabulary_hash"),
    ),
    (
        "structure.paper_structure_tree.validated_structure_patches.patch_contract_hash",
        ("structure", "paper_structure_tree", "validated_structure_patches", "patch_contract_hash"),
    ),
)


def _write_backend_contract(contract: dict[str, Any]) -> Path:
    temp = tempfile.NamedTemporaryFile("w", encoding="utf-8", suffix="-engine-contract.json", delete=False)
    with temp:
        json.dump(contract, temp, ensure_ascii=False, sort_keys=True)
    return Path(temp.name)


def _contract_path_value(contract: dict[str, Any], path: tuple[str, ...]) -> Any:
    current: Any = contract
    for key in path:
        if not isinstance(current, dict):
            return None
        current = current.get(key)
    return current


def _missing_required_drift_fields(contract: dict[str, Any]) -> list[str]:
    missing: list[str] = []
    for label, path in REQUIRED_DRIFT_FIELDS:
        value = _contract_path_value(contract, path)
        if value in (None, "", [], {}):
            missing.append(label)
    return missing


def verify_engine_contract(*, keep_contract: bool = False) -> dict[str, Any]:
    contract = build_engine_contract()
    print("engine contract:", contract.get("status"), contract.get("checks"))
    if contract.get("status") != "ok":
        raise SystemExit(1)
    missing = _missing_required_drift_fields(contract)
    if missing:
        print("engine contract missing drift fields:", ", ".join(missing), file=sys.stderr)
        raise SystemExit(1)

    contract_path = _write_backend_contract(contract)
    try:
        for command in COMPARE_COMMANDS:
            subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "paper_formater.cli",
                    command,
                    "--backend-contract",
                    str(contract_path),
                ],
                check=True,
            )
            print("engine contract drift:", command, "match")
    finally:
        if not keep_contract:
            contract_path.unlink(missing_ok=True)
    return contract


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify backend engine contract and drift checks.")
    parser.add_argument(
        "--keep-contract",
        action="store_true",
        help="Keep the temporary /api/engine-contract JSON file for debugging.",
    )
    args = parser.parse_args(argv)
    verify_engine_contract(keep_contract=args.keep_contract)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
