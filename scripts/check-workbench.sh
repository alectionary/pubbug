#!/bin/bash
set -eu
PORT="${PUBBUG_API_PORT:-3974}"
export PUBBUG_API_URL="${PUBBUG_API_URL:-http://127.0.0.1:$PORT}"
if [ "${1:-}" != --prepared ]; then
  node scripts/verify-registry.mjs
  node_modules/.bin/next build
  npm install --prefix .browsertest playwright@1.56.1 --no-audit --no-fund
  .browsertest/node_modules/.bin/playwright install chromium --only-shell
fi
node_modules/.bin/next start -H 127.0.0.1 -p "$PORT" &
server=$!
pids=()
cleanup() {
  for pid in "${pids[@]:-}"; do
    [ -n "$pid" ] && kill "$pid" 2>/dev/null || true
  done
  kill "$server" 2>/dev/null || true
}
trap cleanup EXIT
curl -fsS --retry 8 --retry-connrefused --retry-delay 1 "$PUBBUG_API_URL/api/dataset" -o .browsertest/pubbug.json
node bin/pubbug.mjs replay .browsertest/pubbug.json > .browsertest/results.json
node -e 'require("node:assert/strict").deepEqual(require("./.browsertest/results.json").map(i => i.id), require("./data/cases.json").map(i => i.id))'
export NODE_PATH="$PWD/.browsertest/node_modules"
run_one() {
  local script="$1"
  node "$script"
}
for script in scripts/workbench.cjs scripts/reader-score.cjs scripts/reader-boundaries.cjs scripts/reading-lists.cjs; do
  run_one "$script" &
  pids+=("$!")
done
status=0
for pid in "${pids[@]}"; do
  wait "$pid" || status=1
done
pids=()
exit "$status"
