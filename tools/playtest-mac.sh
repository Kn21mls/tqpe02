#!/usr/bin/env bash
# Local playtest launcher. No deploy, remote credentials, or production room service.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  printf '%s\n' 'Нужен Node.js 22 LTS с npm: https://nodejs.org/download' >&2
  exit 1
fi
if ! node -e 'if (+process.versions.node.split(".")[0] < 22) process.exit(1)'; then
  printf '%s\n' 'Обновите Node.js до версии 22 или новее. Для плейтеста рекомендована версия 22.' >&2
  exit 1
fi
case "${1:-}" in
  ''|--open) ;;
  *) printf '%s\n' 'Запуск: bash tools/playtest-mac.sh [--open]' >&2; exit 2 ;;
esac
if [ "$#" -gt 1 ]; then
  printf '%s\n' 'Запуск: bash tools/playtest-mac.sh [--open]' >&2
  exit 2
fi

unset NIS_DEV_ROOM_SOCKET_URL
npm ci --no-audit --no-fund
npm run check:map
printf '\nЛокальный адрес: http://localhost:%s/ (если порт 0, используйте адрес, который напечатает сервер).\n' "${NIS_LAN_PORT:-4682}"
printf '%s\n' 'Для второго устройства откройте адрес Wi-Fi из строки сервера. Остановка: Ctrl+C.'
exec npm run lan -- "$@"
