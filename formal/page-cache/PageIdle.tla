---------------------------- MODULE PageIdle ----------------------------
EXTENDS Naturals
\* server/pages.ts. Two clients, one serialized relay. Tick stands for a full
\* quiet interval since the last completion. Closing the project is terminal.
CONSTANT Policy
VARIABLES users, live, armed, closed
vars == <<users, live, armed, closed>>
Init == /\ users = 0 /\ live = FALSE /\ armed = FALSE /\ closed = FALSE
Ask == /\ ~closed /\ users < 2 /\ users' = users + 1
       /\ live' = TRUE /\ armed' = IF Policy = "stale" THEN armed ELSE FALSE
       /\ UNCHANGED closed
Reply == /\ users > 0 /\ live /\ users' = users - 1
         /\ armed' = (Policy # "never" /\ (users = 1 \/ Policy = "busy"))
         /\ UNCHANGED <<live, closed>>
Tick == /\ armed /\ live' = FALSE /\ armed' = FALSE /\ UNCHANGED <<users, closed>>
Close == /\ closed' = TRUE /\ live' = FALSE /\ armed' = FALSE /\ users' = 0
Next == Ask \/ Reply \/ Tick \/ Close
Spec == Init /\ [][Next]_vars /\ WF_vars(Tick)
BusyProtected == users > 0 => live
NoRestart == closed => (~live /\ ~armed)
EventuallyReleased == (<>[](users = 0)) => (<>[](~live))
========================================================================
