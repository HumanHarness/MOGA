---------------------------- MODULE MonitorView ----------------------------
(* The preview through this computer's monitor view. A choice asks for a load; the loader answers with the view chosen
   when it asked the server; the stage installs the newest load's answer, and keeps the frames it draws, in memory and
   on disk, under a stamp that names the view they left through. A kept frame is shown again as it is. *)
EXTENDS Naturals
CONSTANTS Views, Last,
          StampsView,  \* the stamp of the frames kept names the view (Stage::restamp)
          Loads,       \* a choice loads the preview again (studio/features/monitor-view.tsx)
          DropsOld     \* a load's answer is taken only while it is the newest asked
VARIABLES chosen, asked, answers, drawnBy, memory, disk, showing
vars == <<chosen, asked, answers, drawnBy, memory, disk, showing>>

None == "none"
Choices == Views \cup {None}
Stamp(v) == IF StampsView THEN v ELSE None

Init == /\ chosen = None /\ asked = 0 /\ answers = {}
        /\ drawnBy = None /\ memory = {} /\ disk = {} /\ showing = None

Choose(v) == /\ v # chosen /\ asked < Last
             /\ chosen' = v
             /\ asked' = IF Loads THEN asked + 1 ELSE asked
             /\ UNCHANGED <<answers, drawnBy, memory, disk, showing>>

\* the server reads the choice as it stands when the loader asks, which may be a later one than the load's
Answer(n) == /\ n \in 1..asked /\ \A a \in answers : a.n # n
             /\ answers' = answers \cup {[n |-> n, view |-> chosen]}
             /\ UNCHANGED <<chosen, asked, drawnBy, memory, disk, showing>>

\* another stamp lets the frames in memory go
Install(a) == /\ a.view # drawnBy
              /\ (DropsOld => a.n = asked)
              /\ drawnBy' = a.view
              /\ memory' = IF Stamp(a.view) = Stamp(drawnBy) THEN memory ELSE {}
              /\ UNCHANGED <<chosen, asked, answers, disk, showing>>

\* one film frame: shown as kept in memory, else read back from disk, else drawn and kept in both
Draw == LET s == Stamp(drawnBy)
            kept == {f \in memory \cup disk : f.stamp = s}
        IN /\ \/ \E f \in kept : showing' = f.view /\ memory' = memory \cup {f} /\ disk' = disk
              \/ /\ kept = {}
                 /\ showing' = drawnBy
                 /\ memory' = memory \cup {[stamp |-> s, view |-> drawnBy]}
                 /\ disk' = disk \cup {[stamp |-> s, view |-> drawnBy]}
           /\ UNCHANGED <<chosen, asked, answers, drawnBy>>

Next == \/ \E v \in Choices : Choose(v)
        \/ \E n \in 1..Last : Answer(n)
        \/ \E a \in answers : Install(a)
        \/ Draw
Spec == Init /\ [][Next]_vars /\ WF_vars(Draw)
        /\ \A n \in 1..Last : WF_vars(Answer(n))
        /\ WF_vars(\E a \in answers : Install(a))

\* what is kept in memory left through the view drawn now
MemoryIsTheViews == \A f \in memory : f.view = drawnBy
\* once choosing stops, the preview shows the view the chip names
Settles == <>[](showing = chosen)
=============================================================================
