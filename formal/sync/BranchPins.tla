----------------------------- MODULE BranchPins -----------------------------
\* #1622. Four distinct branches already exist. Each author publishes a
\* pinned version (1) and can advance it once (2). The reply can travel
\* separately. Room.tla checks the wire: collapse a connected delivery to
\* one step, and a catch-up or full state to copying the retained records.
EXTENDS Naturals, Sequences
CONSTANT Policy
Branches == 1..4
Order == <<3, 1, 4, 2>>
Pin(i) == <<Order[i], 1>>
Expected == <<Pin(1), Pin(2), Pin(3), Pin(4)>>
Empty == [b \in Branches |-> 0]

VARIABLES room, local, chat, link, missing, shown, blocked
vars == <<room, local, chat, link, missing, shown, blocked>>

Init ==
  /\ room = Empty /\ local = Empty
  /\ chat = FALSE /\ link = "live"
  /\ missing = 0 /\ shown = <<>> /\ blocked = FALSE

Publish(b) ==
  /\ room[b] < 2
  /\ room' = [room EXCEPT ![b] = @ + 1]
  /\ local' = IF link = "away" THEN local ELSE room'
  /\ UNCHANGED <<chat, link, missing, shown, blocked>>

Reply ==
  /\ ~chat /\ link # "away"
  /\ chat' = TRUE
  /\ UNCHANGED <<room, local, link, missing, shown, blocked>>

Disconnect ==
  /\ link = "live"
  /\ link' = "away"
  /\ UNCHANGED <<room, local, chat, missing, shown, blocked>>

Join ==
  /\ link \in {"away", "back"}
  /\ link' = IF link = "away" THEN "back" ELSE "cold"
  /\ local' = room
  /\ missing' = 0
  /\ shown' = <<>>
  /\ UNCHANGED <<room, chat, blocked>>

\* A retained record alone is insufficient. One pinned TSX object can
\* be absent on disk even when its replacement is available.
LoseObject(b) ==
  /\ missing = 0 /\ local[b] > 0 /\ link # "cold"
  /\ missing' = b
  /\ UNCHANGED <<room, local, chat, link, shown, blocked>>

Complete == missing = 0 /\ \A b \in Branches : local[b] > 0
CanOpen == IF Policy = "partial" THEN (\A b \in Branches : local[b] > 0) ELSE Complete
Resolve(i) ==
  LET b == IF Policy = "sorted" THEN i ELSE Order[i]
  IN <<b, IF Policy = "latest" THEN local[b] ELSE 1>>

\* show_in_studio resolves every requested source before publishing a
\* comparison. A rejected request must leave any previous display alone.
Open ==
  /\ chat
  /\ shown' = IF CanOpen THEN [i \in Branches |-> Resolve(i)] ELSE shown
  /\ blocked' = (blocked \/ (link = "live" /\ ~Complete))
  /\ UNCHANGED <<room, local, chat, link, missing>>

Next == Reply \/ Disconnect \/ Join \/ Open
        \/ \E b \in Branches : Publish(b) \/ LoseObject(b)
Spec == Init /\ [][Next]_vars

Exact == shown = <<>> \/ shown = Expected
ReadyOnly == [][(Open /\ ~Complete) => shown' = shown]_vars
NoReplay == ~(blocked /\ link = "cold" /\ shown = Expected /\ local[3] = 2)
=============================================================================
