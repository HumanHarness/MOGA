------------------------------ MODULE Reconnect ------------------------------
EXTENDS Naturals, FiniteSets
CONSTANTS CheckVersion, UseOrigin, Drain
VARIABLES head, listing, history, seen, tabs, pin, made, pending, ended, wrong
vars == <<head, listing, history, seen, tabs, pin, made, pending, ended, wrong>>
\* Two original compositions. The original A moves twice, A is reused by
\* a third composition, and finally the original is deleted.
Original(v) == <<"A","B","C","C","">>[v]
Names(v) == ({"D",Original(v)} \ {""}) \cup IF v>=4 THEN {"A"} ELSE {}
Init == /\ head=1 /\ listing=0 /\ history=0 /\ seen=1 /\ tabs={"A","D"} /\ pin="A"
        /\ made=0 /\ pending=0 /\ ended=0 /\ wrong=FALSE
Advance == /\ head<5 /\ head'=head+1
           /\ UNCHANGED <<listing,history,seen,tabs,pin,made,pending,ended,wrong>>
Read == /\ listing'=head /\ history'=0
        /\ UNCHANGED <<head,seen,tabs,pin,made,pending,ended,wrong>>
Reply == /\ listing>0 /\ history'=head
         /\ UNCHANGED <<head,listing,seen,tabs,pin,made,pending,ended,wrong>>
Apply == /\ history>0 /\ (~CheckVersion \/ (history=listing /\ listing=head))
         /\ LET target == IF ~UseOrigin /\ pin \in Names(listing) THEN pin ELSE Original(history)
                next == IF target \in Names(listing) THEN target ELSE ""
            IN /\ pin'=next /\ tabs'=IF pin \in tabs THEN (tabs \ {pin}) \cup ({next} \ {""}) ELSE tabs
         /\ seen'=listing /\ listing'=0 /\ history'=0
         \* A confirmed deletion refuses outstanding edits. Merely hiding the tab cannot end them.
         /\ pending'=IF pin'="" THEN 0 ELSE pending
         /\ ended'=IF pin'="" THEN made ELSE ended
         /\ UNCHANGED <<head,made,wrong>>
Edit == /\ pin \in tabs /\ made<2 /\ made'=made+1 /\ pending'=pending+1
        /\ UNCHANGED <<head,listing,history,seen,tabs,pin,ended,wrong>>
Close == /\ pin \in tabs /\ tabs'=tabs \ {pin} /\ pending'=IF Drain THEN pending ELSE 0
         /\ UNCHANGED <<head,listing,history,seen,pin,made,ended,wrong>>
Reopen == /\ pin # "" /\ tabs'=tabs \cup {pin}
          /\ UNCHANGED <<head,listing,history,seen,pin,made,pending,ended,wrong>>
Answer == /\ pending>0 /\ pin \in Names(head) /\ (~UseOrigin \/ pin=Original(head))
          /\ pending'=pending-1 /\ ended'=ended+1 /\ wrong'=(wrong \/ pin # Original(head))
          /\ UNCHANGED <<head,listing,history,seen,tabs,pin,made>>
Next == Advance \/ Read \/ Reply \/ Apply \/ Edit \/ Close \/ Reopen \/ Answer
Spec == Init /\ [][Next]_vars
Current == pin=Original(seen) /\ tabs \subseteq Names(seen) /\ "D" \in tabs
NoLoss == pending+ended=made /\ (pending>0 => pin # "")
RightFile == ~wrong
=============================================================================
