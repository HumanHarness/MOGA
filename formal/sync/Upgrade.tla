------------------------------ MODULE Upgrade ------------------------------
EXTENDS Naturals
CONSTANT Fault
\* A and B used one sequence before exclusive admission. A reached the
\* room and its answer was lost. B is durable only on the second disk.
\* mine: the copy names no process, so its id lived only in its process (0.3.0, #2642) and what landed is its own.
VARIABLES sockets, log, phase, owner, disk, aside, pending, updated, same, mine
vars == <<sockets, log, phase, owner, disk, aside, pending, updated, same, mine>>
Init == /\ sockets \in 0..2 /\ log \in BOOLEAN /\ same \in BOOLEAN
        /\ mine \in BOOLEAN /\ (mine => same)
        /\ phase = "old" /\ owner = "none" /\ updated = FALSE
        /\ disk = IF same THEN "A" ELSE "B"
        /\ aside = "none" /\ pending = TRUE
Wake == /\ phase = "old" /\ phase' = "ready"
        /\ UNCHANGED <<owner,sockets,log,disk,aside,pending,updated,same,mine>>
Hello == /\ phase = "ready"
         /\ LET trusts == (Fault = "sockets" /\ sockets < 2) \/ (Fault = "log" /\ log)
                admit == updated \/ trusts \/ Fault = "legacy" \/ (mine /\ Fault # "stranded")
            IN /\ phase' = IF ~admit THEN "refused" ELSE IF trusts \/ ~updated THEN "replace" ELSE "keep"
               /\ owner' = IF admit THEN "client" ELSE IF Fault = "seat" THEN "stale" ELSE "none"
         /\ UNCHANGED <<sockets,log,disk,aside,pending,updated,same,mine>>
Update == /\ phase = "refused" /\ updated' = TRUE /\ phase' = "ready"
          /\ UNCHANGED <<sockets,log,owner,disk,aside,pending,same,mine>>
Keep == /\ phase = "keep" /\ phase' = "replace"
        /\ aside' = IF aside = "none" \/ Fault = "overwrite" THEN disk ELSE aside
        /\ UNCHANGED <<sockets,log,owner,disk,pending,updated,same,mine>>
Replace == /\ phase = "replace" /\ disk' = "A" /\ phase' = "written"
           /\ UNCHANGED <<sockets,log,owner,aside,pending,updated,same,mine>>
Settle == /\ phase = "written" /\ pending' = FALSE /\ phase' = "done" /\ owner' = "none"
          /\ UNCHANGED <<sockets,log,disk,aside,updated,same,mine>>
Crash == /\ phase \in {"keep","replace","written"} /\ phase' = "ready"
         /\ sockets' = 0 /\ owner' = "none" /\ log' \in {FALSE,log}
         /\ UNCHANGED <<disk,aside,pending,updated,same,mine>>
Next == Wake \/ Hello \/ Update \/ Keep \/ Replace \/ Settle \/ Crash
Spec == Init /\ [][Next]_vars
Safe == same \/ disk = "B" \/ aside = "B"
Free == phase \in {"refused","done"} => owner = "none"
Served == mine => phase # "refused"
Settled == ~pending => (phase = "done" /\ disk = "A")
=============================================================================
