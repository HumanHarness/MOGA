------------------------------ MODULE TabNews ------------------------------
(***************************************************************************)
(* #3068: what two open tabs tell each other of a project (web/src/tabs.ts, *)
(* store.ts hear and intoMemory). A tab that takes the other's file does so *)
(* under the project's lock, and letting that go stamps history/written     *)
(* here, as any write does (ops/history.ts exclusiveDir); the next mirror   *)
(* stores the stamp and tells it.                                           *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS TakesStamp, \* TRUE: a stamp told is taken as any file (the code before)
          Edits

Tab == {1, 2}
Other(t) == 3 - t

\* file: the edit each tab has. toMirror: what a tab wrote and has not stored. news: what it was told and has not heard.
VARIABLES file, toMirror, news, edits
vars == <<file, toMirror, news, edits>>
Kinds == {"file", "stamp"}

Init == /\ file = [t \in Tab |-> 0] /\ edits = 0
        /\ toMirror = [t \in Tab |-> {}] /\ news = [t \in Tab |-> {}]

Edit(t) == /\ edits < Edits
           /\ edits' = edits + 1
           /\ file' = [file EXCEPT ![t] = edits + 1]
           /\ toMirror' = [toMirror EXCEPT ![t] = Kinds]
           /\ UNCHANGED news

Mirror(t) == /\ toMirror[t] # {}
             /\ news' = [news EXCEPT ![Other(t)] = @ \cup toMirror[t]]
             /\ toMirror' = [toMirror EXCEPT ![t] = {}]
             /\ UNCHANGED <<file, edits>>

\* The newer edit stays (TabEdits.tla has the merge).
Hear(t) == LET taken == news[t] \cap (IF TakesStamp THEN Kinds ELSE {"file"}) IN
           /\ news[t] # {}
           /\ news' = [news EXCEPT ![t] = {}]
           /\ IF "file" \in taken /\ file[Other(t)] > file[t]
                 THEN file' = [file EXCEPT ![t] = file[Other(t)]] ELSE UNCHANGED file
           /\ IF taken # {} THEN toMirror' = [toMirror EXCEPT ![t] = @ \cup {"stamp"}] ELSE UNCHANGED toMirror
           /\ UNCHANGED edits

Next == \E t \in Tab : Edit(t) \/ Mirror(t) \/ Hear(t)
Spec == Init /\ [][Next]_vars /\ \A t \in Tab : WF_vars(Mirror(t)) /\ WF_vars(Hear(t))

(* Both tabs end with the last edit, and with nothing more to say. *)
Quiet == <>[](\A t \in Tab : toMirror[t] = {} /\ news[t] = {})
Same == <>[](file[1] = edits /\ file[2] = edits)
=============================================================================
