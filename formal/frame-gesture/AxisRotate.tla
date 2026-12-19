----------------------------- MODULE AxisRotate -----------------------------
(***************************************************************************)
(* The preview's rotation rings and the world / local switch (#2000), the  *)
(* second half of the 3D handles beside AxisHandle.tla's arrows. An element *)
(* in depth picked alone shows arrows and rings from the stage's boxes,     *)
(* stamped with the load they came after (studio/features/axis-gizmo.tsx    *)
(* gizmoOf); the switch in the preview's tools menu (axis-space.tsx) says   *)
(* along which axes, and may be pressed at any time, a drag on or not. A    *)
(* press takes an arrow (a shift) or a ring (a turn); a ring seen nearly    *)
(* edge on is read as a line instead of round, which the camera filming    *)
(* decides. A drag holds its move in the held-value table (held-axis.ts);  *)
(* letting go writes one transform_elements { shift } or { rotate: x, y,   *)
(* z } of the values it changed, with base; the server refuses it, writing *)
(* nothing, when the element changed since the press, or when it would     *)
(* write a value worked out in the file (a link, an expression). Escape and*)
(* the responder taken away write nothing; another tab writes it first.    *)
(*                                                                         *)
(* Values are abstract: C is the element's own values a drag may change   *)
(* (x, y, z for a shift; rotateX, rotateY, rotate for a turn, alike here), *)
(* Linked the ones each composition works out in the file.                *)
(*                                                                         *)
(* The promises (with AxisHandle's NothingLeftHeld, HeldIsGesture,        *)
(* OneWritePerGesture, EscapedNeverWritten, DrawnOnFront, WriteOnPressed): *)
(*  KindIsOwn      a write is the kind of drag pressed (shift or turn)     *)
(*  PressedSpace   a write goes along the axes the press had, whatever the *)
(*                 switch says since                                       *)
(*  SteadyGrip     a ring's drag is read one way (round or as a line) from *)
(*                 its press to its end, whatever the camera does meanwhile*)
(*  UntouchedKept  a write sets only the values its drag changed (a keyed  *)
(*                 value it did not change gets no key)                    *)
(*  WorkedKept     no write lands on a value worked out in the file        *)
(*                                                                         *)
(* Switches (TRUE: the code):                                              *)
(*  OwnLoad      a handle is taken only from the load on now               *)
(*  BaseKept     the write is refused when its element changed since       *)
(*  EscCancels   Escape cancels the drag, writing nothing                  *)
(*  EndOnFront   another tab first writes the drag on as drawn             *)
(*  SpaceAtPress the drag keeps the axes of its press (held-axis.ts         *)
(*               AxisDrag.space), not the switch's when it is written       *)
(*  GripAtPress  a ring's reading (round or line) is fixed at its press    *)
(*               (core/axis-rings.ts gripOf)                                *)
(*  OnlyChanged  only the values the drag changed are written (tidyShift,  *)
(*               tidyTurn)                                                  *)
(*  RefuseWorked the server refuses a write on a value worked out in the   *)
(*               file (ops/registry/tsx-transform.ts setAt)                 *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS OwnLoad, BaseKept, EscCancels, EndOnFront, SpaceAtPress, GripAtPress, OnlyChanged, RefuseWorked,
          MaxG, MaxSwitch, MaxRemote, MaxFlip

Comps == {"A", "B"}
C == {"c1", "c2"}
Other(c) == IF c = "A" THEN "B" ELSE "A"
OtherCam(c) == IF c = "k1" THEN "k2" ELSE "k1"
\* how the camera sees the ring: nearly edge on (read as a line) under k2
EdgeOn(cam) == cam = "k2"
NoDrag == [id |-> 0, comp |-> "none", kind |-> "none", space |-> "none", grip |-> "none", moved |-> FALSE, pv |-> 0,
           film |-> "none", changed |-> {}]
Idle == [st |-> "idle", by |-> 0]
NoTune == [on |-> "none"]

VARIABLES
  front, gen, down, ad, n,
  gcomp, gkind, gspace, gfilm,
  grips,     \* how each drag was read on each move: "round", "line"
  space,     \* the switch: "world" or "local"
  held, tune, shown,
  filming, ver, linked, boxes,
  writes, wn, refused, escaped,
  switches, remotes, flips

vars == <<front, gen, down, ad, n, gcomp, gkind, gspace, gfilm, grips, space, held, tune, shown, filming, ver, linked,
          boxes, writes, wn, refused, escaped, switches, remotes, flips>>

Init ==
  /\ front = "A" /\ gen = 0 /\ down = FALSE /\ ad = NoDrag /\ n = 0
  /\ gcomp = [i \in 1..MaxG |-> "none"] /\ gkind = [i \in 1..MaxG |-> "none"] /\ gspace = [i \in 1..MaxG |-> "none"]
  /\ gfilm = [i \in 1..MaxG |-> "none"] /\ grips = [i \in 1..MaxG |-> {}]
  /\ space = "world"
  /\ held = Idle /\ tune = NoTune /\ shown = "none"
  /\ filming = [c \in Comps |-> "k1"] /\ ver = [c \in Comps |-> 0]
  /\ linked \in [Comps -> SUBSET C]
  /\ boxes = [gen |-> 0, cam |-> "k1", on |-> TRUE]
  /\ writes = {} /\ wn = 0 /\ refused = {} /\ escaped = {} /\ switches = 0 /\ remotes = 0 /\ flips = 0

\* the one write of a drag: the values it set, along the axes it says
Write(d) ==
  LET comps == IF OnlyChanged THEN d.changed ELSE C
      sp == IF SpaceAtPress THEN d.space ELSE space
  IN IF BaseKept /\ d.pv # ver[d.comp] THEN [refuse |-> TRUE]
     ELSE IF RefuseWorked /\ comps \cap linked[d.comp] # {} THEN [refuse |-> TRUE]
     ELSE [refuse |-> FALSE,
           w |-> [n |-> wn + 1, by |-> d.id, comp |-> d.comp, kind |-> d.kind, space |-> sp, comps |-> comps,
                  changed |-> d.changed, pv |-> d.pv, lands |-> ver[d.comp]]]

\* the drag ends: committed (written once, if it moved), or let go (what it tuned no longer drawn); the caller says what
\* the stage shows
End(how) ==
  IF ad.id = 0 THEN
    /\ UNCHANGED <<held, tune, writes, wn, refused, escaped>> /\ ad' = ad
  ELSE IF how = "commit" /\ held.st = "holding"
  THEN LET r == Write(ad) IN
       /\ held' = [st |-> "writing", by |-> ad.id]
       /\ IF r.refuse THEN refused' = refused \cup {ad.id} /\ UNCHANGED <<writes, wn>>
          ELSE writes' = writes \cup {r.w} /\ wn' = wn + 1 /\ UNCHANGED refused
       /\ ad' = NoDrag /\ UNCHANGED <<tune, escaped>>
  ELSE IF how = "commit"
  THEN ad' = NoDrag /\ UNCHANGED <<held, tune, writes, wn, refused, escaped>>
  ELSE
    /\ held' = IF held.st = "holding" THEN Idle ELSE held
    /\ tune' = IF held.st = "holding" THEN NoTune ELSE tune
    /\ escaped' = IF how = "esc" THEN escaped \cup {ad.id} ELSE escaped
    /\ ad' = NoDrag /\ UNCHANGED <<writes, wn, refused>>
\* what the stage shows after End(how) in the same composition
ShownAfter(how) == IF ad.id # 0 /\ how # "commit" /\ held.st = "holding" THEN "none" ELSE shown

\* --- the hand ------------------------------------------------------------------------------------------

\* a press on an arrow or a ring drawn after the load on now (OwnLoad): it keeps the switch's axes, and a ring how the
\* camera that drew it sees it
Press ==
  /\ ~down /\ held.st # "holding" /\ boxes.on /\ (~OwnLoad \/ boxes.gen = gen) /\ n < MaxG
  /\ \E kind \in {"shift", "turn"} :
       /\ ad' = [id |-> n + 1, comp |-> front, kind |-> kind, space |-> space,
                 grip |-> IF kind = "turn" THEN (IF EdgeOn(boxes.cam) THEN "line" ELSE "round") ELSE "none",
                 moved |-> FALSE, pv |-> ver[front], film |-> filming[front], changed |-> {}]
       /\ gkind' = [gkind EXCEPT ![n + 1] = kind]
  /\ down' = TRUE /\ n' = n + 1
  /\ gcomp' = [gcomp EXCEPT ![n + 1] = front] /\ gspace' = [gspace EXCEPT ![n + 1] = space]
  /\ gfilm' = [gfilm EXCEPT ![n + 1] = boxes.cam]
  /\ UNCHANGED <<front, gen, grips, space, held, tune, shown, filming, ver, linked, boxes, writes, wn, refused, escaped,
                 switches, remotes, flips>>

\* a move: some of its values changed; a ring read as pressed (GripAtPress) or as the camera filming now sees it
Move ==
  /\ down /\ ad.id # 0
  /\ \E ch \in SUBSET C \ {{}} :
       LET g == IF ad.kind # "turn" THEN "none"
                ELSE IF GripAtPress THEN ad.grip
                ELSE IF EdgeOn(filming[ad.comp]) THEN "line" ELSE "round"
       IN /\ ad' = [ad EXCEPT !.moved = TRUE, !.changed = ch]
          /\ grips' = [grips EXCEPT ![ad.id] = IF g = "none" THEN @ ELSE @ \cup {g}]
  /\ held' = [st |-> "holding", by |-> ad.id]
  /\ tune' = [on |-> ad.comp] /\ shown' = ad.comp
  /\ UNCHANGED <<front, gen, down, n, gcomp, gkind, gspace, gfilm, space, filming, ver, linked, boxes, writes, wn, refused,
                 escaped, switches, remotes, flips>>

Release ==
  /\ down /\ down' = FALSE
  /\ End("commit") /\ shown' = ShownAfter("commit")
  /\ UNCHANGED <<front, gen, n, gcomp, gkind, gspace, gfilm, grips, space, filming, ver, linked, boxes, switches, remotes, flips>>

Terminate ==
  /\ down /\ down' = FALSE
  /\ End("term") /\ shown' = ShownAfter("term")
  /\ UNCHANGED <<front, gen, n, gcomp, gkind, gspace, gfilm, grips, space, filming, ver, linked, boxes, switches, remotes, flips>>

Escape ==
  /\ ad.id # 0
  /\ IF EscCancels THEN End("esc") /\ shown' = ShownAfter("esc")
     ELSE escaped' = escaped \cup {ad.id} /\ UNCHANGED <<ad, held, tune, shown, writes, wn, refused>>
  /\ UNCHANGED <<front, gen, down, n, gcomp, gkind, gspace, gfilm, grips, space, filming, ver, linked, boxes, switches,
                 remotes, flips>>

\* the world / local switch pressed (a key or the tools menu), a drag on or not; the handles drawn change at once
Flip ==
  /\ flips < MaxFlip /\ flips' = flips + 1
  /\ space' = IF space = "world" THEN "local" ELSE "world"
  /\ UNCHANGED <<front, gen, down, ad, n, gcomp, gkind, gspace, gfilm, grips, held, tune, shown, filming, ver, linked, boxes,
                 writes, wn, refused, escaped, switches, remotes>>

\* another tab: what is on is written as drawn first (EndOnFront); the new load draws no handles until the stage answers,
\* and a tune only in its own composition's load
Switch ==
  /\ switches < MaxSwitch /\ switches' = switches + 1
  /\ IF EndOnFront THEN End("commit") ELSE UNCHANGED <<ad, held, tune, writes, wn, refused, escaped>>
  /\ shown' = IF tune'.on = Other(front) THEN Other(front) ELSE "none"
  /\ front' = Other(front) /\ gen' = gen + 1
  /\ boxes' = [boxes EXCEPT !.on = FALSE]
  /\ UNCHANGED <<down, n, gcomp, gkind, gspace, gfilm, grips, space, filming, ver, linked, remotes, flips>>

\* --- the rest of the Studio and the outside --------------------------------------------------------------

BoxesCame ==
  /\ boxes' = [gen |-> gen, cam |-> filming[front], on |-> TRUE]
  /\ UNCHANGED <<front, gen, down, ad, n, gcomp, gkind, gspace, gfilm, grips, space, held, tune, shown, filming, ver, linked,
                 writes, wn, refused, escaped, switches, remotes, flips>>

Settled ==
  /\ held.st = "writing"
  /\ held' = Idle /\ tune' = NoTune /\ shown' = "none"
  /\ UNCHANGED <<front, gen, down, ad, n, gcomp, gkind, gspace, gfilm, grips, space, filming, ver, linked, boxes, writes, wn,
                 refused, escaped, switches, remotes, flips>>

\* an outside write moves a cut (another camera films) or changes the element (an undo, a redo, an agent)
Cut ==
  /\ remotes < MaxRemote /\ remotes' = remotes + 1
  /\ \E c \in Comps :
       /\ filming' = [filming EXCEPT ![c] = OtherCam(@)]
       /\ gen' = IF c = front THEN gen + 1 ELSE gen
  /\ UNCHANGED <<front, down, ad, n, gcomp, gkind, gspace, gfilm, grips, space, held, tune, shown, ver, linked, boxes,
                 writes, wn, refused, escaped, switches, flips>>
Edit ==
  /\ remotes < MaxRemote /\ remotes' = remotes + 1
  /\ \E c \in Comps :
       /\ ver' = [ver EXCEPT ![c] = @ + 1]
       /\ gen' = IF c = front THEN gen + 1 ELSE gen
  /\ UNCHANGED <<front, down, ad, n, gcomp, gkind, gspace, gfilm, grips, space, held, tune, shown, filming, linked, boxes,
                 writes, wn, refused, escaped, switches, flips>>

Next == Press \/ Move \/ Release \/ Terminate \/ Escape \/ Flip \/ Switch \/ BoxesCame \/ Settled \/ Cut \/ Edit

Spec == Init /\ [][Next]_vars

\* --- the promises ---------------------------------------------------------------------------------------

NothingLeftHeld == ~down => (ad.id = 0 /\ held.st # "holding")
HeldIsGesture == held.st = "holding" => ad.id = held.by
OneWritePerGesture == \A w1, w2 \in writes : w1.by = w2.by => w1 = w2
EscapedNeverWritten == \A w \in writes : w.by \notin escaped
DrawnOnFront == shown \in {"none", front}
WriteOnPressed == \A w \in writes : w.pv = w.lands
HandleFromFilming == ad.id # 0 => gfilm[ad.id] = ad.film
KindIsOwn == \A w \in writes : w.kind = gkind[w.by] /\ w.comp = gcomp[w.by]
PressedSpace == \A w \in writes : w.space = gspace[w.by]
SteadyGrip == \A i \in 1..MaxG : Cardinality(grips[i]) <= 1
UntouchedKept == \A w \in writes : w.comps \subseteq w.changed
WorkedKept == \A w \in writes : w.comps \cap linked[w.comp] = {}
=============================================================================
