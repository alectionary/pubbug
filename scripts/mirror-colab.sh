#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
job=${1:?supply a unique job name or an existing job to resume}
limit=${2:-1000}
[[ "$job" =~ ^[a-z0-9-]+$ && "$limit" =~ ^[1-9][0-9]{0,5}$ ]]
path=$(colab-job drive-path "pubbug/$job")
mkdir -p "$path"
if [[ ! -s "$path/ids.txt" ]]; then
  ssh root@atlas 'cd /srv/pubbug-literature && python3 -' > "$path/ids.next" <<'PY'
import re
import sqlite3

db = sqlite3.connect("file:literature.db?mode=ro", uri=True)
for url, in db.execute("SELECT xml FROM links WHERE state='checked' AND xml IS NOT NULL GROUP BY xml ORDER BY count(*) DESC, xml"):
    match = re.fullmatch(r"https://pmc-oa-opendata\.s3\.amazonaws\.com/(PMC\d+\.\d+)/\1\.xml", url)
    if match:
        print(match[1])
PY
  head -n "$limit" "$path/ids.next" > "$path/ids.txt"
  rm "$path/ids.next"
fi
test -s "$path/ids.txt"
colab-job run --project pubbug --job "$job" --gpu "${PUBBUG_COLAB_DEVICE:-CPU}" --max-hours 1 --budget-units 1 \
  --upload "$PWD/scripts/paper_mirror.py:paper_mirror.py" \
  --upload "$PWD/scripts/mirror_batch.py:mirror_batch.py" \
  --upload "$path/ids.txt:ids.txt" \
  --checkpoint-dir "checkpoints:@drive/pubbug/$job/checkpoints" --resume-checkpoints \
  --download "checkpoints/summary.json:@drive/pubbug/$job/result.json" \
  --cmd 'python3 -u mirror_batch.py ids.txt checkpoints --workers 8'
