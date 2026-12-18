----------------------------- MODULE LayerDepth -----------------------------
\* Layer mode: core/layer-depth.ts, ops/registry/tsx-read.ts and studio/features/tsx-transform-3d.ts.
\* Switch writes: studio/features/timeline-depth.tsx and studio/features/tsx-nodes.tsx.
\* Virtual lens: engine/format/src/format.rs. Numeric projection and picking use engine/format/src/boxes.rs tests.
EXTENDS TLC
CONSTANTS DropKeys, ChangeLegacy
VARIABLES doc, previous, future, camera, saved, reopened
vars == <<doc, previous, future, camera, saved, reopened>>
Modes == {"legacy", "fixed", "on", "off"}
Cameras == {"absent", "live", "gap"}
Initial == [mode |-> "legacy", keys |-> TRUE, link |-> TRUE, pivot |-> TRUE]
Empty == [Initial EXCEPT !.mode = "none"]
Init == /\ doc \in {Initial, [Initial EXCEPT !.mode = "fixed"]}
        /\ previous = Empty /\ future = Empty
        /\ camera = "live" /\ saved = doc /\ reopened = FALSE

\* The bounded history keeps one edit. The TS test exercises longer traces.
Edit == /\ doc.mode = "on"
        /\ \E field \in {"keys", "pivot", "link"}: doc' = [doc EXCEPT ![field] = ~@]
        /\ previous' = doc /\ future' = Empty /\ reopened' = FALSE
        /\ UNCHANGED <<camera, saved>>
Switch == /\ doc' = [doc EXCEPT !.mode = IF @ = "on" THEN "off" ELSE "on",
                                 !.keys = IF DropKeys THEN FALSE ELSE @]
          /\ previous' = doc /\ future' = Empty /\ reopened' = FALSE
          /\ UNCHANGED <<camera, saved>>
Undo == /\ previous # Empty /\ doc' = previous /\ future' = doc
        /\ previous' = Empty /\ reopened' = FALSE /\ UNCHANGED <<camera, saved>>
Redo == /\ future # Empty /\ doc' = future /\ previous' = doc
        /\ future' = Empty /\ reopened' = FALSE /\ UNCHANGED <<camera, saved>>
Seek == /\ camera' \in Cameras /\ UNCHANGED <<doc, previous, future, saved, reopened>>
Save == /\ saved' = doc /\ UNCHANGED <<doc, previous, future, camera, reopened>>
Reopen == /\ doc' = saved /\ reopened' = TRUE /\ previous' = Empty
          /\ future' = Empty /\ UNCHANGED <<saved, camera>>
Next == Edit \/ Switch \/ Undo \/ Redo \/ Seek \/ Save \/ Reopen
Spec == Init /\ [][Next]_vars
Projection == IF doc.mode \in {"fixed", "off"} THEN "flat"
              ELSE IF camera = "live" THEN "lens"
              ELSE IF ChangeLegacy \/ doc.mode = "on" THEN "default" ELSE "flat"
Values(d) == <<d.keys, d.link, d.pivot>>
Preserved == /\ doc.mode \in Modes
             /\ \A other \in {previous, future}:
                 (other # Empty /\ doc.mode # other.mode) => Values(doc) = Values(other)
Compatible == (doc.mode = "legacy" /\ camera # "live") => Projection = "flat"
Screen == doc.mode \in {"fixed", "off"} => Projection = "flat"
Depth == doc.mode = "on" => Projection = (IF camera = "live" THEN "lens" ELSE "default")
Restored == reopened => doc = saved
=============================================================================
