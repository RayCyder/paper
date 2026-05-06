import unittest
from pathlib import Path


class BackendRepositoryContractTests(unittest.TestCase):
    def test_backend_repo_keeps_expected_boundaries(self) -> None:
        backend_root = Path(__file__).resolve().parents[1]

        required_paths = [
            backend_root / "app" / "api",
            backend_root / "app" / "services",
            backend_root / "app" / "storage",
            backend_root / "scripts",
            backend_root / "test",
            backend_root / "README.md",
            backend_root / "app" / "services" / "formatter.py",
        ]
        for path in required_paths:
            self.assertTrue(path.exists(), msg=str(path))

    def test_formatter_adapter_remains_single_backend_entrypoint(self) -> None:
        backend_root = Path(__file__).resolve().parents[1]
        formatter_adapter = (backend_root / "app" / "services" / "formatter.py").read_text(encoding="utf-8")

        self.assertIn("PaperFormatterService", formatter_adapter)
        self.assertIn("formatter_service = PaperFormatterService", formatter_adapter)
        self.assertIn("__all__ = [\"GenerationOptions\", \"formatter_service\"]", formatter_adapter)


if __name__ == "__main__":
    unittest.main()
