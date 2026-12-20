---------------------------- MODULE Ownership ----------------------------
EXTENDS Naturals
CONSTANT Fault
\* One abandoned ask. The agreement and active marker precede the tools.
\* Each step can be the last before SIGKILL. A temporary file alone never
\* counts as the live record (ops/live-owner.ts and write-atomic.ts).
VARIABLES phase, base, marker, disk, created, uploaded, proof, review
vars == <<phase, base, marker, disk, created, uploaded, proof, review>>
Run == {"chat", "tool"}
Init == /\ phase = "baseTemp" /\ base = FALSE /\ marker = "none"
        /\ disk = {} /\ created = FALSE /\ uploaded = {} /\ proof = FALSE /\ review = {}

SaveBase == /\ phase = "baseTemp" /\ base' = TRUE /\ phase' = "beginTemp"
            /\ UNCHANGED <<marker, disk, created, uploaded, proof, review>>
Begin == /\ phase = "beginTemp" /\ marker' = "active" /\ phase' = "tools"
         /\ UNCHANGED <<base, disk, created, uploaded, proof, review>>
Tool == /\ phase = "tools" /\ disk' = {"tool"} /\ phase' = "reply"
        /\ UNCHANGED <<base, marker, created, uploaded, proof, review>>
WriteReply == /\ phase = "reply" /\ disk' = disk \cup {"chat"} /\ phase' = "endTemp"
              /\ UNCHANGED <<base, marker, created, uploaded, proof, review>>
Replace == /\ phase \in {"endTemp", "truncated"} /\ marker' = "inventory"
           /\ phase' = "saved" /\ UNCHANGED <<base, disk, created, uploaded, proof, review>>
\* Before: EPERM led to open("w"), with the body written only later.
Refuse == /\ phase = "endTemp" /\ phase' = IF Fault = "truncate" THEN "truncated" ELSE "failed"
          /\ marker' = IF Fault = "truncate" THEN "empty" ELSE marker
          /\ UNCHANGED <<base, disk, created, uploaded, proof, review>>
Crash == /\ phase \in {"baseTemp","beginTemp","tools","reply","endTemp","saved","failed","truncated","clear"}
         /\ phase' = "down" /\ UNCHANGED <<base, marker, disk, created, uploaded, proof, review>>
Damage == /\ phase = "down" /\ marker \in {"active","inventory"}
          /\ marker' = "bad" /\ UNCHANGED <<phase, base, disk, created, uploaded, proof, review>>
\* A personal creation after either crash. A direct edit and a tool
\* discovered by a later outside scan have no proof of authorship.
Create == /\ phase = "down" /\ ~created /\ marker \in {"active","inventory"}
          /\ created' = TRUE /\ disk' = disk \cup {"mine"}
          /\ proof' \in (IF marker = "inventory" THEN {TRUE} ELSE BOOLEAN)
          /\ UNCHANGED <<phase, base, marker, uploaded, review>>
\* readCopy used to read a torn record as no record. Invalid records now
\* stop the sender. An interrupted save before rename leaves the old marker.
Restart == /\ phase = "down"
           /\ phase' = CASE marker = "empty" \/ (marker = "bad" /\ Fault = "ignore") -> "scan"
                         [] marker = "bad" -> "blocked"
                         [] marker = "none" -> "scan"
                         [] OTHER -> "recover"
           /\ UNCHANGED <<base, marker, disk, created, uploaded, proof, review>>
\* A matching independent creation or absence from the final inventory
\* permits upload. Unknown bytes stay in the local copy for review.
Allowed == IF marker = "inventory" \/ proof THEN {"mine"} ELSE {}
Recover == /\ phase = "recover" /\ base /\ phase' = "clear"
           /\ disk' = CASE Fault = "aside" -> {}
                         [] Fault = "outside" -> disk
                         [] OTHER -> disk \cap Allowed
           /\ review' = IF Fault = "silent" THEN {} ELSE review \cup (disk \ disk')
           /\ UNCHANGED <<base, marker, created, uploaded, proof>>
Clear == /\ phase = "clear" /\ phase' = "scan" /\ marker' = "none"
         /\ UNCHANGED <<base, disk, created, uploaded, proof, review>>
Scan == /\ phase = "scan" /\ phase' = "done" /\ uploaded' = disk
        /\ UNCHANGED <<base, marker, disk, created, proof, review>>
Next == SaveBase \/ Begin \/ Tool \/ WriteReply \/ Replace \/ Refuse \/ Crash
        \/ Damage \/ Create \/ Restart \/ Recover \/ Clear \/ Scan
Spec == Init /\ [][Next]_vars
NoStaleWrite == uploaded \cap Run = {}
Personal == created /\ phase = "done" =>
               IF proof THEN "mine" \in uploaded ELSE "mine" \in review
Review == phase = "clear" /\ created /\ marker = "active" /\ ~proof =>
            "mine" \in review /\ "mine" \notin disk
Recoverable == phase = "down" /\ disk \cap Run # {} /\ marker # "bad" => base /\ marker \in {"active","inventory"}
=============================================================================
