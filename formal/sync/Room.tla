---------------------------- MODULE Room ----------------------------
\* Live sync's room and its copies (docs/decisions/sync.md): every copy of a project sends what it changed to the
\* project's room (hub/room.ts RoomCore.receive, "change"), the room applies it, numbers it with the next revision and
\* sends it to every copy that joined (Room.handle), and each copy applies what the room sent on the room's files as it
\* last agreed (its shadow) and keeps what it changed meanwhile on top (ops/live-copy.ts applyRemote, flush).
\* One property of one file stands for the project: a change sets it (core/sync-patch.ts, the later wins).
\*
\* Property: when nothing is on its way and no copy has anything to send, every copy agrees with the room.
\* Interleave = TRUE is the room before it answered one message at a time: a change whose media chunks it counted
\* first (RoomStore.bytes: D1 and the owner's space, I/O during which a Durable Object takes the next message) changed
\* the files at once but took its revision only after.
EXTENDS Naturals, Sequences

CONSTANTS Copies, Values, MaxEdits, MaxDrops, Interleave

VARIABLES
  files,    \* the room's value (RoomCore.files)
  rev,      \* the room's revision (RoomCore.rev)
  waits,    \* changes applied to files, still waiting on bytes() for their revision (Interleave only)
  up,       \* per copy: changes on their way to the room, in order (one WebSocket)
  down,     \* per copy: what the room sent, on its way, in order
  joined,   \* per copy: has a socket that said hello (Room: a socket whose attachment has who)
  shadow,   \* per copy: the room's value as this copy last heard it (LiveSync.shadow)
  local,    \* per copy: the value on this copy's disk
  waiting,  \* per copy: a change sent, its answer not heard yet (LiveSync.waiting)
  sent,     \* per copy: the value that change carries (LiveSync.sent)
  edits, drops

vars == <<files, rev, waits, up, down, joined, shadow, local, waiting, sent, edits, drops>>

Init ==
  /\ files = 0 /\ rev = 0 /\ waits = <<>>
  /\ up = [c \in Copies |-> <<>>] /\ down = [c \in Copies |-> <<>>]
  /\ joined = [c \in Copies |-> TRUE]
  /\ shadow = [c \in Copies |-> 0] /\ local = [c \in Copies |-> 0]
  /\ waiting = [c \in Copies |-> FALSE] /\ sent = [c \in Copies |-> 0]
  /\ edits = 0 /\ drops = 0

Applied(r, v, by) == [t |-> "applied", rev |-> r, v |-> v, by |-> by]
State(r, v) == [t |-> "state", rev |-> r, v |-> v]

\* sends m to every copy that joined (Room.handle, to 'all')
Broadcast(m) == [c \in Copies |-> IF joined[c] THEN Append(down[c], m) ELSE down[c]]

\* an operation writes the project on one copy
Edit(c, v) ==
  /\ edits < MaxEdits /\ v # local[c]
  /\ local' = [local EXCEPT ![c] = v] /\ edits' = edits + 1
  /\ UNCHANGED <<files, rev, waits, up, down, joined, shadow, waiting, sent, drops>>

\* LiveSync.flush: what differs from the shadow, one change at a time
Flush(c) ==
  /\ joined[c] /\ ~waiting[c] /\ local[c] # shadow[c]
  /\ up' = [up EXCEPT ![c] = Append(@, local[c])]
  /\ waiting' = [waiting EXCEPT ![c] = TRUE] /\ sent' = [sent EXCEPT ![c] = local[c]]
  /\ UNCHANGED <<files, rev, waits, down, joined, shadow, local, edits, drops>>

\* RoomCore "change", start to end
Take(c) ==
  /\ up[c] # <<>> /\ (Interleave \/ waits = <<>>)
  /\ LET v == Head(up[c]) IN
       /\ up' = [up EXCEPT ![c] = Tail(@)]
       /\ files' = v
       /\ rev' = rev + 1
       /\ down' = Broadcast(Applied(rev + 1, v, c))
  /\ UNCHANGED <<waits, joined, shadow, local, waiting, sent, edits, drops>>

\* RoomCore "change" with media, before: the files change, then bytes() is awaited
TakeMedia(c) ==
  /\ Interleave /\ up[c] # <<>>
  /\ LET v == Head(up[c]) IN
       /\ up' = [up EXCEPT ![c] = Tail(@)]
       /\ files' = v
       /\ waits' = Append(waits, [v |-> v, by |-> c])
  /\ UNCHANGED <<rev, down, joined, shadow, local, waiting, sent, edits, drops>>

\* ... and bytes() answers: the revision, the broadcast
Number(i) ==
  /\ i \in 1..Len(waits)
  /\ LET w == waits[i] IN
       /\ rev' = rev + 1
       /\ down' = Broadcast(Applied(rev + 1, w.v, w.by))
       /\ waits' = [j \in 1..Len(waits) - 1 |-> IF j < i THEN waits[j] ELSE waits[j + 1]]
  /\ UNCHANGED <<files, up, joined, shadow, local, waiting, sent, edits, drops>>

\* LiveSync.receive: "applied" (applyRemote) and "state"
Hear(c) ==
  /\ down[c] # <<>>
  /\ LET m == Head(down[c]) IN
       /\ down' = [down EXCEPT ![c] = Tail(@)]
       /\ shadow' = [shadow EXCEPT ![c] = m.v]
       \* what this copy changed since its change on its way was sent (an undo of it, too) stays on top, and so does
       \* that change until the room answers it; "state" measures from the shadow (the change may or may not be in it)
       /\ LET pending == m.t = "applied" /\ waiting[c] /\ m.by # c
               base == IF m.t = "applied" /\ waiting[c] THEN sent[c] ELSE shadow[c]
           IN local' = [local EXCEPT ![c] = IF local[c] # base \/ pending THEN local[c] ELSE m.v]
       /\ waiting' = [waiting EXCEPT ![c] = IF m.t = "state" \/ m.by = c THEN FALSE ELSE @]
  /\ UNCHANGED <<files, rev, waits, up, joined, sent, edits, drops>>

\* the network drops a copy's socket: what was on its way either way is lost
Drop(c) ==
  /\ drops < MaxDrops /\ joined[c]
  /\ joined' = [joined EXCEPT ![c] = FALSE]
  /\ up' = [up EXCEPT ![c] = <<>>] /\ down' = [down EXCEPT ![c] = <<>>]
  /\ drops' = drops + 1
  /\ UNCHANGED <<files, rev, waits, shadow, local, waiting, sent, edits>>

\* the copy is back: hello, and the room sends its project (RoomCore.join, "state")
Back(c) ==
  /\ ~joined[c]
  /\ joined' = [joined EXCEPT ![c] = TRUE]
  /\ down' = [down EXCEPT ![c] = <<State(rev, files)>>]
  /\ UNCHANGED <<files, rev, waits, up, shadow, local, waiting, sent, edits, drops>>

Next ==
  \/ \E c \in Copies, v \in Values : Edit(c, v)
  \/ \E c \in Copies : Flush(c) \/ Take(c) \/ TakeMedia(c) \/ Hear(c) \/ Drop(c) \/ Back(c)
  \/ \E i \in 1..Len(waits) : Number(i)

Spec == Init /\ [][Next]_vars

\* nothing on its way, every copy joined, nothing left to send
Quiet ==
  /\ waits = <<>>
  /\ \A c \in Copies : up[c] = <<>> /\ down[c] = <<>> /\ joined[c] /\ ~waiting[c] /\ local[c] = shadow[c]

Agree == Quiet => \A c \in Copies : local[c] = files
=============================================================================
