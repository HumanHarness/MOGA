--------------------------- MODULE MarketStage ---------------------------
EXTENDS Naturals
CONSTANT Guard
VARIABLES gen, phase, draw, timer, stale
vars == <<gen, phase, draw, timer, stale>>
Init == /\ gen = 1 /\ phase = "loading" /\ draw = 0
        /\ timer = FALSE /\ stale = FALSE
Loaded == /\ phase = "loading" /\ phase' = "ready" /\ timer' = TRUE
          /\ draw' = IF draw = 0 THEN gen ELSE draw
          /\ UNCHANGED <<gen, stale>>
Theme == /\ phase \in {"ready", "loading"} /\ gen < 3
         /\ gen' = gen + 1 /\ phase' = "loading" /\ timer' = FALSE
         /\ UNCHANGED <<draw, stale>>
Shown == /\ draw # 0 /\ draw' = 0
         /\ UNCHANGED <<gen, phase, timer, stale>>
Tick == /\ phase = "ready" /\ draw = 0 /\ draw' = gen
        /\ UNCHANGED <<gen, phase, timer, stale>>
Error == /\ draw # 0 /\ draw' = 0
         /\ IF Guard /\ draw # gen
            THEN UNCHANGED <<phase, timer, stale>>
            ELSE /\ phase' = "failed" /\ timer' = IF Guard THEN FALSE ELSE timer
                 /\ stale' = (draw # gen)
         /\ UNCHANGED gen
Dispose == /\ phase' = "closed" /\ timer' = FALSE /\ draw' = 0
           /\ UNCHANGED <<gen, stale>>
Next == Loaded \/ Theme \/ Shown \/ Tick \/ Error \/ Dispose
Spec == Init /\ [][Next]_vars
Released == phase = "closed" => (~timer /\ draw = 0)
Stopped == phase = "failed" => ~timer
Current == ~stale
=========================================================================
