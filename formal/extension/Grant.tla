---------------------------- MODULE Grant ----------------------------
(* #1407. One extension in one project (ops/extension-access.ts). What
   the person accepted holds in every project, so "granted" here is that
   it is accepted and not off in this one, and gen counts both. The
   person enables and disables it while one of its writes waits for the
   project's lock. Disabling stands for every end of access: an update,
   an uninstall, another project shown. Each enabling makes a new grant,
   numbered by gen; a lease holds the one it was opened with. *)
EXTENDS Naturals
CONSTANT Policy
VARIABLES granted, gen, lease, phase, off, allowed, late
vars == <<granted, gen, lease, phase, off, allowed, late>>

Init ==
  /\ granted = FALSE /\ gen = 0 /\ lease = 0 /\ phase = "idle"
  /\ off = "none" /\ allowed = TRUE /\ late = FALSE

Current == granted /\ lease = gen
Holds == IF Policy = "revive" THEN granted ELSE Current

Enable ==
  /\ ~granted /\ gen < 2 /\ off # "waiting"
  /\ granted' = TRUE /\ gen' = gen + 1 /\ off' = "none"
  /\ UNCHANGED <<lease, phase, allowed, late>>

Open ==
  /\ granted /\ lease = 0
  /\ lease' = gen
  /\ UNCHANGED <<granted, gen, phase, off, allowed, late>>

(* Admitted at the registry's door, before the lock. *)
Call ==
  /\ phase = "idle" /\ lease # 0
  /\ phase' = IF Holds THEN "waiting" ELSE "refused"
  /\ UNCHANGED <<granted, gen, lease, off, allowed, late>>

(* Takes the lock and asks again in one step. "entry" does not ask. *)
Check ==
  /\ phase = "waiting"
  /\ phase' = IF Holds \/ Policy = "entry" THEN "writing" ELSE "refused"
  /\ allowed' = (Current \/ phase' = "refused")
  /\ UNCHANGED <<granted, gen, lease, off, late>>

Write ==
  /\ phase = "writing"
  /\ phase' = "done" /\ late' = (off = "answered")
  /\ UNCHANGED <<granted, gen, lease, off, allowed>>

Disable ==
  /\ granted
  /\ granted' = FALSE /\ off' = "waiting"
  /\ UNCHANGED <<gen, lease, phase, allowed, late>>

(* The answer waits for the lock, held from Check to Write. *)
Answer ==
  /\ off = "waiting" /\ (phase # "writing" \/ Policy = "early")
  /\ off' = "answered"
  /\ UNCHANGED <<granted, gen, lease, phase, allowed, late>>

Next == Enable \/ Open \/ Call \/ Check \/ Write \/ Disable \/ Answer
Spec == Init /\ [][Next]_vars
(* A write is let through only under the grant its lease was opened with. *)
DecidedByGrant == allowed
(* Once disabling has answered, nothing lands. *)
NothingLate == ~late
=====================================================================
