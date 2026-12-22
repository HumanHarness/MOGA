---------------------------- MODULE TwoQueues ----------------------------
EXTENDS Naturals
CONSTANTS BindRead, CancelByOrigin
VARIABLES phase, identity, waiting, saved, old, closed, wrong
vars == <<phase, identity, waiting, saved, old, closed, wrong>>

\* A was opened from the library before info saw it. B already has its
\* own outstanding save. Read must identify A or editing stays disabled.
Init == /\ phase = "open" /\ identity = IF BindRead THEN "a" ELSE ""
        /\ waiting = 2 /\ saved = 0 /\ old = 2 /\ closed = FALSE /\ wrong = FALSE
Move == /\ phase = "open" /\ phase' = "moved"
        /\ UNCHANGED <<identity, waiting, saved, old, closed, wrong>>
\* Old B was deleted, A moved to B, and a replacement appeared at A.
Scan == /\ phase = "moved" /\ phase' = "seen"
        /\ identity' = IF identity = "" THEN "replacement" ELSE identity
        /\ waiting' = IF CancelByOrigin THEN waiting ELSE 0
        /\ old' = 0 /\ UNCHANGED <<saved, closed, wrong>>
Close == /\ ~closed /\ closed' = TRUE
         /\ UNCHANGED <<phase, identity, waiting, saved, old, wrong>>
OldAnswer == /\ old > 0 /\ old' = old-1
             /\ UNCHANGED <<phase, identity, waiting, saved, closed, wrong>>
Save == /\ phase # "moved" /\ waiting > 0 /\ waiting' = waiting-1
        /\ saved' = saved+1 /\ wrong' = (wrong \/ identity = "replacement")
        /\ UNCHANGED <<phase, identity, old, closed>>
Next == Move \/ Scan \/ Close \/ OldAnswer \/ Save
Spec == Init /\ [][Next]_vars /\ WF_vars(Scan) /\ WF_vars(Save)
RightOwner == ~wrong
Accounted == waiting + saved = 2
Settled == <>(saved = 2)
=============================================================================
