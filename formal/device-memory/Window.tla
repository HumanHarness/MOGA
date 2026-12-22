------------------------------ MODULE Window ------------------------------
EXTENDS Naturals
\* The window's frame cache takes whatever it is granted. A grant counts in full
\* until it is unlinked, so one job of one unit at a time finds room only where
\* the window leaves it. Units are past the share every pool keeps for the window.
CONSTANT Landing
Pool == 4
Jobs == 2
Max(a,b) == IF a>b THEN a ELSE b
VARIABLES win, used, held, asks
vars == <<win,used,held,asks>>
Init == win=0 /\ used=0 /\ held=0 /\ asks=Jobs
Target == Max(0, IF Pool-held>=Landing THEN Pool-held-Landing ELSE 0)
\* Growth doubles what is used and never passes the target. The claim is
\* validated: it fits beside every other claim (module Shared).
Grow == /\ win<Target /\ used=win
        /\ win'=IF Max(1,2*used)<Target THEN Max(1,2*used) ELSE Target
        /\ win'>win /\ win'+held<=Pool
        /\ UNCHANGED <<used,held,asks>>
Fill == used<win /\ used<Target /\ used'=used+1 /\ UNCHANGED <<win,held,asks>>
\* Over its budget the view is woken and gives frames back, then the grant goes.
Shed == used>Target /\ used'=used-1 /\ UNCHANGED <<win,held,asks>>
Return == win>Target /\ win>used /\ win'=win-1 /\ UNCHANGED <<used,held,asks>>
Take == asks>0 /\ win+held+1<=Pool /\ held'=held+1 /\ asks'=asks-1 /\ UNCHANGED <<win,used>>
Next == Grow \/ Fill \/ Shed \/ Return \/ Take
Spec == Init /\ [][Next]_vars /\ WF_vars(Grow) /\ WF_vars(Fill) /\ WF_vars(Shed)
        /\ WF_vars(Return) /\ WF_vars(Take)
Within == win+held<=Pool /\ used<=win
\* Every job lands, and the cache fills what they leave.
Served == <>[](asks=0 /\ used=Pool-Jobs-Landing)
=============================================================================
