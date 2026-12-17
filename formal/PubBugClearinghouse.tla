---- MODULE PubBugClearinghouse ----
EXTENDS Naturals

VARIABLES
    preflightState,
    preflightPublicWrites,
    caseOrigin,
    caseStatus,
    caseVer,
    priorityTier,
    proofScore,
    reproModels,
    distinctAccounts,
    standing,
    clearinghouseVisible,
    clearinghouseSyncedVer,
    lookupCleanClaim

vars == <<preflightState, preflightPublicWrites, caseOrigin, caseStatus, caseVer, priorityTier, proofScore, reproModels, distinctAccounts, standing, clearinghouseVisible, clearinghouseSyncedVer, lookupCleanClaim>>

TypeOK ==
    /\ preflightState \in {"idle", "running", "receipt_emitted"}
    /\ preflightPublicWrites \in 0..1
    /\ caseOrigin \in {"none", "bunsen", "community"}
    /\ caseStatus \in {"none", "open", "reproduced", "disputed", "overturned", "withdrawn", "corrected", "retracted"}
    /\ caseVer \in 0..2
    /\ priorityTier \in {"none", "P0", "P1", "P2", "P3"}
    /\ proofScore \in 0..5
    /\ reproModels \in 0..2
    /\ distinctAccounts \in 0..2
    /\ standing \in {"none", "single_reader", "same_model_repeat", "cross_model_matched", "disputed"}
    /\ clearinghouseVisible \in BOOLEAN
    /\ clearinghouseSyncedVer \in 0..2
    /\ lookupCleanClaim \in BOOLEAN

Init ==
    /\ preflightState = "idle"
    /\ preflightPublicWrites = 0
    /\ caseOrigin = "none"
    /\ caseStatus = "none"
    /\ caseVer = 0
    /\ priorityTier = "none"
    /\ proofScore = 0
    /\ reproModels = 0
    /\ distinctAccounts = 0
    /\ standing = "none"
    /\ clearinghouseVisible = FALSE
    /\ clearinghouseSyncedVer = 0
    /\ lookupCleanClaim = FALSE

StartPrivatePreflight ==
    /\ preflightState = "idle"
    /\ preflightState' = "running"
    /\ UNCHANGED <<preflightPublicWrites, caseOrigin, caseStatus, caseVer, priorityTier, proofScore, reproModels, distinctAccounts, standing, clearinghouseVisible, clearinghouseSyncedVer, lookupCleanClaim>>

EmitPreflightReceipt ==
    /\ preflightState = "running"
    /\ preflightState' = "receipt_emitted"
    /\ UNCHANGED <<preflightPublicWrites, caseOrigin, caseStatus, caseVer, priorityTier, proofScore, reproModels, distinctAccounts, standing, clearinghouseVisible, clearinghouseSyncedVer, lookupCleanClaim>>

ResetPreflight ==
    /\ preflightState = "receipt_emitted"
    /\ preflightState' = "idle"
    /\ UNCHANGED <<preflightPublicWrites, caseOrigin, caseStatus, caseVer, priorityTier, proofScore, reproModels, distinctAccounts, standing, clearinghouseVisible, clearinghouseSyncedVer, lookupCleanClaim>>

SyncBunsenCase ==
    /\ caseOrigin = "none"
    /\ caseOrigin' = "bunsen"
    /\ caseStatus' = "reproduced"
    /\ caseVer' = 1
    /\ priorityTier' \in {"P0", "P1", "P2", "P3"}
    /\ proofScore' = 5
    /\ reproModels' = 2
    /\ distinctAccounts' = 2
    /\ standing' = "cross_model_matched"
    /\ clearinghouseVisible' = TRUE
    /\ clearinghouseSyncedVer' = 1
    /\ UNCHANGED <<preflightState, preflightPublicWrites, lookupCleanClaim>>

SubmitCommunityCase ==
    /\ caseOrigin = "none"
    /\ caseOrigin' = "community"
    /\ caseStatus' = "open"
    /\ caseVer' = 1
    /\ priorityTier' \in {"P1", "P2", "P3"}
    /\ proofScore' \in {2, 3, 4, 5}
    /\ reproModels' = 1
    /\ distinctAccounts' = 1
    /\ standing' = "single_reader"
    /\ clearinghouseVisible' = TRUE
    /\ clearinghouseSyncedVer' = 1
    /\ UNCHANGED <<preflightState, preflightPublicWrites, lookupCleanClaim>>

SameModelRepeat ==
    /\ caseOrigin = "community"
    /\ caseStatus = "open"
    /\ reproModels = 1
    /\ distinctAccounts' = 2
    /\ standing' = "same_model_repeat"
    /\ UNCHANGED <<preflightState, preflightPublicWrites, caseOrigin, caseStatus, caseVer, priorityTier, proofScore, reproModels, clearinghouseVisible, clearinghouseSyncedVer, lookupCleanClaim>>

CrossModelReproduce ==
    /\ caseOrigin = "community"
    /\ caseStatus = "open"
    /\ reproModels' = 2
    /\ distinctAccounts' = 2
    /\ caseStatus' = "reproduced"
    /\ standing' = "cross_model_matched"
    /\ UNCHANGED <<preflightState, preflightPublicWrites, caseOrigin, caseVer, priorityTier, proofScore, clearinghouseVisible, clearinghouseSyncedVer, lookupCleanClaim>>

ReceiveCounterEvidence ==
    /\ caseOrigin /= "none"
    /\ caseStatus \in {"open", "reproduced"}
    /\ caseStatus' = "disputed"
    /\ standing' = "disputed"
    /\ UNCHANGED <<preflightState, preflightPublicWrites, caseOrigin, caseVer, priorityTier, proofScore, reproModels, distinctAccounts, clearinghouseVisible, clearinghouseSyncedVer, lookupCleanClaim>>

OverturnDisputedCase ==
    /\ caseOrigin /= "none"
    /\ caseStatus = "disputed"
    /\ caseStatus' = "overturned"
    /\ UNCHANGED <<preflightState, preflightPublicWrites, caseOrigin, caseVer, priorityTier, proofScore, reproModels, distinctAccounts, standing, clearinghouseVisible, clearinghouseSyncedVer, lookupCleanClaim>>

SyncBunsenRevision ==
    /\ caseOrigin = "bunsen"
    /\ caseVer = 1
    /\ caseStatus \in {"reproduced", "disputed"}
    /\ caseVer' = 2
    /\ clearinghouseSyncedVer' = 2
    /\ UNCHANGED <<preflightState, preflightPublicWrites, caseOrigin, caseStatus, priorityTier, proofScore, reproModels, distinctAccounts, standing, clearinghouseVisible, lookupCleanClaim>>

RecordPublisherOutcome ==
    /\ caseOrigin /= "none"
    /\ caseStatus \in {"open", "reproduced", "disputed"}
    /\ caseStatus' \in {"corrected", "retracted", "withdrawn"}
    /\ UNCHANGED <<preflightState, preflightPublicWrites, caseOrigin, caseVer, priorityTier, proofScore, reproModels, distinctAccounts, standing, clearinghouseVisible, clearinghouseSyncedVer, lookupCleanClaim>>

Next ==
    \/ StartPrivatePreflight
    \/ EmitPreflightReceipt
    \/ ResetPreflight
    \/ SyncBunsenCase
    \/ SubmitCommunityCase
    \/ SameModelRepeat
    \/ CrossModelReproduce
    \/ ReceiveCounterEvidence
    \/ OverturnDisputedCase
    \/ SyncBunsenRevision
    \/ RecordPublisherOutcome

Spec == Init /\ [][Next]_vars

InvPreflightIsolation ==
    preflightPublicWrites = 0

InvImmediateVisibility ==
    (caseOrigin /= "none") => (clearinghouseVisible /\ caseStatus /= "none")

InvNoSameModelFalseIndependence ==
    (standing = "cross_model_matched") => (reproModels >= 2 /\ distinctAccounts >= 2)

InvAbsenceNeverClean ==
    ~lookupCleanClaim

InvClearinghouseVersionParity ==
    clearinghouseVisible => (clearinghouseSyncedVer = caseVer)

InvProofBadgeAccurate ==
    (caseOrigin = "bunsen") => (proofScore = 5)

InvDisputeOverridesStanding ==
    (caseStatus = "disputed") => (standing = "disputed")

====
