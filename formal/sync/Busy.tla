---------------------------- MODULE Busy ----------------------------
EXTENDS Naturals
CONSTANT Fault
\* A copy says hello while the room still holds a socket under its id: another process's, or its own dead one, which
\* the room lets go once it closes or falls silent (Release). own: the room can tell the hello is of the process that
\* holds it, by its process id, or because it names none (0.3.0: its copy id lives in its process; room-access.ts
\* sameSender). The copy turned away asks again after a wait (live-rejoin.ts) or when the person presses reconnect.
VARIABLES held, own, state, button, sockets, waited, early
vars == <<held,own,state,button,sockets,waited,early>>
Init == /\ held = TRUE /\ own \in BOOLEAN /\ state = "hello" /\ button = FALSE
        /\ sockets = 1 /\ waited = FALSE /\ early = FALSE
Admits == ~held \/ (own /\ Fault # "unnamed")
Answer == /\ state = "hello" /\ state' = IF Admits THEN "live" ELSE "error"
          /\ button' = (~Admits /\ Fault # "english")
          /\ sockets' = IF Admits THEN 1 ELSE 0
          /\ waited' = FALSE /\ UNCHANGED <<held,own,early>>
Release == /\ held /\ held' = FALSE
           /\ UNCHANGED <<own,state,button,sockets,waited,early>>
Wait == /\ state = "error" /\ ~waited /\ Fault # "manual" /\ waited' = TRUE
        /\ UNCHANGED <<held,own,state,button,sockets,early>>
Hello == /\ state' = "hello" /\ sockets' = 1 /\ button' = FALSE /\ waited' = FALSE /\ UNCHANGED <<held,own>>
Again == /\ state = "error" /\ (waited \/ Fault = "storm") /\ early' = (early \/ ~waited) /\ Hello
Press == /\ state = "error" /\ button /\ UNCHANGED early /\ Hello
Spec == /\ Init /\ [][Answer \/ Release \/ Wait \/ Again \/ Press]_vars
        /\ WF_vars(Answer) /\ WF_vars(Wait) /\ WF_vars(Again)
Actionable == state = "error" => button /\ sockets = 0
Calm == ~early
Single == state = "live" => (~held \/ own) /\ sockets = 1
Itself == state = "error" => ~own
Returns == ~held ~> state = "live"
=============================================================================
