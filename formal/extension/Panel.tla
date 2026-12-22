---------------------------- MODULE Panel ----------------------------
(* #1408. One open panel (ops/panel/host.ts). The person makes gestures;
   meanwhile someone else edits the file, the extension's code is saved
   again and its access ends. base is the file a gesture started from,
   code the running version, next one that loaded and waits. *)
EXTENDS Naturals
CONSTANT Policy
VARIABLES st, file, base, code, began, next, access, preview, over, lost
vars == <<st, file, base, code, began, next, access, preview, over, lost>>

Init ==
  /\ st = "ready" /\ file = 0 /\ base = 0 /\ code = 1 /\ began = 1
  /\ next = 0 /\ access = TRUE /\ preview = FALSE
  /\ over = FALSE /\ lost = FALSE

Press ==
  /\ st = "ready"
  /\ st' = "holding" /\ began' = code /\ preview' = TRUE /\ over' = FALSE
  /\ base' = IF Policy = "blind" THEN base ELSE file
  /\ UNCHANGED <<file, code, next, access, lost>>

(* Escape, lost capture, another selection. *)
Cancel ==
  /\ st = "holding"
  /\ st' = "ready" /\ over' = TRUE
  /\ preview' = (Policy = "shown")
  /\ UNCHANGED <<file, base, code, began, next, access, lost>>

LetGo ==
  /\ st = "holding"
  /\ st' = "writing"
  /\ UNCHANGED <<file, base, code, began, next, access, preview, over, lost>>

(* The lease and the fingerprint are asked under the project's lock. *)
Write ==
  /\ st = "writing"
  /\ LET ok == access /\ (file = base \/ Policy = "blind") IN
       /\ file' = IF ok THEN file + 1 ELSE file
       /\ lost' = (lost \/ (ok /\ file # base))
  /\ st' = IF access THEN "ready" ELSE "stopped"
  /\ preview' = FALSE
  /\ UNCHANGED <<base, code, began, next, access, over>>

Other ==
  /\ file < 3
  /\ file' = file + 1
  /\ UNCHANGED <<st, base, code, began, next, access, preview, over, lost>>

Save ==
  /\ access /\ st # "stopped" /\ code < 3 /\ next = 0
  /\ next' = code + 1
  /\ UNCHANGED <<st, file, base, code, began, access, preview, over, lost>>

Swap ==
  /\ next # 0 /\ (st = "ready" \/ (Policy = "eager" /\ st = "holding"))
  /\ code' = next /\ next' = 0
  /\ UNCHANGED <<st, file, base, began, access, preview, over, lost>>

Revoke ==
  /\ access
  /\ access' = FALSE /\ next' = 0
  /\ st' = IF st = "writing" THEN st ELSE "stopped"
  /\ preview' = (st = "writing")
  /\ UNCHANGED <<file, base, code, began, over, lost>>

Next == Press \/ Cancel \/ LetGo \/ Write \/ Other \/ Save \/ Swap \/ Revoke
Bound == file < 5
Spec == Init /\ [][Next]_vars
(* Nobody's edit is written over by a gesture that did not see it. *)
NothingLost == ~lost
(* The code that began a gesture is the code that ends it. *)
OneHand == st \in {"holding", "writing"} => began = code
(* The stage shows a value that is in no file only under the hand. *)
OnlyHeld == preview => st \in {"holding", "writing"}
=======================================================================
