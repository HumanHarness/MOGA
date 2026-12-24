----------------------------- MODULE Change -----------------------------
EXTENDS Naturals
CONSTANT Fault
\* One subscription order sells 0. Changes 1 then 2 are paid for, and each is
\* delivered until it is answered. A delivery first moves the space (hub/space.ts),
\* then D1's row for the order (hub/billing-webhook.ts): sold is what the space holds, row
\* what D1 says. Any delivery may stop between the two, or run beside the other.
\* Change c happened at time c. A renewal, later than both, may reach the space first.
Changes == {1,2}
Max == 3
VARIABLES sold, row, got, pc, read, cuts, renewed
vars == <<sold,row,got,pc,read,cuts,renewed>>
Init == /\ sold = 0 /\ row = 0 /\ got = {} /\ cuts = 0 /\ renewed = FALSE
        /\ pc = [c \in Changes |-> "sent"] /\ read = [c \in Changes |-> 0]
\* before: a change older than the renewal was stale
Applies(c) == c \notin got /\ c > sold /\ ~(Fault = "Late" /\ renewed)
Deliver(c) ==
  /\ pc[c] \in {"sent","answered"}
  /\ sold' = IF Applies(c) THEN c ELSE sold
  /\ got' = IF Applies(c) THEN got \cup {c} ELSE got
  /\ read' = [read EXCEPT ![c] = IF Fault = "Own" THEN c ELSE sold']
  \* before: only the delivery that moved the space wrote D1
  /\ pc' = [pc EXCEPT ![c] = IF Fault = "Once" /\ ~Applies(c) THEN "answered" ELSE "write"]
  /\ UNCHANGED <<row,cuts,renewed>>
Write(c) ==
  /\ pc[c] = "write" /\ row' = read[c]
  /\ pc' = [pc EXCEPT ![c] = IF Fault = "Blind" THEN "answered" ELSE "check"]
  /\ UNCHANGED <<sold,got,read,cuts,renewed>>
Check(c) ==
  /\ pc[c] = "check"
  /\ read' = [read EXCEPT ![c] = IF Fault = "Own" THEN c ELSE sold]
  /\ pc' = [pc EXCEPT ![c] = IF read'[c] = read[c] THEN "answered" ELSE "write"]
  /\ UNCHANGED <<sold,row,got,cuts,renewed>>
Cut(c) ==
  /\ pc[c] \in {"write","check"} /\ cuts < Max /\ cuts' = cuts + 1
  /\ pc' = [pc EXCEPT ![c] = "sent"]
  /\ UNCHANGED <<sold,row,got,read,renewed>>
\* before: a person's renewal took what D1's row says
Renew == /\ sold' = (IF Fault = "Row" THEN row ELSE sold) /\ renewed' = TRUE
         /\ UNCHANGED <<row,got,pc,read,cuts>>
Finish(c) == (pc[c] = "sent" /\ Deliver(c)) \/ Write(c) \/ Check(c)
Next == Renew \/ \E c \in Changes : Deliver(c) \/ Write(c) \/ Check(c) \/ Cut(c)
Spec == Init /\ [][Next]_vars /\ \A c \in Changes : WF_vars(Finish(c))
\* the newest change that reached the space is what they have
Kept == \A c \in got : sold >= c
Answered == \A c \in Changes : pc[c] = "answered"
Same == Answered => (sold = 2 /\ row = sold)
Ends == <>(row = 2)
========================================================================
