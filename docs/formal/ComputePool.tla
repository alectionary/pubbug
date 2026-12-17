---------------------------- MODULE ComputePool ----------------------------
EXTENDS Integers, FiniteSets

CONSTANTS
  Workers,
  Shards,
  Digests,
  MaxEpoch,
  MaxAttempts,
  MaxInFlight,
  RequiredQuorum

VARIABLES
  nodeState,
  shardState,
  shardEpoch,
  leaseOwner,
  workerEpoch,
  submissions,
  attempts,
  publishedCases

vars == <<
  nodeState,
  shardState,
  shardEpoch,
  leaseOwner,
  workerEpoch,
  submissions,
  attempts,
  publishedCases
>>

NodeStates == {"registered", "online", "draining", "offline", "revoked"}
ShardStates == {
  "pending",
  "leased",
  "awaiting_verification",
  "verified",
  "disputed",
  "exhausted",
  "cancelled"
}
TerminalShardStates == {"verified", "exhausted", "cancelled"}
NoOwner == "NONE"

InFlightCount(w) ==
  Cardinality({s \in Shards : shardState[s] = "leased" /\ leaseOwner[s] = w})

SubmittersOf(s) ==
  {r[1] : r \in submissions[s]}

MatchingWorkers(s, d) ==
  {r[1] : r \in {x \in submissions[s] : x[2] = d}}

HasQuorum(s, d) ==
  Cardinality(MatchingWorkers(s, d)) >= RequiredQuorum

DistinctDigests(s) ==
  {r[2] : r \in submissions[s]}

ReleaseWorkerLeases(w) ==
  /\ shardState' = [s \in Shards |->
       IF shardState[s] = "leased" /\ leaseOwner[s] = w
       THEN IF submissions[s] = {} THEN "pending"
            ELSE IF Cardinality(DistinctDigests(s)) > 1 THEN "disputed"
            ELSE "awaiting_verification"
       ELSE shardState[s]]
  /\ leaseOwner' = [s \in Shards |->
       IF shardState[s] = "leased" /\ leaseOwner[s] = w
       THEN NoOwner
       ELSE leaseOwner[s]]
  /\ shardEpoch' = [s \in Shards |->
       IF shardState[s] = "leased" /\ leaseOwner[s] = w /\ shardEpoch[s] < MaxEpoch
       THEN shardEpoch[s] + 1
       ELSE shardEpoch[s]]

Init ==
  /\ nodeState = [w \in Workers |-> "registered"]
  /\ shardState = [s \in Shards |-> "pending"]
  /\ shardEpoch = [s \in Shards |-> 0]
  /\ leaseOwner = [s \in Shards |-> NoOwner]
  /\ workerEpoch = [w \in Workers |-> [s \in Shards |-> 0]]
  /\ submissions = [s \in Shards |-> {}]
  /\ attempts = [s \in Shards |-> 0]
  /\ publishedCases = 0

NodeConnect(w) ==
  /\ nodeState[w] \in {"registered", "offline", "draining"}
  /\ nodeState' = [nodeState EXCEPT ![w] = "online"]
  /\ UNCHANGED <<shardState, shardEpoch, leaseOwner, workerEpoch, submissions, attempts, publishedCases>>

NodeDrain(w) ==
  /\ nodeState[w] = "online"
  /\ nodeState' = [nodeState EXCEPT ![w] = "draining"]
  /\ UNCHANGED <<shardState, shardEpoch, leaseOwner, workerEpoch, submissions, attempts, publishedCases>>

NodeGoOffline(w) ==
  /\ nodeState[w] \in {"online", "draining"}
  /\ nodeState' = [nodeState EXCEPT ![w] = "offline"]
  /\ ReleaseWorkerLeases(w)
  /\ UNCHANGED <<workerEpoch, submissions, attempts, publishedCases>>

NodeRevoke(w) ==
  /\ nodeState[w] # "revoked"
  /\ nodeState' = [nodeState EXCEPT ![w] = "revoked"]
  /\ ReleaseWorkerLeases(w)
  /\ UNCHANGED <<workerEpoch, submissions, attempts, publishedCases>>

ClaimShard(w, s) ==
  /\ nodeState[w] = "online"
  /\ InFlightCount(w) < MaxInFlight
  /\ shardState[s] \in {"pending", "awaiting_verification", "disputed"}
  /\ w \notin SubmittersOf(s)
  /\ attempts[s] < MaxAttempts
  /\ shardEpoch[s] < MaxEpoch
  /\ shardState' = [shardState EXCEPT ![s] = "leased"]
  /\ leaseOwner' = [leaseOwner EXCEPT ![s] = w]
  /\ shardEpoch' = [shardEpoch EXCEPT ![s] = @ + 1]
  /\ workerEpoch' = [workerEpoch EXCEPT ![w][s] = shardEpoch[s] + 1]
  /\ UNCHANGED <<nodeState, submissions, attempts, publishedCases>>

SubmitSuccess(w, s, d) ==
  /\ nodeState[w] \in {"online", "draining"}
  /\ shardState[s] = "leased"
  /\ leaseOwner[s] = w
  /\ workerEpoch[w][s] = shardEpoch[s]
  /\ w \notin SubmittersOf(s)
  /\ LET nextSubs == submissions[s] \cup {<<w, d>>}
         nextAttempts == attempts[s] + 1
         matchCount == Cardinality({r[1] : r \in {x \in nextSubs : x[2] = d}})
         digestSet == {r[2] : r \in nextSubs}
         nextState ==
           IF matchCount >= RequiredQuorum THEN "verified"
           ELSE IF nextAttempts >= MaxAttempts THEN "exhausted"
           ELSE IF Cardinality(digestSet) > 1 THEN "disputed"
           ELSE "awaiting_verification"
     IN
       /\ submissions' = [submissions EXCEPT ![s] = nextSubs]
       /\ attempts' = [attempts EXCEPT ![s] = nextAttempts]
       /\ shardState' = [shardState EXCEPT ![s] = nextState]
       /\ leaseOwner' = [leaseOwner EXCEPT ![s] = NoOwner]
       /\ UNCHANGED <<nodeState, shardEpoch, workerEpoch, publishedCases>>

SubmitFailure(w, s) ==
  /\ nodeState[w] \in {"online", "draining"}
  /\ shardState[s] = "leased"
  /\ leaseOwner[s] = w
  /\ workerEpoch[w][s] = shardEpoch[s]
  /\ LET nextAttempts == attempts[s] + 1
         fallbackState ==
           IF nextAttempts >= MaxAttempts THEN "exhausted"
           ELSE IF submissions[s] = {} THEN "pending"
           ELSE IF Cardinality(DistinctDigests(s)) > 1 THEN "disputed"
           ELSE "awaiting_verification"
     IN
       /\ attempts' = [attempts EXCEPT ![s] = nextAttempts]
       /\ shardState' = [shardState EXCEPT ![s] = fallbackState]
       /\ leaseOwner' = [leaseOwner EXCEPT ![s] = NoOwner]
       /\ UNCHANGED <<nodeState, shardEpoch, workerEpoch, submissions, publishedCases>>

LeaseTimeout(s) ==
  /\ shardState[s] = "leased"
  /\ shardEpoch[s] < MaxEpoch
  /\ LET nextAttempts == attempts[s] + 1
         fallbackState ==
           IF nextAttempts >= MaxAttempts THEN "exhausted"
           ELSE IF submissions[s] = {} THEN "pending"
           ELSE IF Cardinality(DistinctDigests(s)) > 1 THEN "disputed"
           ELSE "awaiting_verification"
     IN
       /\ attempts' = [attempts EXCEPT ![s] = nextAttempts]
       /\ shardState' = [shardState EXCEPT ![s] = fallbackState]
       /\ leaseOwner' = [leaseOwner EXCEPT ![s] = NoOwner]
       /\ shardEpoch' = [shardEpoch EXCEPT ![s] = @ + 1]
       /\ UNCHANGED <<nodeState, workerEpoch, submissions, publishedCases>>

StaleWorkerRejected(w, s) ==
  /\ workerEpoch[w][s] > 0
  /\ (workerEpoch[w][s] < shardEpoch[s] \/ leaseOwner[s] # w \/ nodeState[w] = "revoked")
  /\ UNCHANGED vars

CancelShard(s) ==
  /\ shardState[s] \notin TerminalShardStates
  /\ shardState' = [shardState EXCEPT ![s] = "cancelled"]
  /\ leaseOwner' = [leaseOwner EXCEPT ![s] = NoOwner]
  /\ UNCHANGED <<nodeState, shardEpoch, workerEpoch, submissions, attempts, publishedCases>>

Next ==
  \/ \E w \in Workers :
       NodeConnect(w) \/ NodeDrain(w) \/ NodeGoOffline(w) \/ NodeRevoke(w)
  \/ \E w \in Workers, s \in Shards :
       ClaimShard(w, s) \/ SubmitFailure(w, s) \/ StaleWorkerRejected(w, s)
  \/ \E w \in Workers, s \in Shards, d \in Digests :
       SubmitSuccess(w, s, d)
  \/ \E s \in Shards :
       LeaseTimeout(s) \/ CancelShard(s)

Spec == Init /\ [][Next]_vars

TypeOK ==
  /\ nodeState \in [Workers -> NodeStates]
  /\ shardState \in [Shards -> ShardStates]
  /\ shardEpoch \in [Shards -> 0..MaxEpoch]
  /\ leaseOwner \in [Shards -> Workers \cup {NoOwner}]
  /\ workerEpoch \in [Workers -> [Shards -> 0..MaxEpoch]]
  /\ \A s \in Shards : submissions[s] \subseteq (Workers \X Digests)
  /\ attempts \in [Shards -> 0..MaxAttempts]
  /\ publishedCases = 0

SingleActiveOwnerPerShard ==
  \A s \in Shards :
    /\ (shardState[s] = "leased") => (leaseOwner[s] \in Workers)
    /\ (shardState[s] # "leased") => (leaseOwner[s] = NoOwner)

ActiveOwnerIsEligible ==
  \A s \in Shards :
    (shardState[s] = "leased") =>
      (nodeState[leaseOwner[s]] \in {"online", "draining"} /\ workerEpoch[leaseOwner[s]][s] = shardEpoch[s])

RevokedOrOfflineHoldsNoLease ==
  \A w \in Workers :
    (nodeState[w] \in {"offline", "revoked"}) => (InFlightCount(w) = 0)

CapacityBound ==
  \A w \in Workers : InFlightCount(w) <= MaxInFlight

DistinctWorkerQuorum ==
  \A s \in Shards :
    (shardState[s] = "verified") =>
      (\E d \in Digests : HasQuorum(s, d))

NoDuplicateWorkerSubmission ==
  \A s \in Shards :
    Cardinality(SubmittersOf(s)) = Cardinality(submissions[s])

NoCrossContextWrite ==
  publishedCases = 0

Safety ==
  /\ TypeOK
  /\ SingleActiveOwnerPerShard
  /\ ActiveOwnerIsEligible
  /\ RevokedOrOfflineHoldsNoLease
  /\ CapacityBound
  /\ DistinctWorkerQuorum
  /\ NoDuplicateWorkerSubmission
  /\ NoCrossContextWrite

=============================================================================
