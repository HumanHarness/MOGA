---------------------------- MODULE Delete ----------------------------
\* Deleting a cloud project while copies of it are open and editing (docs/decisions/sync.md#delete). The project's life
\* (hub/project-life.ts: live -> deleting -> gone) is its room's record (hub/room-meta.ts), which the room reads to let a
\* copy in and to link a media file, and the Worker reads to save; its space's list keeps a row for it (`index`,
\* hub/space-projects.ts), hidden while it is deleted and dropped at the end. A copy's room message that links a media
\* file's chunks reads the record first, then links them in the owner's space: two steps another request can run
\* between. A save the owner started before the deletion writes the record last: it read it live first. Five guards,
\* each a constant so a config can turn one off and show what it is for:
\*   Tombstone  the room's record says deleting before anything is let go, and a link reads it
\*   Purge      the room is told: its sockets close with "deleted", its storage is emptied
\*   Serial     the room's asks (the record, the purge) wait their turn behind a message already under way (Room.turn)
\*   Fence      a hello to a room whose project is not live (or that holds none) is refused with "deleted"
\*   Tomb       emptying the room keeps its record, so a save that read the project live cannot start the room again
EXTENDS FiniteSets

CONSTANTS Copies, Chunks, Tombstone, Purge, Serial, Fence, Tomb

VARIABLES index, room, asked, open, store, linked, flight, purged, unlinked, local, saving

vars == <<index, room, asked, open, store, linked, flight, purged, unlinked, local, saving>>

Init ==
  /\ index = "live"          \* the space's row: live (listed), deleting (hidden), gone (dropped)
  /\ room = "live"           \* the room's record: live, deleting, gone, or none (no record)
  /\ asked = FALSE
  /\ open = {}
  /\ store = FALSE
  /\ linked = {}
  /\ flight = [c \in Copies |-> "idle"]
  /\ purged = FALSE
  /\ unlinked = FALSE
  /\ local = [c \in Copies |-> "cloud"]
  /\ saving = "idle"

\* the room lets a copy in: with the fence only while its record says live; without it, whoever comes first owns it
Admits == ~Fence \/ room = "live"

Join(c) ==
  /\ local[c] = "cloud" /\ c \notin open
  /\ IF Admits
       THEN /\ open' = open \cup {c}
            /\ store' = TRUE
            /\ UNCHANGED local
       ELSE /\ local' = [local EXCEPT ![c] = "local"]   \* told "deleted": the folder stays, as a project of this computer
            /\ UNCHANGED <<open, store>>
  /\ UNCHANGED <<index, room, asked, linked, flight, purged, unlinked, saving>>

\* a change naming a new media file: the room reads its record (Room.store.bytes) ...
Check(c) ==
  /\ c \in open /\ flight[c] = "idle"
  /\ room \notin {"deleting", "gone"}
  /\ flight' = [flight EXCEPT ![c] = "checked"]
  /\ store' = TRUE
  /\ UNCHANGED <<index, room, asked, open, linked, purged, unlinked, local, saving>>

\* ... then links its chunks under r:<project> in the owner's space, and the message is done
Link(c, k) ==
  /\ flight[c] = "checked"
  /\ linked' = linked \cup {k}
  /\ flight' = [flight EXCEPT ![c] = "idle"]
  /\ UNCHANGED <<index, room, asked, open, store, purged, unlinked, local, saving>>

\* the owner saves: projects.ts reads the record live ...
SaveRead ==
  /\ saving = "idle" /\ room = "live"
  /\ saving' = "read"
  /\ UNCHANGED <<index, room, asked, open, store, linked, flight, purged, unlinked, local>>

\* ... then writes the room's record (setMeta), which a project being deleted refuses; a room with no record takes it as
\* new (the save names its owner)
SaveWrite ==
  /\ saving = "read"
  /\ saving' = "done"
  /\ room' = IF room \in {"live", "none"} THEN "live" ELSE room
  /\ UNCHANGED <<index, asked, open, store, linked, flight, purged, unlinked, local>>

\* the turn is free: no message of a copy under way
Free == Serial => \A c \in Copies : flight[c] = "idle"

\* the owner deletes it (project-delete.ts letGo)
Start ==
  /\ ~asked
  /\ asked' = TRUE
  /\ purged' = ~Purge   \* without telling the room, nothing waits for it
  /\ UNCHANGED <<index, room, open, store, linked, flight, unlinked, local, saving>>

\* 2. its space stops listing and counting it, once the room's record says deleting
Hide ==
  /\ asked /\ index = "live" /\ (Tombstone => room # "live")
  /\ index' = "deleting"
  /\ UNCHANGED <<room, asked, open, store, linked, flight, purged, unlinked, local, saving>>

\* 1. the room's record says deleting, in its turn (its alarm carries the rest on, formal/lists)
MarkRoom ==
  /\ asked /\ Tombstone /\ room = "live" /\ (Purge => ~purged) /\ Free
  /\ room' = "deleting"
  /\ UNCHANGED <<index, asked, open, store, linked, flight, purged, unlinked, local, saving>>

\* 3. the room closes every socket with "deleted" and empties its storage, its record kept with Tomb
PurgeRoom ==
  /\ asked /\ ~purged
  /\ Tombstone => room # "live"
  /\ Free
  /\ purged' = TRUE
  /\ local' = [c \in Copies |-> IF c \in open THEN "local" ELSE local[c]]
  /\ open' = {}
  /\ store' = FALSE
  /\ room' = IF Tomb THEN room ELSE "none"
  /\ UNCHANGED <<index, asked, linked, flight, unlinked, saving>>

\* 4. the space lets go of r:<project> at once (drop), so its bytes leave the quota and the sweep takes the chunks
Unlink ==
  /\ asked /\ purged /\ ~unlinked
  /\ Tombstone => room # "live"
  /\ linked' = {}
  /\ unlinked' = TRUE
  /\ UNCHANGED <<index, room, asked, open, store, flight, purged, local, saving>>

\* 5. the room's record says gone (a room with no record keeps none)
RoomGone ==
  /\ unlinked /\ room \in {"live", "deleting"}
  /\ room' = "gone"
  /\ UNCHANGED <<index, asked, open, store, linked, flight, purged, unlinked, local, saving>>

\* 6. its space forgets it
Drop ==
  /\ unlinked /\ room \notin {"live", "deleting"} /\ index = "deleting"
  /\ index' = "gone"
  /\ UNCHANGED <<room, asked, open, store, linked, flight, purged, unlinked, local, saving>>

Next ==
  \/ \E c \in Copies : Join(c) \/ Check(c) \/ \E k \in Chunks : Link(c, k)
  \/ SaveRead \/ SaveWrite
  \/ Start \/ Hide \/ MarkRoom \/ PurgeRoom \/ Unlink \/ RoomGone \/ Drop

\* a deletion, once begun, is carried to its end (the daily cron resumes one that stopped half way); a message under way
\* ends; a save ends; a copy that is not in the room tries again
Spec ==
  /\ Init /\ [][Next]_vars
  /\ WF_vars(Hide) /\ WF_vars(MarkRoom) /\ WF_vars(PurgeRoom) /\ WF_vars(Unlink) /\ WF_vars(RoomGone) /\ WF_vars(Drop) /\ WF_vars(SaveWrite)
  /\ \A c \in Copies : WF_vars(\E k \in Chunks : Link(c, k)) /\ WF_vars(Join(c))

\* safety: once the space let go of the project, nothing is linked under it again (the quota it returned stays returned)
NoLeak == unlinked => linked = {}
\* safety: nobody is in the room of a project that is gone (no one takes over a deleted project)
NoTakeover == index = "gone" => open = {}
\* safety: once the row is gone, the room's storage is empty but for its record (no Durable Object left holding the project)
RoomEmpty == index = "gone" => ~store
\* safety: once the row is gone, the room's record never says live again
StaysGone == index = "gone" => room # "live"
\* liveness: a deletion ends with the row gone, the room empty, nothing linked and every copy local
Cleaned == index = "gone" /\ ~store /\ linked = {} /\ open = {} /\ \A c \in Copies : local[c] = "local"
Ends == unlinked ~> Cleaned
=============================================================================
