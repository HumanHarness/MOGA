--------------------------- MODULE ForwardPicture ---------------------------
EXTENDS Naturals
\* Film time in half frames. The sound estimate may retreat half a frame
\* during one forward play. A new play or seek has no previous picture.
CONSTANTS Hold, Reset
VARIABLES heard, picture, backed, stale
vars == <<heard, picture, backed, stale>>
Init == heard = 0 /\ picture = 0 /\ backed = FALSE /\ stale = FALSE
Tick(t) ==
    /\ t + 1 >= heard
    /\ heard' = t
    /\ picture' = IF Hold /\ t \div 2 < picture THEN picture ELSE t \div 2
    /\ backed' = (picture' < picture)
    /\ UNCHANGED stale
Move(t) ==
    /\ heard' = t
    /\ picture' = IF Reset THEN t \div 2 ELSE picture
    /\ stale' = (picture' # t \div 2)
    /\ UNCHANGED backed
Next == \E t \in 0..6 : Tick(t) \/ Move(t)
Spec == Init /\ [][Next]_vars
Forward == ~backed
Fresh == ~stale
=============================================================================
