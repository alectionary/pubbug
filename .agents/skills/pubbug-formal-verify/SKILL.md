---
name: pubbug-formal-verify
description: Run and maintain the TLA+ / TLC formal statechart model of the PubBug Open Clearinghouse and Pre-Publication Gate. Verifies preflight zero-retention isolation, immediate community visibility, cross-model independence standing, honest absence semantics, and Bunsen ledger parity, plus 6 negative-control escape proofs. Use whenever changing PubBug domain lifecycles, clearinghouse contracts, or preflight boundaries.
---

# PubBug Formal Statechart Verification (TLA+ / TLC)

Maintains the executable TLA+ specification and Mermaid statechart in `formal/`.

## Run the Formal Proof Suite

```bash
bash formal/run-tlc.sh
```

`formal/run-tlc.sh` locates a working JVM and `tla2tools.jar` (`~/.local/share/tlaplus/1.7.4/tla2tools.jar`) and runs:

1. **Hardened model (`formal/PubBugClearinghouse.tla` + `formal/PubBugClearinghouse.cfg`)** — Exhaustively verifies 7 safety invariants:
   - `InvPreflightIsolation`: Private `ManuscriptPreflight` (Bounded Context 6) performs zero writes into public clearinghouse or `InvestigationCase` storage.
   - `InvImmediateVisibility`: Community and Bunsen cases become immediately visible in the clearinghouse (no pre-publication moderation wall).
   - `InvNoSameModelFalseIndependence`: `cross_model_matched` standing requires both `reproModels >= 2` and `distinctAccounts >= 2`.
   - `InvAbsenceNeverClean`: Batch/single DOI lookup never asserts that an absent DOI is a clean bill of health.
   - `InvClearinghouseVersionParity`: Visible clearinghouse entries match live `caseVer`.
   - `InvProofBadgeAccurate`: Bunsen-originated clearinghouse cases carry `proofScore = 5`.
   - `InvDisputeOverridesStanding`: Any `disputed` case overrides standing to `disputed`.

2. **Negative-control escape proof (`formal/PubBugClearinghouseEscapes.tla`)** — Confirms TLC produces a counterexample trace for all 6 escape classes (`InvP1`..`InvP6`), documented alongside the Mermaid statechart in `formal/STATECHART.md`.

## Updating the Spec

Whenever changing `src/lib/ledger.ts`, `src/lib/domain/clearinghouse.ts`, `src/lib/domain/preflight-gate.ts`, or `store/store.mjs`:

1. Update `docs/DOMAIN.md`, `formal/PubBugClearinghouse.tla`, and `formal/STATECHART.md` together.
2. Add or tighten invariants in `formal/PubBugClearinghouse.cfg` and matching escape checks in `formal/PubBugClearinghouseEscapes.tla`.
3. Run `bash formal/run-tlc.sh` and `node scripts/verify-pubbug.mjs` before pushing.
