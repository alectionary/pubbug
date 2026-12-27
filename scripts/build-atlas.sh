#!/bin/bash
set -euo pipefail
if [[ ${2:-} == --from-origin ]]; then
  [[ $1 =~ ^[0-9a-f]{40}$ ]]
  source_dir=$(mktemp -d "$PWD/release-source.XXXXXXXX")
  trap 'rm -rf "$source_dir"' EXIT
  git init -q "$source_dir"
  GIT_TERMINAL_PROMPT=0 git -C "$source_dir" fetch -q --depth=1 https://github.com/dnncha/pubbug.git "$1"
  git -C "$source_dir" checkout -q --detach FETCH_HEAD
  [[ $(git -C "$source_dir" rev-parse HEAD) == "$1" ]]
  cd "$source_dir"
  bash scripts/build-atlas.sh "$1"
  exit 0
fi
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
(cd .next/standalone && find . -type f -print0 | xargs -0 sha256sum) > release.sha256
tar -czf release.tgz release.sha256 -C .next/standalone .
printf 'PUBBUG_ARTIFACT %s %s\n' "$PWD" "$(sha256sum release.tgz | cut -d' ' -f1)"
for attempt in {1..300}; do
  if [[ -f release.received ]]; then exit 0; fi
  sleep 1
done
exit 1
