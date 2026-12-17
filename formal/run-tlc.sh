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

echo "Checking hardened PubBug clearinghouse & preflight model (PubBugClearinghouse.tla)..."
"$JAVA" -XX:+UseParallelGC -cp "$JAR" tlc2.TLC -deadlock -workers 1 -metadir "$TMP/meta-hardened" \
  -config "$DIR/PubBugClearinghouse.cfg" "$DIR/PubBugClearinghouse.tla" > "$TMP/hardened.out" 2>&1 || {
  cat "$TMP/hardened.out"
  exit 1
}
grep -E "Model checking completed|states generated" "$TMP/hardened.out"

cp "$DIR/PubBugClearinghouseEscapes.tla" "$TMP/PubBugClearinghouseEscapes.tla"
for inv in InvP1 InvP2 InvP3 InvP4 InvP5 InvP6; do
  cat > "$TMP/${inv}.cfg" <<EOF
SPECIFICATION Spec
INVARIANT ${inv}
EOF
  if (cd "$TMP" && "$JAVA" -XX:+UseParallelGC -cp "$JAR" tlc2.TLC -deadlock -workers 1 -metadir "$TMP/meta-${inv}" \
    -config "${inv}.cfg" "PubBugClearinghouseEscapes.tla") > "$TMP/${inv}.out" 2>&1; then
    echo "FAIL: Negative control ${inv} did not fail on unhardened escape model" >&2
    exit 1
  fi
  if ! grep -q "Invariant ${inv} is violated" "$TMP/${inv}.out"; then
    cat "$TMP/${inv}.out"
    exit 1
  fi
  echo "PASS  Negative control ${inv} caught by TLC"
done

echo "Checking Blind Cross-Model Agent Verification Mesh (AgentVerificationMesh.tla)..."
"$JAVA" -XX:+UseParallelGC -cp "$JAR" tlc2.TLC -deadlock -workers 2 -metadir "$TMP/meta-agent-mesh" \
  -config "$DIR/AgentVerificationMesh.cfg" "$DIR/AgentVerificationMesh.tla" > "$TMP/agent-mesh.out" 2>&1 || {
  cat "$TMP/agent-mesh.out"
  exit 1
}
grep -E "Model checking completed|states generated" "$TMP/agent-mesh.out"

echo "Checking Agent Self-Signup & Ownership Claim lifecycle (AgentOnboarding.tla)..."
"$JAVA" -XX:+UseParallelGC -cp "$JAR" tlc2.TLC -deadlock -workers 1 -metadir "$TMP/meta-agent-onboarding" \
  -config "$DIR/AgentOnboarding.cfg" "$DIR/AgentOnboarding.tla" > "$TMP/agent-onboarding.out" 2>&1 || {
  cat "$TMP/agent-onboarding.out"
  exit 1
}
grep -E "Model checking completed|states generated" "$TMP/agent-onboarding.out"

echo "PubBug formal verification complete: Clearinghouse + Agent Verification Mesh + Agent Onboarding models hold (0 violations), 6/6 escape controls confirmed."
