---------------------------- MODULE Fence ----------------------------
EXTENDS Naturals, Sequences
CONSTANT Fault
\* One shared document, two independent fields. Lease already cancelled.
\* Commit order survives shifts in the injected clock. A gap loses proof.
VARIABLES history, gap, clock, sent, stage, copy, marked, shown, starts
vars == <<history,gap,clock,sent,stage,copy,marked,shown,starts>>
Init == /\ history = <<>> /\ gap = FALSE /\ clock = 0 /\ sent = {}
        /\ stage = "running" /\ copy = FALSE /\ marked = FALSE
        /\ shown = FALSE /\ starts = 0
Fields == {history[i][1] : i \in DOMAIN history}
Edit == /\ stage = "running" /\ Len(history) < 4
        /\ \E writer \in {"tool","person"} : history' = Append(history, <<writer,clock>>)
        /\ UNCHANGED <<gap,clock,sent,stage,copy,marked,shown,starts>>
Shift == /\ stage = "running" /\ clock' \in 0..2
         /\ UNCHANGED <<history,gap,sent,stage,copy,marked,shown,starts>>
Gap == /\ stage = "running" /\ gap' = TRUE
       /\ UNCHANGED <<history,clock,sent,stage,copy,marked,shown,starts>>
\* live-copy.flush: only independent files may leave without the lease.
Flush == /\ stage = "running" /\ ~gap /\ Len(history) > 0
         /\ history[Len(history)][1] = "person"
         /\ ~\E i \in DOMAIN history : history[i][1] = "tool" /\ (Fault # "clock" \/ history[i][2] # 1)
         /\ sent' = sent \cup Fields
         /\ UNCHANGED <<history,gap,clock,stage,copy,marked,shown,starts>>
\* Fences: save local bytes, mark unknown ownership, then restore the
\* person's field only with a continuous chain. Crashes retry from active.
Keep == /\ stage = "running" /\ Len(history) > 0 /\ stage' = "saved" /\ copy' = TRUE
        /\ UNCHANGED <<history,gap,clock,sent,marked,shown,starts>>
Mark == /\ stage = "saved" /\ stage' = "marked" /\ marked' = gap
        /\ UNCHANGED <<history,gap,clock,sent,copy,shown,starts>>
Restore == /\ stage = "marked" /\ stage' = "done" /\ shown' = marked
           /\ sent' = sent \cup (IF gap THEN {} ELSE Fields \cap {"person"})
           /\ UNCHANGED <<history,gap,clock,copy,marked,starts>>
Restart == /\ stage # "running" /\ starts < 3 /\ starts' = starts + 1
           /\ stage' = IF stage = "done" THEN "done" ELSE "saved"
           /\ shown' = (marked /\ copy /\ Fault # "memory")
           /\ UNCHANGED <<history,gap,clock,sent,copy,marked>>
Move == /\ stage = "done" /\ copy /\ copy' = FALSE
        /\ marked' = FALSE /\ shown' = FALSE
        /\ UNCHANGED <<history,gap,clock,sent,stage,starts>>
Spec == Init /\ [][Edit \/ Shift \/ Gap \/ Flush \/ Keep \/ Mark \/ Restore \/ Restart \/ Move]_vars
Safe == "tool" \notin sent
Personal == stage = "done" /\ ~gap /\ "person" \in Fields => "person" \in sent
Review == stage = "done" => shown = (gap /\ copy)
=============================================================================
