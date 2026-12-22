---------------------------- MODULE EffectDrag ----------------------------
(***************************************************************************)
(* An effect card carried out of the palette (studio/features/            *)
(* palette-effects.ts, palette.tsx). nsh tells a drag's source nothing     *)
(* when a drag starts or ends; it asks each destination `canDrop` as the   *)
(* drag starts, and tells the destination the hand is over when the hand   *)
(* comes (`onDragEnter`) and goes (`onDragLeave`, also when the drag ends  *)
(* there by Escape), and the one it is let go over (`onDrop`). A move from *)
(* one destination to another gives its leave and its enter together, in  *)
(* one batch the Studio reads in one turn. The palette's backdrop fills    *)
(* the window and takes any card, so while a card is carried the hand is   *)
(* always over some destination.                                          *)
(*                                                                         *)
(* The Studio: an ask or an enter hides the palette; enter and leave count *)
(* the destinations holding the hand; an ask and a leave look again a      *)
(* little later (a timer) and show the palette when none holds the hand.  *)
(* The ask's look covers a drag let go before any destination answered:   *)
(* nsh then sends nothing at all. A timer may look before the first enter  *)
(* (or one left from an earlier drag may look at a later one): the enter   *)
(* hides the palette again. A drop shows it, or closes it when an effect   *)
(* was added.                                                              *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. Once a drag is over and the Studio has read everything, the palette *)
(*     is not left drawn but unseen, taking no presses (NeverStuckHidden). *)
(*  2. While a card is carried, once the Studio has read everything, the   *)
(*     palette stays out of the way (HiddenWhileCarried).                  *)
(***************************************************************************)
EXTENDS Naturals, Sequences

CONSTANTS
    Drags,      \* how many drags in a whole run
    Moves,      \* how many moves of the hand in a whole run
    CatchAll,   \* the backdrop is a destination that takes any card
    Delay,      \* a leave looks a little later, not at once (the enter read with it hides again either way;
                \* the wait keeps the palette from flashing should they be read in two turns)
    AskLooks,   \* an ask looks again a little later too
    EnterHides  \* an enter hides the palette again

None == "none"

VARIABLES
    phase,    \* nsh: "idle" or "dragging"
    at,       \* nsh: the destination the hand is over: "back", "row" or none
    answered, \* nsh: the Studio answered this drag's asks (enter comes only after)
    resolved, \* nsh: has looked where the hand is since they were answered
    q,        \* batches of events on their way to the Studio, read in order
    drags, moves,
    hidden,   \* the Studio: the palette is drawn but not seen
    over,     \* the Studio: destinations holding the hand
    timers    \* the Studio: asks and leaves waiting to look again

vars == <<phase, at, answered, resolved, q, drags, moves, hidden, over, timers>>

Places == IF CatchAll THEN {"back", "row"} ELSE {"row", None}
Ev(k, d) == [k |-> k, d |-> d]

Init ==
    /\ phase = "idle" /\ at = None /\ answered = FALSE /\ q = <<>>
    /\ drags = 0 /\ moves = 0
    /\ hidden = FALSE /\ over = 0 /\ timers = 0 /\ resolved = FALSE

\* a card carried: every destination is asked
Start ==
    /\ phase = "idle" /\ drags < Drags /\ q = <<>>
    /\ phase' = "dragging" /\ drags' = drags + 1 /\ at' = None /\ answered' = FALSE /\ resolved' = FALSE
    /\ q' = Append(q, <<Ev("ask", None)>>)
    /\ UNCHANGED <<moves, hidden, over, timers>>

\* the hand moves over another place: the one left hears leave and the one come to enter, in one batch
Move ==
    /\ phase = "dragging" /\ resolved /\ moves < Moves
    /\ \E d \in Places :
        /\ d # at
        /\ at' = d /\ moves' = moves + 1
        /\ q' = Append(q, (IF at # None THEN <<Ev("leave", at)>> ELSE <<>>)
                          \o (IF d # None THEN <<Ev("enter", d)>> ELSE <<>>))
    /\ UNCHANGED <<phase, answered, resolved, drags, hidden, over, timers>>

\* nsh looks again about once a frame: the hand, over the palette as the drag starts, is over its backdrop
Tick ==
    /\ phase = "dragging" /\ answered /\ ~resolved
    /\ resolved' = TRUE
    /\ IF CatchAll THEN at' = "back" /\ q' = Append(q, <<Ev("enter", "back")>>) ELSE UNCHANGED <<at, q>>
    /\ UNCHANGED <<phase, answered, drags, moves, hidden, over, timers>>

\* let go: a drop on what is under the hand, which may then hear a leave too
Release ==
    /\ phase = "dragging"
    /\ phase' = "idle" /\ at' = None /\ answered' = FALSE /\ resolved' = FALSE
    /\ \E trailing \in BOOLEAN :
        q' = Append(q, IF at = None THEN <<>>
                       ELSE <<Ev("drop", at)>> \o (IF trailing THEN <<Ev("leave", at)>> ELSE <<>>))
    /\ UNCHANGED <<drags, moves, hidden, over, timers>>

\* Escape: the drag ends; what is under the hand hears it leave
Escape ==
    /\ phase = "dragging"
    /\ phase' = "idle" /\ at' = None /\ answered' = FALSE /\ resolved' = FALSE
    /\ q' = Append(q, IF at = None THEN <<>> ELSE <<Ev("leave", at)>>)
    /\ UNCHANGED <<drags, moves, hidden, over, timers>>

\* the Studio reads one event
Step(e, s) ==
    CASE e.k = "ask"   -> [s EXCEPT !.hidden = TRUE, !.timers = IF AskLooks THEN s.timers + 1 ELSE s.timers]
      [] e.k = "enter" -> [s EXCEPT !.over = s.over + 1, !.hidden = IF EnterHides THEN TRUE ELSE s.hidden]
      [] e.k = "leave" -> IF Delay
                            THEN [s EXCEPT !.over = IF s.over > 0 THEN s.over - 1 ELSE 0,
                                           !.timers = s.timers + 1]
                            ELSE [s EXCEPT !.over = IF s.over > 0 THEN s.over - 1 ELSE 0,
                                           !.hidden = IF s.over > 1 THEN s.hidden ELSE FALSE]
      [] e.k = "drop"  -> [s EXCEPT !.over = 0, !.hidden = FALSE]

RECURSIVE Steps(_, _)
Steps(b, s) == IF b = <<>> THEN s ELSE Steps(Tail(b), Step(Head(b), s))

\* the Studio reads a whole batch in one turn
Read ==
    /\ q # <<>>
    /\ LET s == Steps(Head(q), [hidden |-> hidden, over |-> over, timers |-> timers])
       IN /\ hidden' = s.hidden /\ over' = s.over /\ timers' = s.timers
    /\ q' = Tail(q)
    /\ answered' = (answered \/ (phase = "dragging" /\ Head(q) = <<Ev("ask", None)>>))
    /\ UNCHANGED <<phase, at, resolved, drags, moves>>

\* a leave's timer looks again, a turn later: between batches, never inside one
Fire ==
    /\ timers > 0
    /\ hidden' = IF over = 0 THEN FALSE ELSE hidden
    /\ timers' = timers - 1
    /\ UNCHANGED <<phase, at, answered, resolved, q, drags, moves, over>>

Next == Start \/ Tick \/ Move \/ Release \/ Escape \/ Read \/ Fire

Spec == Init /\ [][Next]_vars

Quiet == q = <<>> /\ timers = 0

TypeOK ==
    /\ phase \in {"idle", "dragging"} /\ at \in {"back", "row", None}
    /\ hidden \in BOOLEAN /\ over \in 0..(Moves + 2) /\ timers \in Nat

NeverStuckHidden == (Quiet /\ phase = "idle") => ~hidden

\* once nsh has looked where the hand is and the Studio has read everything (a timer may show the palette for a
\* moment before the first enter, which hides it again)
HiddenWhileCarried == (Quiet /\ phase = "dragging" /\ resolved) => hidden
=============================================================================
