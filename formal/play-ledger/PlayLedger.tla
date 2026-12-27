------------------------------ MODULE PlayLedger ------------------------------
(***************************************************************************)
(* The memory ledger the preview plays from (engine/src/memory.rs), as its *)
(* video readers ask for frames ahead (engine/src/media/ahead.rs reserve,   *)
(* shed) and the frame cache keeps whole frames beside them                 *)
(* (engine/src/frame_cache.rs draw, give_way; docs/decisions/media.md#frame- *)
(* cache). Sizes are counted in frames of one size.                         *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. A reader playing holds no more frames than it set room aside for:  *)
(*     the frame it waits on, the one shown and the draws' (OnScreenWithin).*)
(*  2. A frame asked for ahead leaves room for every reader's aside       *)
(*     (AskWithin): what goes past the budget is only frames a reader     *)
(*     waits on or a coming cut's, no more of those than its aside,       *)
(*     which it asks for whatever the budget holds, so a reader           *)
(*     starting into a full ledger takes it past by at most its aside,    *)
(*     until the readers before it show what they asked for ahead.        *)
(*  3. A reader playing always has a frame to wait on (FirstHeld).         *)
(*  4. What the cache holds past its limit it gives back (CacheGivesWay,  *)
(*     a liveness property).                                               *)
(*                                                                         *)
(* Who acts:                                                               *)
(*  - readers starting (setting room aside for their first frame and the  *)
(*    frames draws hold, then asking for the first) and stopping (letting *)
(*    everything go);                                                      *)
(*  - a reader asking for one more frame ahead, which waits for room       *)
(*    beside every reader's aside, the cache's frames counted as room;     *)
(*  - a reader that has shown nothing yet (a coming cut's) asking for the  *)
(*    cut's frames, whatever else holds the budget, as many as its aside;  *)
(*  - a frame shown: the reader's next frame becomes the one it waits on, *)
(*    the one it showed before goes to the last draws, which let the       *)
(*    oldest go once they hold Held: a reader playing holds the frame it   *)
(*    waits on, the one shown and Held more;                               *)
(*  - the cache admitting a whole frame up to its limit, and giving way    *)
(*    down to it at each draw.                                             *)
(*                                                                         *)
(* Each switch turns one part of the design off:                          *)
(*   Aside      readers set room aside and frames past the first wait for *)
(*              room beside it (not: room_for alone, as before PR 2126)    *)
(*   Shown      the aside counts the frame shown beside the one waited on  *)
(*              and the draws' (not: the one waited on and the draws'      *)
(*              alone, as in PR 2126 until 2026-12-19)                     *)
(*   GiveWay    the cache gives back down to its limit at each draw (not: *)
(*              only by evicting stale frames)                             *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Readers,   \* the readers playing at most
  Budget,    \* the ledger's budget
  Held,      \* frames the last draws hold beside the one shown (HELD_BY_DRAWS)
  More,      \* frames a reader asks for past its first at most
  Aside, Shown, GiveWay

Limit == Budget - 1          \* the cache's limit: HEADROOM short of the budget

VARIABLES
  playing,   \* the readers playing
  first,     \* whether a reader holds the frame it waits on
  shown,     \* whether a reader holds the frame it shows
  more,      \* frames a reader holds past its first
  draws,     \* frames the last draws hold of a reader's
  cache      \* frames the cache keeps
vars == <<playing, first, shown, more, draws, cache>>

Sum(f) == LET S[s \in SUBSET Readers] ==
              IF s = {} THEN 0 ELSE LET r == CHOOSE x \in s : TRUE IN f[r] + S[s \ {r}]
          IN S[Readers]
Ahead == Sum(first) + Sum(shown) + Sum(more) + Sum(draws)
Used == Ahead + cache
\* the frames a reader playing sets room aside for: the one it waits on, the one shown (with Shown) and the draws'
Quota == (IF Shown THEN 2 ELSE 1) + Held
AsideNow == IF Aside THEN Quota * Cardinality(playing) ELSE 0

Init ==
  /\ playing = {} /\ cache = 0
  /\ first = [r \in Readers |-> 0] /\ shown = [r \in Readers |-> 0] /\ more = [r \in Readers |-> 0] /\ draws = [r \in Readers |-> 0]

\* a reader starts: sets room aside, then asks for its first frame, whatever else holds the budget
Start(r) ==
  /\ r \notin playing
  /\ playing' = playing \cup {r}
  /\ first' = [first EXCEPT ![r] = 1]
  /\ UNCHANGED <<shown, more, draws, cache>>

Stop(r) ==
  /\ r \in playing
  /\ playing' = playing \ {r}
  /\ first' = [first EXCEPT ![r] = 0]
  /\ shown' = [shown EXCEPT ![r] = 0]
  /\ more' = [more EXCEPT ![r] = 0]
  /\ draws' = [draws EXCEPT ![r] = 0]
  /\ UNCHANGED cache

\* one more frame ahead: room beside every reader's aside, what the cache holds counted as room
Ask(r) ==
  /\ r \in playing /\ more[r] < More
  /\ Ahead + 1 + AsideNow <= Budget
  /\ more' = [more EXCEPT ![r] = @ + 1]
  /\ UNCHANGED <<playing, first, shown, draws, cache>>

\* a coming cut's frames are read before it, in the reader's own aside: nothing of it is shown or drawn yet
\* (ahead.rs ask, OWN)
Cut(r) ==
  /\ r \in playing /\ shown[r] = 0 /\ more[r] < More
  /\ first[r] + more[r] < Quota
  /\ more' = [more EXCEPT ![r] = @ + 1]
  /\ UNCHANGED <<playing, first, shown, draws, cache>>

\* the frame waited on is shown, the one shown before goes to the draws (which let their oldest go), and the reader
\* waits on its next frame: one asked for ahead, else one asked for now in the room it set aside, whatever else holds
\* the budget (ahead.rs ask: the next frame it shows is always asked for)
Show(r) ==
  /\ r \in playing /\ first[r] = 1
  /\ shown' = [shown EXCEPT ![r] = 1]
  /\ draws' = [draws EXCEPT ![r] = IF shown[r] = 1 /\ @ < Held THEN @ + 1 ELSE @]
  /\ more' = [more EXCEPT ![r] = IF @ > 0 THEN @ - 1 ELSE 0]
  /\ UNCHANGED <<playing, first, cache>>

Admit ==
  /\ Used + 1 <= Limit
  /\ cache' = cache + 1
  /\ UNCHANGED <<playing, first, shown, more, draws>>

Evict ==
  /\ cache > 0
  /\ IF GiveWay THEN Used > Limit ELSE FALSE
  /\ cache' = cache - 1
  /\ UNCHANGED <<playing, first, shown, more, draws>>

Next == \E r \in Readers : Start(r) \/ Stop(r) \/ Ask(r) \/ Cut(r) \/ Show(r)
        \/ Admit \/ Evict
Spec == Init /\ [][Next]_vars /\ WF_vars(Evict)

TypeOK ==
  /\ playing \subseteq Readers /\ cache \in 0..Budget
  /\ first \in [Readers -> 0..1] /\ shown \in [Readers -> 0..1] /\ more \in [Readers -> 0..More] /\ draws \in [Readers -> 0..Held]

OnScreenWithin == \A r \in Readers : first[r] + shown[r] + draws[r] <= Quota
AskWithin == [][\A r \in Readers : Ask(r) /\ ~Cut(r) => Ahead' + (2 + Held) * Cardinality(playing) <= Budget]_vars
FirstHeld == \A r \in playing : first[r] = 1
CacheGivesWay == (Used > Limit /\ cache > 0) ~> (Used <= Limit \/ cache = 0)
=============================================================================
