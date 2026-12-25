---- MODULE PubBugIdeas ----
EXTENDS Integers, FiniteSets, TLC

CONSTANTS
  Titles,
  Voters,
  Statuses,
  MaxIdeas,
  MaxComments,
  MaxClock

VARIABLES
  scientificEntriesCount,
  nextIdeaId,
  nextCommentId,
  clock,
  ideas,
  ideaVotes,
  comments,
  commentVotes

vars == <<
  scientificEntriesCount,
  nextIdeaId,
  nextCommentId,
  clock,
  ideas,
  ideaVotes,
  comments,
  commentVotes
>>

RECURSIVE SumMap(_, _)
SumMap(M, S) ==
  IF S = {} THEN 0
  ELSE LET k == CHOOSE x \in S : TRUE
       IN M[k] + SumMap(M, S \ {k})

IdeaVoterSet(i) == { p \in DOMAIN ideaVotes : p[1] = i }
IdeaScore(i) == SumMap(ideaVotes, IdeaVoterSet(i))
IdeaUps(i) == Cardinality({ p \in IdeaVoterSet(i) : ideaVotes[p] = 1 })
IdeaDowns(i) == Cardinality({ p \in IdeaVoterSet(i) : ideaVotes[p] = -1 })

CommentVoterSet(c) == { p \in DOMAIN commentVotes : p[1] = c }
CommentScore(c) == SumMap(commentVotes, CommentVoterSet(c))

TypeOK ==
  /\ scientificEntriesCount = 0
  /\ nextIdeaId \in 1..(MaxIdeas + 1)
  /\ nextCommentId \in 1..(MaxComments + 1)
  /\ clock \in Nat
  /\ DOMAIN ideas \subseteq 1..MaxIdeas
  /\ \A i \in DOMAIN ideas :
       /\ ideas[i].title \in Titles
       /\ ideas[i].status \in Statuses
       /\ ideas[i].createdAt \in Nat
       /\ ideas[i].updatedAt \in Nat
  /\ \A p \in DOMAIN ideaVotes :
       /\ p[1] \in DOMAIN ideas
       /\ p[2] \in Voters
       /\ ideaVotes[p] \in {-1, 1}
  /\ DOMAIN comments \subseteq 1..MaxComments
  /\ \A c \in DOMAIN comments :
       /\ comments[c].ideaId \in DOMAIN ideas
       /\ comments[c].parentId \in (0..MaxComments)
  /\ \A p \in DOMAIN commentVotes :
       /\ p[1] \in DOMAIN comments
       /\ p[2] \in Voters
       /\ commentVotes[p] \in {-1, 1}

Init ==
  /\ scientificEntriesCount = 0
  /\ nextIdeaId = 1
  /\ nextCommentId = 1
  /\ clock = 0
  /\ ideas = [i \in {} |-> [title |-> "", status |-> "open", createdAt |-> 0, updatedAt |-> 0]]
  /\ ideaVotes = [p \in {} |-> 0]
  /\ comments = [c \in {} |-> [ideaId |-> 0, parentId |-> 0]]
  /\ commentVotes = [p \in {} |-> 0]

CreateIdea(t, v) ==
  /\ nextIdeaId <= MaxIdeas
  /\ clock < MaxClock
  /\ t \in Titles
  /\ v \in Voters
  /\ ~\E i \in DOMAIN ideas : ideas[i].title = t
  /\ LET id == nextIdeaId
         now == clock + 1
     IN /\ ideas' = ideas @@ (id :> [title |-> t, status |-> "open", createdAt |-> now, updatedAt |-> now])
        /\ ideaVotes' = ideaVotes @@ (<<id, v>> :> 1)
        /\ nextIdeaId' = id + 1
        /\ clock' = now
  /\ UNCHANGED <<scientificEntriesCount, nextCommentId, comments, commentVotes>>

VoteIdea(i, v, val) ==
  /\ i \in DOMAIN ideas
  /\ v \in Voters
  /\ val \in {-1, 0, 1}
  /\ IF val = 0 THEN
       ideaVotes' = [p \in (DOMAIN ideaVotes \ {<<i, v>>}) |-> ideaVotes[p]]
     ELSE
       ideaVotes' = [p \in (DOMAIN ideaVotes \cup {<<i, v>>}) |-> IF p = <<i, v>> THEN val ELSE ideaVotes[p]]
  /\ UNCHANGED <<scientificEntriesCount, nextIdeaId, nextCommentId, clock, ideas, comments, commentVotes>>

CommentIdea(i, parent, v) ==
  /\ nextCommentId <= MaxComments
  /\ clock < MaxClock
  /\ i \in DOMAIN ideas
  /\ v \in Voters
  /\ (parent = 0 \/ (parent \in DOMAIN comments /\ comments[parent].ideaId = i))
  /\ LET cid == nextCommentId
         now == clock + 1
     IN /\ comments' = comments @@ (cid :> [ideaId |-> i, parentId |-> parent])
        /\ commentVotes' = commentVotes @@ (<<cid, v>> :> 1)
        /\ ideas' = [ideas EXCEPT ![i].updatedAt = now]
        /\ nextCommentId' = cid + 1
        /\ clock' = now
  /\ UNCHANGED <<scientificEntriesCount, nextIdeaId, ideaVotes>>

VoteComment(c, v, val) ==
  /\ c \in DOMAIN comments
  /\ v \in Voters
  /\ val \in {-1, 0, 1}
  /\ IF val = 0 THEN
       commentVotes' = [p \in (DOMAIN commentVotes \ {<<c, v>>}) |-> commentVotes[p]]
     ELSE
       commentVotes' = [p \in (DOMAIN commentVotes \cup {<<c, v>>}) |-> IF p = <<c, v>> THEN val ELSE commentVotes[p]]
  /\ UNCHANGED <<scientificEntriesCount, nextIdeaId, nextCommentId, clock, ideas, ideaVotes, comments>>

AdminSetStatus(i, st, isAdmin) ==
  /\ isAdmin = TRUE
  /\ clock < MaxClock
  /\ i \in DOMAIN ideas
  /\ st \in Statuses
  /\ ideas[i].status /= st
  /\ LET now == clock + 1
     IN /\ ideas' = [ideas EXCEPT ![i].status = st, ![i].updatedAt = now]
        /\ clock' = now
  /\ UNCHANGED <<scientificEntriesCount, nextIdeaId, nextCommentId, ideaVotes, comments, commentVotes>>

TerminalStutter ==
  /\ (clock >= MaxClock \/ nextIdeaId > MaxIdeas)
  /\ UNCHANGED vars

Next ==
  \/ \E t \in Titles, v \in Voters : CreateIdea(t, v)
  \/ \E i \in DOMAIN ideas, v \in Voters, val \in {-1, 0, 1} : VoteIdea(i, v, val)
  \/ \E i \in DOMAIN ideas, p \in (DOMAIN comments \cup {0}), v \in Voters : CommentIdea(i, p, v)
  \/ \E c \in DOMAIN comments, v \in Voters, val \in {-1, 0, 1} : VoteComment(c, v, val)
  \/ \E i \in DOMAIN ideas, st \in Statuses, adm \in BOOLEAN : AdminSetStatus(i, st, adm)
  \/ TerminalStutter

Spec == Init /\ [][Next]_vars

ContextIsolation ==
  scientificEntriesCount = 0

UniqueTitleFingerprints ==
  \A i, j \in DOMAIN ideas : ideas[i].title = ideas[j].title => i = j

ScoreMatchesVoteSum ==
  \A i \in DOMAIN ideas :
    /\ IdeaScore(i) = IdeaUps(i) - IdeaDowns(i)
    /\ IdeaUps(i) + IdeaDowns(i) = Cardinality(IdeaVoterSet(i))
    /\ IdeaScore(i) <= Cardinality(Voters)
    /\ IdeaScore(i) >= -Cardinality(Voters)

CommentScoreBounded ==
  \A c \in DOMAIN comments :
    /\ CommentScore(c) <= Cardinality(Voters)
    /\ CommentScore(c) >= -Cardinality(Voters)

CommentParentSameIdeaAndAcyclic ==
  \A c \in DOMAIN comments :
    comments[c].parentId /= 0 =>
      /\ comments[c].parentId \in DOMAIN comments
      /\ comments[comments[c].parentId].ideaId = comments[c].ideaId
      /\ comments[c].parentId < c

UpdatedAtMonotonic ==
  \A i \in DOMAIN ideas : ideas[i].updatedAt >= ideas[i].createdAt

====
