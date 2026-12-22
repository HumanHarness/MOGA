------------------------- MODULE PreviewPlayback -------------------------
EXTENDS Naturals
CONSTANT Fault
VARIABLES head, last, wanted, playing, view, pending, retired, bad
vars == <<head,last,wanted,playing,view,pending,retired,bad>>
\* A 30 fps film. Start just after sample 56. 99 means no report
\* since playAt. wanted is the independent last report or deliberate move.
Init == /\ head = 56 /\ last = 99 /\ wanted = 56 /\ playing = TRUE
        /\ view = "drawn" /\ pending = 0 /\ retired = FALSE /\ bad = FALSE
Held == IF last = 99 THEN head ELSE last
Active == playing /\ view = "drawn"

\* preview-stage onMessage(time). Partition elapsed time at 1000/15 ms.
\* A report already in flight may arrive before a same-target loaded.
Time(f, ms) ==
    /\ last' = f /\ wanted' = f
    /\ head' = IF ms * 15 >= 1000 THEN f ELSE head
    /\ UNCHANGED <<playing,view,pending,retired>>

\* Playback effect, feedback.seek in the same batch, rewind, loop and ended.
Move(actual, goal, run) ==
    /\ head' = actual /\ wanted' = goal /\ playing' = run /\ last' = 99
    /\ UNCHANGED <<view,pending,retired>>
Pause == playing /\ Move(Held,wanted,FALSE)
Seek(f) == Move(IF Fault = "equal" /\ f = head THEN Held ELSE f, f, FALSE)
Play == ~playing /\ Move(head,head,TRUE)
Loop == Active /\ Move(0,0,TRUE)
End == Move(59,59,FALSE)

\* load/reload. Saturate at two outstanding loads (latest plus obsolete).
Load ==
    /\ view # "gone" /\ pending' = IF pending = 0 THEN 1 ELSE 2
    /\ UNCHANGED <<head,last,wanted,playing,view,retired,bad>>
\* reload clears drawnKey on switch. releaseStage/forget drops the port.
Leave(v) ==
    /\ view # "gone" /\ view' = v /\ pending' = IF v = "gone" THEN 0 ELSE 1
    /\ retired' = (retired \/ v = "gone")
    /\ last' = 99 /\ wanted' = head /\ UNCHANGED <<head,playing,bad>>
Mount ==
    /\ view = "gone" /\ view' = "new" /\ pending' = 1
    /\ UNCHANGED <<head,last,wanted,playing,retired,bad>>
\* onMessage(loaded) resumes only a drawn target at the held frame.
Loaded ==
    /\ pending' = 0 /\ view' = "drawn"
    /\ head' = IF Active /\ Fault # "sample" THEN Held ELSE head
    /\ last' = 99 /\ UNCHANGED <<wanted,playing,retired>>

\* Distinguishable late events only. Same-view time/ended have no play id.
\* Web echoes m.seq. Native carries it through the loader and checks it before forwarding.
Receive(kind, oldPort, obsolete, f, ms) ==
    LET late == oldPort \/ obsolete \/ (kind # "loaded" /\ ~Active)
        portOK == ~oldPort \/ Fault = "port"
        current == IF kind = "loaded" THEN view # "gone" /\ (~obsolete \/ Fault = "seq")
                   ELSE Active \/ Fault = "inactive"
    IN IF portOK /\ current
       THEN /\ CASE kind = "time" -> Time(f,ms)
                 [] kind = "ended" -> End
                 [] OTHER -> Loaded
            /\ bad' = (bad \/ late)
       ELSE UNCHANGED vars

Next == \/ \E f \in {56,57,58}, ms \in {33,67} : Receive("time",FALSE,FALSE,f,ms)
        \/ Receive("ended",FALSE,FALSE,0,0)
        \/ (Pause \/ Seek(head) \/ Seek(0) \/ Play \/ Loop) /\ UNCHANGED bad
        \/ Load \/ Leave("new") \/ Leave("gone") \/ Mount
        \/ pending > 0 /\ Receive("loaded",FALSE,FALSE,0,0)
        \/ pending = 2 /\ Receive("loaded",FALSE,TRUE,0,0)
        \/ retired /\ \E k \in {"time","loaded","ended"} : Receive(k,TRUE,FALSE,58,67)
Spec == Init /\ [][Next]_vars
HoldsFrame == Held = wanted
IgnoresLate == ~bad
=========================================================================
