---------------------------- MODULE Room ----------------------------
\* Live sync's room and its copies (docs/decisions/sync.md): every copy of a project sends what it changed to the
\* project's room (hub/room.ts RoomCore.receive, "change"), the room applies it, numbers it with the next revision and
\* sends it to every copy that joined (Room.handle), and each copy applies what the room sent on the room's files as it
\* last agreed (its shadow) and keeps what it changed meanwhile on top (ops/live-copy.ts applyRemote, flush).
\* One property of one file stands for the project: a change sets it (core/sync-patch.ts, the later wins).
\*
\* Properties:
\*   Agree  when nothing is on its way and no copy has anything to send, every copy agrees with the room.
\*   Kept   what the room sends never overwrites a change made here that the room does not have (an undo of a change
\*          still on its way, say), and never leaves as "changed here" a change the room already applied (which the
\*          copy would then send again, over what other copies changed since).
\*   Once   the room applies a copy's change only while that copy still stands by it: never once the copy has given it
\*          up (measured it again and sent what it has now, or taken it back), so never twice.
\*   Knows  (Ids) the copy's link knows which change it has on its way exactly as the room does.
\* Kept and Once are checked against what an all-knowing copy would do (ghost: took, gwait): the room's own record of
\* which of a copy's changes it applied.
\*
\* Ids = TRUE is the code: each copy has an id of its own for as long as it runs and numbers its changes; the room
\* keeps, per copy id, the last number it applied (persisted with the room's files), answers a hello with it, and from
\* then on ignores any number up to the copy's newest (a message still on its way on a socket the copy gave up). The
\* copy's link is a state machine (ops/live-copy.ts Link): its change on its way across a dropped socket is "unsure"
\* until the hello's answer says whether the room applied it. Ids = FALSE is the code before: a copy was named by its
\* socket, and a dropped socket's change on its way was forgotten on hello.
\* Interleave = TRUE is the room before it answered one message at a time: a change whose media chunks it counted
\* first (RoomStore.bytes: D1 and the owner's space, I/O during which a Durable Object takes the next message) changed
\* the files at once but took its revision only after.
\* Fail = TRUE: RoomStore.bytes() (D1 and the owner's space) or the room's write fails while the room handles a change,
\* at most MaxFails times. Rollback = TRUE is the code: the room puts its files back as they were before the change and
\* answers the copy "retry" (it closes its socket, so its hello says whether the change landed: it did not). Silent =
\* TRUE: the room may also fail without any answer (a fault outside the code that catches the failure). Rollback = FALSE is the code before: the files kept the change in memory,
\* with no revision, no broadcast and no answer, and the next restart of the room (Restart) lost it again.
\* Watchdog = TRUE is the code: a copy that waits too long on its change's answer closes its socket and says hello
\* again (ops/live-copy.ts ANSWER_MS); Answered: no copy waits for good on an answer that will never come. The watchdog
\* is the last resort, not the answer: a copy waiting on a change the room silently gave up still measures its edits
\* from that change, so an undo of it made meanwhile is sent over another copy's later value (Silent breaks Kept). That
\* is why the room answers "retry" whenever it can.
\* SaysApplied = TRUE is the code: a hello's answer says the last number the room applied from the copy (Seen.done).
\* FALSE is the code before: it said the room's fence (Seen.seq), which the hello before raised to a number never
\* applied, so a copy whose hello's answer was lost and that said hello again took its change as applied, and never
\* sent it (two drops in a row, or a drop after "retry", breaks Kept).
\* Twins = TRUE: the room's fence for a copy's id passes the copy's own numbers: another process said to be the same
\* copy (the app's earlier process still running after it was force-quit and opened again, both reading one kept
\* record), or a kept record behind the room (Twin). AnswerStale = TRUE is the code: the room answers a change numbered
\* at or below the fence ("ignored", hub/room.ts) and says the fence in a hello's answer; the copy numbers past it and
\* sends what is still changed (ops/live-copy.ts receive "ignored", live-keep.ts heard). FALSE is the code before: the
\* room answered nothing, and the copy waited for the watchdog (ANSWER_MS, a minute: the 68 s of #2042). NoWait: no
\* copy waits on an answer that will never come, the watchdog being the last resort for a room that fails silently.
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS Copies, Values, MaxEdits, MaxDrops, Interleave, Ids, MaxDevices, Limit, Away, Filter, Fail, MaxFails, Rollback,
          Silent, Watchdog, SaysApplied, Quits, Keeps, Deaf, Rescan, Twins, AnswerStale

VARIABLES
  files,    \* the room's value (RoomCore.files)
  rev,      \* the room's revision (RoomCore.rev)
  log,      \* the changes the room applied, in order (RoomStore.since, for a copy catching up)
  last,     \* per copy id: the last change number the room applied or fenced (RoomCore.seen; Ids only)
  waits,    \* changes applied to files, still waiting on bytes() for their revision (Interleave only)
  up,       \* per copy: changes on their way to the room on its socket, in order
  late,     \* per copy: changes still on their way on a socket the copy gave up (they may yet arrive)
  down,     \* per copy: what the room sent, on its way, in order
  joined,   \* per copy: has a socket that said hello (Room: a socket whose attachment has who)
  ep,       \* per copy: its socket's number; before Ids, the copy's name in the room was its socket
  live,     \* per copy: heard the room's answer to its hello (LiveSync.state = 'live')
  shadow,   \* per copy: the room's value as this copy last heard it (LiveSync.shadow)
  crev,     \* per copy: the revision of that (LiveSync.rev)
  local,    \* per copy: the value on this copy's disk
  seqn,     \* per copy: the last number it gave a change (LiveSync.seq)
  waiting,  \* per copy: the number of its change on its way, 0 when none (Link sending / unsure)
  sent,     \* per copy: the value that change carries
  took,     \* ghost, per copy: the last change number the room applied from it
  gwait,    \* ghost, per copy: its change the room has applied or will, as an all-knowing copy would track it
  kept, once,  \* ghost: Kept and Once held at every step
  reader,   \* per copy: joined past the plan's limit, it only views (hub/room.ts Attachment.read)
  clean,    \* ghost: the room never applied a change a reader made to the project
  edits, drops,
  fails,    \* how many times the room failed while handling a change
  fresh,    \* per copy: restarted under a new id it has not said hello with yet (Quits without Keeps)
  dirty     \* per copy: it knows it wrote the project since the room last agreed (LiveSync.dirty)

vars == <<files, rev, log, last, waits, up, late, down, joined, ep, live, shadow, crev, local, seqn, waiting, sent,
          took, gwait, kept, once, reader, clean, edits, drops, fails, fresh, dirty>>

Max(a, b) == IF a > b THEN a ELSE b

Init ==
  /\ files = 0 /\ rev = 0 /\ log = <<>> /\ last = [c \in Copies |-> 0] /\ waits = <<>>
  /\ up = [c \in Copies |-> <<>>] /\ late = [c \in Copies |-> <<>>] /\ down = [c \in Copies |-> <<>>]
  /\ joined = [c \in Copies |-> c \notin Away] /\ ep = [c \in Copies |-> 0] /\ live = [c \in Copies |-> c \notin Away]
  /\ shadow = [c \in Copies |-> 0] /\ crev = [c \in Copies |-> 0] /\ local = [c \in Copies |-> 0]
  /\ seqn = [c \in Copies |-> 0] /\ waiting = [c \in Copies |-> 0] /\ sent = [c \in Copies |-> 0]
  /\ took = [c \in Copies |-> 0] /\ gwait = [c \in Copies |-> 0] /\ kept = TRUE /\ once = TRUE
  /\ reader = [c \in Copies |-> FALSE] /\ clean = TRUE
  /\ edits = 0 /\ drops = 0 /\ fails = 0 /\ fresh = [c \in Copies |-> FALSE] /\ dirty = [c \in Copies |-> FALSE]

\* every message the room sends has the same fields (TLC compares them); last/took: the hello's answer's
Msg(t, r, v, by, s, e, l, k) == [t |-> t, rev |-> r, v |-> v, by |-> by, seq |-> s, ep |-> e, last |-> l, took |-> k]
Applied(r, v, by, s, e) == Msg("applied", r, v, by, s, e, 0, 0)

\* sends m to every copy that joined (Room.handle, to 'all')
Broadcast(m) == [c \in Copies |-> IF joined[c] THEN Append(down[c], m) ELSE down[c]]

\* an operation writes the project on one copy (an undo is one too: it sets the value back). How the copy hears it:
\* "file", its file's write is reported (LiveSync.noteWrite); Deaf: the folder's watcher may drop that event ("other":
\* only another of the operation's writes is heard, its lock or commit; "none": not one, a Mac's FSEvents in a burst,
\* or an edit outside MOGA). Rescan "none" is the code before: only the file's own event marks it changed. "send"
\* (#1058): anything heard looks at every file's stamp before the next send. "full" is the code: that (since #1067 an
\* operation in any process says it wrote, ops/write-signal.ts, in place of a folder watcher: "other"), a look at the
\* stamps every few seconds on its own (Look, LOOK_MS) and one before what the room sends is measured against what
\* changed here (Hear). An edit outside MOGA (an editor, git) is "none".
Edit(c, v) ==
  /\ edits < MaxEdits /\ v # local[c] /\ (~Filter \/ ~reader[c])
  /\ local' = [local EXCEPT ![c] = v] /\ edits' = edits + 1
  /\ \E h \in IF Deaf THEN {"file", "other", "none"} ELSE {"file"} :
       dirty' = [dirty EXCEPT ![c] = @ \/ h = "file" \/ (h = "other" /\ Rescan # "none")]
  /\ UNCHANGED <<reader, clean, files, rev, log, last, waits, up, late, down, joined, ep, live, shadow, crev, seqn, waiting, sent,
                 took, gwait, kept, once, drops, fails, fresh>>

\* Rescan "full": the copy looks at every file's stamp (FileStamps, every LOOK_MS); a write nothing reported differs
\* from what the room last agreed while the copy does not know it changed anything
Unheard(c) == ~dirty[c] /\ local[c] # shadow[c]
Look(c) ==
  /\ Rescan = "full" /\ Unheard(c)
  /\ dirty' = [dirty EXCEPT ![c] = TRUE]
  /\ UNCHANGED <<files, rev, log, last, waits, up, late, down, joined, ep, live, shadow, crev, local, seqn, waiting, sent,
                 took, gwait, kept, once, reader, clean, edits, drops, fails, fresh>>

\* flush with nothing changed here after all (the file is as the room has it): no longer dirty
Settle(c) ==
  /\ dirty[c] /\ local[c] = shadow[c] /\ waiting[c] = 0
  /\ dirty' = [dirty EXCEPT ![c] = FALSE]
  /\ UNCHANGED <<files, rev, log, last, waits, up, late, down, joined, ep, live, shadow, crev, local, seqn, waiting, sent,
                 took, gwait, kept, once, reader, clean, edits, drops, fails, fresh>>

\* LiveSync.flush: what differs from the shadow, one change at a time (Link idle -> sending)
Flush(c) ==
  /\ joined[c] /\ live[c] /\ waiting[c] = 0 /\ dirty[c] /\ local[c] # shadow[c] /\ (~Filter \/ ~reader[c])
  /\ seqn' = [seqn EXCEPT ![c] = @ + 1]
  /\ up' = [up EXCEPT ![c] = Append(@, [v |-> local[c], seq |-> seqn[c] + 1, ep |-> ep[c]])]
  /\ waiting' = [waiting EXCEPT ![c] = seqn[c] + 1] /\ sent' = [sent EXCEPT ![c] = local[c]]
  /\ gwait' = [gwait EXCEPT ![c] = seqn[c] + 1]
  /\ UNCHANGED <<reader, clean, files, rev, log, last, waits, late, down, joined, ep, live, shadow, crev, local, took, kept, once,
                 edits, drops, fails, fresh, dirty>>

\* RoomCore "change", start to end, from the copy's socket or one it gave up (q); Ids: a number it applied or fenced
\* already is ignored
Take(c, q) ==
  /\ (IF q = "up" THEN up[c] ELSE late[c]) # <<>> /\ (Interleave \/ waits = <<>>)
  /\ LET m == Head(IF q = "up" THEN up[c] ELSE late[c]) IN
       /\ IF q = "up" THEN up' = [up EXCEPT ![c] = Tail(@)] /\ UNCHANGED late
                    ELSE late' = [late EXCEPT ![c] = Tail(@)] /\ UNCHANGED up
       /\ IF (Ids /\ m.seq <= last[c]) \/ (Filter /\ q = "up" /\ reader[c])
            THEN \* AnswerStale: a number at or below the fence, on the socket the copy waits on, is answered with the fence
                 /\ down' = IF AnswerStale /\ Ids /\ m.seq <= last[c] /\ q = "up" /\ joined[c]
                            THEN [down EXCEPT ![c] = Append(@, Msg("ignored", rev, files, c, m.seq, m.ep, last[c], 0))]
                            ELSE down
                 /\ UNCHANGED <<files, rev, log, last, took, once, clean, fails, fresh, dirty>>
            ELSE /\ files' = m.v
                 /\ rev' = rev + 1
                 /\ log' = Append(log, Applied(rev + 1, m.v, c, m.seq, m.ep))
                 /\ down' = Broadcast(Applied(rev + 1, m.v, c, m.seq, m.ep))
                 /\ last' = [last EXCEPT ![c] = Max(@, m.seq)]
                 /\ took' = [took EXCEPT ![c] = Max(@, m.seq)]
                 /\ once' = (once /\ m.seq = gwait[c])
                 /\ clean' = (clean /\ ~(q = "up" /\ reader[c]))
  /\ UNCHANGED <<waits, joined, ep, live, shadow, crev, local, seqn, waiting, sent, gwait, kept, reader, edits, drops, fails, fresh, dirty>>

\* RoomCore "change" with media, before: the files change, then bytes() is awaited
TakeMedia(c) ==
  /\ Interleave /\ up[c] # <<>>
  /\ LET m == Head(up[c]) IN
       /\ up' = [up EXCEPT ![c] = Tail(@)]
       /\ files' = m.v
       /\ waits' = Append(waits, [v |-> m.v, by |-> c, seq |-> m.seq, ep |-> m.ep])
       /\ last' = [last EXCEPT ![c] = Max(@, m.seq)]
       /\ took' = [took EXCEPT ![c] = Max(@, m.seq)]
       /\ once' = (once /\ m.seq = gwait[c])
  /\ UNCHANGED <<reader, clean, rev, log, late, down, joined, ep, live, shadow, crev, local, seqn, waiting, sent, gwait, kept, edits,
                 drops, fails, fresh, dirty>>

\* ... and bytes() answers: the revision, the broadcast
Number(i) ==
  /\ i \in 1..Len(waits)
  /\ LET w == waits[i] IN
       /\ rev' = rev + 1
       /\ log' = Append(log, Applied(rev + 1, w.v, w.by, w.seq, w.ep))
       /\ down' = Broadcast(Applied(rev + 1, w.v, w.by, w.seq, w.ep))
       /\ waits' = [j \in 1..Len(waits) - 1 |-> IF j < i THEN waits[j] ELSE waits[j + 1]]
  /\ UNCHANGED <<reader, clean, files, last, up, late, joined, ep, live, shadow, crev, local, seqn, waiting, sent, took, gwait, kept,
                 once, edits, drops, fails, fresh, dirty>>

\* an all-knowing copy's change on its way: the room applied it, or it is on the copy's socket still
\* (or the room's "retry" or "ignored" for it is still on its way to the copy: until the copy hears it, it cannot know,
\* as with a change on a socket that dropped)
Alive(c, g) == g # 0 /\ (took[c] >= g \/ (\E i \in 1..Len(up[c]) : up[c][i].seq = g)
                         \/ (\E j \in 1..Len(down[c]) : down[c][j].t \in {"retry", "ignored"} /\ down[c][j].seq = g))
\* ... and what it measures this copy's changes from: the room's files with that change
IBase(c) == IF Alive(c, gwait[c]) THEN sent[c] ELSE shadow[c]

\* LiveSync.receive: "applied" (applyRemote), "state", "catchup" and its changes, then live
Hear(c) ==
  /\ down[c] # <<>> /\ Head(down[c]).t # "retry"
  /\ LET m == Head(down[c])
         g == gwait[c]
         \* what changed here is measured on the files the copy knows it wrote (dirty) and its change on its way: a
         \* write nothing reported is written over with the room's. Rescan "full": the stamps are looked at first
         d == dirty[c] \/ (Rescan = "full" /\ local[c] # shadow[c])
         here == d \/ waiting[c] # 0
     IN
       /\ down' = [down EXCEPT ![c] = Tail(@)]
       /\ CASE m.t = "applied" /\ m.rev <= crev[c] ->
                 UNCHANGED <<live, shadow, crev, local, waiting, gwait, kept, fails, fresh, dirty, seqn>>
            [] m.t = "ignored" ->
                 \* the room never applies that number: numbered past the fence (CopyKeep.heard), its change measured
                 \* again and sent anew when it is the one on its way
                 /\ seqn' = [seqn EXCEPT ![c] = Max(@, m.last)]
                 /\ IF waiting[c] = m.seq
                      THEN /\ waiting' = [waiting EXCEPT ![c] = 0] /\ gwait' = [gwait EXCEPT ![c] = 0]
                           /\ dirty' = [dirty EXCEPT ![c] = TRUE]
                      ELSE UNCHANGED <<waiting, gwait, dirty>>
                 /\ UNCHANGED <<live, shadow, crev, local, kept, fails, fresh>>
            [] m.t = "applied" ->
                 \* the copy's own change answered: Ids names a copy by its id, before by its socket
                 LET own == IF Ids THEN m.by = c ELSE m.by = c /\ m.ep = ep[c]
                     answered == own /\ waiting[c] # 0 /\ m.seq = waiting[c]
                     \* what changed here is measured from the room's files with this copy's change on its way
                     base == IF waiting[c] # 0 THEN sent[c] ELSE shadow[c]
                     \* until the room answers that change, it stays on top of another copy's
                     pending == waiting[c] # 0 /\ ~answered
                     next == IF here /\ (local[c] # base \/ pending) THEN local[c] ELSE m.v
                     mine == m.by = c /\ g # 0 /\ m.seq = g /\ m.v = sent[c]
                     want == IF local[c] # IBase(c) THEN local[c] ELSE IF ~mine /\ Alive(c, g) THEN sent[c] ELSE m.v
                 IN /\ local' = [local EXCEPT ![c] = next]
                    /\ shadow' = [shadow EXCEPT ![c] = m.v] /\ crev' = [crev EXCEPT ![c] = m.rev]
                    /\ waiting' = [waiting EXCEPT ![c] = IF answered THEN 0 ELSE @]
                    /\ gwait' = [gwait EXCEPT ![c] = IF mine THEN 0 ELSE @]
                    /\ kept' = (kept /\ next = want)
                    \* no longer changed here once it is as the room has it, unless changed again since the change on its
                    \* way (that change may yet land over it: the code before dropped it, and the edit was never sent)
                    /\ dirty' = [dirty EXCEPT ![c] = (d /\ next # m.v) \/ (here /\ local[c] # base)]
                    /\ UNCHANGED <<live, seqn>>
            [] m.t = "state" ->
                 \* Ids: the hello's answer says whether the room applied the change on its way (Link unsure)
                 LET base == IF Ids /\ waiting[c] # 0 /\ waiting[c] <= m.last THEN sent[c] ELSE shadow[c]
                     next == IF here /\ local[c] # base THEN local[c] ELSE m.v
                     later == g # 0 /\ m.took < g /\ Alive(c, g)
                     want == IF local[c] # IBase(c) THEN local[c] ELSE IF later THEN sent[c] ELSE m.v
                 IN /\ local' = [local EXCEPT ![c] = next]
                    /\ shadow' = [shadow EXCEPT ![c] = m.v] /\ crev' = [crev EXCEPT ![c] = m.rev]
                    /\ waiting' = [waiting EXCEPT ![c] = 0]
                    /\ gwait' = [gwait EXCEPT ![c] = IF later THEN g ELSE 0]
                    /\ kept' = (kept /\ next = want)
                    \* a change on its way the room never applied is measured again from disk: its file is changed here
                    /\ dirty' = [dirty EXCEPT ![c] = d \/ (waiting[c] # 0 /\ ~(Ids /\ waiting[c] <= m.last))]
                    /\ live' = [live EXCEPT ![c] = TRUE]
                    \* numbered on past the last applied (heard) and, AnswerStale, the fence the answer says (seq)
                    /\ seqn' = [seqn EXCEPT ![c] = Max(@, Max(m.last, m.seq))]
            [] m.t = "catchup" ->
                 \* Ids: the change on its way, applied, is among the changes that follow, and answered there
                 /\ waiting' = [waiting EXCEPT ![c] = IF Ids /\ @ # 0 /\ @ <= m.last THEN @ ELSE 0]
                 /\ gwait' = [gwait EXCEPT ![c] = IF g # 0 /\ (m.took >= g \/ took[c] >= g) THEN g ELSE 0]
                 \* ... else measured again from disk: its file is changed here
                 /\ dirty' = [dirty EXCEPT ![c] = @ \/ (waiting[c] # 0 /\ ~(Ids /\ waiting[c] <= m.last))]
                 /\ seqn' = [seqn EXCEPT ![c] = Max(@, Max(m.last, m.seq))]
                 /\ UNCHANGED <<live, shadow, crev, local, kept, fails, fresh>>
            [] m.t = "live" ->
                 /\ live' = [live EXCEPT ![c] = TRUE]
                 /\ UNCHANGED <<shadow, crev, local, waiting, gwait, kept, fails, fresh, dirty, seqn>>
  /\ UNCHANGED <<files, rev, log, last, waits, up, late, joined, ep, sent, took, once, reader, clean, edits, drops, fails, fresh>>

\* the network drops a copy's socket: what the room sends it is lost; what it sent may still arrive (late)
Drop(c) ==
  /\ drops < MaxDrops /\ joined[c]
  /\ joined' = [joined EXCEPT ![c] = FALSE] /\ live' = [live EXCEPT ![c] = FALSE]
  /\ late' = [late EXCEPT ![c] = @ \o up[c]]
  /\ up' = [up EXCEPT ![c] = <<>>] /\ down' = [down EXCEPT ![c] = <<>>]
  /\ drops' = drops + 1 /\ reader' = [reader EXCEPT ![c] = FALSE]
  /\ UNCHANGED <<files, rev, log, last, waits, ep, shadow, crev, local, seqn, waiting, sent, took, gwait, kept, once,
                 clean, edits, fails, fresh, dirty>>

\* Limit = TRUE is the code: a copy edits only while fewer than MaxDevices edit (hub/room.ts deviceRoom, the owner's
\* plan); one more joins as a reader: it hears every change, writes nothing (notes neither) and changes
\* nothing of the project, until an editor's socket closes and it edits in its place (Promote). DeviceLimit: never
\* more editing at once. Away: copies that start not joined (another device opening the project while the room is
\* full). Filter = TRUE is the code: a reader makes no edit (agent/claims.ts), sends none (ops/live-copy.ts flush), and
\* the room drops one it sent anyway (Room.handle); ReadersChangeNothing.
Editors == {d \in Copies : joined[d] /\ ~reader[d]}
Room_full == Limit /\ Cardinality(Editors) >= MaxDevices

\* the copy is back on a new socket: hello, and the room sends its project (RoomCore.join, "state") or what changed
\* since the copy's revision ("catchup"), with the last number it applied from this copy; Ids: then it fences every
\* number up to the copy's newest, so a change still on its way on the old socket is never applied
Back(c) ==
  /\ ~joined[c]
  /\ joined' = [joined EXCEPT ![c] = TRUE] /\ ep' = [ep EXCEPT ![c] = @ + 1]
  /\ reader' = [reader EXCEPT ![c] = Room_full]
  /\ LET said == IF SaysApplied THEN took[c] ELSE last[c]
         \* AnswerStale: the answer says the fence (in seq) when past the hello's number
         fence == IF AnswerStale /\ Ids /\ ~fresh[c] /\ last[c] > seqn[c] THEN last[c] ELSE 0 IN
     \/ down' = [down EXCEPT ![c] = <<Msg("state", rev, files, c, fence, 0, said, took[c])>>]
     \/ down' = [down EXCEPT ![c] = <<Msg("catchup", rev, files, c, fence, 0, said, took[c])>>
                                     \o SelectSeq(log, LAMBDA a : a.rev > crev[c])
                                     \o <<Msg("live", rev, files, c, 0, 0, 0, 0)>>]
  \* a copy restarted under a new id (Quits without Keeps) says hello with numbers the room never saw from it: the old
  \* id's numbers are not fenced, and a change still on its way under it may land
  /\ last' = IF Ids /\ ~fresh[c] THEN [last EXCEPT ![c] = Max(@, seqn[c])] ELSE last
  /\ fresh' = [fresh EXCEPT ![c] = FALSE]
  /\ UNCHANGED <<files, rev, log, waits, up, late, live, shadow, crev, local, seqn, waiting, sent, took, gwait, kept,
                 once, clean, edits, drops, fails, dirty>>

\* an editor's socket closed and its place is free: a reader edits now (Room.promote, the room says 'read' null)
Promote(c) ==
  /\ joined[c] /\ reader[c] /\ ~Room_full
  /\ reader' = [reader EXCEPT ![c] = FALSE]
  /\ UNCHANGED <<files, rev, log, last, waits, up, late, down, joined, ep, live, shadow, crev, local, seqn, waiting,
                 sent, took, gwait, kept, once, clean, edits, drops, fails, fresh, dirty>>

\* the room fails while handling a copy's change (bytes() or its write threw), from its socket or one it gave up (q).
\* Rollback: its files are as before, and it answers "retry" on the copy's socket (Silent: or nothing at all). Before: the files
\* kept the change, unnumbered and unsent, and nobody was answered
TakeFail(c, q) ==
  /\ Fail /\ fails < MaxFails /\ waits = <<>>
  /\ (IF q = "up" THEN up[c] ELSE late[c]) # <<>>
  /\ LET m == Head(IF q = "up" THEN up[c] ELSE late[c]) IN
       /\ ~(Ids /\ m.seq <= last[c]) /\ ~(Filter /\ q = "up" /\ reader[c])
       /\ IF q = "up" THEN up' = [up EXCEPT ![c] = Tail(@)] /\ UNCHANGED late
                    ELSE late' = [late EXCEPT ![c] = Tail(@)] /\ UNCHANGED up
       /\ IF Rollback
            THEN /\ UNCHANGED files
                 /\ \/ down' = IF q = "up" /\ joined[c] THEN [down EXCEPT ![c] = Append(@, Msg("retry", rev, files, c, m.seq, m.ep, 0, 0))]
                                                     ELSE down
                    \/ Silent /\ UNCHANGED down
            ELSE /\ files' = m.v /\ UNCHANGED down
  /\ fails' = fails + 1
  /\ UNCHANGED <<rev, log, last, waits, joined, ep, live, shadow, crev, local, seqn, waiting, sent, took, gwait, kept,
                 once, reader, clean, edits, drops, fresh, dirty>>

\* the room restarts (Cloudflare evicts the Durable Object): what it holds in memory is read again from its storage,
\* which is the files as of its last revision
Stored == IF log = <<>> THEN 0 ELSE log[Len(log)].v
Restart ==
  /\ waits = <<>> /\ files # Stored
  /\ files' = Stored
  /\ UNCHANGED <<rev, log, last, waits, up, late, down, joined, ep, live, shadow, crev, local, seqn, waiting, sent, took,
                 gwait, kept, once, reader, clean, edits, drops, fails, fresh, dirty>>

\* the copy hears "retry": the room did not apply its change. It closes its socket and says hello again, as when the
\* socket drops (LiveSync.receive, error with code 'retry')
HearRetry(c) ==
  /\ down[c] # <<>> /\ Head(down[c]).t = "retry"
  /\ joined' = [joined EXCEPT ![c] = FALSE] /\ live' = [live EXCEPT ![c] = FALSE]
  /\ late' = [late EXCEPT ![c] = @ \o up[c]]
  /\ up' = [up EXCEPT ![c] = <<>>] /\ down' = [down EXCEPT ![c] = <<>>]
  /\ reader' = [reader EXCEPT ![c] = FALSE]
  /\ UNCHANGED <<files, rev, log, last, waits, ep, shadow, crev, local, seqn, waiting, sent, took, gwait, kept, once,
                 clean, edits, drops, fails, fresh, dirty>>

\* a copy waits on its change's answer, on a socket that is still open, and none will come: the room neither applied
\* the change nor has it on its way, nor any answer to it
Hung(c) ==
  /\ joined[c] /\ waiting[c] # 0 /\ took[c] < waiting[c] /\ waits = <<>>
  /\ ~\E i \in 1..Len(up[c]) : up[c][i].seq = waiting[c]
  /\ ~\E i \in 1..Len(down[c]) : down[c][i].t \in {"retry", "state", "catchup"}
                                   \/ (down[c][i].t = "ignored" /\ down[c][i].seq = waiting[c])

\* Watchdog: the copy gave up waiting (ANSWER_MS) and closes its socket, to say hello again
Timeout(c) ==
  /\ Watchdog /\ Hung(c)
  /\ joined' = [joined EXCEPT ![c] = FALSE] /\ live' = [live EXCEPT ![c] = FALSE]
  /\ late' = [late EXCEPT ![c] = @ \o up[c]]
  /\ up' = [up EXCEPT ![c] = <<>>] /\ down' = [down EXCEPT ![c] = <<>>]
  /\ reader' = [reader EXCEPT ![c] = FALSE]
  /\ UNCHANGED <<files, rev, log, last, waits, ep, shadow, crev, local, seqn, waiting, sent, took, gwait, kept, once,
                 clean, edits, drops, fails, fresh, dirty>>

\* Quits: the copy's process ends (the phone's system kills the app in the background, the app quits) with whatever
\* was on its way, and starts again from what it kept on its disk. Its socket is gone as in Drop. What it agreed with the
\* room (shadow, crev) is written a moment after it changes (ops/live-sync.ts onAgreed), so it may come back as any
\* revision it agreed on before. Keeps = TRUE is the code: its id, its last number and the change on its way are written
\* before that change is sent (ops/live-sync.ts copyFile), so it comes back as the same copy with that change unsure,
\* as after a drop. Keeps = FALSE is the code before: a new id and nothing on its way, measured from its kept shadow.
Quit(c) ==
  /\ Quits /\ drops < MaxDrops /\ joined[c]
  /\ joined' = [joined EXCEPT ![c] = FALSE] /\ live' = [live EXCEPT ![c] = FALSE]
  /\ late' = [late EXCEPT ![c] = @ \o up[c]]
  /\ up' = [up EXCEPT ![c] = <<>>] /\ down' = [down EXCEPT ![c] = <<>>]
  /\ drops' = drops + 1 /\ reader' = [reader EXCEPT ![c] = FALSE]
  /\ \E r \in 0..crev[c] : r <= Len(log) /\ crev' = [crev EXCEPT ![c] = r]
                          /\ shadow' = [shadow EXCEPT ![c] = IF r = 0 THEN 0 ELSE log[r].v]
  /\ IF Keeps THEN UNCHANGED <<waiting, fresh>>
              ELSE waiting' = [waiting EXCEPT ![c] = 0] /\ fresh' = [fresh EXCEPT ![c] = TRUE]
  \* on start every file is compared with what it agreed (ops/live-copy.ts constructor)
  /\ dirty' = [dirty EXCEPT ![c] = TRUE]
  /\ UNCHANGED <<files, rev, log, last, waits, ep, local, seqn, sent, took, gwait, kept, once, clean, edits, fails>>

\* Twins: another process as this copy says hello with a number past this one's (or a kept record behind the room):
\* the room fences it, and this copy, which never heard that hello, numbers its next change at or below the fence
Twin(c) ==
  /\ Twins /\ Ids /\ drops < MaxDrops /\ joined[c]
  /\ last' = [last EXCEPT ![c] = Max(@, seqn[c] + 1)] /\ drops' = drops + 1
  /\ UNCHANGED <<files, rev, log, waits, up, late, down, joined, ep, live, shadow, crev, local, seqn, waiting, sent, took,
                 gwait, kept, once, reader, clean, edits, fails, fresh, dirty>>

\* Another process edits the same folder while a change is on the wire.
\* With exclusive ownership (Twin, Keeps), Edit changes the shared disk;
\* only the owner can Flush. Before ownership (TwinShared), a second
\* process could already have sent different content under that same
\* number. It wins the race, the real change is then ignored by Take.
TwinEdit(c, v) ==
  /\ Twins /\ waiting[c] # 0 /\ v # sent[c] /\ joined[c]
  /\ IF Keeps THEN Edit(c, v)
     ELSE /\ drops < MaxDrops /\ waiting[c] > last[c]
          /\ files' = v /\ rev' = rev + 1 /\ drops' = drops + 1
          /\ log' = Append(log, Applied(rev', v, c, waiting[c], ep[c]))
          /\ down' = Broadcast(Applied(rev', v, c, waiting[c], ep[c]))
          /\ last' = [last EXCEPT ![c] = waiting[c]]
          /\ took' = [took EXCEPT ![c] = waiting[c]]
          /\ UNCHANGED <<waits, up, late, joined, ep, live, shadow, crev, local, seqn, waiting, sent,
                         gwait, kept, once, reader, clean, edits, fails, fresh, dirty>>

Next ==
  \/ \E c \in Copies, v \in Values : Edit(c, v) \/ TwinEdit(c, v)
  \/ \E c \in Copies : Flush(c) \/ Take(c, "up") \/ Take(c, "late") \/ TakeMedia(c) \/ Hear(c) \/ Drop(c) \/ Back(c)
                    \/ Promote(c) \/ TakeFail(c, "up") \/ TakeFail(c, "late") \/ HearRetry(c) \/ Timeout(c)
                    \/ Quit(c) \/ Look(c) \/ Settle(c) \/ Twin(c)
  \/ Restart
  \/ \E i \in 1..Len(waits) : Number(i)

Spec == Init /\ [][Next]_vars
\* every step that is due happens: a copy sends, the room takes, a copy hears, comes back, looks at its stamps
Fair == \A c \in Copies : WF_vars(Flush(c)) /\ WF_vars(Take(c, "up")) /\ WF_vars(Take(c, "late")) /\ WF_vars(Hear(c))
                          /\ WF_vars(Back(c)) /\ WF_vars(Look(c)) /\ WF_vars(Settle(c)) /\ WF_vars(HearRetry(c))
                          /\ WF_vars(Timeout(c))
FairSpec == Spec /\ Fair

\* nothing on its way, every copy joined and live, nothing left to send
Quiet ==
  /\ waits = <<>>
  /\ \A c \in Copies : up[c] = <<>> /\ late[c] = <<>> /\ down[c] = <<>> /\ joined[c] /\ live[c] /\ waiting[c] = 0
                       /\ local[c] = shadow[c]

Agree == Quiet => \A c \in Copies : local[c] = files
\* whatever the folder's watcher drops, every edit reaches every copy in the end (FairSpec)
Converge == <>[](\A c \in Copies : local[c] = files)
\* with every write heard, a copy with nothing on its way knows what it changed: the dirty set covers what differs from
\* the room (the code before dropped a file changed again since its change on its way, when another copy's change
\* made it the room's for a moment: that change landed last, and the edit was never sent)
Noticed == Deaf \/ \A c \in Copies : (waiting[c] = 0 /\ local[c] # shadow[c]) => dirty[c]
Kept == kept
Once == once
Knows == \A c \in Copies : waiting[c] = gwait[c]
DeviceLimit == Cardinality(Editors) <= MaxDevices
ReadersChangeNothing == clean
\* with no watchdog, a copy may wait for good on an answer that never comes (its edits then never leave it)
Answered == Watchdog \/ \A c \in Copies : ~Hung(c)
\* no copy waits on an answer only the watchdog ends, unless the room failed with no answer (Silent)
NoWait == Silent \/ \A c \in Copies : ~Hung(c)
\* what the room holds in memory is what its storage holds, whenever nothing waits on bytes()
InStorage == waits = <<>> => files = Stored
=============================================================================
