---------------------------- MODULE MultiFile ----------------------------
\* #1619: one two-file inverse under the project lock. A stops between
\* replacements or after the history append. B can publish an overlapping
\* change. A can lose its answer, restart, replay, and open a fresh copy.
\* Each file stands for a single field. Reversal.tla covers field overlap.
EXTENDS Naturals
CONSTANT Policy
Files == {1,2}
Initial == <<1,1>>
VARIABLES phase, disk, replaced, committed, external, room, peer, count, lost, fresh
vars == <<phase,disk,replaced,committed,external,room,peer,count,lost,fresh>>

Init ==
  /\ phase = "writing" /\ disk = Initial /\ replaced = {}
  /\ committed = FALSE /\ external = 0
  /\ room = Initial /\ peer = 0 /\ count = 0 /\ lost = FALSE /\ fresh = Initial

Replace(f) ==
  /\ phase = "writing" /\ f \notin replaced
  /\ disk' = [disk EXCEPT ![f] = 0]
  /\ replaced' = replaced \cup {f}
  /\ UNCHANGED <<phase,committed,external,room,peer,count,lost,fresh>>

Append ==
  /\ phase = "writing" /\ replaced = Files
  /\ committed' = TRUE /\ phase' = "written"
  /\ UNCHANGED <<disk,replaced,external,room,peer,count,lost,fresh>>

Crash ==
  /\ phase \in {"writing","written"}
  /\ phase' = "down"
  /\ UNCHANGED <<disk,replaced,committed,external,room,peer,count,lost,fresh>>

\* A direct edit on disk after a crash, distinct from a peer change in the
\* room. Check its survival at the next lock, before the external edit is
\* checkpointed and sent as a separate step.
EditDisk(f) ==
  /\ phase = "down" /\ external = 0
  /\ disk' = [disk EXCEPT ![f] = 3] /\ external' = f
  /\ UNCHANGED <<phase,replaced,committed,room,peer,count,lost,fresh>>

Recover ==
  /\ phase = "down"
  /\ disk' = [f \in Files |->
       IF Policy # "forget" /\ ~committed /\ f \in replaced
            /\ (disk[f] = 0 \/ Policy = "blind") THEN Initial[f] ELSE disk[f]]
  /\ phase' = "recovered"
  /\ UNCHANGED <<replaced,committed,external,room,peer,count,lost,fresh>>

Peer(f) ==
  /\ peer = 0 /\ phase \notin {"answered","joined"}
  /\ peer' = f /\ room' = [room EXCEPT ![f] = 2]
  /\ UNCHANGED <<phase,disk,replaced,committed,external,count,lost,fresh>>

Send ==
  /\ phase \in {"written","recovered"} /\ committed /\ external = 0
  /\ phase' = "pending"
  /\ UNCHANGED <<disk,replaced,committed,external,room,peer,count,lost,fresh>>

\* The room saves the guarded fields and the sequence number together.
Deliver ==
  /\ phase = "pending" /\ phase' = "accepted"
  /\ IF count = 0 \/ Policy = "duplicate"
     THEN /\ count' = count + 1
          /\ room' = [f \in Files |-> IF f = peer THEN room[f] ELSE 0]
     ELSE UNCHANGED <<count,room>>
  /\ UNCHANGED <<disk,replaced,committed,external,peer,lost,fresh>>

Restart ==
  /\ phase = "accepted" /\ ~lost
  /\ lost' = TRUE /\ phase' = "pending"
  /\ UNCHANGED <<disk,replaced,committed,external,room,peer,count,fresh>>

Answer ==
  /\ phase = "accepted" /\ phase' = "answered" /\ disk' = room
  /\ UNCHANGED <<replaced,committed,external,room,peer,count,lost,fresh>>

Join ==
  /\ phase = "answered" /\ phase' = "joined" /\ fresh' = room
  /\ UNCHANGED <<disk,replaced,committed,external,room,peer,count,lost>>

Next == Append \/ Crash \/ Recover \/ Send \/ Deliver \/ Restart \/ Answer \/ Join
        \/ (\E f \in Files : Replace(f) \/ EditDisk(f) \/ Peer(f))

Atomic == phase = "recovered" =>
  \A f \in Files : disk[f] = (IF f = external THEN 3 ELSE IF committed THEN 0 ELSE 1)
Once == count <= 1
Intent == \A f \in Files : room[f] = (IF f = peer THEN 2 ELSE IF count > 0 THEN 0 ELSE 1)
Agree == phase = "joined" => (fresh = room /\ disk = fresh /\ count = 1)
NoLostAnswer == ~(phase = "joined" /\ peer # 0 /\ lost)
Spec == Init /\ [][Next]_vars
=========================================================================
