#!/bin/bash
set -euo pipefail
base=${PUBBUG_API_URL:-https://pubbug.org}
if ! curl -fsS --max-time 20 "$base/pubbug-extension.zip" | cmp public/pubbug-extension.zip -; then
  echo "Download at $base/pubbug-extension.zip differs from the checked ZIP or is unavailable" >&2
  exit 1
fi
node scripts/check-cards.mjs
if [[ "$base" == "https://pubbug.org" ]]; then node scripts/check-correspondence.mjs; fi
