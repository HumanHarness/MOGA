---------------------------- MODULE Busy ----------------------------
EXTENDS Naturals
CONSTANT Fault
\* Room guard, manual live_sync_reconnect, and resource lifetime on refusal.
VARIABLES owner, state, button, sockets, attempts, presses
vars == <<owner,state,button,sockets,attempts,presses>>
Init == /\ owner = TRUE /\ state = "hello" /\ button = FALSE
        /\ sockets = 1 /\ attempts = 1 /\ presses = 0
Answer == /\ state = "hello" /\ state' = IF owner THEN "error" ELSE "live"
          /\ button' = (owner /\ Fault # "english")
          /\ sockets' = IF owner THEN 0 ELSE 1
          /\ UNCHANGED <<owner,attempts,presses>>
Release == /\ owner /\ owner' = FALSE
           /\ UNCHANGED <<state,button,sockets,attempts,presses>>
Reconnect == /\ state = "error" /\ attempts < 4
             /\ \E manual \in BOOLEAN :
                  /\ IF manual THEN button ELSE Fault = "storm"
                  /\ presses' = IF manual THEN presses + 1 ELSE presses
             /\ state' = "hello" /\ sockets' = 1 /\ button' = FALSE
             /\ attempts' = attempts + 1 /\ UNCHANGED owner
Spec == Init /\ [][Answer \/ Release \/ Reconnect]_vars
Actionable == state = "error" => button /\ sockets = 0
Manual == attempts = 1 + presses
Single == state = "live" => ~owner /\ sockets = 1
=============================================================================
