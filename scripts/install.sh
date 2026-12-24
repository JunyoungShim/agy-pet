#!/usr/bin/env bash
set -euo pipefail

REPO="JunyoungShim/agy-pet"
REF="${AGY_PET_REF:-main}"
TARGET="${HOME}/.gemini/config/plugins/agy-pet"
DATA_DIR="${HOME}/.gemini/config/plugin-data/agy-pet"
BIN_LINK_DIR="${HOME}/.local/bin"

TMP_DIR=""
cleanup() {
  if [ -n "${TMP_DIR}" ] && [ -d "${TMP_DIR}" ]; then
    rm -rf "${TMP_DIR}"
  fi
}
trap cleanup EXIT

ROOT=""
SCRIPT_SOURCE="${BASH_SOURCE[0]:-}"
if [ -n "${SCRIPT_SOURCE}" ] && [ -f "${SCRIPT_SOURCE}" ]; then
  CANDIDATE_ROOT="$(cd "$(dirname "${SCRIPT_SOURCE}")/.." && pwd)"
  if [ -f "${CANDIDATE_ROOT}/plugin.json" ]; then
    ROOT="${CANDIDATE_ROOT}"
  fi
fi

if [ -z "${ROOT}" ]; then
  TMP_DIR="$(mktemp -d)"
  ARCHIVE_URL="https://github.com/${REPO}/archive/refs/heads/${REF}.tar.gz"
  echo "Downloading agy-pet source (${REF}) from GitHub ..."
  curl -fsSL "${ARCHIVE_URL}" | tar -xz -C "${TMP_DIR}"
  for dir in "${TMP_DIR}"/*; do
    if [ -f "${dir}/plugin.json" ]; then
      ROOT="${dir}"
      break
    fi
  done
  if [ -z "${ROOT}" ]; then
    echo "Error: Could not find plugin.json inside downloaded archive." >&2
    exit 1
  fi
fi

echo "Installing agy-pet to ${TARGET} ..."
pkill -f "agy-pet-overlay" >/dev/null 2>&1 || true
sleep 0.3

mkdir -p "${TARGET}"

for item in plugin.json hooks.json mcp_config.json README.md hooks server assets bin; do
  src="${ROOT}/${item}"
  dst="${TARGET}/${item}"
  if [ -e "${src}" ]; then
    rm -rf "${dst}"
    cp -R "${src}" "${dst}"
  fi
done

# Ensure overlay binary exists (download prebuilt release binary if missing)
mkdir -p "${TARGET}/bin"
UNAME_S="$(uname -s)"
UNAME_M="$(uname -m)"
PLATFORM=""
ARCH=""
case "${UNAME_S}" in
  Darwin) PLATFORM="darwin" ;;
  Linux)  PLATFORM="linux" ;;
esac
case "${UNAME_M}" in
  arm64|aarch64) ARCH="arm64" ;;
  x86_64|amd64)  ARCH="x64" ;;
esac

if [ -n "${PLATFORM}" ] && [ -n "${ARCH}" ]; then
  BIN_NAME="agy-pet-overlay-${PLATFORM}-${ARCH}"
  BIN_PATH="${TARGET}/bin/${BIN_NAME}"
  if [ ! -f "${BIN_PATH}" ]; then
    RELEASE_URL="https://github.com/${REPO}/releases/latest/download/${BIN_NAME}"
    echo "Downloading prebuilt overlay (${BIN_NAME}) from GitHub Releases ..."
    curl -fsSL "${RELEASE_URL}" -o "${BIN_PATH}"
  fi
  if [ "${PLATFORM}" = "darwin" ] && command -v xattr >/dev/null 2>&1; then
    xattr -d com.apple.quarantine "${BIN_PATH}" 2>/dev/null || true
  fi
fi
chmod +x "${TARGET}/bin/agy-pet-overlay-"* 2>/dev/null || true

# Clean up legacy CLI files, redundant skills, and symlink if present
rm -rf "${TARGET}/skills"
rm -rf "${TARGET}/cli"
if [ -L "${BIN_LINK_DIR}/agy-pet" ] || [ -f "${BIN_LINK_DIR}/agy-pet" ]; then
  rm -f "${BIN_LINK_DIR}/agy-pet"
fi

# Signal active MCP server to relaunch overlay inside Antigravity's process tree
MCP_PID_FILE="${DATA_DIR}/mcp.pid"
if [ -f "${MCP_PID_FILE}" ]; then
  MCP_PID="$(cat "${MCP_PID_FILE}" | tr -d '[:space:]')"
  if [ -n "${MCP_PID}" ] && kill -0 "${MCP_PID}" 2>/dev/null; then
    date +%s > "${DATA_DIR}/reload.signal"
    echo "Signaled active MCP server (pid: ${MCP_PID}) to relaunch agy-pet overlay."
  fi
fi

echo "Done! Installed agy-pet plugin to ${TARGET}"
