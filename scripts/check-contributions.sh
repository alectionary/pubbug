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
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/first-check.cjs
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/paper-record.cjs
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/audit-desk.cjs
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/investigate.cjs
bash scripts/check-public.sh
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/header.cjs
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/ideas-browser.cjs
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/site.cjs
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/browser.cjs
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/first-audit.cjs
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/launch.cjs
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/comments.cjs
kill "$store"
wait "$store" || true
rm -f "$PUBBUG_DB" "$PUBBUG_DB-wal" "$PUBBUG_DB-shm"
export PUBBUG_DB="$(mktemp)"
node store/store.mjs &
store=$!
curl -fsS --retry 8 --retry-connrefused --retry-delay 1 "$PUBBUG_STORE_URL/health"
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/numeric.cjs
