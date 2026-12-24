------------------------------- MODULE Refresh -------------------------------
\* Which film frame a refresh shows (engine/src/playback.rs `frame_on`, studio/ext/moga-native/src/stage.rs
\* `Stage::now`). Time is in eighths of a refresh; each film frame lasts Each refreshes, and both start together. A
\* prediction is off by up to one eighth either way, the first of a play as well, which is where its film starts. The
\* stage may also be drawn between two refreshes, with no prediction; how long a refresh lasts is measured between two
\* predictions, never from such a draw.
EXTENDS Integers
CONSTANTS Sample, Since, Each, Last
VARIABLES n, first, before, shortest, shown
vars == <<n, first, before, shortest, shown>>
Off == -1..1
Min(a, b) == IF a < b THEN a ELSE b
Init == n = 0 /\ first \in Off /\ before = first /\ shortest = 0 /\ shown = 0
Next == /\ n < Last /\ n' = n + 1
        /\ \E off \in Off :
             LET at == 8 * (n + 1) + off
                 apart == at - before
                 refresh == IF shortest = 0 THEN apart ELSE Min(shortest, apart)
                 t == at - first
             IN /\ before' = at /\ shortest' = refresh
                /\ shown' = (IF Sample = "middle" THEN 2 * t + refresh ELSE 2 * t) \div (16 * Each)
        /\ UNCHANGED first
\* a draw with no prediction, at any time before the next refresh
Wake == /\ n < Last
        /\ \E at \in (before + 1)..(8 * n + 6) : before' = IF Since = "any draw" THEN at ELSE before
        /\ UNCHANGED <<n, first, shortest, shown>>
Spec == Init /\ [][Next \/ Wake]_vars
\* every film frame is on screen for Each refreshes, none early or late
Even == shown = n \div Each
=============================================================================
