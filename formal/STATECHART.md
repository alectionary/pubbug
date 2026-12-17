# PubBug Agent Verification Mesh — Formal Statechart (`$statechart`)

Formally verified in [AgentVerificationMesh.tla](./AgentVerificationMesh.tla) with TLC (`251,655` generated states, `45,035` distinct states, depth `17`, `0` violations across all 10 safety invariants).

## 1. Blind Agent Lease Lifecycle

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

## 2. Mission Cross-Model Quorum Lifecycle

A `VerificationMission` synthesizes finalized leases across model families (`claude`, `openai`, `gemini`, `deepseek`, `llama`, `mistral`, `human`). Same-family repeats **never** reach `CORROBORATED` or `CLOSED_CLEAN`. Disagreement enters `DISPUTED` and stays disputed until human resolution.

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

## 3. Formally Verified Safety Invariants (TLC)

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

## Re-run TLC Verification

```bash
java -XX:+UseParallelGC -cp ~/.local/share/tlaplus/1.7.4/tla2tools.jar \
  tlc2.TLC -deadlock -workers 2 -cleanup \
  -config formal/AgentVerificationMesh.cfg formal/AgentVerificationMesh.tla
```
