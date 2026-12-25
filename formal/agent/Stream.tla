------------------------- MODULE Stream -------------------------
\* A turn running on copy A as copy B shows it (#2715, ops/live-turn.ts,
\* ops/live-asks.ts). The room keeps nothing of it, so A says it again every
\* Beat while it runs, and as it joins; B shows it until it is not heard for
\* Silent, or for Back once the room said A left. One step of time is 5 s.
EXTENDS Naturals
CONSTANTS Beat, Back, Silent, Policy
VARIABLES there, next, left, away, up, gone
vars == <<there, next, left, away, up, gone>>
Min(a, b) == IF a < b THEN a ELSE b
\* left: how long B still shows it (0: not shown). away: how long since either was
\* cut off, until B hears it again. gone: how long since A left.
\* up: B is joined. A turn with nothing to write, the hardest case: only its beats are heard.
Init == there = TRUE /\ next = Beat /\ left = Silent /\ away = 0 /\ up = TRUE /\ gone = 0

Say == IF up THEN Silent ELSE left
Tick ==
  /\ away < 2 * Silent
  /\ LET beat == there /\ next = 1 /\ Policy # "noBeat"
         down == IF Policy = "forever" THEN left ELSE IF left = 0 THEN 0 ELSE left - 1
     IN /\ next' = IF ~there THEN next ELSE IF next = 1 THEN Beat ELSE next - 1
        /\ left' = IF beat /\ up THEN Silent ELSE down
        /\ away' = IF up /\ (beat \/ (there /\ away = 0)) THEN 0 ELSE away + 1
  /\ gone' = IF there THEN 0 ELSE gone + 1
  /\ UNCHANGED <<there, up>>
\* A goes; the room says so (told), or its network died without a word.
Leave(told) ==
  /\ there /\ up
  /\ there' = FALSE
  /\ left' = IF ~told \/ Policy = "forever" THEN left ELSE IF Policy = "atOnce" THEN 0 ELSE Min(left, Back)
  /\ UNCHANGED <<next, away, up, gone>>
Return == ~there /\ there' = TRUE /\ next' = Beat /\ left' = Say /\ away' = 0 /\ gone' = 0 /\ UNCHANGED up
\* B itself drops and joins again: what it showed has its whole time once more.
Drop == up /\ there /\ up' = FALSE /\ UNCHANGED <<there, next, left, away, gone>>
Join == /\ ~up /\ up' = TRUE
        /\ left' = IF left = 0 THEN 0 ELSE Silent
        /\ UNCHANGED <<there, next, away, gone>>
Spec == Init /\ [][Tick \/ (\E told \in BOOLEAN : Leave(told)) \/ Return \/ Drop \/ Join]_vars

\* While both are there, or one is back within a short drop, it stays on the screen.
Steady == away < Back - 1 => left > 0
\* Once A left, it goes.
Ends == gone >= Silent => left = 0
=================================================================
