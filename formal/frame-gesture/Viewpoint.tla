------------------------------ MODULE Viewpoint ------------------------------
(***************************************************************************)
(* The preview's viewpoints (#1769) as gestures on the frame, beside those *)
(* FrameGesture.tla, AxisHandle.tla and AxisRotate.tla check. The preview  *)
(* shows the composition from the camera filming (what renders) or from a  *)
(* viewpoint of the Studio's (front, left, top, free: studio/features/      *)
(* viewpoint.ts), chosen in the tools menu at any time, a drag on or not.  *)
(* Each choice (or a viewpoint moved) is numbered; the native stage draws  *)
(* from it and answers its boxes stamped with the number it measured from, *)
(* so the boxes on screen come late: after a switch, the last viewpoint's  *)
(* boxes stay drawn until the stage answers again.                         *)
(*                                                                         *)
(* Two gestures, one button: a camera tool's drag (orbit, pan, dolly:      *)
(* camera-tool.tsx), which with the camera filming holds the camera and    *)
(* writes one move_camera on letting go, and with a viewpoint on moves the *)
(* viewpoint alone (it is the Studio's: no file holds it); and an axis     *)
(* handle's drag (axis-gizmo.tsx), which writes one transform_elements     *)
(* { shift } on letting go, its geometry the boxes it was pressed on.      *)
(* Escape lets a drag go: nothing written, a viewpoint put back as pressed.*)
(*                                                                         *)
(* The promises:                                                           *)
(*  DragInOneView    a drag on is one pressed in the viewpoint shown now:  *)
(*                   it never goes on drawn from another                    *)
(*  NavNeverWrites   a camera tool's drag pressed in a viewpoint writes    *)
(*                   nothing to the document, ever (the camera is not read)*)
(*  AxisSeenAsShown  an axis drag's geometry is the viewpoint shown when   *)
(*                   it was pressed, not boxes measured from another        *)
(*  EscRestores      a viewpoint drag let go with Escape leaves the        *)
(*                   viewpoint as pressed                                   *)
(*  OneWritePerDrag  each drag writes at most once                          *)
(*                                                                         *)
(* Switches (TRUE: the code):                                              *)
(*  EndOnSwitch   choosing a viewpoint ends the drag on first, written as  *)
(*                drawn where it began (viewpoint.ts chooseSeeing,         *)
(*                frameOwner().leave)                                      *)
(*  NavMovesView  with a viewpoint on, a camera tool's drag moves it, not  *)
(*                the camera (camera-tool.tsx viewDragOf)                  *)
(*  BoxesOfView   an arrow is taken only from boxes the stage measured     *)
(*                from the viewpoint shown (axis-gizmo.tsx gizmoOf)        *)
(*  EscRestore    Escape on a viewpoint drag puts back the viewpoint as    *)
(*                pressed (viewpoint.ts cancelViewDrag)                    *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS EndOnSwitch, NavMovesView, BoxesOfView, EscRestore, MaxG, MaxSwitch, MaxMove

Seeings == {"camera", "top", "free"}
NoDrag == [id |-> 0, kind |-> "none", vn |-> 0, pv |-> 0, seeing |-> "none", gv |-> 0, pressed |-> 0, moved |-> FALSE]

VARIABLES
  seeing,    \* what the preview shows from now
  vn,        \* the number of the viewpoint shown (each choice and each move of one counts)
  view,      \* the viewpoint's pose (a number: how often moved)
  boxes,     \* the number of the viewpoint the boxes on screen were measured from
  down,      \* the button is down
  drag,      \* the drag on
  n,         \* drags begun
  cam,       \* the document's camera (how often written)
  elem,      \* the document's element (how often written)
  writes,    \* every write: which drag, of what, from what geometry
  escaped,   \* drags let go with Escape
  switches, moves

vars == <<seeing, vn, view, boxes, down, drag, n, cam, elem, writes, escaped, switches, moves>>

Init ==
  /\ seeing = "camera" /\ vn = 0 /\ view = 0 /\ boxes = 0 /\ down = FALSE /\ drag = NoDrag /\ n = 0
  /\ cam = 0 /\ elem = 0 /\ writes = {} /\ escaped = {} /\ switches = 0 /\ moves = 0

\* letting go of the drag on, written as drawn: a camera drag (pressed with the camera filming, or anywhere when the
\* tools move the camera) writes move_camera; an axis drag writes its element from the geometry pressed on
Write(d) ==
  IF d.kind = "cam" /\ d.moved THEN [cam |-> cam + 1, elem |-> elem, w |-> {[id |-> d.id, kind |-> "cam", seeing |-> d.seeing, gv |-> d.gv, pv |-> d.pv]}]
  ELSE IF d.kind = "axis" /\ d.moved THEN [cam |-> cam, elem |-> elem + 1, w |-> {[id |-> d.id, kind |-> "axis", seeing |-> d.seeing, gv |-> d.gv, pv |-> d.pv]}]
  ELSE [cam |-> cam, elem |-> elem, w |-> {}]

\* --- the hand ------------------------------------------------------------------------------------------

\* a camera tool pressed: with a viewpoint on it moves the viewpoint (NavMovesView), else the camera
PressNav ==
  /\ ~down /\ n < MaxG
  /\ down' = TRUE /\ n' = n + 1
  /\ drag' = [id |-> n + 1, kind |-> IF seeing # "camera" /\ NavMovesView THEN "view" ELSE "cam",
              vn |-> vn, pv |-> vn, seeing |-> seeing, gv |-> vn, pressed |-> view, moved |-> FALSE]
  /\ UNCHANGED <<seeing, vn, view, boxes, cam, elem, writes, escaped, switches, moves>>

\* an arrow pressed, on the boxes on screen (BoxesOfView: only those measured from the viewpoint shown)
PressAxis ==
  /\ ~down /\ n < MaxG
  /\ ~BoxesOfView \/ boxes = vn
  /\ down' = TRUE /\ n' = n + 1
  /\ drag' = [id |-> n + 1, kind |-> "axis", vn |-> vn, pv |-> vn, seeing |-> seeing, gv |-> boxes, pressed |-> view, moved |-> FALSE]
  /\ UNCHANGED <<seeing, vn, view, boxes, cam, elem, writes, escaped, switches, moves>>

\* the pointer moves: a viewpoint drag moves the viewpoint, drawn at once (a new number); the others hold their value
Move ==
  /\ down /\ drag.id # 0
  /\ IF drag.kind = "view"
     THEN /\ moves < MaxMove /\ moves' = moves + 1
          /\ view' = view + 1 /\ vn' = vn + 1 /\ seeing' = "free"
          /\ drag' = [drag EXCEPT !.moved = TRUE, !.vn = vn + 1]
     ELSE /\ drag' = [drag EXCEPT !.moved = TRUE] /\ UNCHANGED <<moves, view, vn, seeing>>
  /\ UNCHANGED <<boxes, down, n, cam, elem, writes, escaped, switches>>

Release ==
  /\ down
  /\ LET r == Write(drag) IN cam' = r.cam /\ elem' = r.elem /\ writes' = writes \cup r.w
  /\ down' = FALSE /\ drag' = NoDrag
  /\ UNCHANGED <<seeing, vn, view, boxes, n, escaped, switches, moves>>

Escape ==
  /\ down /\ drag.id # 0
  /\ escaped' = escaped \cup {[id |-> drag.id, pressed |-> drag.pressed, kind |-> drag.kind]}
  /\ IF drag.kind = "view" /\ EscRestore
     THEN view' = drag.pressed /\ vn' = vn + 1 /\ seeing' = drag.seeing
     ELSE UNCHANGED <<view, vn, seeing>>
  /\ down' = FALSE /\ drag' = NoDrag
  /\ UNCHANGED <<boxes, n, cam, elem, writes, switches, moves>>

\* --- the menu and the stage ----------------------------------------------------------------------------

\* another viewpoint chosen (the button may be down: a key, or the menu with the other hand)
Choose(s) ==
  /\ switches < MaxSwitch /\ s # seeing
  /\ switches' = switches + 1
  /\ seeing' = s /\ vn' = vn + 1
  /\ IF EndOnSwitch /\ drag.id # 0
     THEN LET r == Write(drag) IN /\ cam' = r.cam /\ elem' = r.elem /\ writes' = writes \cup r.w
                                  /\ drag' = NoDrag /\ down' = FALSE
     ELSE UNCHANGED <<cam, elem, writes, drag, down>>
  /\ UNCHANGED <<view, boxes, n, escaped, moves>>

\* the stage answers its boxes, measured from the viewpoint it draws from now
Said ==
  /\ boxes # vn /\ boxes' = vn
  /\ UNCHANGED <<seeing, vn, view, down, drag, n, cam, elem, writes, escaped, switches, moves>>

Next == Release \/ Escape \/ PressNav \/ PressAxis \/ Move \/ Said \/ \E s \in Seeings : Choose(s)

Spec == Init /\ [][Next]_vars

\* --- the promises --------------------------------------------------------------------------------------

DragInOneView == drag.id # 0 => drag.vn = vn
NavNeverWrites == \A w \in writes : w.kind = "cam" => w.seeing = "camera"
\* an axis drag on, and every axis write, works from boxes measured from the viewpoint shown at its press
AxisSeenAsShown ==
  /\ drag.kind = "axis" => drag.gv = drag.pv
  /\ \A w \in writes : w.kind = "axis" => w.gv = w.pv
OneWritePerDrag == \A a, b \in writes : a.id = b.id => a = b

\* Escape on a viewpoint drag: the viewpoint as pressed, and the one it was pressed in shown again
EscRestores == [][Escape /\ drag.kind = "view" => view' = drag.pressed /\ seeing' = drag.seeing]_vars
=============================================================================
