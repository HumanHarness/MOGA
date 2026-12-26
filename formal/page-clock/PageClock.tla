----------------------------- MODULE PageClock -----------------------------
\* A play in a framed preview waits for the next display frame it hears of: its own animation callback, or the page's
\* around it, asked for and answered by message (runtime/page-clock.ts, studio/features/stage-asks.ts answerClock).
\* Either may come first and either may come late, so a wait may be over while the other is still on its way. So:
\*
\*   OneOut   at most one ask is out, however fast the page's own callbacks come
\*   Once     a wait is over once: a late callback or answer for one before never counts twice
\*   Moves    every wait ends, also in a page nobody answers
\*
\* Gate = FALSE: every wait asks, and OneOut fails. Own = FALSE: only the page around it is heard, and Moves fails where
\* nobody answers (Answers = FALSE).
EXTENDS Naturals, FiniteSets

CONSTANTS MaxWaits, Gate, Own, Answers

VARIABLES
  n,        \* the waits begun
  waiting,  \* the last one is not over
  own,      \* the page's own callbacks to come, by the wait that asked for each
  asked,    \* the page holds an ask to be out
  out,      \* asks and answers on their way
  over      \* how many times each wait ended

vars == <<n, waiting, own, asked, out, over>>

Waits == 1..MaxWaits

Init == n = 0 /\ waiting = FALSE /\ own = {} /\ asked = FALSE /\ out = 0 /\ over = [w \in Waits |-> 0]

End == over' = IF waiting THEN [over EXCEPT ![n] = @ + 1] ELSE over

Wait ==
  /\ ~waiting /\ n < MaxWaits
  /\ n' = n + 1 /\ waiting' = TRUE
  /\ own' = IF Own THEN own \cup {n + 1} ELSE own
  /\ IF Gate /\ asked THEN UNCHANGED <<asked, out>> ELSE asked' = TRUE /\ out' = out + 1
  /\ UNCHANGED over

\* a callback ends the wait it was asked for, and nothing once that is over
Called == \E w \in own :
  /\ own' = own \ {w}
  /\ IF waiting /\ w = n THEN waiting' = FALSE /\ End ELSE UNCHANGED <<waiting, over>>
  /\ UNCHANGED <<n, asked, out>>

\* the page around it drew a frame: whatever waits goes on
Told ==
  /\ Answers /\ out > 0
  /\ out' = out - 1 /\ asked' = FALSE /\ waiting' = FALSE
  /\ End
  /\ UNCHANGED <<n, own>>

Next == Wait \/ Called \/ Told

Spec == Init /\ [][Next]_vars /\ WF_vars(Called) /\ WF_vars(Told)

OneOut == out <= 1

Once == \A w \in Waits : over[w] <= 1 /\ (w < n => over[w] = 1)

Moves == waiting ~> ~waiting
=============================================================================
