---------------------------- MODULE ProjectMirror ----------------------------
EXTENDS Naturals
CONSTANT Bug
\* Start inside mirrorQueue.drain with A's first close in flight. B's edit
\* arrives before A either closes, fails quota, or exceeds the reply deadline.
VARIABLES a, b, held, expired, next, disk, installed
vars == <<a, b, held, expired, next, disk, installed>>
Init == /\ a = "closing" /\ b = "queued" /\ held = TRUE /\ expired = FALSE
        /\ next = "none" /\ disk = 0 /\ installed = FALSE
\* A caller timing out cannot settle an OPFS close.
Timeout == /\ a = "closing" /\ ~expired /\ expired' = TRUE
           /\ held' = IF Bug = "unlock" THEN FALSE ELSE held
           /\ UNCHANGED <<a,b,next,disk,installed>>
\* Another edit or recursive removal in A has its own receipt.
Edit == /\ expired /\ held /\ next = "none"
        /\ next' = IF Bug = "reuse" THEN "expired" ELSE "waiting"
        /\ UNCHANGED <<a,b,held,expired,disk,installed>>
Finish(ok) == /\ a = "closing"
              /\ a' = IF ok THEN "stored" ELSE "parked"
              /\ disk' = IF ok THEN 1 ELSE disk
              /\ UNCHANGED <<b,held,expired,next,installed>>
Replace == /\ next = "waiting" /\ (a # "closing" \/ Bug = "overtake")
           /\ disk' = 2 /\ installed' = TRUE /\ next' = "done"
           /\ UNCHANGED <<a,b,held,expired>>
\* mirrorQueue.pump starts B while A is in close. The receipt consults
\* B's progress even if the tab's leave guard is still set for A.
StartB == /\ b = "queued" /\ (Bug # "serial" \/ a # "closing")
          /\ b' = "writing" /\ UNCHANGED <<a,held,expired,next,disk,installed>>
CloseB == /\ b = "writing" /\ b' = "stored"
          /\ UNCHANGED <<a,held,expired,next,disk,installed>>
ReplyB == /\ b = "stored"
          /\ b' = IF Bug = "global" /\ a = "parked" THEN "refused" ELSE "ok"
          /\ UNCHANGED <<a,held,expired,next,disk,installed>>
Release == /\ held /\ a # "closing" /\ b = "ok" /\ next # "waiting"
           /\ held' = FALSE /\ UNCHANGED <<a,b,expired,next,disk,installed>>
Next == Timeout \/ Edit \/ Finish(TRUE) \/ Finish(FALSE) \/ Replace
        \/ StartB \/ CloseB \/ ReplyB \/ Release \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
LockHeld == a = "closing" => held
Latest == installed => disk = 2
FreshWait == next # "expired"
Independent == b # "refused"
CanStart == b = "queued" => ENABLED StartB
=============================================================================
