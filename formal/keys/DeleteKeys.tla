------------------------ MODULE DeleteKeys ------------------------
\* ops/registry/tsx-timeline.ts and core/tsx-time.ts guard deletion together.
EXTENDS Integers
CONSTANT Fault
VARIABLES reason, curve, picked, doc, phase
vars == <<reason, curve, picked, doc, phase>>

\* Two properties in one request. The first always loses its sole key.
\* The second can start before local zero, or lack a zero key altogether.
Original == [tiny |-> "key", frames |-> curve, rest |-> "unset"]
Init == /\ reason \in {"ok", "locked", "stale", "expression", "missing"}
        /\ curve \in {{-30, 0, 30}, {30, 60}}
        /\ picked \in (SUBSET curve) \ {{}}
        /\ doc = Original
        /\ phase = "ready"

Left == curve \ picked
Clear == Left = {}
CanDelete == /\ reason = "ok" \/ Fault = reason
             /\ ~Clear \/ 0 \in curve \/ Fault = "guess"
Result == [tiny |-> "4e-7", frames |-> Left,
           rest |-> IF ~Clear THEN "unset"
                    ELSE IF Fault = "first" THEN "negative" ELSE "zero"]
Delete == /\ phase = "ready"
          /\ IF CanDelete
                THEN /\ doc' = Result /\ phase' = "done"
                ELSE /\ doc' = IF Fault = "partial" THEN [doc EXCEPT !.tiny = "4e-7"] ELSE doc
                     /\ phase' = "refused"
Undo == /\ phase = "done" /\ phase' = "undone" /\ doc' = Original
Redo == /\ phase = "undone" /\ phase' = "done" /\ doc' = Result
Next == /\ UNCHANGED <<reason, curve, picked>>
        /\ (Delete \/ Undo \/ Redo \/ (phase = "refused" /\ UNCHANGED <<doc, phase>>))
Spec == Init /\ [][Next]_vars
Atomic == (reason # "ok" \/ (picked = curve /\ 0 \notin curve)) => doc = Original
Restored == phase = "undone" => doc = Original
Exact == phase = "done" =>
  /\ doc.tiny = "4e-7"
  /\ doc.frames = curve \ picked
  /\ doc.rest = IF picked = curve THEN "zero" ELSE "unset"
==================================================================
