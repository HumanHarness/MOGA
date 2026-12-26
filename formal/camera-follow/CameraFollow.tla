---- MODULE CameraFollow ----
\* A Camera that follows a layer through a spring (issue 627): core/camera-follow.ts plans a switch,
\* ops/registry/tsx-camera-follow.ts writes it as one change (move_camera { follow }), the Studio picks from what it
\* last read, and the engine (engine/format/src/format/follow.rs) draws the eye at any frame from the frame alone.
\* Each guard below is a constant; each negative config turns one off and must break its invariant.
EXTENDS Naturals
CONSTANTS Atomic, Park, WholeUndo, Validate, Checked, NoCycle, RefuseConflict, ById, Stateless
VARIABLES doc, prior, view, selected, isolated, last, shown
vars == <<doc, prior, view, selected, isolated, last, shown>>
Cams == {"a", "b"}
\* s1 moves on its own; deep is placed by its depth from the cameras (depthOf), so following it goes round
Subjects == {"s1", "deep"}
\* how a camera's place (x, y, z or position) is written: not at all, a number, keys, or an offset written while following
Places == {"none", "num", "keys", "offset"}
\* b films the frame shown; a is picked in the Studio. Editing a must leave b as it was.
Active == "b"
Frames == 0..3
\* the followed layer's place at each frame, and the spring as a first order filter from rest at frame 0 (the shape of
\* the engine's closed form: the eye at f depends on the layer up to f and nothing else)
G == <<4, 0, 8, 8>>
RECURSIVE Play(_)
Play(f) == IF f = 0 THEN G[1] ELSE (Play(f - 1) + G[f + 1]) \div 2
Init == /\ doc = [on |-> [c \in Cams |-> "none"],
                 place |-> [c \in Cams |-> IF c = "a" THEN "keys" ELSE "num"],
                 parked |-> [c \in Cams |-> "none"],
                 parent |-> [c \in Cams |-> FALSE],
                 keyed |-> [c \in Cams |-> c = "a"],
                 subjects |-> Subjects]
        /\ prior = doc /\ view = doc /\ selected = "a" /\ isolated = TRUE
        /\ last = 0 /\ shown = Play(0)
\* The camera an edit names: the picked one by id (move_camera { camera }), else the one filming.
Id == IF ById THEN selected ELSE Active
Same(d, c) == d.on[c] = doc.on[c] /\ d.place[c] = doc.place[c] /\ d.parked[c] = doc.parked[c] /\ d.parent[c] = doc.parent[c]
Write(d) == /\ doc' = d /\ prior' = doc /\ UNCHANGED <<view, selected, last, shown>>
            /\ isolated' = \A c \in Cams \ {selected} : Same(d, c)
Refuse == UNCHANGED vars
\* Follow a layer picked from the Studio's last read (view), which may be stale.
Follow == \E s \in view.subjects :
  LET p == doc.place[Id]
      starting == doc.on[Id] = "none"
  IN IF (Validate /\ s \notin doc.subjects) \/ (NoCycle /\ s = "deep") \/ (RefuseConflict /\ doc.parent[Id])
     THEN Refuse
     ELSE Write([doc EXCEPT !.on[Id] = s,
                            \* not atomic: follow written first, the place taken off by a later write, so the
                            \* place the camera had is read as an offset from the layer
                            !.place[Id] = IF ~starting THEN @ ELSE IF Atomic THEN "none" ELSE p,
                            !.parked[Id] = IF ~starting THEN @ ELSE IF Park /\ p # "none" THEN p ELSE "none"])
\* An offset given while following (or a camera tool moving it): written as an offset.
Offset == /\ doc.on[Id] # "none"
          /\ Write([doc EXCEPT !.place[Id] = "offset"])
\* Stop following: what was parked comes back as written, else where it stands now is written as a number.
Stop == /\ doc.on[Id] # "none"
        /\ Write([doc EXCEPT !.on[Id] = "none",
                             !.place[Id] = IF doc.parked[Id] # "none" THEN doc.parked[Id] ELSE "num",
                             !.parked[Id] = "none"])
\* The person keys the place by hand (only a camera that follows nothing has a place of its own to key).
Key == /\ doc.on[selected] = "none"
       /\ Write([doc EXCEPT !.place[selected] = "keys", !.keyed[selected] = TRUE])
\* edit_elements / delete_elements are compiled before they are written (tsx-run.ts checked): a parent on a camera
\* that follows, or deleting the layer followed, is refused.
SetParent == /\ ~doc.parent[selected]
             /\ IF Checked /\ doc.on[selected] # "none" THEN Refuse ELSE Write([doc EXCEPT !.parent[selected] = TRUE])
Delete == \E s \in doc.subjects :
  IF Checked /\ \E c \in Cams : doc.on[c] = s THEN Refuse
  ELSE Write([doc EXCEPT !.subjects = @ \ {s}])
\* Undo then redo exchange the two revisions. A partial undo puts back the attributes and not the parked comment.
Undo == /\ doc' = IF WholeUndo THEN prior ELSE [prior EXCEPT !.parked = doc.parked]
        /\ prior' = doc /\ UNCHANGED <<view, selected, isolated, last, shown>>
Reread == view' = doc /\ UNCHANGED <<doc, prior, selected, isolated, last, shown>>
Select == selected' \in Cams /\ UNCHANGED <<doc, prior, view, isolated, last, shown>>
\* Draw a frame, playing (the next one) or scrubbed (any): stateless, it is the frame's own value; integrated from
\* the frame drawn before, a scrub draws what playing would not.
Draw == \E f \in Frames :
  /\ shown' = IF Stateless \/ f = 0 THEN Play(f) ELSE (shown + G[f + 1]) \div 2
  /\ last' = f
  /\ UNCHANGED <<doc, prior, view, selected, isolated>>
Next == Follow \/ Offset \/ Stop \/ Key \/ SetParent \/ Delete \/ Undo \/ Reread \/ Select \/ Draw
Spec == Init /\ [][Next]_vars
\* While a camera follows, its place is an offset written for that, never the absolute place it had.
OffsetMeant == \A c \in Cams : doc.on[c] # "none" => doc.place[c] \in {"none", "offset"}
\* A place once keyed (a baked path too) is never lost: it is written, or parked while a layer is followed.
NoPlaceLoss == \A c \in Cams : doc.keyed[c] => doc.place[c] = "keys" \/ doc.parked[c] = "keys"
\* A camera follows a layer that exists (unknown-ref) ...
NoDangling == \A c \in Cams : doc.on[c] \in doc.subjects \cup {"none"}
\* ... never one placed by the cameras' depth (measure-cycle) ...
NoLoop == \A c \in Cams : doc.on[c] # "deep"
\* ... and never while carried by a parent (camera-follow-conflict): the file compiles at every step.
NoConflict == \A c \in Cams : ~(doc.on[c] # "none" /\ doc.parent[c])
\* An edit changes only the camera picked, never the one filming.
OnlySelected == isolated
\* Scrubbing to a frame shows what playing to it shows.
ScrubIsPlay == shown = Play(last)
====
