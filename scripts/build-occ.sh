#!/bin/bash
set -euo pipefail
curl -fLsS --retry 4 -C - -o occ.zip https://ndownloader.figshare.com/files/72446377
echo "6be1afe80d46670ab7595b96e80022c7  occ.zip" | md5sum -c -
g++ -std=c++17 -O3 -Wall "$(dirname "$0")/occ.cpp" -o occ
./occ occ.zip 10000000 graph.bin
sha256sum graph.bin
g++ -std=c++17 -O3 -Wall "$(dirname "$0")/verify-occ.cpp" -o verify-occ
./verify-occ graph.bin
