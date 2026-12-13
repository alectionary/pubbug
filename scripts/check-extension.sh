#!/bin/bash
set -eu
mkdir -p .browsertest/unpacked
python3 -m zipfile -e public/pubbug-extension.zip .browsertest/unpacked
diff -r extension .browsertest/unpacked
npm install --prefix .browsertest playwright@1.56.1 --no-audit --no-fund
.browsertest/node_modules/.bin/playwright install chromium --no-shell
NODE_PATH="$PWD/.browsertest/node_modules" node scripts/extension.cjs
