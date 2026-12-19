------------------------------ MODULE PlayLedger ------------------------------
(***************************************************************************)
(* The memory ledger the preview plays from (engine/src/memory.rs), as its *)
(* video readers ask for frames ahead (engine/src/media/ahead.rs reserve,   *)
(* shed) and the frame cache keeps whole frames beside them                 *)
(* (engine/src/frame_cache.rs draw, give_way; docs/decisions/media.md#frame- *)
(* cache). Sizes are counted in frames of one size.                         *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. What the readers hold, frames asked for and frames the last draws  *)
(*     still hold, never goes past the budget, however readers start and   *)
(*     stop (AheadWithin).                                                 *)
(*  2. The cache never holds past its limit when it admits a frame, and    *)
(*     what it holds past the budget beside the readers it gives back      *)
(*     (CacheGivesWay, a liveness property).                                *)
(*  3. A reader playing always has its first frame (FirstHeld).            *)
(*                                                                         *)
(* Who acts:                                                               *)
(*  - readers starting (setting room aside for their first frame and the  *)
(*    frames draws hold, then asking for the first) and stopping (letting *)
(*    everything go);                                                      *)
(*  - a reader asking for one more frame ahead, which waits for room       *)
(*    beside every reader's aside, the cache's frames counted as room;     *)
(*  - a frame shown: let go by the reader, held by the last draws, which  *)
(*    let the oldest go once they hold Held;                               *)
(*  - the cache admitting a whole frame up to its limit, and giving way    *)
(*    down to it at each draw.                                             *)
(*                                                                         *)
(* Each switch turns one part of the design off:                          *)
(*   Aside      readers set room aside and frames past the first wait for *)
(*              room beside it (not: room_for alone, as before PR 2126)    *)
(*   GiveWay    the cache gives back down to its limit at each draw (not: *)
(*              only by evicting stale frames)                             *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Readers,   \* the readers playing at most
  Budget,    \* the ledger's budget
  Held,      \* frames the last draws hold beside the one shown (HELD_BY_DRAWS)
  More,      \* frames a reader asks for past its first at most
  Aside, GiveWay

Limit == Budget - 1          \* the cache's limit: HEADROOM short of the budget

VARIABLES
  playing,   \* the readers playing
  first,     \* whether a reader holds its first frame
  more,      \* frames a reader holds past its first
  draws,     \* frames the last draws hold of a reader's
  cache      \* frames the cache keeps
vars == <<playing, first, more, draws, cache>>

Sum(f) == LET S[s \in SUBSET Readers] ==
              IF s = {} THEN 0 ELSE LET r == CHOOSE x \in s : TRUE IN f[r] + S[s \ {r}]
          IN S[Readers]
Ahead == Sum(first) + Sum(more) + Sum(draws)
Used == Ahead + cache
AsideNow == IF Aside THEN (1 + Held) * Cardinality(playing) ELSE 0

Init ==
  /\ playing = {} /\ cache = 0
  /\ first = [r \in Readers |-> 0] /\ more = [r \in Readers |-> 0] /\ draws = [r \in Readers |-> 0]

\* a reader starts: sets room aside, then asks for its first frame, whatever else holds the budget
Start(r) ==
  /\ r \notin playing
  /\ playing' = playing \cup {r}
  /\ first' = [first EXCEPT ![r] = 1]
  /\ UNCHANGED <<more, draws, cache>>

Stop(r) ==
  /\ r \in playing
  /\ playing' = playing \ {r}
  /\ first' = [first EXCEPT ![r] = 0]
  /\ more' = [more EXCEPT ![r] = 0]
  /\ draws' = [draws EXCEPT ![r] = 0]
  /\ UNCHANGED cache

\* one more frame ahead: room beside every reader's aside, what the cache holds counted as room
Ask(r) ==
  /\ r \in playing /\ more[r] < More
  /\ Ahead + 1 + AsideNow <= Budget
  /\ more' = [more EXCEPT ![r] = @ + 1]
  /\ UNCHANGED <<playing, first, draws, cache>>

\* the frame shown: the reader's next frame becomes its first, the shown one goes to the draws
Show(r) ==
  /\ r \in playing /\ more[r] > 0
  /\ more' = [more EXCEPT ![r] = @ - 1]
  /\ draws' = [draws EXCEPT ![r] = IF @ < Held THEN @ + 1 ELSE @]
  /\ UNCHANGED <<playing, first, cache>>

Admit ==
  /\ Used + 1 <= Limit
  /\ cache' = cache + 1
  /\ UNCHANGED <<playing, first, more, draws>>

Evict ==
  /\ cache > 0
  /\ IF GiveWay THEN Used > Limit ELSE FALSE
  /\ cache' = cache - 1
  /\ UNCHANGED <<playing, first, more, draws>>

Next == \E r \in Readers : Start(r) \/ Stop(r) \/ Ask(r) \/ Show(r)
        \/ Admit \/ Evict
Spec == Init /\ [][Next]_vars /\ WF_vars(Evict)

TypeOK ==
  /\ playing \subseteq Readers /\ cache \in 0..Budget
  /\ first \in [Readers -> 0..1] /\ more \in [Readers -> 0..More] /\ draws \in [Readers -> 0..Held]

AheadWithin == Ahead <= Budget
FirstHeld == \A r \in playing : first[r] = 1
CacheGivesWay == (Used > Budget) ~> (Used <= Budget)
=============================================================================
