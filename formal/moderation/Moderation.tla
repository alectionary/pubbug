---- MODULE Moderation ----
EXTENDS Integers, FiniteSets, TLC

CONSTANTS Reviewers, Workers, Author, MaxLease

VARIABLES
  status,
  assessment,
  activeLease,
  leaseExpired,
  workerLease,
  votes,
  reproducers,
  nextLease,
  autoAfterVoteViolation,
  withdrewAfterVote,
  declinedMutated

vars == <<
  status,
  assessment,
  activeLease,
  leaseExpired,
  workerLease,
  votes,
  reproducers,
  nextLease,
  autoAfterVoteViolation,
  withdrewAfterVote,
  declinedMutated
>>

VotedReviewers == DOMAIN votes

SupportVoters == { r \in VotedReviewers : votes[r] = 1 }

DissentVoters == { r \in VotedReviewers : votes[r] = -1 }

Score == Cardinality(SupportVoters) - Cardinality(DissentVoters)

HasDissent == Cardinality(DissentVoters) > 0

ReviewLabel ==
  IF status /= "published" THEN "none"
  ELSE IF Score >= 2 /\ Cardinality(reproducers) >= 2 THEN "Independently reproduced by humans"
  ELSE IF Score >= 2 THEN "Human reviewed"
  ELSE IF assessment = "auto" THEN "AI reviewed"
  ELSE "Open · Unverified"

Init ==
  /\ status = "none"
  /\ assessment = "none"
  /\ activeLease = 0
  /\ leaseExpired = FALSE
  /\ workerLease = [w \in Workers |-> 0]
  /\ votes = [r \in {} |-> 0]
  /\ reproducers = {}
  /\ nextLease = 1
  /\ autoAfterVoteViolation = FALSE
  /\ withdrewAfterVote = FALSE
  /\ declinedMutated = FALSE

SubmitPlain ==
  /\ status = "none"
  /\ status' = "published"
  /\ assessment' = "none"
  /\ UNCHANGED <<
       activeLease, leaseExpired, workerLease, votes, reproducers,
       nextLease, autoAfterVoteViolation, withdrewAfterVote, declinedMutated
     >>

SubmitForAiReview ==
  /\ status = "none"
  /\ status' = "published"
  /\ assessment' = "queued"
  /\ UNCHANGED <<
       activeLease, leaseExpired, workerLease, votes, reproducers,
       nextLease, autoAfterVoteViolation, withdrewAfterVote, declinedMutated
     >>

WorkerClaim(w) ==
  /\ status = "published"
  /\ (assessment = "queued" \/ (assessment = "running" /\ leaseExpired))
  /\ nextLease <= MaxLease
  /\ assessment' = "running"
  /\ activeLease' = nextLease
  /\ leaseExpired' = FALSE
  /\ workerLease' = [workerLease EXCEPT ![w] = nextLease]
  /\ nextLease' = nextLease + 1
  /\ declinedMutated' = (declinedMutated \/ status = "declined")
  /\ UNCHANGED <<
       status, votes, reproducers,
       autoAfterVoteViolation, withdrewAfterVote
     >>

LeaseExpires ==
  /\ status = "published"
  /\ assessment = "running"
  /\ ~leaseExpired
  /\ leaseExpired' = TRUE
  /\ UNCHANGED <<
       status, assessment, activeLease, workerLease, votes, reproducers,
       nextLease, autoAfterVoteViolation, withdrewAfterVote, declinedMutated
     >>

WorkerFinishUnanimous(w) ==
  /\ status = "published"
  /\ assessment = "running"
  /\ activeLease > 0
  /\ workerLease[w] = activeLease
  /\ ~leaseExpired
  /\ LET hold == Cardinality(VotedReviewers) > 0
         nextState == IF hold THEN "human" ELSE "auto"
     IN /\ assessment' = nextState
        /\ activeLease' = 0
        /\ leaseExpired' = FALSE
        /\ workerLease' = [workerLease EXCEPT ![w] = 0]
        /\ autoAfterVoteViolation' =
             (autoAfterVoteViolation \/ (nextState = "auto" /\ Cardinality(VotedReviewers) > 0))
        /\ declinedMutated' = (declinedMutated \/ status = "declined")
        /\ UNCHANGED <<
             status, votes, reproducers, nextLease,
             withdrewAfterVote
           >>

WorkerFinishNeedsHuman(w) ==
  /\ status = "published"
  /\ assessment = "running"
  /\ activeLease > 0
  /\ workerLease[w] = activeLease
  /\ ~leaseExpired
  /\ assessment' = "human"
  /\ activeLease' = 0
  /\ leaseExpired' = FALSE
  /\ workerLease' = [workerLease EXCEPT ![w] = 0]
  /\ UNCHANGED <<
       status, votes, reproducers, nextLease,
       autoAfterVoteViolation, withdrewAfterVote, declinedMutated
     >>

ReviewerVote(r, dec, repro) ==
  /\ status = "published"
  /\ Score < 2
  /\ r \in Reviewers
  /\ r /= Author
  /\ r \notin VotedReviewers
  /\ dec \in {1, -1}
  /\ repro \in BOOLEAN
  /\ (dec = -1 => ~repro)
  /\ LET newVotes == (r :> dec) @@ votes
         newRepro == IF dec = 1 /\ repro THEN reproducers \union {r} ELSE reproducers
         newScore == Score + dec
         newStatus == IF newScore <= -2 THEN "declined" ELSE "published"
         newHasDissent == (dec = -1) \/ HasDissent
         newAssessment ==
           IF newStatus = "declined" /\ assessment \in {"queued", "running", "auto"}
           THEN "human"
           ELSE IF assessment = "auto" /\ (newHasDissent \/ newScore >= 2)
           THEN "human"
           ELSE assessment
         newLease == IF newAssessment /= assessment THEN 0 ELSE activeLease
         newExpired == IF newStatus = "declined" /\ assessment \in {"queued", "running"} THEN FALSE ELSE leaseExpired
     IN /\ votes' = newVotes
        /\ reproducers' = newRepro
        /\ status' = newStatus
        /\ assessment' = newAssessment
        /\ activeLease' = newLease
        /\ leaseExpired' = newExpired
        /\ declinedMutated' = (declinedMutated \/ status = "declined")
        /\ UNCHANGED <<
             workerLease, nextLease,
             autoAfterVoteViolation, withdrewAfterVote
           >>

AuthorWithdraw ==
  /\ status = "published"
  /\ Cardinality(VotedReviewers) = 0
  /\ status' = "withdrawn"
  /\ assessment' = "none"
  /\ activeLease' = 0
  /\ leaseExpired' = FALSE
  /\ withdrewAfterVote' = (withdrewAfterVote \/ Cardinality(VotedReviewers) > 0)
  /\ declinedMutated' = (declinedMutated \/ status = "declined")
  /\ UNCHANGED <<
       workerLease, votes, reproducers, nextLease,
       autoAfterVoteViolation
     >>

Done ==
  /\ (
       status \in {"declined", "withdrawn"}
       \/ (status = "published" /\ Score >= 2 /\ assessment \notin {"queued", "running"})
       \/ (status = "published" /\ VotedReviewers = Reviewers /\ assessment \notin {"queued", "running"})
       \/ (status = "published" /\ assessment = "running" /\ leaseExpired /\ nextLease > MaxLease)
       \/ (status = "published" /\ assessment = "queued" /\ nextLease > MaxLease)
     )
  /\ UNCHANGED vars

Next ==
  \/ SubmitPlain
  \/ SubmitForAiReview
  \/ \E w \in Workers : WorkerClaim(w)
  \/ LeaseExpires
  \/ \E w \in Workers : WorkerFinishUnanimous(w)
  \/ \E w \in Workers : WorkerFinishNeedsHuman(w)
  \/ \E r \in Reviewers, dec \in {1, -1}, repro \in BOOLEAN : ReviewerVote(r, dec, repro)
  \/ AuthorWithdraw
  \/ Done

Spec == Init /\ [][Next]_vars

Symmetry == Permutations(Reviewers) \union Permutations(Workers)

TypeOK ==
  /\ status \in {"none", "published", "declined", "withdrawn"}
  /\ assessment \in {"none", "queued", "running", "auto", "human"}
  /\ activeLease \in 0..MaxLease
  /\ leaseExpired \in BOOLEAN
  /\ nextLease \in 1..(MaxLease + 1)
  /\ reproducers \subseteq SupportVoters

NoSelfOrDuplicateVote ==
  /\ Author \notin VotedReviewers
  /\ reproducers \subseteq SupportVoters

NoAutoPublishAfterHumanVote ==
  ~autoAfterVoteViolation

NoWithdrawalAfterHumanVote ==
  ~withdrewAfterVote

TerminalDecline ==
  ~declinedMutated

HumanDissentClearsAiLabel ==
  (status = "published" /\ HasDissent) => (ReviewLabel /= "AI reviewed")

ReproducedLabelRequiresApproval ==
  (ReviewLabel = "Independently reproduced by humans") => (Score >= 2)

====
