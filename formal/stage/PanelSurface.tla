---------------------------- MODULE PanelSurface ----------------------------
(* One panel axis, with a fixed image-to-viewport ratio. A drag updates the
   target immediately. The child surface can present its layout later, in
   order, with up to two outstanding widths. When more accumulate the middle
   ones coalesce. The outer CSS transform takes effect independently. *)
EXTENDS Naturals, Sequences
CONSTANTS Widths, HoldSurface, RequireSettled
VARIABLES held, target, surface, grabbed, waiting, seen, flash
vars == <<held, target, surface, grabbed, waiting, seen, flash>>

Init ==
  /\ target \in Widths /\ surface = target /\ grabbed = target
  /\ held = FALSE /\ waiting = <<>> /\ seen = FALSE /\ flash = FALSE

Queue(w) ==
  IF waiting = <<>> THEN (IF w = surface THEN <<>> ELSE <<w>>)
  ELSE IF w = waiting[Len(waiting)] THEN waiting
  ELSE IF Len(waiting) = 1 THEN Append(waiting, w)
  ELSE <<Head(waiting), w>>

Grab ==
  /\ ~held /\ held' = TRUE /\ grabbed' = target /\ seen' = FALSE
  /\ UNCHANGED <<target, surface, waiting, flash>>

Move ==
  /\ held /\ target' \in Widths \ {target} /\ seen' = FALSE
  /\ waiting' = IF HoldSurface THEN waiting ELSE Queue(target')
  /\ UNCHANGED <<held, surface, grabbed, flash>>

Release ==
  /\ held /\ held' = FALSE
  /\ waiting' = IF HoldSurface THEN Queue(target) ELSE waiting
  /\ UNCHANGED <<target, surface, grabbed, seen, flash>>

PresentSurface ==
  /\ waiting # <<>> /\ surface' = Head(waiting) /\ waiting' = Tail(waiting)
  /\ UNCHANGED <<held, target, grabbed, seen, flash>>

(* Before the fix, stage-frame.tsx scaled the held surface by target/grabbed.
   Letting go removed that scale while the surface could still be its old
   size. Direct layout uses unity throughout the panel gesture. *)
WidthNumerator == surface * (IF held /\ HoldSurface THEN target ELSE 1)
WidthDenominator == IF held /\ HoldSurface THEN grabbed ELSE 1
FitsTarget == WidthNumerator = target * WidthDenominator

Paint ==
  /\ seen' = IF held THEN FitsTarget /\ (~RequireSettled \/ waiting = <<>>) ELSE seen
  /\ flash' = (~held /\ seen /\ ~FitsTarget)
  /\ UNCHANGED <<held, target, surface, grabbed, waiting>>

Next == Grab \/ Move \/ Release \/ PresentSurface \/ Paint
Spec == Init /\ [][Next]_vars
KeepsFinalWidth == ~flash
(* The release itself preserves the visible width and queues no surface
   update even with pending work from an earlier pointer move. *)
ReleaseKeepsPresentation ==
  [][(held /\ ~held') => (WidthNumerator' * WidthDenominator = WidthNumerator * WidthDenominator' /\ waiting' = waiting)]_vars
=============================================================================
