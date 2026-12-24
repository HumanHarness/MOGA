------------------------------- MODULE Pages -------------------------------
EXTENDS Naturals, FiniteSets
CONSTANT SharedSlot
\* Ordinary room is spent. Two videos and a still need the emergency page, and
\* each video the one place for an export's ffmpeg too. The encoder is reserved before
\* publishing. No child starts until validation. Withdrawal returns both.
\* A drawn video keeps its encoder's reservation until its sound is written.
P == {1,2,3}
Videos == {1,2}
VARIABLES phase, retries, enc
vars == <<phase,retries,enc>>
Holders == {i \in P: phase[i] = "run"}
Markers == {i \in P: phase[i] \in {"publish","run","dead"}}
Init == /\ phase = [i \in P |-> "wait"]
        /\ retries = [i \in P |-> 1]
        /\ enc = {}
Refuse(i) == /\ phase'=[phase EXCEPT ![i]=IF retries[i]>0 THEN "wait" ELSE "done"]
             /\ retries'=[retries EXCEPT ![i]=IF @>0 THEN @-1 ELSE 0]
Start(i) == /\ phase[i]="wait"
            /\ IF i \in Videos /\ enc # {}
               THEN Refuse(i) /\ UNCHANGED enc
               ELSE /\ enc'=IF i \in Videos THEN {i} ELSE enc
                    /\ phase'=[phase EXCEPT ![i]="publish"]
                    /\ UNCHANGED retries
Check(i) == /\ phase[i]="publish"
            /\ IF ~SharedSlot \/ Markers={i}
               THEN /\ phase'=[phase EXCEPT ![i]="run"]
                    /\ UNCHANGED <<retries,enc>>
               ELSE /\ Refuse(i)
                    /\ enc'=enc \ {i}
\* The pages go back before the sound is written. Nothing is asked for again.
Sound(i) == /\ i \in Videos /\ phase[i]="run"
            /\ phase'=[phase EXCEPT ![i]="sound"]
            /\ UNCHANGED <<retries,enc>>
End(i) == /\ phase[i] # "done"
          /\ phase'=[phase EXCEPT ![i]="done"]
          /\ enc'=enc \ {i}
          /\ UNCHANGED retries
Crash(i) == /\ phase[i] \in {"publish","run","sound"}
            /\ phase'=[phase EXCEPT ![i]="dead"]
            /\ enc'=enc \ {i}
            /\ UNCHANGED retries
Next == \E i \in P: Start(i) \/ Check(i) \/ Sound(i) \/ End(i) \/ Crash(i)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
OneEmergency == Cardinality(Holders)<=1
OneEncoder == Cardinality(enc)<=1
\* In particular a video that is drawn always has the memory to write its sound.
NoWaitHolding == enc = {i \in Videos: phase[i] \in {"publish","run","sound"}}
Drained == <>((\A i \in P: phase[i]="done") /\ enc={} /\ Markers={})
=============================================================================
