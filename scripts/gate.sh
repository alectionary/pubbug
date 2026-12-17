#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export NEXT_TELEMETRY_DISABLED=1 PUBBUG_LIVE=0 PUBBUG_API_URL=http://127.0.0.1:3974
unset PUBBUG_STORE_URL PUBBUG_STORE_KEY PUBBUG_WORKER_KEY PUBBUG_CHECKS_ONLY
corepack pnpm install --frozen-lockfile
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test
node_modules/.bin/next build
if ! grep -Fq '"version": "1.56.1"' .browsertest/node_modules/playwright/package.json 2>/dev/null; then
  npm install --prefix .browsertest playwright@1.56.1 --no-audit --no-fund
fi
.browsertest/node_modules/.bin/playwright install chromium --only-shell
bash scripts/check-contributions.sh --prepared
bash scripts/check-workbench.sh --prepared
bash scripts/check-studio.sh --prepared
