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
export PUBBUG_API_URL=http://127.0.0.1:3974
PATH="$PWD/.browsertest/fixture:$PATH" node bin/pubbug-studio.mjs --dev &
companion=$!
node_modules/.bin/next start -H 127.0.0.1 -p 3974 &
server=$!
trap 'kill "$server" "$companion"' EXIT
curl -fsS --retry 8 --retry-connrefused --retry-delay 1 http://127.0.0.1:3974/api/version
run_studio_core() {
  NODE_PATH="$PWD/.browsertest/node_modules" node scripts/audit-entry.cjs
  NODE_PATH="$PWD/.browsertest/node_modules" node scripts/quick-check.cjs
  NODE_PATH="$PWD/.browsertest/node_modules" node scripts/studio-journey.cjs
  NODE_PATH="$PWD/.browsertest/node_modules" node scripts/manuscript.cjs
  NODE_PATH="$PWD/.browsertest/node_modules" node scripts/author-start.cjs
}
run_studio_review() {
  NODE_PATH="$PWD/.browsertest/node_modules" node scripts/author-review.cjs
  NODE_PATH="$PWD/.browsertest/node_modules" node scripts/studio-notes.cjs
  NODE_PATH="$PWD/.browsertest/node_modules" node scripts/community-studio.cjs
  NODE_PATH="$PWD/.browsertest/node_modules" node scripts/studio-browser.cjs
}
case "${2:-all}" in
  core) run_studio_core ;;
  review) run_studio_review ;;
  all) run_studio_core; run_studio_review ;;
  *) exit 2 ;;
esac
