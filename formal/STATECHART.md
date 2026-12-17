# PubBug Clearinghouse & Pre-Publication Gate Statechart (TLA+ Verified)

Exhaustively model-checked by TLC via `bash formal/run-tlc.sh`:
- `formal/PubBugClearinghouse.tla` — 2,464 states generated, 1,191 distinct states, 0 invariant violations across 7 safety invariants.
- `formal/PubBugClearinghouseEscapes.tla` — 6/6 negative-control escape classes (`InvP1`..`InvP6`) produce shortest counterexample traces.

## Clearinghouse Lifecycle & Pre-Publication Isolation Statechart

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
