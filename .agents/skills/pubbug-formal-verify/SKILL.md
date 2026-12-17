---
name: pubbug-formal-verify
description: Run and maintain PubBug's TLA+ (TLC) and SMT-LIB2 (Z3) formal verification models for the Open Clearinghouse & Pre-Publication Gate, blind peer review & AI worker leases, Ideas board context isolation, anti-false-positive preflight thresholds, and cross-model independence standing, plus negative-control escape proofs. Use whenever changing PubBug domain lifecycles, clearinghouse contracts, preflight boundaries, store/store.mjs, store/rules.mjs, src/lib/forensics/anti-fp.ts, src/lib/domain/recompute.ts, or src/lib/ideas*.ts.
---

# PubBug Formal Verification (TLA+ / TLC & Z3)

Maintains and runs executable TLA+ statechart models, negative-control escape proofs, and Z3 symbolic SMT proofs in `formal/`.

## Quick Run

```bash
pnpm verify:formal
node scripts/formal-verify.mjs --prove-guards
bash formal/run-tlc.sh
node scripts/formal-verify.mjs --only moderation,ideas,antifp --json
```

Flags for `scripts/formal-verify.mjs`:
- `--only clearinghouse|moderation|ideas|antifp` (comma-separated) runs a subset.
- `--prove-guards` proves all 9 negative controls/mutations fail loudly on TLC/Z3 (`InvP1`..`InvP6` on `PubBugClearinghouseEscapes.tla` plus targeted mutations on `PubBugModeration`, `PubBugIdeas`, and `PubBugAntiFP`).
- `--json` emits machine-readable output.

## Models & Code-to-Spec Mapping

| Model | Engine | Source of Truth | Proved Properties |
|---|---|---|---|
| `formal/PubBugClearinghouse.tla` + `.cfg` (+ `PubBugClearinghouseEscapes.tla`, `STATECHART.md`) | TLC | `src/lib/ledger.ts`, `src/lib/domain/clearinghouse.ts`, `src/lib/domain/preflight-gate.ts` | `InvPreflightIsolation`, `InvImmediateVisibility`, `InvNoSameModelFalseIndependence`, `InvAbsenceNeverClean`, `InvClearinghouseVersionParity`, `InvProofBadgeAccurate`, `InvDisputeOverridesStanding`, plus 6 escape proofs (`InvP1`..`InvP6`). |
| `formal/PubBugModeration.tla` + `.cfg` | TLC (2,258 distinct / 15,478 states) | `store/store.mjs` (`worker`, `eligible`, `decide`, `withdraw`, `rows`) and `store/rules.mjs` (`decision`) | `NoSelfReview`, `OneVotePerReviewerAndNetwork`, `AutoPublishRequiresMultiModelAndReplay`, `LeaseIntegrity`, `WithdrawnIsClean`, `DeclinedMatchesScore`, `ReproductionsRequireSupportVote`, `ReviewLabelConsistency`. |
| `formal/PubBugIdeas.tla` + `.cfg` | TLC (171,469 distinct / 3,988,175 states) | `store/store.mjs` (`ideas_*`), `src/lib/ideas.ts`, `src/lib/ideas-server.ts` | `ContextIsolation` (zero writes to scientific `entries`), `UniqueTitleFingerprints`, `ScoreMatchesVoteSum`, `CommentScoreBounded`, `CommentParentSameIdeaAndAcyclic`, `UpdatedAtMonotonic`. |
| `formal/PubBugAntiFP.smt2` | Z3 `QF_LIRA` (13 symbolic obligations) | `src/lib/forensics/anti-fp.ts` (`runAntiFalsePositivePreflight`) and `src/lib/domain/recompute.ts` (`assessIndependence`) | Reachability of `PASS`; retracted papers, consistent/inconclusive proofs, overlapping or weak-margin image pixels, low-`r2` or smooth-control spectra, formula cells, and missing locations always block; spectra residual branches (`<= 0.01x` vs `> 0.1x`) are disjoint; `PASS` requires competing explanations + neutral tone; `readinessScore` in `[0, 100]`; challenges force `disputed`; same-model repeats and self-checks never promote to `cross_model_matched` or `human_verified`. |

## When to Run & Update

1. **Before shipping changes** to any file in the Source of Truth column above, run `node scripts/formal-verify.mjs --prove-guards` (and `node scripts/verify-pubbug.mjs` for full pipeline parity).
2. **When changing thresholds, transitions, or invariants** in code:
   - Update `docs/DOMAIN.md`, `formal/STATECHART.md`, and the matching `.tla` / `.smt2` spec in the same commit so code and spec never drift.
   - Confirm `--prove-guards` still catches every negative control / mutation.
3. **If TLC or Z3 finds a counterexample**:
   - Inspect the shortest counterexample trace or failing `check_*` name.
   - Fix production code + add a unit regression test if the bug is real, or tighten the spec action if a real guard was omitted.
   - Never weaken an invariant to hide a counterexample.

## Prerequisites

- **Java 17+** (auto-detected from `JAVA_HOME`, `/opt/homebrew/opt/openjdk@17/bin/java`, `/opt/homebrew/opt/openjdk@21/bin/java`, `/opt/homebrew/opt/openjdk@25/bin/java`, or `PATH`).
- **TLC `tla2tools.jar`** (auto-detected from `PUBBUG_TLA2TOOLS`, `TLA2TOOLS_JAR`, `~/.local/share/tlaplus/1.7.4/tla2tools.jar`, `~/.cache/pubbug-formal/tla2tools-1.7.4.jar`, or `~/.cache/supertime-formal/tla2tools-1.7.4.jar`).
- **Z3** (auto-detected from `Z3_BIN`, `/opt/homebrew/bin/z3`, or `PATH`).
