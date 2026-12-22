--------------------------- MODULE PausedRead ---------------------------
EXTENDS Naturals
\* One paused window, requested exactly once. A refused read registers a wait in a
\* step of its own, so room can return in between. Room returns when a holder gives
\* memory back or when the budget grows. Seek/edit/source/close retire the window.
CONSTANTS Retain, Recheck, Notify, NotifyGrowth, Invalidate
VARIABLES phase, taken, small, retired, uploaded
vars == <<phase, taken, small, retired, uploaded>>
Room == ~taken /\ ~small
Init == /\ phase = "ask" /\ taken = TRUE /\ small \in BOOLEAN
        /\ retired = FALSE /\ uploaded = FALSE
Service == /\ phase \in {"ask","wake"} /\ ~retired
           /\ phase' = IF Room THEN "read" ELSE IF Retain THEN "refused" ELSE "lost"
           /\ UNCHANGED <<taken,small,retired,uploaded>>
Register == /\ phase = "refused"
            /\ phase' = IF Recheck /\ Room THEN "wake" ELSE "wait"
            /\ UNCHANGED <<taken,small,retired,uploaded>>
Take == /\ ~taken /\ taken' = TRUE /\ UNCHANGED <<phase,small,retired,uploaded>>
Release == /\ taken /\ taken' = FALSE
           /\ phase' = IF phase = "wait" /\ Notify /\ ~small THEN "wake" ELSE phase
           /\ UNCHANGED <<small,retired,uploaded>>
Shrink == /\ ~small /\ small' = TRUE /\ UNCHANGED <<phase,taken,retired,uploaded>>
Grow == /\ small /\ small' = FALSE
        /\ phase' = IF phase = "wait" /\ NotifyGrowth /\ ~taken THEN "wake" ELSE phase
        /\ UNCHANGED <<taken,retired,uploaded>>
Finish == /\ phase = "read"
          /\ uploaded' = (~(Invalidate /\ retired) /\ Room)
          /\ phase' = IF ~Room /\ ~retired THEN "refused" ELSE "done"
          /\ UNCHANGED <<taken,small,retired>>
Retire == /\ ~retired /\ ~uploaded /\ retired' = TRUE
          /\ phase' = IF phase = "read" THEN phase ELSE "done"
          /\ UNCHANGED <<taken,small,uploaded>>
Next == Service \/ Register \/ Take \/ Release \/ Shrink \/ Grow \/ Finish \/ Retire
Spec == Init /\ [][Next]_vars /\ WF_vars(Service) /\ WF_vars(Register) /\ WF_vars(Finish)
NoStale == ~(retired /\ uploaded)
Recovers == (<>[](Room /\ ~retired)) => <>uploaded
=========================================================================
