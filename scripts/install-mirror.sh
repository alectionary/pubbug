#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
ssh root@atlas 'set -eu
id pubbug-literature >/dev/null
id pubbug-rights >/dev/null 2>&1 || useradd --system --home /srv/pubbug-rights --shell /usr/sbin/nologin pubbug-rights
install -d -m755 -o pubbug-rights -g pubbug-rights /srv/pubbug-rights
install -d -m755 /opt/pubbug/rights/scripts /opt/pubbug/rights/data'
scp scripts/{paper_mirror,mirror_rights,mirror_feed}.py root@atlas:/opt/pubbug/rights/scripts/
scp data/mirror.json root@atlas:/opt/pubbug/rights/data/
scp store/pubbug-rights.{service,timer} root@atlas:/opt/pubbug/rights/
ssh root@atlas 'set -eu
cd /opt/pubbug/rights
install -m644 pubbug-rights.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now pubbug-rights.timer
systemctl start --no-block pubbug-rights.service'
