---------------------------- MODULE Rejoin ----------------------------
\* A member let go of an organization while their copy B is open, then added back (docs/decisions/sync.md#rejoin;
\* found in a two-member UAT run, #2042). The room turns B away (RoomAccess.withdraw: ACCESS_ENDED on B's socket, which
\* it closes; a hello while B is not a member is answered the same, RoomCore hello), and B's link goes to error
\* (ops/live-copy.ts receive). B keeps editing here meanwhile (LiveSync.noteWrite). Another member, A, keeps writing
\* the room's value. Room.tla checks drops, quits and failures with every copy a member; this model adds membership
\* taken away and given back, with one property of one file standing for the project.
\*
\* Properties:
\*   Rejoins       (FairSpec) once B is a member for good, B's link is not turned away for good: it says hello again and
\*                 is let in (LiveSync.rejoin: the backoff of ops/live-rejoin.ts, or live_sync_reconnect).
\*   NoReplay      the room never applies one of B's edits again after it landed, over a value written since: a change
\*                 on its way when B was turned away is never sent again over A's later edit.
\*   NoSilentLoss  when B is quiet again, its last edit landed in the room.
\*
\* Retry = TRUE is the code: a copy turned away for access says hello again (on a backoff; abstracted to "eventually").
\* FALSE is the code before: nothing moved the link out of error, and only a restart of the process reconnected.
\* KeepUnsure = TRUE is the code: the link's error state keeps the change on its way unsure (ops/live-link.ts
\* refusedOf), so the hello's answer says whether it landed, as after a drop. FALSE is the code before: the refusal
\* forgot it and marked its files changed here (pending), so back in the same process it was measured from the room's
\* files alone and sent again.

EXTENDS Naturals, Sequences

CONSTANTS MaxA, MaxB, MaxSeq, MaxDrops, MaxRemoves, Retry, KeepUnsure

Init0 == [by |-> "A", id |-> 0]

VARIABLES
  files,    \* the room's value
  hist,     \* every value the room has had (a write may set one back: an undo)
  member,   \* B belongs to the organization the project is in
  done,     \* the last of B's numbers the room applied (Seen.done)
  fence,    \* the last of B's numbers it applied or fenced (Seen.seq)
  wire,     \* B's changes on their way to the room, in order (a message may still land after B let its socket go)
  wd,       \* B's socket was withdrawn: the room turned it away, and takes nothing more from it
  landed,   \* ghost: B's edits the room applied
  replay,   \* ghost: the room applied a landed edit of B's again over a later value
  link,     \* B's link: "live", "offline" (socket dropped, says hello again), "refused" (Link error)
  local, shadow, dirty,
  flight,   \* the number of B's change on its way, or unsure since a drop or a refusal; 0 when none
  fv,       \* the value it carries
  seq,      \* the last number B gave a change
  aEdits, bEdits, bLast, drops, removes

vars == <<files, hist, member, done, fence, wire, wd, landed, replay, link, local, shadow, dirty, flight, fv, seq,
          aEdits, bEdits, bLast, drops, removes>>

Max(a, b) == IF a > b THEN a ELSE b

Init ==
  /\ files = Init0 /\ hist = {Init0} /\ member = TRUE /\ done = 0 /\ fence = 0 /\ wire = <<>> /\ wd = FALSE
  /\ landed = {} /\ replay = FALSE
  /\ link = "live" /\ local = Init0 /\ shadow = Init0 /\ dirty = FALSE /\ flight = 0 /\ fv = Init0 /\ seq = 0
  /\ aEdits = 0 /\ bEdits = 0 /\ bLast = 0 /\ drops = 0 /\ removes = 0

Room == <<files, hist, member, done, fence, wd, landed, replay>>
B == <<link, local, shadow, dirty, flight, fv, seq, bEdits, bLast>>

\* A writes a new value, or one the room had before (an undo)
AWrite(v) ==
  /\ aEdits < MaxA
  /\ files' = v /\ hist' = hist \cup {v} /\ aEdits' = aEdits + 1
  /\ UNCHANGED <<member, done, fence, wire, wd, landed, replay, B, drops, removes>>

\* B edits, whatever its link: heard (LiveSync.noteWrite), kept here, sent once it can
BEdit ==
  /\ bEdits < MaxB
  /\ bEdits' = bEdits + 1 /\ bLast' = bEdits + 1
  /\ local' = [by |-> "B", id |-> bEdits + 1] /\ dirty' = TRUE
  /\ UNCHANGED <<Room, wire, link, shadow, flight, fv, seq, aEdits, drops, removes>>

\* LiveSync.flush: one change at a time, numbered. On a socket the room withdrew it goes nowhere (refused, never applied)
BFlush ==
  /\ link = "live" /\ flight = 0 /\ dirty /\ local # shadow /\ seq < MaxSeq
  /\ seq' = seq + 1 /\ flight' = seq + 1 /\ fv' = local /\ dirty' = FALSE
  /\ wire' = IF wd THEN wire ELSE Append(wire, [seq |-> seq + 1, val |-> local])
  /\ UNCHANGED <<Room, link, local, shadow, aEdits, bEdits, bLast, drops, removes>>

\* RoomCore "change": from a member only; a number at or below the fence is ignored
RoomTake ==
  /\ wire # <<>> /\ member
  /\ LET m == Head(wire) IN
       /\ wire' = Tail(wire)
       /\ IF m.seq <= fence
            THEN UNCHANGED <<files, hist, done, fence, landed, replay>>
            ELSE /\ files' = m.val /\ hist' = hist \cup {m.val}
                 /\ replay' = (replay \/ (m.val.id \in landed /\ files # m.val))
                 /\ landed' = landed \cup {m.val.id}
                 /\ done' = m.seq /\ fence' = Max(fence, m.seq)
  /\ UNCHANGED <<member, wd, B, aEdits, drops, removes>>

\* a message on a socket B let go, or the room withdrew, never arrives
Lose ==
  /\ (link # "live" \/ wd) /\ wire # <<>> /\ wire' = Tail(wire)
  /\ UNCHANGED <<Room, B, aEdits, drops, removes>>

\* the room's answer to B's change, on the socket it was sent on
BAnswer ==
  /\ link = "live" /\ ~wd /\ flight # 0 /\ done >= flight
  /\ flight' = 0 /\ shadow' = fv
  /\ UNCHANGED <<Room, wire, link, local, dirty, fv, seq, aEdits, bEdits, bLast, drops, removes>>

\* another copy's change heard live (applyRemote): what changed here stays on top
BHear ==
  /\ link = "live" /\ ~wd /\ flight = 0 /\ shadow # files
  /\ local' = IF dirty /\ local # shadow THEN local ELSE files
  /\ shadow' = files
  /\ UNCHANGED <<Room, wire, link, dirty, flight, fv, seq, aEdits, bEdits, bLast, drops, removes>>

\* the network drops B's socket: its change on its way is unsure
Drop ==
  /\ link = "live" /\ drops < MaxDrops
  /\ link' = "offline" /\ wd' = FALSE /\ drops' = drops + 1
  /\ UNCHANGED <<files, hist, member, done, fence, wire, landed, replay, local, shadow, dirty, flight, fv, seq,
                 aEdits, bEdits, bLast, removes>>

\* the organization lets B go (member-left): the room withdraws B's socket, its refusal on its way to B
Remove ==
  /\ member /\ removes < MaxRemoves
  /\ member' = FALSE /\ removes' = removes + 1
  /\ wd' = (link = "live")
  /\ UNCHANGED <<files, hist, done, fence, wire, landed, replay, B, aEdits, drops>>

\* B is added back (in WorkOS); nothing tells B
Admit ==
  /\ ~member /\ member' = TRUE
  /\ UNCHANGED <<files, hist, done, fence, wire, wd, landed, replay, B, aEdits, drops, removes>>

\* the copy goes to error (LiveSync.receive, "error"): the change on its way stays unsure (KeepUnsure), or, before,
\* is forgotten with its files marked changed here
Refused ==
  /\ link' = "refused"
  /\ IF KeepUnsure THEN UNCHANGED <<flight, dirty>>
                   ELSE flight' = 0 /\ dirty' = (dirty \/ flight # 0)

\* B hears the refusal on its live socket
Refuse ==
  /\ link = "live" /\ wd
  /\ Refused /\ wd' = FALSE
  /\ UNCHANGED <<files, hist, member, done, fence, wire, landed, replay, local, shadow, fv, seq, aEdits, bEdits, bLast,
                 drops, removes>>

\* B says hello: after a drop always (helloWait); turned away, only with Retry (the backoff, or 重新连接). A non-member
\* is turned away again; a member gets the room's project and the last of B's numbers it applied, then the fence
Back ==
  /\ link = "offline" \/ (link = "refused" /\ Retry)
  /\ IF ~member
       THEN /\ Refused
            /\ UNCHANGED <<local, shadow>>
       ELSE LET taken == flight # 0 /\ done >= flight
                base == IF taken THEN fv ELSE shadow
                \* a change on its way the room never applied is measured again from disk
                d == dirty \/ (flight # 0 /\ ~taken)
            IN /\ local' = IF d /\ local # base THEN local ELSE files
               /\ dirty' = (d /\ local # base)
               /\ shadow' = files /\ flight' = 0 /\ link' = "live"
  /\ fence' = IF member THEN Max(fence, seq) ELSE fence
  /\ UNCHANGED <<files, hist, member, done, wire, wd, landed, replay, fv, seq, aEdits, bEdits, bLast, drops, removes>>

Next ==
  \/ \E v \in hist \cup {[by |-> "A", id |-> aEdits + 1]} : AWrite(v)
  \/ BEdit \/ BFlush \/ RoomTake \/ Lose \/ BAnswer \/ BHear \/ Drop \/ Remove \/ Admit \/ Refuse \/ Back

Spec == Init /\ [][Next]_vars
\* every step of B's and the room's that is due happens (not A's edits, a drop, a removal or an admission)
FairSpec == Spec /\ WF_vars(BFlush) /\ WF_vars(RoomTake) /\ WF_vars(BAnswer) /\ WF_vars(BHear) /\ WF_vars(Refuse)
                 /\ WF_vars(Back)

Quiet == link = "live" /\ ~wd /\ flight = 0 /\ wire = <<>> /\ shadow = files /\ ~(dirty /\ local # shadow)

NoSilentLoss == Quiet => (bLast = 0 \/ bLast \in landed)
NoReplay == ~replay
Rejoins == <>[]member => <>[](link # "refused")
\* witness (RejoinWitness.cfg): B is turned away holding a change the room applied before, unsure, so that path is reached
NoUnsureRefused == ~(link = "refused" /\ flight # 0 /\ done >= flight)
=============================================================================
