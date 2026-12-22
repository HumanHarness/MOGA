------------------------------- MODULE Quality -------------------------------
(***************************************************************************)
(* One frame of one generation, kept at more than one quality              *)
(* (docs/decisions/frame-supply.md#quality): a preview drawn at a lower    *)
(* resolution, a preview drawn at the composition's own, and an export's.  *)
(* FrameSupply.tla holds a frame to its generation; this holds it to its   *)
(* quality. It stands for the names frames are kept under                  *)
(* (engine/src/outside/mod.rs frame_name, which has the scale and whether  *)
(* the frame is an export's; engine/src/frame_cache/disk.rs name, which    *)
(* has the size and the format and nothing about who drew it), the order   *)
(* a preview looks them up in (engine/src/outside/handed.rs: an export's   *)
(* first, then its own) and the picked resolution                          *)
(* (studio/features/preview-quality.ts).                                   *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. A frame the screen calls exact is at the quality the preview is     *)
(*     set to, or an export's when the preview is at the composition's     *)
(*     own size (ShownSharp). A frame of another quality may stand in,     *)
(*     shown as not exact.                                                 *)
(*  2. A frame is kept under the quality it was drawn at (KeptSound).      *)
(*  3. An export writes only frames drawn for an export (ExportSharp).     *)
(*                                                                         *)
(* Switches, each one guard of the design turned off:                      *)
(*  Keyed   the quality is part of the name a frame is kept under          *)
(*  Marked  a frame standing in for another quality is not called exact    *)
(*          and not kept under the name of the one it stands for           *)
(*  OneWay  a preview may read an export's frame, never the other way      *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS MaxSwitch, Keyed, Marked, OneWay

VARIABLES want, switched, store, screen, out

vars == <<want, switched, store, screen, out>>

Preview == {"low", "full"}
Q == Preview \cup {"export"}

KeyOf(q) == IF Keyed THEN q ELSE "any"

TypeOK ==
  /\ want \in Preview
  /\ switched \in 0..MaxSwitch
  /\ store \subseteq [as : Q \cup {"any"}, shows : Q]
  /\ screen \in [shows : Q \cup {"none"}, exact : BOOLEAN, for : Preview]
  /\ out \subseteq Q

Init ==
  /\ want = "full"
  /\ switched = 0
  /\ store = {}
  /\ screen = [shows |-> "none", exact |-> FALSE, for |-> "full"]
  /\ out = {}

(* A person picks another resolution: what is on screen stays, not exact. *)
Switch ==
  /\ switched < MaxSwitch
  /\ switched' = switched + 1
  /\ want' = IF want = "low" THEN "full" ELSE "low"
  /\ screen' = [screen EXCEPT !.exact = FALSE, !.for = want']
  /\ UNCHANGED <<store, out>>

(* The preview draws the frame at the picked resolution and keeps it. *)
Draw ==
  /\ screen' = [shows |-> want, exact |-> TRUE, for |-> want]
  /\ store' = store \cup {[as |-> KeyOf(want), shows |-> want]}
  /\ UNCHANGED <<want, switched, out>>

(* The preview finds the frame under the name it asks for. *)
Hit ==
  /\ \E e \in store :
       /\ e.as = KeyOf(want)
       /\ screen' = [shows |-> e.shows, exact |-> TRUE, for |-> want]
  /\ UNCHANGED <<want, switched, store, out>>

(* At the composition's own size the preview may show an export's frame. *)
Borrow ==
  /\ want = "full"
  /\ \E e \in store :
       /\ e.as = KeyOf("export")
       /\ screen' = [shows |-> e.shows, exact |-> TRUE, for |-> want]
  /\ UNCHANGED <<want, switched, store, out>>

(* A frame of another quality stands in until the right one is drawn. *)
StandIn ==
  /\ \E e \in store :
       /\ e.as # KeyOf(want)
       /\ screen' = [shows |-> e.shows, exact |-> ~Marked, for |-> want]
       /\ store' = IF Marked THEN store
                   ELSE store \cup {[as |-> KeyOf(want), shows |-> e.shows]}
  /\ UNCHANGED <<want, switched, out>>

(* The export draws the frame itself and keeps it. *)
ExportDraw ==
  /\ out' = out \cup {"export"}
  /\ store' = store \cup {[as |-> KeyOf("export"), shows |-> "export"]}
  /\ UNCHANGED <<want, switched, screen>>

(* The export reads a kept frame. *)
ExportRead ==
  /\ \E e \in store :
       /\ OneWay => e.as = KeyOf("export")
       /\ out' = out \cup {e.shows}
  /\ UNCHANGED <<want, switched, store, screen>>

Next == Switch \/ Draw \/ Hit \/ Borrow \/ StandIn \/ ExportDraw \/ ExportRead

Spec == Init /\ [][Next]_vars

ShownSharp ==
  screen.exact =>
    \/ screen.shows = screen.for
    \/ screen.for = "full" /\ screen.shows = "export"

KeptSound == \A e \in store : e.as \in {e.shows, "any"}

ExportSharp == out \subseteq {"export"}
=============================================================================
