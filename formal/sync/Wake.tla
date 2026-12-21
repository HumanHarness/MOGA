------------------------------ MODULE Wake ------------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Fault
\* Two inherited sockets each have a different edit numbered 1. An old
\* Worker may have committed one without delivering its broadcast.
P == {1,2}
VARIABLES awake, joined, pending, saved, logged, receipts, review, fence, admitting
vars == <<awake,joined,pending,saved,logged,receipts,review,fence,admitting>>
Init == /\ awake = FALSE /\ joined = P /\ pending = P /\ logged \in 0..2
        /\ saved = {} /\ receipts = {} /\ review = {} /\ admitting = 0
        /\ fence = IF logged = 0 THEN 0 ELSE 1
\* The first turn precedes a change, a broadcast, or a close. Busy
\* disconnects both without settling either flight.
Wake == /\ ~awake /\ awake' = TRUE
        /\ joined' = IF Fault = "helloOnly" THEN joined ELSE {}
        /\ fence' = IF Fault = "helloOnly" THEN fence ELSE fence + 1
        /\ pending' = IF Fault = "drop" THEN {} ELSE pending
        /\ UNCHANGED <<saved,logged,receipts,review,admitting>>
\* An old change arriving after wake. Broadcast by copy,seq.
Take(p) == /\ p \in joined \cap pending /\ fence = 0
           /\ logged' = p /\ fence' = 1
           /\ receipts' = receipts \cup (joined \X {p})
           /\ pending' = pending \ joined
           /\ UNCHANGED <<joined,saved,review,admitting>>
Begin(p) == /\ admitting = 0 /\ p \notin joined /\ admitting' = p
            /\ UNCHANGED <<joined,pending,saved,logged,receipts,review,fence>>
\* Close during the plan check, or a rival already owns the copy.
Abort(p) == /\ admitting = p /\ admitting' = 0
            /\ UNCHANGED <<joined,pending,saved,logged,receipts,review,fence>>
\* A reconnect with rev=0 can replay #1, or hear last=1 on full state.
Join(p) == /\ admitting = p /\ admitting' = 0 /\ joined = {}
           /\ joined' = {p}
           /\ LET uncertain == logged # 0 /\ p \in pending
              IN /\ receipts' = IF uncertain /\ Fault = "replay" THEN receipts \cup {<<p,logged>>} ELSE receipts
                 /\ review' = IF uncertain /\ Fault # "replay" THEN review \cup {p} ELSE review
                 /\ pending' = IF uncertain THEN pending \ {p} ELSE pending
           /\ UNCHANGED <<saved,logged,fence>>
\* An absent edit is remeasured above the reserved range.
Retry(p) == /\ p \in pending \cap joined /\ fence > 0 /\ logged = 0
            /\ saved' = saved \cup {p} /\ pending' = pending \ {p}
            /\ fence' = fence + 1
            /\ UNCHANGED <<joined,logged,receipts,review,admitting>>
Close(p) == /\ p \in joined /\ joined' = joined \ {p}
            /\ UNCHANGED <<pending,saved,logged,receipts,review,fence,admitting>>
Next == Wake \/ (awake /\ UNCHANGED awake /\ \E p \in P : Take(p) \/ Begin(p) \/ Abort(p) \/ Join(p) \/ Retry(p) \/ Close(p))
Spec == Init /\ [][Next]_vars
Own == \A pair \in receipts : pair[1] = pair[2]
Kept == P = pending \cup review \cup saved \cup {pair[1] : pair \in receipts}
Single == awake => Cardinality(joined) <= 1
=============================================================================
