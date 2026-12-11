---- MODULE CoverPublish ----
EXTENDS Naturals
CONSTANT PrivateScratch

(* All three requests render the same frame number. Two request the same blue cover. *)
Requests == 1..3
Keys == {"red", "blue"}
Key(r) == IF r = 1 THEN "red" ELSE "blue"
Slot(r) == IF PrivateScratch THEN r ELSE 1
VARIABLES phase, tmp, cache
vars == <<phase, tmp, cache>>

Init == /\ phase = [r \in Requests |-> "new"]
        /\ tmp = [r \in Requests |-> "empty"]
        /\ cache = [k \in Keys |-> "empty"]

Draw(r) == /\ phase[r] = "new"
           /\ tmp' = [tmp EXCEPT ![Slot(r)] = Key(r)]
           /\ phase' = [phase EXCEPT ![r] = "drawn"]
           /\ UNCHANGED cache

(* A complete PNG becomes visible atomically. On Windows another reader can
   hold the existing destination open; that winner already has the same key. *)
Publish(r) == /\ phase[r] = "drawn"
              /\ tmp[Slot(r)] # "empty"
              /\ cache' = [cache EXCEPT ![Key(r)] = tmp[Slot(r)]]
              /\ tmp' = [tmp EXCEPT ![Slot(r)] = "empty"]
              /\ phase' = [phase EXCEPT ![r] = "done"]

Clean(r) == /\ phase[r] = "drawn"
            /\ phase' = [phase EXCEPT ![r] = "stopped"]
            /\ tmp' = [tmp EXCEPT ![Slot(r)] = "empty"]
            /\ UNCHANGED cache

Next == \E r \in Requests : Draw(r) \/ Publish(r) \/ Clean(r)
Spec == Init /\ [][Next]_vars
CorrectCover == \A k \in Keys : cache[k] \in {"empty", k}
KeepsScratch == \A r \in Requests : phase[r] = "drawn" => tmp[Slot(r)] = Key(r)
Released == (\A r \in Requests : phase[r] \in {"done","stopped"}) => (\A s \in Requests : tmp[s] = "empty")
====
