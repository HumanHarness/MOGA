--------------------------- MODULE FrameWrite ---------------------------
\* One name. Another device poll can take the callback before the writer
\* finishes polling. Only the callback knows whether mapping succeeded.
CONSTANTS WaitForMap, CheckPut
VARIABLES phase, mapped, file, remembered, lost
vars == <<phase, mapped, file, remembered, lost>>
Init == /\ phase = "idle" /\ mapped = "pending"
        /\ file = FALSE /\ remembered = FALSE /\ lost = FALSE
Keep == /\ phase = "idle" /\ ~remembered
        /\ phase' = "poll" /\ mapped' = "pending" /\ remembered' = TRUE
        /\ UNCHANGED <<file, lost>>
Callback == /\ phase \in {"poll", "encode"} /\ mapped = "pending"
            /\ mapped' \in {"ok", "failed"}
            /\ UNCHANGED <<phase, file, remembered, lost>>
PollDone == /\ phase = "poll" /\ phase' = "encode"
            /\ UNCHANGED <<mapped, file, remembered, lost>>
Finish == /\ phase = "encode" /\ (WaitForMap => mapped # "pending")
          /\ phase' = "idle"
          /\ file' \in (IF mapped = "ok" THEN BOOLEAN ELSE {FALSE})
          /\ remembered' = (~CheckPut \/ file')
          /\ lost' = (mapped = "pending")
          /\ UNCHANGED mapped
PrunedMiss == /\ phase = "idle" /\ file
              /\ file' = FALSE /\ remembered' = FALSE
              /\ UNCHANGED <<phase, mapped, lost>>
Next == Keep \/ Callback \/ PollDone \/ Finish \/ PrunedMiss
Spec == Init /\ [][Next]_vars
CallbackObserved == ~lost
Retryable == phase = "idle" => remembered = file
=============================================================================
