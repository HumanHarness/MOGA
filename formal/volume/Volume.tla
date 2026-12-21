---- MODULE Volume ----
EXTENDS Naturals, FiniteSets
CONSTANT Shared
VARIABLES pending, held, dead
Clients == {"A","B"}
vars == <<pending,held,dead>>
Init == pending = {} /\ held = {} /\ dead = {}
Start(c) == /\ c \notin pending \cup held
            /\ (~Shared \/ Cardinality(pending \cup held) < 1)
            /\ pending' = pending \cup {c}
            /\ UNCHANGED <<held,dead>>
Finish(c) == /\ c \in pending \ dead
             /\ pending' = pending \ {c}
             /\ held' = held \cup {c}
             /\ UNCHANGED dead
Crash(c) == /\ c \in pending /\ dead' = dead \cup {c}
            /\ UNCHANGED <<pending,held>>
Release(c) == /\ pending' = pending \ {c}
              /\ dead' = dead \ {c}
              /\ UNCHANGED held
Sweep == /\ held' = {} /\ UNCHANGED <<pending,dead>>
Next == Sweep \/ \E c \in Clients : Start(c) \/ Finish(c) \/ Crash(c) \/ Release(c)
Bound == Cardinality(pending \cup held) <= 1
Spec == Init /\ [][Next]_vars
====
