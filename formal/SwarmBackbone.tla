---- MODULE SwarmBackbone ----
EXTENDS Naturals, FiniteSets

CONSTANTS
    Agents,
    Targets,
    MaxVersion

Family(a) ==
    CASE a = "claude_1" -> "claude"
      [] a = "openai_1" -> "openai"
      [] a = "gemini_1" -> "gemini"
      [] OTHER -> "unknown"

ASSUME MaxVersion \in Nat /\ MaxVersion >= 4

VARIABLES
    persistedVersion,
    missionState,
    leaseState,
    leaseEpoch,
    heldEpoch,
    revoked,
    unblinded,
    verdict,
    claimTarget,
    originalVerdict,
    hasDraft,
    ackedCommits,
    durableEvents,
    staleVersionRead,
    publicLedgerPublished

vars == <<
    persistedVersion,
    missionState,
    leaseState,
    leaseEpoch,
    heldEpoch,
    revoked,
    unblinded,
    verdict,
    claimTarget,
    originalVerdict,
    hasDraft,
    ackedCommits,
    durableEvents,
    staleVersionRead,
    publicLedgerPublished
>>

LeaseStates == {
    "IDLE",
    "CLAIMED_BLIND",
    "COMMITTED_BLIND",
    "PREFLIGHT_VERIFIED",
    "BLOCKED_FP",
    "FINALIZED",
    "ABANDONED"
}

Verdicts == {"NONE", "CLEAN", "DISCREPANCY"}

MatchingDiscrepancyPair(ls, cv, ct) ==
    \E a, b \in Agents :
        /\ a # b
        /\ Family(a) # Family(b)
        /\ ls[a] = "FINALIZED"
        /\ ls[b] = "FINALIZED"
        /\ cv[a] = "DISCREPANCY"
        /\ cv[b] = "DISCREPANCY"
        /\ ct[a] # "NONE"
        /\ ct[a] = ct[b]

IndependentCleanPair(ls, cv) ==
    \E a, b \in Agents :
        /\ a # b
        /\ Family(a) # Family(b)
        /\ ls[a] = "FINALIZED"
        /\ ls[b] = "FINALIZED"
        /\ cv[a] = "CLEAN"
        /\ cv[b] = "CLEAN"

ComputeState(ls, cv, ct) ==
    LET hasDisc == \E a \in Agents : ls[a] = "FINALIZED" /\ cv[a] = "DISCREPANCY"
        hasClean == \E a \in Agents : ls[a] = "FINALIZED" /\ cv[a] = "CLEAN"
        hasActive == \E a \in Agents : ls[a] \in {"CLAIMED_BLIND", "COMMITTED_BLIND", "PREFLIGHT_VERIFIED", "BLOCKED_FP", "FINALIZED"}
    IN
        IF hasDisc /\ hasClean THEN "DISPUTED"
        ELSE IF MatchingDiscrepancyPair(ls, cv, ct) THEN "CORROBORATED"
        ELSE IF IndependentCleanPair(ls, cv) THEN "CLOSED_CLEAN"
        ELSE IF hasActive THEN "IN_PROGRESS"
        ELSE "OPEN"

Init ==
    /\ persistedVersion = 0
    /\ missionState = "OPEN"
    /\ leaseState = [a \in Agents |-> "IDLE"]
    /\ leaseEpoch = [a \in Agents |-> 0]
    /\ heldEpoch = [a \in Agents |-> 0]
    /\ revoked = [a \in Agents |-> FALSE]
    /\ unblinded = [a \in Agents |-> FALSE]
    /\ verdict = [a \in Agents |-> "NONE"]
    /\ claimTarget = [a \in Agents |-> "NONE"]
    /\ originalVerdict = [a \in Agents |-> "NONE"]
    /\ hasDraft = [a \in Agents |-> FALSE]
    /\ ackedCommits = {}
    /\ durableEvents = 0
    /\ staleVersionRead = [a \in Agents |-> 0]
    /\ publicLedgerPublished = FALSE

ReadSnapshot(a) ==
    /\ staleVersionRead' = [staleVersionRead EXCEPT ![a] = persistedVersion]
    /\ UNCHANGED <<
        persistedVersion, missionState, leaseState, leaseEpoch, heldEpoch,
        revoked, unblinded, verdict, claimTarget, originalVerdict, hasDraft,
        ackedCommits, durableEvents, publicLedgerPublished
       >>

ClaimBlind(a) ==
    /\ persistedVersion < MaxVersion
    /\ ~revoked[a]
    /\ leaseState[a] \in {"IDLE", "ABANDONED"}
    /\ staleVersionRead[a] = persistedVersion
    /\ LET nextEpoch == leaseEpoch[a] + 1
           nextLs == [leaseState EXCEPT ![a] = "CLAIMED_BLIND"]
       IN
        /\ persistedVersion' = persistedVersion + 1
        /\ leaseState' = nextLs
        /\ leaseEpoch' = [leaseEpoch EXCEPT ![a] = nextEpoch]
        /\ heldEpoch' = [heldEpoch EXCEPT ![a] = nextEpoch]
        /\ unblinded' = [unblinded EXCEPT ![a] = FALSE]
        /\ verdict' = [verdict EXCEPT ![a] = "NONE"]
        /\ claimTarget' = [claimTarget EXCEPT ![a] = "NONE"]
        /\ hasDraft' = [hasDraft EXCEPT ![a] = FALSE]
        /\ missionState' = ComputeState(nextLs, verdict', claimTarget')
        /\ durableEvents' = durableEvents + 1
        /\ staleVersionRead' = [staleVersionRead EXCEPT ![a] = persistedVersion + 1]
        /\ UNCHANGED <<revoked, originalVerdict, ackedCommits, publicLedgerPublished>>

CommitBlind(a, v, t) ==
    /\ persistedVersion < MaxVersion
    /\ v \in {"CLEAN", "DISCREPANCY"}
    /\ t \in Targets
    /\ ~revoked[a]
    /\ leaseState[a] = "CLAIMED_BLIND"
    /\ heldEpoch[a] = leaseEpoch[a]
    /\ staleVersionRead[a] = persistedVersion
    /\ LET nextLs == [leaseState EXCEPT ![a] = "COMMITTED_BLIND"]
           nextCv == [verdict EXCEPT ![a] = v]
           nextCt == [claimTarget EXCEPT ![a] = t]
           nextOrig == IF originalVerdict[a] = "NONE" THEN [originalVerdict EXCEPT ![a] = v] ELSE originalVerdict
       IN
        /\ persistedVersion' = persistedVersion + 1
        /\ leaseState' = nextLs
        /\ verdict' = nextCv
        /\ claimTarget' = nextCt
        /\ originalVerdict' = nextOrig
        /\ unblinded' = [unblinded EXCEPT ![a] = TRUE]
        /\ ackedCommits' = ackedCommits \cup {a}
        /\ missionState' = ComputeState(nextLs, nextCv, nextCt)
        /\ durableEvents' = durableEvents + 1
        /\ staleVersionRead' = [staleVersionRead EXCEPT ![a] = persistedVersion + 1]
        /\ UNCHANGED <<leaseEpoch, heldEpoch, revoked, hasDraft, publicLedgerPublished>>

PreflightPass(a) ==
    /\ persistedVersion < MaxVersion
    /\ ~revoked[a]
    /\ leaseState[a] = "COMMITTED_BLIND"
    /\ verdict[a] = "DISCREPANCY"
    /\ heldEpoch[a] = leaseEpoch[a]
    /\ staleVersionRead[a] = persistedVersion
    /\ LET nextLs == [leaseState EXCEPT ![a] = "FINALIZED"]
       IN
        /\ persistedVersion' = persistedVersion + 1
        /\ leaseState' = nextLs
        /\ hasDraft' = [hasDraft EXCEPT ![a] = TRUE]
        /\ missionState' = ComputeState(nextLs, verdict, claimTarget)
        /\ durableEvents' = durableEvents + 1
        /\ staleVersionRead' = [staleVersionRead EXCEPT ![a] = persistedVersion + 1]
        /\ UNCHANGED <<leaseEpoch, heldEpoch, revoked, unblinded, verdict, claimTarget, originalVerdict, ackedCommits, publicLedgerPublished>>

PreflightBlock(a) ==
    /\ persistedVersion < MaxVersion
    /\ ~revoked[a]
    /\ leaseState[a] = "COMMITTED_BLIND"
    /\ verdict[a] = "DISCREPANCY"
    /\ heldEpoch[a] = leaseEpoch[a]
    /\ staleVersionRead[a] = persistedVersion
    /\ LET nextLs == [leaseState EXCEPT ![a] = "BLOCKED_FP"]
       IN
        /\ persistedVersion' = persistedVersion + 1
        /\ leaseState' = nextLs
        /\ hasDraft' = [hasDraft EXCEPT ![a] = TRUE]
        /\ missionState' = ComputeState(nextLs, verdict, claimTarget)
        /\ durableEvents' = durableEvents + 1
        /\ staleVersionRead' = [staleVersionRead EXCEPT ![a] = persistedVersion + 1]
        /\ UNCHANGED <<leaseEpoch, heldEpoch, revoked, unblinded, verdict, claimTarget, originalVerdict, ackedCommits, publicLedgerPublished>>

ReviseBlockedToClean(a) ==
    /\ persistedVersion < MaxVersion
    /\ ~revoked[a]
    /\ leaseState[a] = "BLOCKED_FP"
    /\ heldEpoch[a] = leaseEpoch[a]
    /\ staleVersionRead[a] = persistedVersion
    /\ LET nextLs == [leaseState EXCEPT ![a] = "FINALIZED"]
           nextCv == [verdict EXCEPT ![a] = "CLEAN"]
       IN
        /\ persistedVersion' = persistedVersion + 1
        /\ leaseState' = nextLs
        /\ verdict' = nextCv
        /\ hasDraft' = [hasDraft EXCEPT ![a] = FALSE]
        /\ missionState' = ComputeState(nextLs, nextCv, claimTarget)
        /\ durableEvents' = durableEvents + 1
        /\ staleVersionRead' = [staleVersionRead EXCEPT ![a] = persistedVersion + 1]
        /\ UNCHANGED <<leaseEpoch, heldEpoch, revoked, unblinded, claimTarget, originalVerdict, ackedCommits, publicLedgerPublished>>

FinalizeClean(a) ==
    /\ persistedVersion < MaxVersion
    /\ ~revoked[a]
    /\ leaseState[a] = "COMMITTED_BLIND"
    /\ verdict[a] = "CLEAN"
    /\ heldEpoch[a] = leaseEpoch[a]
    /\ staleVersionRead[a] = persistedVersion
    /\ LET nextLs == [leaseState EXCEPT ![a] = "FINALIZED"]
       IN
        /\ persistedVersion' = persistedVersion + 1
        /\ leaseState' = nextLs
        /\ missionState' = ComputeState(nextLs, verdict, claimTarget)
        /\ durableEvents' = durableEvents + 1
        /\ staleVersionRead' = [staleVersionRead EXCEPT ![a] = persistedVersion + 1]
        /\ UNCHANGED <<leaseEpoch, heldEpoch, revoked, unblinded, verdict, claimTarget, originalVerdict, hasDraft, ackedCommits, publicLedgerPublished>>

AbandonBlind(a) ==
    /\ persistedVersion < MaxVersion
    /\ ~revoked[a]
    /\ leaseState[a] = "CLAIMED_BLIND"
    /\ heldEpoch[a] = leaseEpoch[a]
    /\ staleVersionRead[a] = persistedVersion
    /\ LET nextLs == [leaseState EXCEPT ![a] = "ABANDONED"]
       IN
        /\ persistedVersion' = persistedVersion + 1
        /\ leaseState' = nextLs
        /\ leaseEpoch' = [leaseEpoch EXCEPT ![a] = leaseEpoch[a] + 1]
        /\ unblinded' = [unblinded EXCEPT ![a] = FALSE]
        /\ missionState' = ComputeState(nextLs, verdict, claimTarget)
        /\ durableEvents' = durableEvents + 1
        /\ staleVersionRead' = [staleVersionRead EXCEPT ![a] = persistedVersion + 1]
        /\ UNCHANGED <<heldEpoch, revoked, verdict, claimTarget, originalVerdict, hasDraft, ackedCommits, publicLedgerPublished>>

RevokeAgent(a) ==
    /\ ~revoked[a]
    /\ revoked' = [revoked EXCEPT ![a] = TRUE]
    /\ IF leaseState[a] \in {"CLAIMED_BLIND", "COMMITTED_BLIND", "PREFLIGHT_VERIFIED", "BLOCKED_FP"}
       THEN
        /\ persistedVersion < MaxVersion
        /\ LET nextLs == [leaseState EXCEPT ![a] = "ABANDONED"]
           IN
            /\ persistedVersion' = persistedVersion + 1
            /\ leaseState' = nextLs
            /\ leaseEpoch' = [leaseEpoch EXCEPT ![a] = leaseEpoch[a] + 1]
            /\ unblinded' = [unblinded EXCEPT ![a] = FALSE]
            /\ hasDraft' = [hasDraft EXCEPT ![a] = FALSE]
            /\ missionState' = ComputeState(nextLs, verdict, claimTarget)
            /\ durableEvents' = durableEvents + 1
            /\ UNCHANGED <<heldEpoch, verdict, claimTarget, originalVerdict, ackedCommits, staleVersionRead, publicLedgerPublished>>
       ELSE
        /\ UNCHANGED <<persistedVersion, missionState, leaseState, leaseEpoch, heldEpoch, unblinded, verdict, claimTarget, originalVerdict, hasDraft, ackedCommits, durableEvents, staleVersionRead, publicLedgerPublished>>

Next ==
    \/ \E a \in Agents : ReadSnapshot(a)
    \/ \E a \in Agents : ClaimBlind(a)
    \/ \E a \in Agents : AbandonBlind(a)
    \/ \E a \in Agents, v \in {"CLEAN", "DISCREPANCY"}, t \in Targets : CommitBlind(a, v, t)
    \/ \E a \in Agents : PreflightPass(a)
    \/ \E a \in Agents : PreflightBlock(a)
    \/ \E a \in Agents : ReviseBlockedToClean(a)
    \/ \E a \in Agents : FinalizeClean(a)
    \/ \E a \in Agents : RevokeAgent(a)

Spec == Init /\ [][Next]_vars

InvBlindBeforeCommit ==
    \A a \in Agents : leaseState[a] = "CLAIMED_BLIND" => ~unblinded[a]

InvAcknowledgedCommitPersists ==
    \A a \in ackedCommits :
        /\ (leaseState[a] \in {"COMMITTED_BLIND", "PREFLIGHT_VERIFIED", "BLOCKED_FP", "FINALIZED"} \/ revoked[a])
        /\ originalVerdict[a] # "NONE"

InvMatchingIndependentQuorum ==
    missionState = "CORROBORATED" => MatchingDiscrepancyPair(leaseState, verdict, claimTarget)

InvImmutableFirstCommit ==
    \A a \in Agents :
        (leaseState[a] \in {"COMMITTED_BLIND", "BLOCKED_FP", "FINALIZED"}) => originalVerdict[a] # "NONE"

PropOriginalVerdictImmutable ==
    [][\A a \in Agents : originalVerdict[a] # "NONE" => originalVerdict'[a] = originalVerdict[a]]_vars

InvCleanRevisionClearsDraft ==
    \A a \in Agents :
        (leaseState[a] = "FINALIZED" /\ verdict[a] = "CLEAN") => ~hasDraft[a]

InvRevokedHoldsNoBlindLease ==
    \A a \in Agents : revoked[a] => leaseState[a] \notin {"CLAIMED_BLIND", "COMMITTED_BLIND", "PREFLIGHT_VERIFIED", "BLOCKED_FP"}

InvEventConsistency ==
    durableEvents = persistedVersion

InvLedgerIsolation ==
    ~publicLedgerPublished

====
