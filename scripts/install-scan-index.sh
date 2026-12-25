#!/bin/bash
set -euo pipefail
DB="${1:-$HOME/.local/state/bunsen/pubbug-scans.sqlite}"
if [ ! -f "$DB" ]; then
  echo "Missing scan index database: $DB" >&2
  exit 1
fi
ssh root@atlas 'set -eu
install -d -m755 /srv/pubbug-scans'
scp "$DB" root@atlas:/srv/pubbug-scans/scans.sqlite.new
ssh root@atlas 'set -eu
chmod 644 /srv/pubbug-scans/scans.sqlite.new
mv -f /srv/pubbug-scans/scans.sqlite.new /srv/pubbug-scans/scans.sqlite
ls -lh /srv/pubbug-scans/scans.sqlite'
