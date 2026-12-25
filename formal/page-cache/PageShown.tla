------------------------------ MODULE PageShown -----------------------------
\* The picture a page shows while its composition is edited and its playhead moves (studio/ext/moga-native/src/stage.rs
\* `cancel_pages`, engine/src/outside/handed.rs `owe_all`). `now` numbers what the page should show; `held` is what the
\* picture held was drawn for (0: none), `exact` whether the renderer takes it for the one wanted.
EXTENDS Naturals
CONSTANT Edit, Last
VARIABLES now, held, exact, asked
vars == <<now, held, exact, asked>>
Init == now = 1 /\ held = 0 /\ exact = FALSE /\ asked = 0
Ask == asked = 0 /\ ~exact /\ asked' = now /\ UNCHANGED <<now, held, exact>>
\* an answer from before the last edit is dropped
Answer == /\ asked # 0 /\ asked' = 0 /\ UNCHANGED now
          /\ IF asked = now THEN held' = asked /\ exact' = TRUE ELSE UNCHANGED <<held, exact>>
Change == /\ now < Last /\ now' = now + 1 /\ UNCHANGED asked
          /\ held' = IF Edit = "cleared" THEN 0 ELSE held
          /\ exact' = IF Edit = "trusted" THEN exact ELSE FALSE
Next == Ask \/ Answer \/ Change \/ (now = Last /\ exact /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Ask \/ Answer)
\* once a page has shown something it is never empty again
NeverBlank == [][held # 0 => held' # 0]_vars
\* a picture from before is not taken for the one wanted, which would keep it
Right == exact => held = now
Comes == <>[](exact /\ held = now)
=============================================================================
