----------------------------- MODULE StillView -----------------------------
(***************************************************************************)
(* A still view woken for what the preview does ahead (#2743). It stands   *)
(* for `Stage::render` (`on_screen`) of studio/ext/moga-native/src/stage.rs *)
(* and for the render thread of NSH, which keeps the frame on screen when  *)
(* the renderer asks (`GpuFrame::keep`) and clears a view that has no area *)
(* without telling the renderer.                                           *)
(*                                                                         *)
(*  Keeps     the stage keeps the picture that is due, once it left it     *)
(*  Compares  it keeps only that picture, not whichever it left            *)
(*  Forgets   NSH keeps no frame for a view it cleared                     *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS Pictures, Changes, Keeps, Compares, Forgets

VARIABLES
  due,        \* the picture the view is to show
  area,       \* the view has area
  screen,     \* the picture on it, or "none"
  submitted,  \* NSH has a frame to keep
  left,       \* the picture the stage left on the screen, or "none"
  cached,     \* the pictures the frame cache holds
  woken,      \* a draw is asked for
  changes

vars == <<due, area, screen, submitted, left, cached, woken, changes>>

Init ==
  /\ due \in Pictures /\ area = TRUE /\ screen = "none" /\ submitted = FALSE
  /\ left = "none" /\ cached = {} /\ woken = TRUE /\ changes = 0

\* A seek or an edit.
Change(p) ==
  /\ changes < Changes /\ p # due /\ due' = p /\ woken' = TRUE /\ changes' = changes + 1
  /\ UNCHANGED <<area, screen, submitted, left, cached>>

\* The render thread clears the view as it hears of its size.
Fold ==
  /\ area /\ changes < Changes /\ changes' = changes + 1
  /\ area' = FALSE /\ screen' = "none"
  /\ submitted' = (submitted /\ ~Forgets)
  /\ UNCHANGED <<due, left, cached, woken>>

Unfold ==
  /\ ~area /\ area' = TRUE /\ woken' = TRUE
  /\ UNCHANGED <<due, screen, submitted, left, cached, changes>>

\* A frame filled or a page saved wakes the view; memory running short lets a frame go.
Fill(p) ==
  /\ cached' = cached \cup {p} /\ woken' = TRUE
  /\ UNCHANGED <<due, area, screen, submitted, left, changes>>

GiveBack(p) ==
  /\ p \in cached /\ cached' = cached \ {p}
  /\ UNCHANGED <<due, area, screen, submitted, left, woken, changes>>

Kept ==
  /\ Keeps /\ submitted /\ due \in cached
  /\ IF Compares THEN left = due ELSE left # "none"

Draw ==
  /\ area /\ woken /\ woken' = FALSE
  /\ IF Kept
       THEN UNCHANGED <<screen, submitted, left, cached>>
       ELSE screen' = due /\ submitted' = TRUE /\ left' = due /\ cached' = cached \cup {due}
  /\ UNCHANGED <<due, area, changes>>

Next ==
  \/ \E p \in Pictures : Change(p) \/ Fill(p) \/ GiveBack(p)
  \/ Fold \/ Unfold \/ Draw

Spec == Init /\ [][Next]_vars

\* A view with area and nothing asked of it shows what is due.
ShowsDue == (area /\ ~woken) => screen = due
\* A picture on the screen that the cache holds is not drawn again: a draw touches nothing.
Stands == [][(Draw /\ screen = due /\ due \in cached) => (left = due /\ Kept)]_vars
=============================================================================
