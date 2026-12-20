----------------------------- MODULE StageHtml -----------------------------
EXTENDS Naturals
CONSTANT Fault
\* Preview-stage fetchStage. Addresses 1 and 3 are the same TSX file in
\* two projects, 2 is the DOM stage. Request numbers identify responses.
VARIABLES route, n, pending, cache, saved
vars == <<route, n, pending, cache, saved>>
Init ==
    /\ route \in [1..3 -> 1..3]
    /\ route[1] # route[2] /\ route[2] # route[3]
    /\ n = 1 /\ pending = {1} /\ cache = 0 /\ saved = 0
Switch ==
    /\ n < 3 /\ n' = n + 1 /\ pending' = pending \cup {n'}
    /\ UNCHANGED <<route, cache, saved>>
Answer ==
    /\ \E i \in pending :
        /\ pending' = pending \ {i}
        /\ cache' = IF i = n \/ (Fault = "late" /\ route[i] = route[n]) THEN i ELSE cache
    /\ UNCHANGED <<route, n, saved>>
\* retry clears fetchedStage, then restores it in a microtask only if still empty.
Retry ==
    /\ cache # 0 /\ saved = 0 /\ route[cache] = route[n]
    /\ saved' = cache /\ cache' = 0 /\ UNCHANGED <<route, n, pending>>
Restore ==
    /\ saved # 0 /\ saved' = 0
    /\ cache' = IF cache = 0 \/ Fault = "restore" THEN saved ELSE cache
    /\ UNCHANGED <<route, n, pending>>
Next == Switch \/ Answer \/ Retry \/ Restore
Spec == Init /\ [][Next]_vars
\* StageFrame mounts only when stageHtml is nonempty.
Visible == IF cache = 0 THEN 0 ELSE
    IF Fault = "mount" \/ route[cache] = route[n] THEN cache ELSE 0
RightAddress == Visible = 0 \/ route[Visible] = route[n]
LatestAnswer == n \notin pending /\ saved = 0 => cache = n
=============================================================================
