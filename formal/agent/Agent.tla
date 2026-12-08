----------------------------- MODULE Agent -----------------------------
\* A cloud agent editing a cloud project through the Hub's MCP server (docs/decisions/sync.md#remote-mcp). Each edit is
\* an operation run on a machine started for the project (a boat.dev VM), which applies it to its own files and sends
\* it to the room as a copy does; the Worker answers the agent. The machine may stop at any moment (idle, a deploy, the
\* provider, Free's session running out) with an edit applied on its disk but not sent, or sent and still on the wire.
\* Each start is a new copy (a new copy id: inc), so the room's fence of an old copy's numbers (sync.md#reconnect)
\* never covers what a new one sends. Three guards, each a constant a config turns off to show what it is for:
\*   Wait      an edit answers ok only once the room applied it, not once the machine's own files have it
\*   Fence     an edit whose machine stopped before its answer is settled in the room's turn: the room fences that
\*             copy's numbers and says whether the edit landed, so the agent hears ok or "not applied", never "maybe"
\*   FromRoom  a machine that starts again takes its documents from the room; what its kept disk had applied and not
\*             sent is not sent again (boat keeps a stopped VM's disk)
\* Checked: an edit the agent was told landed is in the room (Acked); one it was told did not land never lands later,
\* so trying it again never applies it twice (Settled).
EXTENDS FiniteSets, Naturals

CONSTANTS Edits, Wait, Fence, FromRoom, MaxInc

VARIABLES room, wire, fenced, up, inc, local, disk, answer, by

vars == <<room, wire, fenced, up, inc, local, disk, answer, by>>

Init ==
  /\ room = {}
  /\ wire = {}               \* <<edit, copy>> sent and not yet read by the room
  /\ fenced = {}             \* copies whose numbers the room ignores from now on
  /\ up = FALSE
  /\ inc = 0                 \* the machine's copy now (each start a new one)
  /\ local = {}              \* applied on the machine, not sent
  /\ disk = {}               \* what a stopped machine's kept disk had applied and not sent
  /\ answer = [e \in Edits |-> "none"]
  /\ by = [e \in Edits |-> 0] \* the copy that ran the edit

Start ==
  /\ ~up /\ inc < MaxInc
  /\ up' = TRUE
  /\ inc' = inc + 1
  \* without FromRoom, the files kept on disk are measured against what it last agreed with the room, and sent
  /\ local' = IF FromRoom THEN {} ELSE disk
  /\ by' = IF FromRoom THEN by ELSE [e \in Edits |-> IF e \in disk THEN inc + 1 ELSE by[e]]
  /\ disk' = {}
  /\ UNCHANGED <<room, wire, fenced, answer>>

\* the agent calls an edit; the machine runs the operation on its own files
Call(e) ==
  /\ up /\ answer[e] = "none"
  /\ local' = local \cup {e}
  /\ answer' = [answer EXCEPT ![e] = "pending"]
  /\ by' = [by EXCEPT ![e] = inc]
  /\ UNCHANGED <<room, wire, fenced, up, inc, disk>>

Send(e) ==
  /\ up /\ e \in local
  /\ wire' = wire \cup {<<e, by[e]>>}
  /\ local' = local \ {e}
  /\ UNCHANGED <<room, fenced, up, inc, disk, answer, by>>

\* the room reads a message, even one sent by a copy that has stopped since (it reached the room before the socket closed)
Arrive(m) ==
  /\ m \in wire
  /\ wire' = wire \ {m}
  /\ room' = IF m[2] \in fenced THEN room ELSE room \cup {m[1]}
  /\ UNCHANGED <<fenced, up, inc, local, disk, answer, by>>

Ok(e) ==
  /\ up /\ answer[e] = "pending" /\ by[e] = inc
  /\ Wait => e \in room
  /\ answer' = [answer EXCEPT ![e] = "ok"]
  /\ UNCHANGED <<room, wire, fenced, up, inc, local, disk, by>>

Stop ==
  /\ up
  /\ up' = FALSE
  /\ disk' = local
  /\ local' = {}
  /\ UNCHANGED <<room, wire, fenced, inc, answer, by>>

\* an edit whose machine stopped before answering: the Worker settles it
Settle(e) ==
  /\ answer[e] = "pending" /\ (by[e] # inc \/ ~up)
  /\ fenced' = IF Fence THEN fenced \cup {by[e]} ELSE fenced
  /\ answer' = [answer EXCEPT ![e] = IF e \in room THEN "ok" ELSE "failed"]
  /\ UNCHANGED <<room, wire, up, inc, local, disk, by>>

Next ==
  \/ Start \/ Stop
  \/ \E e \in Edits : Call(e) \/ Send(e) \/ Ok(e) \/ Settle(e)
  \/ \E m \in wire : Arrive(m)

Spec == Init /\ [][Next]_vars

\* ---- what must hold ----

Acked == \A e \in Edits : answer[e] = "ok" => e \in room

\* an edit the agent was told did not land is not in the room, and nothing that could land it is left anywhere
Settled == \A e \in Edits : answer[e] = "failed" => e \notin room

TypeOK ==
  /\ room \subseteq Edits
  /\ answer \in [Edits -> {"none", "pending", "ok", "failed"}]
=============================================================================
