---------------------------- MODULE Save ----------------------------
\* Private snapshot promotion (hub/projects.ts save, hub/room-meta.ts).
\* A pending upload can race a live conversion or another copy's private
\* save. One serialized room turn checks the base and project support and
\* promotes the snapshot. Opening reads the last snapshot actually promoted.
\* Manifest validation, chunks, quota, authorization and public links are
\* outside this model. Support is declared by the caller, never inferred
\* from its upload. A backup may carry files its client cannot edit.
CONSTANT Policy
Features == {"projectFiles", "projectSources"}
Needs == SUBSET Features

VARIABLES live, latest, pending, missed, openedBad
vars == <<live, latest, pending, missed, openedBad>>
Idle == [active |-> FALSE, support |-> {}, stale |-> FALSE, checked |-> FALSE]
Snapshot(files, bad) == [needs |-> files, bad |-> bad]

Init ==
  /\ live = {}
  /\ latest = Snapshot({}, FALSE)
  /\ pending = Idle
  /\ missed = FALSE
  /\ openedBad = FALSE

\* A project in the room can change before a new private snapshot exists.
ConvertLive ==
  /\ live' \in Needs
  /\ UNCHANGED <<latest, pending, missed, openedBad>>

\* Read the current base before sending a manifest. A request without a
\* base has the same effect on this check as a forced save.
BeginSave ==
  /\ ~pending.active
  /\ \E client \in Needs :
       pending' = [active |-> TRUE, support |-> client, stale |-> FALSE,
                   checked |-> (live \cup latest.needs) \subseteq client]
  /\ UNCHANGED <<live, latest, missed, openedBad>>

\* A second, fully capable writer saves from the latest base. The two copies
\* need not be at the same stage of conversion. Only base equality matters.
ModernSave ==
  /\ \E files \in Needs : latest' = Snapshot(files, FALSE)
  /\ pending' = [pending EXCEPT !.stale = pending.active]
  /\ UNCHANGED <<live, missed, openedBad>>

Allowed(force) ==
  LET supports == (live \cup latest.needs) \subseteq pending.support IN
    /\ (~pending.stale \/ force)
    /\ CASE Policy = "current" -> supports
         [] Policy = "before" -> TRUE
         [] Policy = "requireNew" -> pending.support = Features
         [] Policy = "early" -> pending.checked
         [] Policy = "liveOnly" -> live \subseteq pending.support
         [] Policy = "forceBypass" -> supports \/ (force /\ pending.stale)

Save(force) ==
  /\ pending.active
  /\ LET missing == \E f \in Features :
           f \notin pending.support /\ (f \in live \/ f \in latest.needs)
         stale == pending.stale /\ ~force
     IN /\ \E files \in Needs :
             latest' = IF Allowed(force) THEN Snapshot(files, missing \/ stale) ELSE latest
        \* Detect rejecting a valid save, including a 0.3 client on legacy JSON.
        /\ missed' = (~Allowed(force) /\ ~missing /\ ~stale)
  /\ pending' = Idle
  /\ UNCHANGED <<live, openedBad>>

OpenLatest ==
  /\ openedBad' = latest.bad
  /\ UNCHANGED <<live, latest, pending, missed>>

Next == BeginSave \/ ConvertLive \/ ModernSave \/ Save(FALSE) \/ Save(TRUE) \/ OpenLatest
Compatible == ~openedBad
AcceptValid == ~missed
Spec == Init /\ [][Next]_vars
====================================================================
