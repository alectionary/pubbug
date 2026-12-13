#!/bin/bash
set -euo pipefail
sha=$(git rev-parse HEAD)
vercel link --yes --project papercve
vercel deploy --prod --yes --build-env "PUBBUG_SHA=$sha" --env "PUBBUG_SHA=$sha"
for attempt in {1..10}; do
    if curl -fsS "https://pubbug.vercel.app/api/version?sha=$sha" | grep -F "$sha"; then node scripts/check-cards.mjs; exit 0; fi
    sleep 2
done
exit 1
