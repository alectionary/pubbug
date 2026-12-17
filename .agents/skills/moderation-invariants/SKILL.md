---
name: moderation-invariants
description: "Formally verify PubBug's community moderation, AI auto-review worker lease, withdrawal, and public review-label invariants in store/store.mjs and store/rules.mjs using the TLA+ model in formal/moderation/. Use whenever editing moderation votes, AI worker claim/finish handover, entry withdrawal, reviewer eligibility, or public reviewLabel derivation."
---

# PubBug Moderation Invariants (Formal Verification)

This skill checks the core safety and label-integrity promises of PubBug's SQLite community moderation service (`store/store.mjs`) and AI review decision rules (`store/rules.mjs`) across every interleaving of submission, worker leases, lease expiry, human peer votes, and author withdrawal.

## Coverage record

- **Sync commit:** `e8d6f111de0affd48d547f9f6b7e37c248c3f040`
- **Model files:**
  - `formal/moderation/Moderation.tla`
  - `formal/moderation/Moderation.cfg`
  - `formal/moderation/Moderation.view.mjs`
- **Covered code:**
  - `store/store.mjs`:
    - `rows` (lines 42-62): public `reviewLabel` derivation (`Independently reproduced by humans`, `Human reviewed`, `AI reviewed`, `Open · Unverified`)
    - `worker` (lines 68-93): atomic `BEGIN IMMEDIATE` lease claim, expiry reclaim, `hold` check (`!job.automatic || !activity().enabled || !!votes`), and `finish` handover (`auto` vs `human`)
    - `eligible` (lines 111-123): reviewer self-review, network-conflict, and already-voted exclusion
    - `decide` (lines 140-171): atomic human vote insertion, reproduction recording, `score <= -2` decline, `score >= 2` verification, and AI-to-human handover
    - `run` ops `withdraw` (lines 585-610) and `submit`/`submitAnonymous` (lines 630-686)
  - `store/rules.mjs`:
    - `decision` (lines 20-37): unanimous multi-model AI approval gate (`publish = !human && verified && models >= 2 && all support`)

## Step 1: Check whether a change touches covered code

Run:

```sh
git diff --stat e8d6f111de0affd48d547f9f6b7e37c248c3f040 -- store/store.mjs store/rules.mjs
```

If that diff is non-empty (or if you have uncommitted edits in `store/store.mjs` or `store/rules.mjs`), inspect every changed transaction or guard in `rows`, `worker`, `eligible`, `decide`, `withdraw`, `submit`, or `decision`, and update `formal/moderation/Moderation.tla` so every action stays 1:1 with the SQLite `BEGIN IMMEDIATE` transactions and `rows` derivation in the code before running the check.

## Step 2: Run the model check with `/statechart`

Invoke the pstack `/statechart` skill on:

- Spec: `formal/moderation/Moderation.tla`
- Config: `formal/moderation/Moderation.cfg`
- View: `formal/moderation/Moderation.view.mjs`
- Output directory: a new empty scratch directory outside the repo (for example `/tmp/pubbug-moderation-check`) so generated charts stay out of the checkout.

Read the generated `report.md` and `chart.mmd` produced by `/statechart`.

## Step 3: Properties checked and plain-English harm

1. **`NoSelfOrDuplicateVote`**
   - Promise: A contributor never reviews their own submission, never votes twice on the same entry, and only supporting votes count as reproductions.
   - Harm if broken: Contributors could approve or promote their own submissions.
2. **`NoAutoPublishAfterHumanVote`**
   - Promise: Once any human reviewer has voted on an entry, an in-flight AI worker never finishes into `assessments.state = "auto"`.
   - Harm if broken: A stale AI worker job could overwrite human moderation with an `"AI reviewed"` badge.
3. **`NoWithdrawalAfterHumanVote`**
   - Promise: Once any human reviewer has voted on an entry, the author cannot withdraw and delete the entry and its votes.
   - Harm if broken: Authors could erase adverse peer reviews after humans have already audited the submission.
4. **`TerminalDecline`**
   - Promise: Once net peer votes reach `score <= -2` (`status = "declined"`), the entry never returns to `published`, accepts no further votes, and cannot be claimed or finished by a worker.
   - Harm if broken: Declined submissions could silently reappear on the public feed.
5. **`HumanDissentClearsAiLabel`** *(known live finding at sync commit `e8d6f11`)*
   - Promise: Any human dissent vote (`-1`) on a published entry clears `"AI reviewed"` regardless of vote arrival order.
   - Harm if broken: A contested entry with votes `[+1, -1]` (`score = 0`) still displays `"AI reviewed"`, whereas `[-1, +1]` displays `"Open · Unverified"`.
6. **`ReproducedLabelRequiresApproval`** *(known live finding at sync commit `e8d6f11`)*
   - Promise: The public `"Independently reproduced by humans"` badge is shown only when net peer votes reach approval (`score >= 2`).
   - Harm if broken: A still-pending (`score = 1`) or net-negative (`score = -1`) contested entry with 2 reproduction marks displays `"Independently reproduced by humans"`.

## Step 4: Distinguish a real bug from a modeling error

When `/statechart` reports a broken invariant:

1. Read the shortest counterexample path in `report.md` step by step.
2. Replay that exact sequence of HTTP calls against a real in-memory `store/store.mjs` server (`PUBBUG_DB=:memory: PUBBUG_AUTO=1 PUBBUG_STORE_KEY=test-store PUBBUG_WORKER_KEY=test-worker node store/store.mjs`) using the same helper pattern as `scripts/moderation.mjs`.
3. If the live `store/store.mjs` process reproduces the exact invariant violation, it is a **real bug in the code**. Report the counterexample in plain words and never weaken the invariant to make TLC pass.
4. If live `store/store.mjs` rejects a step that `Moderation.tla` allowed (or computes a different result), the **model is out of sync with the code**. Fix the model guard or transition to match the exact SQL/JS condition in `store/store.mjs`, then rerun `/statechart`.

## Step 5: Update the model and advance the sync commit

When you intentionally change moderation behavior or fix a finding in `store/store.mjs` or `store/rules.mjs`:

1. Update the corresponding action or derived formula in `formal/moderation/Moderation.tla` (and `Moderation.view.mjs` if public labels change).
2. Run `node scripts/moderation.mjs` and rerun `/statechart` on `formal/moderation/Moderation.tla`.
3. Advance the **Sync commit** hash at the top of this skill ONLY after you confirm that every action in `Moderation.tla` matches the new commit's code and you have observed the updated `/statechart` result.

## Scope, bounds, and what this does NOT cover

- **Bounds checked:** 1 submission lifecycle, 3 distinct qualified reviewers on distinct networks (`Reviewers = {r1, r2, r3}`), 2 concurrent AI workers (`Workers = {w1, w2}`), up to 2 worker leases (`MaxLease = 2`), under `SYMMETRY` over reviewers and workers (197 symmetry-reduced states, 514 transitions).
- **Assumptions:** Every `BEGIN IMMEDIATE ... COMMIT` block in `store/store.mjs` executes atomically under SQLite single-writer locking; distinct reviewers map to distinct network digests.
- **Not covered:** Multi-entry interactions (such as `C-` parent-entry conflict checks across two entries), 14-day `activity().enabled` rolling reviewer-count cutover, SQLite crash recovery, rate limiting (`attempts`), password/session auth, reader upvotes (`reader_votes`), and Ideas board operations.
