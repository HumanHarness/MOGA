------------------------------ MODULE Move ------------------------------
EXTENDS Naturals
CONSTANT CheckOrigin
VARIABLES path, identity, gesture, version, supplied, wrong, written
vars == <<path, identity, gesture, version, supplied, wrong, written>>
Init == /\ path = 0 /\ identity = 1 /\ gesture = 0
        /\ version = 0 /\ supplied = 0 /\ wrong = FALSE /\ written = FALSE
Hold == /\ gesture = 0 /\ gesture' = identity /\ supplied' = version
        /\ UNCHANGED <<path, identity, version, wrong, written>>
Rename == /\ path < 2 /\ path' = path+1 /\ version' = version+1
          /\ UNCHANGED <<gesture, identity, supplied, wrong, written>>
Reuse == /\ identity = 1 /\ identity' = 2 /\ version' = version+1
         /\ UNCHANGED <<gesture, path, supplied, wrong, written>>
Refresh == /\ supplied' = version
           /\ UNCHANGED <<path, identity, version, gesture, wrong, written>>
Apply == /\ gesture > 0 /\ supplied = version
        /\ IF CheckOrigin /\ identity # gesture
           THEN UNCHANGED <<wrong,written>>
           ELSE /\ wrong' = (wrong \/ identity # gesture) /\ written' = TRUE
        /\ UNCHANGED <<path, identity, version, gesture, supplied>>
Spec == Init /\ [][Hold \/ Rename \/ Reuse \/ Refresh \/ Apply]_vars
RightFile == ~wrong
=============================================================================
