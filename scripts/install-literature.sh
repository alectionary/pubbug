#!/bin/bash
set -euo pipefail
scp store/literature.py root@atlas:/opt/pubbug/store/literature.py.next
scp store/{article_xml.py,pubbug-literature.service,pubbug-literature.timer} root@atlas:/opt/pubbug/store/
ssh root@atlas 'set -eu
cd /opt/pubbug/store
changed=0
if ! cmp -s literature.py.next literature.py; then changed=1; fi
mv literature.py.next literature.py
id pubbug-literature >/dev/null 2>&1 || useradd --system --home /srv/pubbug-literature --shell /usr/sbin/nologin pubbug-literature
install -d -m 755 -o pubbug-literature -g pubbug-literature /srv/pubbug-literature /srv/pubbug-literature/public
install -m 644 pubbug-literature.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now pubbug-literature.timer
if [ "$changed" = 1 ]; then systemctl restart --no-block pubbug-literature.service; else systemctl start --no-block pubbug-literature.service; fi'
