#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${HOME}/.gemini/config/plugins/agy-pet"
DATA_DIR="${HOME}/.gemini/config/plugin-data/agy-pet"
BIN_LINK_DIR="${HOME}/.local/bin"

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
    RELEASE_URL="https://github.com/JunyoungShim/agy-pet/releases/latest/download/${BIN_NAME}"
    echo "Downloading prebuilt overlay (${BIN_NAME}) from GitHub Releases ..."
    curl -fsSL "${RELEASE_URL}" -o "${BIN_PATH}"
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
