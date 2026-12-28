#!/bin/bash
set -euo pipefail
ssh root@atlas 'mkdir -p /opt/pubbug/store /opt/pubbug/data'
bash scripts/install-literature.sh
scp store/{pubbug.service,pubbug.caddy} root@atlas:/opt/pubbug/
scp ops/{review_budget.py,editorial.py,pubbug-editorial.service} store/pubbug-review.service root@atlas:/opt/pubbug/
scp data/replays.json root@atlas:/opt/pubbug/data/
scp store/{validation.mjs,screen-pdf.py,store.mjs,preprints.mjs,worker.mjs,rules.mjs,monitor.mjs,monitor-review.mjs} root@atlas:/opt/pubbug/store/
ssh root@atlas 'set -eu
cd /opt/pubbug
node --check store/store.mjs
node --check store/worker.mjs
python3 -B -c "import review_budget, editorial"
install -m 644 pubbug.service pubbug-review.service pubbug-editorial.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable pubbug
systemctl restart pubbug
curl -fsS --retry 5 --retry-connrefused --retry-delay 1 http://127.0.0.1:3978/health
if ! cmp -s pubbug.caddy /etc/caddy/sites/pubbug.caddy; then
install -m 644 pubbug.caddy /etc/caddy/sites/
caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1
systemctl reload caddy
fi'
curl -fsS --retry 10 --retry-all-errors --retry-delay 3 https://store.pubbug.org/health
