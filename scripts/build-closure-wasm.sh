#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CRATE_DIR="$ROOT_DIR/wasm/closure"
OUT_DIR="$ROOT_DIR/src/lib/forensics/wasm"
OUT_WASM="$OUT_DIR/closure.wasm"
TARGET="wasm32-unknown-unknown"

if ! command -v cargo >/dev/null 2>&1 || ! command -v rustc >/dev/null 2>&1; then
  echo "error: rustc/cargo not found on PATH." >&2
  echo "Install rustup + wasm32 target: curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y && rustup target add $TARGET" >&2
  exit 1
fi

SYSROOT="$(rustc --print sysroot)"
if [ ! -d "$SYSROOT/lib/rustlib/$TARGET" ]; then
  if command -v rustup >/dev/null 2>&1; then
    echo "Installing Rust target $TARGET via rustup..."
    rustup target add "$TARGET"
  else
    echo "error: Rust target '$TARGET' is not installed in sysroot ($SYSROOT) and 'rustup' is not available." >&2
    echo "Hint: install rustup and run: rustup target add $TARGET && bash scripts/build-closure-wasm.sh" >&2
    exit 1
  fi
fi

mkdir -p "$OUT_DIR"

# Deterministic, zero-dependency release build (REQ-CL-09).
CARGO_INCREMENTAL=0 \
RUSTFLAGS="--remap-path-prefix=$ROOT_DIR=." \
  cargo build \
    --manifest-path "$CRATE_DIR/Cargo.toml" \
    --target "$TARGET" \
    --profile wasm-release

BUILT_WASM="$CRATE_DIR/target/$TARGET/wasm-release/pubbug_closure_wasm.wasm"
if [ ! -f "$BUILT_WASM" ]; then
  echo "error: expected compiled binary not found at $BUILT_WASM" >&2
  exit 1
fi

cp "$BUILT_WASM" "$OUT_WASM"

BYTES="$(wc -c < "$OUT_WASM" | tr -d '[:space:]')"
if command -v shasum >/dev/null 2>&1; then
  SHA256="$(shasum -a 256 "$OUT_WASM" | awk '{print $1}')"
else
  SHA256="$(sha256sum "$OUT_WASM" | awk '{print $1}')"
fi

echo "Built $OUT_WASM"
echo "  bytes:  $BYTES"
echo "  sha256: $SHA256"
