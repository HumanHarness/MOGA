----------------------------- MODULE TabReceipt -----------------------------
(***************************************************************************)
(* #3080: an edit is confirmed once the mirror has stored each file written  *)
(* while it was made (web/src/mirror-progress.ts). Files another tab stored *)
(* come into memory meanwhile (store.ts intoMemory, shared-files.ts), and   *)
(* leave nothing for this tab's mirror to write.                            *)
(***************************************************************************)
EXTENDS Naturals

CONSTANT CountsTaken \* TRUE: a file that comes in is one of the edit's own (the code before)

File == {"both", "other"}

\* at: a file's revision in memory. toMirror and flight: what waits for the mirror, and what it writes now, at which
\* revision. stored: the last revision of this tab storage has. owed: what the edit waits for.
VARIABLES edit, at, toMirror, flight, stored, owed
vars == <<edit, at, toMirror, flight, stored, owed>>
None == [f \in {} |-> 0]
Most == 3

Init == /\ edit = "open" /\ toMirror = {} /\ flight = None
        /\ at = [f \in File |-> 0] /\ stored = [f \in File |-> 0] /\ owed = [f \in File |-> 0]

Write == /\ edit = "open" /\ at["both"] < Most
         /\ at' = [at EXCEPT !["both"] = @ + 1]
         /\ owed' = [owed EXCEPT !["both"] = at["both"] + 1]
         /\ toMirror' = toMirror \cup {"both"}
         /\ UNCHANGED <<edit, flight, stored>>

\* Not over a write of this tab that waits for the mirror (pendingChange).
Take(f) == /\ f \notin toMirror /\ at[f] < Most
           /\ at' = [at EXCEPT ![f] = @ + 1]
           /\ owed' = IF CountsTaken /\ edit = "open" THEN [owed EXCEPT ![f] = at[f] + 1] ELSE owed
           /\ UNCHANGED <<edit, toMirror, flight, stored>>

Ends == edit = "open" /\ edit' = "waits" /\ UNCHANGED <<at, toMirror, flight, stored, owed>>

Begin == /\ flight = None /\ toMirror # {}
         /\ flight' = [f \in toMirror |-> at[f]] /\ toMirror' = {}
         /\ UNCHANGED <<edit, at, stored, owed>>

Finish == /\ flight # None
          /\ stored' = [f \in File |-> IF f \in DOMAIN flight THEN flight[f] ELSE stored[f]]
          /\ flight' = None
          /\ UNCHANGED <<edit, at, toMirror, owed>>

Confirm == /\ edit = "waits" /\ \A f \in File : stored[f] >= owed[f]
           /\ edit' = "confirmed" /\ UNCHANGED <<at, toMirror, flight, stored, owed>>

Next == Write \/ Ends \/ Begin \/ Finish \/ Confirm \/ \E f \in File : Take(f)
Spec == Init /\ [][Next]_vars /\ WF_vars(Ends) /\ WF_vars(Begin) /\ WF_vars(Finish) /\ WF_vars(Confirm)

(* Every edit is confirmed, and only with its own writes stored. *)
Confirmed == <>(edit = "confirmed")
Durable == edit = "confirmed" => stored["both"] >= owed["both"]
=============================================================================
