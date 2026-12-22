--------------------------- MODULE MarketStage ---------------------------
EXTENDS Naturals
CONSTANT Guard
VARIABLES gen, phase, draws, timer, stale, html
vars == <<gen, phase, draws, timer, stale, html>>
Init == /\ gen = 1 /\ phase = "loading" /\ draws = {}
        /\ timer = FALSE /\ stale = FALSE /\ html = "pending"
Loaded == /\ phase = "loading" /\ phase' = "ready" /\ timer' = TRUE
          /\ draws' = draws \cup {gen}
          /\ UNCHANGED <<gen, stale, html>>
Theme == /\ phase # "closed" /\ gen < 3
         /\ gen' = gen + 1 /\ phase' = "loading" /\ timer' = FALSE
         /\ UNCHANGED <<draws, stale, html>>
Tick == /\ phase = "ready" /\ gen \notin draws /\ draws' = draws \cup {gen}
        /\ UNCHANGED <<gen, phase, timer, stale, html>>
\* Transport may still deliver a previous load's draw while the new one runs.
Reply(g, error) ==
    /\ g \in draws /\ draws' = draws \ {g}
    /\ IF Guard /\ g # gen
       THEN UNCHANGED <<phase, timer, stale>>
       ELSE /\ phase' = IF error THEN "failed" ELSE phase
            /\ timer' = IF Guard /\ error THEN FALSE ELSE timer
            /\ stale' = (g # gen)
    /\ UNCHANGED <<gen, html>>
Dispose == /\ phase' = "closed" /\ timer' = FALSE /\ draws' = {}
           /\ UNCHANGED <<gen, stale, html>>
Html == /\ html = "pending"
        /\ html' = IF phase # "closed" THEN "set" ELSE IF Guard THEN "ignored" ELSE "late"
        /\ UNCHANGED <<gen, phase, draws, timer, stale>>
PageFailure(g) ==
    /\ g \in 1..gen /\ phase \in {"loading", "ready"}
    /\ IF Guard /\ g # gen
       THEN UNCHANGED <<phase, timer, stale, draws>>
       ELSE /\ phase' = "failed" /\ timer' = FALSE /\ stale' = (g # gen)
            /\ draws' = draws \ {gen}
    /\ UNCHANGED <<gen, html>>
Next == Loaded \/ Theme \/ Tick \/ Dispose \/ Html
        \/ (\E g \in 1..gen : PageFailure(g))
        \/ \E g \in draws : Reply(g, TRUE) \/ Reply(g, FALSE)
Spec == Init /\ [][Next]_vars
Released == phase = "closed" => (~timer /\ draws = {})
Stopped == phase = "failed" => (~timer /\ gen \notin draws)
Current == ~stale
NoLateWrite == html # "late"
=========================================================================
