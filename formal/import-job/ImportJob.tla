---------------------------- MODULE ImportJob ----------------------------
EXTENDS Naturals
VARIABLES state, result, watch, pending, stop, bound, sent, revision, current, retry
vars == <<state, result, watch, pending, stop, bound, sent, revision, current, retry>>
Outcomes == {"done", "cancelled", "failed"}
Init == /\ state = "waiting" /\ result = "none" /\ current = TRUE
        /\ watch = FALSE /\ pending = FALSE /\ stop = FALSE /\ bound = FALSE /\ sent = FALSE /\ revision = 0 /\ retry = FALSE
Start == /\ state = "waiting" /\ current /\ ~stop
         /\ state' = "downloading" /\ watch' = TRUE
         /\ UNCHANGED <<result,pending,stop,bound,sent,revision,current,retry>>
Stop == /\ current /\ result = "none" /\ ~stop /\ stop' = TRUE
        /\ sent' = (watch /\ bound)
        /\ UNCHANGED <<state,result,watch,pending,bound,revision,current,retry>>
Poll == /\ watch /\ pending' = ~pending
        /\ UNCHANGED <<state,result,watch,stop,bound,sent,revision,current,retry>>
Observe(r,s) ==
    /\ watch /\ r > revision /\ (s \notin Outcomes \/ bound)
    /\ revision' = r /\ bound' = TRUE /\ sent' = (sent \/ (stop /\ s \notin Outcomes))
    /\ watch' = (s \notin Outcomes) /\ pending' = (watch' /\ pending)
    /\ state' = IF s = "done" THEN "saving" ELSE IF s \in Outcomes THEN state ELSE s
    /\ UNCHANGED <<result,stop,current,retry>>
Switch == /\ current /\ current' = FALSE /\ watch' = FALSE /\ pending' = FALSE
          /\ UNCHANGED <<state,result,stop,bound,sent,revision,retry>>
Resolve(outcome) ==
    /\ result = "none"
    /\ state = "waiting" => ((stop \/ ~current) /\ outcome = "cancelled")
    /\ state # "waiting" /\ outcome = "cancelled" => sent
    /\ result' = outcome /\ state' = outcome /\ retry' = (current /\ outcome = "failed")
    /\ watch' = FALSE /\ pending' = FALSE
    /\ UNCHANGED <<stop,bound,sent,revision,current>>
Finish == \E o \in Outcomes : Resolve(o)
Retry ==
    /\ retry /\ current /\ state' = "waiting" /\ result' = "none"
    /\ watch' = FALSE /\ pending' = FALSE /\ stop' = FALSE /\ bound' = FALSE
    /\ sent' = FALSE /\ revision' = 0 /\ retry' = FALSE /\ UNCHANGED current
Next == Start \/ Stop \/ Poll \/ Switch \/ Finish
        \/ (\E r \in 1..3, s \in Outcomes \cup {"queued","downloading","retrying"} : Observe(r,s))
        \/ Retry
        \/ (result \in Outcomes /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Start) /\ WF_vars(Finish)
Accurate == result \in Outcomes => state = result
Released == /\ (result \in Outcomes \/ ~current) => (~watch /\ ~pending)
            /\ retry => result = "failed"
Targeted == sent => bound /\ stop
Settles == (result = "none") ~> (result \in Outcomes)
=============================================================================
