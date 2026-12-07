---------------------------- MODULE Remote ----------------------------
(* Presence across devices (ops/presence-live.ts): each device's copy of a live-synced project tells the others who is
   on it there (its list, abstracted to one value), through the room (hub/room.ts), which passes lists on in order and
   keeps none. A copy sends its list when it changes, and as it (re)joins, marked fresh (Fresh = TRUE): a copy that
   hears a fresh list, or a list from a copy it did not know, answers with its own. A copy that leaves live (offline,
   stopped) drops the others' lists; its socket closes on the room later, and the room then tells the others an empty
   list for it, unless the copy is back already on a new socket (Guard = TRUE). A reader copy (Readers) is never shown
   editing: the room turns its editing into looking (ReaderLook = TRUE). Beats are left out: the properties hold
   without them, they only refresh lists the others expire. *)
EXTENDS Naturals, Sequences

CONSTANTS Ds, Readers, Fresh, Guard, ReaderLook

Locals == {"none", "here", "editing"}
Shown == {"none", "here", "looking", "editing"}
(* what the room passes on for a list of e's *)
Show(e, v) == IF ReaderLook /\ e \in Readers /\ v = "editing" THEN "looking" ELSE v
Msg == [from : Ds, list : Shown, fresh : BOOLEAN]

VARIABLES local, live, dirty, closing, chan, remote

vars == <<local, live, dirty, closing, chan, remote>>

TypeOK == /\ local \in [Ds -> Locals]
          /\ live \in [Ds -> BOOLEAN]
          /\ dirty \in [Ds -> BOOLEAN]
          /\ closing \in [Ds -> BOOLEAN]
          /\ chan \in [Ds -> Seq(Msg)]
          /\ remote \in [Ds -> [Ds -> Shown]]

Init == /\ local = [d \in Ds |-> "none"]
        /\ live = [d \in Ds |-> FALSE]
        /\ dirty = [d \in Ds |-> FALSE]
        /\ closing = [d \in Ds |-> FALSE]
        /\ chan = [d \in Ds |-> <<>>]
        /\ remote = [d \in Ds |-> [e \in Ds |-> "none"]]

(* the room passes m on to every other joined copy *)
Pass(d, m) == chan' = [e \in Ds |-> IF e # d /\ live[e] THEN Append(chan[e], m) ELSE chan[e]]

(* someone comes, goes or starts editing on device d; said once d is live *)
Change(d, v) == /\ local[d] # v
                /\ local' = [local EXCEPT ![d] = v]
                /\ dirty' = [dirty EXCEPT ![d] = live[d]]
                /\ UNCHANGED <<live, closing, chan, remote>>

(* d tells its list (once a second at most in the code) *)
Send(d) == /\ live[d] /\ dirty[d]
           /\ Pass(d, [from |-> d, list |-> Show(d, local[d]), fresh |-> FALSE])
           /\ dirty' = [dirty EXCEPT ![d] = FALSE]
           /\ UNCHANGED <<local, live, closing, remote>>

(* d's copy joins (or joins again on a new socket): its list goes with it *)
Join(d) == /\ ~live[d]
           /\ live' = [live EXCEPT ![d] = TRUE]
           /\ chan' = [e \in Ds |-> IF e # d /\ live[e] THEN Append(chan[e], [from |-> d, list |-> Show(d, local[d]), fresh |-> Fresh]) ELSE chan[e]]
           /\ dirty' = [dirty EXCEPT ![d] = FALSE]
           /\ UNCHANGED <<local, closing, remote>>

(* d's copy leaves live: the others' lists go, its socket's close reaches the room later *)
Leave(d) == /\ live[d]
            /\ live' = [live EXCEPT ![d] = FALSE]
            /\ closing' = [closing EXCEPT ![d] = TRUE]
            /\ remote' = [remote EXCEPT ![d] = [e \in Ds |-> "none"]]
            /\ chan' = [chan EXCEPT ![d] = <<>>]
            /\ dirty' = [dirty EXCEPT ![d] = FALSE]
            /\ UNCHANGED local

(* the room hears d's old socket close: the others drop d's list, unless d is back (Guard) *)
RoomClose(d) == /\ closing[d]
                /\ closing' = [closing EXCEPT ![d] = FALSE]
                /\ IF Guard /\ live[d] THEN UNCHANGED chan ELSE Pass(d, [from |-> d, list |-> "none", fresh |-> FALSE])
                /\ UNCHANGED <<local, live, dirty, remote>>

(* d hears a list; a fresh one, or the first from a copy, is answered with d's own *)
Receive(d) == /\ live[d] /\ chan[d] # <<>>
              /\ LET m == Head(chan[d]) IN
                   /\ remote' = [remote EXCEPT ![d][m.from] = m.list]
                   /\ dirty' = [dirty EXCEPT ![d] = dirty[d] \/ m.fresh \/ (remote[d][m.from] = "none" /\ m.list # "none")]
              /\ chan' = [chan EXCEPT ![d] = Tail(chan[d])]
              /\ UNCHANGED <<local, live, closing>>

Next == \E d \in Ds : \/ \E v \in Locals : Change(d, v)
                      \/ Send(d) \/ Join(d) \/ Leave(d) \/ RoomClose(d) \/ Receive(d)

Spec == Init /\ [][Next]_vars

Small == \A d \in Ds : Len(chan[d]) <= 2

(* nothing on its way: both live, nothing to tell, nothing in flight, no close pending *)
Quiet(d, e) == live[d] /\ live[e] /\ ~dirty[d] /\ ~dirty[e] /\ chan[d] = <<>> /\ chan[e] = <<>> /\ ~closing[d] /\ ~closing[e]
(* once quiet, each device shows who is on the other *)
Agree == \A d, e \in Ds : d # e /\ Quiet(d, e) => remote[d][e] = Show(e, local[e])
(* a copy gone from the room is not shown, once the room said so *)
Cleared == \A d, e \in Ds : d # e /\ ~live[e] /\ ~closing[e] /\ chan[d] = <<>> => remote[d][e] = "none"
(* a copy that leaves live shows no one from elsewhere *)
LeftEmpty == \A d, e \in Ds : ~live[d] => remote[d][e] = "none"
(* a reader is never shown editing *)
ReaderShown == \A d \in Ds, e \in Readers : remote[d][e] # "editing"
=============================================================================
