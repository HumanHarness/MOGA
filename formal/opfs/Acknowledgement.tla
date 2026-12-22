--------------------------- MODULE Acknowledgement ---------------------------
EXTENDS Naturals
CONSTANTS Wait, Propagate
\* web/src/moga.ts outerRun after unlock, web/src/store.ts mirror and
\* web/src/worker-write.ts. Two edits, each touching a composition and history.
VARIABLES edit, locked, disk, dirty, flight, answers, confirmed
vars == <<edit, locked, disk, dirty, flight, answers, confirmed>>
Files == {"tsx", "history"}
Init == /\ edit = 0 /\ locked = FALSE /\ disk = [f \in Files |-> 0]
        /\ dirty = {} /\ flight = 0 /\ answers = {} /\ confirmed = {}
Apply == /\ ~locked /\ edit < 2 /\ edit' = edit + 1 /\ locked' = TRUE
         /\ dirty' = Files /\ UNCHANGED <<disk, flight, answers, confirmed>>
Unlock == /\ locked /\ locked' = FALSE /\ answers' = answers \cup {edit}
          /\ UNCHANGED <<edit, disk, dirty, flight, confirmed>>
Claim == /\ flight = 0 /\ dirty # {} /\ flight' = edit
         /\ UNCHANGED <<edit, locked, disk, dirty, answers, confirmed>>
\* A concurrent write remains dirty. A refusal stays guarded even if parked.
Finish(f, success) ==
  /\ flight # 0 /\ f \in dirty
  /\ disk' = IF success THEN [disk EXCEPT ![f] = flight] ELSE disk
  /\ dirty' = IF flight = edit /\ (success \/ ~Propagate) THEN dirty \ {f} ELSE dirty
  /\ flight' = 0 /\ UNCHANGED <<edit, locked, answers, confirmed>>
Reply(i) ==
  /\ i \in answers /\ (~Wait \/ (dirty = {} /\ flight = 0))
  /\ confirmed' = confirmed \cup {i} /\ answers' = answers \ {i}
  /\ UNCHANGED <<edit, locked, disk, dirty, flight>>
Timeout(i) ==
  /\ i \in answers /\ answers' = answers \ {i}
  /\ UNCHANGED <<edit, locked, disk, dirty, flight, confirmed>>
Next == Apply \/ Unlock \/ Claim \/ UNCHANGED vars
        \/ (\E f \in Files, ok \in BOOLEAN : Finish(f, ok))
        \/ (\E i \in answers : Reply(i) \/ Timeout(i))
Spec == Init /\ [][Next]_vars
\* A force close can sample disk after any step, including between file closes.
Durable == \A i \in confirmed, f \in Files : disk[f] >= i
=============================================================================
