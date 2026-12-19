---- MODULE CameraFocus ----
\* A Camera's focus target (issue 2001): core/camera-focus.ts plans a switch, ops/registry/tsx-camera-focus.ts
\* writes it as one change (move_camera { focus }), studio/features/camera-focus.tsx picks from what it last read.
\* Each guard below is a constant; each negative config turns one off and must break its invariant.
EXTENDS Naturals
CONSTANTS Atomic, Park, WholeUndo, Validate, RefuseDangling, NoCycle, ById
VARIABLES doc, prior, view, selected, isolated
vars == <<doc, prior, view, selected, isolated>>
Cams == {"a", "b"}
Subjects == {"s1", "s2"}
Dists == {"lens", "num", "keys"}
\* b films the frame shown; a is picked in the Studio. Editing a must leave b as it was.
Active == "b"
Init == /\ doc = [on |-> [c \in Cams |-> "none"],
                 dist |-> [c \in Cams |-> IF c = "a" THEN "keys" ELSE "num"],
                 parked |-> [c \in Cams |-> "none"],
                 keyed |-> [c \in Cams |-> c = "a"],
                 subjects |-> Subjects]
        /\ prior = doc /\ view = doc /\ selected = "a" /\ isolated = TRUE
\* The camera an edit names: the picked one by id (camera_rig and move_camera { camera }), else the one filming.
Id == IF ById THEN selected ELSE Active
Same(d, c) == d.on[c] = doc.on[c] /\ d.dist[c] = doc.dist[c] /\ d.parked[c] = doc.parked[c]
Write(d) == /\ doc' = d /\ prior' = doc /\ UNCHANGED <<view, selected>>
            /\ isolated' = \A c \in Cams \ {selected} : Same(d, c)
Refuse == UNCHANGED vars
\* Follow a layer or another camera picked from the Studio's last read (view), which may be stale.
Follow == \E s \in (view.subjects \cup Cams) \ {Id} :
  LET exists == s \in doc.subjects \cup Cams
      loops == s \in Cams /\ doc.on[s] = Id
      d == doc.dist[Id]
  IN IF (Validate /\ ~exists) \/ (NoCycle /\ loops) THEN Refuse
     ELSE Write([doc EXCEPT !.on[Id] = s,
                            \* not atomic: focusOn written first, the distance taken off by a later write
                            !.dist[Id] = IF Atomic THEN "lens" ELSE d,
                            !.parked[Id] = IF Park /\ d # "lens" THEN d ELSE IF Park THEN @ ELSE "none"])
\* Stop following: what was parked comes back as written, else the distance resolved now is written as a number.
Clear == /\ doc.on[Id] # "none"
         /\ Write([doc EXCEPT !.on[Id] = "none",
                              !.dist[Id] = IF doc.parked[Id] # "none" THEN doc.parked[Id] ELSE "num",
                              !.parked[Id] = "none"])
\* A number: keyed at the moment where the distance has keys (parked ones come back first).
Number == LET base == IF doc.on[Id] # "none" THEN doc.parked[Id] ELSE doc.dist[Id]
          IN Write([doc EXCEPT !.on[Id] = "none", !.dist[Id] = IF base = "keys" THEN "keys" ELSE "num", !.parked[Id] = "none"])
\* The person keys the distance by hand (only a camera at a distance has one to key).
Key == /\ doc.on[selected] = "none"
       /\ Write([doc EXCEPT !.dist[selected] = "keys", !.keyed[selected] = TRUE])
\* delete_elements: refused while a camera follows the layer, since the file would not compile.
Delete == \E s \in doc.subjects :
  IF RefuseDangling /\ \E c \in Cams : doc.on[c] = s THEN Refuse
  ELSE Write([doc EXCEPT !.subjects = @ \ {s}])
\* Undo then redo exchange the two revisions. A partial undo puts back the attributes and not the parked comment.
Undo == /\ doc' = IF WholeUndo THEN prior ELSE [doc EXCEPT !.on = prior.on]
        /\ prior' = doc /\ UNCHANGED <<view, selected, isolated>>
Reread == view' = doc /\ UNCHANGED <<doc, prior, selected, isolated>>
Select == selected' \in Cams /\ UNCHANGED <<doc, prior, view, isolated>>
Next == Follow \/ Clear \/ Number \/ Key \/ Delete \/ Undo \/ Reread \/ Select
Spec == Init /\ [][Next]_vars
\* focusOn and focusDistance are never written together (camera-focus-conflict): the file compiles at every step.
Exclusive == \A c \in Cams : doc.on[c] # "none" => doc.dist[c] = "lens"
\* A distance once keyed is never lost: it is written, or parked while a layer is followed.
NoKeyLoss == \A c \in Cams : doc.keyed[c] => doc.dist[c] = "keys" \/ doc.parked[c] = "keys"
\* A camera follows a layer that exists (unknown-ref) ...
NoDangling == \A c \in Cams : doc.on[c] \in doc.subjects \cup Cams \cup {"none"}
\* ... and never one that follows it back (measure-cycle).
NoLoop == ~(doc.on["a"] = "b" /\ doc.on["b"] = "a")
\* An edit changes only the camera picked, never the one filming.
OnlySelected == isolated
====
