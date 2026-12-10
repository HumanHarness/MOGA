---- MODULE CompareDocuments ----
EXTENDS Naturals
CONSTANT CheckRequest
VARIABLES wanted, pending, shown
vars == <<wanted, pending, shown>>

(* Initial version is already visible. A single mounted comparison side
   fetches inline documents on the web. The stage only knows the order in
   which those documents reach it, not the order they were requested in. *)
Init == /\ wanted = 0 /\ pending = {} /\ shown = 0
Choose == /\ wanted < 2 /\ wanted' = wanted + 1
          /\ pending' = pending \cup {wanted'} /\ UNCHANGED shown
Return(v) == /\ v \in pending /\ pending' = pending \ {v}
             /\ shown' = IF ~CheckRequest \/ v = wanted THEN v ELSE shown
             /\ UNCHANGED wanted
Next == Choose \/ (\E v \in pending : Return(v))
Spec == Init /\ [][Next]_vars
KeepsNewerVersion == [][shown' >= shown]_vars
====
