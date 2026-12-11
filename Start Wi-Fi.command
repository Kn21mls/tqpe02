#!/bin/zsh
set -e
cd -- "${0:A:h}"
if ! command -v npm >/dev/null; then
  print 'Для запуска комнаты установи Node.js LTS с nodejs.org.'
  read -r
  exit 1
fi
if [[ ! -f node_modules/esbuild/package.json || ! -d node_modules/ws || ! -d node_modules/qrcode || ! -d node_modules/three || ! -d node_modules/three-mesh-bvh ]]; then
  npm ci --no-audit --no-fund
fi
npm run lan -- --open
