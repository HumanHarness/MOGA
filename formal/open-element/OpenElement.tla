---------------------------- MODULE OpenElement ----------------------------
\* A layer of a composition in TSX opened from the search palette, a chip or a caption (studio/features/open-element.ts):
\* its tab comes to the front at once, and the layer is picked and the playhead taken into it once two answers are in,
\* the file's tree (the tab's own read) and the timeline asked for this opening. Answers come in any order, and the
\* person may open another layer or bring another tab to the front meanwhile. So:
\*
\*   Right     a pick is of the layer last opened, made in its own composition with that composition's times
\*   NoJump    a tab brought to the front by the person is never picked in by an opening made before
\*   Lands     an opening left alone ends in its pick
\*
\* Tagged = FALSE takes any timeline that comes for the opening waiting: an earlier opening's lands the later one with
\* another composition's times, and Right fails. LetGo = FALSE keeps the opening when another tab comes to the front:
\* back on the first tab, long after, the playhead jumps, and NoJump fails.
EXTENDS Naturals, FiniteSets

CONSTANTS Comps, MaxOpens, MaxTabs, Tagged, LetGo

VARIABLES
  front,     \* the composition in the tab in front
  tree,      \* whether its file is read
  pending,   \* the opening waiting: [n, comp], or None
  times,     \* the timeline taken for it (its composition), or None
  flight,    \* timelines asked: [n, comp]
  opens,     \* openings made
  tabs,      \* tabs brought to the front by hand
  byHand,    \* whether the person brought a tab to the front since the last opening
  picked     \* the last pick: [comp, times, front, hand], or None

None == [n |-> 0]
vars == <<front, tree, pending, times, flight, opens, tabs, byHand, picked>>

Init == /\ front \in Comps /\ tree = TRUE /\ pending = None /\ times = None /\ flight = {}
        /\ opens = 0 /\ tabs = 0 /\ byHand = FALSE /\ picked = None

Open == \E c \in Comps :
  /\ opens < MaxOpens
  /\ opens' = opens + 1
  /\ tree' = (tree /\ front = c)
  /\ front' = c
  /\ pending' = [n |-> opens + 1, comp |-> c]
  /\ times' = None
  /\ flight' = flight \cup {[n |-> opens + 1, comp |-> c]}
  /\ byHand' = FALSE
  /\ UNCHANGED <<tabs, picked>>

Switch == \E c \in Comps \ {front} :
  /\ tabs < MaxTabs
  /\ tabs' = tabs + 1
  /\ front' = c /\ tree' = FALSE /\ byHand' = TRUE
  /\ pending' = IF LetGo THEN None ELSE pending
  /\ UNCHANGED <<times, flight, opens, picked>>

Read == ~tree /\ tree' = TRUE /\ UNCHANGED <<front, pending, times, flight, opens, tabs, byHand, picked>>

Timeline == \E a \in flight :
  /\ flight' = flight \ {a}
  /\ times' = IF pending /= None /\ (~Tagged \/ pending.n = a.n) THEN [n |-> a.n, comp |-> a.comp] ELSE times
  /\ UNCHANGED <<front, tree, pending, opens, tabs, byHand, picked>>

Land ==
  /\ pending /= None /\ times /= None /\ tree /\ front = pending.comp
  /\ picked' = [n |-> pending.n, comp |-> pending.comp, times |-> times.comp, front |-> front, hand |-> byHand]
  /\ pending' = None
  /\ UNCHANGED <<front, tree, times, flight, opens, tabs, byHand>>

Next == Open \/ Switch \/ Read \/ Timeline \/ Land

Spec == Init /\ [][Next]_vars /\ WF_vars(Read) /\ WF_vars(Timeline) /\ WF_vars(Land)

Right == picked /= None => picked.comp = picked.front /\ picked.times = picked.comp

NoJump == picked /= None => ~picked.hand

Lands == <>[](pending = None)
=============================================================================
