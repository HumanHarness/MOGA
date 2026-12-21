--------------------------- MODULE PageTextures ---------------------------
EXTENDS Naturals, FiniteSets
\* engine/src/outside/cache.rs Cached::end_frame, engine/src/bin/moga-gpu.rs pages.

\* A bake asks once. A preview asks each page twice around a browser pump.
\* Each target stands for a texture with one unchanged frame name this round.
CONSTANT Release
Targets == {1, 2, 3}
VARIABLES phase, pages, todo, holds, reads
vars == <<phase, pages, todo, holds, reads>>

Init == /\ phase = "idle" /\ pages = {} /\ todo = {}
        /\ holds = {} /\ reads = 0

Start == /\ phase = "idle"
         /\ pages' \in (SUBSET Targets) \ {{}}
         /\ phase' \in {"bake", "preview"}
         /\ todo' = pages' /\ reads' = 0
         /\ UNCHANGED holds

\* Either a disk hit or a fresh draw fills a target. A second ask can reuse it.
Ask == \E t \in todo :
         /\ todo' = todo \ {t}
         /\ reads' = IF t \in holds THEN reads ELSE reads + 1
         /\ holds' = holds \cup {t}
         /\ UNCHANGED <<phase, pages>>

Pump == /\ phase = "preview" /\ todo = {}
        /\ phase' = "again" /\ todo' = pages
        /\ holds' = IF Release = "early" THEN {} ELSE holds
        /\ UNCHANGED <<pages, reads>>

\* Copies handed to the disk writer own their pixels independently.
EndFrame == /\ phase \in {"bake", "again"} /\ todo = {}
            /\ phase' = "idle" /\ pages' = {}
            /\ holds' = IF Release = "never" THEN holds ELSE {}
            /\ UNCHANGED <<todo, reads>>

Next == Start \/ Ask \/ Pump \/ EndFrame
Spec == Init /\ [][Next]_vars
Released == holds \subseteq pages
OncePerTarget == phase # "idle" => reads <= Cardinality(pages)
============================================================================
