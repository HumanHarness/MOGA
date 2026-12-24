---------------------------- MODULE MoveHandover ----------------------------
(***************************************************************************)
(* A clip let go on the timeline, until the rows have it where it was put *)
(* (docs/decisions/timeline.md §6). TimelineHeld.tla has the write and the *)
(* values it sets; here is what is drawn. The clip is drawn by an offset   *)
(* over the rows (`submitted`), so the same offset over rows that have the *)
(* move already would move it twice, and rows may be read before the write *)
(* is answered. The clip may be taken again while its write is on its way, *)
(* and put back or given up with Escape: neither writes anything.          *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. With no hand on it, the clip shows where it was let go until its    *)
(*     write is known to be refused, then where the rows have it (Once).   *)
(*  2. Its keyframes are drawn with it (KeysTogether).                     *)
(*  3. The offset goes away once the write came back (Settles).            *)
(*  4. The keyframes of another clip the move changes are those its row    *)
(*     has, or none are shown: a value typed never goes on them at a wrong *)
(*     time (OtherTogether), and what shows them, an open row or a curve   *)
(*     under the lanes, has them again in the end (OtherShown).            *)
(*  5. A value set on that clip while the move is on its way is written at *)
(*     the moment shown, from where the server has the clip once the move  *)
(*     is: it waits for rows that have it (TypedRight, TypedWritten;       *)
(*     #2434). Set again meanwhile, the file ends with the later value     *)
(*     (LastKept).                                                         *)
(*                                                                         *)
(* Code: studio/features/held-timing.ts (moveHeld, placeOf),               *)
(* timeline-rows.ts (carried, landWithRows). test/panel-handoff.test.ts    *)
(* and test/panel-landings.test.ts run them through these orders.          *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
    Others,        \* how many changes others make elsewhere in the composition
    Grabs,         \* how many times the clip is taken again
    EndsWith,      \* rows that end the offset: "place" (they have the clip elsewhere), "change" (any change), "answer" (none before the answer)
    EndOnRefuse,   \* TRUE: a refused write ends its offset whatever was held since; FALSE: only when nothing was
    KeepFrom,      \* TRUE: a clip given up goes on from where the rows had it when it was let go; FALSE: from where they have it now
    CarryKeys,     \* the keyframes move with the rows: "own" (as this window knows it moved the clip), "whole" (when the
                   \* clip's end moved too, which else reads as a trim), "read" (never: once their values are read)
    Wait,          \* rows wait for the values: "move" (from the letting go until the move landed), "answer" (once the
                   \* write is answered), "no"
    Late,          \* the wait ends without the values (two seconds, or a failed read), and another clip's keyframes are
                   \* "gone" until they are read, or "kept" (carried as OtherBy says)
    Reads,         \* whose values are read, with the rows and after: "row" (an open row's, its clip picked), "curve" (a
                   \* curve's under the lanes, whatever is picked)
    OtherBy,       \* rows shown without the values carry another clip's keyframes: "end" (as far as its start when its
                   \* end went as far, else it reads as a trim), "start" (as far as its start, always)
    InTurn,        \* a value set again while the first waits: TRUE, sent after it (timeline-rows.ts inTurn); FALSE, on
                   \* its own
    TypeWaits      \* a value set on that clip while a move that changes others is on its way: TRUE, written once it
                   \* landed, from its values then; FALSE, at once from the keyframes shown

By == 2
VARIABLES
    write,   \* "none", "sent", "taken" or "denied" by the server, "ok" or "refused" as answered here
    hand,    \* "up", "first" (the move), "again"
    srv, rows, keys,  \* where the clip starts: on the server, in the rows shown, in the keyframes' values
    head, seen,       \* the version on the server, and of the rows shown
    sub,     \* the offset kept: whether it is, and the rows' start and version it is over
    since,   \* the clip was taken again after it was let go
    others, grabs,
    open,    \* no duration is written: its end is the film's, wherever it starts
    change,  \* what the move does to another clip: "none", "shift" (moved whole), "cut" (moved, its end not as far: cut
             \* in two, or open), "trim" (moved, and its head taken off)
    other,   \* the row of that clip has it
    use,     \* what shows that clip's keyframes: "row", "curve", "none"
    okeys,   \* its keyframes shown: "old", "new" (as the file has them after the move), "wrong", "gone"
    typed,   \* a value set on it: "none", "waiting" (for the move), or the keyframes it was worked out from
    second,  \* the same value set again after it, as typed
    file     \* which of the two the file has last: "none", "first", "second"
vars == <<write, hand, srv, rows, keys, head, seen, sub, since, others, grabs, open, change, use, other, okeys, typed, second, file>>

Gone == [on |-> FALSE, from |-> 0, at |-> 0]
Over == [on |-> TRUE, from |-> rows, at |-> seen]

Init ==
    /\ write = "none" /\ hand = "up" /\ srv = 1 /\ rows = 1 /\ keys = 1 /\ head = 0 /\ seen = 0
    /\ sub = Gone /\ since = FALSE /\ others = Others /\ grabs = Grabs
    /\ open \in BOOLEAN /\ change \in {"none", "shift", "cut", "trim"} /\ use \in {"row", "curve", "none"} /\ other = FALSE /\ okeys = "old"
    /\ typed = "none" /\ second = "none" /\ file = "none"

Press == write = "none" /\ hand = "up" /\ hand' = "first"
         /\ UNCHANGED <<write, srv, rows, keys, head, seen, sub, since, others, grabs, open, change, use, other, okeys, typed, second, file>>
Release == hand = "first" /\ hand' = "up" /\ write' = "sent" /\ sub' = Over
           /\ UNCHANGED <<srv, rows, keys, head, seen, since, others, grabs, open, change, use, other, okeys, typed, second, file>>
Serve == /\ write = "sent"
         /\ \/ write' = "taken" /\ srv' = srv + By /\ head' = head + 1
            \/ write' = "denied" /\ UNCHANGED <<srv, head>>
         /\ UNCHANGED <<hand, rows, keys, seen, sub, since, others, grabs, open, change, use, other, okeys, typed, second, file>>
Answer == /\ \/ write = "taken" /\ write' = "ok" /\ UNCHANGED sub
             \/ write = "denied" /\ write' = "refused" /\ sub' = IF EndOnRefuse \/ ~since THEN Gone ELSE sub
          /\ UNCHANGED <<hand, srv, rows, keys, head, seen, since, others, grabs, open, change, use, other, okeys, typed, second, file>>

Again == /\ hand = "up" /\ write \in {"sent", "taken", "denied", "ok"} /\ sub.on /\ grabs > 0
         /\ hand' = "again" /\ since' = TRUE /\ grabs' = grabs - 1
         /\ UNCHANGED <<write, srv, rows, keys, head, seen, sub, others, open, change, use, other, okeys, typed, second, file>>
PutBack == hand = "again" /\ hand' = "up"
           /\ UNCHANGED <<write, srv, rows, keys, head, seen, sub, since, others, grabs, open, change, use, other, okeys, typed, second, file>>
\* The holder has the first move under the hand again; its own write settles it.
Escape == /\ hand = "again" /\ hand' = "up"
          /\ sub' = IF sub.on /\ ~KeepFrom THEN Over ELSE sub
          /\ since' = FALSE
          /\ UNCHANGED <<write, srv, rows, keys, head, seen, others, grabs, open, change, use, other, okeys, typed, second, file>>

\* The rows are read, whoever asked. The first read after the answer lands the move. Where they wait for the values, both
\* are shown together, or the wait ends without them.
Waits == change # "none" /\ \/ Wait = "move" /\ write \in {"sent", "taken", "denied", "ok"} /\ sub.on
                            \/ Wait = "answer" /\ write = "ok"
Carried == CASE change = "shift" -> "new"
             [] change = "cut" -> IF OtherBy = "start" THEN "new" ELSE "old"
             [] change = "trim" -> IF OtherBy = "start" THEN "wrong" ELSE "old"
Rows == /\ rows' = srv /\ seen' = head
        /\ other' = (change # "none" /\ srv # 1)
        /\ sub' = IF write = "ok" THEN Gone ELSE sub
        /\ UNCHANGED <<write, hand, srv, head, since, others, grabs, open, change, use, typed, second, file>>
OwnKeys == IF CarryKeys = "own" \/ (CarryKeys = "whole" /\ ~open) THEN keys + srv - rows ELSE keys
OtherKeys == IF other' /\ ~other THEN Carried ELSE okeys
Read == /\ Rows
        /\ keys' = IF Waits THEN srv ELSE OwnKeys
        /\ okeys' = IF Waits THEN IF use \in Reads THEN (IF other' THEN "new" ELSE "old") ELSE "gone" ELSE OtherKeys
ReadLate == /\ Waits /\ Rows
            /\ keys' = OwnKeys
            /\ okeys' = IF Late = "gone" THEN "gone" ELSE OtherKeys
ReadKeys == /\ keys' = rows /\ okeys' = IF use \notin Reads THEN okeys ELSE IF other THEN "new" ELSE "old"
            /\ UNCHANGED <<write, hand, srv, rows, head, seen, sub, since, others, grabs, open, change, use, other, typed, second, file>>
Other == /\ others > 0 /\ others' = others - 1 /\ head' = head + 1
         /\ UNCHANGED <<write, hand, srv, rows, keys, seen, sub, since, grabs, open, change, use, other, okeys, typed, second, file>>

\* The move is on its way until its write was refused, or rows read after its answer landed it (timeline-rows.ts moved),
\* and the rows shown do not have it yet: rows that do were shown with their values or none (unshown).
Moving == (write \in {"sent", "taken", "denied"} \/ (write = "ok" /\ sub.on)) /\ rows = 1
\* A value set on the other clip (held-key.ts write, params.tsx moment): its keyframe time worked out from those shown, or
\* when none are, read.
Fresh == IF okeys = "gone" THEN IF other THEN "new" ELSE "old" ELSE okeys
\* (before it is let go it is written before the move, on the clip as it is)
Type == /\ typed = "none" /\ write # "none" /\ change # "none" /\ okeys # "gone"
        /\ typed' = IF TypeWaits /\ Moving THEN "waiting" ELSE okeys
        /\ file' = IF typed' = "waiting" THEN file ELSE "first"
        /\ UNCHANGED <<write, hand, srv, rows, keys, head, seen, sub, since, others, grabs, open, change, use, other, okeys, second>>
TypeLands == /\ typed = "waiting" /\ ~Moving /\ typed' = Fresh /\ file' = "first"
             /\ UNCHANGED <<write, hand, srv, rows, keys, head, seen, sub, since, others, grabs, open, change, use, other, okeys, second>>
\* Set again, once the first was set: it waits behind the first while that one waits.
Behind == InTurn /\ typed = "waiting"
TypeAgain == /\ typed # "none" /\ second = "none" /\ okeys # "gone"
             /\ second' = IF (TypeWaits /\ Moving) \/ Behind THEN "waiting" ELSE okeys
             /\ file' = IF second' = "waiting" THEN file ELSE "second"
             /\ UNCHANGED <<write, hand, srv, rows, keys, head, seen, sub, since, others, grabs, open, change, use, other, okeys, typed>>
AgainLands == /\ second = "waiting" /\ ~Moving /\ ~Behind /\ second' = Fresh /\ file' = "second"
              /\ UNCHANGED <<write, hand, srv, rows, keys, head, seen, sub, since, others, grabs, open, change, use, other, okeys, typed>>

Next == Press \/ Release \/ Serve \/ Answer \/ Again \/ PutBack \/ Escape \/ Read \/ ReadLate \/ ReadKeys \/ Other \/ Type \/ TypeLands \/ TypeAgain \/ AgainLands
Spec == /\ Init /\ [][Next]_vars
        /\ WF_vars(Release) /\ WF_vars(Serve) /\ WF_vars(Answer) /\ WF_vars(PutBack \/ Escape) /\ WF_vars(Read \/ ReadLate) /\ WF_vars(ReadKeys) /\ WF_vars(TypeLands) /\ WF_vars(AgainLands)

Drawn == /\ sub.on
         /\ CASE EndsWith = "place" -> rows = sub.from
              [] EndsWith = "change" -> seen = sub.at
              [] EndsWith = "answer" -> TRUE
Offset == IF Drawn THEN By ELSE 0

Once == hand = "up" /\ write # "none" => rows + Offset = IF write = "refused" THEN rows ELSE 1 + By
KeysTogether == hand = "up" => keys = rows
OtherTogether == okeys \in {"gone", IF other THEN "new" ELSE "old"}
OtherShown == use # "none" => []<>(okeys # "gone")
\* Written once the server has served the move (it is sent first, on the same line): at the clip's time there.
Right(v) == v \notin {"none", "waiting"} /\ write # "sent" => v = IF change # "none" /\ srv # 1 THEN "new" ELSE "old"
TypedRight == Right(typed) /\ Right(second)
TypedWritten == [](typed = "waiting" => <>(typed # "waiting")) /\ [](second = "waiting" => <>(second # "waiting"))
\* The value set last is the one the file keeps.
LastKept == second \notin {"none", "waiting"} => file = "second"
Settles == [](write \in {"ok", "refused"} => <>(~sub.on))
=============================================================================
