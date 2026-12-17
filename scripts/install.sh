#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${HOME}/.gemini/config/plugins/agy-pet"
BIN_LINK_DIR="${HOME}/.local/bin"

echo "Installing agy-pet to ${TARGET} ..."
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

echo "Done! Installed agy-pet plugin to ${TARGET}"
