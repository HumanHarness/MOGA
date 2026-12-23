-------------------------- MODULE FrameWindow --------------------------
EXTENDS Naturals, FiniteSets
\* Three places, two resident slots, one staged read. A seek invalidates
\* the in-flight grant even when undo returns to the very same place.
CONSTANTS Rotate, Cancel, Release
VARIABLES head, gpu, job, stale, grant, pressure, bad
vars == <<head,gpu,job,stale,grant,pressure,bad>>
Places == 1..3
Init == /\ head = 1 /\ gpu = {1,2} /\ job = 0 /\ grant = 0
        /\ stale = FALSE /\ pressure = FALSE /\ bad = FALSE
Seek == /\ head' \in Places /\ stale' = (job # 0)
        /\ UNCHANGED <<gpu,job,grant,pressure,bad>>
Ask == /\ job = 0 /\ ~pressure /\ head \notin gpu
       /\ job' = head /\ grant' = grant + 1
       /\ UNCHANGED <<head,gpu,stale,pressure,bad>>
Finish == /\ job # 0 /\ job' = 0 /\ grant' = IF Release THEN grant - 1 ELSE grant
          /\ stale' = FALSE
          /\ LET admit == ~pressure /\ ~(Cancel /\ stale)
                 victim == CHOOSE p \in gpu : p # head
             IN /\ gpu' = IF admit /\ Rotate THEN (gpu \ {victim}) \cup {job} ELSE gpu
                /\ bad' = admit /\ (stale \/ head \notin gpu')
          /\ UNCHANGED <<head,pressure>>
Pressure == /\ pressure' = ~pressure
            /\ UNCHANGED <<head,gpu,stale,job,grant,bad>>
Next == Ask \/ Seek \/ Finish \/ Pressure
Spec == Init /\ [][Next]_vars
Current == ~bad
Bounded == Cardinality(gpu) <= 2 /\ grant = (IF job = 0 THEN 0 ELSE 1)
=============================================================================
