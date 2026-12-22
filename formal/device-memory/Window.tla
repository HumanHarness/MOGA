------------------------------ MODULE Window ------------------------------
EXTENDS Naturals
\* The window's frame cache takes the whole pool while nobody waits. A grant
\* counts in full until it is unlinked, so a job is refused by a full cache. It
\* then says that it waits (its .want file), the window leaves Landing free, and
\* the room stays a while after the last request (Linger). Units are past the
\* share every pool keeps for the window.
CONSTANTS Heard, \* the window looks for requests
          Fence  \* a grant goes only once the GPU has finished with its frames
Pool == 4
Landing == 1
Jobs == 3
Max(a,b) == IF a>b THEN a ELSE b
VARIABLES win, used, gpu, held, asks, want, room, killed
vars == <<win,used,gpu,held,asks,want,room,killed>>
Init == /\ win=0 /\ used=0 /\ gpu=0 /\ held=0 /\ asks=Jobs
        /\ want=FALSE /\ room=FALSE /\ killed=FALSE
Free == IF room THEN Landing ELSE 0
Target == IF Pool-held>=Free THEN Pool-held-Free ELSE 0
\* used: frames kept. gpu: memory the GPU still has of them, let go or not.
Look == /\ Heard /\ want /\ ~room /\ room'=TRUE
        /\ UNCHANGED <<win,used,gpu,held,asks,want,killed>>
Linger == /\ room /\ ~want /\ room'=FALSE
          /\ UNCHANGED <<win,used,gpu,held,asks,want,killed>>
Grow == /\ win<Target /\ used=win /\ win'=win+1 /\ win'+held<=Pool
        /\ UNCHANGED <<used,gpu,held,asks,want,room,killed>>
Fill == /\ used<win /\ used<Target /\ gpu=used /\ used'=used+1 /\ gpu'=gpu+1
        /\ UNCHANGED <<win,held,asks,want,room,killed>>
\* The account's thread lets frames go itself: no draw is waited for, so a
\* hidden window does the same.
Shed == used>Target /\ used'=used-1 /\ UNCHANGED <<win,gpu,held,asks,want,room,killed>>
Finish == gpu>used /\ gpu'=gpu-1 /\ UNCHANGED <<win,used,held,asks,want,room,killed>>
Return == /\ win>Target /\ win>(IF Fence THEN Max(used,gpu) ELSE used) /\ win'=win-1
          /\ UNCHANGED <<used,gpu,held,asks,want,room,killed>>
\* A refused job asks. It claims before it takes its request back.
Refused == /\ asks>0 /\ ~want /\ win+held+1>Pool /\ want'=TRUE
           /\ UNCHANGED <<win,used,gpu,held,asks,room,killed>>
Take == /\ asks>0 /\ win+held+1<=Pool /\ held'=held+1 /\ asks'=asks-1 /\ want'=FALSE
        /\ UNCHANGED <<win,used,gpu,room,killed>>
Done == held>0 /\ held'=held-1 /\ UNCHANGED <<win,used,gpu,asks,want,room,killed>>
\* One waiting process dies: its request goes with it.
Die == /\ ~killed /\ want /\ killed'=TRUE /\ want'=FALSE /\ asks'=asks-1
       /\ UNCHANGED <<win,used,gpu,held,room>>
Next == \/ Look \/ Linger \/ Grow \/ Fill \/ Shed \/ Finish \/ Return
        \/ Refused \/ Take \/ Done \/ Die
\* A job tries again and again, and the window may refill in between. SF: a
\* room that keeps coming back is met by one of those tries.
Spec == /\ Init /\ [][Next]_vars /\ WF_vars(Look) /\ WF_vars(Linger) /\ WF_vars(Grow)
        /\ WF_vars(Fill) /\ WF_vars(Shed) /\ WF_vars(Finish) /\ WF_vars(Return)
        /\ WF_vars(Refused) /\ SF_vars(Take) /\ WF_vars(Done)
\* The GPU never has more than is granted, and all grants fit the pool.
Within == win+held<=Pool /\ gpu<=win
\* Every job is served, and then the cache fills the whole pool.
Served == <>[](asks=0 /\ held=0 /\ used=Pool)
=============================================================================
