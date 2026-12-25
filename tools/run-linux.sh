#!/usr/bin/env bash
# RaceGap — Linux launcher.
#
# Builds the web bundle if needed, starts the local static server, and opens
# the app in your default browser. Works on any distribution with Node 20+.
#
#   ./tools/run-linux.sh            build (if stale) + serve + open browser
#   ./tools/run-linux.sh --rebuild  force a fresh web build first
#   ./tools/run-linux.sh --no-open  just make sure the server is running
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

PORT="${PORT:-8790}"
URL="http://127.0.0.1:${PORT}/"
LOG="${TMPDIR:-/tmp}/racegap-web-${PORT}.log"
REBUILD=0
OPEN=1
for arg in "$@"; do
  case "$arg" in
    --rebuild) REBUILD=1 ;;
    --no-open) OPEN=0 ;;
  esac
done

command -v node >/dev/null 2>&1 || { echo "Node.js 20+ is required."; exit 1; }
command -v npm  >/dev/null 2>&1 || { echo "npm is required."; exit 1; }

if [ ! -d node_modules ]; then
  echo "Installing dependencies…"
  npm ci --no-audit --no-fund
fi

needs_build() {
  [ "$REBUILD" = "1" ] && return 0
  [ ! -f dist/index.html ] && return 0
  # rebuild when any source/config file is newer than the exported bundle
  find src App.tsx index.ts app.json package.json \
    -newer dist/index.html -print -quit 2>/dev/null | grep -q . && return 0
  return 1
}

if needs_build; then
  echo "Building RaceGap for web…"
  npm run web:build >/dev/null
fi

if ! curl -fsS "$URL" >/dev/null 2>&1; then
  nohup node tools/serve-web.mjs --port "$PORT" >"$LOG" 2>&1 &
  for _ in $(seq 1 40); do
    curl -fsS "$URL" >/dev/null 2>&1 && break
    sleep 0.1
  done
fi

echo "RaceGap is running at $URL"
if [ "$OPEN" = "1" ]; then
  if command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$URL" >/dev/null 2>&1 &
  elif command -v gio >/dev/null 2>&1; then
    gio open "$URL" >/dev/null 2>&1 &
  fi
fi
