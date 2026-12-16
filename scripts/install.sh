#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${HOME}/.gemini/config/plugins/agy-pet"
BIN_LINK_DIR="${HOME}/.local/bin"

echo "Installing agy-pet to ${TARGET} ..."
mkdir -p "${TARGET}"

for item in plugin.json hooks.json mcp_config.json README.md hooks server cli skills assets bin; do
  src="${ROOT}/${item}"
  dst="${TARGET}/${item}"
  if [ -e "${src}" ]; then
    rm -rf "${dst}"
    cp -R "${src}" "${dst}"
  fi
done

chmod +x "${TARGET}/cli/agy-pet.mjs"
mkdir -p "${BIN_LINK_DIR}"
ln -sf "${TARGET}/cli/agy-pet.mjs" "${BIN_LINK_DIR}/agy-pet"

echo "Done! Installed agy-pet plugin to ${TARGET}"
echo "CLI linked at ${BIN_LINK_DIR}/agy-pet (ensure ${BIN_LINK_DIR} is in your PATH)"
