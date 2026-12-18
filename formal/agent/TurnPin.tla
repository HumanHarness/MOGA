------------------------------ MODULE TurnPin ------------------------------
\* A built-in chat turn pins the versions it wrote (mcp/server.ts, issue #2043).
\* The turn writes compositions with its own file tools; nothing records them
\* until it settles (ops/history.ts settle). link { compare } settles the
\* turn's files as its commit and pins those versions; the turn's end settles
\* whatever is left. Another writer's operation records pending files first,
\* then its own change (history.around). Files are abstracted to one value per
\* composition; who a commit names, the room and other copies are outside it.
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS Dirs, MaxValue, Fault
VARIABLES disk, commits, pins, stage, start, n
vars == <<disk, commits, pins, stage, start, n>>

Latest == commits[Len(commits)]
\* What a pin shows: version 0 is the live file ("now"), any other a commit.
Shows(d, k) == IF k = 0 THEN disk[d] ELSE commits[k][d]
Record == IF disk # Latest THEN Append(commits, disk) ELSE commits

Init ==
  /\ disk = [d \in Dirs |-> 0] /\ commits = <<[d \in Dirs |-> 0]>>
  /\ pins = {} /\ stage = "turn" /\ start = [d \in Dirs |-> 0] /\ n = 0

\* The turn writes a composition with its own file tools.
Write(d) ==
  /\ stage = "turn" /\ n < MaxValue
  /\ n' = n + 1 /\ disk' = [disk EXCEPT ![d] = n']
  /\ UNCHANGED <<commits, pins, stage, start>>

\* Another writer's operation, during the turn or after it.
Other(d) ==
  /\ n < MaxValue
  /\ n' = n + 1
  /\ disk' = [disk EXCEPT ![d] = n']
  /\ commits' = Append(Record, disk')
  /\ UNCHANGED <<pins, stage, start>>

\* link { compare } on the turn's compositions. Guarded: the turn's files are
\* settled first and the versions pinned are that head.
Pin(S) ==
  /\ stage = "turn" /\ S # {}
  /\ IF Fault = "pinNow"
       THEN /\ pins' = pins \cup {<<d, IF disk[d] = Latest[d] THEN Len(commits) ELSE 0, disk[d]>> : d \in S}
            /\ UNCHANGED commits
       ELSE /\ commits' = Record
            /\ pins' = pins \cup {<<d, Len(commits'), disk[d]>> : d \in S}
  /\ UNCHANGED <<disk, stage, start, n>>

\* The turn's end settles what is left. staleEnd compares with the files as the
\* turn found them instead of the history's head.
End ==
  /\ stage = "turn" /\ stage' = "ended"
  /\ commits' = IF Fault = "staleEnd"
                  THEN IF disk # start THEN Append(commits, disk) ELSE commits
                  ELSE Record
  /\ UNCHANGED <<disk, pins, start, n>>

Next == (\E d \in Dirs : Write(d) \/ Other(d)) \/ (\E S \in SUBSET Dirs : Pin(S)) \/ End
Spec == Init /\ [][Next]_vars

\* A pin always shows what the turn had written when it pinned, whatever comes after.
PinStable == \A p \in pins : Shows(p[1], p[2]) = p[3]
\* Every commit changes something: the turn's files are recorded once.
NoEmpty == \A k \in 2..Len(commits) : commits[k] # commits[k - 1]
\* Once the turn ended, nothing it wrote is left unrecorded.
EndSettled == stage = "ended" => disk = Latest
=============================================================================
