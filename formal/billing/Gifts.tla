----------------------------- MODULE Gifts -----------------------------
EXTENDS Billing

\* One owner/name, two concurrent staff calls. Time is partitioned at
\* until. A retry after release sees the existing organization. Rejected
\* requests (including non-staff calls) and duplicate events stutter.
VARIABLES waiting, published, holder, made, source, before, checkout, snapshot
gvars == <<vars,waiting,published,holder, made, source, before, checkout, snapshot>>
Kinds == {"missing","finite","forever","expired","revoked","paid","deleted"}
State(k) == CASE k = "missing" -> "pending"
              [] k = "deleted" -> "deleted"
              [] k \in {"expired","revoked"} -> "suspended"
              [] OTHER -> "active"
Start == /\ Init
         /\ waiting = {} /\ published = {}
         /\ holder = None /\ made = 0 /\ source = "missing"
         /\ before = "pending" /\ checkout = "idle" /\ snapshot = "missing"
Set(k) == /\ before' = State(source) /\ source' = k
Exists == source \notin {"missing","deleted"}
Staff == People
\* Each p is a distinct request token. Claim includes the duplicate check.
Claim(p) == /\ p \in Staff /\ holder = None /\ holder' = p
            /\ p \notin waiting /\ source = "missing" /\ published = {}
            /\ waiting' = waiting \cup {p}
            /\ UNCHANGED <<published,made,source,before,checkout,snapshot>>
Timeout(ms) == /\ holder # None
               /\ holder' = IF ms >= 300000 THEN None ELSE holder
               /\ UNCHANGED <<waiting,published,made,source,before,checkout,snapshot>>
\* WorkOS returns. Only the live token can pass the final check after
\* publishing the pending profile. Later retries now see that profile.
Publish(p) == /\ p \in waiting /\ holder = p
              /\ published' = published \cup {p}
              /\ UNCHANGED <<waiting,holder,made,source,before,checkout,snapshot>>
Finish(p) == /\ p \in waiting /\ waiting' = waiting \ {p}
             /\ holder' = IF holder = p THEN None ELSE holder
             /\ IF p \in published
                THEN /\ made' = made + 1 /\ \E k \in {"finite","forever"} : Set(k)
                ELSE UNCHANGED <<made,source,before>>
             /\ UNCHANGED <<published,checkout,snapshot>>
ReadPlan == /\ Exists /\ snapshot' = source
            /\ UNCHANGED <<waiting,published,holder,made,source,before,checkout>>
WritePlan == /\ Exists /\ snapshot = source /\ source # "paid"
             /\ \E k \in {"finite","forever","revoked"} : Set(k)
             /\ UNCHANGED <<waiting,published,holder,made,checkout,snapshot>>
Expire == /\ source = "finite" /\ Set("expired")
          /\ UNCHANGED <<waiting,published,holder,made,checkout,snapshot>>
\* A suspended organization retains order 2. Staff edits keep that
\* predecessor. A checkout names it even if a gift becomes active.
OpenCheckout == /\ State(source) = "suspended" /\ checkout = "idle"
                /\ checkout' \in {"subscription","prepaid"}
                /\ UNCHANGED <<waiting,published,holder,made,source,before,snapshot>>
Current == IF checkout = "paid" THEN 3 ELSE 2
Receive(incoming,origin) ==
    /\ Exists /\ checkout # "idle"
    /\ IF origin = Current /\ incoming = 3
       THEN /\ Set("paid") /\ checkout' = "paid"
       ELSE UNCHANGED <<source,before,checkout>>
    /\ UNCHANGED <<waiting,published,holder,made,snapshot>>
\* Old renewals, a delayed change to 2, and the fresh checkout or its retry.
Deliver == Receive(1,0) \/ Receive(2,1) \/ Receive(4,2) \/ Receive(3,2)
Remove == /\ Exists /\ Set("deleted")
          /\ UNCHANGED <<waiting,published,holder,made,checkout,snapshot>>
Step == \/ \E p \in People \cup {Owner} : Claim(p)
        \/ \E p \in People : Publish(p) \/ Finish(p)
        \/ \E ms \in {299999,300000,300001} : Timeout(ms)
        \/ ReadPlan \/ WritePlan \/ Expire \/ OpenCheckout \/ Deliver \/ Remove
\* A late completion cannot release a successor's token.
SafeRelease == [][(waiting' # waiting /\ holder \in waiting' /\ holder \in waiting)
                   => holder' = holder]_gvars
FreshWins == [][(Receive(3,2) /\ Current = 2) => source' = "paid"]_gvars
OldStaysOut == [][(Receive(1,0) \/ Receive(2,1) \/ Receive(4,2)) => UNCHANGED <<source,checkout>>]_gvars
GiftSpec == Start /\ [][Step /\ UNCHANGED vars]_gvars
GiftOK == /\ holder \in Staff \cup {None}
          /\ (holder # None => holder \in waiting)
          /\ Cardinality(published) <= 1
          /\ (published # {} => holder \in published \cup {None})
          /\ source \in Kinds /\ made = (IF source = "missing" THEN 0 ELSE 1)
          /\ State(source) \in ORG[before]
          /\ (checkout = "paid" => source \in {"paid","deleted"})
          /\ (source \in {"expired","revoked"} =>
                Allows[State(source)] = {"read","billing","delete"})
          /\ ("write" \in Allows[State(source)] => source \in {"finite","forever","paid"})
          /\ (before = "deleted" => source = "deleted")
=============================================================================
