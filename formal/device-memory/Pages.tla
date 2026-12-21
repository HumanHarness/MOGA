------------------------------- MODULE Pages -------------------------------
EXTENDS Naturals, FiniteSets
CONSTANT SharedSlot
\* All three renders need the emergency place. The encoder is reserved before
\* publishing. No child starts until validation. Withdrawal returns both.
P == {1,2,3}
VARIABLES phase, retries, enc
vars == <<phase,retries,enc>>
Holders == {i \in P: phase[i] = "run"}
Markers == {i \in P: phase[i] \in {"publish","run","dead"}}
Init == /\ phase = [i \in P |-> "wait"]
        /\ retries = [i \in P |-> 1]
        /\ enc = {}
Start(i) == /\ phase[i]="wait"
            /\ enc'=enc \cup {i}
            /\ phase'=[phase EXCEPT ![i]="publish"]
            /\ UNCHANGED retries
Check(i) == /\ phase[i]="publish"
            /\ IF ~SharedSlot \/ Markers={i}
               THEN /\ phase'=[phase EXCEPT ![i]="run"]
                    /\ UNCHANGED <<retries,enc>>
               ELSE /\ phase'=[phase EXCEPT ![i]=IF retries[i]>0 THEN "wait" ELSE "done"]
                    /\ retries'=[retries EXCEPT ![i]=IF @>0 THEN @-1 ELSE 0]
                    /\ enc'=enc \ {i}
End(i) == /\ phase[i] # "done"
          /\ phase'=[phase EXCEPT ![i]="done"]
          /\ enc'=enc \ {i}
          /\ UNCHANGED retries
Crash(i) == /\ phase[i] \in {"publish","run"}
            /\ phase'=[phase EXCEPT ![i]="dead"]
            /\ enc'=enc \ {i}
            /\ UNCHANGED retries
Next == \E i \in P: Start(i) \/ Check(i) \/ End(i) \/ Crash(i)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
OneEmergency == Cardinality(Holders)<=1
NoWaitHolding == enc = {i \in P: phase[i] \in {"publish","run"}}
Drained == <>((\A i \in P: phase[i]="done") /\ enc={} /\ Markers={})
=============================================================================
