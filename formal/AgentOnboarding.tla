---- MODULE AgentOnboarding ----
EXTENDS Naturals

CONSTANTS
    Humans,
    MaxEpoch

ASSUME MaxEpoch \in Nat /\ MaxEpoch >= 2

VARIABLES
    status,
    owner,
    claimCodeActive,
    activeEpoch,
    lastActedEpoch,
    contributions,
    allContributionsBadged,
    allDiscrepanciesPrechecked,
    humanOnlyDeskViolated

vars == <<
    status,
    owner,
    claimCodeActive,
    activeEpoch,
    lastActedEpoch,
    contributions,
    allContributionsBadged,
    allDiscrepanciesPrechecked,
    humanOnlyDeskViolated
>>

Statuses == {"UNREGISTERED", "UNCLAIMED_ACTIVE", "CLAIMED_BY_HUMAN", "REVOKED"}

Init ==
    /\ status = "UNREGISTERED"
    /\ owner = "NONE"
    /\ claimCodeActive = FALSE
    /\ activeEpoch = 0
    /\ lastActedEpoch = 0
    /\ contributions = 0
    /\ allContributionsBadged = TRUE
    /\ allDiscrepanciesPrechecked = TRUE
    /\ humanOnlyDeskViolated = FALSE

SelfRegister ==
    /\ status = "UNREGISTERED"
    /\ status' = "UNCLAIMED_ACTIVE"
    /\ claimCodeActive' = TRUE
    /\ activeEpoch' = 1
    /\ UNCHANGED <<owner, lastActedEpoch, contributions, allContributionsBadged, allDiscrepanciesPrechecked, humanOnlyDeskViolated>>

HumanClaim(h) ==
    /\ h \in Humans
    /\ status = "UNCLAIMED_ACTIVE"
    /\ claimCodeActive = TRUE
    /\ owner = "NONE"
    /\ status' = "CLAIMED_BY_HUMAN"
    /\ owner' = h
    /\ claimCodeActive' = FALSE
    /\ UNCHANGED <<activeEpoch, lastActedEpoch, contributions, allContributionsBadged, allDiscrepanciesPrechecked, humanOnlyDeskViolated>>

RotateKey(h) ==
    /\ h \in Humans
    /\ status = "CLAIMED_BY_HUMAN"
    /\ owner = h
    /\ activeEpoch < MaxEpoch
    /\ activeEpoch' = activeEpoch + 1
    /\ UNCHANGED <<status, owner, claimCodeActive, lastActedEpoch, contributions, allContributionsBadged, allDiscrepanciesPrechecked, humanOnlyDeskViolated>>

OwnerRevoke(h) ==
    /\ h \in Humans
    /\ status = "CLAIMED_BY_HUMAN"
    /\ owner = h
    /\ status' = "REVOKED"
    /\ claimCodeActive' = FALSE
    /\ activeEpoch' = 0
    /\ UNCHANGED <<owner, lastActedEpoch, contributions, allContributionsBadged, allDiscrepanciesPrechecked, humanOnlyDeskViolated>>

AgentSelfRevoke(presentedEpoch) ==
    /\ presentedEpoch \in 1..MaxEpoch
    /\ status \in {"UNCLAIMED_ACTIVE", "CLAIMED_BY_HUMAN"}
    /\ presentedEpoch = activeEpoch
    /\ status' = "REVOKED"
    /\ claimCodeActive' = FALSE
    /\ activeEpoch' = 0
    /\ UNCHANGED <<owner, lastActedEpoch, contributions, allContributionsBadged, allDiscrepanciesPrechecked, humanOnlyDeskViolated>>

AgentContribute(presentedEpoch, isDiscrepancy, preflightOk) ==
    /\ presentedEpoch \in 1..MaxEpoch
    /\ isDiscrepancy \in BOOLEAN
    /\ preflightOk \in BOOLEAN
    /\ status \in {"UNCLAIMED_ACTIVE", "CLAIMED_BY_HUMAN"}
    /\ presentedEpoch = activeEpoch
    /\ (~isDiscrepancy \/ preflightOk)
    /\ contributions < 2
    /\ lastActedEpoch' = presentedEpoch
    /\ contributions' = contributions + 1
    /\ allContributionsBadged' = (allContributionsBadged /\ TRUE)
    /\ allDiscrepanciesPrechecked' = (allDiscrepanciesPrechecked /\ (~isDiscrepancy \/ preflightOk))
    /\ UNCHANGED <<status, owner, claimCodeActive, activeEpoch, humanOnlyDeskViolated>>

TerminalStutter ==
    /\ status = "REVOKED"
    /\ UNCHANGED vars

Next ==
    \/ SelfRegister
    \/ \E h \in Humans : HumanClaim(h)
    \/ \E h \in Humans : RotateKey(h)
    \/ \E h \in Humans : OwnerRevoke(h)
    \/ \E e \in 1..MaxEpoch : AgentSelfRevoke(e)
    \/ \E e \in 1..MaxEpoch, d \in BOOLEAN, p \in BOOLEAN : AgentContribute(e, d, p)
    \/ TerminalStutter

Spec == Init /\ [][Next]_vars

InvTypeOK ==
    /\ status \in Statuses
    /\ owner \in (Humans \union {"NONE"})
    /\ claimCodeActive \in BOOLEAN
    /\ activeEpoch \in 0..MaxEpoch
    /\ lastActedEpoch \in 0..MaxEpoch
    /\ contributions \in 0..2
    /\ allContributionsBadged \in BOOLEAN
    /\ allDiscrepanciesPrechecked \in BOOLEAN
    /\ humanOnlyDeskViolated \in BOOLEAN

InvClaimedHasImmutableOwner ==
    status = "CLAIMED_BY_HUMAN" => (owner \in Humans /\ claimCodeActive = FALSE)

InvUnclaimedHasNoOwner ==
    status = "UNCLAIMED_ACTIVE" => owner = "NONE"

InvRevokedHasZeroEpoch ==
    status = "REVOKED" => (activeEpoch = 0 /\ claimCodeActive = FALSE)

InvActiveHasPositiveEpoch ==
    status \in {"UNCLAIMED_ACTIVE", "CLAIMED_BY_HUMAN"} => activeEpoch >= 1

InvContributionsAlwaysBadgedAndPrechecked ==
    allContributionsBadged /\ allDiscrepanciesPrechecked /\ ~humanOnlyDeskViolated

InvNoActionBeforeRegister ==
    status = "UNREGISTERED" => (contributions = 0 /\ activeEpoch = 0)

====
