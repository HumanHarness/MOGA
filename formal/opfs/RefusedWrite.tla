---------------------------- MODULE RefusedWrite ----------------------------
(***************************************************************************)
(* #3096: a file new to storage has to be made there, empty, before it is   *)
(* written (web/src/opfs-dir.ts writeFile). Storage refuses the write for   *)
(* want of room, or the tab ends in between. The mirror tries again, and     *)
(* what it finds in storage and did not put there it takes for another      *)
(* tab's (web/src/store.ts mirrorPaths).                                    *)
(***************************************************************************)
CONSTANTS
    TakesBack, \* TRUE: a file made and then refused is removed again (writeFile)
    ReadsEmpty \* TRUE: an empty JSON file is another tab's (store.ts readOpfs before)

\* mem and disk: the file in the tab and in storage. room: storage takes writes. step: where the mirror is.
VARIABLES mem, disk, room, step
vars == <<mem, disk, room, step>>

\* A tab that starts reads storage as it is; an empty JSON file is dropped there (take), and written anew (seed).
Init == mem = "ours" /\ disk = "none" /\ room = FALSE /\ step = "look"

Room == ~room /\ room' = TRUE /\ UNCHANGED <<mem, disk, step>>

Look == /\ step = "look" /\ disk # mem
        /\ IF disk = "empty" /\ ReadsEmpty
              THEN mem' = "empty" /\ UNCHANGED <<disk, step>>
              ELSE mem' = mem /\ disk' = (IF disk = "none" THEN "empty" ELSE disk) /\ step' = "made"
        /\ UNCHANGED room

Stored == step = "made" /\ room /\ disk' = mem /\ step' = "look" /\ UNCHANGED <<mem, room>>

Refused == /\ step = "made" /\ ~room
           /\ disk' = IF TakesBack THEN "none" ELSE disk
           /\ step' = "look" /\ UNCHANGED <<mem, room>>

Ends == step = "made" /\ mem' = "ours" /\ step' = "look" /\ UNCHANGED <<disk, room>>

Next == Room \/ Look \/ Stored \/ Refused \/ Ends
Spec == Init /\ [][Next]_vars /\ WF_vars(Room) /\ WF_vars(Look) /\ SF_vars(Stored)

(* What the person made stays in the tab, and storage has it once there is room. *)
Whole == mem = "ours"
Kept == <>[](disk = "ours")
=============================================================================
