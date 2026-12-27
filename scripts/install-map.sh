#!/bin/bash
set -euo pipefail
ssh root@atlas 'install -d -m 755 /opt/pubbug/map'
scp store/{citation_map.py,literature.py,pubbug-map.service,pubbug-map.timer} root@atlas:/opt/pubbug/map/
ssh root@atlas 'set -eu
cd /opt/pubbug/map
id pubbug-map >/dev/null 2>&1 || useradd --system --home /srv/pubbug-map --shell /usr/sbin/nologin pubbug-map
install -d -m 755 -o pubbug-map -g pubbug-map /srv/pubbug-map
install -m 644 pubbug-map.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now pubbug-map.timer
systemctl start --no-block pubbug-map.service'
