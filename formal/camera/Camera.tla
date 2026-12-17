---- MODULE Camera ----
EXTENDS Naturals
CONSTANTS ById, Atomic
VARIABLES doc, prior, selected, frame, active, isolated
vars == <<doc, prior, selected, frame, active, isolated>>
Cams == {"a","b"}
Frames == 0..2
Modes == {"manual", "path", "target"}
\* engine/format/src/format/cameras.rs and format.rs::filming.
\* a covers all three frames. b starts at 1, ending at 2 or 3.
Visible(d,t) == {c \in Cams : c \notin d.hidden /\ (c="a" \/ (t>=1 /\ t<d.endB))}
Film(d,t) == IF d.top \in Visible(d,t) THEN d.top
             ELSE IF Visible(d,t)={} THEN "gap" ELSE CHOOSE c \in Visible(d,t): TRUE
Init == /\ doc = [mode |-> [c \in Cams |-> "manual"], hidden |-> {}, top |-> "b", endB |-> 2]
        /\ prior = doc /\ selected = "a" /\ frame = 1 /\ active = "b" /\ isolated = TRUE
\* studio/features/timeline-depth.tsx (pickClip and cut buttons).
Select == /\ selected' \in Cams /\ UNCHANGED <<doc,prior,frame,active,isolated>>
Seek == /\ frame' \in Frames /\ active'=Film(doc,frame')
        /\ UNCHANGED <<doc,prior,selected,isolated>>
\* ops/registry/tsx-edit-elements.ts and studio/features/camera-values.tsx
\* The second config exercises writing to the filming camera by mistake.
Write(d) == /\ doc'=d /\ prior'=doc /\ active'=Film(d,frame)
            /\ UNCHANGED <<frame,selected>>
            /\ isolated' = (\A c \in Cams \ {selected}: d.mode[c]=doc.mode[c])
Aim == LET id == IF ById \/ active="gap" THEN selected ELSE active IN
       \E m \in Modes : Write([doc EXCEPT !.mode[id] =
           IF ~Atomic /\ @="target" /\ m="path" THEN "both" ELSE m])
Hide == Write([doc EXCEPT !.hidden = IF selected \in @ THEN @ \ {selected} ELSE @ \cup {selected}])
Order == Write([doc EXCEPT !.top=selected])
Trim == \E stop \in {2,3}: Write([doc EXCEPT !.endB=stop])
\* Swap one saved revision, modelling undo followed by redo.
Restore == /\ doc'=prior /\ prior'=doc /\ active'=Film(prior,frame)
           /\ UNCHANGED <<frame,selected,isolated>>
Next == Select \/ Seek \/ Aim \/ Hide \/ Trim \/ Order \/ Restore
Spec == Init /\ [][Next]_vars
OnlySelected == isolated
Exclusive == \A c \in Cams: doc.mode[c] \in Modes
\* Independent of Film: no gap over a live camera and the top live layer wins.
CorrectCut == IF Visible(doc,frame)={} THEN active="gap"
              ELSE active \in Visible(doc,frame) /\ (doc.top \in Visible(doc,frame) => active=doc.top)
====
