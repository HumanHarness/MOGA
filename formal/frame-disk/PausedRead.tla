--------------------------- MODULE PausedRead ---------------------------
EXTENDS Naturals
\* One paused window, requested exactly once. Pressure can return between
\* notification and service. Seek/edit/source/close retire the window.
CONSTANTS Retain, Notify, Invalidate
VARIABLES phase, pressure, retired, uploaded
vars == <<phase, pressure, retired, uploaded>>
Init == /\ phase = "ask" /\ pressure = TRUE /\ retired = FALSE /\ uploaded = FALSE
Service == /\ phase \in {"ask","wake"} /\ ~retired
           /\ phase' = IF pressure THEN (IF Retain THEN "wait" ELSE "lost") ELSE "read"
           /\ UNCHANGED <<pressure,retired,uploaded>>
Pressure == /\ pressure' = ~pressure
            /\ phase' = IF pressure /\ phase = "wait" /\ Notify THEN "wake" ELSE phase
            /\ UNCHANGED <<retired,uploaded>>
Finish == /\ phase = "read"
          /\ uploaded' = ~(Invalidate /\ retired) /\ ~pressure
          /\ phase' = IF pressure /\ ~retired THEN "wait" ELSE "done"
          /\ UNCHANGED <<pressure,retired>>
Retire == /\ ~retired /\ ~uploaded /\ retired' = TRUE
          /\ phase' = IF phase = "read" THEN phase ELSE "done"
          /\ UNCHANGED <<pressure,uploaded>>
Next == Service \/ Pressure \/ Finish \/ Retire
Spec == Init /\ [][Next]_vars /\ WF_vars(Service) /\ WF_vars(Finish)
NoStale == ~(retired /\ uploaded)
Recovers == (<>[](~pressure /\ ~retired)) => <>uploaded
=========================================================================
