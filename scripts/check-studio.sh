#!/bin/bash
set -eu
if [ "${1:-}" != --prepared ]; then
  node scripts/verify-registry.mjs
  if [ "${PUBBUG_LIVE:-}" != 1 ]; then node_modules/.bin/next build; fi
  npm install --prefix .browsertest playwright@1.56.1 --no-audit --no-fund
  .browsertest/node_modules/.bin/playwright install chromium --only-shell
fi
mkdir -p .browsertest/fixture
for cli in codex claude agy; do
  install -m 755 scripts/studio-fixture.cjs .browsertest/fixture/$cli
done
if [ "${PUBBUG_LIVE:-}" = 1 ]; then
  PATH="$PWD/.browsertest/fixture:$PATH" node bin/pubbug-studio.mjs &
  companion=$!
  trap 'kill "$companion"' EXIT
  curl -fsS --retry 5 --retry-connrefused --retry-delay 1 http://127.0.0.1:3976 -o /dev/null
  NODE_PATH="$PWD/.browsertest/node_modules" node scripts/studio-browser.cjs
  exit
fi
export PUBBUG_API_URL="${PUBBUG_API_URL:-http://127.0.0.1:3974}"
export NODE_PATH="$PWD/.browsertest/node_modules"
PATH="$PWD/.browsertest/fixture:$PATH" node bin/pubbug-studio.mjs --dev &
companion=$!
node_modules/.bin/next start -H 127.0.0.1 -p 3974 &
server=$!
active_pids=()
cleanup() {
  for pid in "${active_pids[@]:-}"; do
    [ -n "$pid" ] && kill "$pid" 2>/dev/null || true
  done
  kill "$server" "$companion" 2>/dev/null || true
}
trap cleanup EXIT
curl -fsS --retry 8 --retry-connrefused --retry-delay 1 "$PUBBUG_API_URL/api/version"
run_parallel() {
  local max="$1"
  shift
  local status=0
  local -a pids=()
  for script in "$@"; do
    node "$script" &
    pids+=("$!")
    active_pids+=("$!")
    if [ "${#pids[@]}" -ge "$max" ]; then
      wait "${pids[0]}" || status=1
      pids=("${pids[@]:1}")
    fi
  done
  for pid in "${pids[@]:-}"; do
    [ -n "$pid" ] && { wait "$pid" || status=1; }
  done
  active_pids=()
  return "$status"
}
run_studio_core() {
  run_parallel 4 \
    scripts/audit-entry.cjs \
    scripts/quick-check.cjs \
    scripts/studio-journey.cjs \
    scripts/manuscript.cjs \
    scripts/author-start.cjs
}
run_studio_review() {
  run_parallel 4 \
    scripts/author-review.cjs \
    scripts/studio-notes.cjs \
    scripts/community-studio.cjs \
    scripts/studio-browser.cjs
}
case "${2:-all}" in
  core) run_studio_core ;;
  review) run_studio_review ;;
  all)
    run_parallel 4 \
      scripts/audit-entry.cjs \
      scripts/quick-check.cjs \
      scripts/studio-journey.cjs \
      scripts/manuscript.cjs \
      scripts/author-start.cjs \
      scripts/author-review.cjs \
      scripts/studio-notes.cjs \
      scripts/community-studio.cjs \
      scripts/studio-browser.cjs
    ;;
  *) exit 2 ;;
esac
