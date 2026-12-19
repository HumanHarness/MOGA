---------------------------- MODULE Status ----------------------------
\* What a live copy says of its own changes (docs/decisions/sync.md#status, issue #2051): the word the Studio's rail and
\* sync_state give (studio/features/cloud-panel.tsx word, ops/sync-state.ts) from what the copy reports
\* (ops/live-report.ts waiting). One copy, one property standing for the project; the copy edits, sends one change at a
\* time (LiveSync.flush), the room applies what reaches it and answers; the socket may drop at any moment, losing the
\* answers on their way and maybe the change still on the wire; the copy says hello again and the answer says what the
\* room has, so a change on its way is known to have landed or is measured again (Room.tla checks that delivery).
\*
\* Property:
\*   Honest  the copy says synced only when the room has its value and the copy heard the room say so: no change
\*           waits to be sent, none is on its way, none is unanswered.
\*
\* Old = FALSE is the code: unconfirmed (a change sent, or unsure after a drop) and pending (a write seen since the last
\* send, still differing from what the room agreed) are said before synced. Old = TRUE is the rail before: synced
\* whenever the link was live with no media moving (Status.cfg passes; StatusBefore.cfg breaks Honest).
\*
\* The process may end and start again (Restart): what it agreed with the room and the change on its way are kept
\* (live-keep.ts), what it saw written is memory only. Measure = TRUE is the code: starting, it measures every file
\* against what it agreed, and one that differs is a write here (LiveSync.start). Measure = FALSE is the copy before:
\* nothing measured counted as written, so an edit made before the restart was never said (StatusRestartBefore.cfg
\* breaks Honest: edit, restart, join, synced with the room still on the old value).
\*
\* A change is read under the project's lock, then kept (live-keep.ts) and its media uploaded before it goes, so an edit
\* may land between the read and the send (Read, then Send). Late = FALSE is the code: the send clears only the writes
\* it read (live-report.ts Writes, numbered), so one since stays pending. Late = TRUE is the copy before: the send
\* cleared every write seen up to it (StatusReadBefore.cfg breaks Honest: edit, read, edit, send, the room answers the
\* first value, synced with the room on it and the second only here). Clearing the read writes at the read instead says
\* synced while the change waits to go, so the mark is kept until the send.

EXTENDS Naturals, Sequences

CONSTANTS MaxEdits, Old, Measure, Late

VARIABLES
  room,    \* the room's value
  wire,    \* the copy's changes on their way to the room
  down,    \* the room's answers on their way to the copy
  local,   \* the value on disk here
  shadow,  \* what the copy last heard the room has (the agreed value)
  dirty,   \* written here since the room last agreed (LiveSync.dirty)
  wrote,   \* a write here was seen since the file was last sent (LiveSync.wrote)
  link,    \* idle, reading, sending, offline, connecting (live-link.ts, one change at a time; reading: a change read
           \* and not yet sent, which the code's link says as idle)
  taken,   \* the value that change read (0: none)
  since,   \* a write was seen here since that read
  flight,  \* the value of the change sent and not answered (0: none)
  unsure,  \* that change was on its way when the socket dropped
  edits

vars == <<room, wire, down, local, shadow, dirty, wrote, link, taken, since, flight, unsure, edits>>

Init ==
  /\ room = 0 /\ wire = <<>> /\ down = <<>> /\ local = 0 /\ shadow = 0 /\ dirty = FALSE /\ wrote = FALSE
  /\ link = "idle" /\ taken = 0 /\ since = FALSE /\ flight = 0 /\ unsure = FALSE /\ edits = 0

\* an operation writes here (noteWrite, or the stamps saw it)
Edit ==
  /\ edits < MaxEdits
  /\ edits' = edits + 1 /\ local' = edits + 1 /\ dirty' = TRUE /\ wrote' = TRUE /\ since' = TRUE
  /\ UNCHANGED <<room, wire, down, shadow, link, taken, flight, unsure>>

\* flush reads under the lock: a file the same as the room's is clean; a changed one is read for a change
Read ==
  /\ link = "idle" /\ dirty
  /\ IF local = shadow
       THEN /\ dirty' = FALSE /\ wrote' = FALSE /\ UNCHANGED <<link, taken, since>>
       ELSE /\ link' = "reading" /\ taken' = local /\ since' = FALSE /\ UNCHANGED <<dirty, wrote>>
  /\ UNCHANGED <<room, wire, down, local, shadow, flight, unsure, edits>>

\* ...and sends it once kept and its media are up: pending again only once written again since the read
Send ==
  /\ link = "reading"
  /\ wire' = Append(wire, taken) /\ flight' = taken /\ link' = "sending" /\ taken' = 0
  /\ wrote' = IF Late \/ ~since THEN FALSE ELSE wrote
  /\ UNCHANGED <<room, down, local, shadow, dirty, since, unsure, edits>>

\* the room applies the next change and answers it (lost if the socket is gone)
Take ==
  /\ wire # <<>>
  /\ room' = Head(wire) /\ wire' = Tail(wire)
  /\ down' = IF link \in {"idle", "sending"} THEN Append(down, Head(wire)) ELSE down
  /\ UNCHANGED <<local, shadow, dirty, wrote, link, taken, since, flight, unsure, edits>>

\* the answer: agreed; still changed here only if written since
Hear ==
  /\ link = "sending" /\ down # <<>>
  /\ shadow' = Head(down) /\ down' = Tail(down) /\ link' = "idle" /\ flight' = 0
  /\ dirty' = (local # Head(down))
  /\ UNCHANGED <<room, wire, local, wrote, taken, since, unsure, edits>>

\* the socket drops: answers on their way are lost, the change on the wire may be lost too; one sent is unsure, one read
\* and not sent never goes (still changed here, measured again)
Drop(lose) ==
  /\ link \in {"idle", "reading", "sending"}
  /\ link' = "offline" /\ unsure' = (link = "sending") /\ down' = <<>> /\ taken' = 0
  /\ wire' = IF lose THEN <<>> ELSE wire
  /\ UNCHANGED <<room, local, shadow, dirty, wrote, since, flight, edits>>

Hello ==
  /\ link = "offline" /\ link' = "connecting"
  /\ UNCHANGED <<room, wire, down, local, shadow, dirty, wrote, taken, since, flight, unsure, edits>>

\* the hello's answer, after what was still on the wire (the room answers in order): the room's value, and whether the
\* change on its way landed; one that did not is measured again from disk (a change here)
Join ==
  /\ link = "connecting" /\ wire = <<>>
  /\ LET landed == flight # 0 /\ room = flight IN
       /\ shadow' = room
       /\ dirty' = (local # room)
       /\ wrote' = (wrote \/ (flight # 0 /\ ~landed))
  /\ link' = "idle" /\ flight' = 0 /\ unsure' = FALSE
  /\ UNCHANGED <<room, wire, down, local, taken, since, edits>>

\* the process ends and starts again with no socket yet: answers on their way are lost; the change on its way is kept
\* as unsure (live-keep.ts); every file is changed until measured (dirty), and only the measuring says which were written
Restart ==
  /\ link' = "offline" /\ unsure' = (unsure \/ link = "sending") /\ down' = <<>> /\ taken' = 0
  /\ dirty' = TRUE
  /\ wrote' = IF Measure THEN local # shadow ELSE FALSE
  /\ UNCHANGED <<room, wire, local, shadow, since, flight, edits>>

Next == Edit \/ Read \/ Send \/ Take \/ Hear \/ \E lose \in BOOLEAN : Drop(lose) \/ Hello \/ Join \/ Restart

Spec == Init /\ [][Next]_vars

\* ops/live-report.ts waiting, then the rail's order (cloud-panel.tsx word)
Unconfirmed == link = "sending" \/ unsure
Pending == dirty /\ wrote
Report ==
  IF link = "offline" THEN "offline"
  ELSE IF link = "connecting" THEN "joining"
  ELSE IF ~Old /\ Unconfirmed THEN "unconfirmed"
  ELSE IF ~Old /\ Pending THEN "pending"
  ELSE "synced"

Honest == Report = "synced" => (room = local /\ shadow = local /\ wire = <<>> /\ flight = 0)

TypeOK == link \in {"idle", "reading", "sending", "offline", "connecting"} /\ flight \in 0..MaxEdits /\ taken \in 0..MaxEdits
=============================================================================
