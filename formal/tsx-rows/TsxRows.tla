------------------------------ MODULE TsxRows ------------------------------
\* One Studio window. An accepted write (studio/features/tsx-open.ts) and a
\* refresh, including undo and redo (studio/store.ts), request timeline rows.
\* studio/features/timeline-rows.ts publishes only the latest reply. Each
\* request snapshots the committed document. Replies can arrive in any order.
EXTENDS Integers, Sequences

CONSTANTS Limit, RefreshWrite, LatestOnly
VARIABLES history, pos, asked, pending, shown
vars == <<history, pos, asked, pending, shown>>
Doc == history[pos]

Init == /\ history = <<0>> /\ pos = 1 /\ shown = 0
        /\ asked = 0 /\ pending = {}

Request(d) ==
    /\ asked' = asked + 1
    /\ pending' = pending \cup {[n |-> asked', doc |-> d]}
    /\ UNCHANGED shown

\* A new edit after undo discards the redo branch.
Write ==
    /\ history' = Append(SubSeq(history, 1, pos), asked + 1)
    /\ pos' = pos + 1
    /\ IF RefreshWrite THEN Request(Doc') ELSE UNCHANGED <<asked, pending, shown>>

History(delta) ==
    /\ pos + delta \in 1..Len(history)
    /\ pos' = pos + delta /\ UNCHANGED history
    /\ Request(Doc')

Refresh == /\ UNCHANGED <<history, pos>> /\ Request(Doc)

Reply ==
    \E r \in pending :
        /\ pending' = pending \ {r}
        /\ shown' = IF LatestOnly /\ r.n /= asked THEN shown ELSE r.doc
        /\ UNCHANGED <<history, pos, asked>>

Next == Reply \/ (asked < Limit /\ Len(history) <= Limit /\ (Write \/ History(1) \/ History(-1) \/ Refresh))
Spec == Init /\ [][Next]_vars

\* Every newer document has a read on its way, or is already on the panel.
Fresh == (\A r \in pending : r.n /= asked) => shown = Doc
\* Even while a newer read is pending, no old reply may change the panel.
NoStale == [][shown' /= shown => shown' = Doc']_vars
=============================================================================
