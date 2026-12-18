------------------------------ MODULE TurnPin ------------------------------
\* A built-in chat turn pins the versions it wrote (mcp/server.ts, issue #2043).
\* The turn writes compositions with its own file tools; nothing records them
\* until it settles (ops/history.ts settle). link { compare } first settles the
\* turn's files as its commit, under the project's lock (settleLocked); the lock
\* is then released and the link operation pins each composition
\* (ops/registry/presence.ts comparison): it reads the history's head and the
\* file again, pins the head when the file holds the head's bytes, and otherwise
\* names the live file ("now"), which link refuses (ops/registry/cloud.ts).
\* Another writer's operation records pending files first, then its own change
\* (history.around), atomically under the lock, so it may commit between the
\* settle and the pin. The turn waits for its link call: it writes nothing and
\* does not end meanwhile. The turn's end settles whatever is left. Files are
\* abstracted to one value per composition; who a commit names, a second turn
\* writing with file tools, the room and other copies are outside it.
EXTENDS Naturals, Sequences, FiniteSets

\* Fault = "noSettle": link pins without settling first, as before #2043.
CONSTANTS Dirs, MaxValue, Fault
VARIABLES disk, commits, pins, stage, ask, asked, last, n
vars == <<disk, commits, pins, stage, ask, asked, last, n>>

Latest == commits[Len(commits)]
Record == IF disk # Latest THEN Append(commits, disk) ELSE commits

Init ==
  /\ disk = [d \in Dirs |-> 0] /\ commits = <<[d \in Dirs |-> 0]>>
  /\ pins = {} /\ stage = "turn" /\ ask = "none" /\ asked = {} /\ last = "none" /\ n = 0

\* The turn writes a composition with its own file tools.
Write(d) ==
  /\ stage = "turn" /\ ask = "none" /\ n < MaxValue
  /\ n' = n + 1 /\ disk' = [disk EXCEPT ![d] = n']
  /\ UNCHANGED <<commits, pins, stage, ask, asked, last>>

\* Another writer's operation, at any time: during the turn, between the
\* link's settle and its pin, or after the turn.
Other(d) ==
  /\ n < MaxValue
  /\ n' = n + 1
  /\ disk' = [disk EXCEPT ![d] = n']
  /\ commits' = Append(Record, disk')
  /\ UNCHANGED <<pins, stage, ask, asked, last>>

\* The turn calls link { compare } on some of its compositions.
Ask(S) ==
  /\ stage = "turn" /\ ask = "none" /\ S # {}
  /\ ask' = "asked" /\ asked' = S
  /\ UNCHANGED <<disk, commits, pins, stage, last, n>>

\* The MCP server settles the turn's files under the lock (the guard).
Settle ==
  /\ ask = "asked" /\ ask' = "settled"
  /\ commits' = IF Fault = "noSettle" THEN commits ELSE Record
  /\ UNCHANGED <<disk, pins, stage, asked, last, n>>

\* link runs after the lock is released: each composition pinned at the head
\* if the file holds its bytes, else "now", and then the whole link is refused.
Answer ==
  /\ ask = "settled" /\ ask' = "none" /\ asked' = {}
  /\ IF \A d \in asked : disk[d] = Latest[d]
       THEN /\ pins' = pins \cup {<<d, Len(commits), disk[d]>> : d \in asked}
            /\ last' = "pinned"
       ELSE /\ last' = "refused" /\ UNCHANGED pins
  /\ UNCHANGED <<disk, commits, stage, n>>

\* The turn's end settles what is left.
End ==
  /\ stage = "turn" /\ ask = "none" /\ stage' = "ended"
  /\ commits' = Record
  /\ UNCHANGED <<disk, pins, ask, asked, last, n>>

Next ==
  \/ \E d \in Dirs : Write(d) \/ Other(d)
  \/ \E S \in SUBSET Dirs : Ask(S)
  \/ Settle \/ Answer \/ End
\* A link call, once made, runs to its answer.
Spec == Init /\ [][Next]_vars /\ WF_vars(Settle) /\ WF_vars(Answer)

\* A pin names a saved version whose content is what it names: the turn's own
\* commit, or another writer's later one that holds those bytes.
PinStable == \A p \in pins : p[2] \in 1..Len(commits) /\ commits[p[2]][p[1]] = p[3]
\* Every commit changes something: the turn's files are recorded once.
NoEmpty == \A k \in 2..Len(commits) : commits[k] # commits[k - 1]
\* Once the turn ended, nothing it wrote is left unrecorded.
EndSettled == stage = "ended" => disk = Latest
\* A pin the turn asks for, after it wrote or not, is answered with its versions.
PinAnswered == [](ask = "asked" => <>(ask = "none" /\ last = "pinned"))
=============================================================================
