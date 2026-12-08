----------------------------- MODULE Move -----------------------------
\* Moving a cloud project to another space (cloud_move, docs/decisions/hub.md#project-rooms) while copies of it are open
\* and linking media files, with the Worker cut off at any step and the move tried again, or the project deleted after.
\* The room's record says whose it is (hub/room-meta.ts); a room message linking a media file's chunks reads it, then
\* links them in that space. The move runs in the room: it copies the project's scopes from space A to space B, says B,
\* then lets A go. Two guards, each a constant so a config can turn one off and show what it is for:
\*   Turn    the move runs in the room's turn (Room.turn): no message of a copy, and no deletion, runs between its steps
\*   Intent  the record names every other space that may hold the project (`also`): B before anything is copied
\*           there, A once it says B, until A lets go. A move tried again finishes letting go, and a deletion after a
\*           move cut off half way lets go of both spaces
\* A cloud save (hub/room-meta.ts MetaCore.save) links its snapshot's chunks in the space the record names, and the
\* project then uses them. A third guard:
\*   SaveTurn the save reads whose it is and links its chunks in one step of the room's turn, never between a move's
\*           steps or after the record says deleting (without it, the Worker reads the owner and links later)
EXTENDS FiniteSets, Naturals

CONSTANTS Chunks, Turn, Intent, SaveTurn, MaxTries

Spaces == {"A", "B"}
Running == {"intent", "export", "link", "owner", "unlink"}

VARIABLES owner, also, hold, uses, flight, pc, snap, life, tries, saving

vars == <<owner, also, hold, uses, flight, pc, snap, life, tries, saving>>

Init ==
  /\ owner = "A"
  /\ also = {}
  /\ hold = [s \in Spaces |-> {}]
  /\ uses = {}
  /\ flight = "idle"
  /\ pc = "idle"
  /\ snap = {}
  /\ life = "live"
  /\ tries = 0
  /\ saving = "idle"

\* the room is not in the middle of a move (with Turn, nothing else runs until it ends or is cut off)
Quiet == Turn => pc \notin Running

\* a copy's change naming a new media file: the room reads whose the project is (Room.store.bytes) ...
Check ==
  /\ life = "live" /\ flight = "idle" /\ Quiet
  /\ flight' = owner
  /\ UNCHANGED <<owner, also, hold, uses, pc, snap, life, tries, saving>>

\* ... and links its chunks in that space, in the same message
Link(k) ==
  /\ flight # "idle"
  /\ hold' = [hold EXCEPT ![flight] = @ \cup {k}]
  /\ uses' = uses \cup {k}
  /\ flight' = "idle"
  /\ UNCHANGED <<owner, also, pc, snap, life, tries, saving>>

\* a save in the room's turn: whose it is read and its chunks linked there at once, while the project is live
Save(k) ==
  /\ SaveTurn /\ life = "live" /\ Quiet /\ flight = "idle"
  /\ hold' = [hold EXCEPT ![owner] = @ \cup {k}]
  /\ uses' = uses \cup {k}
  /\ UNCHANGED <<owner, also, flight, pc, snap, life, tries, saving>>

\* without it: the Worker reads whose the project is (as it read the project's row) ...
SaveRead ==
  /\ ~SaveTurn /\ life = "live" /\ saving = "idle"
  /\ saving' = owner
  /\ UNCHANGED <<owner, also, hold, uses, flight, pc, snap, life, tries>>

\* ... and links the save's chunks in that space later, whatever happened between
SaveLink(k) ==
  /\ saving # "idle"
  /\ hold' = [hold EXCEPT ![saving] = @ \cup {k}]
  /\ uses' = uses \cup {k}
  /\ saving' = "idle"
  /\ UNCHANGED <<owner, also, flight, pc, snap, life, tries>>

\* the owner moves it to B (again, after a move cut off): a project already in B lets go of what other spaces still hold
Begin ==
  /\ pc \in {"idle", "crashed"} /\ tries < MaxTries /\ life = "live"
  /\ Turn => flight = "idle"
  /\ tries' = tries + 1
  /\ pc' = IF owner = "B" THEN "unlink" ELSE "intent"
  /\ UNCHANGED <<owner, also, hold, uses, flight, snap, life, saving>>

\* the record says B may hold it too, before B holds anything
Say ==
  /\ pc = "intent"
  /\ also' = IF Intent THEN also \cup {"B"} ELSE also
  /\ pc' = "export"
  /\ UNCHANGED <<owner, hold, uses, flight, snap, life, tries, saving>>

Export ==
  /\ pc = "export"
  /\ snap' = hold["A"]
  /\ pc' = "link"
  /\ UNCHANGED <<owner, also, hold, uses, flight, life, tries, saving>>

LinkTo ==
  /\ pc = "link"
  /\ hold' = [hold EXCEPT !["B"] = @ \cup snap]
  /\ pc' = "owner"
  /\ UNCHANGED <<owner, also, uses, flight, snap, life, tries, saving>>

\* the record says B, and A to let go
SetOwner ==
  /\ pc = "owner"
  /\ owner' = "B"
  /\ also' = IF Intent THEN (also \ {"B"}) \cup {"A"} ELSE also
  /\ pc' = "unlink"
  /\ UNCHANGED <<hold, uses, flight, snap, life, tries, saving>>

\* every space but its owner lets go of it (with Intent, those the record names; without, the one it came from), and
\* the record forgets them
UnlinkFrom ==
  /\ pc = "unlink"
  /\ hold' = [s \in Spaces |-> IF s # owner /\ (s \in also \/ ~Intent) THEN {} ELSE hold[s]]
  /\ also' = {}
  /\ pc' = "done"
  /\ UNCHANGED <<owner, uses, flight, snap, life, tries, saving>>

\* the Worker or a space is cut off: the move stops where it is
Crash ==
  /\ pc \in Running
  /\ pc' = "crashed"
  /\ UNCHANGED <<owner, also, hold, uses, flight, snap, life, tries, saving>>

\* the owner deletes it (Delete.tla): the record says deleting in the room's turn ...
Mark ==
  /\ life = "live" /\ Quiet /\ (Turn => flight = "idle")
  /\ life' = "deleting"
  /\ UNCHANGED <<owner, also, hold, uses, flight, pc, snap, tries, saving>>

\* ... then every space it may be in lets go of it: its owner's, and those its record names
LetGo ==
  /\ life = "deleting"
  /\ hold' = [s \in Spaces |-> IF s = owner \/ s \in also THEN {} ELSE hold[s]]
  /\ life' = "gone"
  /\ UNCHANGED <<owner, also, uses, flight, pc, snap, tries, saving>>

Next ==
  \/ Check \/ \E k \in Chunks : Link(k)
  \/ \E k \in Chunks : Save(k) \/ SaveLink(k)
  \/ SaveRead
  \/ Begin \/ Say \/ Export \/ LinkTo \/ SetOwner \/ UnlinkFrom \/ Crash
  \/ Mark \/ LetGo

Spec == Init /\ [][Next]_vars

\* safety: every chunk the room's files point at is held by a space (the sweep never takes bytes in use)
Held == life # "gone" => uses \subseteq hold["A"] \cup hold["B"]
\* safety: a move done leaves the project counted in its new space alone
Counted == pc = "done" /\ life = "live" => hold["A"] = {} /\ uses \subseteq hold["B"]
\* safety: a deleted project is held by no space (its quota comes back)
NoLeak == life = "gone" => hold["A"] \cup hold["B"] = {}
=============================================================================
