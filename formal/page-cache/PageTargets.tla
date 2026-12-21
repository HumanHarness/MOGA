---------------------------- MODULE PageTargets ----------------------------
EXTENDS Naturals
\* engine/src/outside/cef.rs Cef::frame. Target 0 is a disposable bake.
\* Targets 1 and 2 ask a shared browser for the same or a different picture.
CONSTANT CheckTarget
VARIABLES target, marker, pixels, shown, asked
vars == <<target, marker, pixels, shown, asked>>
Init == /\ target = 0 /\ marker = 0 /\ shown = 0 /\ asked = 0
        /\ pixels = [t \in 1..2 |-> 0]
Bake == /\ marker' \in 1..2 /\ target' = 0
        /\ UNCHANGED <<pixels, shown, asked>>
Preview == \E t \in 1..2, n \in 1..2 :
    /\ shown' = t /\ asked' = n
    /\ pixels' = IF n = marker /\ (~CheckTarget \/ target = t)
                 THEN pixels ELSE [pixels EXCEPT ![t] = n]
    /\ target' = t /\ marker' = n
Spec == Init /\ [][Bake \/ Preview]_vars
RightPicture == shown = 0 \/ pixels[shown] = asked
=============================================================================
