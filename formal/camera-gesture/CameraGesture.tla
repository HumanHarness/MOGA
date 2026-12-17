--------------------------- MODULE CameraGesture ---------------------------
(***************************************************************************)
(* The preview's camera tools under the hand (studio/features/camera-tool.tsx, *)
(* held-camera.ts, held-value.ts; docs/decisions/camera.md §10): a left    *)
(* drag with a tool on, an Alt + middle drag that pans, and Alt + wheel    *)
(* notches that dolly and are written once the wheel rests. Each drag      *)
(* reads the camera's rig (camera_rig) when it starts; the answer may come *)
(* before or after the hand moves, or after it lets go. While held, the    *)
(* stage draws the camera moved (held-value's one `camera-tool` entry);    *)
(* letting go writes one move_camera.                                       *)
(*                                                                         *)
(* The hand may let the middle button go over the frame or away from it:   *)
(* nsh sends onMouseUp only to the view the pointer is over (nsh-core       *)
(* ops.rs MouseUp), while the left button's release reaches the responder  *)
(* wherever it is. The responder may also be taken away (terminate).       *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. Once no button is down and the wheel has rested, no drag is left    *)
(*     and nothing is held on the stage (NothingLeftHeld).                 *)
(*  2. Each drag writes at most once (OneWritePerDrag).                    *)
(*  3. A write carries the camera, composition and time its own drag read  *)
(*     with its own move, never another drag's (WriteIsOwn).               *)
(*  4. Whatever is held on the stage is the drag the hand holds            *)
(*     (HeldIsDrag).                                                       *)
(*                                                                         *)
(* Switches (TRUE is the fix, FALSE the code as of feature/wgpu 0676b047): *)
(*   EndOnLeave     a middle drag ends (written as drawn) when the pointer *)
(*                  leaves the frame, so its button let go away from the   *)
(*                  frame cannot leave it on.                              *)
(*   EndBeforeBegin a drag begun while another is still on ends the old    *)
(*                  one first, as wheelDone does for the wheel.            *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS EndOnLeave, EndBeforeBegin, MaxDrags

None == 0
NoDrag == [id |-> 0, kind |-> "none", rig |-> FALSE, moved |-> FALSE]
Kinds == {"left", "middle", "wheel"}

VARIABLES
  down,      \* the buttons held: a subset of {"L", "M"}
  over,      \* whether the pointer is over the frame
  tool,      \* a camera tool is on (orbit, pan or dolly)
  drag,      \* the drag camera-tool.tsx holds (NoDrag when none)
  resting,   \* a wheel dolly waits for the wheel to rest (wheelRest)
  n,         \* drags begun so far
  held,      \* held-value's camera entry: [st, by (whose adapter), v (whose move)]
  writes     \* writes made: a set of <<by, v>>, by = whose rig and time it was written with

vars == <<down, over, tool, drag, resting, n, held, writes>>

Drag == [id: 1..MaxDrags, kind: Kinds, rig: BOOLEAN, moved: BOOLEAN]
Idle == [st |-> "idle", by |-> None, v |-> None]

TypeOK ==
  /\ down \subseteq {"L", "M"}
  /\ over \in BOOLEAN /\ tool \in BOOLEAN /\ resting \in BOOLEAN
  /\ drag = NoDrag \/ drag \in Drag
  /\ n \in 0..MaxDrags
  /\ held.st \in {"idle", "holding", "writing"}
  /\ writes \subseteq (1..MaxDrags) \X (1..MaxDrags)

Init ==
  /\ down = {} /\ over = TRUE /\ tool = TRUE /\ drag = NoDrag /\ resting = FALSE
  /\ n = 0 /\ held = Idle /\ writes = {}

\* held().hold(adapter of d, move of d): holding the same key again keeps the adapter it holds (held-value.ts hold)
Hold(d) ==
  held' = IF held.st = "holding" THEN [held EXCEPT !.v = d.id] ELSE [st |-> "holding", by |-> d.id, v |-> d.id]

\* cameraRelease on d: a drawn drag commits the held entry; one moved before its rig came writes from the rig's answer
ReleaseOf(d) ==
  IF d.id = None THEN UNCHANGED <<held, writes>>
  ELSE IF d.moved /\ d.rig /\ held.st = "holding"
       THEN /\ held' = [held EXCEPT !.st = "writing"]
            /\ writes' = writes \cup {<<held.by, held.v>>}
       ELSE IF d.moved
       THEN /\ writes' = writes \cup {<<d.id, d.id>>} /\ UNCHANGED held
       ELSE UNCHANGED <<held, writes>>

\* begin(kind): a new drag; the old one, if any, is dropped (the code) or ended first (EndBeforeBegin)
Begin(kind) ==
  /\ n < MaxDrags
  /\ n' = n + 1
  /\ drag' = [id |-> n + 1, kind |-> kind, rig |-> FALSE, moved |-> FALSE]
  /\ IF EndBeforeBegin THEN ReleaseOf(drag) ELSE UNCHANGED <<held, writes>>

\* --- the hand -------------------------------------------------------------

\* a left press on the frame: wheelDone, then the tool takes it (cameraPress)
PressLeft ==
  /\ "L" \notin down /\ over /\ tool
  /\ down' = down \cup {"L"}
  /\ IF resting
     THEN \* wheelDone writes the dolly, then the new drag begins
          /\ resting' = FALSE
          /\ n < MaxDrags
          /\ n' = n + 1
          /\ drag' = [id |-> n + 1, kind |-> "left", rig |-> FALSE, moved |-> FALSE]
          /\ ReleaseOf(drag)
     ELSE /\ UNCHANGED resting /\ Begin("left")
  /\ UNCHANGED <<over, tool>>

\* the middle button pressed: nothing yet, the drag starts on its first move with Alt (cameraMiddle)
PressMiddle == /\ "M" \notin down /\ down' = down \cup {"M"} /\ UNCHANGED <<over, tool, drag, resting, n, held, writes>>

\* the pointer moves over the frame with the middle button down
MoveMiddle(alt) ==
  /\ "M" \in down /\ over /\ tool
  /\ IF drag.id = None
     THEN /\ alt
          /\ IF resting THEN /\ resting' = FALSE /\ n < MaxDrags /\ n' = n + 1
                              /\ drag' = [id |-> n + 1, kind |-> "middle", rig |-> FALSE, moved |-> FALSE]
                              /\ ReleaseOf(drag)
                        ELSE /\ UNCHANGED resting /\ Begin("middle")
     ELSE /\ drag.kind = "middle"
          /\ drag' = [drag EXCEPT !.moved = TRUE]
          /\ IF drag.rig THEN Hold(drag) ELSE UNCHANGED held
          /\ UNCHANGED <<resting, n, writes>>
  /\ UNCHANGED <<down, over, tool>>

\* the responder's move with the left button down (cameraMove)
MoveLeft ==
  /\ "L" \in down /\ drag.id # None
  /\ drag' = [drag EXCEPT !.moved = TRUE]
  /\ IF drag.rig THEN Hold(drag) ELSE UNCHANGED held
  /\ UNCHANGED <<down, over, tool, resting, n, writes>>

\* Alt + wheel over the frame (cameraWheel)
Wheel ==
  /\ over /\ tool
  /\ IF ~resting
     THEN /\ drag.id = None
          /\ n < MaxDrags /\ n' = n + 1
          /\ drag' = [id |-> n + 1, kind |-> "wheel", rig |-> FALSE, moved |-> TRUE]
          /\ UNCHANGED held
     ELSE /\ drag' = [drag EXCEPT !.moved = TRUE]
          /\ IF drag.rig THEN Hold(drag) ELSE UNCHANGED held
          /\ UNCHANGED n
  /\ resting' = TRUE
  /\ UNCHANGED <<down, over, tool, writes>>

\* the wheel rests: wheelDone
WheelRests ==
  /\ resting
  /\ resting' = FALSE /\ drag' = NoDrag /\ ReleaseOf(drag)
  /\ UNCHANGED <<down, over, tool, n>>

\* the left button let go: the responder hears it wherever the pointer is (cameraRelease)
ReleaseLeft ==
  /\ "L" \in down
  /\ down' = down \ {"L"}
  /\ drag' = NoDrag /\ ReleaseOf(drag)
  /\ UNCHANGED <<over, tool, resting, n>>

\* the middle button let go: onMouseUp over the frame only (cameraMiddleUp)
ReleaseMiddle ==
  /\ "M" \in down
  /\ down' = down \ {"M"}
  /\ IF over /\ drag.id # None /\ drag.kind = "middle"
     THEN drag' = NoDrag /\ ReleaseOf(drag)
     ELSE UNCHANGED <<drag, held, writes>>
  /\ UNCHANGED <<over, tool, resting, n>>

\* the responder taken away (cameraCancel): the drag given up, nothing written
Terminate ==
  /\ "L" \in down /\ drag.id # None
  /\ down' = down \ {"L"}
  /\ drag' = NoDrag
  /\ held' = IF drag.moved /\ drag.rig /\ held.st = "holding" THEN Idle ELSE held
  /\ UNCHANGED <<over, tool, resting, n, writes>>

\* the pointer leaves the frame or comes back over it
Leave ==
  /\ over' = ~over
  /\ IF EndOnLeave /\ over /\ drag.id # None /\ drag.kind = "middle"
     THEN drag' = NoDrag /\ ReleaseOf(drag)
     ELSE UNCHANGED <<drag, held, writes>>
  /\ UNCHANGED <<down, tool, resting, n>>
ToolSwitch == /\ tool' = ~tool /\ UNCHANGED <<down, over, drag, resting, n, held, writes>>

\* --- the rest of the Studio -----------------------------------------------

\* camera_rig answers for the drag on now: once moved, it is drawn (begin's then)
RigCame ==
  /\ drag.id # None /\ ~drag.rig
  /\ drag' = [drag EXCEPT !.rig = TRUE]
  /\ IF drag.moved THEN Hold(drag) ELSE UNCHANGED held
  /\ UNCHANGED <<down, over, tool, resting, n, writes>>

\* the write came back and the stage loaded it
Settled == /\ held.st = "writing" /\ held' = Idle /\ UNCHANGED <<down, over, tool, drag, resting, n, writes>>

Next ==
  \/ PressLeft \/ PressMiddle \/ \E alt \in BOOLEAN : MoveMiddle(alt) \/ MoveLeft \/ Wheel \/ WheelRests
  \/ ReleaseLeft \/ ReleaseMiddle \/ Terminate \/ Leave \/ ToolSwitch \/ RigCame \/ Settled

Spec == Init /\ [][Next]_vars

\* --- the promises ---------------------------------------------------------

NothingLeftHeld == (down = {} /\ ~resting) => (drag.id = None /\ held.st # "holding")
OneWritePerDrag == \A w1, w2 \in writes : w1[2] = w2[2] => w1 = w2
WriteIsOwn == \A w \in writes : w[1] = w[2]
HeldIsDrag == held.st = "holding" => (drag.id # None /\ held.by = drag.id)
=============================================================================
