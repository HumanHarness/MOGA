----------------------------- MODULE Exit -----------------------------
EXTENDS Naturals
CONSTANTS TrustListing, GuardWrite, WaitForSaves
VARIABLES host, phase, accepted, sent, durable, answered, request, exited, wrong
vars == <<host, phase, accepted, sent, durable, answered, request, exited, wrong>>

\* The listing was made by a current Host for A. A legacy Host serves a
\* replacement at A. The Host may change between any two requests.
Init == /\ host = "current" /\ phase = "read"
        /\ accepted = 0 /\ sent = 0 /\ durable = 0 /\ answered = 0
        /\ request = FALSE /\ exited = FALSE /\ wrong = FALSE
Swap == /\ host' = IF host = "current" THEN "legacy" ELSE "current"
        /\ UNCHANGED <<phase, accepted, sent, durable, answered, request, exited, wrong>>
Read == /\ phase = "read"
        /\ phase' = IF host = "current" THEN "ready" ELSE IF TrustListing THEN "unconfirmed" ELSE "blocked"
        /\ UNCHANGED <<host, accepted, sent, durable, answered, request, exited, wrong>>
Edit == /\ phase \in {"ready", "unconfirmed"} /\ accepted < 2 /\ accepted' = accepted + 1
        /\ UNCHANGED <<host, phase, sent, durable, answered, request, exited, wrong>>
Send == /\ sent = answered /\ sent < accepted /\ sent' = sent + 1
        /\ UNCHANGED <<host, phase, accepted, durable, answered, request, exited, wrong>>
Write == /\ durable < sent
         /\ IF host = "legacy" /\ GuardWrite
            THEN /\ phase' = "blocked" /\ request' = FALSE
                 /\ UNCHANGED <<durable, wrong>>
            ELSE /\ durable' = durable + 1 /\ wrong' = (wrong \/ host = "legacy")
                 /\ UNCHANGED <<phase, request>>
         /\ UNCHANGED <<host, accepted, sent, answered, exited>>
Ack == /\ answered < durable /\ answered' = answered + 1
       /\ UNCHANGED <<host, phase, accepted, sent, durable, request, exited, wrong>>
\* A timeout cancels the request. Another press waits on the same writes.
Press == /\ request' = ~request
         /\ UNCHANGED <<host, phase, accepted, sent, durable, answered, exited, wrong>>
ExitApp == /\ request /\ (~WaitForSaves \/ accepted = answered) /\ exited' = TRUE
           /\ UNCHANGED <<host, phase, accepted, sent, durable, answered, request, wrong>>
Next == /\ ~exited /\ phase # "blocked"
        /\ (Swap \/ Read \/ Edit \/ Send \/ Write \/ Ack \/ Press \/ ExitApp)
Spec == Init /\ [][Next]_vars
Confirmed == phase # "unconfirmed"
RightFile == ~wrong
NoLoss == exited => durable = accepted
Once == answered <= durable /\ durable <= sent /\ sent <= accepted /\ sent <= answered + 1
=============================================================================
