#!/bin/bash
set -euo pipefail
sha=${1:?}
archive=${2:?}
tree=${3:?}
[[ $sha =~ ^[0-9a-f]{40}$ ]]
mkdir -m 700 "$tree"
tar -xzf "$archive" -C "$tree"
[[ -f "$tree/revision" && $(cat "$tree/revision") == "$sha" && -f "$tree/server.js" ]]
for dir in public data; do
  [[ ! -e "$tree/$dir" && ! -L "$tree/$dir" ]]
done
git archive "$sha" -- public data | tar -xf - -C "$tree"
(cd "$tree" && shasum -a 256 --status -c release.sha256)
chmod -R u=rwX,go=rX "$tree"
printf 'Verified release %s and restored public assets and data from its Git tree.\n' "$sha"
