#!/bin/bash
set -eu
export PUBBUG_API_URL=http://127.0.0.1:3974
if [ "${1:-}" != --prepared ]; then
  node scripts/verify-registry.mjs
  node_modules/.bin/next build
  npm install --prefix .browsertest playwright@1.56.1 --no-audit --no-fund
  .browsertest/node_modules/.bin/playwright install chromium --only-shell
fi
node_modules/.bin/next start -H 127.0.0.1 -p 3974 &
server=$!
trap 'kill "$server"' EXIT
curl -fsS --retry 8 --retry-connrefused --retry-delay 1 "$PUBBUG_API_URL/api/dataset" -o .browsertest/pubbug.json
node bin/pubbug.mjs replay .browsertest/pubbug.json > .browsertest/results.json
node -e 'require("node:assert/strict").deepEqual(require("./.browsertest/results.json").map(i => i.id), require("./data/cases.json").map(i => i.id))'
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/workbench.cjs
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/reader-score.cjs
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/reader-boundaries.cjs
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/reading-lists.cjs
