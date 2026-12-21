----------------------------- MODULE MoveContent -----------------------------
EXTENDS Naturals
CONSTANT CheckContent
\* All replacements keep the original ids and frame windows. A split copies the
\* target subtree, trimming changes it and a full overwrite deletes it.
VARIABLES changed, outcome, action
Clips == {"source", "target", "far"}
Init == /\ changed = {}
        /\ outcome = "held"
        /\ action \in {"trim", "split", "delete", "free"}
Reads == IF action = "free" THEN {"source"} ELSE {"source", "target"}
Remote == /\ outcome = "held"
          /\ \E c \in Clips \ changed : changed' = changed \cup {c}
          /\ UNCHANGED <<action, outcome>>
Release == /\ outcome = "held"
           /\ outcome' = IF CheckContent /\ changed \cap Reads # {} THEN "refused" ELSE "written"
           /\ UNCHANGED <<action, changed>>
Spec == Init /\ [][Remote \/ Release]_<<changed, outcome, action>>
KeepReplacement == outcome = "written" => "source" \notin changed /\ (action = "free" \/ "target" \notin changed)
AllowUnrelated == outcome = "refused" => "source" \in changed \/ (action # "free" /\ "target" \in changed)
==============================================================================
