#!/usr/bin/env bash
set -euo pipefail
# This branch is an isolated preview, never a production build.
test "${VERCEL_ENV:-preview}" = preview
run_python() {
  for py in python3.14 python3.13 python3.12 python3.11 python3; do
    if command -v "$py" >/dev/null && "$py" -c 'import hashlib; assert hasattr(hashlib, "file_digest")' >/dev/null 2>&1; then
      "$py" "$@"
      return
    fi
  done
  uv run --no-project --python 3.12 python "$@"
}
run_python godot/tools/install_engine.py
run_python godot/tools/build.py import
run_python godot/tools/build.py export web
test -s build/godot/web/index.wasm
test -s build/godot/web/index.pck
