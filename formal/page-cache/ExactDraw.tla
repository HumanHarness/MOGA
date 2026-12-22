---------------------------- MODULE ExactDraw ----------------------------
EXTENDS Naturals
\* engine/src/bin/moga-gpu.rs. A page can fail on any exact draw.
\* Observe the decision to read back or encode before advancing to the next frame.
CONSTANT Defer
VARIABLES next, failed, sent, done, reported
vars == <<next, failed, sent, done, reported>>
Init == /\ next = 0 /\ failed = 3 /\ sent = 0 /\ done = FALSE /\ reported = FALSE
Draw == /\ ~done /\ next < 3
        /\ failed' \in IF failed < 3 THEN {failed} ELSE {next, 3}
        /\ done' = (failed' < 3 /\ ~Defer)
        /\ sent' = IF done' THEN sent ELSE sent + 1
        /\ next' = next + 1 /\ UNCHANGED reported
Finish == /\ next = 3 /\ ~done /\ done' = TRUE /\ reported' = TRUE
          /\ UNCHANGED <<next, failed, sent>>
Spec == Init /\ [][Draw \/ Finish \/ (done /\ UNCHANGED vars)]_vars
WholeFrames == sent <= failed
StopAtError == failed < 3 => (done /\ ~reported /\ next = failed + 1)
Complete == reported => (sent = 3 /\ failed = 3)
========================================================================
