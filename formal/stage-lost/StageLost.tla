----------------------------- MODULE StageLost -----------------------------
\* A stage page of the web version whose graphics device the browser takes away (runtime/engine-serve.ts,
\* runtime/engine-stage.ts onPlay). The device can go at any moment: while the page is asked nothing, or under a load.
\* The page starts again if it had drawn and says hello, and the Studio answers a hello with a load of what it shows
\* now. A page that never drew fails its load with the reason. So:
\*
\*   Shows     the stage ends up showing what the Studio has it show, or says why it cannot
\*   Bounded   a composition that takes the device down each time it is loaded does not start the page over for good
\*
\* Heard = FALSE: nobody is told of the loss, as before #2205, and Shows fails: the canvas stays blank.
\* Always = TRUE: the page starts again even when it never drew, and Bounded fails.
EXTENDS Naturals

CONSTANTS Heard, Always, MaxLosses, MaxEdits, Fatal

VARIABLES
  page,     \* "starting" | "ready" (said hello) | "loading" | "drawn" | "failed"
  device,   \* the page has its device
  told,     \* the page has not dealt with a loss yet
  drew,     \* the page drew a composition since it started
  want,     \* the version the Studio shows
  has,      \* the version on the canvas; 0: none
  asked,    \* the version the load out is of
  losses, edits

vars == <<page, device, told, drew, want, has, asked, losses, edits>>

Init == page = "starting" /\ device = TRUE /\ told = FALSE /\ drew = FALSE /\ want = 1 /\ has = 0 /\ asked = 0 /\ losses = 0 /\ edits = 0

Hello == page = "starting" /\ page' = "loading" /\ asked' = want /\ UNCHANGED <<device, told, drew, want, has, losses, edits>>

Draw == /\ page = "loading" /\ device /\ ~Fatal
        /\ page' = "drawn" /\ has' = asked /\ drew' = TRUE /\ UNCHANGED <<device, told, want, asked, losses, edits>>

\* an edit, or the person's retry: the Studio loads again; a page that failed with its device gone starts again for it
Edit == /\ edits < MaxEdits /\ edits' = edits + 1 /\ want' = want + 1
        /\ IF page = "failed" /\ ~device
             THEN page' = "starting" /\ device' = TRUE /\ asked' = 0
             ELSE /\ IF page \in {"loading", "drawn", "failed"} THEN page' = "loading" /\ asked' = want + 1 ELSE UNCHANGED <<page, asked>>
                  /\ UNCHANGED device
        /\ UNCHANGED <<told, drew, has, losses>>

Lose == /\ device /\ page # "starting" /\ losses < MaxLosses
        /\ device' = FALSE /\ told' = TRUE /\ has' = 0 /\ losses' = losses + 1
        /\ UNCHANGED <<page, drew, want, asked, edits>>

\* a composition that takes the device down as it is drawn
Crash == /\ Fatal /\ page = "loading" /\ device
         /\ device' = FALSE /\ told' = TRUE /\ has' = 0 /\ UNCHANGED <<page, drew, want, asked, losses, edits>>

Restart == /\ Heard /\ told /\ (drew \/ Always)
           /\ page' = "starting" /\ device' = TRUE /\ told' = FALSE /\ drew' = FALSE /\ asked' = 0
           /\ UNCHANGED <<want, has, losses, edits>>

\* an ask under a lost device is answered with the loss
Fail == /\ Heard /\ ~device /\ ~(drew \/ Always) /\ page = "loading"
        /\ page' = "failed" /\ told' = FALSE /\ UNCHANGED <<device, drew, want, has, asked, losses, edits>>

Next == Hello \/ Draw \/ Edit \/ Lose \/ Crash \/ Restart \/ Fail
Spec == Init /\ [][Next]_vars /\ WF_vars(Hello) /\ WF_vars(Draw) /\ WF_vars(Crash) /\ WF_vars(Restart) /\ WF_vars(Fail)

Right == page = "drawn" /\ device => has = want
Shows == <>[](page = "failed" \/ has = want)
Bounded == <>[](page \in {"drawn", "failed"})
=============================================================================
