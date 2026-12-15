------------------------ MODULE Refactor ------------------------
\* A structural operation and another copy's two attribute writes, made
\* from one revision. Only an explicit rename or reparent changes the
\* identity's path. A deletion, even followed by reuse, ends its life.
\* A fresh join takes the room after both deliveries. Transport retries
\* and held syntax are checked in Room and Tsx respectively.
EXTENDS Naturals
CONSTANT Policy
VARIABLES kind, done, target, birth, x, sibling, route, restarted, fresh
vars == <<kind, done, target, birth, x, sibling, route, restarted, fresh>>
Moves == {"rename", "move", "sourceReuse"}
Init ==
  /\ kind \in Moves \cup {"order", "delete", "replace", "reuse"}
  /\ done = {}
  /\ target = "original"
  /\ birth = 1
  /\ x = 0
  /\ sibling = 0
  /\ route = FALSE
  /\ restarted = FALSE
  /\ fresh = <<>>

Structural ==
  /\ "structure" \notin done
  /\ done' = done \cup {"structure"}
  /\ target' = CASE kind \in Moves -> "destination"
                  [] kind = "delete" -> "gone"
                  [] kind = "replace" -> "destination"
                  [] OTHER -> "original"
  /\ birth' = IF kind = "order" THEN birth ELSE 2
  /\ route' = ((kind \in Moves /\ ~(kind = "sourceReuse" /\ Policy = "skipOccupied")) \/ (Policy = "guess" /\ kind = "replace"))
  /\ x' = IF kind = "order" \/ (kind \in Moves /\ Policy # "stale" /\ ~(restarted /\ Policy = "lostOverlay")) THEN x ELSE 0
  /\ UNCHANGED <<kind, sibling, restarted, fresh>>

Write ==
  /\ "edit" \notin done
  /\ done' = done \cup {"edit"}
  /\ sibling' = 1
  /\ x' = IF (target = "original" /\ (birth = 1 \/ Policy = "ignoreBirth"))
             \/ (target = "destination" /\ route /\ Policy # "noRoute" /\ ~(restarted /\ Policy = "lostOverlay"))
          THEN 1 ELSE x
  /\ UNCHANGED <<kind, target, birth, route, restarted, fresh>>

\* The remaining writer can restart between hearing its peer and sending.
Restart ==
  /\ done \in {{"structure"},{"edit"}}
  /\ ~restarted
  /\ restarted' = TRUE
  /\ UNCHANGED <<kind, done, target, birth, x, sibling, route, fresh>>

Join ==
  /\ done = {"structure","edit"} /\ fresh = <<>>
  /\ fresh' = <<target, x, sibling>>
  /\ UNCHANGED <<kind, done, target, birth, x, sibling, route, restarted>>
Spec == Init /\ [][Structural \/ Write \/ Restart \/ Join]_vars
Kept == fresh # <<>> => (fresh[3] = 1 /\ (kind \in Moves \cup {"order"} => fresh[2] = 1))
Distinct == fresh # <<>> /\ kind \in {"replace", "reuse", "delete"} => fresh[2] = 0
=================================================================
