---------------------------- MODULE FrameGesture ----------------------------
(***************************************************************************)
(* Who takes a press on the preview's frame, and how each gesture ends when *)
(* something else happens (#1801). The gestures: a camera tool's left drag, *)
(* an Alt + middle pan and Alt + wheel notches written once the wheel rests *)
(* (studio/features/camera-tool.tsx, held-camera.ts); the transform box's   *)
(* drag (transform-box.tsx, held-transform.ts); a click and a double click  *)
(* whose pick the stage answers later (preview.tsx, frame-pick.ts), which   *)
(* on a text opens a field typed in where it is drawn (text-edit.tsx,       *)
(* held-tsx.ts). An orbit asks the stage, once per press, for the point  *)
(* of the scene under the pointer to turn about (#1768, preview-stage.ts   *)
(* pointAt); the answer comes later, in any order with the others, or for *)
(* a load no longer on (then the camera's own point). Every held value goes through one held-value table          *)
(* (held-value.ts): holding one value commits any other held. What is held  *)
(* is tuned on the stage (preview-stage.ts tune), and a load of the stage   *)
(* carries the tune. Interruptions: the pointer leaving the frame, the     *)
(* responder taken away, Escape, the tool switched, another composition    *)
(* brought to the front (a tab), and an outside write (undo, an agent or an *)
(* MCP client) that may change which camera films at the playhead (a cut)  *)
(* and reloads the stage. The arbiter is studio/features/frame-gesture.ts.  *)
(*                                                                         *)
(* Two compositions A and B have the same ids (a copy): two cameras c1 and  *)
(* c2 and a text.                                                          *)
(*                                                                         *)
(* The promises:                                                           *)
(*  NothingLeftHeld    no button down and the wheel at rest: no drag, and   *)
(*                     no drag's value held on the stage                    *)
(*  HeldIsGesture      a value held belongs to the gesture the hand holds   *)
(*  OneWritePerGesture each gesture and each text field writes at most once *)
(*  WriteIsOwn         a write carries its own gesture's composition and    *)
(*                     the camera its own rig read                          *)
(*  DrawnOnFront       the stage never draws a tune of another composition  *)
(*  EscapedNeverWritten a gesture or field let go with Escape writes nothing*)
(*  FieldEndsFirst     an open field's words are not written behind it: any *)
(*                     other gesture ends the field before it holds         *)
(*  NoStaleDouble      a double click acts only on a pick answered by the   *)
(*                     stage still loaded                                   *)
(*  AboutIsOwn         an orbit held or written turns about the point its   *)
(*                     own press asked for, or the camera's own point       *)
(*                                                                         *)
(* Switches (TRUE: the code):                                              *)
(*  EndBeforeBegin  a camera drag begun while one is on ends it first #1807 *)
(*  EndOnLeave      a middle pan ends as the pointer leaves the frame #1807 *)
(*  OneOwner        any press, pan or wheel ends whatever gesture is on    *)
(*                  first, whichever tool is on (frame-gesture.ts take)     *)
(*  EndOnFront      before another composition comes to the front, the     *)
(*                  gesture on is written as drawn and the field finished   *)
(*  TuneByLoad      a load carries a tune only into the composition it was *)
(*                  tuned on                                                *)
(*  EscCancels      Escape cancels the gesture on, writing nothing          *)
(*  FieldFirst      a pan or wheel begun while a field is open finishes it *)
(*  OwnPick         a double click needs its first pick's stage still on    *)
(*  NamedCamera     a drag let go before its rig came writes the camera the*)
(*                  rig read, not whichever films when the write lands      *)
(*  OwnAbout        a press's point answers that drag only, and draws only *)
(*                  while it has the frame (camera-tool.tsx begin, #1768)   *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS EndBeforeBegin, EndOnLeave, OneOwner, EndOnFront, TuneByLoad, EscCancels, FieldFirst, OwnPick, NamedCamera,
          OwnAbout, MaxG, MaxSwitch, MaxRemote

Comps == {"A", "B"}
Keys == {"cam", "tr", "text"}
Other(c) == IF c = "A" THEN "B" ELSE "A"
OtherCam(c) == IF c = "c1" THEN "c2" ELSE "c1"
\* ab: the point an orbit turns about, as the gesture whose press asked for it (0: the camera's own, Asking: not yet)
Asking == MaxG + 1
NoDrag == [id |-> 0, kind |-> "none", comp |-> "none", rig |-> FALSE, moved |-> FALSE, ab |-> 0]
Idle == [st |-> "idle", by |-> 0, v |-> 0, comp |-> "none", cam |-> "none", ab |-> 0]
NoTune == [on |-> "none", key |-> "none"]
NoField == [id |-> 0, open |-> FALSE, comp |-> "none", typed |-> FALSE, landed |-> FALSE]
NoClick == [gen |-> 0, on |-> FALSE, answered |-> FALSE]

VARIABLES
  front,     \* the composition in front, which the stage shows (a switch loads it at once)
  gen,       \* the stage's load: a switch or an outside write reloads it
  down,      \* buttons held: a subset of {"L", "M"}
  over,      \* the pointer is over the frame
  tool,      \* "select" (the transform box, clicks) or "camera" (a camera tool)
  cd,        \* the camera tool's drag (left, middle or wheel)
  td,        \* the transform box's drag
  resting,   \* a wheel dolly waits for the wheel to rest
  n,         \* gestures and fields begun
  gcomp,     \* each one's composition
  gcam,      \* the camera each camera drag's rig read
  held,      \* held-value: one entry per key, [st, by (whose adapter), v (whose move), comp, cam]
  tune,      \* what is tuned (preview-stage's one `over`): for which composition, by which key
  shown,     \* the composition whose tune the stage draws now
  filming,   \* each composition's camera filming at the playhead
  pending,   \* camera drags let go before their rig (or point) came: their write waits for it
  asks,      \* points asked of the stage and not answered yet: the press's gesture and the load asked
  writes, wn,
  escaped,   \* gestures and fields Escape let go
  field,     \* the text field on the frame
  last,      \* the first click of a possible double click: its stage load and whether its pick came
  doubles,   \* double clicks acted on: <<the first click's load, the load then>>
  switches, remotes

vars == <<front, gen, down, over, tool, cd, td, resting, n, gcomp, gcam, held, tune, shown, filming, pending, writes, wn,
          escaped, field, last, doubles, switches, remotes, asks>>

Init ==
  /\ front = "A" /\ gen = 0 /\ down = {} /\ over = TRUE /\ tool = "camera"
  /\ cd = NoDrag /\ td = NoDrag /\ resting = FALSE /\ n = 0
  /\ gcomp = [i \in 1..MaxG |-> "none"] /\ gcam = [i \in 1..MaxG |-> "none"]
  /\ held = [k \in Keys |-> Idle] /\ tune = NoTune /\ shown = "none"
  /\ filming = [c \in Comps |-> "c1"] /\ pending = {} /\ writes = {} /\ wn = 0 /\ escaped = {}
  /\ field = NoField /\ last = NoClick /\ doubles = {} /\ switches = 0 /\ remotes = 0 /\ asks = {}

\* --- the state the hand's handlers change, as one record, so steps compose ---------------------------
S0 == [held |-> held, writes |-> writes, wn |-> wn, tune |-> tune, shown |-> shown, pending |-> pending,
       escaped |-> escaped, cd |-> cd, td |-> td, resting |-> resting, field |-> field, asks |-> asks]
Apply(S) ==
  /\ held' = S.held /\ writes' = S.writes /\ wn' = S.wn /\ tune' = S.tune /\ shown' = S.shown
  /\ pending' = S.pending /\ escaped' = S.escaped /\ cd' = S.cd /\ td' = S.td /\ resting' = S.resting /\ field' = S.field
  /\ asks' = S.asks

\* commit: the entry held under k written once (held-value commit)
WriteKey(S, k) ==
  IF S.held[k].st # "holding" THEN S
  ELSE [S EXCEPT !.held[k].st = "writing",
                 !.writes = @ \cup {[n |-> S.wn + 1, key |-> k, by |-> S.held[k].by, v |-> S.held[k].v,
                                     comp |-> S.held[k].comp, cam |-> S.held[k].cam, ab |-> S.held[k].ab]},
                 !.wn = @ + 1]
\* hold: any other value held is committed first; a key held again keeps its adapter (by) and takes the new move (and
\* the point it turns about)
Hold(S, k, id, comp, cam, ab) ==
  LET a == CHOOSE x \in Keys \ {k} : TRUE
      b == CHOOSE x \in Keys \ {k, a} : TRUE
      S1 == WriteKey(WriteKey(S, a), b)
      e == S1.held[k]
      ne == IF e.st = "holding" THEN [e EXCEPT !.v = id, !.ab = ab]
            ELSE [st |-> "holding", by |-> id, v |-> id, comp |-> comp, cam |-> cam, ab |-> ab]
  IN [S1 EXCEPT !.held[k] = ne, !.tune = [on |-> ne.comp, key |-> k], !.shown = ne.comp]
\* cancel: nothing written, the stage draws the document again
CancelKey(S, k) ==
  IF S.held[k].st # "holding" THEN S
  ELSE [S EXCEPT !.held[k] = Idle, !.tune = IF S.tune.key = k THEN NoTune ELSE @, !.shown = IF S.tune.key = k THEN "none" ELSE @]

\* the camera drag ends: written as drawn (cameraRelease), or let go (cameraCancel); Escape remembers it
EndCam(S, how) ==
  LET d == S.cd IN
  IF d.id = 0 THEN S
  ELSE IF how # "commit"
       THEN [CancelKey(S, "cam") EXCEPT !.cd = NoDrag, !.resting = FALSE, !.escaped = IF how = "esc" THEN @ \cup {d.id} ELSE @]
       ELSE LET S1 == [S EXCEPT !.cd = NoDrag, !.resting = FALSE] IN
            IF d.moved /\ d.rig /\ d.ab # Asking THEN WriteKey(S1, "cam")
            ELSE IF d.moved
                 THEN [S1 EXCEPT !.pending = @ \cup {[id |-> d.id, comp |-> d.comp, cam |-> IF d.rig THEN gcam[d.id] ELSE "none",
                                                      ab |-> d.ab]}]
            ELSE S1
\* the transform box's drag ends (transformRelease, transformCancel)
EndTr(S, how) ==
  LET d == S.td IN
  IF d.id = 0 THEN S
  ELSE IF how # "commit"
       THEN [CancelKey(S, "tr") EXCEPT !.td = NoDrag, !.escaped = IF how = "esc" THEN @ \cup {d.id} ELSE @]
       ELSE [WriteKey(S, "tr") EXCEPT !.td = NoDrag]
EndAll(S, how) == EndTr(EndCam(S, how), how)

\* the field let go (cancelTextEdit); finished (finishTextEdit): written to its own file, or let go when another is in
\* front (#1825); written again only while the document does not have its words yet
CancelField(S, how) ==
  IF ~S.field.open THEN S
  ELSE [CancelKey(S, "text") EXCEPT !.field = NoField, !.escaped = IF how = "esc" THEN @ \cup {S.field.id} ELSE @]
FinishField(S) ==
  LET f == S.field IN
  IF ~f.open THEN S
  ELSE IF f.comp # front THEN CancelField(S, "gone")
  ELSE LET S1 == [S EXCEPT !.field = NoField] IN
       IF f.typed /\ ~f.landed THEN WriteKey(Hold(S1, "text", f.id, f.comp, "none", 0), "text") ELSE S1

\* a camera gesture begins (begin): the field first (FieldFirst), the gesture on ends (OneOwner; a camera drag only,
\* EndBeforeBegin), then the new drag reads its rig, and a left drag (an orbit) asks the point under the press
BeginCam(S, kind) ==
  LET S1 == IF FieldFirst THEN FinishField(S) ELSE S
      S2 == IF OneOwner THEN EndAll(S1, "commit") ELSE IF EndBeforeBegin THEN EndCam(S1, "commit") ELSE S1
  IN [S2 EXCEPT !.cd = [id |-> n + 1, kind |-> kind, comp |-> front, rig |-> FALSE, moved |-> kind = "wheel",
                        ab |-> IF kind = "left" THEN Asking ELSE 0],
                !.resting = (kind = "wheel"),
                !.asks = IF kind = "left" THEN @ \cup {[id |-> n + 1, gen |-> gen]} ELSE @]
NewGesture == /\ n < MaxG /\ n' = n + 1 /\ gcomp' = [gcomp EXCEPT ![n + 1] = front]

\* a left press on the frame (grant): the field finishes, the wheel's dolly is written, then the tool takes it
Grant(S) == LET S1 == FinishField(S) IN IF S1.resting THEN EndCam(S1, "commit") ELSE S1

\* --- the hand ------------------------------------------------------------------------------------------

PressLeft ==
  /\ "L" \notin down /\ over
  /\ down' = down \cup {"L"}
  /\ NewGesture
  /\ LET S1 == Grant(S0) IN
     IF tool = "camera"
     THEN Apply(BeginCam(S1, "left"))
     ELSE \* the transform box takes it (a press on the picked element)
          LET S2 == IF OneOwner THEN EndAll(S1, "commit") ELSE S1
          IN Apply([S2 EXCEPT !.td = [id |-> n + 1, kind |-> "tr", comp |-> front, rig |-> TRUE, moved |-> FALSE]])
  /\ UNCHANGED <<front, gen, over, tool, gcam, filming, last, doubles, switches, remotes>>

PressMiddle == /\ "M" \notin down /\ down' = down \cup {"M"} /\ UNCHANGED <<front, gen, over, tool, cd, td, resting, n, gcomp, gcam, held, tune, shown, filming, pending, writes, wn, escaped, field, last, doubles, switches, remotes, asks>>

\* the middle button's first move over the frame with Alt and a camera tool: a pan begins
MiddleBegins ==
  /\ "M" \in down /\ over /\ tool = "camera" /\ cd.id = 0
  /\ NewGesture
  /\ Apply(BeginCam(S0, "middle"))
  /\ UNCHANGED <<front, gen, down, over, tool, gcam, filming, last, doubles, switches, remotes>>

\* Alt + wheel over the frame with a camera tool: a dolly begins (not over another drag), or goes on while it rests
Wheel ==
  /\ over /\ tool = "camera"
  /\ IF ~resting
     THEN /\ cd.id = 0 /\ NewGesture /\ Apply(BeginCam(S0, "wheel"))
          /\ UNCHANGED gcam
     ELSE /\ Apply(IF cd.rig THEN Hold([S0 EXCEPT !.cd.moved = TRUE], "cam", cd.id, cd.comp, gcam[cd.id], cd.ab) ELSE S0)
          /\ UNCHANGED <<n, gcomp, gcam>>
  /\ UNCHANGED <<front, gen, down, over, tool, filming, last, doubles, switches, remotes>>

MoveLeft ==
  /\ "L" \in down
  /\ \/ /\ cd.kind = "left"
        \* an orbit is drawn once its rig and its point are both in
        /\ Apply(IF cd.rig /\ cd.ab # Asking THEN Hold([S0 EXCEPT !.cd.moved = TRUE], "cam", cd.id, cd.comp, gcam[cd.id], cd.ab)
                 ELSE [S0 EXCEPT !.cd.moved = TRUE])
     \/ /\ cd.kind # "left" /\ td.id # 0
        /\ Apply(Hold([S0 EXCEPT !.td.moved = TRUE], "tr", td.id, td.comp, "none", 0))
  /\ UNCHANGED <<front, gen, down, over, tool, n, gcomp, gcam, filming, last, doubles, switches, remotes>>

MoveMiddle ==
  /\ "M" \in down /\ over /\ cd.kind = "middle"
  /\ Apply(IF cd.rig THEN Hold([S0 EXCEPT !.cd.moved = TRUE], "cam", cd.id, cd.comp, gcam[cd.id], cd.ab) ELSE [S0 EXCEPT !.cd.moved = TRUE])
  /\ UNCHANGED <<front, gen, down, over, tool, n, gcomp, gcam, filming, last, doubles, switches, remotes>>

ReleaseLeft ==
  /\ "L" \in down /\ down' = down \ {"L"}
  /\ Apply(IF cd.kind = "left" THEN EndCam(S0, "commit") ELSE EndTr(S0, "commit"))
  /\ UNCHANGED <<front, gen, over, tool, n, gcomp, gcam, filming, last, doubles, switches, remotes>>

\* the middle button let go: heard only over the frame (nsh's onMouseUp)
ReleaseMiddle ==
  /\ "M" \in down /\ down' = down \ {"M"}
  /\ Apply(IF over /\ cd.kind = "middle" THEN EndCam(S0, "commit") ELSE S0)
  /\ UNCHANGED <<front, gen, over, tool, n, gcomp, gcam, filming, last, doubles, switches, remotes>>

\* the pointer leaves the frame or comes back; back over it with the middle button up, a pan left on ends
Leave ==
  /\ over' = ~over
  /\ Apply(IF over /\ EndOnLeave /\ cd.kind = "middle" THEN EndCam(S0, "commit")
           ELSE IF ~over /\ "M" \notin down /\ cd.kind = "middle" THEN EndCam(S0, "commit")
           ELSE S0)
  /\ UNCHANGED <<front, gen, down, tool, n, gcomp, gcam, filming, last, doubles, switches, remotes>>

WheelRests ==
  /\ resting
  /\ Apply(EndCam(S0, "commit"))
  /\ UNCHANGED <<front, gen, down, over, tool, n, gcomp, gcam, filming, last, doubles, switches, remotes>>

\* the responder taken away: the left button's gesture let go, nothing written
Terminate ==
  /\ "L" \in down /\ down' = down \ {"L"}
  /\ Apply(IF cd.kind = "left" THEN EndCam(S0, "term") ELSE EndTr(S0, "term"))
  /\ UNCHANGED <<front, gen, over, tool, n, gcomp, gcam, filming, last, doubles, switches, remotes>>

\* Escape: in the field, the field's own; otherwise the gesture on is cancelled (EscCancels) or, in the code before,
\* only the pick goes while the gesture goes on
Escape ==
  /\ IF field.open
     THEN Apply(CancelField(S0, "esc"))
     ELSE /\ cd.id # 0 \/ td.id # 0
          /\ IF EscCancels THEN Apply(EndAll(S0, "esc"))
             ELSE Apply([S0 EXCEPT !.escaped = @ \cup ({cd.id, td.id} \ {0})])
  /\ UNCHANGED <<front, gen, down, over, tool, n, gcomp, gcam, filming, last, doubles, switches, remotes>>

ToolSwitch == /\ tool' = (IF tool = "camera" THEN "select" ELSE "camera") /\ UNCHANGED <<front, gen, down, over, cd, td, resting, n, gcomp, gcam, held, tune, shown, filming, pending, writes, wn, escaped, field, last, doubles, switches, remotes, asks>>

\* a click (pressed and let go with the select tool): a second near the first is a double click, acted on once the
\* first's pick is back; on a text it opens the field there (editTextAt)
Click ==
  /\ tool = "select" /\ over /\ "L" \notin down
  /\ LET S1 == Grant(S0)
         S2 == IF OneOwner THEN EndAll(S1, "commit") ELSE S1
         twice == last.on /\ (~OwnPick \/ last.gen = gen)
     IN
     IF twice
     THEN /\ doubles' = doubles \cup {<<last.gen, gen>>}
          /\ last' = NoClick
          /\ IF last.answered /\ n < MaxG
             THEN /\ n' = n + 1 /\ gcomp' = [gcomp EXCEPT ![n + 1] = front]
                  /\ Apply([S2 EXCEPT !.field = [id |-> n + 1, open |-> TRUE, comp |-> front, typed |-> FALSE, landed |-> FALSE]])
             ELSE /\ Apply(S2) /\ UNCHANGED <<n, gcomp>>
     ELSE /\ last' = [gen |-> gen, on |-> TRUE, answered |-> FALSE]
          /\ Apply(S2) /\ UNCHANGED <<doubles, n, gcomp>>
  /\ UNCHANGED <<front, gen, down, over, tool, gcam, filming, switches, remotes>>

\* typing in the field over its own composition: held on the stage
Type ==
  /\ field.open /\ front = field.comp
  /\ Apply([Hold(S0, "text", field.id, field.comp, "none", 0) EXCEPT !.field.typed = TRUE])
  /\ UNCHANGED <<front, gen, down, over, tool, n, gcomp, gcam, filming, last, doubles, switches, remotes>>

\* the field loses focus (a press elsewhere, or hidden by a switch): finishTextEdit
Blur ==
  /\ field.open
  /\ Apply(FinishField(S0))
  /\ UNCHANGED <<front, gen, down, over, tool, n, gcomp, gcam, filming, last, doubles, switches, remotes>>

\* another composition to the front: the stage loads it, carrying the tune (TuneByLoad: only its own)
FrontSwitch ==
  /\ switches < MaxSwitch /\ switches' = switches + 1
  /\ LET S1 == IF EndOnFront THEN EndAll(FinishField(S0), "commit") ELSE S0
         to == Other(front)
     IN Apply([S1 EXCEPT !.shown = IF S1.tune.on # "none" /\ (~TuneByLoad \/ S1.tune.on = to) THEN S1.tune.on ELSE "none"])
  /\ front' = Other(front) /\ gen' = gen + 1
  /\ UNCHANGED <<down, over, tool, n, gcomp, gcam, filming, last, doubles, remotes>>

\* --- the rest of the Studio and the outside --------------------------------------------------------------

\* camera_rig answers the drag on now: it names the camera filming then; drawn if moved
RigCame ==
  /\ cd.id # 0 /\ ~cd.rig
  /\ gcam' = [gcam EXCEPT ![cd.id] = filming[cd.comp]]
  /\ Apply(IF cd.moved /\ cd.ab # Asking THEN Hold([S0 EXCEPT !.cd.rig = TRUE], "cam", cd.id, cd.comp, filming[cd.comp], cd.ab)
           ELSE [S0 EXCEPT !.cd.rig = TRUE])
  /\ UNCHANGED <<front, gen, down, over, tool, n, gcomp, filming, last, doubles, switches, remotes>>

\* the rig of a drag let go before it came: read now, then the write goes
PendingRig ==
  \E p \in pending :
    /\ p.cam = "none"
    /\ gcam' = [gcam EXCEPT ![p.id] = filming[p.comp]]
    /\ pending' = (pending \ {p}) \cup {[p EXCEPT !.cam = filming[p.comp]]}
    /\ UNCHANGED <<front, gen, down, over, tool, cd, td, resting, n, gcomp, held, tune, shown, filming, writes, wn, escaped, field, last, doubles, switches, remotes, asks>>

\* that write lands: move_camera names the camera read (NamedCamera), or moves whichever films now
PendingWrites ==
  \E p \in pending :
    /\ p.cam # "none" /\ p.ab # Asking
    /\ pending' = pending \ {p}
    /\ writes' = writes \cup {[n |-> wn + 1, key |-> "cam", by |-> p.id, v |-> p.id, comp |-> p.comp,
                               cam |-> IF NamedCamera THEN p.cam ELSE filming[p.comp], ab |-> p.ab]}
    /\ wn' = wn + 1
    /\ UNCHANGED <<front, gen, down, over, tool, cd, td, resting, n, gcomp, gcam, held, tune, shown, filming, escaped, field, last, doubles, switches, remotes, asks>>

\* the stage answers a point asked (preview-stage.ts pointAt), late or out of order: for a load no longer on it says
\* nothing (the camera's own point). The asking drag takes it (OwnAbout), drawn if it moved and has its rig, and a drag
\* let go waiting for it writes with it; in the code before, whatever drag is on and still asking took it
PointCame ==
  \E a \in asks :
    LET p == IF a.gen = gen THEN a.id ELSE 0
        to == IF OwnAbout THEN cd.id = a.id ELSE cd.id # 0
        S1 == [S0 EXCEPT !.asks = @ \ {a},
                         !.pending = {IF q.id = a.id /\ q.ab = Asking THEN [q EXCEPT !.ab = p] ELSE q : q \in @}]
        S2 == IF to /\ cd.ab = Asking THEN [S1 EXCEPT !.cd.ab = p] ELSE S1
    IN /\ Apply(IF to /\ cd.ab = Asking /\ cd.moved /\ cd.rig THEN Hold(S2, "cam", cd.id, cd.comp, gcam[cd.id], p) ELSE S2)
       /\ UNCHANGED <<front, gen, down, over, tool, n, gcomp, gcam, filming, last, doubles, switches, remotes>>

\* the stage's pick for the first click comes; one for a load no longer on is dropped (OwnPick)
PickCame ==
  /\ last.on /\ ~last.answered
  /\ last' = IF ~OwnPick \/ last.gen = gen THEN [last EXCEPT !.answered = TRUE] ELSE NoClick
  /\ UNCHANGED <<front, gen, down, over, tool, cd, td, resting, n, gcomp, gcam, held, tune, shown, filming, pending, writes, wn, escaped, field, doubles, switches, remotes, asks>>

\* a write came back and the stage loaded it: idle, and the stage draws the document
Settled ==
  \E k \in Keys :
    /\ held[k].st = "writing"
    /\ held' = [held EXCEPT ![k] = Idle]
    /\ tune' = IF tune.key = k THEN NoTune ELSE tune
    /\ shown' = IF tune.key = k THEN "none" ELSE shown
    /\ field' = IF k = "text" /\ field.open /\ field.id = held[k].by THEN [field EXCEPT !.landed = TRUE] ELSE field
    /\ UNCHANGED <<front, gen, down, over, tool, cd, td, resting, n, gcomp, gcam, filming, pending, writes, wn, escaped, last, doubles, switches, remotes, asks>>

\* an outside write (undo, an agent, an MCP client) moves a cut, so another camera films at the playhead; the stage
\* reloads when it is the composition in front
Remote ==
  /\ remotes < MaxRemote /\ remotes' = remotes + 1
  /\ \E c \in Comps :
       /\ filming' = [filming EXCEPT ![c] = OtherCam(@)]
       /\ gen' = IF c = front THEN gen + 1 ELSE gen
  /\ UNCHANGED <<front, down, over, tool, cd, td, resting, n, gcomp, gcam, held, tune, shown, pending, writes, wn, escaped, field, last, doubles, switches, asks>>

Next ==
  \/ PressLeft \/ PressMiddle \/ MiddleBegins \/ Wheel \/ MoveLeft \/ MoveMiddle \/ ReleaseLeft \/ ReleaseMiddle
  \/ Leave \/ WheelRests \/ Terminate \/ Escape \/ ToolSwitch \/ Click \/ Type \/ Blur \/ FrontSwitch
  \/ RigCame \/ PendingRig \/ PendingWrites \/ PointCame \/ PickCame \/ Settled \/ Remote

Spec == Init /\ [][Next]_vars

\* --- the promises ---------------------------------------------------------------------------------------

NothingLeftHeld ==
  (down = {} /\ ~resting) => (cd.id = 0 /\ td.id = 0 /\ held["cam"].st # "holding" /\ held["tr"].st # "holding")
HeldIsGesture ==
  /\ held["cam"].st = "holding" => cd.id = held["cam"].by
  /\ held["tr"].st = "holding" => td.id = held["tr"].by
OneWritePerGesture == \A w1, w2 \in writes : w1.v = w2.v => w1 = w2
WriteIsOwn == \A w \in writes : w.by = w.v /\ w.comp = gcomp[w.v] /\ (w.key = "cam" => w.cam = gcam[w.v])
DrawnOnFront == shown \in {"none", front}
EscapedNeverWritten == \A w \in writes : w.v \notin escaped
FieldEndsFirst == (field.open /\ field.typed) => (held["text"].st = "holding" /\ held["text"].by = field.id)
NoStaleDouble == \A d \in doubles : d[1] = d[2]
AboutIsOwn ==
  /\ \A w \in writes : w.ab \in {0, w.v}
  /\ held["cam"].st = "holding" => held["cam"].ab \in {0, held["cam"].by}
=============================================================================
