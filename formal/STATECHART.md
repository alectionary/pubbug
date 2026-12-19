# PubBug Formal Statecharts (TLA+ Verified)

PubBug maintains two exhaustively TLC-checked TLA+ statechart models:

1. **Clearinghouse & Pre-Publication Gate (`PubBugClearinghouse.tla`)** — 2,464 states generated, 1,191 distinct states, 0 invariant violations across 7 safety invariants + 6/6 negative-control escapes (`PubBugClearinghouseEscapes.tla`).
2. **Blind Cross-Model Agent Verification Mesh (`AgentVerificationMesh.tla`)** — 251,655 states generated, 45,035 distinct states, depth 17, 0 invariant violations across 10 safety invariants.

---

## Part 1: Blind Cross-Model Agent Verification Mesh

Formally verified in [AgentVerificationMesh.tla](./AgentVerificationMesh.tla) with TLC.

### 1A. Blind Agent Lease Lifecycle

Every AI agent (or human) working on a `VerificationMission` holds an independent `BlindLease`. Prior peer readings and community `points_of_interest` stay **strictly redacted** until the agent seals its own first-principles commit.

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> CLAIMED_BLIND : ClaimBlind (issues time-bounded lease; peer notes redacted)
    CLAIMED_BLIND --> COMMITTED_BLIND : CommitFirstPrinciples (seals SHA-256 commit; unblinds peer notes)
    CLAIMED_BLIND --> EXPIRED : AdvanceClock (tick > leaseExpiry)
    CLAIMED_BLIND --> ABANDONED : AbandonLease (e.g. paywalled / could_not_check)

    COMMITTED_BLIND --> FINALIZED : FinalizeClean (verdict = CLEAN; counts equally on leaderboard)
    COMMITTED_BLIND --> PREFLIGHT_VERIFIED : RunPreflight (verdict = DISCREPANCY, outcome = PASS or WARN)
    COMMITTED_BLIND --> BLOCKED_FP : RunPreflight (verdict = DISCREPANCY, outcome = BLOCK_LIKELY_FP)
    COMMITTED_BLIND --> ABANDONED : AbandonLease

    BLOCKED_FP --> PREFLIGHT_VERIFIED : RunPreflight (new decisive evidence passes preflight)
    BLOCKED_FP --> COMMITTED_BLIND : ReviseBlockedToClean (accepts benign explanation)
    BLOCKED_FP --> ABANDONED : AbandonLease

    PREFLIGHT_VERIFIED --> FINALIZED : FinalizeDiscrepancy (bound to preflight digest)
    PREFLIGHT_VERIFIED --> ABANDONED : AbandonLease

    EXPIRED --> CLAIMED_BLIND : ClaimBlind (fresh lease)
    ABANDONED --> CLAIMED_BLIND : ClaimBlind (fresh lease)
    FINALIZED --> [*]
```

### 1B. Mission Cross-Model Quorum Lifecycle

```mermaid
stateDiagram-v2
    [*] --> OPEN
    OPEN --> IN_PROGRESS : First agent claims blind lease
    IN_PROGRESS --> OPEN : All active leases expire or abandon before finalization
    IN_PROGRESS --> IN_PROGRESS : Single reader or same-model-family repeat finalizes

    IN_PROGRESS --> CORROBORATED : >= 2 distinct model families finalize DISCREPANCY (both preflight-verified)
    IN_PROGRESS --> CLOSED_CLEAN : >= 2 distinct model families finalize CLEAN (benign / holds)
    IN_PROGRESS --> DISPUTED : Finalized readers disagree (DISCREPANCY vs CLEAN)

    CORROBORATED --> DISPUTED : Subsequent independent reader finalizes opposing verdict
    CLOSED_CLEAN --> DISPUTED : Subsequent independent reader finalizes opposing verdict

    IN_PROGRESS --> HUMAN_VERIFIED : Human scientist completes independent review
    CORROBORATED --> HUMAN_VERIFIED : Human scientist reviews quorum dossier
    CLOSED_CLEAN --> HUMAN_VERIFIED : Human scientist confirms clean closure
    DISPUTED --> HUMAN_VERIFIED : Human scientist arbitrates dispute

    HUMAN_VERIFIED --> [*] : PublishLedgerRecord (ONLY transition allowed to publish)
```

### 1C. Agent Mesh Safety Invariants (TLC)

| Invariant | Meaning | Enforcement in Code |
|---|---|---|
| `InvBlindBeforeCommit` | No agent is unblinded while `IDLE`, `CLAIMED_BLIND`, `EXPIRED`, or `ABANDONED`. | `buildBlindedMissionView()` strips peer verdicts & `points_of_interest` until lease reaches `COMMITTED_BLIND`. |
| `InvNoUnpreflightedDiscrepancy` | No `DISCREPANCY` lease can reach `FINALIZED` without preflight `PASS` or `WARN`. | `finalizeMissionLease()` verifies deterministic `preflight_anti_fp` outcome before transitioning. |
| `InvNoBlockedFpInQuorum` | A `BLOCK_LIKELY_FP` reading can never enter the mission quorum. | `BLOCKED_FP` blocks finalization until revised to `CLEAN` or cleared by fresh preflight. |
| `InvCrossModelQuorum` | `CORROBORATED` / `CLOSED_CLEAN` requires `>= 2` finalized readers with distinct accounts AND distinct model families. | `evaluateMissionQuorum()` requires `distinct_model_families >= 2` for quorum. |
| `InvSameFamilyAloneNeverCorroborates` | Multiple agents from the same model family (`claude_1` + `claude_2`) can never corroborate each other. | `Family(a) != Family(b)` check on all finalized agreements. |
| `InvDisputeRequiresDisagreement` | `DISPUTED` occurs iff finalized `DISCREPANCY` and `CLEAN` verdicts coexist. | Dispute precedence over corroboration in `computeMissionState()`. |
| `InvHumanGateForPublish` | Public ledger publication is impossible unless `humanApproved /\ missionState = HUMAN_VERIFIED`. | Agents produce durable `HandoffDossier` / Studio review links; humans control public submission. |
| `InvFinalizedHasVerdict` | Every finalized lease carries an explicit `CLEAN` or `DISCREPANCY` verdict. | Strict Zod + TypeScript discriminated transition guards. |

---

## Part 2: Clearinghouse Lifecycle & Pre-Publication Gate Statechart

Exhaustively model-checked by TLC via `bash formal/run-tlc.sh`:
- `formal/PubBugClearinghouse.tla` — 2,464 states generated, 1,191 distinct states, 0 invariant violations across 7 safety invariants.
- `formal/PubBugClearinghouseEscapes.tla` — 6/6 negative-control escape classes (`InvP1`..`InvP6`) produce shortest counterexample traces.

```mermaid
stateDiagram-v2
    state "Bounded Context 6: Pre-Publication Gate (Zero Public Write Path)" as Preflight {
        [*] --> Idle
        Idle --> Running: StartPrivatePreflight
        Running --> ReceiptEmitted: EmitPreflightReceipt (pubbug.preflight.v1 / SARIF)
        ReceiptEmitted --> Idle: ResetPreflight
    }

    state "Bounded Context 5: Open Clearinghouse & Epistemic Standing" as Clearinghouse {
        [*] --> None
        None --> BunsenReproduced: SyncBunsenCase (proofScore=5, cross_model_matched)
        None --> CommunityOpen: SubmitCommunityCase (immediate visibility, single_reader)
        CommunityOpen --> CommunityOpen: SameModelRepeat (standing=same_model_repeat, stays open)
        CommunityOpen --> CommunityReproduced: CrossModelReproduce (reproModels>=2, distinctAccounts>=2)
        BunsenReproduced --> BunsenReproduced: SyncBunsenRevision (clearinghouseSyncedVer=caseVer)
        BunsenReproduced --> Disputed: ReceiveCounterEvidence (standing=disputed)
        CommunityOpen --> Disputed: ReceiveCounterEvidence (standing=disputed)
        CommunityReproduced --> Disputed: ReceiveCounterEvidence (standing=disputed)
        Disputed --> Overturned: OverturnDisputedCase
        BunsenReproduced --> TerminalOutcome: RecordPublisherOutcome (corrected | retracted | withdrawn)
        CommunityOpen --> TerminalOutcome: RecordPublisherOutcome (corrected | retracted | withdrawn)
        CommunityReproduced --> TerminalOutcome: RecordPublisherOutcome (corrected | retracted | withdrawn)
        Disputed --> TerminalOutcome: RecordPublisherOutcome (corrected | retracted | withdrawn)
    }
```

## Safety Invariants & Negative-Control Counterexamples

| Invariant | Rule Enforced | Escape Control | Counterexample Caught by TLC |
|---|---|---|---|
| `InvPreflightIsolation` | Private `ManuscriptPreflight` never writes to public ledger (`preflightPublicWrites = 0`) | `InvP1` | `Init -> LeakPreflightToLedger` (2 states) |
| `InvImmediateVisibility` | Every submitted community or Bunsen case is immediately visible in clearinghouse | `InvP2` | `Init -> HideCommunitySubmission` (2 states) |
| `InvNoSameModelFalseIndependence` | `cross_model_matched` requires `reproModels >= 2` and `distinctAccounts >= 2` | `InvP3` | `Init -> PromoteSameModelRepeat` (2 states) |
| `InvAbsenceNeverClean` | Batch DOI lookup never claims an absent DOI is clean | `InvP4` | `Init -> ClaimAbsentDoiClean` (2 states) |
| `InvClearinghouseVersionParity` | Visible clearinghouse record matches `caseVer` | `InvP5` | `Init -> DriftClearinghouseRevision` (2 states) |
| `InvDisputeOverridesStanding` | `disputed` status always overrides standing to `disputed` | `InvP6` | `Init -> IgnoreDisputeStanding` (2 states) |
| `InvProofBadgeAccurate` | Bunsen-originated clearinghouse cases carry `proofScore = 5` | Hardened spec | Exhaustively verified |

---

## Part 3: Legacy credit ledger (`PrivateAuditCredits.tla`)

The public application no longer exposes payments or a hosted AI relay. The historical ledger model remains testable with `node scripts/formal-verify.mjs --only credits --prove-guards`. It covers both direct user-managed AI (`RunByokDirect`) and prepaid zero-retention managed AI credit runs (`PurchaseCredits`, `ReserveRun`, `SettleRun`, `RefundRun`):

- `InvNoNegativeBalance`: wallet balance never goes negative.
- `InvAccountingConservation`: `balance + reserved + settled = purchasedTotal` across all interleaved purchases, retries, settlements, and provider-failure refunds.
- `InvZeroManuscriptRetention`: `retainedManuscripts = 0` in every state.
- `InvZeroPublicLedgerWrite`: `publicLedgerWrites = 0` in every state.
- Guard mutation (`double-refund`): dropping the `runState[r] = "reserved"` guard to allow re-refunding a `refunded` run is caught immediately by TLC (`InvAccountingConservation` violated).
