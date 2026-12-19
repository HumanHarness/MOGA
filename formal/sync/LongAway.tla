---------------------------- MODULE LongAway ----------------------------
\* A copy away for long (docs/decisions/sync.md#offline, #reconnect; issue #2048): B's link pauses after
\* LINK_GIVE_UP_MS offline (ops/live-sync.ts pause: LiveSync.stop) and starts again (reconnectLiveSync: start), or its
\* process ends and starts again from what it kept (ops/live-keep.ts). Meanwhile another copy, A, keeps writing, the
\* room's change log lets go of B's revision (LOG), and after 30 days unheard of the room lets go of B's id and the
\* numbers it applied from it (SEEN_FOR, hub/room-store.ts load). B comes back with a hello and the room sends its
\* whole project (state). Room.tla checks drops, quits and failures with the log and the id always kept; this model
\* adds what a long time away lets go of, with one property of one file standing for the project.
\*
\* Properties:
\*   NoSilentLoss  when B is quiet again, its last edit landed in the room once, or is kept aside on B (ops/live-dropped.ts,
\*                 SyncStatus.aside): never just written over with the room's value.
\*   NoReplay      the room never applies one of B's edits again after it landed, over a value written since: an old
\*                 edit never goes over another copy's later one.
\*
\* ResumeMarks = TRUE is the code: a copy started again measures every file against what it agreed (LiveSync.start), as a
\* restarted process does. FALSE is the code before: its stamps were taken again on start, so an edit made while it was
\* paused (an operation whose write signal it no longer heard, an editor) was taken for what the room agreed.
\* Forgot is how a hello is answered when the room let go of B's id: "flag" is the code (RoomCore.join `forgot`: the log
\* no longer says whether B's last change landed, and B takes it as landed, keeping it aside where the room's value is
\* not it); "none" is the code before (the answer said 0 applied, and B sent it again); "guess" sends it again only when
\* the room's value is still what B agreed, which a later write setting it back defeats.

EXTENDS Naturals, Sequences

CONSTANTS MaxA, MaxB, MaxSeq, ResumeMarks, Forgot

Init0 == [by |-> "A", id |-> 0]

VARIABLES
  files,    \* the room's value
  hist,     \* every value the room has had (a write may set one back: an undo)
  known,    \* the room still knows B's id (RoomCore.seen)
  done,     \* the last of B's numbers it applied (Seen.done)
  fence,    \* the last of B's numbers it applied or fenced (Seen.seq)
  wire,     \* B's changes on their way to the room, in order (a message may still land after B let its socket go)
  took,     \* ghost: the last of B's numbers the room applied, kept even when the room lets go of B's id
  landed,   \* ghost: B's edits the room applied
  replay,   \* ghost: the room applied a landed edit of B's again over a later value
  aside,    \* B's edits kept aside on B
  local, shadow, dirty, flight, fv, seq, mode, conn,
  aEdits, bEdits, bLast, forgets

vars == <<files, hist, known, done, fence, wire, took, landed, replay, aside, local, shadow, dirty, flight, fv, seq, mode,
          conn, aEdits, bEdits, bLast, forgets>>

Max(a, b) == IF a > b THEN a ELSE b

Init ==
  /\ files = Init0 /\ hist = {Init0} /\ known = TRUE /\ done = 0 /\ fence = 0 /\ wire = <<>>
  /\ took = 0 /\ landed = {} /\ replay = FALSE /\ aside = {}
  /\ local = Init0 /\ shadow = Init0 /\ dirty = FALSE /\ flight = 0 /\ fv = Init0 /\ seq = 0
  /\ mode = "on" /\ conn = TRUE /\ aEdits = 0 /\ bEdits = 0 /\ bLast = 0 /\ forgets = 0

Room == <<files, hist, known, done, fence, took, landed, replay>>
B == <<local, shadow, dirty, flight, fv, seq, mode, conn, bEdits, bLast, aside>>

\* A writes a new value, or one the room had before (an undo)
AWrite(v) ==
  /\ aEdits < MaxA
  /\ files' = v /\ hist' = hist \cup {v} /\ aEdits' = aEdits + 1
  /\ UNCHANGED <<known, done, fence, wire, took, landed, replay, aside, local, shadow, dirty, flight, fv, seq, mode, conn,
                 bEdits, bLast, forgets>>

\* B edits; heard (LiveSync.noteWrite, its stamps) only while its link runs
BEdit ==
  /\ bEdits < MaxB
  /\ bEdits' = bEdits + 1 /\ bLast' = bEdits + 1
  /\ local' = [by |-> "B", id |-> bEdits + 1]
  /\ dirty' = IF mode = "on" THEN TRUE ELSE dirty
  /\ UNCHANGED <<files, hist, known, done, fence, wire, took, landed, replay, aside, shadow, flight, fv, seq, mode, conn,
                 aEdits, forgets>>

\* LiveSync.flush: one change at a time, numbered (CopyKeep.next keeps it before it goes)
BFlush ==
  /\ mode = "on" /\ conn /\ flight = 0 /\ dirty /\ local # shadow /\ seq < MaxSeq
  /\ seq' = seq + 1 /\ flight' = seq + 1 /\ fv' = local /\ dirty' = FALSE
  /\ wire' = Append(wire, [seq |-> seq + 1, val |-> local])
  /\ UNCHANGED <<Room, local, shadow, mode, conn, aEdits, bEdits, bLast, aside, forgets>>

\* RoomCore "change": a number at or below the fence is ignored while the room knows B
RoomTake ==
  /\ wire # <<>>
  /\ LET m == Head(wire) IN
       /\ wire' = Tail(wire)
       /\ IF known /\ m.seq <= fence
            THEN UNCHANGED Room
            ELSE /\ files' = m.val /\ hist' = hist \cup {m.val}
                 /\ replay' = (replay \/ (m.val.id \in landed /\ files # m.val))
                 /\ landed' = landed \cup {m.val.id}
                 /\ took' = Max(took, m.seq) /\ done' = m.seq /\ fence' = Max(fence, m.seq) /\ known' = TRUE
  /\ UNCHANGED <<B, aEdits, forgets>>

\* a message on a socket B let go never arrives
Lose ==
  /\ ~conn /\ wire # <<>> /\ wire' = Tail(wire)
  /\ UNCHANGED <<Room, B, aEdits, forgets>>

\* the room's answer to B's change, on the socket it was sent on
BAnswer ==
  /\ mode = "on" /\ conn /\ flight # 0 /\ took >= flight
  /\ flight' = 0 /\ shadow' = fv
  /\ UNCHANGED <<Room, wire, local, dirty, fv, seq, mode, conn, aEdits, bEdits, bLast, aside, forgets>>

\* another copy's change heard live (applyRemote): what changed here stays on top
BHear ==
  /\ mode = "on" /\ conn /\ flight = 0 /\ shadow # files
  /\ local' = IF dirty /\ local # shadow THEN local ELSE files
  /\ shadow' = files
  /\ UNCHANGED <<Room, wire, dirty, flight, fv, seq, mode, conn, aEdits, bEdits, bLast, aside, forgets>>

\* offline for LINK_GIVE_UP_MS: the link stops (LiveSync.stop); its change on its way is unsure
Pause ==
  /\ mode = "on" /\ mode' = "paused" /\ conn' = FALSE
  /\ UNCHANGED <<Room, wire, local, shadow, dirty, flight, fv, seq, aEdits, bEdits, bLast, aside, forgets>>

\* the process ends: what it kept is its id, its number, the change on its way and what it agreed
Quit ==
  /\ mode \in {"on", "paused"} /\ mode' = "off" /\ conn' = FALSE /\ dirty' = FALSE
  /\ UNCHANGED <<Room, wire, local, shadow, flight, fv, seq, aEdits, bEdits, bLast, aside, forgets>>

\* 30 days unheard of: the room lets go of B's id and its numbers (SEEN_FOR); a message on a socket long gone has
\* landed or never will by then
Forget ==
  /\ forgets < 1 /\ mode # "on" /\ known /\ wire = <<>>
  /\ known' = FALSE /\ done' = 0 /\ fence' = 0 /\ forgets' = forgets + 1
  /\ UNCHANGED <<files, hist, wire, took, landed, replay, B, aEdits>>

\* back: hello, and the room's whole project (its log no longer reaches B's revision), saying the last of B's numbers
\* it applied, or that it forgot B; then every number up to B's is fenced
Back ==
  /\ mode \in {"paused", "off"}
  /\ LET forgot == ~known /\ seq > 0
         \* the change on its way taken as landed
         taken == flight # 0 /\ ((known /\ done >= flight)
                                 \/ (forgot /\ (Forgot = "flag" \/ (Forgot = "guess" /\ files # shadow))))
         \* a change taken as landed only because the room forgot, that is not the room's value: kept aside
         blind == taken /\ ~(known /\ done >= flight)
         base == IF taken THEN fv ELSE shadow
         \* started again: every file measured (a restart always; a paused link with ResumeMarks), and a change on its
         \* way the room never applied measured again
         d == mode = "off" \/ ResumeMarks \/ dirty \/ (flight # 0 /\ ~taken)
     IN /\ local' = IF d /\ local # base THEN local ELSE files
        /\ dirty' = (d /\ local # base)
        /\ aside' = IF blind /\ files # fv THEN aside \cup {fv.id} ELSE aside
  /\ shadow' = files /\ flight' = 0 /\ mode' = "on" /\ conn' = TRUE
  /\ known' = TRUE /\ fence' = Max(IF known THEN fence ELSE 0, seq) /\ done' = IF known THEN done ELSE 0
  /\ UNCHANGED <<files, hist, wire, took, landed, replay, fv, seq, aEdits, bEdits, bLast, forgets>>

Next ==
  \/ \E v \in hist \cup {[by |-> "A", id |-> aEdits + 1]} : AWrite(v)
  \/ BEdit \/ BFlush \/ RoomTake \/ Lose \/ BAnswer \/ BHear \/ Pause \/ Quit \/ Forget \/ Back

Spec == Init /\ [][Next]_vars

Quiet == mode = "on" /\ conn /\ flight = 0 /\ wire = <<>> /\ shadow = files /\ ~(dirty /\ local # shadow)

NoSilentLoss == Quiet => (bLast = 0 \/ bLast \in landed \/ bLast \in aside)
NoReplay == ~replay
\* witness (LongAwayWitness.cfg): the room forgot B and B kept its change aside, so that path is reached
NoAside == aside = {}
=============================================================================
