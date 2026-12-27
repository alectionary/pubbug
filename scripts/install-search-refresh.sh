#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
base=/srv/pubbug-search
if ! id -u pubbug-search >/dev/null 2>&1; then
  useradd --system --home-dir "$base" --no-create-home --shell /usr/sbin/nologin pubbug-search
fi
install -d -m 755 -o pubbug-search -g pubbug-search "$base/metadata"
install -m 644 scripts/refresh-search-metadata.mjs "$base/refresh.mjs"
if [[ ! -e "$base/metadata/current.json" ]]; then
  install -m 644 -o pubbug-search -g pubbug-search data/search-metadata.json "$base/metadata/current.json"
fi
cat >/etc/systemd/system/pubbug-search-metadata.service <<'UNIT'
[Unit]
Description=Refresh author names for public PubBug directory records
After=network-online.target

[Service]
Type=oneshot
User=pubbug-search
Group=pubbug-search
Environment=PUBBUG_SEARCH_METADATA=/srv/pubbug-search/metadata/current.json
ExecStart=/usr/local/bin/node /srv/pubbug-search/refresh.mjs
UMask=0022
TimeoutStartSec=20min
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=/srv/pubbug-search/metadata
NoNewPrivileges=yes
MemoryMax=256M
Nice=10
UNIT
cat >/etc/systemd/system/pubbug-search-metadata.timer <<'UNIT'
[Unit]
Description=Refresh PubBug search metadata hourly

[Timer]
OnCalendar=hourly
Persistent=true
RandomizedDelaySec=120

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now pubbug-search-metadata.timer
systemctl start pubbug-search-metadata.service
