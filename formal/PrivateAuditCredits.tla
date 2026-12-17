---- MODULE PrivateAuditCredits ----
EXTENDS Naturals, FiniteSets

CONSTANTS
    Sessions,
    Runs,
    PackCredits,
    RunCosts

VARIABLES
    paidSessions,
    purchasedTotal,
    balance,
    runState,
    runCost,
    retainedManuscripts,
    publicLedgerWrites

vars == <<paidSessions, purchasedTotal, balance, runState, runCost, retainedManuscripts, publicLedgerWrites>>

RECURSIVE SumOver(_, _)
SumOver(S, f) ==
    IF S = {} THEN 0
    ELSE LET x == CHOOSE y \in S : TRUE
         IN f[x] + SumOver(S \ {x}, f)

ReservedRuns == {r \in Runs : runState[r] = "reserved"}
SettledRuns == {r \in Runs : runState[r] = "settled"}

TypeOK ==
    /\ paidSessions \subseteq Sessions
    /\ purchasedTotal \in Nat
    /\ balance \in Nat
    /\ runState \in [Runs -> {"none", "reserved", "settled", "refunded"}]
    /\ runCost \in [Runs -> ({0} \cup RunCosts)]
    /\ retainedManuscripts \in Nat
    /\ publicLedgerWrites \in Nat

Init ==
    /\ paidSessions = {}
    /\ purchasedTotal = 0
    /\ balance = 0
    /\ runState = [r \in Runs |-> "none"]
    /\ runCost = [r \in Runs |-> 0]
    /\ retainedManuscripts = 0
    /\ publicLedgerWrites = 0

PurchaseCredits(s) ==
    /\ s \in Sessions
    /\ IF s \in paidSessions
       THEN UNCHANGED vars
       ELSE /\ paidSessions' = paidSessions \cup {s}
            /\ purchasedTotal' = purchasedTotal + PackCredits
            /\ balance' = balance + PackCredits
            /\ UNCHANGED <<runState, runCost, retainedManuscripts, publicLedgerWrites>>

ReserveRun(r, c) ==
    /\ r \in Runs
    /\ c \in RunCosts
    /\ runState[r] = "none"
    /\ balance >= c
    /\ balance' = balance - c
    /\ runState' = [runState EXCEPT ![r] = "reserved"]
    /\ runCost' = [runCost EXCEPT ![r] = c]
    /\ UNCHANGED <<paidSessions, purchasedTotal, retainedManuscripts, publicLedgerWrites>>

SettleRun(r) ==
    /\ r \in Runs
    /\ runState[r] = "reserved"
    /\ runState' = [runState EXCEPT ![r] = "settled"]
    /\ UNCHANGED <<paidSessions, purchasedTotal, balance, runCost, retainedManuscripts, publicLedgerWrites>>

RefundRun(r) ==
    /\ r \in Runs
    /\ runState[r] = "reserved"
    /\ runState' = [runState EXCEPT ![r] = "refunded"]
    /\ balance' = balance + runCost[r]
    /\ UNCHANGED <<paidSessions, purchasedTotal, runCost, retainedManuscripts, publicLedgerWrites>>

RunByokDirect ==
    /\ UNCHANGED vars

Next ==
    \/ \E s \in Sessions : PurchaseCredits(s)
    \/ \E r \in Runs, c \in RunCosts : ReserveRun(r, c)
    \/ \E r \in Runs : SettleRun(r)
    \/ \E r \in Runs : RefundRun(r)
    \/ RunByokDirect

Spec == Init /\ [][Next]_vars

InvNoNegativeBalance ==
    balance >= 0

InvAccountingConservation ==
    balance + SumOver(ReservedRuns, runCost) + SumOver(SettledRuns, runCost) = purchasedTotal

InvZeroManuscriptRetention ==
    retainedManuscripts = 0

InvZeroPublicLedgerWrite ==
    publicLedgerWrites = 0

InvTerminalRunsHoldCost ==
    \A r \in Runs : (runState[r] \in {"reserved", "settled", "refunded"}) => (runCost[r] \in RunCosts)

====
