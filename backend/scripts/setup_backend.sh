#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: scripts/setup_backend.sh [options]

Install and verify the FastAPI backend in the conda base environment.

Options:
  --skip-engine   Do not install ../../paper-formater.
  --upgrade-pip   Upgrade pip before installing editable packages.
  --check         Only verify imports and configuration after installation state.
  -h, --help      Show this help.

Environment:
  CONDA_ENV       Conda environment name. Defaults to base.
EOF
}

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
WEB_DIR="$(cd "${BACKEND_DIR}/.." && pwd)"
PAPER_FORMATER_DIR="$(cd "${WEB_DIR}/../paper-formater" && pwd)"
CONDA_ENV="${CONDA_ENV:-base}"
SKIP_ENGINE=0
CHECK_ONLY=0
UPGRADE_PIP=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-engine)
      SKIP_ENGINE=1
      shift
      ;;
    --upgrade-pip)
      UPGRADE_PIP=1
      shift
      ;;
    --check)
      CHECK_ONLY=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if ! command -v conda >/dev/null 2>&1; then
  echo "conda is required but was not found on PATH." >&2
  exit 1
fi

if [[ ! -f "${BACKEND_DIR}/pyproject.toml" ]]; then
  echo "Backend pyproject.toml not found: ${BACKEND_DIR}/pyproject.toml" >&2
  exit 1
fi

if [[ "${SKIP_ENGINE}" -eq 0 && ! -f "${PAPER_FORMATER_DIR}/pyproject.toml" ]]; then
  echo "paper-formater pyproject.toml not found: ${PAPER_FORMATER_DIR}/pyproject.toml" >&2
  exit 1
fi

run_python() {
  conda run -n "${CONDA_ENV}" python "$@"
}

run_pip() {
  run_python -m pip "$@"
}

echo "Using conda environment: ${CONDA_ENV}"
run_python --version

if [[ "${CHECK_ONLY}" -eq 0 ]]; then
  if [[ "${UPGRADE_PIP}" -eq 1 ]]; then
    echo "Upgrading pip..."
    run_pip install -U pip
  fi

  echo "Installing backend editable package..."
  run_pip install -e "${BACKEND_DIR}"

  if [[ "${SKIP_ENGINE}" -eq 0 ]]; then
    echo "Installing paper-formater editable package..."
    run_pip install -e "${PAPER_FORMATER_DIR}" --no-build-isolation --no-use-pep517
  fi
else
  echo "Check-only mode: skipping pip install."
fi

echo "Verifying backend imports..."
conda run -n "${CONDA_ENV}" python -c "import fastapi, uvicorn, multipart; from app.main import app; print('backend setup ok:', fastapi.__version__, uvicorn.__version__, getattr(multipart, '__version__', 'ok'), app.title)"

echo "Verifying paper-formater engine contract..."
conda run -n "${CONDA_ENV}" python -c "from app.api.system import build_engine_contract; contract = build_engine_contract(); print('engine contract:', contract['status'], contract['checks']); raise SystemExit(0 if contract['status'] == 'ok' else 1)"

echo "Backend setup complete."
