--------------------------- MODULE BrowserStart ---------------------------
EXTENDS Naturals
\* Cached receives any mixture of validated hits and misses. A failed
\* initialization must neither retry CEF nor block a subsequent disk hit.
CONSTANT Policy
VARIABLES phase, browser, misses, starts, served
vars == <<phase, browser, misses, starts, served>>
Init == /\ phase = "ask" /\ browser = "off"
        /\ misses = FALSE /\ starts = 0 /\ served = "none"
Ask(hit) ==
    LET start == (~hit \/ Policy = "eager") /\
                   (browser = "off" \/ (Policy = "retry" /\ browser = "failed"))
    IN /\ phase = "ask"
       /\ misses' = (misses \/ ~hit)
       /\ starts' = IF start THEN starts + 1 ELSE starts
       /\ browser' \in IF start THEN {"ready", "failed"} ELSE {browser}
       /\ served' = IF hit THEN "disk" ELSE IF browser' = "ready" THEN "draw" ELSE "error"
       /\ phase' = IF hit THEN "hit" ELSE "miss"
EndFrame == /\ phase # "ask" /\ phase' = "ask" /\ served' = "none"
            /\ UNCHANGED <<browser, starts, misses>>
Spec == Init /\ [][Ask(TRUE) \/ Ask(FALSE) \/ EndFrame]_vars
OnDemand == starts = IF misses THEN 1 ELSE 0
Valid == /\ (phase = "hit" => served = "disk")
         /\ (phase = "miss" => served = IF browser = "ready" THEN "draw" ELSE "error")
============================================================================
