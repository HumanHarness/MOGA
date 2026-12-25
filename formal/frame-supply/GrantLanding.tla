----------------------------- MODULE GrantLanding -----------------------------
(***************************************************************************)
(* When a grant of memory goes back after the textures it covered were     *)
(* let go (docs/decisions/frame-supply.md#video-memory). It stands for     *)
(* engine/src/memory/device/admission.rs (Grants::refresh, Landing) and    *)
(* the view that holds the word for its GPU                                *)
(* (studio/ext/moga-native/src/stage.rs).                                  *)
(*                                                                         *)
(* A texture let go is still in use until the GPU has finished with what   *)
(* was submitted before. A process that gives its grant back earlier has   *)
(* the same bytes lent twice. A refresh sees that bytes went, and asks to  *)
(* be told once the GPU is done; it does not guess from the time passed.   *)
(*                                                                         *)
(* A cache that is full lets textures go and keeps others as it plays, so  *)
(* the difference between two refreshes does not say how much went: every  *)
(* texture let go is counted (Ledger::textures_gone).                      *)
(*                                                                         *)
(*  Told   what went stays covered until the GPU says so (not: for one     *)
(*         refresh, however long the GPU takes)                            *)
(*  Counts what went is counted (not: the difference in what is held)      *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS Pool, MaxMoves, Told, Counts

VARIABLES
  kept,     \* textures the process holds
  before,   \* what it held at the last refresh
  went,     \* let go since the last refresh, still in use or not
  loose,    \* let go since the last refresh, still in use on the GPU
  late,     \* let go before the last refresh, still in use on the GPU
  counted,  \* let go before the last refresh, and still covered
  total,    \* what is granted
  target,   \* what the others leave it
  moves     \* how often target has moved or a full cache has let one go for another

vars == <<kept, before, went, loose, late, counted, total, target, moves>>

Max(a, b) == IF a > b THEN a ELSE b
Min(a, b) == IF a < b THEN a ELSE b
Less(a, b) == IF a > b THEN a - b ELSE 0
Most == Pool * (MaxMoves + 1)

TypeOK ==
  /\ kept \in 0..Pool /\ before \in 0..Pool /\ total \in 0..Pool /\ target \in 0..Pool
  /\ went \in 0..Most /\ loose \in 0..Most /\ late \in 0..Most /\ counted \in 0..Most
  /\ moves \in 0..MaxMoves

Init ==
  /\ kept = 0 /\ before = 0 /\ went = 0 /\ loose = 0 /\ late = 0 /\ counted = 0
  /\ total = Pool /\ target = Pool /\ moves = 0

Keep ==
  /\ kept < Min(total, target)
  /\ kept' = kept + 1
  /\ UNCHANGED <<before, went, loose, late, counted, total, target, moves>>

Gone == kept' = kept - 1 /\ loose' = loose + 1 /\ went' = went + 1

LetGo ==
  /\ kept > target /\ Gone
  /\ UNCHANGED <<before, late, counted, total, target, moves>>

\* A full cache lets one go to keep another.
Swap ==
  /\ kept > 0 /\ moves < MaxMoves /\ moves' = moves + 1 /\ Gone
  /\ UNCHANGED <<before, late, counted, total, target>>

\* The GPU has finished all that was submitted. What was asked of it before (`late`) is said to be done.
Finish ==
  /\ loose + late + counted > 0
  /\ loose' = 0 /\ late' = 0
  /\ counted' = IF Told THEN 0 ELSE counted
  /\ UNCHANGED <<kept, before, went, total, target, moves>>

Refresh ==
  /\ LET covers == (IF Told THEN counted ELSE 0) + (IF Counts THEN went ELSE Less(before, kept))
     IN /\ counted' = covers
        /\ total' = IF total > target THEN Max(target, Min(total, kept + covers)) ELSE target
  /\ late' = late + loose /\ loose' = 0 /\ went' = 0
  /\ before' = kept
  /\ UNCHANGED <<kept, target, moves>>

Move ==
  /\ moves < MaxMoves /\ moves' = moves + 1
  /\ \E t \in 0..Pool : target' = t
  /\ UNCHANGED <<kept, before, went, loose, late, counted, total>>

Next == Keep \/ LetGo \/ Swap \/ Finish \/ Refresh \/ Move

Spec == Init /\ [][Next]_vars /\ WF_vars(LetGo) /\ WF_vars(Finish) /\ WF_vars(Refresh)

\* What goes back is out of use: nobody else is lent bytes the GPU still reads.
OutOfUse == [][total' < total => kept + loose + late <= total']_vars

\* Once nothing moves, no more is granted than the others leave.
GivenBack == <>[](moves = MaxMoves => total <= target)
================================================================================
