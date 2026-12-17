#!/bin/bash
set -eu
mkdir -p .browsertest/unpacked
python3 -m zipfile -e public/pubbug-extension.zip .browsertest/unpacked
diff -r extension .browsertest/unpacked
if ! grep -Fq '"version": "1.56.1"' .browsertest/node_modules/playwright/package.json 2>/dev/null; then
  npm install --prefix .browsertest playwright@1.56.1 --no-audit --no-fund
fi
.browsertest/node_modules/.bin/playwright install chromium --no-shell
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/extension.cjs
