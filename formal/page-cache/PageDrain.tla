---------------------------- MODULE PageDrain ----------------------------
EXTENDS Naturals
\* A clean EOF can arrive on either side of a writer step. Assume successful
\* writes, no pruning and no external kill. Repeated names share a file.
CONSTANT JoinWriter
VARIABLES baked, saved, eof, exited
vars == <<baked, saved, eof, exited>>
Init == /\ baked = {} /\ saved = {} /\ eof = FALSE /\ exited = FALSE
Bake == /\ ~eof /\ \E n \in 1..3 : baked' = baked \cup {n}
        /\ UNCHANGED <<saved, eof, exited>>
Write == /\ ~exited /\ \E n \in baked \ saved : saved' = saved \cup {n}
         /\ UNCHANGED <<baked, eof, exited>>
Stop == /\ ~eof /\ eof' = TRUE /\ UNCHANGED <<baked, saved, exited>>
Exit == /\ eof /\ ~exited /\ (~JoinWriter \/ saved = baked)
        /\ exited' = TRUE /\ UNCHANGED <<baked, saved, eof>>
Next == Bake \/ Write \/ Stop \/ Exit \/ (exited /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Write) /\ WF_vars(Exit)
Drained == exited => saved = baked
Terminates == eof ~> exited
========================================================================
