---------------------------- MODULE Delete ----------------------------
\* Deleting a cloud project while copies of it are open and editing (docs/decisions/sync.md#delete). The project's life
\* is the Hub's table (hub/project-life.ts): live -> deleting -> gone. A copy's room message that links a media file's
\* chunks reads the project first (D1), then links them in the owner's space: two steps another request can run between.
\* Four guards, each a constant so a config can turn one off and show what it is for:
\*   Tombstone  the projects row is marked deleting before anything is let go, and a link reads it
\*   Purge      the room is told: its sockets close with "deleted", its storage is emptied
\*   Serial     the room's purge waits its turn behind a message already under way (Room.turn)
\*   Fence      a hello to a room whose project is deleting or gone is refused with "deleted"
EXTENDS FiniteSets

CONSTANTS Copies, Chunks, Tombstone, Purge, Serial, Fence

VARIABLES life, asked, open, store, linked, flight, purged, unlinked, local

vars == <<life, asked, open, store, linked, flight, purged, unlinked, local>>

Init ==
  /\ life = "live"
  /\ asked = FALSE
  /\ open = {}
  /\ store = FALSE
  /\ linked = {}
  /\ flight = [c \in Copies |-> "idle"]
  /\ purged = FALSE
  /\ unlinked = FALSE
  /\ local = [c \in Copies |-> "cloud"]

\* the room lets a copy in: with the fence only while the project is live; without it, a project whose row is gone has
\* no owner to check, so whoever comes first becomes it
Admits == ~Fence \/ life = "live"

Join(c) ==
  /\ local[c] = "cloud" /\ c \notin open
  /\ IF Admits
       THEN /\ open' = open \cup {c}
            /\ store' = TRUE
            /\ UNCHANGED local
       ELSE /\ local' = [local EXCEPT ![c] = "local"]   \* told "deleted": the folder stays, as a project of this computer
            /\ UNCHANGED <<open, store>>
  /\ UNCHANGED <<life, asked, linked, flight, purged, unlinked>>

\* a change naming a new media file: the room reads the project (keepRoomBytes) ...
Check(c) ==
  /\ c \in open /\ flight[c] = "idle"
  /\ IF Tombstone THEN life = "live" ELSE life # "gone"
  /\ flight' = [flight EXCEPT ![c] = "checked"]
  /\ store' = TRUE
  /\ UNCHANGED <<life, asked, open, linked, purged, unlinked, local>>

\* ... then links its chunks under r:<project> in the owner's space, and the message is done
Link(c, k) ==
  /\ flight[c] = "checked"
  /\ linked' = linked \cup {k}
  /\ flight' = [flight EXCEPT ![c] = "idle"]
  /\ UNCHANGED <<life, asked, open, store, purged, unlinked, local>>

\* the owner deletes it: with the tombstone, the row says deleting before anything goes
Start ==
  /\ ~asked
  /\ asked' = TRUE
  /\ life' = IF Tombstone THEN "deleting" ELSE life
  /\ purged' = ~Purge   \* without telling the room, nothing waits for it
  /\ UNCHANGED <<open, store, linked, flight, unlinked, local>>

\* the room closes every socket with "deleted" and empties its storage, after the message under way when Serial
PurgeRoom ==
  /\ asked /\ ~purged
  /\ Serial => \A c \in Copies : flight[c] = "idle"
  /\ purged' = TRUE
  /\ local' = [c \in Copies |-> IF c \in open THEN "local" ELSE local[c]]
  /\ open' = {}
  /\ store' = FALSE
  /\ UNCHANGED <<life, asked, linked, flight, unlinked>>

\* the space lets go of r:<project> at once (drop), so its bytes leave the quota and the sweep takes the chunks
Unlink ==
  /\ asked /\ purged /\ ~unlinked
  /\ linked' = {}
  /\ unlinked' = TRUE
  /\ UNCHANGED <<life, asked, open, store, flight, purged, local>>

\* the row goes last
Drop ==
  /\ unlinked /\ life # "gone"
  /\ life' = "gone"
  /\ UNCHANGED <<asked, open, store, linked, flight, purged, unlinked, local>>

Next ==
  \/ \E c \in Copies : Join(c) \/ Check(c) \/ \E k \in Chunks : Link(c, k)
  \/ Start \/ PurgeRoom \/ Unlink \/ Drop

\* a deletion, once begun, is carried to its end (the daily cron resumes one that stopped half way); a message under way
\* ends; a copy that is not in the room tries again
Spec ==
  /\ Init /\ [][Next]_vars
  /\ WF_vars(PurgeRoom) /\ WF_vars(Unlink) /\ WF_vars(Drop)
  /\ \A c \in Copies : WF_vars(\E k \in Chunks : Link(c, k)) /\ WF_vars(Join(c))

\* safety: once the space let go of the project, nothing is linked under it again (the quota it returned stays returned)
NoLeak == unlinked => linked = {}
\* safety: nobody is in the room of a project that is gone (no one takes over a deleted project)
NoTakeover == life = "gone" => open = {}
\* safety: once the row is gone, the room's storage is empty (no Durable Object left holding the project)
RoomEmpty == life = "gone" => ~store
\* liveness: a deletion ends with the row gone, the room empty, nothing linked and every copy local
Cleaned == life = "gone" /\ ~store /\ linked = {} /\ open = {} /\ \A c \in Copies : local[c] = "local"
Ends == unlinked ~> Cleaned
=============================================================================
