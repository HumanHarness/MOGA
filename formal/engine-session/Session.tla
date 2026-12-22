------------------------------ MODULE Session ------------------------------
EXTENDS Naturals
CONSTANT Fault
\* A still was in flight when its engine exited. A second caller can already
\* be waiting for the permit. The complete answer may trail the exit event.
VARIABLES engine, reply, queued, stage, restarted, duplicate
vars == <<engine, reply, queued, stage, restarted, duplicate>>
Init == /\ engine = "running" /\ reply = "buffered" /\ queued = "waiting"
        /\ stage = "private" /\ restarted = FALSE /\ duplicate = FALSE
Exit == /\ engine = "running" /\ engine' = "exited"
        /\ reply' = IF Fault = "discard" /\ reply = "buffered" THEN "lost" ELSE reply
        /\ UNCHANGED <<queued, stage, restarted, duplicate>>
Read == /\ reply = "buffered" /\ reply' = "delivered"
        /\ UNCHANGED <<engine, queued, stage, restarted, duplicate>>
Close == /\ engine = "exited" /\ reply # "buffered" /\ engine' = "closed"
         /\ UNCHANGED <<reply, queued, stage, restarted, duplicate>>
Acquire == /\ queued = "waiting" /\ reply = "delivered"
           /\ queued' = IF engine = "running" THEN "old" ELSE IF engine = "exited" /\ Fault = "reuse" THEN "dead" ELSE "fresh"
           /\ UNCHANGED <<engine, reply, stage, restarted, duplicate>>
Publish == /\ queued \in {"old","fresh"} /\ stage = "private"
           /\ stage' \in {"page","file"}
           /\ UNCHANGED <<engine, reply, queued, restarted, duplicate>>
Pipe == /\ queued \in {"old","fresh"}
        /\ LET retry == ~restarted /\ (stage = "private" \/ Fault = "repeat")
           IN /\ queued' = IF retry THEN "fresh" ELSE "failed"
              /\ restarted' = (restarted \/ retry)
              /\ duplicate' = (retry /\ (stage # "private"))
        /\ UNCHANGED <<engine, reply, stage>>
Cancel == /\ queued # "cancelled" /\ queued' = "cancelled"
          /\ UNCHANGED <<engine, reply, stage, restarted, duplicate>>
Spec == Init /\ [][Exit \/ Read \/ Close \/ Acquire \/ Publish \/ Pipe \/ Cancel]_vars
Drain == reply # "lost"
Live == queued # "dead"
Once == ~duplicate
=============================================================================
