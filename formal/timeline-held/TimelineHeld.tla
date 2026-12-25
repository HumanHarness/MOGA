--------------------------- MODULE TimelineHeld ---------------------------
(***************************************************************************)
(* A gesture on the timeline (docs/decisions/timeline.md §6): a trim or a *)
(* move of one element or several, held under the hand, drawn at once on  *)
(* the timeline and the stage, and written once as the hand lets go, as  *)
(* one operation carrying base: the version of the document this copy    *)
(* had when the gesture started. Held.tla's values, with what is new      *)
(* here: several elements at once, another device or an agent changing    *)
(* them while held, and the server's base check.                          *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. A press, the moves and the letting go write at most once            *)
(*     (OneWritePerRelease).                                               *)
(*  2. While held, written and after, the timeline and the stage show the  *)
(*     hand's value or one another copy set after it; once a write is      *)
(*     refused, the document (NoFlashBack).                                *)
(*  3. A write never replaces a value another copy set after base among    *)
(*     those it read (NoSilentOverwrite): the server refuses it, and the   *)
(*     Studio drops the hold and says 这段刚被别人改了.                     *)
(*  4. Once the hand and other copies stop, the gesture is over and every  *)
(*     element shows the document, which this copy has caught up with      *)
(*     (Settles).                                                          *)
(*  5. This copy reading the document again while the hand holds never    *)
(*     ends the hold (NoLostHold): the hand goes on from what it reads,    *)
(*     its next move taking that as base (#2457).                          *)
(*                                                                         *)
(* An element's value stands for what the gesture reads of it (its start, *)
(* end and in). Every value set (a move, another copy's change) is new    *)
(* and larger than every one before (clock), so "at least the value       *)
(* written" means "the write or something after it".                      *)
(*                                                                         *)
(* Code: studio/features/held-timing.ts (the adapter over held-value.ts's *)
(* holder), ops/registry/timeline-edit.ts (checkBase), preview-stage.ts   *)
(* (tune, untune(written)).                                               *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
    Elements,     \* the elements of the composition
    Moves,        \* how many moves the hand makes, in a whole run
    Remotes,      \* how many changes other copies (a device, an agent) make, in a whole run
    BaseCheck,    \* TRUE: the server refuses a write when what it reads changed since base (checkBase)
    Wait,         \* TRUE: the stage keeps the held value until this copy has loaded the write (untune(written))
    DropOnRefuse, \* TRUE: a refused write drops the hold, and the document shows again
    Reread        \* this copy reading a held element again while held: "rebase" (kept; the next move takes what it
                  \* read as base, timeline-lane.tsx), "drop" (the hold ends unwritten: its view was drawn anew)

None == 0

VARIABLES
    st,        \* the gesture: "idle", "holding", "writing", "settling"
    held,      \* the elements under the hand
    hand,      \* the value the hand set last
    base,      \* [Elements -> value]: what this copy had as the gesture started
    over,      \* [Elements -> value]: what the timeline and the stage draw in place of the document (None: the document)
    ok,        \* [Elements -> SUBSET values]: what they may show (promise 2)
    local,     \* [Elements -> value]: the document as this copy has it
    srv,       \* [Elements -> value]: the document as the server has it
    flight,    \* the write on its way: {} or {<<elements, base, value>>}
    answer,    \* the server's answer on its way back: "none", "ok", "refused"
    written,   \* the value last written (None: none)
    writes,    \* writes since the press
    overwrote, \* a write replaced a value another copy set after its base
    lost,      \* a hold ended by this copy reading the document again, nothing written
    clock, moves, remotes

vars == <<st, held, hand, base, over, ok, local, srv, flight, answer, written, writes, overwrote, lost, clock, moves, remotes>>

Shown(e) == IF over[e] # None THEN over[e] ELSE local[e]

Init ==
    /\ st = "idle" /\ held = {} /\ hand = None
    /\ base = [e \in Elements |-> 1] /\ over = [e \in Elements |-> None] /\ ok = [e \in Elements |-> {1}]
    /\ local = [e \in Elements |-> 1] /\ srv = [e \in Elements |-> 1]
    /\ flight = {} /\ answer = "none" /\ written = None /\ writes = 0 /\ overwrote = FALSE /\ lost = FALSE
    /\ clock = 1 /\ moves = Moves /\ remotes = Remotes

(* The hand presses on some elements and drags (a trim or a move of the picked clips): a new value for each, drawn at
   once; base is what this copy has now. *)
Press(S) ==
    /\ st = "idle" /\ S # {} /\ moves > 0
    /\ moves' = moves - 1 /\ clock' = clock + 1
    /\ st' = "holding" /\ held' = S /\ hand' = clock + 1
    /\ base' = local
    /\ over' = [e \in Elements |-> IF e \in S THEN clock + 1 ELSE over[e]]
    /\ ok' = [e \in Elements |-> IF e \in S THEN {clock + 1} ELSE ok[e]]
    /\ writes' = 0 /\ written' = None
    /\ UNCHANGED <<lost, local, srv, flight, answer, overwrote, remotes>>

Move ==
    /\ st = "holding" /\ moves > 0
    /\ moves' = moves - 1 /\ clock' = clock + 1
    /\ hand' = clock + 1
    /\ over' = [e \in Elements |-> IF e \in held THEN clock + 1 ELSE over[e]]
    /\ ok' = [e \in Elements |-> IF e \in held THEN {clock + 1} ELSE ok[e]]
    \* rows read again while held: the hand goes on from what they have, against their version
    /\ base' = IF Reread = "rebase" THEN [e \in Elements |-> IF e \in held THEN local[e] ELSE base[e]] ELSE base
    /\ UNCHANGED <<lost, st, held, local, srv, flight, answer, written, writes, overwrote, remotes>>

(* Letting go: one operation with base. *)
Release ==
    /\ st = "holding"
    /\ st' = "writing" /\ flight' = {<<held, base, hand>>} /\ written' = hand /\ writes' = writes + 1
    /\ UNCHANGED <<lost, held, hand, base, over, ok, local, srv, answer, overwrote, clock, moves, remotes>>

(* Escape, the pointer cancelled, the window losing focus: nothing written, the document shows again. *)
Cancel ==
    /\ st = "holding"
    /\ st' = "idle"
    /\ over' = [e \in Elements |-> IF e \in held THEN None ELSE over[e]]
    /\ ok' = [e \in Elements |-> IF e \in held THEN ok[e] \cup {local[e]} ELSE ok[e]]
    /\ UNCHANGED <<lost, held, hand, base, local, srv, flight, answer, written, writes, overwrote, clock, moves, remotes>>

(* The server runs the operation: refused when what it reads changed since base (BaseCheck), else written. *)
Apply(w) ==
    /\ w \in flight
    /\ LET S == w[1]  b == w[2]  v == w[3]
           same == \A e \in S : srv[e] = b[e]
       IN IF BaseCheck /\ ~same
          THEN /\ answer' = "refused" /\ UNCHANGED <<srv, overwrote>>
          ELSE /\ srv' = [e \in Elements |-> IF e \in S THEN v ELSE srv[e]]
               /\ overwrote' = (overwrote \/ ~same)
               /\ answer' = "ok"
    /\ flight' = {}
    /\ UNCHANGED <<lost, st, held, hand, base, over, ok, local, written, writes, clock, moves, remotes>>

(* The answer comes back. Written: the stage keeps the held value until this copy has the write (Wait), or lets it go
   now. Refused: the hold is dropped and the document shows (DropOnRefuse), or the held value is kept on screen. *)
Answer ==
    /\ st = "writing" /\ answer # "none"
    /\ answer' = "none"
    /\ IF answer = "ok"
       THEN IF Wait
            THEN /\ st' = "settling" /\ UNCHANGED <<lost, over, ok>>
            ELSE /\ st' = "idle"
                 /\ over' = [e \in Elements |-> IF e \in held THEN None ELSE over[e]]
                 /\ UNCHANGED ok
       ELSE IF DropOnRefuse
            THEN /\ st' = "idle"
                 /\ over' = [e \in Elements |-> IF e \in held THEN None ELSE over[e]]
                 /\ ok' = [e \in Elements |-> IF e \in held THEN ok[e] \cup {local[e], srv[e]} ELSE ok[e]]
            ELSE /\ st' = "settling" /\ UNCHANGED <<lost, over, ok>>
    /\ UNCHANGED <<lost, held, hand, base, local, srv, flight, written, writes, overwrote, clock, moves, remotes>>

(* This copy catches up with the server (the room's changes, the reload after a write). *)
Sync(e) ==
    /\ local[e] # srv[e]
    /\ local' = [local EXCEPT ![e] = srv[e]]
    /\ IF Reread = "drop" /\ st = "holding" /\ e \in held
       \* the view under the hand drawn anew: the hold ends, nothing written, the document shows
       THEN /\ st' = "idle" /\ lost' = TRUE
            /\ over' = [x \in Elements |-> IF x \in held THEN None ELSE over[x]]
            /\ ok' = [x \in Elements |-> IF x \in held THEN ok[x] \cup {local'[x]} ELSE IF x = e THEN ok[x] \cup {srv[e]} ELSE ok[x]]
       ELSE /\ ok' = [ok EXCEPT ![e] = @ \cup {srv[e]}]
            /\ UNCHANGED <<lost, st, over>>
    /\ UNCHANGED <<held, hand, base, srv, flight, answer, written, writes, overwrote, clock, moves, remotes>>

(* This copy has the write (or something after it) for every element held: the document is drawn again. *)
Settle ==
    /\ st = "settling" /\ \A e \in held : local[e] >= written
    /\ st' = "idle"
    /\ over' = [e \in Elements |-> IF e \in held THEN None ELSE over[e]]
    /\ UNCHANGED <<lost, held, hand, base, ok, local, srv, flight, answer, written, writes, overwrote, clock, moves, remotes>>

(* Another device or an agent changes an element: a new value on the server, after everything before it. *)
Remote(e) ==
    /\ remotes > 0
    /\ remotes' = remotes - 1 /\ clock' = clock + 1
    /\ srv' = [srv EXCEPT ![e] = clock + 1]
    /\ ok' = [ok EXCEPT ![e] = @ \cup {clock + 1}]
    /\ UNCHANGED <<lost, st, held, hand, base, over, local, flight, answer, written, writes, overwrote, moves>>

Next ==
    \/ \E S \in SUBSET Elements : Press(S)
    \/ Move \/ Release \/ Cancel \/ Answer \/ Settle
    \/ \E w \in flight : Apply(w)
    \/ \E e \in Elements : Sync(e) \/ Remote(e)

Spec ==
    /\ Init /\ [][Next]_vars
    /\ WF_vars(Release) /\ WF_vars(Answer) /\ WF_vars(Settle)
    /\ WF_vars(\E w \in flight : Apply(w))
    /\ \A e \in Elements : WF_vars(Sync(e))

TypeOK ==
    /\ st \in {"idle", "holding", "writing", "settling"}
    /\ held \subseteq Elements /\ answer \in {"none", "ok", "refused"} /\ writes \in Nat

(* held-value.ts HELD: where a gesture may go from each state. *)
HELD == [idle |-> {"holding"},
         holding |-> {"holding", "writing", "idle"},
         writing |-> {"settling", "idle", "holding"},
         settling |-> {"idle", "holding"}]
TableOnly == [][st' # st => st' \in HELD[st]]_vars

OneWritePerRelease == writes <= 1

NoFlashBack == \A e \in Elements : Shown(e) \in ok[e]

NoSilentOverwrite == ~overwrote

NoLostHold == ~lost

Settles == <>[](st = "idle" /\ \A e \in Elements : over[e] = None /\ local[e] = srv[e])
=============================================================================
