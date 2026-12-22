---- MODULE Shared ----
EXTENDS Naturals
\* One free unit, after a single window reserve. One engine and one Node isolate.
\* phase 1 is an immutable named intent, 2 a validated scan, 3 a grant,
\* 4 a retired grant still visible until unlink, 5 a dead owner's marker.
VARIABLES phase, online, settled
vars == <<phase,online,settled>>
P == {1,2}
Init == /\ phase = [i \in P |-> 0] /\ online = P /\ settled = FALSE
Publish(i) == /\ phase[i]=0 /\ i \in online /\ (~settled \/ i=1)
              /\ phase'=[phase EXCEPT ![i]=1] /\ UNCHANGED <<online,settled>>
Scan(i) == /\ phase[i]=1
           /\ phase'=[phase EXCEPT ![i]=IF phase[3-i]=0 /\ i \in online THEN 2 ELSE 0]
           /\ UNCHANGED <<online,settled>>
Grant(i) == /\ phase[i]=2 /\ i \in online
            /\ phase'=[phase EXCEPT ![i]=3] /\ UNCHANGED <<online,settled>>
Retire(i) == /\ phase[i] \in {1,2,3} /\ (~settled \/ i=2)
             /\ phase'=[phase EXCEPT ![i]=4] /\ UNCHANGED <<online,settled>>
Clean(i) == /\ phase[i] \in {4,5} /\ phase'=[phase EXCEPT ![i]=0]
            /\ UNCHANGED <<online,settled>>
Disrupt(i) == /\ ~settled
              /\ (\/ /\ online'=online \ {i} /\ UNCHANGED phase
                  \/ /\ phase[i] # 0 /\ phase'=[phase EXCEPT ![i]=5] /\ UNCHANGED online)
              /\ UNCHANGED settled
Quiet == /\ ~settled /\ settled'=TRUE /\ online'=P /\ UNCHANGED phase
Next == Quiet \/ (\E i \in P: Publish(i) \/ Scan(i) \/ Grant(i) \/ Retire(i) \/ Clean(i) \/ Disrupt(i))
Spec == Init /\ [][Next]_vars /\ WF_vars(Quiet)
        /\ (\A i \in P: WF_vars(Publish(i)) /\ WF_vars(Scan(i)) /\ WF_vars(Grant(i))
                          /\ WF_vars(Retire(i)) /\ WF_vars(Clean(i)))
NoOverlap == ~(phase[1]=3 /\ phase[2]=3)
Progress == <>[](phase[1]=3 /\ phase[2]=0)
====
