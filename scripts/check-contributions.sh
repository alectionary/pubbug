#!/bin/bash
set -eu
export PUBBUG_WORKER_KEY=only-test PUBBUG_AUTO=1 PUBBUG_API_URL=http://127.0.0.1:3973 PUBBUG_STORE_URL=http://127.0.0.1:3978 PUBBUG_STORE_KEY=isolated-test PUBBUG_DB="$(mktemp)"
if [ "${1:-}" != --prepared ]; then
  node scripts/verify-registry.mjs
  node scripts/moderation.mjs
  node_modules/.bin/next build
  mkdir -p .browsertest
  npm install --prefix .browsertest playwright@1.56.1 --no-audit --no-fund
  .browsertest/node_modules/.bin/playwright install chromium --only-shell
fi
node store/store.mjs &
store=$!
node_modules/.bin/next start -H 127.0.0.1 -p 3973 &
server=$!
active_pids=()
cleanup() {
  for pid in $(jobs -p 2>/dev/null || true); do
    kill "$pid" 2>/dev/null || true
  done
  kill "$server" "$store" 2>/dev/null || true
  rm -f "$PUBBUG_DB" "$PUBBUG_DB-wal" "$PUBBUG_DB-shm"
}
trap cleanup EXIT
curl -fsS --retry 8 --retry-connrefused --retry-delay 1 "$PUBBUG_API_URL/api/version"
export NODE_PATH="$PWD/.browsertest/node_modules"
reset_store() {
  kill "$store"
  wait "$store" || true
  rm -f "$PUBBUG_DB" "$PUBBUG_DB-wal" "$PUBBUG_DB-shm"
  export PUBBUG_DB="$(mktemp)"
  node store/store.mjs &
  store=$!
  curl -fsS --retry 8 --retry-connrefused --retry-delay 1 "$PUBBUG_STORE_URL/health"
}
run_script() {
  case "$1" in
    *.sh) bash "$1" ;;
    *) node "$1" ;;
  esac
}
run_parallel() {
  local max="$1"
  shift
  local status=0
  local running=0
  for script in "$@"; do
    run_script "$script" &
    running=$((running + 1))
    if [ "$running" -ge "$max" ]; then
      wait -n || status=1
      running=$((running - 1))
    fi
  done
  while [ "$running" -gt 0 ]; do
    wait -n || status=1
    running=$((running - 1))
  done
  return "$status"
}
run_reading_core() {
  local status=0
  run_parallel 4 \
    scripts/paper-record.cjs \
    scripts/report-directory.cjs \
    scripts/audit-desk.cjs \
    scripts/investigate.cjs \
    scripts/check-public.sh \
    scripts/header.cjs || status=1
  node scripts/accountability.cjs || status=1
  return "$status"
}
run_reading_pages() {
  local status=0
  run_parallel 4 \
    scripts/ideas-browser.cjs \
    scripts/site.cjs \
    scripts/zotero-browser.cjs \
    scripts/first-audit.cjs \
    scripts/launch.cjs \
    scripts/comments.cjs \
    scripts/pubpeer-features.cjs || status=1
  reset_store
  node scripts/numeric.cjs || status=1
  return "$status"
}
run_reading_all() {
  local status=0
  run_parallel 4 \
    scripts/paper-record.cjs \
    scripts/report-directory.cjs \
    scripts/audit-desk.cjs \
    scripts/investigate.cjs \
    scripts/check-public.sh \
    scripts/header.cjs \
    scripts/site.cjs \
    scripts/ideas-browser.cjs \
    scripts/zotero-browser.cjs \
    scripts/first-audit.cjs \
    scripts/launch.cjs \
    scripts/comments.cjs \
    scripts/pubpeer-features.cjs || status=1
  node scripts/accountability.cjs || status=1
  reset_store
  node scripts/numeric.cjs || status=1
  return "$status"
}
case "${2:-all}" in
  map) node scripts/map-browser.cjs; node scripts/map-return.cjs ;;
  monitoring) node scripts/monitoring.cjs ;;
  contributions) node scripts/browser.cjs ;;
  reading-core) run_reading_core ;;
  reading-pages) run_reading_pages ;;
  pubpeer) node scripts/pubpeer-features.cjs ;;
  reading) run_reading_all ;;
  second-reading) node scripts/second-reading.cjs ;;
  all) node scripts/preprints.cjs; reset_store; node scripts/monitoring.cjs; reset_store; node scripts/second-reading.cjs; reset_store; node scripts/browser.cjs; reset_store; run_reading_all ;;
  *) exit 2 ;;
esac
