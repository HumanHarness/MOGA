------------------------------- MODULE Refresh -------------------------------
\* Which film frame a refresh shows (engine/src/playback.rs `frame_on`, studio/ext/moga-native/src/stage.rs
\* `Stage::now`). Time is in twelfths of a refresh; each film frame lasts Each refreshes, and both start together. A
\* prediction is off by up to two twelfths either way, the first of a play as well. The display says how long a refresh
\* lasts. The first picture takes a while to draw: the film starts at the first refresh, by that prediction, that it is
\* ready for (`Stage::start_ready`; Start = "ready": as soon as it is ready).
EXTENDS Integers
CONSTANTS Sample, Start, Each, Last
VARIABLES n, first, shown
vars == <<n, first, shown>>
\* how far into a refresh the film starts
Into == IF Start = "ready" THEN 0..11 ELSE {0}
Off == -2..2
Middle == IF Sample = "middle" THEN 6 ELSE 0
Init == n = 0 /\ first \in {off + into : off \in Off, into \in Into} /\ shown = 0
Next == /\ n < Last /\ n' = n + 1
        /\ \E off \in Off : shown' = (12 * (n + 1) + off - first + Middle) \div (12 * Each)
        /\ UNCHANGED first
Spec == Init /\ [][Next]_vars
\* every film frame is on screen for Each refreshes, none early or late
Even == shown = n \div Each
=============================================================================
