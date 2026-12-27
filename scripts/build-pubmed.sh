#!/bin/bash
set -euo pipefail
scripts=$(cd "$(dirname "$0")" && pwd)
python3 -B "$scripts/pubmed-snapshot.py" 1000000 4
python3 -B "$scripts/verify-pubmed.py" 1280 1250
python3 -B "$scripts/pack-pubmed.py" 1000000
