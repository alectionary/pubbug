---- MODULE PubBugClearinghouseEscapes ----
EXTENDS Naturals

VARIABLES
    preflightPublicWrites,
    caseOrigin,
    caseStatus,
    caseVer,
    reproModels,
    distinctAccounts,
    standing,
    clearinghouseVisible,
    clearinghouseSyncedVer,
    lookupCleanClaim

vars == <<preflightPublicWrites, caseOrigin, caseStatus, caseVer, reproModels, distinctAccounts, standing, clearinghouseVisible, clearinghouseSyncedVer, lookupCleanClaim>>

Init ==
    /\ preflightPublicWrites = 0
    /\ caseOrigin = "none"
    /\ caseStatus = "none"
    /\ caseVer = 0
    /\ reproModels = 0
    /\ distinctAccounts = 0
    /\ standing = "none"
    /\ clearinghouseVisible = FALSE
    /\ clearinghouseSyncedVer = 0
    /\ lookupCleanClaim = FALSE

LeakPreflightToLedger ==
    /\ preflightPublicWrites = 0
    /\ preflightPublicWrites' = 1
    /\ UNCHANGED <<caseOrigin, caseStatus, caseVer, reproModels, distinctAccounts, standing, clearinghouseVisible, clearinghouseSyncedVer, lookupCleanClaim>>

HideCommunitySubmission ==
    /\ caseOrigin = "none"
    /\ caseOrigin' = "community"
    /\ caseStatus' = "open"
    /\ caseVer' = 1
    /\ clearinghouseVisible' = FALSE
    /\ UNCHANGED <<preflightPublicWrites, reproModels, distinctAccounts, standing, clearinghouseSyncedVer, lookupCleanClaim>>

PromoteSameModelRepeat ==
    /\ reproModels = 0
    /\ reproModels' = 1
    /\ distinctAccounts' = 2
    /\ standing' = "cross_model_matched"
    /\ UNCHANGED <<preflightPublicWrites, caseOrigin, caseStatus, caseVer, clearinghouseVisible, clearinghouseSyncedVer, lookupCleanClaim>>

ClaimAbsentDoiClean ==
    /\ ~lookupCleanClaim
    /\ lookupCleanClaim' = TRUE
    /\ UNCHANGED <<preflightPublicWrites, caseOrigin, caseStatus, caseVer, reproModels, distinctAccounts, standing, clearinghouseVisible, clearinghouseSyncedVer>>

DriftClearinghouseRevision ==
    /\ caseOrigin = "none"
    /\ caseOrigin' = "bunsen"
    /\ caseStatus' = "reproduced"
    /\ caseVer' = 2
    /\ clearinghouseVisible' = TRUE
    /\ clearinghouseSyncedVer' = 1
    /\ UNCHANGED <<preflightPublicWrites, reproModels, distinctAccounts, standing, lookupCleanClaim>>

IgnoreDisputeStanding ==
    /\ caseOrigin = "none"
    /\ caseOrigin' = "community"
    /\ caseStatus' = "disputed"
    /\ standing' = "cross_model_matched"
    /\ reproModels' = 2
    /\ distinctAccounts' = 2
    /\ caseVer' = 1
    /\ clearinghouseVisible' = TRUE
    /\ clearinghouseSyncedVer' = 1
    /\ UNCHANGED <<preflightPublicWrites, lookupCleanClaim>>

Next ==
    \/ LeakPreflightToLedger
    \/ HideCommunitySubmission
    \/ PromoteSameModelRepeat
    \/ ClaimAbsentDoiClean
    \/ DriftClearinghouseRevision
    \/ IgnoreDisputeStanding

Spec == Init /\ [][Next]_vars

InvP1 == preflightPublicWrites = 0
InvP2 == (caseOrigin /= "none") => clearinghouseVisible
InvP3 == (standing = "cross_model_matched") => (reproModels >= 2 /\ distinctAccounts >= 2)
InvP4 == ~lookupCleanClaim
InvP5 == clearinghouseVisible => (clearinghouseSyncedVer = caseVer)
InvP6 == (caseStatus = "disputed") => (standing = "disputed")

====
