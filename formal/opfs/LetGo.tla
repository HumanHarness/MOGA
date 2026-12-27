------------------------------- MODULE LetGo -------------------------------
(***************************************************************************)
(* #3066: tab A replaces a large stored file that tab B reads through a    *)
(* handle (web/src/let-go.ts, shared-files.ts). The browser refuses it     *)
(* while the handle is open, so A asks; B lets go, reads it a range at a   *)
(* time meanwhile, and takes it up again under the storage lock, which A   *)
(* holds until it is done. A can close at any point, and B can be too slow *)
(* to answer (frozen in the background): A gives up and tries again later. *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
    Asks,    \* TRUE: A asks for the file (let-go.ts onceLetGo); FALSE: it only tries again
    Retakes, \* "lock": B takes it up again once it has the storage lock (the code); "told": only when told of a new
             \* file; "now": at once
    Skips,   \* TRUE: B leaves the file as it is while it has a change of the folder to mirror (pendingChange before)
    Films,   \* how many times A makes the file
    Late     \* how many times B is too slow to answer

VARIABLES disk, made, stored, phase, ask, go, lock, b, seen, want, told, late, open, folder
vars == <<disk, made, stored, phase, ask, go, lock, b, seen, want, told, late, open, folder>>

\* disk: the version in storage. made: the newest A has. stored: A has none left to store.
\* phase: "idle", "try" or "wait" (for an answer), the last two with the lock. ask, go: a message under way.
\* b: "held", "cold" (no handle, a range at a time). seen: the version B's handle reads.
\* folder: B copied something into the folder and has not mirrored it.
\* want: B is to take the file up again. told: B is told of a new file.
Init ==
    /\ disk = 0 /\ made = 0 /\ stored = TRUE /\ phase = "idle" /\ ask = FALSE /\ go = FALSE
    /\ lock = "free" /\ b = "held" /\ seen = 0 /\ want = FALSE /\ told = FALSE /\ late = 0 /\ open = TRUE
    /\ folder = FALSE

Make == /\ open /\ stored /\ made < Films
        /\ made' = made + 1 /\ stored' = FALSE
        /\ UNCHANGED <<disk, phase, ask, go, lock, b, seen, want, told, late, open, folder>>

Begin == /\ open /\ ~stored /\ phase = "idle" /\ lock = "free"
         /\ lock' = "A" /\ phase' = "try" /\ go' = FALSE
         /\ UNCHANGED <<disk, made, stored, ask, b, seen, want, told, late, open, folder>>

Replace == /\ phase = "try" /\ b # "held"
           /\ disk' = made /\ stored' = TRUE /\ told' = TRUE
           /\ lock' = "free" /\ phase' = "idle"
           /\ UNCHANGED <<made, ask, go, b, seen, want, late, open, folder>>

Refused == /\ phase = "try" /\ b = "held"
           /\ IF Asks THEN /\ ask' = TRUE /\ phase' = "wait" /\ UNCHANGED lock
                      ELSE /\ phase' = "idle" /\ lock' = "free" /\ UNCHANGED ask
           /\ UNCHANGED <<disk, made, stored, go, b, seen, want, told, late, open, folder>>

LetGo == /\ ask
         /\ ask' = FALSE
         /\ IF b = "held"
               THEN /\ go' = TRUE /\ b' = "cold" /\ want' = (Retakes # "told")
               ELSE UNCHANGED <<go, b, want>>
         /\ UNCHANGED <<disk, made, stored, phase, lock, seen, told, late, open, folder>>

Again == /\ phase = "wait" /\ go
         /\ go' = FALSE /\ phase' = "try"
         /\ UNCHANGED <<disk, made, stored, ask, lock, b, seen, want, told, late, open, folder>>

GiveUp == /\ phase = "wait" /\ late < Late
          /\ late' = late + 1 /\ phase' = "idle" /\ lock' = "free"
          /\ UNCHANGED <<disk, made, stored, ask, go, b, seen, want, told, open, folder>>

\* B, under the lock (or at once): a handle on what storage has now.
Take == /\ want \/ told
        /\ lock = "free" \/ (Retakes = "now" /\ want)
        /\ IF Skips /\ folder THEN UNCHANGED <<b, seen>> ELSE b' = "held" /\ seen' = disk
        /\ want' = FALSE /\ told' = FALSE
        /\ UNCHANGED <<disk, made, stored, phase, ask, go, lock, late, open, folder>>

\* A folder copied in: B's change is of the folder, not of the file it reads there.
Copy == /\ ~folder /\ folder' = TRUE
        /\ UNCHANGED <<disk, made, stored, phase, ask, go, lock, b, seen, want, told, late, open>>
Mirror == /\ folder /\ lock = "free" /\ folder' = FALSE
          /\ UNCHANGED <<disk, made, stored, phase, ask, go, lock, b, seen, want, told, late, open>>

\* A closes: its lock goes with it, and what it had not stored.
Close == /\ open
         /\ open' = FALSE /\ stored' = TRUE /\ phase' = "idle"
         /\ lock' = "free"
         /\ UNCHANGED <<disk, made, ask, go, b, seen, want, told, late, folder>>

Next == Make \/ Begin \/ Replace \/ Refused \/ LetGo \/ Again \/ GiveUp \/ Take \/ Copy \/ Mirror \/ Close

Spec == Init /\ [][Next]_vars
        /\ WF_vars(Begin) /\ WF_vars(Replace) /\ WF_vars(Refused) /\ WF_vars(LetGo) /\ WF_vars(Again) /\ WF_vars(Take) /\ WF_vars(Mirror)

(* B never reads through its handle a file that is no longer the stored one. *)
ReadsStored == b = "held" => seen = disk
(* What A makes gets stored, unless A closes. *)
Stored == ~stored ~> stored
(* B always has the stored file open again in the end, however A ended. *)
TakenUp == []<>(b = "held")
=============================================================================
