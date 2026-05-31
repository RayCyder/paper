import importlib.util
import unittest
from pathlib import Path
from unittest.mock import patch


def _load_script():
    script_path = Path(__file__).resolve().parents[1] / "scripts" / "verify_engine_contract.py"
    spec = importlib.util.spec_from_file_location("verify_engine_contract_under_test", script_path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class VerifyEngineContractScriptTests(unittest.TestCase):
    def test_setup_backend_uses_drift_check_script(self) -> None:
        setup_script = Path(__file__).resolve().parents[1] / "scripts" / "setup_backend.sh"

        self.assertIn("scripts/verify_engine_contract.py", setup_script.read_text(encoding="utf-8"))

    def test_verify_engine_contract_runs_engine_owned_drift_checks(self) -> None:
        script = _load_script()
        contract = {
            "status": "ok",
            "checks": {"format_rules_valid": True},
            "chapter_structure_ai": {
                "body_boundary_contract_hash": "sha256:" + "2" * 64,
            },
            "format_rules": {
                "rule_issue_view_structured_fields": {"contract_hash": "sha256:" + "4" * 64},
            },
            "generated_format": {
                "locator_attribution_markdown_display": {"display_contract_hash": "sha256:" + "0" * 64},
                "manual_resolution_plan": {"plan_contract_hash": "sha256:" + "1" * 64},
            },
            "template_generation_readiness": {
                "post_check_metadata": {"metadata_contract_hash": "sha256:" + "3" * 64},
            },
            "structure": {
                "paper_structure_tree": {
                    "role_vocabulary": {"role_vocabulary_hash": "sha256:" + "5" * 64},
                    "validated_structure_patches": {"patch_contract_hash": "sha256:" + "6" * 64},
                },
            },
        }

        with (
            patch.object(script, "build_engine_contract", return_value=contract),
            patch.object(script.subprocess, "run") as run,
        ):
            script.verify_engine_contract()

        commands = [" ".join(call.args[0]) for call in run.call_args_list]
        self.assertEqual(len(commands), 7)
        self.assertIn("compare-chapter-structure-ai-body-boundary-contract", commands[0])
        self.assertIn("compare-rule-issue-view-structured-fields-contract", commands[1])
        self.assertIn("compare-generated-format-locator-attribution-markdown-display-contract", commands[2])
        self.assertIn("compare-generated-format-manual-resolution-plan-contract", commands[3])
        self.assertIn("compare-template-fill-post-check-metadata-contract", commands[4])
        self.assertIn("compare-paper-structure-tree-role-vocabulary-contract", commands[5])
        self.assertIn("compare-validated-structure-patches-contract", commands[6])
        for call in run.call_args_list:
            self.assertIn("--backend-contract", call.args[0])
            self.assertTrue(call.kwargs["check"])

    def test_verify_engine_contract_reports_missing_issue_view_contract_path(self) -> None:
        script = _load_script()
        contract = {
            "status": "ok",
            "checks": {"format_rules_valid": True},
            "chapter_structure_ai": {
                "body_boundary_contract_hash": "sha256:" + "2" * 64,
            },
            "format_rules": {},
            "generated_format": {
                "locator_attribution_markdown_display": {"display_contract_hash": "sha256:" + "0" * 64},
                "manual_resolution_plan": {"plan_contract_hash": "sha256:" + "1" * 64},
            },
            "template_generation_readiness": {
                "post_check_metadata": {"metadata_contract_hash": "sha256:" + "3" * 64},
            },
            "structure": {
                "paper_structure_tree": {
                    "role_vocabulary": {"role_vocabulary_hash": "sha256:" + "5" * 64},
                    "validated_structure_patches": {"patch_contract_hash": "sha256:" + "6" * 64},
                },
            },
        }

        with (
            patch.object(script, "build_engine_contract", return_value=contract),
            patch.object(script.subprocess, "run") as run,
            self.assertRaises(SystemExit),
        ):
            script.verify_engine_contract()

        run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
