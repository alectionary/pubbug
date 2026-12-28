#!/bin/bash
set -euo pipefail
sha=$(git rev-parse HEAD)
mkdir -p "$HOME/.cache/pubbug-release"
work=$(mktemp -d "$HOME/.cache/pubbug-release/build.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
vmpool run --on agent37 -C "$PWD" --memory-gib 8 --cpu 4 --disk-gib 8 --priority release --sync-path scripts/build-atlas.sh -- "bash scripts/build-atlas.sh $sha --from-origin" >"$work/log" 2>&1 &
job=$!
while kill -0 "$job" 2>/dev/null; do
  if grep -q '^PUBBUG_ARTIFACT ' "$work/log"; then break; fi
  sleep 2
done
tail -15 "$work/log"
vm=$(awk '/^vmpool: leased agent37 /{print $4}' "$work/log" | tail -1)
read -r marker path checksum < <(grep '^PUBBUG_ARTIFACT ' "$work/log" | tail -1)
[[ "$vm" =~ ^[a-z0-9]+$ && "$path" =~ ^/[a-zA-Z0-9_./-]+$ && "$checksum" =~ ^[a-f0-9]{64}$ ]]
worker="root@$vm.agent37.app"
ssh -o StrictHostKeyChecking=accept-new -o BatchMode=yes "$worker" "cat '$path/release.tgz'" >"$work/release.tgz"
echo "$checksum  $work/release.tgz" | shasum -a 256 -c -
ssh "$worker" "touch '$path/release.received'"
wait "$job"
mkdir "$work/tree"
tar -xzf "$work/release.tgz" -C "$work/tree"
chmod -R u=rwX,go=rX "$work/tree"
release=$(ssh root@atlas "mktemp -d /opt/pubbug-web/$sha.XXXXXXXX")
[[ "$release" =~ ^/opt/pubbug-web/$sha\.[A-Za-z0-9]{8}$ ]]
rsync -rlptcz --stats --copy-dest=/opt/pubbug-web/current "$work/tree/" "root@atlas:$release/"
ssh root@atlas "cd '$release' && sha256sum --quiet --strict -c release.sha256 && rm release.sha256 && chmod 755 '$release'"
ssh root@atlas "python3 - '$sha' '$release'" <scripts/activate-atlas.py
