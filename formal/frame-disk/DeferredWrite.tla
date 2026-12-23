-------------------------- MODULE DeferredWrite --------------------------
EXTENDS Naturals
\* One write a paused view put off: memory was short, or every slot of the writer was
\* taken. Each draw tries it once more. A draw is due when the view was woken, or at the
\* next tick for a host that polls. idle counts the draws since anything changed.
\* Room may come and go before the woken view draws: after Tries waits spent in vain the
\* view is not woken for it again, but tries by itself a good while later (Later).
CONSTANTS Slots, Tries, Sleep, WriterWakes, Recheck, Later
VARIABLES phase, room, busy, idle, spent, written
vars == <<phase, room, busy, idle, spent, written>>
Init == /\ phase = "due" /\ room \in BOOLEAN /\ busy \in 0..Slots /\ idle = 0 /\ spent = 0 /\ written = FALSE
Free == busy < Slots
Try == /\ phase = "due"
       /\ IF room /\ Free THEN written' = TRUE /\ phase' = "done" /\ idle' = 0 /\ spent' = 0
          ELSE /\ written' = FALSE /\ idle' = (IF idle < 3 THEN idle + 1 ELSE idle)
               /\ phase' = IF ~Sleep THEN "due" ELSE IF ~Free THEN "full"
                           ELSE IF spent = Tries THEN "given up" ELSE "short"
               /\ spent' = IF phase' = "short" THEN spent + 1 ELSE spent
       /\ UNCHANGED <<room,busy>>
\* the wait is registered after the refusal: look once more, or miss what changed in between
Register == /\ phase \in {"short","full"}
            /\ phase' = IF Recheck /\ (IF phase = "short" THEN room ELSE Free) THEN "due"
                        ELSE IF phase = "short" THEN "forRoom" ELSE "forSlot"
            /\ idle' = IF phase' = "due" THEN 0 ELSE idle
            /\ UNCHANGED <<room,busy,spent,written>>
\* seconds pass: the one draw a view short of memory still makes
Wait == /\ Later /\ phase = "given up" /\ phase' = "due" /\ idle' = 0 /\ UNCHANGED <<room,busy,spent,written>>
Give == /\ ~room /\ room' = TRUE /\ idle' = 0
        /\ phase' = IF phase = "forRoom" THEN "due" ELSE phase
        /\ UNCHANGED <<busy,spent,written>>
Take == /\ room /\ room' = FALSE /\ idle' = 0 /\ UNCHANGED <<phase,busy,spent,written>>
End == /\ busy > 0 /\ busy' = busy - 1 /\ idle' = 0
       /\ phase' = IF phase = "forSlot" /\ WriterWakes THEN "due" ELSE phase
       /\ UNCHANGED <<room,spent,written>>
Next == Try \/ Register \/ Wait \/ Give \/ Take \/ End
Spec == Init /\ [][Next]_vars /\ WF_vars(Try) /\ WF_vars(Register) /\ WF_vars(Wait) /\ WF_vars(End)
\* nothing changed: the view draws once to find that out, then rests
Rests == idle <= 1
Writes == (<>[]room) => <>written
=========================================================================
