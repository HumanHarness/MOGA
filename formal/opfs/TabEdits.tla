------------------------------ MODULE TabEdits ------------------------------
(***************************************************************************)
(* #2046: two tabs of one browser change the same values while browser     *)
(* storage may refuse writes (web/src/store.ts mirrorPaths, tabs.ts merge, *)
(* edit-times.ts). A value is the time of the edit that made it. A tab     *)
(* stores a whole file of values under the lock, on top of what the other  *)
(* tab stored, and tells it. A refused write is tried again any time later.*)
(*                                                                         *)
(* Newest: once both tabs have stored and heard everything, each value is  *)
(* the newest edit of it.                                                  *)
(*                                                                         *)
(* Times: "value": each change has its own time (the code). "file": one    *)
(* time for all of a tab's changes. "none": the later write wins (before). *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS Times, Edits

Tab == {1, 2}
Val == {"x", "y"}
Other(t) == 3 - t
Max(S) == CHOOSE m \in S : \A n \in S : n <= m

VARIABLES mem, base, file, news, clock, newest
vars == <<mem, base, file, news, clock, newest>>
Zero == [v \in Val |-> 0]

Init == /\ mem = [t \in Tab |-> Zero] /\ base = [t \in Tab |-> Zero] /\ file = Zero
        /\ news = [t \in Tab |-> FALSE] /\ clock = 0 /\ newest = Zero

Edit(t, v) == /\ clock < Edits
              /\ clock' = clock + 1
              /\ mem' = [mem EXCEPT ![t][v] = clock + 1]
              /\ newest' = [newest EXCEPT ![v] = clock + 1]
              /\ UNCHANGED <<base, file, news>>

Mine(t) == {v \in Val : mem[t][v] # base[t][v]}
Theirs(t) == {v \in Val : file[v] # base[t][v]}
\* A tab's changes on top of the file's, but for those the other tab made later.
Wins(t, v) ==
  \/ v \notin Theirs(t)
  \/ Times = "none"
  \/ Times = "value" /\ mem[t][v] >= file[v]
  \/ Times = "file" /\ Max({mem[t][w] : w \in Mine(t)}) >= Max({file[w] : w \in Theirs(t)})
Merged(t) == [v \in Val |-> IF v \in Mine(t) /\ Wins(t, v) THEN mem[t][v] ELSE file[v]]

\* The mirror. One that storage refuses is a step not taken: it may come at any time.
Store(t) == /\ Mine(t) # {}
            /\ file' = Merged(t)
            /\ mem' = [mem EXCEPT ![t] = Merged(t)]
            /\ base' = [base EXCEPT ![t] = Merged(t)]
            /\ news' = [news EXCEPT ![Other(t)] = TRUE]
            /\ UNCHANGED <<clock, newest>>

Hear(t) == /\ news[t]
           /\ news' = [news EXCEPT ![t] = FALSE]
           /\ mem' = [mem EXCEPT ![t] = Merged(t)] /\ base' = [base EXCEPT ![t] = file]
           /\ UNCHANGED <<file, clock, newest>>

Next == \E t \in Tab : Store(t) \/ Hear(t) \/ \E v \in Val : Edit(t, v)
Spec == Init /\ [][Next]_vars

Quiet == \A t \in Tab : Mine(t) = {} /\ ~news[t]
Newest == Quiet => file = newest /\ \A t \in Tab : mem[t] = newest
=============================================================================
