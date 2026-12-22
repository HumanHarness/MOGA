----------------------------- MODULE StageSound -----------------------------
EXTENDS Naturals
\* In runtime/compare-sound.ts each play waits for Sounds.start. Another play, a
\* stop, a new document or a comparison may take its place while it waits.
CONSTANT Guard
VARIABLES generation, pending, wanted, started
vars == <<generation, pending, wanted, started>>
Init == generation = 0 /\ pending = {} /\ wanted = 0 /\ started = 0
Command(play) ==
    /\ generation < 4
    /\ generation' = generation + 1
    /\ wanted' = IF play THEN generation' ELSE 0
    /\ pending' = IF play THEN pending \cup {generation'} ELSE pending
    /\ started' = 0
Ready ==
    /\ \E i \in pending :
        /\ pending' = pending \ {i}
        /\ started' = IF Guard /\ i # generation THEN started ELSE i
    /\ UNCHANGED <<generation, wanted>>
Spec == Init /\ [][Command(TRUE) \/ Command(FALSE) \/ Ready]_vars
OnlyCurrentPlay == started = 0 \/ started = wanted
LatestPlayStarts == wanted \notin pending => started = wanted
=============================================================================
