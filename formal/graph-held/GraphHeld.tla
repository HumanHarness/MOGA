---------------------------- MODULE GraphHeld ----------------------------
(***************************************************************************)
(* One hand in the graph view (studio/features/graph-view.tsx, nodes.md    *)
(* TB11): a box's header held and moved, an output's dot held and a wire   *)
(* drawn, the background held and the view scrolled. Another device may    *)
(* move the same box meanwhile.                                            *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. A gesture writes at most once, as the hand lets go, never while it   *)
(*     is held (OneWritePerRelease).                                       *)
(*  2. Only a place the hand put a box at is ever written: letting go of   *)
(*     a box that did not move writes nothing, so it never puts back over   *)
(*     a move another device made meanwhile (NoSilentOverwrite).           *)
(*  3. From the first move until its write has come back, the box is drawn *)
(*     where the hand put it, never back where it was (NoJumpBack).        *)
(*  4. A wire let go over an input that does not take it writes nothing   *)
(*     (RefusedLinkChangesNothing).                                        *)
(*  5. The gesture moves only as graph-gesture.ts's GESTURE table says    *)
(*     (TableOnly).                                                        *)
(*                                                                         *)
(* Code: graph-gesture.ts (GESTURE, linkAsk), graph-surface.tsx (drag:     *)
(* one gesture at a time, `end(moved)`), graph-view.tsx (NodeBox: commit   *)
(* only when moved; a wire written only when linkAsk gives an edit) and    *)
(* held-graph.ts (the adapter: drawn at once, written by commit, the draft *)
(* forgotten once the write's answer has come back and only while it is    *)
(* still the place written).                                               *)
(***************************************************************************)
EXTENDS Naturals, Sequences

CONSTANTS
    Moves,        \* how many moves the hand makes, in a whole run
    Remotes,      \* how many moves other devices make, in a whole run
    WriteOnMove,  \* TRUE: every move writes
    WriteUnmoved, \* TRUE: letting go writes the box's place even when it did not move
    DropEarly,    \* TRUE: the draft is forgotten as the write is sent, not when it has come back
    WriteRefused  \* TRUE: a wire let go writes whatever it is over

None == 0
Gestures == {"idle", "panning", "moving", "linking"}
Table == {<<"idle", "panning">>, <<"idle", "moving">>, <<"idle", "linking">>,
          <<"panning", "idle">>, <<"moving", "idle">>, <<"linking", "idle">>}

VARIABLES
    g,        \* the gesture under the hand
    moved,    \* the hand has moved since it took hold
    from,     \* where the box was drawn as the hand took it
    hand,     \* where the hand put the box last
    handSet,  \* every place the hand ever put the box
    draft,    \* where the box is drawn instead of its place (None: its place)
    doc,      \* its place in graph.json (this copy)
    flight,   \* place writes on their way, answered in the order sent
    writes,   \* writes this gesture
    over,     \* what a wire held is over: "none", "takes", "refuses"
    badLink,  \* a wire was written over an input that does not take it
    clock, moves, remotes

vars == <<g, moved, from, hand, handSet, draft, doc, flight, writes, over, badLink, clock, moves, remotes>>

Shown == IF draft # None THEN draft ELSE doc
Range(s) == {s[i] : i \in 1..Len(s)}

Init ==
    /\ g = "idle" /\ moved = FALSE /\ from = None /\ hand = None /\ handSet = {}
    /\ draft = None /\ doc = None /\ flight = <<>> /\ writes = 0
    /\ over = "none" /\ badLink = FALSE /\ clock = 0 /\ moves = 0 /\ remotes = 0

\* a box's header taken
TakeBox ==
    /\ g = "idle"
    /\ g' = "moving" /\ moved' = FALSE /\ from' = Shown /\ writes' = 0
    /\ UNCHANGED <<hand, handSet, draft, doc, flight, over, badLink, clock, moves, remotes>>

\* moved: drawn there at once (holdPlace)
MoveBox ==
    /\ g = "moving" /\ moves < Moves
    /\ clock' = clock + 1 /\ moves' = moves + 1
    /\ moved' = TRUE /\ hand' = clock' /\ handSet' = handSet \cup {clock'} /\ draft' = clock'
    /\ IF WriteOnMove
         THEN flight' = Append(flight, clock') /\ writes' = writes + 1
         ELSE UNCHANGED <<flight, writes>>
    /\ UNCHANGED <<g, from, doc, over, badLink, remotes>>

\* let go: written once when it moved (commitPlace), nothing otherwise
LetGoBox ==
    /\ g = "moving"
    /\ g' = "idle"
    /\ IF moved \/ WriteUnmoved
         THEN /\ flight' = Append(flight, IF moved THEN hand ELSE from)
              /\ writes' = writes + 1
              /\ draft' = IF DropEarly THEN None ELSE draft
         ELSE UNCHANGED <<flight, writes, draft>>
    /\ UNCHANGED <<moved, from, hand, handSet, doc, over, badLink, clock, moves, remotes>>

\* place_nodes answers: the places now; the draft forgotten while it is still the place written (drop)
Answer ==
    /\ flight # <<>>
    /\ doc' = Head(flight) /\ flight' = Tail(flight)
    /\ draft' = IF draft = Head(flight) THEN None ELSE draft
    /\ UNCHANGED <<g, moved, from, hand, handSet, writes, over, badLink, clock, moves, remotes>>

\* another device moves the box (graph.json merges per property)
Remote ==
    /\ remotes < Remotes
    /\ clock' = clock + 1 /\ remotes' = remotes + 1 /\ doc' = clock'
    /\ UNCHANGED <<g, moved, from, hand, handSet, draft, flight, writes, over, badLink, moves>>

\* an output's dot taken, the wire drawn over inputs, let go
TakeWire ==
    /\ g = "idle"
    /\ g' = "linking" /\ over' = "none" /\ writes' = 0
    /\ UNCHANGED <<moved, from, hand, handSet, draft, doc, flight, badLink, clock, moves, remotes>>
OverInput ==
    /\ g = "linking"
    /\ over' \in {"none", "takes", "refuses"} /\ over' # over
    /\ UNCHANGED <<g, moved, from, hand, handSet, draft, doc, flight, writes, badLink, clock, moves, remotes>>
LetGoWire ==
    /\ g = "linking"
    /\ g' = "idle"
    /\ IF over = "takes" \/ (WriteRefused /\ over = "refuses")
         THEN writes' = writes + 1 /\ badLink' = (badLink \/ over = "refuses")
         ELSE UNCHANGED <<writes, badLink>>
    /\ UNCHANGED <<moved, from, hand, handSet, draft, doc, flight, over, clock, moves, remotes>>

\* the background held and the view scrolled: the Studio's, never the file's
Pan ==
    \/ /\ g = "idle" /\ g' = "panning" /\ writes' = 0
       /\ UNCHANGED <<moved, from, hand, handSet, draft, doc, flight, over, badLink, clock, moves, remotes>>
    \/ /\ g = "panning" /\ g' = "idle"
       /\ UNCHANGED <<moved, from, hand, handSet, draft, doc, flight, writes, over, badLink, clock, moves, remotes>>

Next == TakeBox \/ MoveBox \/ LetGoBox \/ Answer \/ Remote \/ TakeWire \/ OverInput \/ LetGoWire \/ Pan

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ g \in Gestures /\ over \in {"none", "takes", "refuses"}
    /\ writes \in 0..(Moves + 1) /\ badLink \in BOOLEAN

OneWritePerRelease == writes <= 1 /\ (g \in {"moving", "linking"} => writes = 0)

NoSilentOverwrite == Range(flight) \subseteq handSet

NoJumpBack == (moved /\ (g = "moving" \/ hand \in Range(flight))) => Shown = hand

RefusedLinkChangesNothing == ~badLink

TableOnly == [][g' = g \/ <<g, g'>> \in Table]_vars
=============================================================================
