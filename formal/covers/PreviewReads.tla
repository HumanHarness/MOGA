---- MODULE PreviewReads ----
EXTENDS Naturals
CONSTANTS SeekOnQuery, ReloadForAnyComponent
Frames == {0, 1, 2}
NoQuery == 3
Components == {"used", "unused"}
VARIABLES playhead, shown, queued, lastEdit, reload
vars == <<playhead, shown, queued, lastEdit, reload>>

Init == /\ playhead = 0 /\ shown = 0 /\ queued = NoQuery
        /\ lastEdit = "none" /\ reload = FALSE

Seek(f) == /\ f # playhead /\ playhead' = f /\ shown' = f
           /\ UNCHANGED <<queued, lastEdit, reload>>

(* The Studio queues hit requests. The requested time was current when the
   request was made. Other seeks may reach the stage before its turn. *)
QueueHit == /\ queued = NoQuery /\ queued' = playhead
            /\ UNCHANGED <<playhead, shown, lastEdit, reload>>

AnswerHit == /\ queued \in Frames /\ queued' = NoQuery
             /\ shown' = IF SeekOnQuery THEN queued ELSE shown
             /\ UNCHANGED <<playhead, lastEdit, reload>>

(* A document with a known component dependency. A reload is observable
   work independently of whether the compositor shows a blank frame. *)
Edit(c) == /\ lastEdit' = c
           /\ reload' = (ReloadForAnyComponent \/ c = "used")
           /\ UNCHANGED <<playhead, shown, queued>>

Next == QueueHit \/ AnswerHit \/ (\E f \in Frames : Seek(f)) \/ (\E c \in Components : Edit(c))
Spec == Init /\ [][Next]_vars
ShowsPlayhead == shown = playhead
ReloadMatchesDependency == reload = (lastEdit = "used")
====
