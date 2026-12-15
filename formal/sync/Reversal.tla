---------------------------- MODULE Reversal ----------------------------
\* #1593. Undo.tla checks how history prepares an inverse. Here that undo or
\* redo is already in flight, based on the sender's revision at that operation
\* (numbered 0). The other copy's explicit writes may reach the room before
\* or after it. Both copies consume the applied patches in revision order.
\* Each field begins at 1 and its inverse sets it to 0. A whole parent write
\* overlaps both fields, including a deletion followed by recreation.
EXTENDS Naturals, Sequences

CONSTANTS Policy, Window, MaxWrites
Copies == {1, 2}
Fields == {"x", "y"}
Start == [p \in Fields |-> 1]
VARIABLES room, events, heard, copies, target, waiting, touched, want, exact, partialABA
vars == <<room, events, heard, copies, target, waiting, touched, want, exact, partialABA>>

Init ==
  /\ room = Start
  /\ events = <<>>
  /\ heard = [c \in Copies |-> 0]
  /\ copies = [c \in Copies |-> Start]
  \* Either reverse both fields, or batch an inverse of x with an ordinary
  \* write of y. The ordinary write must survive even a missing revision log.
  /\ target \in {{"x"}, Fields}
  /\ waiting = TRUE
  /\ touched = {}
  /\ want = Start
  /\ exact = TRUE
  /\ partialABA = FALSE

Apply(x, patch) == [p \in Fields |-> IF p \in DOMAIN patch THEN patch[p] ELSE x[p]]
Publish(path, patch) ==
  /\ room' = Apply(room, patch)
  /\ events' = Append(events, [path |-> path, patch |-> patch])
  /\ UNCHANGED <<heard, copies>>

\* A write sent by another copy can name a value already in the room.
\* A local no-op that emitted no patch never enters this sequence.
Explicit(path, value) ==
  /\ Len(events) < MaxWrites + (IF waiting THEN 0 ELSE 1)
  /\ LET changed == IF path = "parent" THEN Fields ELSE {path}
     IN /\ Publish(path, [p \in changed |-> value])
        \* Reference tracks the fields claimed by explicit writes as they
        \* arrive, even if the room later forgets their revisions.
        /\ touched' = touched \cup changed
        /\ want' = [p \in Fields |-> IF p \in changed THEN value ELSE want[p]]
  /\ UNCHANGED <<target, waiting, exact, partialABA>>

\* Filter each guarded field against the revisions retained since its base.
\* If even one revision is missing, the room cannot prove a field untouched.
Expired == Len(events) > Window
Safe(p) ==
  \A i \in DOMAIN events :
    i + Window > Len(events) => events[i].path \notin {p, "parent"}
Allowed ==
  CASE Policy = "before" -> target
    [] Policy = "value" -> {p \in target : room[p] = Start[p]}
    [] Policy = "tail" -> {p \in target : Safe(p)}
    [] Policy = "batch" -> IF ~Expired /\ \A p \in target : Safe(p) THEN target ELSE {}
    [] Policy \in {"current", "mixed"} -> IF Expired THEN {} ELSE {p \in target : Safe(p)}

Reverse ==
  /\ waiting
  /\ LET explicit == IF Policy = "mixed" /\ Expired THEN {} ELSE Fields \ target
     IN Publish("inverse", [p \in (Allowed \cup explicit) |-> IF p \in target THEN 0 ELSE 2])
  /\ waiting' = FALSE
  /\ LET expected == IF Expired THEN {} ELSE target \ touched
     IN /\ exact' = (Allowed = expected)
        /\ want' = [p \in Fields |->
              IF p \notin target THEN 2 ELSE IF p \in expected THEN 0 ELSE want[p]]
  /\ partialABA' = (Len(events) = 2 /\ target = Fields /\ Allowed = {"y"}
       /\ events[1].path = "x" /\ events[1].patch["x"] # 1
       /\ events[2].path = "x" /\ room["x"] = 1)
  /\ UNCHANGED <<target, touched>>

Hear(c) ==
  /\ heard[c] < Len(events)
  /\ copies' = [copies EXCEPT ![c] = Apply(@, events[heard[c] + 1].patch)]
  /\ heard' = [heard EXCEPT ![c] = @ + 1]
  /\ UNCHANGED <<room, events, target, waiting, touched, want, exact, partialABA>>

Next ==
  \/ \E path \in (Fields \cup {"parent"}), v \in 0..2 : Explicit(path, v)
  \/ Reverse
  \/ \E c \in Copies : Hear(c)

Preserved == exact /\ room = want
Agree == \A c \in Copies : heard[c] = Len(events) => copies[c] = room
\* Reachability witness. The room protected x after 1 -> another value -> 1
\* and still applied the other field of the same inverse.
NoPartialABA == ~partialABA
Spec == Init /\ [][Next]_vars
=========================================================================
