------------------------ MODULE TextEffects ------------------------
EXTENDS Naturals, Sequences, FiniteSets, TLC

\* core/node-edits.ts addNode, dropEffects and ops/tsx-nodes.ts writeTsxNodes.
\* The requested sequence is independent of the wires written by each edit.
CONSTANT Promote, MaxHistory
VARIABLES picked, doc, wanted, history
vars == <<picked, doc, wanted, history>>
Fx == {1, 2, 3}
Draw == 0
Bare == [layer |-> {"time", "pose", "words", "style"}, text |-> {},
         wires |-> [i \in {} |-> Draw], output |-> Draw]
Init == /\ picked = FALSE /\ doc = Bare /\ wanted = <<>> /\ history = <<>>
Save == history' = Append(history, <<doc, wanted>>)
Select == /\ picked' = ~picked /\ UNCHANGED <<doc, wanted, history>>
Add(i) ==
    /\ picked /\ i \notin DOMAIN doc.wires /\ Len(history) < MaxHistory
    /\ Save /\ UNCHANGED picked /\ wanted' = Append(wanted, i)
    /\ doc' = IF doc = Bare /\ ~Promote THEN doc
               ELSE [layer |-> {"time", "pose"}, text |-> {"words", "style"},
                     wires |-> doc.wires @@ (i :> doc.output), output |-> i]
Remove(i) ==
    LET bypass(v) == IF v = i THEN doc.wires[i] ELSE v
    IN /\ picked /\ i \in DOMAIN doc.wires /\ Len(history) < MaxHistory
       /\ Save /\ UNCHANGED picked
       /\ wanted' = SelectSeq(wanted, LAMBDA j : j # i)
       /\ doc' = [doc EXCEPT !.output = bypass(@),
                   !.wires = [k \in (DOMAIN doc.wires \ {i}) |-> bypass(doc.wires[k])]]
Undo ==
    /\ Len(history) > 0 /\ UNCHANGED picked
    /\ doc' = history[Len(history)][1]
    /\ wanted' = history[Len(history)][2]
    /\ history' = SubSeq(history, 1, Len(history)-1)
RejectSound == /\ picked /\ UNCHANGED vars
Next == Select \/ Undo \/ RejectSound \/ (\E i \in Fx : Add(i) \/ Remove(i))
Spec == Init /\ [][Next]_vars
Content == doc = Bare \/ (doc.layer = {"time", "pose"} /\ doc.text = {"words", "style"})
Chain == /\ DOMAIN doc.wires = {wanted[k] : k \in 1..Len(wanted)}
         /\ doc.output = IF Len(wanted) = 0 THEN Draw ELSE wanted[Len(wanted)]
         /\ \A k \in 1..Len(wanted) : doc.wires[wanted[k]] = IF k = 1 THEN Draw ELSE wanted[k-1]
UndoRestoresText == history = <<>> => doc = Bare
====================================================================
