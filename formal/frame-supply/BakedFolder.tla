----------------------------- MODULE BakedFolder -----------------------------
(***************************************************************************)
(* A film played again and again, whose drawn frames are kept in a folder  *)
(* of `Budget` frames (docs/decisions/frame-supply.md, section 2.5, rule   *)
(* 4; #3242).                                                              *)
(*                                                                         *)
(* A frame found in the folder is read; one not found is drawn and offered *)
(* to it. When the folder is full a frame makes room, the one used longest *)
(* ago, unless it is in use. An edit gives every frame a new name.         *)
(*                                                                         *)
(* One play is shorter than a frame stays in use, so time passes only as   *)
(* the person rests.                                                       *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets, Sequences

CONSTANTS
  Long,    \* frames of the film
  Budget,  \* frames the folder holds
  Edits,   \* edits at most
  Rests,   \* rests at most
  Spares,  \* a frame in use does not make room
  Since    \* one used only before the last edit is not in use

Frames == (0..Edits) \X (1..Long)

VARIABLES
  order,   \* the frames kept, the one used longest ago first
  lately,  \* those used since the last rest
  edit,    \* how the film stands
  at,      \* the frame to show next
  drawn,   \* frames drawn in this play
  plays,   \* whole plays since the last edit or rest, up to two
  last,    \* frames drawn in the last whole play
  hurt,    \* a frame of the film as it stands was let go while in use
  rests

vars == <<order, lately, edit, at, drawn, plays, last, hurt, rests>>

Kept == {order[i] : i \in 1..Len(order)}
Without(f) == SelectSeq(order, LAMBDA g : g # f)

InUse(f) == f \in lately /\ (~Since \/ f[1] = edit)

TypeOK ==
  /\ Kept \subseteq Frames /\ Len(order) = Cardinality(Kept)
  /\ lately \subseteq Frames
  /\ edit \in 0..Edits /\ at \in 1..Long /\ plays \in 0..2

Init ==
  /\ order = <<>> /\ lately = {} /\ edit = 0 /\ at = 1
  /\ drawn = 0 /\ plays = 0 /\ last = 0 /\ hurt = FALSE /\ rests = 0

Step(missed) ==
  IF at = Long
  THEN /\ at' = 1 /\ drawn' = 0 /\ last' = drawn + missed
       /\ plays' = IF plays = 2 THEN 2 ELSE plays + 1
  ELSE /\ at' = at + 1 /\ drawn' = drawn + missed /\ UNCHANGED <<last, plays>>

Show ==
  LET f == <<edit, at>> IN
  IF f \in Kept
  THEN /\ order' = Append(Without(f), f) /\ lately' = lately \cup {f}
       /\ Step(0) /\ UNCHANGED <<edit, hurt, rests>>
  ELSE /\ Step(1) /\ UNCHANGED <<edit, rests>>
       /\ IF Len(order) < Budget
          THEN order' = Append(order, f) /\ lately' = lately \cup {f} /\ UNCHANGED hurt
          ELSE IF Spares /\ InUse(Head(order))
          THEN UNCHANGED <<order, lately, hurt>>
          ELSE /\ order' = Append(Tail(order), f) /\ lately' = lately \cup {f}
               /\ hurt' = (hurt \/ (Head(order) \in lately /\ Head(order)[1] = edit))

Edit ==
  /\ edit < Edits
  /\ edit' = edit + 1 /\ at' = 1 /\ drawn' = 0 /\ plays' = 0 /\ last' = 0
  /\ UNCHANGED <<order, lately, hurt, rests>>

(* Long enough for nothing to be in use; the next play starts anywhere. *)
Rest ==
  /\ rests < Rests
  /\ rests' = rests + 1 /\ lately' = {} /\ at' = 1 /\ drawn' = 0 /\ plays' = 0 /\ last' = 0
  /\ UNCHANGED <<order, edit, hurt>>

Next == Show \/ Edit \/ Rest
Spec == Init /\ [][Next]_vars

WithinBudget == Len(order) <= Budget
UseSpared == ~hurt
(* From the second play on, only what does not fit is drawn. *)
FoundAgain == plays = 2 => last <= (IF Long > Budget THEN Long - Budget ELSE 0)
=============================================================================
