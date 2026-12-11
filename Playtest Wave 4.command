#!/bin/zsh
# Local test host only. This opens no tunnel and cannot deploy the site.
set -e
cd -- "${0:A:h}"
if ! command -v node >/dev/null || ! node -e 'process.exit(+process.versions.node.split(".")[0] >= 22 ? 0 : 1)'; then
  export PATH="/opt/homebrew/opt/node@22/bin:/usr/local/opt/node@22/bin:$PATH"
fi
if ! command -v npm >/dev/null || ! node -e 'process.exit(+process.versions.node.split(".")[0] >= 22 ? 0 : 1)'; then
  print 'Для запуска плейтеста нужен Node.js 22 или новее с npm. На втором устройстве нужен только браузер.'
  if [[ -t 0 ]]; then read -r '?Нажмите Enter, чтобы закрыть окно.'; fi
  exit 1
fi
lock=$(node -e 'const f=require("node:fs"),c=require("node:crypto");console.log(c.createHash("sha256").update(f.readFileSync("package-lock.json")).digest("hex"))')
stamp=node_modules/.nis-wave4-lock
if [[ ! -f "$stamp" || "$(< "$stamp")" != "$lock" || ! -f node_modules/esbuild/package.json ]]; then
  npm ci --no-audit --no-fund
  print -r -- "$lock" > "$stamp"
fi
unset NIS_DEV_ROOM_SOCKET_URL
if [[ -t 0 && -z ${NIS_PLAYTEST_MIMIC+x} ]]; then
  print 'Включить редкий эксперимент «Мимик» только для LAN-лобби Хаоса? [y/N]'
  read -r mimic || true
  case "$mimic" in y|Y|yes|Yes|д|Д|да|Да) export NIS_PLAYTEST_MIMIC=1;; esac
fi
# Leave any older playtest process untouched.
export NIS_LAN_PORT="${NIS_LAN_PORT:-0}"
print 'Плейтест запустится на свободном порту. Адрес для остальных устройств появится ниже. Остановка: Ctrl+C.'
exec npm run lan -- --open --perf-lan
