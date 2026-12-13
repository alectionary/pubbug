#!/bin/bash
set -euo pipefail
sha=$(git rev-parse HEAD)
vercel link --yes --project papercve
deployment=$(vercel deploy --prod --yes --build-env "PUBBUG_SHA=$sha" --env "PUBBUG_SHA=$sha")
vercel alias set "$deployment" pubbug.vercel.app
curl -fsS https://pubbug.vercel.app/api/version | grep -F "$sha"
