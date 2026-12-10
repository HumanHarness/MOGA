-------------------------- MODULE GeometryQueries --------------------------
EXTENDS Naturals, FiniteSets
CONSTANTS MatchSeq, Retire
VARIABLES issued, waiting, replies, requestDoc, doc, correct
vars == <<issued, waiting, replies, requestDoc, doc, correct>>
Init == /\ issued = 0 /\ waiting = 0 /\ replies = {}
        /\ requestDoc = [i \in 1..3 |-> 0] /\ doc = 0 /\ correct = TRUE
Ask == /\ issued < 3 /\ waiting = 0
       /\ issued' = issued + 1 /\ waiting' = issued'
       /\ replies' = replies \cup {issued'}
       /\ requestDoc' = [requestDoc EXCEPT ![issued'] = doc]
       /\ UNCHANGED <<doc, correct>>
Timeout == /\ waiting # 0 /\ waiting' = 0
           /\ UNCHANGED <<issued, replies, requestDoc, doc, correct>>
Switch == /\ doc < 2 /\ doc' = doc + 1
          /\ waiting' = IF Retire THEN 0 ELSE waiting
          /\ UNCHANGED <<issued, replies, requestDoc, correct>>
Deliver(i) ==
  LET accepted == waiting # 0 /\ (~MatchSeq \/ i = waiting) IN
    /\ replies' = replies \ {i}
    /\ waiting' = IF accepted THEN 0 ELSE waiting
    /\ correct' = (correct /\ (accepted => (i = waiting /\ requestDoc[i] = doc)))
    /\ UNCHANGED <<issued, requestDoc, doc>>
Next == Ask \/ Timeout \/ Switch \/ \E i \in replies: Deliver(i)
Spec == Init /\ [][Next]_vars
ReplyBelongsToSelection == correct
=============================================================================
