#!/bin/bash
set -euo pipefail
ssh root@atlas 'install -d -m 755 /opt/pubbug/map'
scp store/{article_xml.py,catalog.py,pubbug-catalog.service,pubbug-catalog.timer,citation_map.py,literature.py,pubbug-map.service,pubbug-map.timer} root@atlas:/opt/pubbug/map/
ssh root@atlas 'set -eu
cd /opt/pubbug/map
id pubbug-map >/dev/null 2>&1 || useradd --system --home /srv/pubbug-map --shell /usr/sbin/nologin pubbug-map
install -d -m 755 -o pubbug-map -g pubbug-map /srv/pubbug-map
install -d -m 755 -o pubbug-map -g pubbug-map /srv/pubbug-map/catalog
install -m 644 pubbug-{map,catalog}.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now pubbug-map.timer pubbug-catalog.timer
if [ ! -s /srv/pubbug-map/catalog/catalog.db ]; then systemctl start --no-block pubbug-catalog.service; fi
systemctl start --no-block pubbug-map.service'
