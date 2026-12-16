#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${HOME}/.gemini/config/plugins/agy-pet"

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

echo "Done! Installed agy-pet plugin to ${TARGET}"
