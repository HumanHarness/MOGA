------------------------------ MODULE Audit ------------------------------
\* The audit trail: each action recorded first in the space of whoever did it (hub/space-audit.ts), then copied to
\* D1's global trail, which MOGA reads (docs/decisions/hub.md#audit). The space numbers each record and sends what D1
\* has not taken by its alarm, a moment after the action, and again until it does; a send can be lost, arrive twice or
\* after a later one. Two guards, each a constant so a config can turn one off:
\*   Outbox  the space keeps what D1 has not taken and sends it again
\*   Dedupe  D1 keeps a record once by its space and number (INSERT … ON CONFLICT (src, seq) DO NOTHING)
EXTENDS Naturals, FiniteSets

CONSTANTS MaxRecords, MaxLoss, Outbox, Dedupe

VARIABLES made, owed, msgs, d1, lost

vars == <<made, owed, msgs, d1, lost>>

\* d1: how many copies of each record the global trail holds
Init == made = 0 /\ owed = {} /\ msgs = {} /\ d1 = [r \in 1..MaxRecords |-> 0] /\ lost = 0

\* an action is done and recorded in the doer's space, owed to D1
Record ==
  /\ made < MaxRecords
  /\ made' = made + 1
  /\ owed' = owed \cup {made + 1}
  /\ UNCHANGED <<msgs, d1, lost>>

\* the space's alarm sends one record it owes; without Outbox it forgets it once sent
Send(r) ==
  /\ r \in owed
  /\ msgs' = msgs \cup {r}
  /\ owed' = IF Outbox THEN owed ELSE owed \ {r}
  /\ UNCHANGED <<made, d1, lost>>

Lose(r) ==
  /\ lost < MaxLoss /\ r \in msgs
  /\ msgs' = msgs \ {r}
  /\ lost' = lost + 1
  /\ UNCHANGED <<made, owed, d1>>

\* D1 takes a send, again or late (the message stays: it may come once more)
Land(r) ==
  /\ r \in msgs
  /\ d1' = [d1 EXCEPT ![r] = IF Dedupe /\ @ > 0 THEN @ ELSE IF @ < 2 THEN @ + 1 ELSE @]
  /\ UNCHANGED <<made, owed, msgs, lost>>

\* the space hears D1 took it: owed no more
Ack(r) ==
  /\ r \in owed /\ d1[r] > 0
  /\ owed' = owed \ {r}
  /\ UNCHANGED <<made, msgs, d1, lost>>

Next == Record \/ \E r \in 1..MaxRecords : Send(r) \/ Lose(r) \/ Land(r) \/ Ack(r)

Fair == \A r \in 1..MaxRecords : WF_vars(Send(r)) /\ SF_vars(Land(r)) /\ WF_vars(Ack(r))

Spec == Init /\ [][Next]_vars /\ Fair

\* safety: the global trail never holds a record twice
Once == \A r \in 1..MaxRecords : d1[r] <= 1
\* every action recorded reaches the global trail
Reaches == \A r \in 1..MaxRecords : (made >= r) ~> (d1[r] > 0)
=============================================================================
