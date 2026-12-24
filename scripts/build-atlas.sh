#!/bin/bash
set -euo pipefail
rm -f release.received
export NEXT_TELEMETRY_DISABLED=1 PUBBUG_SHA=${1:?}
{
  corepack pnpm install --frozen-lockfile
  corepack pnpm build
  mkdir -p .next/standalone/.next
  cp -R .next/static .next/standalone/.next/
  cp -R public data .next/standalone/
  printf '%s\n' "$PUBBUG_SHA" > .next/standalone/revision
} >&2
tar -C .next/standalone -czf release.tgz .
printf 'PUBBUG_ARTIFACT %s %s\n' "$PWD" "$(sha256sum release.tgz | cut -d' ' -f1)"
for attempt in {1..300}; do
  if [[ -f release.received ]]; then exit 0; fi
  sleep 1
done
exit 1
