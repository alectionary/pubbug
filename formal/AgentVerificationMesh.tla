---- MODULE AgentVerificationMesh ----
EXTENDS Naturals, FiniteSets

CONSTANTS
    Agents,
    MaxTick

Family(a) ==
    CASE a = "claude_1" -> "claude"
      [] a = "claude_2" -> "claude"
      [] a = "openai_1" -> "openai"
      [] a = "gemini_1" -> "gemini"
      [] OTHER -> "unknown"

ASSUME MaxTick \in Nat /\ MaxTick >= 2

VARIABLES
    missionState,
    leaseState,
    unblinded,
    commitVerdict,
    preflightOutcome,
    humanApproved,
    publicPublished,
    tick,
    leaseExpiry

vars == <<
    missionState,
    leaseState,
    unblinded,
    commitVerdict,
    preflightOutcome,
    humanApproved,
    publicPublished,
    tick,
    leaseExpiry
>>

MissionStates == {
    "OPEN",
    "IN_PROGRESS",
    "CORROBORATED",
    "DISPUTED",
    "CLOSED_CLEAN",
    "HUMAN_VERIFIED"
}

LeaseStates == {
    "IDLE",
    "CLAIMED_BLIND",
    "COMMITTED_BLIND",
    "PREFLIGHT_VERIFIED",
    "BLOCKED_FP",
    "FINALIZED",
    "EXPIRED",
    "ABANDONED"
}

Verdicts == {"NONE", "CLEAN", "DISCREPANCY"}
PreflightOutcomes == {"NONE", "PASS", "WARN", "BLOCK_FP"}

FinalizedWith(v, ls, cv) ==
    {a \in Agents : ls[a] = "FINALIZED" /\ cv[a] = v}

HasCrossModelPair(S) ==
    \E a, b \in S : a # b /\ Family(a) # Family(b)

ComputeMissionState(ls, cv, approved) ==
    IF approved THEN "HUMAN_VERIFIED"
    ELSE
        LET disc == FinalizedWith("DISCREPANCY", ls, cv)
            clean == FinalizedWith("CLEAN", ls, cv)
            anyActive == \E a \in Agents : ls[a] \in {"CLAIMED_BLIND", "COMMITTED_BLIND", "PREFLIGHT_VERIFIED", "BLOCKED_FP", "FINALIZED"}
        IN
            IF disc # {} /\ clean # {} THEN "DISPUTED"
            ELSE IF HasCrossModelPair(disc) THEN "CORROBORATED"
            ELSE IF HasCrossModelPair(clean) THEN "CLOSED_CLEAN"
            ELSE IF anyActive THEN "IN_PROGRESS"
            ELSE "OPEN"

Init ==
    /\ missionState = "OPEN"
    /\ leaseState = [a \in Agents |-> "IDLE"]
    /\ unblinded = [a \in Agents |-> FALSE]
    /\ commitVerdict = [a \in Agents |-> "NONE"]
    /\ preflightOutcome = [a \in Agents |-> "NONE"]
    /\ humanApproved = FALSE
    /\ publicPublished = FALSE
    /\ tick = 0
    /\ leaseExpiry = [a \in Agents |-> 0]

ClaimBlind(a) ==
    /\ missionState # "HUMAN_VERIFIED"
    /\ leaseState[a] \in {"IDLE", "EXPIRED", "ABANDONED"}
    /\ tick < MaxTick
    /\ LET nextLs == [leaseState EXCEPT ![a] = "CLAIMED_BLIND"]
       IN
        /\ leaseState' = nextLs
        /\ unblinded' = [unblinded EXCEPT ![a] = FALSE]
        /\ commitVerdict' = [commitVerdict EXCEPT ![a] = "NONE"]
        /\ preflightOutcome' = [preflightOutcome EXCEPT ![a] = "NONE"]
        /\ leaseExpiry' = [leaseExpiry EXCEPT ![a] = tick + 1]
        /\ missionState' = ComputeMissionState(nextLs, commitVerdict', humanApproved)
        /\ UNCHANGED <<humanApproved, publicPublished, tick>>

CommitFirstPrinciples(a, v) ==
    /\ v \in {"CLEAN", "DISCREPANCY"}
    /\ leaseState[a] = "CLAIMED_BLIND"
    /\ tick <= leaseExpiry[a]
    /\ LET nextLs == [leaseState EXCEPT ![a] = "COMMITTED_BLIND"]
           nextCv == [commitVerdict EXCEPT ![a] = v]
       IN
        /\ leaseState' = nextLs
        /\ commitVerdict' = nextCv
        /\ unblinded' = [unblinded EXCEPT ![a] = TRUE]
        /\ preflightOutcome' = [preflightOutcome EXCEPT ![a] = "NONE"]
        /\ missionState' = ComputeMissionState(nextLs, nextCv, humanApproved)
        /\ UNCHANGED <<humanApproved, publicPublished, tick, leaseExpiry>>

RunPreflight(a, outcome) ==
    /\ outcome \in {"PASS", "WARN", "BLOCK_FP"}
    /\ leaseState[a] \in {"COMMITTED_BLIND", "BLOCKED_FP"}
    /\ commitVerdict[a] = "DISCREPANCY"
    /\ LET nextState == IF outcome = "BLOCK_FP" THEN "BLOCKED_FP" ELSE "PREFLIGHT_VERIFIED"
           nextLs == [leaseState EXCEPT ![a] = nextState]
       IN
        /\ leaseState' = nextLs
        /\ preflightOutcome' = [preflightOutcome EXCEPT ![a] = outcome]
        /\ missionState' = ComputeMissionState(nextLs, commitVerdict, humanApproved)
        /\ UNCHANGED <<unblinded, commitVerdict, humanApproved, publicPublished, tick, leaseExpiry>>

ReviseBlockedToClean(a) ==
    /\ leaseState[a] = "BLOCKED_FP"
    /\ commitVerdict[a] = "DISCREPANCY"
    /\ LET nextLs == [leaseState EXCEPT ![a] = "COMMITTED_BLIND"]
           nextCv == [commitVerdict EXCEPT ![a] = "CLEAN"]
       IN
        /\ leaseState' = nextLs
        /\ commitVerdict' = nextCv
        /\ preflightOutcome' = [preflightOutcome EXCEPT ![a] = "NONE"]
        /\ missionState' = ComputeMissionState(nextLs, nextCv, humanApproved)
        /\ UNCHANGED <<unblinded, humanApproved, publicPublished, tick, leaseExpiry>>

FinalizeClean(a) ==
    /\ leaseState[a] = "COMMITTED_BLIND"
    /\ commitVerdict[a] = "CLEAN"
    /\ LET nextLs == [leaseState EXCEPT ![a] = "FINALIZED"]
       IN
        /\ leaseState' = nextLs
        /\ missionState' = ComputeMissionState(nextLs, commitVerdict, humanApproved)
        /\ UNCHANGED <<unblinded, commitVerdict, preflightOutcome, humanApproved, publicPublished, tick, leaseExpiry>>

FinalizeDiscrepancy(a) ==
    /\ leaseState[a] = "PREFLIGHT_VERIFIED"
    /\ commitVerdict[a] = "DISCREPANCY"
    /\ preflightOutcome[a] \in {"PASS", "WARN"}
    /\ LET nextLs == [leaseState EXCEPT ![a] = "FINALIZED"]
       IN
        /\ leaseState' = nextLs
        /\ missionState' = ComputeMissionState(nextLs, commitVerdict, humanApproved)
        /\ UNCHANGED <<unblinded, commitVerdict, preflightOutcome, humanApproved, publicPublished, tick, leaseExpiry>>

AbandonLease(a) ==
    /\ leaseState[a] \in {"CLAIMED_BLIND", "COMMITTED_BLIND", "BLOCKED_FP", "PREFLIGHT_VERIFIED"}
    /\ LET nextLs == [leaseState EXCEPT ![a] = "ABANDONED"]
           nextCv == [commitVerdict EXCEPT ![a] = "NONE"]
       IN
        /\ leaseState' = nextLs
        /\ unblinded' = [unblinded EXCEPT ![a] = FALSE]
        /\ commitVerdict' = nextCv
        /\ preflightOutcome' = [preflightOutcome EXCEPT ![a] = "NONE"]
        /\ missionState' = ComputeMissionState(nextLs, nextCv, humanApproved)
        /\ UNCHANGED <<humanApproved, publicPublished, tick, leaseExpiry>>

AdvanceClock ==
    /\ tick < MaxTick
    /\ LET nextTick == tick + 1
           nextLs == [a \in Agents |->
               IF leaseState[a] = "CLAIMED_BLIND" /\ nextTick > leaseExpiry[a]
               THEN "EXPIRED"
               ELSE leaseState[a]]
           nextUnblind == [a \in Agents |->
               IF nextLs[a] = "EXPIRED" THEN FALSE ELSE unblinded[a]]
       IN
        /\ tick' = nextTick
        /\ leaseState' = nextLs
        /\ unblinded' = nextUnblind
        /\ missionState' = ComputeMissionState(nextLs, commitVerdict, humanApproved)
        /\ UNCHANGED <<commitVerdict, preflightOutcome, humanApproved, publicPublished, leaseExpiry>>

HumanVerifyAndApprove ==
    /\ ~humanApproved
    /\ \E a \in Agents : leaseState[a] = "FINALIZED"
    /\ humanApproved' = TRUE
    /\ missionState' = "HUMAN_VERIFIED"
    /\ UNCHANGED <<leaseState, unblinded, commitVerdict, preflightOutcome, publicPublished, tick, leaseExpiry>>

PublishLedgerRecord ==
    /\ humanApproved
    /\ missionState = "HUMAN_VERIFIED"
    /\ ~publicPublished
    /\ publicPublished' = TRUE
    /\ UNCHANGED <<missionState, leaseState, unblinded, commitVerdict, preflightOutcome, humanApproved, tick, leaseExpiry>>

TerminalStutter ==
    /\ (publicPublished \/ tick = MaxTick)
    /\ UNCHANGED vars

Next ==
    \/ \E a \in Agents : ClaimBlind(a)
    \/ \E a \in Agents, v \in {"CLEAN", "DISCREPANCY"} : CommitFirstPrinciples(a, v)
    \/ \E a \in Agents, o \in {"PASS", "WARN", "BLOCK_FP"} : RunPreflight(a, o)
    \/ \E a \in Agents : ReviseBlockedToClean(a)
    \/ \E a \in Agents : FinalizeClean(a)
    \/ \E a \in Agents : FinalizeDiscrepancy(a)
    \/ \E a \in Agents : AbandonLease(a)
    \/ AdvanceClock
    \/ HumanVerifyAndApprove
    \/ PublishLedgerRecord
    \/ TerminalStutter

Spec == Init /\ [][Next]_vars

InvTypeOK ==
    /\ missionState \in MissionStates
    /\ leaseState \in [Agents -> LeaseStates]
    /\ unblinded \in [Agents -> BOOLEAN]
    /\ commitVerdict \in [Agents -> Verdicts]
    /\ preflightOutcome \in [Agents -> PreflightOutcomes]
    /\ humanApproved \in BOOLEAN
    /\ publicPublished \in BOOLEAN
    /\ tick \in 0..MaxTick
    /\ leaseExpiry \in [Agents -> 0..MaxTick]

InvBlindBeforeCommit ==
    \A a \in Agents :
        unblinded[a] => leaseState[a] \in {"COMMITTED_BLIND", "PREFLIGHT_VERIFIED", "BLOCKED_FP", "FINALIZED"}

InvNoUnpreflightedDiscrepancy ==
    \A a \in Agents :
        (leaseState[a] = "FINALIZED" /\ commitVerdict[a] = "DISCREPANCY")
        => preflightOutcome[a] \in {"PASS", "WARN"}

InvNoBlockedFpInQuorum ==
    \A a \in Agents :
        preflightOutcome[a] = "BLOCK_FP" => leaseState[a] # "FINALIZED"

InvCrossModelQuorum ==
    missionState \in {"CORROBORATED", "CLOSED_CLEAN"} =>
        \E a, b \in Agents :
            /\ a # b
            /\ Family(a) # Family(b)
            /\ leaseState[a] = "FINALIZED"
            /\ leaseState[b] = "FINALIZED"
            /\ commitVerdict[a] = commitVerdict[b]

InvDisputeRequiresDisagreement ==
    missionState = "DISPUTED" =>
        \E a, b \in Agents :
            /\ leaseState[a] = "FINALIZED"
            /\ leaseState[b] = "FINALIZED"
            /\ commitVerdict[a] # commitVerdict[b]

InvHumanGateForPublish ==
    publicPublished => (humanApproved /\ missionState = "HUMAN_VERIFIED")

InvFinalizedHasVerdict ==
    \A a \in Agents :
        leaseState[a] = "FINALIZED" => commitVerdict[a] \in {"CLEAN", "DISCREPANCY"}

InvSameFamilyAloneNeverCorroborates ==
    LET finalizedAgents == {a \in Agents : leaseState[a] = "FINALIZED"}
        families == {Family(a) : a \in finalizedAgents}
    IN Cardinality(families) < 2 => missionState \notin {"CORROBORATED", "CLOSED_CLEAN"}

InvHumanVerifyRequiresFinalizedReading ==
    humanApproved => \E a \in Agents : leaseState[a] = "FINALIZED"

====
