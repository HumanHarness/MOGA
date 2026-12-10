----------------------------- MODULE PanelResize -----------------------------
(* Inner sizing in one committed layout, at a fixed ratio of image width to
   viewport width. The former held-surface design is used to exercise the
   difference between a CSS viewport unit and a delayed pixel calculation.
   Window/visualViewport resize and Studio view messages need not run before
   the browser paints. Another gesture can start with messages still pending.

   Width is in symbolic pixels. The two integers in a view message are the
   image width and the viewport it describes. A viewport-relative CSS scale
   resolves their ratio at paint; the previous JS transform stored pixels
   evaluated at callback time. Process order and GPU surface presentation
   outside a committed layout are checked separately in PanelSurface. *)
EXTENDS Naturals
CONSTANTS Widths, CSSFit, UseMessageBasis
VARIABLES zoom, held, target, viewport, pending, image, basis, flash
vars == <<zoom, held, target, viewport, pending, image, basis, flash>>

Init ==
  /\ zoom \in {1, 2} /\ target \in Widths /\ viewport = target
  /\ held = FALSE /\ pending = {} /\ flash = FALSE
  /\ basis = IF CSSFit THEN viewport ELSE 1
  /\ image = zoom * viewport

Grab ==
  /\ ~held /\ held' = TRUE
  /\ UNCHANGED <<zoom, target, viewport, pending, image, basis, flash>>
Move ==
  /\ held /\ target' \in Widths
  /\ UNCHANGED <<zoom, held, viewport, pending, image, basis, flash>>
Release ==
  /\ held /\ held' = FALSE /\ viewport' = target
  /\ UNCHANGED <<zoom, target, pending, image, basis, flash>>

(* An idle layout posts its view. It can still be in transit when a later
   drag releases. Model delivery conservatively, in any pending order. *)
Send ==
  /\ ~held /\ pending' = pending \cup {target}
  /\ UNCHANGED <<zoom, held, target, viewport, image, basis, flash>>
Deliver(w) ==
  /\ w \in pending /\ pending' = pending \ {w}
  /\ basis' = IF CSSFit THEN (IF UseMessageBasis THEN w ELSE viewport) ELSE 1
  /\ image' = IF CSSFit THEN zoom * w ELSE zoom * viewport
  /\ UNCHANGED <<zoom, held, target, viewport, flash>>
ResizeCallback ==
  /\ image' = IF CSSFit THEN image ELSE zoom * viewport
  /\ UNCHANGED basis
  /\ UNCHANGED <<zoom, held, target, viewport, pending, flash>>

(* While held the outer transform is target/viewport; after release it is
   one because viewport = target. Cross multiplication avoids rounding. *)
Paint ==
  /\ LET numerator == IF CSSFit THEN image * viewport ELSE image
     IN flash' = (numerator * target # zoom * target * viewport * basis)
  /\ UNCHANGED <<zoom, held, target, viewport, pending, image, basis>>
Next == Grab \/ Move \/ Release \/ Send \/ (\E w \in Widths : Deliver(w)) \/ ResizeCallback \/ Paint
Spec == Init /\ [][Next]_vars
NoWrongSizePaint == ~flash
=============================================================================
