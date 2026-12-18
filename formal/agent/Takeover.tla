---------------------------- MODULE Takeover ----------------------------
\* Issue #2045. One chat ask, two candidate executors and the asker's access
\* changing between take and execute. Handoff.tla keeps one LiveSync whose
\* memory survives a disconnect; here the home's process can be killed and
\* start again with no memory of what it took (ops/live-asks.ts `finished`),
\* its network can drop while its turn runs on, and the sender can take the
\* ask back and run it itself when it sees the home offline (liveAsk carry).
\* The room may also cancel the ask when the asker leaves (room-asks.ts
\* cancel). The tool's effect is external: it counts as one execution and can
\* never be recalled. The turn's result is a write to the room.
\*
\* Guards (each config may turn one off; "Current" turns all off, as the code
\* is today):
\*   lease    the room records which process took the ask, under an epoch. A
\*            taken ask is never handed back or replayed: a restarted home or
\*            a person seeing it gone silent marks its outcome unknown.
\*   fence    the room takes a result only under the current lease epoch.
\*   recheck  the home asks the room, in one step, that the asker may still
\*            edit and its lease still holds right before the tool runs.
\* A person can confirm that an unknown outcome is to be done again: then a
\* second execution is theirs, not the system's.
\*
\* The code (sync.md#chats): HomeTake is `take`/`taken` (hub/room-asks.ts,
\* ops/live-asks.ts advance); HomeExec's recheck is `check` from the tool gate
\* (agent/turn.ts turnGates), which marks the ask acted; HomeWrite's fence is a
\* change's `lease`, refused with `fenced`, and `done {id, epoch}`; Restart is a
\* hello naming another `proc`; GiveUp is `giveup` (or LEASE_MS with the holder
\* away); Confirm is `confirm` (chat_send confirm). A lease ends as waiting when
\* nothing was done under it (acted), so a home killed before its tool runs it
\* again (test/live-agent-handoff.test.ts (b)).
EXTENDS Naturals

CONSTANT Off
Guards == {"lease", "fence", "recheck"} \ (IF Off = "all" THEN {"lease", "fence", "recheck"} ELSE {Off})
On(g) == g \in Guards

VARIABLES room, holder, epoch, hUp, hNet, hStage, hEpoch, hFinished, crashes,
          sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted
vars == <<room, holder, epoch, hUp, hNet, hStage, hEpoch, hFinished, crashes,
          sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted>>

\* room: waiting (for its home), taken (lease held), unknown (a lease lost
\* with no result), done, gone (taken back by the sender, or cancelled)
Init ==
  /\ room = "waiting" /\ holder = "none" /\ epoch = 0
  /\ hUp = TRUE /\ hNet = TRUE /\ hStage = "idle" /\ hEpoch = 0
  /\ hFinished = FALSE /\ crashes = 0 /\ sDone = FALSE
  /\ execs = 0 /\ confirmed = 0 /\ member = TRUE /\ changes = 0
  /\ staleWrite = FALSE /\ lateExec = FALSE /\ acted = FALSE

\* The lease this home process holds is the room's current one.
Holds == room = "taken" /\ holder = "home" /\ epoch = hEpoch

HomeTake ==
  /\ hUp /\ hNet /\ hStage = "idle" /\ ~hFinished /\ room = "waiting"
  /\ hStage' = "took"
  /\ IF On("lease")
       THEN room' = "taken" /\ holder' = "home" /\ epoch' = epoch + 1 /\ hEpoch' = epoch + 1
       ELSE UNCHANGED <<room, holder, epoch, hEpoch>>
  /\ UNCHANGED <<hUp, hNet, hFinished, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted>>

\* The tool runs. With recheck the home first asks the room (so it must be
\* reachable) that the asker may edit and, with a lease, that it still holds it.
HomeExec ==
  /\ hUp /\ hStage = "took"
  /\ On("recheck") => (hNet /\ member /\ (On("lease") => Holds) /\ room # "gone")
  /\ hStage' = "executed" /\ execs' = execs + 1
  /\ lateExec' = (lateExec \/ ~member)
  \* the room learns of it from the check (hub/room-asks.ts check: acted)
  /\ acted' = (acted \/ On("recheck"))
  /\ UNCHANGED <<room, holder, epoch, hUp, hNet, hEpoch, hFinished, crashes, sDone, confirmed, member, changes, staleWrite>>

\* The turn's result and done reach the room. Without a lease the room takes
\* it while the ask still waits for its home (the code today: done forgets).
HomeWrite ==
  LET valid == IF On("lease") THEN Holds ELSE room = "waiting"
      accepted == IF On("fence") THEN valid ELSE TRUE
  IN /\ hUp /\ hNet /\ hStage = "executed"
     /\ room' = IF accepted /\ room \in {"waiting", "taken"} THEN "done" ELSE room
     /\ holder' = IF accepted /\ room \in {"waiting", "taken"} THEN "none" ELSE holder
     /\ staleWrite' = (staleWrite \/ (accepted /\ ~valid))
     /\ hStage' = "idle" /\ hFinished' = TRUE
     \* done forgets the ask; a result refused leaves it as it was
     /\ acted' = IF accepted /\ room \in {"waiting", "taken"} THEN FALSE ELSE acted
     /\ UNCHANGED <<epoch, hUp, hNet, hEpoch, crashes, sDone, execs, confirmed, member, changes, lateExec>>

\* A home whose lease ended (cancelled, taken over, unknown) gives up the turn
\* before its tool runs.
HomeAbandon ==
  /\ hUp /\ hNet /\ hStage = "took" /\ ~(IF On("lease") THEN Holds ELSE room = "waiting")
  /\ hStage' = "idle" /\ hFinished' = TRUE
  /\ UNCHANGED <<room, holder, epoch, hUp, hNet, hEpoch, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted>>

\* SIGKILL: the process's memory is gone; the room sees its socket close.
Crash ==
  /\ hUp /\ crashes < 1
  /\ hUp' = FALSE /\ hNet' = FALSE /\ hStage' = "idle" /\ hFinished' = FALSE /\ hEpoch' = 0
  /\ crashes' = crashes + 1
  /\ UNCHANGED <<room, holder, epoch, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted>>

\* A new process joins. With a lease, the room sees its earlier take never
\* finished: the outcome is unknown when anything was done under it (a tool
\* checked, a change landed), never replayed; else it waits again.
Lapsed == IF acted THEN "unknown" ELSE "waiting"
Restart ==
  /\ ~hUp /\ hUp' = TRUE /\ hNet' = TRUE
  /\ IF On("lease") /\ room = "taken" /\ holder = "home"
       THEN room' = Lapsed /\ holder' = "none"
       ELSE UNCHANGED <<room, holder>>
  /\ UNCHANGED <<epoch, hStage, hEpoch, hFinished, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted>>

Drop == /\ hUp /\ hNet /\ hNet' = FALSE
        /\ UNCHANGED <<room, holder, epoch, hUp, hStage, hEpoch, hFinished, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted>>
Rejoin == /\ hUp /\ ~hNet /\ hNet' = TRUE
          /\ UNCHANGED <<room, holder, epoch, hUp, hStage, hEpoch, hFinished, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted>>

\* The sender sees its home offline and carries a waiting ask into a turn of
\* its own (an API engine on this copy): its tool runs here.
SenderTakeBack ==
  /\ ~hNet /\ ~sDone /\ member /\ room = "waiting"
  /\ room' = "gone" /\ holder' = "sender" /\ sDone' = TRUE
  /\ execs' = execs + 1
  /\ UNCHANGED <<epoch, hUp, hNet, hStage, hEpoch, hFinished, crashes, confirmed, member, changes, staleWrite, lateExec, acted>>

\* A person (or the room, past the lease's time) declares a silent holder's
\* outcome unknown. Only with a lease is there a taken ask to declare.
GiveUp ==
  /\ room = "taken" /\ ~hNet
  /\ room' = Lapsed /\ holder' = "none"
  /\ UNCHANGED <<epoch, hUp, hNet, hStage, hEpoch, hFinished, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted>>

\* The person looked at the conversation and commits and asks for it again.
Confirm ==
  /\ room = "unknown" /\ confirmed < 1
  /\ room' = "waiting" /\ confirmed' = confirmed + 1
  /\ hFinished' = FALSE /\ acted' = FALSE
  /\ UNCHANGED <<holder, epoch, hUp, hNet, hStage, hEpoch, crashes, sDone, execs, member, changes, staleWrite, lateExec>>

\* The asker leaves the organization: the room cancels what it keeps for them.
Revoke ==
  /\ member /\ changes < 2
  /\ member' = FALSE /\ changes' = changes + 1
  /\ room' = IF room \in {"waiting", "taken", "unknown"} THEN "gone" ELSE room
  /\ holder' = IF room \in {"waiting", "taken", "unknown"} THEN "none" ELSE holder
  /\ UNCHANGED <<epoch, hUp, hNet, hStage, hEpoch, hFinished, crashes, sDone, execs, confirmed, staleWrite, lateExec, acted>>

Restore ==
  /\ ~member /\ changes < 2
  /\ member' = TRUE /\ changes' = changes + 1
  /\ UNCHANGED <<room, holder, epoch, hUp, hNet, hStage, hEpoch, hFinished, crashes, sDone, execs, confirmed, staleWrite, lateExec, acted>>

Next ==
  \/ HomeTake \/ HomeExec \/ HomeWrite \/ HomeAbandon \/ Crash \/ Restart \/ Drop \/ Rejoin
  \/ SenderTakeBack \/ GiveUp \/ Confirm \/ Revoke \/ Restore

\* Every execution past the first is one a person confirmed.
Once == execs <= 1 + confirmed
\* The room never takes a result from an executor that no longer holds the ask.
NoStaleWrite == ~staleWrite
\* No tool runs for an asker who may not edit at that moment.
NoLateExec == ~lateExec
\* An ask offered to run (again) carries no execution the person did not confirm.
Surfaced == room = "waiting" => execs <= confirmed
Spec == Init /\ [][Next]_vars
=========================================================================
