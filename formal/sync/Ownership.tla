---------------------------- MODULE Ownership ----------------------------
EXTENDS Naturals
CONSTANT Fault
\* One abandoned ask. The agreement and active marker precede the tools.
\* Each step can be the last before SIGKILL. A temporary file alone never
\* counts as the live record (ops/live-owner.ts and write-atomic.ts).
VARIABLES phase, base, marker, disk, created, uploaded
vars == <<phase, base, marker, disk, created, uploaded>>
Run == {"chat", "tool"}
Init == /\ phase = "baseTemp" /\ base = FALSE /\ marker = "none"
        /\ disk = {} /\ created = FALSE /\ uploaded = {}

SaveBase == /\ phase = "baseTemp" /\ base' = TRUE /\ phase' = "beginTemp"
            /\ UNCHANGED <<marker, disk, created, uploaded>>
Begin == /\ phase = "beginTemp" /\ marker' = "active" /\ phase' = "tools"
         /\ UNCHANGED <<base, disk, created, uploaded>>
Tool == /\ phase = "tools" /\ disk' = {"tool"} /\ phase' = "reply"
        /\ UNCHANGED <<base, marker, created, uploaded>>
WriteReply == /\ phase = "reply" /\ disk' = disk \cup {"chat"} /\ phase' = "endTemp"
              /\ UNCHANGED <<base, marker, created, uploaded>>
Replace == /\ phase \in {"endTemp", "truncated"} /\ marker' = "inventory"
           /\ phase' = "saved" /\ UNCHANGED <<base, disk, created, uploaded>>
\* Before: EPERM led to open("w"), with the body written only later.
Refuse == /\ phase = "endTemp" /\ phase' = IF Fault = "truncate" THEN "truncated" ELSE "failed"
          /\ marker' = IF Fault = "truncate" THEN "empty" ELSE marker
          /\ UNCHANGED <<base, disk, created, uploaded>>
Crash == /\ phase \in {"baseTemp","beginTemp","tools","reply","endTemp","saved","failed","truncated","clear"}
         /\ phase' = "down" /\ UNCHANGED <<base, marker, disk, created, uploaded>>
Damage == /\ phase = "down" /\ marker \in {"active","inventory"}
          /\ marker' = "bad" /\ UNCHANGED <<phase, base, disk, created, uploaded>>
Create == /\ phase = "down" /\ created = FALSE /\ marker = "inventory"
          /\ created' = TRUE /\ disk' = disk \cup {"mine"}
          /\ UNCHANGED <<phase, base, marker, uploaded>>
\* readCopy used to read a torn record as no record. Invalid records now
\* stop the sender. An interrupted save before rename leaves the old marker.
Restart == /\ phase = "down"
           /\ phase' = CASE marker = "empty" \/ (marker = "bad" /\ Fault = "ignore") -> "scan"
                         [] marker = "bad" -> "blocked"
                         [] marker = "none" -> "scan"
                         [] OTHER -> "recover"
           /\ UNCHANGED <<base, marker, disk, created, uploaded>>
\* No history and an empty room. Only paths missing from the finished
\* inventory survive recovery. The marker is cleared in a separate write.
Recover == /\ phase = "recover" /\ base /\ phase' = "clear"
           /\ disk' = IF marker = "inventory" /\ Fault # "aside" THEN disk \ Run ELSE {}
           /\ UNCHANGED <<base, marker, created, uploaded>>
Clear == /\ phase = "clear" /\ phase' = "scan" /\ marker' = "none"
         /\ UNCHANGED <<base, disk, created, uploaded>>
Scan == /\ phase = "scan" /\ phase' = "done" /\ uploaded' = disk
        /\ UNCHANGED <<base, marker, disk, created>>
Next == SaveBase \/ Begin \/ Tool \/ WriteReply \/ Replace \/ Refuse \/ Crash
        \/ Damage \/ Create \/ Restart \/ Recover \/ Clear \/ Scan
Spec == Init /\ [][Next]_vars
NoStaleWrite == uploaded \cap Run = {}
Personal == created /\ phase = "done" => "mine" \in uploaded
Recoverable == phase = "down" /\ disk \cap Run # {} /\ marker # "bad" => base /\ marker \in {"active","inventory"}
=============================================================================
