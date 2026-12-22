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
\* hello naming another `proc`; GiveUp is `giveup`; LeaseExpire is LEASE_MS
\* with the holder away (counted from when it left: Expiry); Confirm is
\* `confirm` (chat_send confirm). A lease ends as waiting when
\* nothing was done under it (acted), so a home killed before its tool runs it
\* again (test/live-agent-handoff.test.ts (b)).
\*
\* Review of #2045 adds, each with a constant that brings back the old way:
\*   Drops    a check that cannot reach the room waits ("wait": the tool runs
\*            once the home is back and the lease still holds) or, as before,
\*            refuses ("refuse"): the turn stops with the lease still its own,
\*            and the home starts the ask again under it (live-asks.ts advance
\*            for a lease it holds), running the tools that already ran again.
\*   Dedup    the conversation answers a message it already has without a
\*            turn: only once it has a finished reply, a confirmed run being a
\*            message of its own ("answered"), or whenever it has the message
\*            at all ("any": Chats saves it before the turn starts).
\* A run has two tools. The second may run on a check answered a moment ago
\* (live-asks.ts CHECK_FRESH_MS, CHECK_REUSE): Cached is that answer still
\* good, Expire is the bound passing. Access lost while it is good is noticed
\* at the next check past the bound: NoLateExec allows a tool within it,
\* NoLateExecStrict (the Strict config) does not. RevokeSilent is a membership
\* change the room hears of only at the next check, take or hello.
\* Not modelled: a check that waited its 30 s without reaching the room
\* refuses that tool as unreached and the turn ends with that error, its lease
\* kept; like any turn that fails, it is done with an error reply.
EXTENDS Naturals

CONSTANTS Off, Drops, Dedup, Expiry
Guards == {"lease", "fence", "recheck"} \ (IF Off = "all" THEN {"lease", "fence", "recheck"} ELSE {Off})
On(g) == g \in Guards

VARIABLES room, holder, epoch, hUp, hNet, hStage, hEpoch, hFinished, crashes,
          sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted,
          conv, ran, cached, recent, lateStrict, hAttempt, away, briefLapse
vars == <<room, holder, epoch, hUp, hNet, hStage, hEpoch, hFinished, crashes,
          sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted,
          conv, ran, cached, recent, lateStrict, hAttempt, away, briefLapse>>

\* room: waiting (for its home), taken (lease held), unknown (a lease lost
\* with no result), done, gone (taken back by the sender, or cancelled).
\* hStage: idle, took (the turn started), executed (its first tool ran: the
\* request's effect), tooled (its second tool ran), then its result is written.
\* conv: the home's conversation has the message (asked) or its finished reply
\* (answered), for the message of the run the room offers now: a run a person
\* confirmed is a message of its own, so the home's late reply to an earlier
\* run (hAttempt: the confirms its turn started after) answers that one only.
\* ran: a tool ran since the ask last waited after a confirm.
Init ==
  /\ room = "waiting" /\ holder = "none" /\ epoch = 0
  /\ hUp = TRUE /\ hNet = TRUE /\ hStage = "idle" /\ hEpoch = 0
  /\ hFinished = FALSE /\ crashes = 0 /\ sDone = FALSE
  /\ execs = 0 /\ confirmed = 0 /\ member = TRUE /\ changes = 0
  /\ staleWrite = FALSE /\ lateExec = FALSE /\ acted = FALSE
  /\ conv = "none" /\ ran = FALSE /\ cached = FALSE /\ recent = FALSE /\ lateStrict = FALSE /\ hAttempt = 0
  /\ away = "no" /\ briefLapse = FALSE

\* The lease this home process holds is the room's current one.
Holds == room = "taken" /\ holder = "home" /\ epoch = hEpoch

\* The turn starts (chat_send with the ask's id): the conversation keeps the
\* message before the turn runs; one it already answers runs no turn and goes
\* straight to its result.
Skip == IF Dedup = "any" THEN conv # "none" ELSE conv = "answered"
Start ==
  /\ hStage' = IF Skip THEN "tooled" ELSE "took"
  /\ conv' = IF conv = "none" THEN "asked" ELSE conv
  /\ hAttempt' = confirmed

HomeTake ==
  /\ hUp /\ hNet /\ hStage = "idle" /\ ~hFinished /\ room = "waiting"
  /\ Start
  /\ IF On("lease")
       THEN room' = "taken" /\ holder' = "home" /\ epoch' = epoch + 1 /\ hEpoch' = epoch + 1
       ELSE UNCHANGED <<room, holder, epoch, hEpoch>>
  /\ UNCHANGED <<hUp, hNet, hFinished, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted, ran, cached, recent, lateStrict, away, briefLapse>>

\* A home that still holds its lease and is not running its turn (it stopped
\* it itself, Drops = "refuse") starts the ask again under it.
HomeResume ==
  /\ hUp /\ hNet /\ hStage = "idle" /\ ~hFinished /\ Holds
  /\ Start
  /\ UNCHANGED <<room, holder, epoch, hUp, hNet, hEpoch, hFinished, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted, ran, cached, recent, lateStrict, away, briefLapse>>

\* With recheck the home asks the room (so it must be reachable) that the
\* asker may edit and, with a lease, that it still holds it; the room's answer
\* stays good for a moment (cached).
Checked == hNet /\ member /\ (On("lease") => Holds) /\ room # "gone"

\* The first tool runs: the request's effect.
HomeExec ==
  /\ hUp /\ hStage = "took"
  /\ On("recheck") => Checked
  /\ hStage' = "executed" /\ execs' = execs + 1 /\ ran' = TRUE
  /\ lateExec' = (lateExec \/ ~member) /\ lateStrict' = (lateStrict \/ ~member)
  \* the room learns of it from the check (hub/room-asks.ts check: acted)
  /\ acted' = (acted \/ On("recheck"))
  /\ cached' = On("recheck") /\ recent' = FALSE
  /\ UNCHANGED <<room, holder, epoch, hUp, hNet, hEpoch, hFinished, crashes, sDone, confirmed, member, changes, staleWrite, conv, hAttempt, away, briefLapse>>

\* The second tool runs, on a fresh check or on the last one while it is good:
\* access lost meanwhile (recent) is noticed past the bound.
HomeTool ==
  /\ hUp /\ hStage = "executed"
  /\ On("recheck") => (Checked \/ cached)
  /\ hStage' = "tooled"
  /\ lateExec' = (lateExec \/ (~member /\ ~(cached /\ recent)))
  /\ lateStrict' = (lateStrict \/ ~member)
  /\ UNCHANGED <<room, holder, epoch, hUp, hNet, hEpoch, hFinished, crashes, sDone, execs, confirmed, member, changes, staleWrite, acted, conv, ran, cached, recent, hAttempt, away, briefLapse>>

\* The check's answer is no longer good: the bound passed.
Expire == /\ cached /\ cached' = FALSE /\ recent' = FALSE
          /\ UNCHANGED <<room, holder, epoch, hUp, hNet, hStage, hEpoch, hFinished, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted, conv, ran, lateStrict, hAttempt, away, briefLapse>>

\* The turn's result and done reach the room. Without a lease the room takes
\* it while the ask still waits for its home (the code before: done forgets).
HomeWrite ==
  LET valid == IF On("lease") THEN Holds ELSE room = "waiting"
      accepted == IF On("fence") THEN valid ELSE TRUE
  IN /\ hUp /\ hNet /\ hStage = "tooled"
     /\ room' = IF accepted /\ room \in {"waiting", "taken"} THEN "done" ELSE room
     /\ holder' = IF accepted /\ room \in {"waiting", "taken"} THEN "none" ELSE holder
     /\ staleWrite' = (staleWrite \/ (accepted /\ ~valid))
     /\ hStage' = "idle" /\ hFinished' = TRUE
     /\ conv' = IF Dedup = "any" \/ hAttempt = confirmed THEN "answered" ELSE conv
     \* done forgets the ask; a result refused leaves it as it was
     /\ acted' = IF accepted /\ room \in {"waiting", "taken"} THEN FALSE ELSE acted
     /\ UNCHANGED <<epoch, hUp, hNet, hEpoch, crashes, sDone, execs, confirmed, member, changes, lateExec, ran, cached, recent, lateStrict, hAttempt, away, briefLapse>>

\* A home whose lease ended (cancelled, taken over, unknown) gives up the turn
\* before its next tool runs; what it wrote is set aside.
HomeAbandon ==
  /\ hUp /\ hNet /\ hStage \in {"took", "executed"} /\ ~(IF On("lease") THEN Holds ELSE room = "waiting")
  /\ hStage' = "idle" /\ hFinished' = TRUE
  /\ UNCHANGED <<room, holder, epoch, hUp, hNet, hEpoch, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted, conv, ran, cached, recent, lateStrict, hAttempt, away, briefLapse>>

\* Drops = "refuse": a tool's check that cannot reach the room stops the turn,
\* with the lease still the home's (the code before review). Its turn ended
\* with an error, so the conversation has no finished reply.
HomeDropRefuse ==
  /\ Drops = "refuse" /\ On("recheck")
  /\ hUp /\ ~hNet /\ hStage \in {"took", "executed"} /\ ~cached
  /\ hStage' = "idle"
  /\ UNCHANGED <<room, holder, epoch, hUp, hNet, hEpoch, hFinished, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted, conv, ran, cached, recent, lateStrict, hAttempt, away, briefLapse>>

\* SIGKILL: the process's memory is gone; the room sees its socket close.
Crash ==
  /\ hUp /\ crashes < 1
  /\ hUp' = FALSE /\ hNet' = FALSE /\ hFinished' = FALSE /\ hEpoch' = 0
  \* The device still has the running conversation after the tool, or
  \* its completed reply (the last tool and local save here are one step).
  /\ hStage' = CASE hStage = "executed" -> "diskRunning"
                   [] hStage = "tooled" -> "diskReply"
                   [] OTHER -> "idle"
  /\ crashes' = crashes + 1 /\ cached' = FALSE /\ recent' = FALSE
  /\ UNCHANGED <<room, holder, epoch, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted, conv, ran, lateStrict, hAttempt, briefLapse>>
  /\ away' = "short"

\* A new process joins. With a lease, the room sees its earlier take never
\* finished: the outcome is unknown when anything was done under it (a tool
\* checked, a change landed), never replayed; else it waits again.
Lapsed == IF acted THEN "unknown" ELSE "waiting"
Restart ==
  /\ ~hUp /\ hUp' = TRUE /\ hNet' = TRUE
  /\ IF On("lease") /\ room = "taken" /\ holder = "home"
       THEN room' = Lapsed /\ holder' = "none"
       ELSE UNCHANGED <<room, holder, hAttempt>>
  \* A durable run marker (CopyKeep.beginRun) holds both until
  \* Fences.recover measures against the room's joined shadow.
  /\ hStage' = IF hStage \in {"diskRunning","diskReply"}
                 THEN IF Off = "marker" THEN "unowned" ELSE "held"
                 ELSE "idle"
  /\ UNCHANGED <<epoch, hEpoch, hFinished, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted, conv, ran, cached, recent, lateStrict, hAttempt, briefLapse>>
  /\ away' = "no"

\* The first scan after joining precedes both a new take and any
\* ordinary upload. Without the marker a stale file goes as personal.
Recover ==
  /\ hUp /\ hNet /\ hStage = "held"
  /\ hStage' = "idle"
  /\ UNCHANGED <<room, holder, epoch, hUp, hNet, hEpoch, hFinished, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted, conv, ran, cached, recent, lateStrict, hAttempt, away, briefLapse>>
FirstScan ==
  /\ hUp /\ hNet /\ (hStage = "unowned" \/ (hStage = "held" /\ Off = "order"))
  /\ hStage' = "idle"
  /\ staleWrite' = (staleWrite \/ room = "unknown")
  /\ UNCHANGED <<room, holder, epoch, hUp, hNet, hEpoch, hFinished, crashes, sDone, execs, confirmed, member, changes, lateExec, acted, conv, ran, cached, recent, lateStrict, hAttempt, away, briefLapse>>

Drop == /\ hUp /\ hNet /\ hNet' = FALSE
        /\ UNCHANGED <<room, holder, epoch, hUp, hStage, hEpoch, hFinished, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted, conv, ran, cached, recent, lateStrict, hAttempt, briefLapse>>
        /\ away' = "short"
Rejoin == /\ hUp /\ ~hNet /\ hNet' = TRUE
          /\ UNCHANGED <<room, holder, epoch, hUp, hStage, hEpoch, hFinished, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted, conv, ran, cached, recent, lateStrict, hAttempt, briefLapse>>
          /\ away' = "no"

\* The sender sees its home offline and carries a waiting ask into a turn of
\* its own (an API engine on this copy): its tool runs here.
SenderTakeBack ==
  /\ ~hNet /\ ~sDone /\ member /\ room = "waiting"
  /\ room' = "gone" /\ holder' = "sender" /\ sDone' = TRUE
  /\ execs' = execs + 1
  /\ UNCHANGED <<epoch, hUp, hNet, hStage, hEpoch, hFinished, crashes, confirmed, member, changes, staleWrite, lateExec, acted, conv, ran, cached, recent, lateStrict, hAttempt, away, briefLapse>>

\* A person declares a silent holder's outcome unknown (`giveup`). Only with a
\* lease is there a taken ask to declare.
GiveUp ==
  /\ room = "taken" /\ ~hNet
  /\ room' = Lapsed /\ holder' = "none"
  /\ UNCHANGED <<epoch, hUp, hNet, hStage, hEpoch, hFinished, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted, conv, ran, cached, recent, lateStrict, hAttempt, away, briefLapse>>

\* The holder has been away past the lease's time (LEASE_MS, hub/room-asks.ts).
AwayLong == /\ ~hNet /\ away = "short" /\ away' = "long"
            /\ UNCHANGED <<room, holder, epoch, hUp, hNet, hStage, hEpoch, hFinished, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted, conv, ran, cached, recent, lateStrict, hAttempt, briefLapse>>

\* The room ends a silent holder's lease by itself. Expiry = "away": once its
\* device has been away the lease's time (`away`, noted when its last socket
\* closed). Expiry = "taken" (the code before): once that time passed since the
\* take, so a run longer than that loses its lease on any drop at all.
LeaseExpire ==
  /\ room = "taken" /\ ~hNet
  /\ Expiry = "taken" \/ away = "long"
  /\ room' = Lapsed /\ holder' = "none"
  /\ briefLapse' = (briefLapse \/ away # "long")
  /\ UNCHANGED <<epoch, hUp, hNet, hStage, hEpoch, hFinished, crashes, sDone, execs, confirmed, member, changes, staleWrite, lateExec, acted, conv, ran, cached, recent, lateStrict, hAttempt, away>>

\* The person looked at the conversation and commits and asks for it again: a
\* message of its own (Dedup = "answered"), or the same one (Dedup = "any").
Confirm ==
  /\ room = "unknown" /\ confirmed < 1
  /\ room' = "waiting" /\ confirmed' = confirmed + 1
  /\ hFinished' = FALSE /\ acted' = FALSE /\ ran' = FALSE
  /\ conv' = IF Dedup = "any" THEN conv ELSE "none"
  /\ UNCHANGED <<holder, epoch, hUp, hNet, hStage, hEpoch, crashes, sDone, execs, member, changes, staleWrite, lateExec, cached, recent, lateStrict, hAttempt, away, briefLapse>>

\* The asker leaves the organization: the room cancels what it keeps for them.
Revoke ==
  /\ member /\ changes < 2
  /\ member' = FALSE /\ changes' = changes + 1 /\ recent' = cached
  /\ room' = IF room \in {"waiting", "taken", "unknown"} THEN "gone" ELSE room
  /\ holder' = IF room \in {"waiting", "taken", "unknown"} THEN "none" ELSE holder
  /\ UNCHANGED <<epoch, hUp, hNet, hStage, hEpoch, hFinished, crashes, sDone, execs, confirmed, staleWrite, lateExec, acted, conv, ran, cached, lateStrict, hAttempt, away, briefLapse>>

\* The asker leaves and the room's notice is lost: the room hears of it only at
\* the next check, take or hello (room-asks.ts verify).
RevokeSilent ==
  /\ member /\ changes < 2
  /\ member' = FALSE /\ changes' = changes + 1 /\ recent' = cached
  /\ UNCHANGED <<room, holder, epoch, hUp, hNet, hStage, hEpoch, hFinished, crashes, sDone, execs, confirmed, staleWrite, lateExec, acted, conv, ran, cached, lateStrict, hAttempt, away, briefLapse>>

Restore ==
  /\ ~member /\ changes < 2
  /\ member' = TRUE /\ changes' = changes + 1
  /\ UNCHANGED <<room, holder, epoch, hUp, hNet, hStage, hEpoch, hFinished, crashes, sDone, execs, confirmed, staleWrite, lateExec, acted, conv, ran, cached, recent, lateStrict, hAttempt, away, briefLapse>>

Next ==
  \/ HomeTake \/ HomeResume \/ HomeExec \/ HomeTool \/ Expire \/ HomeWrite \/ HomeAbandon \/ HomeDropRefuse
  \/ Crash \/ Restart \/ Recover \/ FirstScan \/ Drop \/ Rejoin \/ AwayLong \/ LeaseExpire
  \/ SenderTakeBack \/ GiveUp \/ Confirm \/ Revoke \/ RevokeSilent \/ Restore

\* Every execution past the first is one a person confirmed.
Once == execs <= 1 + confirmed
\* The room never takes a result from an executor that no longer holds the ask.
NoStaleWrite == ~staleWrite
\* No tool runs for an asker who may not edit, past the bound a check's answer
\* is reused within (a tool on a fresh answer, or on one from before the change).
NoLateExec == ~lateExec
\* No tool at all once the asker may not edit: the bound made explicit (Strict).
NoLateExecStrict == ~lateStrict
\* An ask offered to run (again) carries no execution the person did not confirm.
Surfaced == room = "waiting" => execs <= confirmed
\* A request the room completes ran (since a person last confirmed it): never
\* done on the strength of a conversation that only had the message.
DoneRan == room = "done" => ran
\* The room never ends a lease by itself while its holder was only briefly away.
NoBriefLapse == ~briefLapse
Spec == Init /\ [][Next]_vars
=========================================================================
