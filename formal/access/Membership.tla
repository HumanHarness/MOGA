------------------------- MODULE Membership -------------------------
(* #1579. One member has a copy in each of two rooms. A room turn
   accepts a change, sends an update or checks a removal notice.
   Notices can be delayed or missed. A new invitation restores access.
   Here the membership change is the Hub's decision, not the time of
   the upstream WorkOS event. Messages already in flight are outside. *)
CONSTANT Policy
Rooms == {"active", "passive"}
VARIABLES member, connected, notices, violation
vars == <<member, connected, notices, violation>>

Init == /\ member = TRUE /\ connected = Rooms /\ notices = {}
        /\ violation = "none"

Remove == /\ member /\ member' = FALSE /\ notices' = Rooms
          /\ UNCHANGED <<connected, violation>>

Invite == /\ ~member /\ member' = TRUE
          /\ UNCHANGED <<connected, notices, violation>>

Join(r) == /\ member /\ r \notin connected
           /\ connected' = connected \cup {r}
           /\ UNCHANGED <<member, notices, violation>>

Notice(r) ==
  /\ r \in notices
  /\ notices' = notices \ {r}
  /\ connected' = IF member /\ Policy # "blind" THEN connected ELSE connected \ {r}
  /\ violation' = IF member /\ r \in (connected \ connected') THEN "rejoined" ELSE violation
  /\ UNCHANGED member

(* Sending to a passive copy requires a check even if it never writes. *)
Turn(r, direction) ==
  /\ r \in connected
  /\ LET allowed == member \/ Policy = direction
     IN /\ connected' = IF allowed THEN connected ELSE connected \ {r}
        /\ violation' = IF ~member /\ allowed THEN direction ELSE violation
  /\ UNCHANGED <<member, notices>>

Next == Remove \/ Invite \/ \E r \in Rooms :
          Join(r) \/ Notice(r) \/ Turn(r, "write") \/ Turn(r, "receive")

Spec == Init /\ [][Next]_vars
NoWrite == violation # "write"
NoDelivery == violation # "receive"
KeepRejoined == violation # "rejoined"
=====================================================================
