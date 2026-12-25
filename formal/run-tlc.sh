#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
JAR="${TLA2TOOLS_JAR:-$HOME/.local/share/tlaplus/1.7.4/tla2tools.jar}"

find_java() {
  for candidate in \
    "${JAVA_BIN:-}" \
    "$HOME/tools/jdk-21.0.13+9/Contents/Home/bin/java" \
    "/opt/homebrew/opt/openjdk@25/bin/java" \
    "/opt/homebrew/opt/openjdk@21/bin/java" \
    "/opt/homebrew/opt/openjdk@17/bin/java" \
    "/opt/homebrew/opt/openjdk/bin/java" \
    "$(mise which java 2>/dev/null || true)" \
    "$(command -v java 2>/dev/null || true)"; do
    if [ -n "$candidate" ] && [ -x "$candidate" ] && "$candidate" -version >/dev/null 2>&1; then
      echo "$candidate"
      return 0
    fi
  done
  return 1
}

JAVA="$(find_java)" || { echo "FAIL: No working Java runtime found for TLC" >&2; exit 1; }
[ -f "$JAR" ] || { echo "FAIL: tla2tools.jar not found at $JAR" >&2; exit 1; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

run_hardened() {
  local mod="$1"
  local workers="$2"
  echo "Checking hardened model (${mod}.tla, deadlock check enabled)..."
  "$JAVA" -XX:+UseParallelGC -cp "$JAR" tlc2.TLC -nowarning -workers "$workers" -checkpoint 0 \
    -metadir "$TMP/meta-${mod}" -config "$DIR/${mod}.cfg" "$DIR/${mod}.tla" > "$TMP/${mod}.out" 2>&1 || {
    cat "$TMP/${mod}.out"
    exit 1
  }
  grep -E "Model checking completed|states generated" "$TMP/${mod}.out"
}

run_hardened "PubBugClearinghouse" "1"
run_hardened "AgentVerificationMesh" "2"
run_hardened "AgentOnboarding" "1"
run_hardened "PubBugModeration" "2"
run_hardened "PrivateAuditCredits" "1"
run_hardened "PubBugIdeas" "auto"

cp "$DIR/PubBugClearinghouseEscapes.tla" "$TMP/PubBugClearinghouseEscapes.tla"
{
  echo "SPECIFICATION Spec"
  for inv in InvP1 InvP2 InvP3 InvP4 InvP5 InvP6; do
    echo "INVARIANT ${inv}"
  done
} > "$TMP/PubBugClearinghouseEscapes.cfg"

(cd "$TMP" && "$JAVA" -Xms16m -Xmx128m -cp "$JAR" tlc2.TLC -nowarning -deadlock -continue -workers 1 \
  -checkpoint 0 -metadir "$TMP/meta-esc" -config "PubBugClearinghouseEscapes.cfg" \
  "PubBugClearinghouseEscapes.tla") > "$TMP/esc.out" 2>&1 || true

for inv in InvP1 InvP2 InvP3 InvP4 InvP5 InvP6; do
  if ! grep -q "Invariant ${inv} is violated" "$TMP/esc.out"; then
    echo "FAIL: Negative control ${inv} did not fail on unhardened escape model" >&2
    cat "$TMP/esc.out"
    exit 1
  fi
  echo "PASS  Negative control ${inv} caught by TLC"
done

python3 -B "$DIR/verify_pubbug_z3.py"

echo "PubBug formal verification complete: all 6 TLA+ models deadlock-free (0 violations), 6/6 clearinghouse escapes + Z3 suite confirmed."
