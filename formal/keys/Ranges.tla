---------------------------- MODULE Ranges ----------------------------
\* The two cells stand for stretches of one numeric attribute with separate influence,
\* including interpolation into and out of a cut. Overlaps use the same cell. Both
\* recordings are made against Zero. Either socket can reach the room first.
EXTENDS Naturals, Sequences

CONSTANTS Merge, SafeUndo
Writers == {1, 2}
Readers == {1, 2, 3}  \* 3 only understands whole replacement values
Zero == [k \in Writers |-> 0]

VARIABLES target, waiting, room, want, log, seen, local, reversed
vars == <<target, waiting, room, want, log, seen, local, reversed>>

Init ==
  /\ target \in [Writers -> Writers]
  /\ waiting = Writers
  /\ room = Zero /\ want = Zero
  /\ log = <<>>
  /\ seen = [c \in Readers |-> 0]
  /\ local = [c \in Readers |-> Zero]
  /\ reversed = [c \in Writers |-> 0]

\* Only the resolved whole value is published. An old reader applies the same log.
Publish(v) == /\ room' = v
              /\ log' = Append(log, v)
              /\ UNCHANGED <<target, seen, local>>

Deliver(c) ==
  LET k == target[c]
      sent == [Zero EXCEPT ![k] = c]
      other == 3 - k
  IN /\ c \in waiting
     /\ waiting' = waiting \ {c}
     /\ Publish(IF Merge /\ room[k] = 0 THEN [sent EXCEPT ![other] = room[other]] ELSE sent)
     /\ want' = [want EXCEPT ![k] = c]
     /\ UNCHANGED reversed

\* Per-copy reversal once the writer has caught up. A newer overlapping peer
\* edit blocks this history item, even when the older writer tries to redo.
Reverse(c) ==
  LET k == target[c]
      undo == reversed[c] = 0
      v == IF undo THEN 0 ELSE c
      before == IF SafeUndo THEN local[c] ELSE Zero
  IN /\ waiting = {} /\ seen[c] = Len(log)
     /\ reversed[c] < 2
     /\ room[k] = (IF undo THEN c ELSE 0)
     /\ Publish([before EXCEPT ![k] = v])
     /\ want' = [want EXCEPT ![k] = v]
     /\ reversed' = [reversed EXCEPT ![c] = @ + 1]
     /\ UNCHANGED waiting

Receive(c) ==
  /\ seen[c] < Len(log)
  /\ local' = [local EXCEPT ![c] = log[seen[c]+1]]
  /\ seen' = [seen EXCEPT ![c] = @ + 1]
  /\ UNCHANGED <<target, waiting, room, want, log, reversed>>

Next == (\E c \in Writers : Deliver(c) \/ Reverse(c)) \/ (\E c \in Readers : Receive(c))
Spec == Init /\ [][Next]_vars
Kept == room = want
Agree == \A c \in Readers : seen[c] = Len(log) => local[c] = room
=============================================================================
