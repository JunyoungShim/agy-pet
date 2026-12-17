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

for item in plugin.json hooks.json mcp_config.json README.md hooks server skills assets bin; do
  src="${ROOT}/${item}"
  dst="${TARGET}/${item}"
  if [ -e "${src}" ]; then
    rm -rf "${dst}"
    cp -R "${src}" "${dst}"
  fi
done

# Clean up legacy CLI files and symlink if present
rm -rf "${TARGET}/cli"
if [ -L "${BIN_LINK_DIR}/agy-pet" ] || [ -f "${BIN_LINK_DIR}/agy-pet" ]; then
  rm -f "${BIN_LINK_DIR}/agy-pet"
fi

# Auto-relaunch overlay if the plugin's MCP server is currently active
MCP_PID_FILE="${DATA_DIR}/mcp.pid"
if [ -f "${MCP_PID_FILE}" ]; then
  MCP_PID="$(cat "${MCP_PID_FILE}" | tr -d '[:space:]')"
  if [ -n "${MCP_PID}" ] && kill -0 "${MCP_PID}" 2>/dev/null; then
    OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
    ARCH="$(uname -m)"
    case "${ARCH}" in
      x86_64|amd64) ARCH="x64" ;;
      aarch64|arm64) ARCH="arm64" ;;
    esac
    BIN="${TARGET}/bin/agy-pet-overlay-${OS}-${ARCH}"
    if [ -x "${BIN}" ]; then
      nohup "${BIN}" --data-dir "${DATA_DIR}" --assets-dir "${TARGET}/assets/pets" --parent-pid "${MCP_PID}" >/dev/null 2>&1 &
      echo "Auto-relaunched agy-pet overlay (parent MCP pid: ${MCP_PID})."
    fi
  fi
fi

echo "Done! Installed agy-pet plugin to ${TARGET}"
