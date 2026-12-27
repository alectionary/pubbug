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
trap 'kill "$server" "$store"; rm -f "$PUBBUG_DB" "$PUBBUG_DB-wal" "$PUBBUG_DB-shm"' EXIT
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
run_reading_core() {
  node scripts/paper-record.cjs
  node scripts/audit-desk.cjs
  node scripts/accountability.cjs
  node scripts/investigate.cjs
  node scripts/report-directory.cjs
  bash scripts/check-public.sh
  node scripts/header.cjs
}
run_reading_pages() {
  node scripts/ideas-browser.cjs
  node scripts/site.cjs
  node scripts/first-audit.cjs
  node scripts/launch.cjs
  node scripts/comments.cjs
  reset_store
  node scripts/numeric.cjs
}
case "${2:-all}" in
  map) node scripts/map-browser.cjs; node scripts/map-return.cjs; exit 0 ;;
  monitoring) node scripts/monitoring.cjs; exit 0 ;;
  contributions) node scripts/browser.cjs; exit 0 ;;
  reading-core) run_reading_core; exit 0 ;;
  reading-pages) run_reading_pages; exit 0 ;;
  reading) run_reading_core; run_reading_pages; exit 0 ;;
  second-reading) node scripts/second-reading.cjs; exit 0 ;;
  all) node scripts/monitoring.cjs; reset_store; node scripts/second-reading.cjs; reset_store; node scripts/browser.cjs; reset_store; run_reading_core; run_reading_pages; exit 0 ;;
  *) exit 2 ;;
esac
