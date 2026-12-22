---------------------------- MODULE Budget ----------------------------
(* #2352. ops/panel/budget.ts, Windows. Each QuickJS interrupt poll
   samples time since start, in ms. A coarse CPU tick can lead elapsed
   time. Descheduling can advance elapsed time alone. *)
EXTENDS Naturals
CONSTANT Policy
VARIABLES cpu, wall, late
vars == <<cpu, wall, late>>

Start == cpu = 0 /\ wall = 0 /\ late = FALSE
Poll ==
  /\ cpu' \in {0, 1, 4, 5, 16}
  /\ wall' \in {0, 1, 4, 5, 100}
  /\ cpu' >= cpu /\ wall' >= wall
  /\ late' = (late \/ CASE Policy = "cpu" -> cpu' > 4
                         [] Policy = "wall" -> wall' > 4
                         [] Policy = "relaxed" -> cpu' > 20 /\ wall' > 4
                         [] OTHER -> cpu' > 4 /\ wall' > 4)

Reset == cpu' = 0 /\ wall' = 0 /\ late' = FALSE
Spec == Start /\ [][Poll \/ Reset]_vars
ShortCall == wall <= 4 => ~late
OffCpu == cpu <= 4 => ~late
OverBudget == cpu > 4 /\ wall > 4 => late
=======================================================================
