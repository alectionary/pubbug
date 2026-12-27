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
  for pid in "${active_pids[@]:-}"; do
    [ -n "$pid" ] && kill "$pid" 2>/dev/null || true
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
  local -a pids=()
  for script in "$@"; do
    run_script "$script" &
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
run_reading_core() {
  local status=0
  run_parallel 4 \
    scripts/report-directory.cjs \
    scripts/paper-record.cjs \
    scripts/audit-desk.cjs \
    scripts/investigate.cjs \
    scripts/check-public.sh \
    scripts/header.cjs || status=1
  node scripts/accountability.cjs || status=1
  return "$status"
}
run_reading_pages() {
  local status=0
  run_parallel 2 \
    scripts/ideas-browser.cjs \
    scripts/site.cjs || status=1
  node scripts/first-audit.cjs || status=1
  node scripts/launch.cjs || status=1
  node scripts/comments.cjs || status=1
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
  reading) run_reading_core; run_reading_pages ;;
  second-reading) node scripts/second-reading.cjs ;;
  all) node scripts/monitoring.cjs; reset_store; node scripts/second-reading.cjs; reset_store; node scripts/browser.cjs; reset_store; run_reading_core; run_reading_pages ;;
  *) exit 2 ;;
esac
