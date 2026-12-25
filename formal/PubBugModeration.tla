---- MODULE PubBugModeration ----
EXTENDS Integers, FiniteSets, TLC

CONSTANTS
  Author,
  AuthorNet,
  Reviewers,
  Networks,
  Models,
  MaxLease

VARIABLES
  exists,
  status,
  assessState,
  automatic,
  lease,
  leaseSeq,
  leaseExpired,
  activeReviewers14d,
  votes,
  voteNets,
  reproductions,
  autoReplayVerified,
  autoDistinctModels,
  autoAllSupport,
  autoHadHumanVotesAtFinish

vars == <<
  exists, status, assessState, automatic, lease, leaseSeq, leaseExpired,
  activeReviewers14d, votes, voteNets, reproductions,
  autoReplayVerified, autoDistinctModels, autoAllSupport, autoHadHumanVotesAtFinish
>>

RECURSIVE SumVotes(_)
SumVotes(S) ==
  IF S = {} THEN 0
  ELSE LET r == CHOOSE x \in S : TRUE
       IN votes[r] + SumVotes(S \ {r})

Score == SumVotes(DOMAIN votes)

TypeOK ==
  /\ exists \in BOOLEAN
  /\ status \in {"none", "published", "declined"}
  /\ assessState \in {"none", "queued", "running", "auto", "human"}
  /\ automatic \in BOOLEAN
  /\ lease \in 0..MaxLease
  /\ leaseSeq \in 0..MaxLease
  /\ leaseExpired \in BOOLEAN
  /\ activeReviewers14d \in 0..3
  /\ DOMAIN votes \subseteq Reviewers
  /\ \A r \in DOMAIN votes : votes[r] \in {-1, 1}
  /\ voteNets \subseteq Networks
  /\ reproductions \subseteq DOMAIN votes
  /\ autoReplayVerified \in BOOLEAN
  /\ autoDistinctModels \in 0..Cardinality(Models)
  /\ autoAllSupport \in BOOLEAN
  /\ autoHadHumanVotesAtFinish \in BOOLEAN

Init ==
  /\ exists = FALSE
  /\ status = "none"
  /\ assessState = "none"
  /\ automatic = FALSE
  /\ lease = 0
  /\ leaseSeq = 0
  /\ leaseExpired = FALSE
  /\ activeReviewers14d = 0
  /\ votes = [r \in {} |-> 0]
  /\ voteNets = {}
  /\ reproductions = {}
  /\ autoReplayVerified = FALSE
  /\ autoDistinctModels = 0
  /\ autoAllSupport = FALSE
  /\ autoHadHumanVotesAtFinish = FALSE

Submit(useAi, isAutomatic) ==
  /\ ~exists
  /\ exists' = TRUE
  /\ status' = "published"
  /\ assessState' = IF useAi THEN "queued" ELSE "none"
  /\ automatic' = IF useAi THEN isAutomatic ELSE FALSE
  /\ lease' = 0
  /\ leaseSeq' = 0
  /\ leaseExpired' = FALSE
  /\ votes' = [r \in {} |-> 0]
  /\ voteNets' = {}
  /\ reproductions' = {}
  /\ autoReplayVerified' = FALSE
  /\ autoDistinctModels' = 0
  /\ autoAllSupport' = FALSE
  /\ autoHadHumanVotesAtFinish' = FALSE
  /\ UNCHANGED activeReviewers14d

WorkerClaim ==
  /\ exists
  /\ status /= "declined"
  /\ (assessState = "queued" \/ (assessState = "running" /\ leaseExpired))
  /\ leaseSeq < MaxLease
  /\ assessState' = "running"
  /\ leaseSeq' = leaseSeq + 1
  /\ lease' = leaseSeq + 1
  /\ leaseExpired' = FALSE
  /\ UNCHANGED <<
       exists, status, automatic, activeReviewers14d,
       votes, voteNets, reproductions,
       autoReplayVerified, autoDistinctModels, autoAllSupport, autoHadHumanVotesAtFinish
     >>

LeaseExpire ==
  /\ exists
  /\ assessState = "running"
  /\ ~leaseExpired
  /\ leaseExpired' = TRUE
  /\ UNCHANGED <<
       exists, status, assessState, automatic, lease, leaseSeq, activeReviewers14d,
       votes, voteNets, reproductions,
       autoReplayVerified, autoDistinctModels, autoAllSupport, autoHadHumanVotesAtFinish
     >>

WorkerFinish(heldLease, replayOk, distinctMods, allSup) ==
  /\ exists
  /\ status /= "declined"
  /\ assessState = "running"
  /\ heldLease = lease
  /\ heldLease > 0
  /\ ~leaseExpired
  /\ LET hold == (~automatic) \/ (activeReviewers14d >= 3) \/ (DOMAIN votes /= {})
         canAuto == (~hold) /\ replayOk /\ (distinctMods >= 2) /\ allSup
         nextState == IF canAuto THEN "auto" ELSE "human"
     IN /\ assessState' = nextState
        /\ status' = IF nextState = "auto" THEN "published" ELSE status
        /\ lease' = 0
        /\ leaseExpired' = FALSE
        /\ autoReplayVerified' = IF nextState = "auto" THEN replayOk ELSE FALSE
        /\ autoDistinctModels' = IF nextState = "auto" THEN distinctMods ELSE 0
        /\ autoAllSupport' = IF nextState = "auto" THEN allSup ELSE FALSE
        /\ autoHadHumanVotesAtFinish' = IF nextState = "auto" THEN (DOMAIN votes /= {}) ELSE FALSE
  /\ UNCHANGED <<
       exists, automatic, leaseSeq, activeReviewers14d,
       votes, voteNets, reproductions
     >>

HumanDecide(r, net, dec, repro) ==
  /\ exists
  /\ status /= "declined"
  /\ Score < 2
  /\ r \in Reviewers
  /\ r /= Author
  /\ net \in Networks
  /\ net /= AuthorNet
  /\ r \notin DOMAIN votes
  /\ net \notin voteNets
  /\ dec \in {-1, 1}
  /\ repro \in BOOLEAN
  /\ LET nextVotes == votes @@ (r :> dec)
         nextScore == Score + dec
         nextStatus == IF nextScore <= -2 THEN "declined" ELSE "published"
         takeover == (assessState = "auto") /\ (nextStatus = "declined" \/ nextScore < 0 \/ nextScore >= 2)
     IN /\ votes' = nextVotes
        /\ voteNets' = voteNets \cup {net}
        /\ reproductions' = IF (repro /\ dec = 1) THEN reproductions \cup {r} ELSE reproductions
        /\ status' = nextStatus
        /\ assessState' = IF takeover THEN "human" ELSE assessState
        /\ lease' = IF takeover THEN 0 ELSE lease
        /\ leaseExpired' = IF takeover THEN FALSE ELSE leaseExpired
        /\ activeReviewers14d' = IF activeReviewers14d < 3 THEN activeReviewers14d + 1 ELSE 3
  /\ UNCHANGED <<
       exists, automatic, leaseSeq,
       autoReplayVerified, autoDistinctModels, autoAllSupport, autoHadHumanVotesAtFinish
     >>

AuthorWithdraw ==
  /\ exists
  /\ status /= "declined"
  /\ DOMAIN votes = {}
  /\ exists' = FALSE
  /\ status' = "none"
  /\ assessState' = "none"
  /\ automatic' = FALSE
  /\ lease' = 0
  /\ leaseExpired' = FALSE
  /\ votes' = [r \in {} |-> 0]
  /\ voteNets' = {}
  /\ reproductions' = {}
  /\ autoReplayVerified' = FALSE
  /\ autoDistinctModels' = 0
  /\ autoAllSupport' = FALSE
  /\ autoHadHumanVotesAtFinish' = FALSE
  /\ UNCHANGED <<leaseSeq, activeReviewers14d>>

TerminalStutter ==
  /\ exists
  /\ (status = "declined"
      \/ ((assessState \notin {"queued", "running"} \/ (assessState = "running" /\ leaseExpired /\ leaseSeq = MaxLease))
          /\ (Score >= 2
              \/ (Reviewers \ {Author}) \subseteq DOMAIN votes
              \/ (Networks \ {AuthorNet}) \subseteq voteNets
              \/ (assessState = "running" /\ leaseExpired /\ leaseSeq = MaxLease))))
  /\ UNCHANGED vars

Next ==
  \/ \E useAi \in BOOLEAN, isAuto \in BOOLEAN : Submit(useAi, isAuto)
  \/ WorkerClaim
  \/ LeaseExpire
  \/ \E l \in 1..MaxLease, rok \in BOOLEAN, dm \in 1..Cardinality(Models), asup \in BOOLEAN :
       WorkerFinish(l, rok, dm, asup)
  \/ \E r \in Reviewers, n \in Networks, d \in {-1, 1}, rep \in BOOLEAN :
       HumanDecide(r, n, d, rep)
  \/ AuthorWithdraw
  \/ TerminalStutter

Spec == Init /\ [][Next]_vars

NoSelfReview ==
  /\ Author \notin DOMAIN votes
  /\ AuthorNet \notin voteNets
  /\ Author \notin reproductions

OneVotePerReviewerAndNetwork ==
  Cardinality(DOMAIN votes) = Cardinality(voteNets)

AutoPublishRequiresMultiModelAndReplay ==
  assessState = "auto" =>
    /\ exists
    /\ status = "published"
    /\ automatic
    /\ autoReplayVerified
    /\ autoDistinctModels >= 2
    /\ autoAllSupport
    /\ ~autoHadHumanVotesAtFinish

LeaseIntegrity ==
  /\ (assessState = "running") <=> (lease > 0)
  /\ (assessState /= "running") => ~leaseExpired

WithdrawnIsClean ==
  ~exists =>
    /\ status = "none"
    /\ assessState = "none"
    /\ lease = 0
    /\ DOMAIN votes = {}
    /\ voteNets = {}
    /\ reproductions = {}

DeclinedMatchesScore ==
  (status = "declined") <=> (exists /\ Score <= -2)

ReproductionsRequireSupportVote ==
  \A r \in reproductions : r \in DOMAIN votes /\ votes[r] = 1

ReviewLabelConsistency ==
  LET reproCount == Cardinality(reproductions)
      label ==
        IF status /= "published" THEN "none"
        ELSE IF reproCount >= 2 THEN "reproduced"
        ELSE IF Score >= 2 THEN "human"
        ELSE IF assessState = "auto" THEN "ai"
        ELSE "open"
  IN /\ (label = "reproduced") => (reproCount >= 2 /\ \A r \in reproductions : votes[r] = 1)
     /\ (label = "human") => (Score >= 2)
     /\ (label = "ai") => (assessState = "auto" /\ Score < 2 /\ autoDistinctModels >= 2 /\ autoReplayVerified)
     /\ (label = "none") => (status /= "published")

====
