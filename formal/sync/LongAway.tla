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
\* A hello's answer may be lost (LostAnswer: the room took the hello, then the socket dropped), and B says hello again
\* (Room.tla TwoDrops). KeepAnswer = TRUE is the code: the room keeps what it answered, the last number it applied or
\* that it forgot B (Seen.forgot), and answers it again until B gives a number past the fence. FALSE is the code before:
\* after a forgot answer it kept 0 applied, so the second hello heard that nothing landed and B sent its change again.
\* A may delete what B edits (Gone; what is made again under its id is another element, so it stays gone for B). An edit
\* that finds it gone has no place. SaysGone = TRUE is the code: the room's answer, or the project it sends when that answer
\* was lost, says which of B's edits had none (Applied.nowhere), and a forgotten B looks for it itself; B keeps them aside.
\* FALSE is the code before: a change on its way as B went was taken as landed, or as already in the room, and gone unsaid.

EXTENDS Naturals, Sequences

CONSTANTS MaxA, MaxB, MaxSeq, ResumeMarks, Forgot, KeepAnswer, SaysGone

Init0 == [by |-> "A", id |-> 0]
Gone == [by |-> "gone", id |-> 0]

VARIABLES
  files,    \* the room's value
  hist,     \* every value the room has had (a write may set one back: an undo)
  known,    \* the room still knows B's id (RoomCore.seen)
  done,     \* the last of B's numbers it applied (Seen.done)
  fence,    \* the last of B's numbers it applied or fenced (Seen.seq)
  rforgot,  \* the room's last answer to B said it forgot B (Seen.forgot)
  wire,     \* B's changes on their way to the room, in order (a message may still land after B let its socket go)
  took,     \* ghost: the last of B's numbers the room applied, kept even when the room lets go of B's id
  landed,   \* ghost: B's edits the room applied
  nowhere,  \* B's edits that reached the room with no place there
  replay,   \* ghost: the room applied a landed edit of B's again over a later value
  aside,    \* B's edits kept aside on B
  local, shadow, dirty, flight, fv, seq, mode, conn,
  aEdits, bEdits, bLast, forgets, losts

vars == <<files, hist, known, done, fence, rforgot, wire, took, landed, nowhere, replay, aside, local, shadow, dirty, flight, fv, seq, mode,
          conn, aEdits, bEdits, bLast, forgets, losts>>

Max(a, b) == IF a > b THEN a ELSE b

Init ==
  /\ files = Init0 /\ hist = {Init0} /\ known = TRUE /\ done = 0 /\ fence = 0 /\ rforgot = FALSE /\ wire = <<>>
  /\ took = 0 /\ landed = {} /\ nowhere = {} /\ replay = FALSE /\ aside = {}
  /\ local = Init0 /\ shadow = Init0 /\ dirty = FALSE /\ flight = 0 /\ fv = Init0 /\ seq = 0
  /\ mode = "on" /\ conn = TRUE /\ aEdits = 0 /\ bEdits = 0 /\ bLast = 0 /\ forgets = 0 /\ losts = 0

Room == <<files, hist, known, done, fence, rforgot, took, landed, nowhere, replay>>
B == <<local, shadow, dirty, flight, fv, seq, mode, conn, bEdits, bLast, aside>>

\* A writes a new value, or one the room had before (an undo)
AWrite(v) ==
  /\ aEdits < MaxA /\ files # Gone
  /\ files' = v /\ hist' = hist \cup {v} /\ aEdits' = aEdits + 1
  /\ UNCHANGED <<known, done, fence, rforgot, wire, took, landed, nowhere, replay, aside, local, shadow, dirty, flight, fv, seq, mode, conn,
                 bEdits, bLast, forgets, losts>>

\* B edits; heard (LiveSync.noteWrite, its stamps) only while its link runs
BEdit ==
  /\ bEdits < MaxB /\ local # Gone
  /\ bEdits' = bEdits + 1 /\ bLast' = bEdits + 1
  /\ local' = [by |-> "B", id |-> bEdits + 1]
  /\ dirty' = IF mode = "on" THEN TRUE ELSE dirty
  /\ UNCHANGED <<files, hist, known, done, fence, rforgot, wire, took, landed, nowhere, replay, aside, shadow, flight, fv, seq, mode,
                 conn, aEdits, forgets, losts>>

\* LiveSync.flush: one change at a time, numbered (CopyKeep.next keeps it before it goes)
BFlush ==
  /\ mode = "on" /\ conn /\ flight = 0 /\ dirty /\ local # shadow /\ seq < MaxSeq
  /\ seq' = seq + 1 /\ flight' = seq + 1 /\ fv' = local /\ dirty' = FALSE
  /\ wire' = Append(wire, [seq |-> seq + 1, val |-> local])
  /\ UNCHANGED <<Room, local, shadow, mode, conn, aEdits, bEdits, bLast, aside, forgets, losts>>

\* RoomCore "change": a number at or below the fence is ignored while the room knows B
RoomTake ==
  /\ wire # <<>>
  /\ LET m == Head(wire) IN
       /\ wire' = Tail(wire)
       /\ IF known /\ m.seq <= fence
            THEN UNCHANGED Room
            ELSE /\ IF files = Gone
                      THEN nowhere' = nowhere \cup {m.val.id} /\ UNCHANGED <<files, hist, replay, landed>>
                      ELSE /\ files' = m.val /\ hist' = hist \cup {m.val}
                           /\ replay' = (replay \/ (m.val.id \in landed /\ files # m.val))
                           /\ landed' = landed \cup {m.val.id} /\ UNCHANGED nowhere
                 /\ took' = Max(took, m.seq) /\ done' = m.seq /\ fence' = Max(fence, m.seq) /\ known' = TRUE
                 /\ rforgot' = FALSE
  /\ UNCHANGED <<B, aEdits, forgets, losts>>

\* a message on a socket B let go never arrives
Lose ==
  /\ ~conn /\ wire # <<>> /\ wire' = Tail(wire)
  /\ UNCHANGED <<Room, B, aEdits, forgets, losts>>

\* the room's answer to B's change, on the socket it was sent on
BAnswer ==
  /\ mode = "on" /\ conn /\ flight # 0 /\ took >= flight
  /\ flight' = 0 /\ shadow' = fv
  /\ aside' = IF fv.id \in nowhere /\ SaysGone THEN aside \cup {fv.id} ELSE aside
  /\ UNCHANGED <<Room, wire, local, dirty, fv, seq, mode, conn, aEdits, bEdits, bLast, forgets, losts>>

\* another copy's change heard live (applyRemote): what changed here stays on top, or has no place (Dropped.apply)
BHear ==
  /\ mode = "on" /\ conn /\ flight = 0 /\ shadow # files
  /\ LET mine == dirty /\ local # shadow IN
       /\ local' = IF mine /\ files # Gone THEN local ELSE files
       /\ dirty' = (dirty /\ files # Gone)
       /\ aside' = IF mine /\ files = Gone THEN aside \cup {local.id} ELSE aside
  /\ shadow' = files
  /\ UNCHANGED <<Room, wire, flight, fv, seq, mode, conn, aEdits, bEdits, bLast, forgets, losts>>

\* offline for LINK_GIVE_UP_MS: the link stops (LiveSync.stop); its change on its way is unsure
Pause ==
  /\ mode = "on" /\ mode' = "paused" /\ conn' = FALSE
  /\ UNCHANGED <<Room, wire, local, shadow, dirty, flight, fv, seq, aEdits, bEdits, bLast, aside, forgets, losts>>

\* the process ends: what it kept is its id, its number, the change on its way and what it agreed
Quit ==
  /\ mode \in {"on", "paused"} /\ mode' = "off" /\ conn' = FALSE /\ dirty' = FALSE
  /\ UNCHANGED <<Room, wire, local, shadow, flight, fv, seq, aEdits, bEdits, bLast, aside, forgets, losts>>

\* 30 days unheard of: the room lets go of B's id and its numbers (SEEN_FOR); a message on a socket long gone has
\* landed or never will by then
Forget ==
  /\ forgets < 1 /\ mode # "on" /\ known /\ wire = <<>>
  /\ known' = FALSE /\ done' = 0 /\ fence' = 0 /\ rforgot' = FALSE /\ forgets' = forgets + 1
  /\ UNCHANGED <<files, hist, wire, took, landed, nowhere, replay, B, aEdits, losts>>

\* What the room answers B's hello (RoomCore hello, join): it forgot B (it let go of B's id, or said so last and B gives
\* no number past the fence), or the last of B's numbers it applied
Forgot0 == seq > 0 /\ (~known \/ (rforgot /\ seq <= fence))
Last == IF ~known THEN 0 ELSE IF rforgot THEN fence ELSE done

\* the room takes the hello: every number up to B's is fenced, and it keeps what it answered (KeepAnswer) or, before,
\* 0 applied for a copy it had forgotten
RoomHello ==
  /\ known' = TRUE /\ fence' = Max(IF known THEN fence ELSE 0, seq)
  /\ done' = IF KeepAnswer THEN (IF Forgot0 THEN 0 ELSE Last) ELSE IF known THEN done ELSE 0
  /\ rforgot' = (KeepAnswer /\ Forgot = "flag" /\ Forgot0)

\* back, and the answer lost: the room took the hello, the socket dropped before B heard it; B is still away
LostAnswer ==
  /\ mode \in {"paused", "off"} /\ losts < 1 /\ losts' = losts + 1
  /\ RoomHello
  /\ UNCHANGED <<files, hist, wire, took, landed, nowhere, replay, B, aEdits, forgets>>

\* back: hello, and the room's whole project (its log no longer reaches B's revision), saying the last of B's numbers
\* it applied, or that it forgot B; then every number up to B's is fenced
Back ==
  /\ mode \in {"paused", "off"}
  /\ LET forgot == Forgot0
         \* the change on its way taken as landed
         taken == flight # 0 /\ ((~forgot /\ Last >= flight)
                                 \/ (forgot /\ (Forgot = "flag" \/ (Forgot = "guess" /\ files # shadow))))
         \* a change taken as landed only because the room forgot, that is not the room's value: kept aside
         blind == taken /\ forgot
         base == IF taken THEN fv ELSE shadow
         \* started again: every file measured (a restart always; a paused link with ResumeMarks), and a change on its
         \* way the room never applied measured again
         d == mode = "off" \/ ResumeMarks \/ dirty \/ (flight # 0 /\ ~taken)
         mine == d /\ local # base
         lost == \/ blind /\ files # fv /\ (SaysGone \/ files # Gone)
                 \/ taken /\ ~forgot /\ fv.id \in nowhere /\ SaysGone
     IN /\ local' = IF mine /\ files # Gone THEN local ELSE files
        /\ dirty' = (mine /\ files # Gone)
        /\ aside' = aside \cup (IF lost THEN {fv.id} ELSE {}) \cup (IF mine /\ files = Gone THEN {local.id} ELSE {})
  /\ shadow' = files /\ flight' = 0 /\ mode' = "on" /\ conn' = TRUE
  /\ RoomHello
  /\ UNCHANGED <<files, hist, wire, took, landed, nowhere, replay, fv, seq, aEdits, bEdits, bLast, forgets, losts>>

Next ==
  \/ \E v \in hist \cup {[by |-> "A", id |-> aEdits + 1], Gone} : AWrite(v)
  \/ BEdit \/ BFlush \/ RoomTake \/ Lose \/ BAnswer \/ BHear \/ Pause \/ Quit \/ Forget \/ LostAnswer \/ Back

Spec == Init /\ [][Next]_vars

Quiet == mode = "on" /\ conn /\ flight = 0 /\ wire = <<>> /\ shadow = files /\ ~(dirty /\ local # shadow)

NoSilentLoss == Quiet => (bLast = 0 \/ bLast \in landed \/ bLast \in aside)
NoReplay == ~replay
\* witness (LongAwayWitness.cfg): the room forgot B and B kept its change aside, so that path is reached
NoAside == aside = {}
=============================================================================
