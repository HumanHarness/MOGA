----------------------------- MODULE LayerDepth -----------------------------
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
        /\ camera \in Cameras /\ saved = doc /\ reopened = FALSE

\* The bounded history keeps the last switch. The TS test exercises longer traces.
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
Next == Switch \/ Undo \/ Redo \/ Seek \/ Save \/ Reopen
Spec == Init /\ [][Next]_vars
Projection == IF doc.mode \in {"fixed", "off"} THEN "flat"
              ELSE IF camera = "live" THEN "lens"
              ELSE IF ChangeLegacy \/ doc.mode = "on" THEN "default" ELSE "flat"
Preserved == doc.keys /\ doc.link /\ doc.pivot /\ doc.mode \in Modes
Compatible == (doc.mode = "legacy" /\ camera # "live") => Projection = "flat"
Screen == doc.mode \in {"fixed", "off"} => Projection = "flat"
Depth == doc.mode = "on" => Projection = (IF camera = "live" THEN "lens" ELSE "default")
Restored == reopened => doc = saved
=============================================================================
