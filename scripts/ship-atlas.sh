#!/bin/bash
set -euo pipefail
sha=$(git rev-parse HEAD)
mkdir -p "$HOME/.cache/pubbug-release"
work=$(mktemp -d "$HOME/.cache/pubbug-release/build.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
gate-run -C "$PWD" --only agent37 --release --cpu 4 --memory-gib 5 --disk-gib 4 \
  --sync-path scripts/build-atlas.sh --artifact-out "$work/release.tgz" -- \
  "bash scripts/build-atlas.sh $sha --from-origin"
bash scripts/stage-atlas.sh "$sha" "$work/release.tgz" "$work/tree"
git fetch --quiet origin main
[[ $(git rev-parse origin/main) == "$sha" ]] || { echo "A newer release is on main. Stopping before upload." >&2; exit 1; }
release=$(ssh root@atlas "mktemp -d /opt/pubbug-web/$sha.XXXXXXXX")
[[ "$release" =~ ^/opt/pubbug-web/$sha\.[A-Za-z0-9]{8}$ ]]
rsync -rlptcz --stats --copy-dest=/opt/pubbug-web/current "$work/tree/" "root@atlas:$release/"
ssh root@atlas "cd '$release' && sha256sum --quiet --strict -c release.sha256 && rm release.sha256 && chmod 755 '$release'"
ssh root@atlas "python3 - '$sha' '$release'" <scripts/activate-atlas.py
