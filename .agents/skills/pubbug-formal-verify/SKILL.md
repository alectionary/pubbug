---
name: pubbug-formal-verify
description: Run and maintain PubBug's deadlock-free TLA+ (TLC) and SMT-LIB2 (Z3) formal verification models for the Open Clearinghouse & Pre-Publication Gate, blind cross-model verification mesh, agent onboarding, moderation leases, Ideas board context isolation, legacy credit conservation, anti-false-positive preflight thresholds, and Bunsen clearinghouse parity, plus negative-control escape/mutant proofs.
---

# PubBug Formal Verification (TLA+ / TLC & Z3)

Maintains and runs executable TLA+ statechart models (all checked **without `-deadlock`**), 13 negative-control TLA+ escape/mutant proofs, and Z3 symbolic SMT proofs (`PubBugAntiFP.smt2` + `verify_pubbug_z3.py`) in `formal/`.

## Quick Run

```bash
node scripts/formal-verify.mjs --prove-guards
bash formal/run-tlc.sh
python3 -B formal/verify_pubbug_z3.py
pnpm verify:formal
```

Flags for `scripts/formal-verify.mjs`:
- `--only clearinghouse|mesh|onboarding|moderation|ideas|credits|antifp` (comma-separated) runs a subset.
- `--prove-guards` proves all 13 TLA+ escapes/mutants + Z3 mutants fail loudly on TLC/Z3.
- `--json` emits machine-readable output.

## Models & Code-to-Spec Mapping

See [`formal/STATECHART.md`](../../../formal/STATECHART.md) for full Mermaid statecharts, bounds, invariants, and negative-control tables across all 6 deadlock-free TLA+ models (`PubBugClearinghouse`, `AgentVerificationMesh`, `AgentOnboarding`, `PubBugModeration`, `PubBugIdeas`, `PrivateAuditCredits`) and the Z3 suite (`PubBugAntiFP.smt2` + `verify_pubbug_z3.py`: 1 sanity `SAT` + 19 `UNSAT` theorems + 8 `SAT` mutants).

## When to Run & Update

1. Before shipping changes to `src/lib/ledger.ts`, `src/lib/domain/clearinghouse.ts`, `src/lib/domain/preflight-gate.ts`, `src/lib/domain/recompute.ts`, `src/lib/forensics/anti-fp.ts`, `store/store.mjs`, `store/rules.mjs`, or `src/lib/ideas*.ts`, run `node scripts/formal-verify.mjs --prove-guards`.
2. Update `formal/STATECHART.md` and the matching `.tla` / `.smt2` / `verify_pubbug_z3.py` proof in the same commit whenever states, thresholds, or contracts change.
3. Never weaken an invariant to hide a counterexample; if TLC or Z3 uncovers a real product bug, report the trace or counterexample and fix product code + add a regression test.
