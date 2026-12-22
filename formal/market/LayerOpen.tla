------------------------ MODULE LayerOpen ------------------------
EXTENDS Naturals
CONSTANT Guard
VARIABLES cache, version, phase, running, wrong
vars == <<cache, version, phase, running, wrong>>
Init == /\ cache = {} /\ version = 1 /\ phase = "closed"
        /\ running = FALSE /\ wrong = FALSE
Open(v) == /\ phase = "closed"
           /\ version' = v
           /\ phase' = IF v \in cache \/ (~Guard /\ cache # {}) THEN "covered" ELSE "read"
           /\ wrong' = (~Guard /\ cache # {} /\ v \notin cache)
           /\ UNCHANGED <<cache, running>>
Read == /\ phase = "read" /\ phase' = "covered"
        /\ UNCHANGED <<cache, version, running, wrong>>
\* Storage may finish after closing or after a newer version was opened.
Store(v) == /\ cache' = cache \cup {v}
            /\ UNCHANGED <<version, phase, running, wrong>>
Uncover == /\ phase = "covered" /\ phase' = "paint" /\ running' = ~Guard
           /\ UNCHANGED <<cache, version, wrong>>
Paint == /\ phase = "paint" /\ phase' = "visible" /\ running' = TRUE
         /\ UNCHANGED <<cache, version, wrong>>
Close == /\ phase' = "closed" /\ running' = FALSE
         /\ UNCHANGED <<cache, version, wrong>>
Next == Read \/ Uncover \/ Paint \/ Close \/ (\E v \in 1..2 : Open(v) \/ Store(v))
Spec == Init /\ [][Next]_vars
ZeroVisible == running => phase = "visible"
SameVersion == ~wrong
==================================================================
