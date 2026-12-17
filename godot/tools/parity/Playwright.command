#!/bin/zsh
# Launch from Finder or Terminal in the user's own macOS desktop session.
set -eu
cd "${0:A:h}/../../.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ ! -d node_modules/playwright ]]; then
  if [[ -d node_modules ]]; then
    echo 'Не найден Playwright. Проверьте зависимости проекта (npm ci).'
    exit 1
  fi
  npm ci --no-audit --no-fund
fi
browsers=(chromium)
if (( ${argv[(Ie)--check]} )); then
  browsers+=(firefox webkit)
fi
for engine in "${browsers[@]}"; do
  if [[ ! -x "$(node -p "require('playwright')['$engine'].executablePath()")" ]]; then
    node node_modules/playwright/cli.js install "$engine"
  fi
done
if [[ ! -r dist/room-305/index.html ]]; then
  npm run build
fi
exec node godot/tools/parity/open.mjs "$@"
