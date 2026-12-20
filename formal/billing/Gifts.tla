----------------------------- MODULE Gifts -----------------------------
EXTENDS Billing

\* One owner/name, two concurrent staff calls. Time is partitioned at
\* until. A retry after release sees the existing organization. Rejected
\* requests (including non-staff calls) and duplicate events stutter.
VARIABLES holder, made, source, before, delivered, snapshot
gvars == <<vars,holder, made, source, before, delivered, snapshot>>
Kinds == {"missing","finite","forever","expired","revoked","paid","deleted"}
State(k) == CASE k = "missing" -> "pending"
              [] k = "deleted" -> "deleted"
              [] k \in {"expired","revoked"} -> "suspended"
              [] OTHER -> "active"
Start == /\ Init
         /\ holder = None /\ made = 0 /\ source = "missing"
         /\ before = "pending" /\ delivered = FALSE /\ snapshot = "missing"
Set(k) == /\ before' = State(source) /\ source' = k
Exists == source \notin {"missing","deleted"}
Staff == People
Claim(p) == /\ p \in Staff /\ holder = None /\ holder' = p
            /\ UNCHANGED <<made,source,before,delivered,snapshot>>
Finish(p) == /\ holder = p /\ holder' = None
             /\ IF source = "missing"
                THEN /\ made' = made + 1 /\ \E k \in {"finite","forever"} : Set(k)
                ELSE UNCHANGED <<made,source,before>>
             /\ UNCHANGED <<delivered,snapshot>>
ReadPlan == /\ Exists /\ snapshot' = source
            /\ UNCHANGED <<holder,made,source,before,delivered>>
WritePlan == /\ Exists /\ snapshot = source /\ source # "paid"
             /\ \E k \in {"finite","forever","revoked"} : Set(k)
             /\ UNCHANGED <<holder,made,delivered,snapshot>>
Expire == /\ source = "finite" /\ Set("expired")
          /\ UNCHANGED <<holder,made,delivered,snapshot>>
Pay == /\ Exists /\ ~delivered /\ Set("paid") /\ delivered' = TRUE
       /\ UNCHANGED <<holder,made,snapshot>>
Remove == /\ Exists /\ Set("deleted")
          /\ UNCHANGED <<holder,made,delivered,snapshot>>
Step == \/ \E p \in People \cup {Owner} : Claim(p)
        \/ \E p \in People : Finish(p)
        \/ ReadPlan \/ WritePlan \/ Expire \/ Pay \/ Remove
GiftSpec == Start /\ [][Step /\ UNCHANGED vars]_gvars
GiftOK == /\ holder \in Staff \cup {None}
          /\ source \in Kinds /\ made = (IF source = "missing" THEN 0 ELSE 1)
          /\ State(source) \in ORG[before]
          /\ (delivered => source \in {"paid","deleted"})
          /\ (source \in {"expired","revoked"} =>
                Allows[State(source)] = {"read","billing","delete"})
          /\ ("write" \in Allows[State(source)] => source \in {"finite","forever","paid"})
          /\ (before = "deleted" => source = "deleted")
=============================================================================
