#!/bin/bash
set -euo pipefail
dir=${1:?Supply the model directory}
mkdir -p "$dir"
ref=bf8b056651a2c21b8d2565580b8569da283cab23
stage=$(mktemp -d "$dir/.incoming.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
for file in vocab.txt model.safetensors; do
  curl -fsSL --max-time 150 --retry 2 "https://huggingface.co/minishlab/potion-base-8M/resolve/$ref/$file" -o "$stage/$file"
done
(
  cd "$stage"
  sha256sum -c <<'HASH'
1394523a67ddd404a825428018c0582a6998bcfa044ecbcbf1f4d71adb94c61c  vocab.txt
f65d0f325faadc1e121c319e2faa41170d3fa07d8c89abd48ca5358d9a223de2  model.safetensors
HASH
)
chmod 755 "$stage"
chmod 644 "$stage"/*
if [[ ! -e "$dir/$ref" ]]; then mv "$stage" "$dir/$ref"; fi
