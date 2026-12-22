-------------------------- MODULE Splice --------------------------
EXTENDS Naturals
\* studio/features/graph-surface.tsx, studio/features/graph-gesture.ts,
\* ops/tsx-nodes.ts and ops/history.ts. Versions stand for distinct edits.
CONSTANTS LateRelease, KeepPartial, Leak
VARIABLES phase, bound, chain, places, head
vars == <<phase, bound, chain, places, head>>
Init == /\ phase = "idle" /\ bound = FALSE /\ chain = 0 /\ places = 0 /\ head = 0
Grant == /\ phase \in {"idle", "cancelled"} /\ head < 2
         /\ phase' = "held" /\ bound' = TRUE /\ UNCHANGED <<chain, places, head>>
Cancel == /\ phase = "held" /\ phase' = "cancelled" /\ bound' = Leak
          /\ UNCHANGED <<chain, places, head>>
Release == /\ phase \in {"held", "cancelled"}
           /\ phase' = IF phase = "held" THEN "writing" ELSE "idle"
           /\ bound' = FALSE
           /\ chain' = IF phase = "held" \/ LateRelease THEN head + 1 ELSE head
           /\ UNCHANGED <<places, head>>
Finish == /\ phase = "writing" /\ phase' = "idle" /\ UNCHANGED bound
          /\ \/ /\ head' = chain /\ places' = chain /\ UNCHANGED chain
             \/ /\ chain' = (IF KeepPartial THEN chain ELSE head) /\ UNCHANGED <<places, head>>
Next == Grant \/ Cancel \/ Release \/ Finish
Spec == Init /\ [][Next]_vars
Paired == phase = "writing" \/ (chain = head /\ places = head)
Released == bound = (phase = "held")
===================================================================
