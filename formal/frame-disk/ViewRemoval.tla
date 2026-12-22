--------------------------- MODULE ViewRemoval ---------------------------
\* Two views on one drawing queue. A removed view can be rebuilt in memory
\* immediately. Finish means the store answered or timed out, not success.
EXTENDS Naturals
CONSTANTS Gate, Preserve, Defer, Join
VARIABLES active, draining, pending, accepted, ended, blocked, exited
vars == <<active, draining, pending, accepted, ended, blocked, exited>>
Views == {1, 2}
Init == /\ active = {} /\ draining = {} /\ pending = [i \in Views |-> 0]
        /\ accepted = 0 /\ ended = 0 /\ blocked = FALSE /\ exited = FALSE
Attach(i) == /\ i \notin active /\ (~Gate \/ draining = {})
             /\ active' = active \cup {i}
             /\ UNCHANGED <<draining, pending, accepted, ended, blocked, exited>>
Keep(i) == /\ i \in active /\ pending[i] < 3 /\ accepted < 6
           /\ pending' = [pending EXCEPT ![i] = @ + 1] /\ accepted' = accepted + 1
           /\ UNCHANGED <<active, draining, ended, blocked, exited>>
Remove(i) == /\ i \in active /\ active' = active \ {i}
             /\ draining' = draining \cup {i}
             /\ pending' = IF Preserve THEN pending ELSE [pending EXCEPT ![i] = 0]
             /\ blocked' = (~Defer /\ pending[i] > 0 /\ active' # {})
             /\ UNCHANGED <<accepted, ended, exited>>
Finish(i) == /\ pending[i] > 0 /\ ended' = ended + 1
             /\ pending' = [pending EXCEPT ![i] = @ - 1]
             /\ UNCHANGED <<active, draining, accepted, blocked, exited>>
Reap(i) == /\ i \in draining /\ pending[i] = 0
           /\ draining' = draining \ {i}
           /\ UNCHANGED <<active, pending, accepted, ended, blocked, exited>>
Quit == /\ active = {} /\ (~Join \/ accepted = ended) /\ exited' = TRUE
        /\ UNCHANGED <<active, draining, pending, accepted, ended, blocked>>
Next == IF exited THEN UNCHANGED vars ELSE
        Quit \/ \E i \in Views : Attach(i) \/ Keep(i) \/ Remove(i) \/ Finish(i) \/ Reap(i)
Spec == Init /\ [][Next]_vars
NoOverlap == active \cap draining = {}
Accounted == accepted = ended + pending[1] + pending[2]
SiblingFree == ~blocked
ExitDrained == ~exited \/ accepted = ended
=========================================================================
