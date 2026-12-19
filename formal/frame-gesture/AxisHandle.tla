----------------------------- MODULE AxisHandle -----------------------------
(***************************************************************************)
(* The preview's axis handles (#2000) as a gesture on the frame, beside the *)
(* ones FrameGesture.tla checks (#1801, #1768). An element in depth picked  *)
(* alone shows three arrows; the stage says how it is seen after each load *)
(* of the composition (the boxes it follows, studio/features/stage-follow.ts*)
(* onBoxes, stamped with that load), so the arrows on screen come late: a *)
(* load (a tab switched, an undo or redo, an agent's or MCP client's write, *)
(* a camera cut moved, the project reopened) leaves the last load's arrows *)
(* drawn until the stage answers again. A press on an arrow takes the frame *)
(* (frame-gesture.ts take: what was on is written as drawn first), a drag   *)
(* holds the move in the held-value table (held-axis.ts; holding one key  *)
(* commits any other), and letting go writes one transform_elements        *)
(* { shift, base }; the server refuses it when the element was changed     *)
(* since the press (an undo, a redo, an agent), writing nothing. Escape and *)
(* the responder taken away let it go, writing nothing; another tab, the    *)
(* project reopened or another press write it as drawn, where it began.     *)
(*                                                                         *)
(* This module keeps FrameGesture's arbiter, held-value table and stage    *)
(* loads, with the transform box as the other gesture holding a value, and *)
(* leaves out the camera tools, fields and clicks FrameGesture checks: put *)
(* together, the two would be past what TLC explores in minutes (FrameGesture*)
(* alone is ten million states and more).                                  *)
(*                                                                         *)
(* The promises:                                                           *)
(*  NothingLeftHeld    no button down: no drag, nothing held                *)
(*  HeldIsGesture      a value held belongs to the drag the hand holds      *)
(*  OneWritePerGesture each drag writes at most once                        *)
(*  WriteIsOwn         a write carries its own drag's composition, and an  *)
(*                     axis write the camera its own press saw              *)
(*  EscapedNeverWritten a drag let go with Escape writes nothing            *)
(*  DrawnOnFront       the stage never draws a tune of another composition  *)
(*  AxisFromFilming    an arrow pressed is one the camera filming then drew*)
(*  WriteOnPressed     an axis write lands only on the element as pressed   *)
(*                                                                         *)
(* A press ends whatever gesture is on first (frame-gesture.ts take) in    *)
(* the code and here; with one button the hand never begins a drag over    *)
(* another, so FrameGesture's NoOneOwner (the wheel, a tool switch) is      *)
(* where turning that off breaks a promise.                                 *)
(*                                                                         *)
(* Switches (TRUE: the code):                                              *)
(*  OwnLoad    an arrow is taken only when drawn after the load on now     *)
(*             (transform-box.tsx axisPress, preview-stage.ts loadOn)      *)
(*  BaseKept   the write is refused when its element changed since the     *)
(*             press (ops/registry/tsx-transform.ts unchangedSince)         *)
(*  EscCancels Escape cancels the gesture on, writing nothing               *)
(*  EndOnFront before another composition comes to the front (or the same *)
(*             one is opened again), the gesture on is written as drawn     *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS OwnLoad, BaseKept, EscCancels, EndOnFront, MaxG, MaxSwitch, MaxRemote

Comps == {"A", "B"}
Keys == {"ax", "tr"}
Other(c) == IF c = "A" THEN "B" ELSE "A"
OtherCam(c) == IF c = "c1" THEN "c2" ELSE "c1"
NoDrag == [id |-> 0, comp |-> "none", moved |-> FALSE, pv |-> 0, film |-> "none"]
Idle == [st |-> "idle", by |-> 0, comp |-> "none", cam |-> "none", pv |-> 0]
NoTune == [on |-> "none", key |-> "none"]

VARIABLES
  front,     \* the composition in front, which the stage shows
  gen,       \* the stage's load: a switch, a reopen or an outside write reloads it
  down,      \* the left button is down
  ad,        \* the arrow's drag
  td,        \* the transform box's drag
  n,         \* drags begun
  gcomp,     \* each one's composition
  gcam,      \* the camera whose view an axis drag's arrows were drawn with
  held,      \* held-value: one entry per key
  tune,      \* what is tuned: for which composition, by which key
  shown,     \* the composition whose tune the stage draws now
  filming,   \* each composition's camera filming at the playhead
  ver,       \* each composition's element version (an undo, a redo or an agent's edit changes it)
  boxes,     \* the arrows on screen: the load they were drawn after and the camera they were drawn with
  writes, wn, refused,
  escaped,
  switches, remotes

vars == <<front, gen, down, ad, td, n, gcomp, gcam, held, tune, shown, filming, ver, boxes, writes, wn, refused, escaped,
          switches, remotes>>

Init ==
  /\ front = "A" /\ gen = 0 /\ down = FALSE /\ ad = NoDrag /\ td = NoDrag /\ n = 0
  /\ gcomp = [i \in 1..MaxG |-> "none"] /\ gcam = [i \in 1..MaxG |-> "none"]
  /\ held = [k \in Keys |-> Idle] /\ tune = NoTune /\ shown = "none"
  /\ filming = [c \in Comps |-> "c1"] /\ ver = [c \in Comps |-> 0]
  /\ boxes = [gen |-> 0, cam |-> "c1", on |-> TRUE]
  /\ writes = {} /\ wn = 0 /\ refused = {} /\ escaped = {} /\ switches = 0 /\ remotes = 0

S0 == [held |-> held, writes |-> writes, wn |-> wn, tune |-> tune, shown |-> shown, ad |-> ad, td |-> td,
       refused |-> refused, escaped |-> escaped]
Apply(S) ==
  /\ held' = S.held /\ writes' = S.writes /\ wn' = S.wn /\ tune' = S.tune /\ shown' = S.shown /\ ad' = S.ad /\ td' = S.td
  /\ refused' = S.refused /\ escaped' = S.escaped

\* commit: the entry held under k written once; an axis write the server refuses when its element changed since the
\* press (BaseKept): nothing is written, and the Studio says so
WriteKey(S, k) ==
  IF S.held[k].st # "holding" THEN S
  ELSE LET e == S.held[k] IN
       IF k = "ax" /\ BaseKept /\ e.pv # ver[e.comp]
       THEN [S EXCEPT !.held[k].st = "writing", !.refused = @ \cup {e.by}]
       ELSE [S EXCEPT !.held[k].st = "writing",
                      !.writes = @ \cup {[n |-> S.wn + 1, key |-> k, by |-> e.by, comp |-> e.comp, cam |-> e.cam,
                                          pv |-> e.pv, lands |-> ver[e.comp]]},
                      !.wn = @ + 1]
\* hold: the other value held is committed first; a key held again keeps its drag
Hold(S, k, id, comp, cam, pv) ==
  LET o == IF k = "ax" THEN "tr" ELSE "ax"
      S1 == WriteKey(S, o)
      e == S1.held[k]
      ne == IF e.st = "holding" THEN e ELSE [st |-> "holding", by |-> id, comp |-> comp, cam |-> cam, pv |-> pv]
  IN [S1 EXCEPT !.held[k] = ne, !.tune = [on |-> ne.comp, key |-> k], !.shown = ne.comp]
CancelKey(S, k) ==
  IF S.held[k].st # "holding" THEN S
  ELSE [S EXCEPT !.held[k] = Idle, !.tune = IF S.tune.key = k THEN NoTune ELSE @, !.shown = IF S.tune.key = k THEN "none" ELSE @]

EndAx(S, how) ==
  IF S.ad.id = 0 THEN S
  ELSE IF how # "commit"
       THEN [CancelKey(S, "ax") EXCEPT !.ad = NoDrag, !.escaped = IF how = "esc" THEN @ \cup {S.ad.id} ELSE @]
       ELSE [WriteKey(S, "ax") EXCEPT !.ad = NoDrag]
EndTr(S, how) ==
  IF S.td.id = 0 THEN S
  ELSE IF how # "commit"
       THEN [CancelKey(S, "tr") EXCEPT !.td = NoDrag, !.escaped = IF how = "esc" THEN @ \cup {S.td.id} ELSE @]
       ELSE [WriteKey(S, "tr") EXCEPT !.td = NoDrag]
EndAll(S, how) == EndTr(EndAx(S, how), how)

NewGesture == /\ n < MaxG /\ n' = n + 1 /\ gcomp' = [gcomp EXCEPT ![n + 1] = front]

\* --- the hand ------------------------------------------------------------------------------------------

\* a press on an arrow drawn on screen (from the load on now, OwnLoad): the frame is taken, and the drag keeps the
\* camera those arrows were drawn with and the element as it was then
PressAxis ==
  /\ ~down /\ boxes.on /\ (~OwnLoad \/ boxes.gen = gen)
  /\ down' = TRUE
  /\ NewGesture
  /\ gcam' = [gcam EXCEPT ![n + 1] = boxes.cam]
  /\ LET S1 == EndAll(S0, "commit")
     IN Apply([S1 EXCEPT !.ad = [id |-> n + 1, comp |-> front, moved |-> FALSE, pv |-> ver[front], film |-> filming[front]]])
  /\ UNCHANGED <<front, gen, filming, ver, boxes, switches, remotes>>

\* a press on the transform box (the select tool, elsewhere on the picked element)
PressBox ==
  /\ ~down /\ down' = TRUE
  /\ NewGesture
  /\ LET S1 == EndAll(S0, "commit")
     IN Apply([S1 EXCEPT !.td = [id |-> n + 1, comp |-> front, moved |-> FALSE, pv |-> 0, film |-> "none"]])
  /\ UNCHANGED <<front, gen, gcam, filming, ver, boxes, switches, remotes>>

Move ==
  /\ down
  /\ \/ /\ ad.id # 0
        /\ Apply(Hold([S0 EXCEPT !.ad.moved = TRUE], "ax", ad.id, ad.comp, gcam[ad.id], ad.pv))
     \/ /\ td.id # 0
        /\ Apply(Hold([S0 EXCEPT !.td.moved = TRUE], "tr", td.id, td.comp, "none", 0))
  /\ UNCHANGED <<front, gen, down, n, gcomp, gcam, filming, ver, boxes, switches, remotes>>

Release ==
  /\ down /\ down' = FALSE
  /\ Apply(EndAll(S0, "commit"))
  /\ UNCHANGED <<front, gen, n, gcomp, gcam, filming, ver, boxes, switches, remotes>>

\* the responder taken away (the pointer lost): let go, nothing written
Terminate ==
  /\ down /\ down' = FALSE
  /\ Apply(EndAll(S0, "term"))
  /\ UNCHANGED <<front, gen, n, gcomp, gcam, filming, ver, boxes, switches, remotes>>

Escape ==
  /\ ad.id # 0 \/ td.id # 0
  /\ IF EscCancels THEN Apply(EndAll(S0, "esc"))
     ELSE Apply([S0 EXCEPT !.escaped = @ \cup ({ad.id, td.id} \ {0})])
  /\ UNCHANGED <<front, gen, down, n, gcomp, gcam, filming, ver, boxes, switches, remotes>>

\* another composition to the front, or the same one opened again (the project reopened): what is on is written where it
\* began; the new load draws no arrows until the stage answers; a tune goes only into its own composition's load
Switch(to) ==
  /\ switches < MaxSwitch /\ switches' = switches + 1
  /\ LET S1 == IF EndOnFront THEN EndAll(S0, "commit") ELSE S0
     IN Apply([S1 EXCEPT !.shown = IF S1.tune.on = to THEN to ELSE "none"])
  /\ front' = to /\ gen' = gen + 1
  /\ boxes' = [boxes EXCEPT !.on = FALSE]
  /\ UNCHANGED <<down, n, gcomp, gcam, filming, ver, remotes>>
FrontSwitch == Switch(Other(front))
Reopen == Switch(front)

\* --- the rest of the Studio and the outside --------------------------------------------------------------

\* the stage answers the boxes it follows after a load: the arrows, drawn with the camera filming
BoxesCame ==
  /\ boxes' = [gen |-> gen, cam |-> filming[front], on |-> TRUE]
  /\ UNCHANGED <<front, gen, down, ad, td, n, gcomp, gcam, held, tune, shown, filming, ver, writes, wn, refused, escaped, switches, remotes>>

\* a write came back and the stage loaded it
Settled ==
  \E k \in Keys :
    /\ held[k].st = "writing"
    /\ held' = [held EXCEPT ![k] = Idle]
    /\ tune' = IF tune.key = k THEN NoTune ELSE tune
    /\ shown' = IF tune.key = k THEN "none" ELSE shown
    /\ UNCHANGED <<front, gen, down, ad, td, n, gcomp, gcam, filming, ver, boxes, writes, wn, refused, escaped, switches, remotes>>

\* an outside write moves a cut (another camera films) or changes the element (an undo, a redo, an agent's edit); the
\* stage reloads when it is the composition in front
Cut ==
  /\ remotes < MaxRemote /\ remotes' = remotes + 1
  /\ \E c \in Comps :
       /\ filming' = [filming EXCEPT ![c] = OtherCam(@)]
       /\ gen' = IF c = front THEN gen + 1 ELSE gen
  /\ UNCHANGED <<front, down, ad, td, n, gcomp, gcam, held, tune, shown, ver, boxes, writes, wn, refused, escaped, switches>>
Edit ==
  /\ remotes < MaxRemote /\ remotes' = remotes + 1
  /\ \E c \in Comps :
       /\ ver' = [ver EXCEPT ![c] = @ + 1]
       /\ gen' = IF c = front THEN gen + 1 ELSE gen
  /\ UNCHANGED <<front, down, ad, td, n, gcomp, gcam, held, tune, shown, filming, boxes, writes, wn, refused, escaped, switches>>

Next ==
  \/ PressAxis \/ PressBox \/ Move \/ Release \/ Terminate \/ Escape \/ FrontSwitch \/ Reopen
  \/ BoxesCame \/ Settled \/ Cut \/ Edit

Spec == Init /\ [][Next]_vars

\* --- the promises ---------------------------------------------------------------------------------------

NothingLeftHeld == ~down => (ad.id = 0 /\ td.id = 0 /\ held["ax"].st # "holding" /\ held["tr"].st # "holding")
HeldIsGesture ==
  /\ held["ax"].st = "holding" => ad.id = held["ax"].by
  /\ held["tr"].st = "holding" => td.id = held["tr"].by
OneWritePerGesture == \A w1, w2 \in writes : w1.by = w2.by => w1 = w2
WriteIsOwn == \A w \in writes : w.comp = gcomp[w.by] /\ (w.key = "ax" => w.cam = gcam[w.by])
EscapedNeverWritten == \A w \in writes : w.by \notin escaped
DrawnOnFront == shown \in {"none", front}
AxisFromFilming == ad.id # 0 => gcam[ad.id] = ad.film
WriteOnPressed == \A w \in writes : w.key = "ax" => w.pv = w.lands
=============================================================================
