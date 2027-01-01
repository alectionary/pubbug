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
[[ $1 =~ ^[0-9a-f]{40}$ && $(git rev-parse HEAD) == "$1" ]]
: "${VMPOOL_ARTIFACT:?missing release destination}"
export NEXT_TELEMETRY_DISABLED=1 PUBBUG_SHA=${1:?}
{
  corepack pnpm install --frozen-lockfile
  corepack pnpm build
  if [[ -n $(git status --porcelain --untracked-files=all --ignored -- public data) ]]; then
    echo "The build changed committed assets. Rebuild from clean sources." >&2
    exit 1
  fi
  mkdir -p .next/standalone/.next
  cp -R .next/static .next/standalone/.next/
  cp -R public data .next/standalone/
  rm -f .next/standalone/GOALS.md .next/standalone/PRINCIPLES.md
  printf '%s\n' "$PUBBUG_SHA" > .next/standalone/revision
} >&2
(cd .next/standalone && find . -type f -print0 | xargs -0 sha256sum) > release.sha256
tar --hard-dereference --exclude=./public --exclude=./data -czf "$VMPOOL_ARTIFACT" release.sha256 -C .next/standalone .
