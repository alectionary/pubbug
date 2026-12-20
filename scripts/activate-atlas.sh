#!/bin/bash
set -euo pipefail
cd /opt/pubbug-web
exec 9>.deploy.lock
flock -n 9
sha=${1:?}
release=${2:?}
test "$(cat "$release/revision")" = "$sha"
printf 'PUBBUG_SHA=%s\n' "$sha" > "$release/release.env"
previous=$(readlink current || true)
switch_release() {
  ln -sfn "$1" incoming
  mv -Tf incoming current
  systemctl restart pubbug-web
}
switch_release "$release"
for attempt in {1..20}; do
  if curl -fs --max-time 4 http://127.0.0.1:3278/api/version | grep -q "$sha" &&
     curl -fs --max-time 15 http://127.0.0.1:3278/ >/dev/null &&
     curl -fs --max-time 15 http://127.0.0.1:3278/api/community >/dev/null; then
    exit 0
  fi
  sleep 1
done
if [[ -n "$previous" ]]; then switch_release "$previous"; fi
exit 1
