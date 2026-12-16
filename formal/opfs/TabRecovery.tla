----------------------------- MODULE TabRecovery -----------------------------
EXTENDS Naturals
CONSTANT Fault
\* One open live copy of account A, one file edited up to twice, a second
\* tab changing sign-in, and the room promoting or demoting this copy.
\* An open tab keeps unsaved bytes in memory. No crash durability is assumed
\* for bytes OPFS never accepted. Actor isolation begins on session delivery.
VARIABLES disk, profile, seen, refreshing, linked, reader, sent, crossed,
          latest, saved, attempts, queue
account == <<disk, profile, seen, refreshing, linked>>
room == <<reader, sent, crossed>>
file == <<latest, saved, attempts, queue>>
vars == <<account,room,file>>
Init ==
  /\ disk = "A" /\ profile = "A" /\ seen = "A"
  /\ refreshing = FALSE /\ linked = TRUE
  /\ reader = FALSE /\ sent = 0 /\ crossed = FALSE
  /\ latest = 0 /\ saved = 0 /\ attempts = 0 /\ queue = "idle"

\* The other tab signs in or out. web/src/store.ts mirrorSession under the
\* OPFS lock replaces the record whole. A refresh may still be in flight.
Switch ==
  /\ disk' \in {"A","B","none"}
  /\ profile' = disk'
  /\ UNCHANGED <<seen,refreshing,linked,room,file>>
StartRefresh ==
  /\ seen = "A"
  /\ refreshing' = TRUE
  /\ UNCHANGED <<disk,profile,seen,linked,room,file>>
FinishRefresh ==
  /\ refreshing
  /\ refreshing' = FALSE
  /\ profile' = IF Fault = "merge" THEN "A" ELSE profile
  /\ UNCHANGED <<disk,seen,linked,room,file>>
\* web/src/moga.ts written, ops/live-sync.ts syncAccountChanged. No
\* acknowledgement or change of account discards a pending local edit.
Hear ==
  /\ seen' = disk
  /\ linked' = (disk = "A" \/ Fault = "reuse")
  /\ UNCHANGED <<disk,profile,refreshing,room,file>>
Role ==
  /\ reader' = ~reader
  /\ UNCHANGED <<account,sent,crossed,file>>
\* ops/live-copy.ts flush after a change or a return to editor.
Send ==
  /\ linked /\ (~reader \/ Fault = "ignore") /\ sent < latest
  /\ sent' = latest
  /\ crossed' = (seen # "A" \/ reader)
  /\ UNCHANGED <<account,reader,file>>
\* A write observed by web/src/node/fs.ts. A new write replaces an older one.
Edit ==
  /\ linked /\ ~reader /\ latest < 2
  /\ latest' = latest + 1
  /\ queue' = "ready"
  /\ UNCHANGED <<account,room,saved,attempts>>
\* web/src/store.ts failed(), TRIES = 3. No retries every second once parked.
Full ==
  /\ queue = "ready"
  /\ attempts' = IF attempts = 2 THEN 0 ELSE attempts + 1
  /\ queue' = IF attempts # 2 THEN "ready" ELSE IF Fault = "drop" THEN "idle" ELSE "parked"
  /\ UNCHANGED <<account,room,latest,saved>>
Resume ==
  /\ queue = "parked"
  /\ queue' = "ready"
  /\ UNCHANGED <<account,room,latest,saved,attempts>>
Mirror ==
  /\ queue = "ready"
  /\ saved' = latest /\ attempts' = 0 /\ queue' = "idle"
  /\ UNCHANGED <<account,room,latest>>

Next == Switch \/ StartRefresh \/ FinishRefresh \/ Hear \/ Role \/ Send
        \/ Edit \/ Full \/ Resume \/ Mirror
Spec == Init /\ [][Next]_vars
WholeSession == disk = profile
OnlyEditor == ~crossed
Recoverable == latest = saved \/ queue \in {"ready","parked"}
=============================================================================
