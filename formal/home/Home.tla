----------------------------- MODULE Home -----------------------------
EXTENDS Naturals, Sequences
VARIABLES stack, pos, pending, shown
vars == <<stack, pos, pending, shown>>
Pages == {"home", "list", "pack", "itemA", "itemB"}
Details == {"pack", "itemA", "itemB"}
Init == /\ stack = <<"home">> /\ pos = 1 /\ pending = {} /\ shown = "home"
Load(p) == /\ shown' = IF p \in Details THEN "list" ELSE p
           /\ pending' = IF p \in Details THEN pending \cup {p} ELSE pending
Visit == /\ pos < 4
         /\ \E p \in Pages : /\ stack' = Append(SubSeq(stack,1,pos),p)
                             /\ pos' = pos+1 /\ Load(p)
Move == /\ UNCHANGED stack
        /\ pos' \in {pos-1,pos+1} \cap (1..Len(stack))
        /\ Load(stack[pos'])
Answer == /\ UNCHANGED <<stack,pos>>
          /\ \E p \in pending : /\ pending' = pending \ {p}
                                /\ shown' = IF p = stack[pos] THEN p ELSE shown
Next == Visit \/ Move \/ Answer
Matches == shown = stack[pos] \/ (shown = "list" /\ stack[pos] \in pending)
=======================================================================
