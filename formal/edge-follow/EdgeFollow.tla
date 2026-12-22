------------------------------ MODULE EdgeFollow ------------------------------
EXTENDS Integers
\* studio/features/edge-follow-state.ts and studio/features/held-timing.ts
\* One window, either layout. The mouse moves the head or tail to frame
\* 4 or 5. The playhead starts at frame 1, before both. "quick" is a
\* possible tap until time passes or the shortcut overlaps a trim.
CONSTANT AlwaysFollow, SaveHold
VARIABLES layout, saved, key, edge, at, shown, restore, expected
vars == <<layout, saved, key, edge, at, shown, restore, expected>>

Init ==
    /\ layout \in {"layers", "tracks"}
    /\ saved = FALSE /\ expected = FALSE
    /\ key = "up" /\ edge = "none" /\ at = 0
    /\ shown = 1 /\ restore = 0

Input ==
    \/ /\ key = "up"
       /\ key' = IF edge = "none" THEN "quick" ELSE "held"
       /\ UNCHANGED <<saved, expected, edge, at>>
    \/ /\ key # "up"
       /\ key' = "held"  \* timeout (or repeat after timeout)
       /\ UNCHANGED <<saved, expected, edge, at>>
    \/ /\ key # "up"
       /\ key' = "up"
       /\ saved' = IF key = "quick" \/ SaveHold THEN ~saved ELSE saved
       /\ expected' = IF key = "quick" THEN ~expected ELSE expected
       /\ UNCHANGED <<edge, at>>
    \/ /\ key' = "up" /\ saved' = ~saved /\ expected' = ~expected  \* button
       /\ UNCHANGED <<edge, at>>
    \/ /\ edge' \in IF edge = "none" THEN {"head", "tail"} ELSE {edge}
       /\ at' \in 4..5
       /\ key' = IF key = "up" THEN key ELSE "held"
       /\ UNCHANGED <<saved, expected>>
    \/ /\ edge # "none" /\ edge' = "none" /\ at' = 0  \* drop or cancel
       /\ UNCHANGED <<saved, expected, key>>
    \/ /\ key' = "up" /\ UNCHANGED <<saved, expected>>
       /\ \/ UNCHANGED <<edge, at>>  \* cancelled key release
          \/ /\ edge' = "none" /\ at' = 0  \* window blur

Next ==
    /\ UNCHANGED layout
    /\ Input
    /\ IF edge' # "none" /\ (AlwaysFollow \/ (saved' # (key' # "up")))
          THEN /\ restore' = IF restore = 0 THEN shown ELSE restore
               /\ shown' = IF edge' = "head" THEN at' ELSE at' - 1
          ELSE /\ shown' = IF restore = 0 THEN shown ELSE restore
               /\ restore' = 0

Spec == Init /\ [][Next]_vars
Preference == saved = expected
Playhead ==
    IF edge = "none" \/ (IF key = "up" THEN ~expected ELSE expected)
    THEN shown = 1 /\ restore = 0
    ELSE shown = at - (IF edge = "tail" THEN 1 ELSE 0) /\ restore = 1
=============================================================================
