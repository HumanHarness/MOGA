---------------------------- MODULE Handoff -----------------------------
\* Cross-device chat asks (ops/live-copy.ts, hub/room.ts). One sender, two
\* asks in room order and one LiveSync on the designated home device. Other
\* devices see requests but cannot execute them. Disconnect preserves local
\* memory. A new process, overlapping homes and the effects of the external
\* engine are outside this model. An explicit stop asks the engine to stop,
\* so a result can still arrive after the request.
EXTENDS Naturals, Sequences

CONSTANT Fault
Ids == {1, 2}
VARIABLES sent, room, online, queue, active, stage, ran, twice, taken, terminal, published
vars == <<sent, room, online, queue, active, stage, ran, twice, taken, terminal, published>>

Init ==
  /\ sent = 0 /\ room = {} /\ online = FALSE /\ queue = <<>>
  /\ active = 0 /\ stage = "idle"
  /\ ran = {} /\ twice = FALSE /\ taken = {} /\ terminal = {} /\ published = {}

\* Assume reliable in-order delivery within each connection. The room keeps
\* the ask across disconnects until it gets done.
Submit ==
  /\ sent < 2
  /\ sent' = sent + 1
  /\ room' = room \cup {sent'}
  /\ queue' = IF online THEN Append(queue, sent') ELSE queue
  /\ UNCHANGED <<online, active, stage, ran, twice, taken, terminal, published>>

Drop ==
  /\ online /\ online' = FALSE
  /\ UNCHANGED <<sent, room, queue, active, stage, ran, twice, taken, terminal, published>>

\* Reconcile with the room's authoritative queue. A finished ask still there
\* needs a second acknowledgement. Never repeat the turn on that account.
Join ==
  /\ ~online /\ online' = TRUE
  /\ room' = IF Fault = "forgetDone" THEN room ELSE room \ terminal
  /\ queue' = SelectSeq(<<1, 2>>, LAMBDA i : i \in room \ {active}
                                   /\ (i \notin terminal \/ Fault = "retry"))
  /\ UNCHANGED <<sent, active, stage, ran, twice, taken, terminal, published>>

\* A waiting ask taken back by its sender. Safety starts at receipt of
\* cancellation or an authoritative rejoin, before starting the turn.
TakeBack(i) ==
  /\ i \in room \ ran
  /\ room' = room \ {i} /\ taken' = taken \cup {i}
  /\ queue' = IF online /\ Fault # "stale" THEN SelectSeq(queue, LAMBDA x : x # i) ELSE queue
  /\ terminal' = IF online THEN terminal \cup {i} ELSE terminal
  /\ UNCHANGED <<sent, online, active, stage, ran, twice, published>>

Start ==
  /\ online /\ active = 0 /\ queue # <<>>
  /\ active' = Head(queue) /\ queue' = Tail(queue) /\ stage' = "running"
  /\ ran' = ran \cup {active'} /\ twice' = (active' \in ran)
  /\ UNCHANGED <<sent, room, online, taken, terminal, published>>

Stop ==
  /\ online /\ stage = "running" /\ stage' = "stopping"
  /\ UNCHANGED <<sent, room, online, queue, active, ran, twice, taken, terminal, published>>

Finish ==
  /\ stage \in {"running", "stopping"} /\ stage' = "finished"
  /\ UNCHANGED <<sent, room, online, queue, active, ran, twice, taken, terminal, published>>

\* A result can wait for delivery while this home is offline.
Publish ==
  /\ online /\ stage = "finished" /\ active \notin published
  /\ published' = published \cup {active}
  /\ UNCHANGED <<sent, room, online, queue, active, stage, ran, twice, taken, terminal>>

Complete(lost) ==
  /\ online /\ stage = "finished" /\ (active \in published \/ Fault = "early")
  /\ terminal' = terminal \cup {active}
  /\ room' = IF lost THEN room ELSE room \ {active}
  /\ online' = ~lost /\ active' = 0 /\ stage' = "idle"
  /\ UNCHANGED <<sent, queue, ran, twice, taken, published>>

Next ==
  \/ Submit \/ Drop \/ Join \/ Start \/ Stop \/ Finish \/ Publish
  \/ Complete(TRUE) \/ Complete(FALSE)
  \/ \E i \in Ids : TakeBack(i)

Once == ~twice
Withdrawn == taken \cap ran = {}
Visible == terminal \subseteq (taken \cup published)
Settled == online => room \cap terminal = {}
Spec == Init /\ [][Next]_vars
=========================================================================
