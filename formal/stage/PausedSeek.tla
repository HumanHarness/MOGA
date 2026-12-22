----------------------------- MODULE PausedSeek -----------------------------
\* runtime/engine-serve.ts: a still frame asks for its page unless a page
\* is already in flight. Only successful replies, with no playback tick
\* to rescue a lost seek. A new seek can name even the same frame again.
\* The one kept page stands for the engine's most recent answer. Frame 90
\* has no HTML layer.
EXTENDS Naturals
CONSTANT Recheck
VARIABLES wanted, pending, current, kept, visible
vars == <<wanted, pending, current, kept, visible>>
None == 90
Init == /\ wanted = None /\ pending = None /\ current = FALSE
        /\ kept = None /\ visible = TRUE
Seek(frame) ==
    LET ready == frame = None \/ frame = kept
        ask == ~ready /\ pending = None
    IN /\ wanted' = frame
       /\ visible' = ready
       /\ pending' = IF ask THEN frame ELSE pending
       /\ current' = ask
       /\ UNCHANGED kept
Reply ==
    /\ pending # None
    /\ kept' = pending
    /\ IF current \/ Recheck
       THEN /\ visible' = (wanted = None \/ wanted = pending)
            /\ pending' = IF visible' THEN None ELSE wanted
            /\ current' = ~visible'
       ELSE /\ pending' = None /\ current' = FALSE /\ UNCHANGED visible
    /\ UNCHANGED wanted
Spec == Init /\ [][(\E frame \in {0, 30, 60, None}: Seek(frame)) \/ Reply]_vars
SettledFrameReady == pending = None => visible
NoDuplicate == pending # None => pending # kept
=============================================================================
