------------------------------ MODULE Apart ------------------------------
\* Playing, two pages in every film frame: Quick gives what it is asked for in one answer, Slow only now and then
\* (studio/ext/moga-native/src/pages.rs `Pages::upcoming`, `Stream`). One ask is out at a time, two answers come in a
\* film frame, and once the page server gives none for a whole one.
EXTENDS Naturals
CONSTANT Guard, Last, Window
VARIABLES film, got, asked, answers, stalled
vars == <<film, got, asked, answers, stalled>>
Pages == {"quick", "slow"}
First(lacks(_)) == LET S == {f \in (film + 1)..(film + Window) : lacks(f)}
                   IN IF S = {} THEN 0 ELSE CHOOSE f \in S : \A g \in S : f <= g
\* the frame page p is asked for: the first it lacks, or ("together") the first that lacks any page
Next1(p) == IF Guard = "together" THEN First(LAMBDA f : \E q \in Pages : f \notin got[q])
            ELSE First(LAMBDA f : f \notin got[p])
Init == /\ film = 0 /\ got = [p \in Pages |-> {}] /\ asked = [p \in Pages |-> 0]
        /\ answers = 0 /\ stalled = FALSE
Ask == /\ film < Last /\ answers < 2 /\ \A p \in Pages : asked[p] = 0
       /\ asked' = [p \in Pages |-> Next1(p)] /\ \E p \in Pages : asked'[p] # 0
       /\ UNCHANGED <<film, got, answers, stalled>>
Answer == /\ \E p \in Pages : asked[p] # 0
          /\ \E slow \in BOOLEAN :
               got' = [p \in Pages |-> IF asked[p] # 0 /\ (p = "quick" \/ slow) THEN got[p] \cup {asked[p]} ELSE got[p]]
          /\ asked' = [p \in Pages |-> 0] /\ answers' = answers + 1
          /\ UNCHANGED <<film, stalled>>
\* the playhead moves on whatever has come; what is behind it is let go
Advance == /\ film < Last
           /\ \/ answers = 2 /\ stalled' = stalled
              \/ \A p \in Pages : asked[p] = 0 /\ Next1(p) = 0 /\ stalled' = stalled
              \/ answers = 0 /\ film > 1 /\ ~stalled /\ stalled' = TRUE
           /\ film' = film + 1 /\ answers' = 0
           /\ got' = [p \in Pages |-> {f \in got[p] : f >= film + 1}]
           /\ UNCHANGED asked
Next == Ask \/ Answer \/ Advance \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Ask \/ Answer \/ Advance)
\* Quick is there at its own frame, whatever Slow does
OnTime == film > 0 => film \in got["quick"]
\* memory stays bounded by the window
Bounded == \A p \in Pages : \A f \in got[p] : f <= film + Window
Ends == <>(film = Last)
==========================================================================
