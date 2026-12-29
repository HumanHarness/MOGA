---------------------------- MODULE Interleaved ----------------------------
\* #2044. Two writers record stretches of one numeric attribute while away from the room, from the same base, and each
\* sends everything it recorded as one change (ops/live-copy.ts flush diffs the shadow against the disk once). Cells
\* 1..4 stand for four stretches with separate influence (Ranges.tla's cells; interpolation into and out of a cut stays
\* inside its cell). A writer's batch may hold several cells, e.g. A {1, 3} and B {2, 4}.
\*
\* The room applies the later batch on top of the earlier one (core/keyframe-merge.ts mergeCurve, via
\* core/sync-patch.ts resolveCollection). Rule says when it keeps both:
\*   "hull"   before #2044: a batch's influence is one window from its first to its last changed stop (span); both are kept
\*            only when one batch's changes lie wholly outside the other's window (outside, insert in either order)
\*   "cells"  the code: each batch's changed stretches compared one by one (keyframe-merge.ts windows): kept when no
\*            stretch is changed by both
\*   "unread" as "cells", but with the batches written in two units (mixed) the numbers are compared as they are, so
\*            stretches that meet are taken for apart (#3118 at first: 30f read as 30 beside 1.2 seconds)
\*   "none"   no range merge at all: the later batch replaces the whole value (a room before #1621, an old client)
\* mixed: one writer wrote its times in frames and the other in seconds. The room has no fps to compare them by, so the
\* code merges nothing ("cells" refuses), and the later batch replaces the whole value.
\* Otherwise the later batch replaces the whole value. Then the earlier writer's stretches are gone from the room.
\*
\* Who can get them back: before #2044 the overwritten value was kept only when the later copy heard the earlier batch
\* before it sent its own (ops/live-over.ts overlap on the hello's catch-up, `over` on the change, Overs on both devices),
\* and only in each device's memory (Overs, lost on restart). Keep (the code, hub/room-kept.ts): the room itself keeps
\* the replaced value whenever it refuses a merge. Durable (the code): a kept version is in the room's storage and
\* survives a copy's restart; every join says the list.
\*
\* Evict: the room lets a kept version go (the code: past 50, 1 MiB or 30 days, hub/room-kept.ts fresh). Nothing tells
\* the person then, so NoSilentLoss breaks (InterleavedEvict.cfg): the bound is the decision.
\*
\* Abstracted away (checked by test/collaboration-interleaved-keys.test.ts or not at all): the code's merge rule is stricter
\* than "no common cell" (touching or widened stretches refuse), the per-value and per-change size budgets (a value over
\* them is said but kept only in the told copies' memory), putting a kept version back and settling it, and a resend.
\*
\* Properties:
\*   Kept         both writers done and their batches, in one unit, touch no common stretch: every stretch holds its writer's value
\*   NoSilentLoss a done writer's stretch is in the room or in a kept version someone can still restore
\*   Agree        a reader (3 joins from an empty folder at any time) that read the whole log has the room's value
EXTENDS Naturals, FiniteSets, Sequences

CONSTANTS Rule, Keep, Durable, MaxRestarts, Evict
Writers == {1, 2}
Readers == {1, 2, 3}
Cells == 1..4
Base == [i \in Cells |-> 0]
Batches == SUBSET Cells \ {{}}

VARIABLES edits, mixed, phase, known, room, kept, log, seen, local, restarts
vars == <<edits, mixed, phase, known, room, kept, log, seen, local, restarts>>

Mine(w) == [i \in Cells |-> IF i \in edits[w] THEN w ELSE 0]
Min(S) == CHOOSE x \in S : \A y \in S : x <= y
Max(S) == CHOOSE x \in S : \A y \in S : x >= y
Hull(S) == IF S = {} THEN {} ELSE {i \in Cells : Min(S) <= i /\ i <= Max(S)}
Changed(v) == {i \in Cells : v[i] # 0}

Init ==
  /\ edits \in [Writers -> Batches]
  /\ mixed \in BOOLEAN
  /\ phase = [w \in Writers |-> "away"]
  /\ known = [w \in Writers |-> Base]
  /\ room = Base
  /\ kept = {}
  /\ log = <<>>
  /\ seen = [r \in Readers |-> 0]
  /\ local = [r \in Readers |-> Base]
  /\ restarts = 0

\* flush: the batch leaves this copy, measured against the room as this copy last heard it (its hello's catch-up)
Send(w) ==
  /\ phase[w] = "away"
  /\ phase' = [phase EXCEPT ![w] = "flight"]
  /\ known' = [known EXCEPT ![w] = room]
  /\ UNCHANGED <<edits, mixed, room, kept, log, seen, local, restarts>>

Mergeable(w) ==
  LET peer == Changed(room) IN
  CASE Rule = "cells" -> peer = {} \/ (~mixed /\ peer \cap edits[w] = {})
    [] Rule = "unread" -> mixed \/ peer \cap edits[w] = {}
    [] Rule = "hull" -> Hull(edits[w]) \cap peer = {} \/ Hull(peer) \cap edits[w] = {}
    [] OTHER -> peer = {}

\* RoomCore "change": resolved against the room's value now, published as a whole value (older readers apply it too)
Land(w) ==
  LET merged == [i \in Cells |-> IF i \in edits[w] THEN w ELSE room[i]]
      ok == Mergeable(w)
      v == IF ok THEN merged ELSE Mine(w)
      lost == {i \in Changed(room) : v[i] # room[i]}
      \* the sender heard what it overwrites (overlap → over), or the room keeps it itself
      \* (a merge replaces nothing as far as the room knows: it says and keeps nothing)
      told == ~ok /\ (known[w] # Base \/ Keep)
  IN /\ phase[w] = "flight"
     /\ phase' = [phase EXCEPT ![w] = "done"]
     /\ room' = v
     /\ log' = Append(log, v)
     /\ kept' = IF lost # {} /\ told THEN kept \cup {[value |-> room, holders |-> Writers]} ELSE kept
     /\ UNCHANGED <<edits, mixed, known, seen, local, restarts>>

\* A copy's process starts again: what only its memory held is gone (Overs)
Restart(w) ==
  /\ restarts < MaxRestarts
  /\ restarts' = restarts + 1
  /\ kept' = IF Durable THEN kept
             ELSE {[k EXCEPT !.holders = @ \ {w}] : k \in {x \in kept : x.holders # {w}}}
  /\ UNCHANGED <<edits, mixed, phase, known, room, log, seen, local>>

Receive(r) ==
  /\ seen[r] < Len(log)
  /\ local' = [local EXCEPT ![r] = log[seen[r] + 1]]
  /\ seen' = [seen EXCEPT ![r] = @ + 1]
  /\ UNCHANGED <<edits, mixed, phase, known, room, kept, log, restarts>>

\* The room lets a kept version go (Evict on)
LetGo ==
  /\ Evict
  /\ \E k \in kept : kept' = kept \ {k}
  /\ UNCHANGED <<edits, mixed, phase, known, room, log, seen, local, restarts>>

Next == (\E w \in Writers : Send(w) \/ Land(w) \/ Restart(w)) \/ (\E r \in Readers : Receive(r)) \/ LetGo
Spec == Init /\ [][Next]_vars

Done == \A w \in Writers : phase[w] = "done"
Kept == Done /\ ~mixed /\ edits[1] \cap edits[2] = {} => \A w \in Writers : \A i \in edits[w] : room[i] = w
NoSilentLoss ==
  \A w \in Writers : phase[w] = "done" =>
    \A i \in edits[w] : room[i] = w \/ \E k \in kept : k.value[i] = w
Agree == \A r \in Readers : seen[r] = Len(log) => local[r] = room
=============================================================================
