--------------------------- MODULE Schedule ---------------------------
EXTENDS Naturals, Sequences, FiniteSets
CONSTANT Fault
\* The running month has two seats. A buys 12 months of 100, B one of
\* one. A precedes B by payment time (or order id on a tie). X buys
\* three extra seats for the running month. One owner never leaves.
VARIABLES clock, periods, paid, review, extra, invite
vars == <<clock,periods,paid,review,extra,invite>>
Init == /\ clock = 0 /\ periods = <<>> /\ paid = {} /\ review = {}
        /\ extra = FALSE /\ invite = "none"
Taken == IF invite \in {"open","joined"} THEN 2 ELSE 1
Active == IF clock = 0 THEN 2 ELSE IF periods = <<>> THEN 0
          ELSE IF Head(periods) = "B" THEN (IF clock = 1 THEN 1 ELSE 0)
          ELSE IF clock < 13 THEN 100 ELSE IF "B" \in paid /\ clock = 13 THEN 1 ELSE 0
Seats == IF Fault = "Early" /\ "B" \in paid THEN 1
         ELSE IF clock = 0 /\ extra THEN 5 ELSE Active
Post(o) ==
  LET late == (o = "X" /\ clock > 0) \/ (o = "A" /\ clock > 0 /\ "B" \in paid)
      conflict == late \/ (o = "B" /\ Taken > 1)
      insert == IF o = "A" /\ "B" \in paid /\ Fault # "Arrival"
                THEN <<"A","B">> ELSE Append(periods,o)
  IN /\ o \notin paid \cup review /\ invite # "sending"
     /\ IF conflict
        THEN /\ review' = review \cup {o} /\ UNCHANGED <<paid,periods,extra>>
        ELSE /\ paid' = paid \cup {o} /\ UNCHANGED review
             /\ periods' = IF o = "X" THEN periods ELSE insert
             /\ extra' = (extra \/ o = "X")
     /\ UNCHANGED <<clock,invite>>
Invite == /\ invite = "none" /\ Active > 1
          /\ ("B" \notin paid \/ Fault = "Overbook")
          /\ invite' = "sending"
Finish == /\ invite = "sending" /\ invite' \in {"open","none"}
Accept == /\ invite = "open" /\ invite' = "joined"
Tick == /\ clock < 14 /\ clock' = clock + 1
        /\ UNCHANGED <<periods,paid,review,extra,invite>>
Next == \/ (\E o \in {"A","B","X"} : Post(o))
        \/ ((Invite \/ Finish \/ Accept) /\ UNCHANGED <<clock,periods,paid,review,extra>>)
        \/ Tick
Spec == Init /\ [][Next]_vars
Correct == /\ paid \cap review = {}
           /\ periods = (IF "A" \in paid THEN <<"A">> ELSE <<>>) \o (IF "B" \in paid THEN <<"B">> ELSE <<>>)
           /\ ("B" \in paid => Taken = 1)
           /\ (clock = 0 => Seats = (IF "X" \in paid THEN 5 ELSE 2))
           /\ (clock > 0 => Seats = Active)
           /\ ({"A","B"} \subseteq paid /\ clock \in 1..12 => Seats = 100)
           /\ ({"A","B"} \subseteq paid /\ clock = 13 => Seats = 1)
=======================================================================
