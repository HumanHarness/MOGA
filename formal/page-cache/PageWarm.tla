------------------------------ MODULE PageWarm ------------------------------
\* A film with pages, played from its kept frames (studio/ext/moga-native/src/pages.rs `Pages::keep_warm`), and the page
\* server that ends its browser when no one asks (server/pages.ts `releaseIdlePages`). `quiet` counts the time since the
\* last ask, the server's wait being Idle and the preview's Warm.
EXTENDS Naturals
CONSTANT Asks, Idle, Warm
VARIABLES playing, open, quiet, played
vars == <<playing, open, quiet, played>>
Init == playing = FALSE /\ open = FALSE /\ quiet = 0 /\ played = 0
Play == ~playing /\ playing' = TRUE /\ played' = 0 /\ UNCHANGED <<open, quiet>>
Stop == playing /\ playing' = FALSE /\ UNCHANGED <<open, quiet, played>>
Cold == ~open \/ quiet >= Warm
Ask == /\ Asks /\ playing /\ Cold
       /\ open' = TRUE /\ quiet' = 0 /\ UNCHANGED <<playing, played>>
\* a cold page is asked for before any more time goes by
Tick == /\ ~(Asks /\ playing /\ Cold)
        /\ quiet' = IF open /\ quiet < Idle THEN quiet + 1 ELSE quiet
        /\ open' = (open /\ quiet' < Idle)
        /\ played' = IF playing THEN 1 ELSE 0
        /\ UNCHANGED playing
Next == Play \/ Stop \/ Ask \/ Tick
Spec == Init /\ [][Next]_vars /\ WF_vars(Tick) /\ WF_vars(Ask)
\* an edit made while a film plays finds its pages open
EditReady == playing /\ played = 1 => open
\* and a film left at rest gives the browser's memory back
Released == [](<>playing \/ <>(~open))
=============================================================================
