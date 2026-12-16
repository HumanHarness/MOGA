-------------------------- MODULE InFlight --------------------------
(* #1618. One organization editor, one authorized home, one operation.
   The membership decision can change while the room awaits a service.
   A check and the decision it permits are one step. Delivery means the
   room sends a message. A running agent cannot be recalled.
   Membership.tla handles sockets and missed notices across turns. *)
CONSTANT Policy
VARIABLES member, phase, notice, held, committed, atDecision, home
vars == <<member, phase, notice, held, committed, atDecision, home>>

Init ==
  /\ member = TRUE /\ phase = "start" /\ notice = FALSE
  /\ held = FALSE /\ committed = FALSE /\ atDecision = TRUE /\ home = FALSE

(* Membership is valid at entry. Media accounting and history lookups
   precede a commit; ordinary changes start at the persistence boundary. *)
Start ==
  /\ phase = "start" /\ member
  /\ phase' \in {"media", "history", "saved", "hello", "ask", "legacy"}
  /\ held' = (phase' = "media")
  /\ committed' = (phase' = "saved")
  /\ UNCHANGED <<member, notice, atDecision, home>>

Remove ==
  /\ member /\ phase # "start"
  /\ member' = FALSE /\ notice' = TRUE
  /\ UNCHANGED <<phase, held, committed, atDecision, home>>

Invite ==
  /\ ~member /\ member' = TRUE
  /\ UNCHANGED <<phase, notice, held, committed, atDecision, home>>

Commit ==
  /\ phase \in {"media", "history"}
  /\ committed' = (member \/ Policy = "early")
  /\ phase' = IF committed' THEN "saved" ELSE "aborted"
  /\ held' = (held /\ (committed' \/ Policy = "keep"))
  /\ atDecision' = member
  /\ UNCHANGED <<member, notice, home>>

Reply ==
  /\ phase \in {"hello", "saved"}
  /\ phase' = IF member \/ Policy = "cached" THEN "sent" ELSE "closed"
  /\ atDecision' = member
  /\ UNCHANGED <<member, notice, held, committed, home>>

(* The home queues an ask behind an existing turn. Reconnecting may
   replay it even without its author online. A legacy entry is unsigned. *)
Queue ==
  /\ phase = "ask"
  /\ home' = (member \/ Policy = "unchecked")
  /\ phase' = IF home' THEN "queued" ELSE "aborted"
  /\ atDecision' = member
  /\ UNCHANGED <<member, notice, held, committed>>

Replay ==
  /\ phase \in {"queued", "legacy"}
  /\ atDecision' = (member /\ phase = "queued")
  /\ home' = (atDecision' \/ Policy = "anonymous")
  /\ phase' = IF home' THEN "replayed" ELSE "aborted"
  /\ UNCHANGED <<member, notice, held, committed>>

(* A delayed notice follows a completed turn. Reinvitation before the
   notice must preserve a valid request. An effective cancellation sends
   done to remove the local queue entry at an online home. *)
Notify ==
  /\ notice /\ phase \in {"queued", "replayed"}
  /\ notice' = FALSE
  /\ phase' = IF member /\ Policy # "blind" THEN phase ELSE "cancelled"
  /\ home' = (phase' # "cancelled" \/ Policy = "local")
  /\ atDecision' = member
  /\ UNCHANGED <<member, held, committed>>

Next == Start \/ Remove \/ Invite \/ Notify \/ Commit \/ Reply \/ Queue \/ Replay
Spec == Init /\ [][Next]_vars
NoLateCommit == phase = "saved" => committed /\ atDecision
NoStaleReply == phase = "sent" => atDecision
AuthorizedDispatch == phase \in {"queued", "replayed"} => atDecision
ReleaseMedia == held => phase = "media" \/ committed
KeepRejoined == phase = "cancelled" => ~atDecision
ClearHome == phase = "cancelled" => ~home
=====================================================================
