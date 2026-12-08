----------------------------- MODULE Lists -----------------------------
\* A space's list of its cloud projects (hub/space-projects.ts) beside each project's record in its room
\* (hub/room-meta.ts), docs/decisions/hub.md#project-lists. The room says whether a project is live; the list is what
\* the space shows and what its plan's limit counts. Making and deleting a project write both, one after the other,
\* and the Worker can be cut off between any two steps. Two guards, each a constant so a config can turn one off:
\*   RoomFirst  a new project's room record is written before its space lists it (a refusal past the limit marks the
\*              record gone), so the list never shows a project its room does not hold
\*   Alarm      a deletion's first step sets the room's alarm, which carries a deletion that stopped half way on
EXTENDS Naturals, FiniteSets

CONSTANTS Projects, Max, RoomFirst, Alarm, MaxCrashes

VARIABLES room, row, pc, alarm, crashes

vars == <<room, row, pc, alarm, crashes>>

\* room[p]: none, live, deleting, gone.  row[p]: none, shown, hidden (being deleted: not listed, not counted)
Init ==
  /\ room = [p \in Projects |-> "none"]
  /\ row = [p \in Projects |-> "none"]
  /\ pc = [p \in Projects |-> "idle"]
  /\ alarm = [p \in Projects |-> FALSE]
  /\ crashes = 0

Counted == {p \in Projects : row[p] = "shown"}

Set(f, p, v) == [f EXCEPT ![p] = v]

\* ---- making a project (projects.ts create) ----
Make(p) ==
  /\ pc[p] = "idle" /\ room[p] = "none" /\ row[p] = "none"
  /\ pc' = Set(pc, p, IF RoomFirst THEN "room" ELSE "list")
  /\ UNCHANGED <<room, row, alarm, crashes>>

MakeRoom(p) ==
  /\ pc[p] = "room"
  /\ room' = Set(room, p, "live")
  /\ pc' = Set(pc, p, IF RoomFirst THEN "list" ELSE "made")
  /\ UNCHANGED <<row, alarm, crashes>>

\* the space counts and adds in one step: refused when it already counts Max
MakeList(p) ==
  /\ pc[p] = "list"
  /\ IF Cardinality(Counted) < Max
       THEN /\ row' = Set(row, p, "shown")
            /\ pc' = Set(pc, p, IF RoomFirst THEN "made" ELSE "room")
            /\ UNCHANGED room
       ELSE /\ row' = row
            /\ room' = IF room[p] = "live" THEN Set(room, p, "gone") ELSE room   \* refused: the id never opens
            /\ pc' = Set(pc, p, "made")
  /\ UNCHANGED <<alarm, crashes>>
  /\ (Cardinality(Counted) < Max) => UNCHANGED room

\* ---- deleting it (project-delete.ts letGo), begun by its owner or carried on by the room's alarm ----
Delete(p) ==
  /\ pc[p] = "made" /\ room[p] = "live"
  /\ pc' = Set(pc, p, "mark")
  /\ UNCHANGED <<room, row, alarm, crashes>>

\* 1. the room's record says deleting, and its alarm is set
Mark(p) ==
  /\ pc[p] = "mark"
  /\ room' = Set(room, p, IF room[p] = "gone" THEN "gone" ELSE "deleting")
  /\ alarm' = IF Alarm THEN Set(alarm, p, TRUE) ELSE alarm
  /\ pc' = Set(pc, p, "hide")
  /\ UNCHANGED <<row, crashes>>

\* 2. the space stops listing and counting it
Hide(p) ==
  /\ pc[p] = "hide"
  /\ row' = Set(row, p, IF row[p] = "none" THEN "none" ELSE "hidden")
  /\ pc' = Set(pc, p, "gone")
  /\ UNCHANGED <<room, alarm, crashes>>

\* 3-5. purged, let go of, and the room's record says gone
Gone(p) ==
  /\ pc[p] = "gone"
  /\ room' = Set(room, p, "gone")
  /\ pc' = Set(pc, p, "drop")
  /\ UNCHANGED <<row, alarm, crashes>>

\* 6. the space forgets it; the deletion is done, so the alarm has nothing more to carry on
Drop(p) ==
  /\ pc[p] = "drop"
  /\ row' = Set(row, p, "none")
  /\ pc' = Set(pc, p, "done")
  /\ alarm' = Set(alarm, p, FALSE)
  /\ UNCHANGED <<room, crashes>>

\* the Worker is cut off (or the alarm's own try fails: it wakes again an hour later); a few times, not forever
Crash(p) ==
  /\ pc[p] \in {"room", "list", "mark", "hide", "gone", "drop"} /\ crashes < MaxCrashes
  /\ pc' = Set(pc, p, "crashed")
  /\ crashes' = crashes + 1
  /\ UNCHANGED <<room, row, alarm>>

\* the room's alarm: a project not live has its deletion carried on from the start (each step safe to run again)
Wake(p) ==
  /\ alarm[p] /\ pc[p] = "crashed" /\ room[p] \in {"deleting", "gone"}
  /\ pc' = Set(pc, p, "mark")
  /\ UNCHANGED <<room, row, alarm, crashes>>

Next == \E p \in Projects :
  Make(p) \/ MakeRoom(p) \/ MakeList(p) \/ Delete(p) \/ Mark(p) \/ Hide(p) \/ Gone(p) \/ Drop(p) \/ Crash(p) \/ Wake(p)

Steps(p) == Mark(p) \/ Hide(p) \/ Gone(p) \/ Drop(p) \/ Wake(p)
Spec == Init /\ [][Next]_vars /\ \A p \in Projects : WF_vars(Steps(p))

\* safety: the plan's limit holds
WithinLimit == Cardinality(Counted) <= Max
\* safety: the list shows only projects whose room holds them live or being deleted (one that opens, or says so)
NoOrphan == \A p \in Projects : row[p] = "shown" => room[p] \in {"live", "deleting"}
\* liveness: a deletion begun ends with the room's record gone and the space's row forgotten
Ends == \A p \in Projects : (room[p] = "deleting") ~> (room[p] = "gone" /\ row[p] = "none")
=============================================================================
