---------------------------- MODULE ProjectMirror ----------------------------
EXTENDS Naturals
CONSTANT Bug
\* Start inside mirrorQueue.drain with A's first close in flight. B's edit
\* arrives before A either closes, fails quota, or exceeds the reply deadline.
VARIABLES savedB, a, b, held, expired, next, disk, installed
vars == <<savedB, a, b, held, expired, next, disk, installed>>
Init == /\ savedB = FALSE /\ a = "closing" /\ b = "queued" /\ held = TRUE /\ expired = FALSE
        /\ next = "none" /\ disk = 0 /\ installed = FALSE
\* A caller timing out cannot settle an OPFS close.
Timeout == /\ a = "closing" /\ ~expired /\ expired' = TRUE
           /\ held' = IF Bug = "unlock" THEN FALSE ELSE held
           /\ UNCHANGED <<savedB,a,b,next,disk,installed>>
\* Another edit or recursive removal in A has its own receipt.
Edit == /\ expired /\ held /\ next = "none"
        /\ next' = IF Bug = "reuse" THEN "expired" ELSE "waiting"
        /\ UNCHANGED <<savedB,a,b,held,expired,disk,installed>>
Finish(ok) == /\ a = "closing"
              /\ a' = IF ok THEN "stored" ELSE "parked"
              /\ disk' = IF ok THEN 1 ELSE disk
              /\ UNCHANGED <<savedB,b,held,expired,next,installed>>
Replace == /\ next = "waiting" /\ (a # "closing" \/ Bug = "overtake")
           /\ disk' = 2 /\ installed' = TRUE /\ next' = "done"
           /\ UNCHANGED <<savedB,a,b,held,expired>>
\* mirrorQueue.pump starts B while A is in close. The receipt consults
\* B's progress even if the tab's leave guard is still set for A.
StartB == /\ b = "queued" /\ (Bug # "serial" \/ a # "closing")
          /\ b' = "writing" /\ UNCHANGED <<savedB,a,held,expired,next,disk,installed>>
CloseB == /\ b = "writing" /\ b' = "stored" /\ savedB' = TRUE
          /\ UNCHANGED <<a,held,expired,next,disk,installed>>
\* A job or turn must carry its own write through completion, even without a reader.
ReplyB == /\ ((b = "stored") \/ (Bug = "empty" /\ b = "writing"))
          /\ b' = IF Bug = "global" /\ a = "parked" THEN "refused" ELSE "ok"
          /\ UNCHANGED <<savedB,a,held,expired,next,disk,installed>>
Release == /\ held /\ a # "closing" /\ b = "ok" /\ next # "waiting"
           /\ held' = FALSE /\ UNCHANGED <<savedB,a,b,expired,next,disk,installed>>
Next == Timeout \/ Edit \/ Finish(TRUE) \/ Finish(FALSE) \/ Replace
        \/ StartB \/ CloseB \/ ReplyB \/ Release \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
LockHeld == a = "closing" => held
Latest == installed => disk = 2
FreshWait == next # "expired"
Independent == b # "refused"
BackgroundDurable == b = "ok" => savedB
CanStart == b = "queued" => ENABLED StartB
=============================================================================
