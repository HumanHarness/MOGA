------------------------------ MODULE Billing ------------------------------
(***************************************************************************)
(* An organization's lifecycle as its payments move it (hub/org-life.ts, *)
(* hub/space.ts applyOrgEvent, hub/orgs.ts).                               *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. Every move is one of ORG's (Moves): the table at the top of         *)
(*     org-life.ts, the same here.                                         *)
(*  2. An organization is never usable unpaid (NeverUnpaid): active,       *)
(*     canceling or past_due only with an order paying for it.             *)
(*  3. A deleted organization never comes back (DeletedStays), whatever    *)
(*     Waffo delivers late, twice or out of order.                         *)
(*  4. A deleted organization has nobody in it (NobodyInDeleted).          *)
(*  5. Only an open organization takes someone new: everyone but its       *)
(*     owner joined while it allowed invitations (JoinedWhileOpen).        *)
(*                                                                         *)
(* Waffo sends any event for any order it sold, any number of times, in   *)
(* any order; the Hub applies each one as applyOrgEvent does: an event     *)
(* for another order than the one paying now is old unless the            *)
(* organization waits for one (pending, suspended), and a move outside     *)
(* ORG is refused (moveOrg throws).                                        *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
    Owner,         \* the person who made it
    People,        \* everyone else who could join
    Orders,        \* the orders its owner may buy, in a whole run
    CreateActive,  \* TRUE: a new organization starts active, unpaid (before: any account made one, free)
    Table,         \* TRUE: a move outside ORG is refused (moveOrg)
    Teardown       \* TRUE: deleting it lets every member go

States == {"pending", "active", "canceling", "past_due", "suspended", "deleted"}
ORG == [pending   |-> {"pending", "active", "deleted"},
        active    |-> {"active", "canceling", "past_due", "suspended", "deleted"},
        canceling |-> {"canceling", "active", "suspended", "deleted"},
        past_due  |-> {"past_due", "active", "canceling", "suspended", "deleted"},
        suspended |-> {"suspended", "active", "deleted"},
        deleted   |-> {"deleted"}]
Allows == [pending   |-> {"billing", "delete"},
           active    |-> {"read", "write", "invite", "billing", "delete"},
           canceling |-> {"read", "write", "invite", "billing", "delete"},
           past_due  |-> {"read", "write", "billing", "delete"},
           suspended |-> {"read", "billing", "delete"},
           deleted   |-> {}]
Working == {"active", "canceling", "past_due"}
Events == {"activated", "renewed", "recovered", "uncanceled", "canceling", "past_due", "canceled"}

\* orgOnEvent
OnEvent(from, e) ==
    CASE e \in {"activated", "renewed", "recovered", "uncanceled"} -> "active"
      [] e = "canceling" -> "canceling"
      [] e = "past_due" -> "past_due"
      [] e = "canceled" -> IF from = "pending" THEN "pending" ELSE "suspended"

None == 0

VARIABLES
    st,       \* its state
    prev,     \* its state before the last step
    members,  \* who is in it
    joined,   \* everyone who joined while it allowed invitations
    order,    \* the order paying for it now (None: none yet)
    sold,     \* the orders its owner bought
    sent      \* what Waffo has sent: <<order, event>>, delivered any number of times

vars == <<st, prev, members, joined, order, sold, sent>>

Init ==
    /\ st = IF CreateActive THEN "active" ELSE "pending"
    /\ prev = st
    /\ members = {Owner}
    /\ joined = {}
    /\ order = None
    /\ sold = {}
    /\ sent = {}

\* the owner pays: a checkout for a new order, while billing is allowed
Buy(o) ==
    /\ "billing" \in Allows[st]
    /\ o \notin sold
    /\ sold' = sold \cup {o}
    /\ sent' = sent \cup {<<o, "activated">>}
    /\ UNCHANGED <<st, prev, members, joined, order>>

\* Waffo says something about an order it sold
Say(o, e) ==
    /\ o \in sold
    /\ sent' = sent \cup {<<o, e>>}
    /\ UNCHANGED <<st, prev, members, joined, order, sold>>

\* the Hub applies a delivery as applyOrgEvent does
Apply(o, e) ==
    /\ <<o, e>> \in sent
    /\ LET old == order # None /\ order # o /\ st \notin {"pending", "suspended"}
           to == OnEvent(st, e)
       IN IF old \/ (Table /\ to \notin ORG[st]) \/ (Table /\ st = "deleted")
          THEN UNCHANGED vars
          ELSE /\ st' = to
               /\ prev' = st
               /\ order' = o
               /\ UNCHANGED <<members, joined, sold, sent>>

\* its paid period ends (a canceled one, or a failed charge after the grace days)
PeriodOver ==
    /\ st \in Working
    /\ st' = "suspended"
    /\ prev' = st
    /\ UNCHANGED <<members, joined, order, sold, sent>>

\* its owner deletes it (or, pending for 7 days, the Hub does)
Delete ==
    /\ st # "deleted"
    /\ st' = "deleted"
    /\ prev' = st
    /\ members' = IF Teardown THEN {} ELSE members
    /\ UNCHANGED <<joined, order, sold, sent>>

Join(p) ==
    /\ "invite" \in Allows[st]
    /\ p \notin members
    /\ members' = members \cup {p}
    /\ joined' = joined \cup {p}
    /\ UNCHANGED <<st, prev, order, sold, sent>>

Leave(p) ==
    /\ p \in members
    /\ members' = members \ {p}
    /\ UNCHANGED <<st, prev, joined, order, sold, sent>>

Next ==
    \/ \E o \in Orders : Buy(o)
    \/ \E o \in Orders, e \in Events : Say(o, e) \/ Apply(o, e)
    \/ PeriodOver
    \/ Delete
    \/ \E p \in People : Join(p) \/ Leave(p)

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ st \in States /\ prev \in States
    /\ members \subseteq People \cup {Owner}
    /\ order \in Orders \cup {None}
    /\ sold \subseteq Orders

Moves == st \in ORG[prev]
NeverUnpaid == st \in Working => order # None
DeletedStays == prev = "deleted" => st = "deleted"
NobodyInDeleted == st = "deleted" => members = {}
JoinedWhileOpen == members \ {Owner} \subseteq joined
=============================================================================
