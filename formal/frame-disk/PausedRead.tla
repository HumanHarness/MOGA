--------------------------- MODULE PausedRead ---------------------------
EXTENDS Naturals
\* One paused window, requested exactly once. A refused read registers a wait in a
\* step of its own, so room can return in between. Room returns when a holder gives
\* memory back or when the budget grows. Seek/edit/source/close retire the window.
\* tight: there is room to read a frame but not to keep it. vain counts the frames read
\* and refused since anything changed.
CONSTANTS Retain, Recheck, Notify, NotifyGrowth, Invalidate, Admit
VARIABLES phase, taken, small, tight, vain, retired, uploaded
vars == <<phase, taken, small, tight, vain, retired, uploaded>>
Room == ~taken /\ ~small
Keeps == Room /\ ~tight
\* what the reader is granted by; Admit: as the cache will judge the frame once read
Grant == IF Admit THEN Keeps ELSE Room
Init == /\ phase = "ask" /\ taken = TRUE /\ small \in BOOLEAN /\ tight \in BOOLEAN
        /\ vain = 0 /\ retired = FALSE /\ uploaded = FALSE
Service == /\ phase \in {"ask","wake"} /\ ~retired
           /\ phase' = IF Grant THEN "read" ELSE IF Retain THEN "refused" ELSE "lost"
           /\ UNCHANGED <<taken,small,tight,vain,retired,uploaded>>
Register == /\ phase = "refused"
            /\ phase' = IF Recheck /\ Grant THEN "wake" ELSE "wait"
            /\ UNCHANGED <<taken,small,tight,vain,retired,uploaded>>
\* a holder or the budget changed: a wait it satisfies wakes the view, if told
Told(notify) == phase' = IF phase = "wait" /\ notify /\ Grant' THEN "wake" ELSE phase
Take == /\ ~taken /\ taken' = TRUE /\ vain' = 0 /\ UNCHANGED <<phase,small,tight,retired,uploaded>>
Release == /\ taken /\ taken' = FALSE /\ vain' = 0 /\ UNCHANGED <<small,tight,retired,uploaded>> /\ Told(Notify)
Tighten == /\ ~tight /\ tight' = TRUE /\ vain' = 0 /\ UNCHANGED <<phase,taken,small,retired,uploaded>>
Loosen == /\ tight /\ tight' = FALSE /\ vain' = 0 /\ UNCHANGED <<taken,small,retired,uploaded>> /\ Told(Notify)
Shrink == /\ ~small /\ small' = TRUE /\ vain' = 0 /\ UNCHANGED <<phase,taken,tight,retired,uploaded>>
Grow == /\ small /\ small' = FALSE /\ vain' = 0 /\ UNCHANGED <<taken,tight,retired,uploaded>> /\ Told(NotifyGrowth)
Finish == /\ phase = "read"
          /\ uploaded' = (~(Invalidate /\ retired) /\ Keeps)
          /\ phase' = IF ~Keeps /\ ~retired THEN "refused" ELSE "done"
          /\ vain' = IF ~Keeps /\ vain < 2 THEN vain + 1 ELSE vain
          /\ UNCHANGED <<taken,small,tight,retired>>
Retire == /\ ~retired /\ ~uploaded /\ retired' = TRUE
          /\ phase' = IF phase = "read" THEN phase ELSE "done"
          /\ UNCHANGED <<taken,small,tight,vain,uploaded>>
Next == Service \/ Register \/ Take \/ Release \/ Tighten \/ Loosen \/ Shrink \/ Grow \/ Finish \/ Retire
Spec == Init /\ [][Next]_vars /\ WF_vars(Service) /\ WF_vars(Register) /\ WF_vars(Finish)
NoStale == ~(retired /\ uploaded)
\* one read was on its way as the room went; none starts for a frame that would be refused
NotInVain == vain <= 1
Recovers == (<>[](Keeps /\ ~retired)) => <>uploaded
=========================================================================
