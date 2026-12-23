----------------------------- MODULE Replay -----------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Fault
\* Two pending prepaid orders for one month and one seat each. Order 0
\* was paid before migration. Order 3 buys extra seats up to time 1.
VARIABLES ledger, months, committed, ack, seatEnd, clock, seen, draining
vars == <<ledger,months,committed,ack,seatEnd,clock,seen,draining>>
Init == /\ ledger = {} /\ committed = {} /\ ack = {} /\ months = 0
        /\ seatEnd = 0 /\ clock = 0 /\ seen = {} /\ draining = FALSE
Post(i,event,result) ==
  LET eligible == (i # 0 \/ Fault = "OldPaid") /\ (i # 3 \/ clock < 1)
      fresh == eligible /\ (IF Fault = "ByEvent" THEN <<i,event>> \notin seen ELSE i \notin ledger)
  IN /\ IF result = "abort"
        THEN /\ ledger' = IF Fault = "Partial" /\ fresh THEN ledger \cup {i} ELSE ledger
             /\ UNCHANGED <<committed,months,seatEnd,seen,ack>>
        ELSE /\ ledger' = IF fresh THEN ledger \cup {i} ELSE ledger
             /\ seen' = IF Fault = "ByEvent" THEN seen \cup {<<i,event>>} ELSE seen
             /\ committed' = IF i \in {1,2} THEN committed \cup {i} ELSE committed
             /\ months' = IF fresh /\ i # 3 THEN months + 1 ELSE months
             /\ seatEnd' = IF fresh /\ i = 3 THEN (IF Fault = "Extend" THEN 2 ELSE 1) ELSE seatEnd
             /\ ack' = IF result = "lost" THEN ack ELSE ack \cup {i}
     /\ UNCHANGED <<clock,draining>>
Restart == /\ seen' = {} /\ ack' = {}
           /\ ledger' = IF Fault = "Forget" THEN {} ELSE ledger
           /\ UNCHANGED <<months,committed,clock,seatEnd,draining>>
Tick == /\ clock < 2 /\ clock' = clock + 1
        /\ UNCHANGED <<ledger,months,committed,seen,ack,seatEnd,draining>>
Drain == /\ draining' = TRUE
         /\ UNCHANGED <<ledger,months,committed,seen,ack,seatEnd,clock>>
Finish == /\ draining /\ \E i \in {1,2} \ ack : Post(i,1,"ok")
Next == \/ /\ ~draining
           /\ \/ \E i \in 0..3, event \in {1,2}, result \in {"abort","lost","ok"} : Post(i,event,result)
              \/ Restart \/ Tick \/ Drain
        \/ Finish
Spec == Init /\ [][Next]_vars /\ WF_vars(Drain) /\ WF_vars(Finish)
Exact == /\ ledger \cap {1,2} = committed /\ months = Cardinality(committed)
         /\ 0 \notin ledger
         /\ seatEnd = (IF 3 \in ledger THEN 1 ELSE 0)
         /\ (clock >= 1 => seatEnd <= clock)
Complete == <>(committed = {1,2})
========================================================================
