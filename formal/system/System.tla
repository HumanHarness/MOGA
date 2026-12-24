---------------------------- MODULE System ----------------------------
(* The whole of a cloud project at once, across its three layers (docs/decisions/sync.md#layers):
   - each device's copy: its folder or browser storage (disk), what it last agreed with the room (shadow), its link
     (ops/project-link.ts, ops/live-copy.ts) and whether it believes it edits or only views;
   - the room, the project's Durable Object (hub/room.ts): the project's documents as they are now (doc), the media it
     names (ptr), who edits and who reads, and the project's life in D1 (live, deleting, gone);
   - R2 and the owner's space (hub/projects.ts, hub/space.ts): whether a media file's chunks are stored, and which
     scopes hold them (a reservation "res", the room "room").
   Each layer has its own model (formal/sync, access, media, delete, presence, opfs). This one checks what happens where
   they meet: a reader whose media upload was under way, a downgrade while a copy is offline with edits, a delete while a
   copy is offline or uploading, the first upload of a project made on one computer.
   A, the desktop app, made the project and turns it into a cloud project (cloud save, then join); B is a browser that
   opens it from the cloud. The documents are one value (a later change wins, as per property in the room); A may add
   one media file F. Each guard is a constant so a config can show what breaks without it:
     UploadFirst   a copy sends the change naming F only once F's chunks are in R2 (flush, cloud.uploadFile)
     SweepGuard    the sweep leaves a reserved upload's chunks alone (hub/projects.ts sweep)
     ReaderFilter  the room applies nothing of a reader's change (RoomCore.receive)
     ReaderKeeps   it says so, and the copy keeps the change until it edits again; FALSE: it is answered as applied with
                   nothing in it, which the copy takes for the room's word on those files (the code before #2631)
     Recheck       the room reads the plan again and turns the editors past it into readers (pastLimit)
     Fence         a hello to a deleting or deleted project's room is refused with "deleted"
     SeedFromCopy  a copy joining an empty room makes the room its project (live-copy.ts, rev 0 and no files)
     SeedOnce      the room applies a copy's first upload into an empty room (its seed) only while the room is still
                   empty; a later seed is answered with the room's project, as a join is
     KeepBase      a copy that takes a room's project with no shadow of its own (joining, or its seed refused) keeps on
                   top what changed here since the snapshot it saved or opened *)
EXTENDS Naturals, FiniteSets

CONSTANTS UploadFirst, SweepGuard, ReaderFilter, ReaderKeeps, Recheck, Fence, SeedFromCopy, SeedOnce, KeepBase, MaxPlan

Copies == {"A", "B"}
Own == [c \in Copies |-> IF c = "A" THEN "a" ELSE "b"]   \* the value each copy's edits write
None == "none"

VARIABLES
  link,     \* per copy: local, joining, live, offline
  thinks,   \* per copy: edit or read, as the room last told it
  disk,     \* per copy: the documents in its folder or browser storage
  shadow,   \* per copy: the documents as it last agreed with the room (None: never joined)
  base,     \* per copy: the snapshot it saved or opened (None: none)
  msg,      \* per copy: the change on its way to the room: None, a value, or "ptr" (names F)
  seed,     \* per copy: the change on its way is its first upload into an empty room
  hasF,     \* per copy: F is on its disk
  up,       \* A's upload of F: none, want, res, sent, done
  pending,  \* ghost, per copy: an edit made here that the room has not applied yet
  lost,     \* ghost: an edit was taken off a disk before the room had it
  saved,    \* A's project has a cloud save (the cloud project exists)
  doc, ptr, editors, readers, store, life,   \* the room
  stored, holds,                              \* R2 and the space
  limit, plans,                               \* the plan's devices, and how many times it changed
  byReader, \* ghost: a reader's message changed the room
  overSeed  \* ghost: a copy's first upload landed on a project the room already had

vars == <<link, thinks, disk, shadow, base, msg, seed, hasF, up, pending, lost, saved, doc, ptr, editors, readers, store, life,
          stored, holds, limit, plans, byReader, overSeed>>

Init ==
  /\ link = [c \in Copies |-> "local"]
  /\ thinks = [c \in Copies |-> "edit"]
  /\ disk = [c \in Copies |-> IF c = "A" THEN "v0" ELSE None]
  /\ shadow = [c \in Copies |-> None]
  /\ base = [c \in Copies |-> None]
  /\ msg = [c \in Copies |-> None]
  /\ seed = [c \in Copies |-> FALSE]
  /\ hasF = [c \in Copies |-> FALSE]
  /\ up = "none"
  /\ pending = [c \in Copies |-> FALSE]
  /\ lost = FALSE
  /\ saved = FALSE
  /\ doc = None /\ ptr = FALSE /\ editors = {} /\ readers = {} /\ store = FALSE /\ life = "live"
  /\ stored = FALSE /\ holds = {}
  /\ limit = 1 /\ plans = 0
  /\ byReader = FALSE /\ overSeed = FALSE

In == editors \cup readers
Role(c) == IF c \in editors THEN "edit" ELSE "read"

\* ---- turning a project into a cloud project, and opening it elsewhere ----

\* A saves the project to the cloud (cloudSave: a snapshot in R2), then joins its room
TurnOn ==
  /\ link["A"] = "local" /\ ~saved
  /\ saved' = TRUE /\ link' = [link EXCEPT !["A"] = "joining"] /\ base' = [base EXCEPT !["A"] = disk["A"]]
  /\ UNCHANGED <<thinks, disk, shadow, msg, seed, hasF, up, pending, lost, doc, ptr, editors, readers, store, life, stored, holds, limit, plans, byReader, overSeed>>

\* B opens the cloud project (cloud_open): the snapshot's documents, then it joins the room
Open ==
  /\ saved /\ life = "live" /\ link["B"] = "local" /\ base["B"] = None
  /\ disk' = [disk EXCEPT !["B"] = base["A"]] /\ base' = [base EXCEPT !["B"] = base["A"]]
  /\ link' = [link EXCEPT !["B"] = "joining"]
  /\ UNCHANGED <<thinks, shadow, msg, seed, hasF, up, pending, lost, saved, doc, ptr, editors, readers, store, life, stored, holds, limit, plans, byReader, overSeed>>

\* a copy's hello is answered: refused for a deleted project (the copy is a local project again), else it joins as
\* an editor while the plan has room, as a reader otherwise, and takes the room's documents
Join(c) ==
  /\ link[c] \in {"joining", "offline"}
  /\ IF Fence /\ life # "live"
       THEN /\ link' = [link EXCEPT ![c] = "local"]
            /\ UNCHANGED <<thinks, disk, shadow, pending, lost, editors, readers, store>>
       ELSE
         LET role == IF Cardinality(editors) < limit THEN "edit" ELSE "read"
             \* a copy with no shadow joining a room with a project: the room's, with what changed here since its
             \* snapshot kept on top (KeepBase), or the room's alone
             keep == KeepBase /\ base[c] # None /\ disk[c] # base[c]
             new == IF shadow[c] # None
                      THEN IF disk[c] # shadow[c] THEN disk[c] ELSE doc   \* back after a gap: its own changes on top
                    ELSE IF doc = None
                      THEN IF SeedFromCopy THEN disk[c] ELSE doc          \* a new room: this copy's project starts it
                    ELSE IF keep THEN disk[c] ELSE doc
         IN /\ link' = [link EXCEPT ![c] = "live"]
            /\ thinks' = [thinks EXCEPT ![c] = role]
            /\ editors' = IF role = "edit" THEN editors \cup {c} ELSE editors
            /\ readers' = IF role = "read" THEN readers \cup {c} ELSE readers
            /\ store' = TRUE
            /\ disk' = [disk EXCEPT ![c] = new]
            /\ shadow' = [shadow EXCEPT ![c] = IF doc = None /\ shadow[c] = None THEN None ELSE doc]
            /\ lost' = (lost \/ (pending[c] /\ new # disk[c]))
            /\ pending' = IF new # disk[c] THEN [pending EXCEPT ![c] = FALSE] ELSE pending
  /\ UNCHANGED <<base, msg, seed, hasF, up, saved, doc, ptr, life, stored, holds, limit, plans, byReader, overSeed>>

\* a socket drops (offline, laptop asleep): what was on its way is lost, the copy keeps editing; the room gives its
\* place to the reader that joined first
Drop(c) ==
  /\ link[c] = "live"
  /\ link' = [link EXCEPT ![c] = "offline"] /\ msg' = [msg EXCEPT ![c] = None] /\ seed' = [seed EXCEPT ![c] = FALSE]
  /\ LET left == editors \ {c}
         r == readers \ {c}
     IN IF c \in editors /\ r # {}
          THEN \E p \in r : editors' = left \cup {p} /\ readers' = r \ {p}
          ELSE editors' = left /\ readers' = r
  /\ UNCHANGED <<thinks, disk, shadow, base, hasF, up, pending, lost, saved, doc, ptr, store, life, stored, holds, limit, plans, byReader, overSeed>>

\* the room tells a copy whether it edits (on a promote or a downgrade, it hears it on its next message)
Tell(c) ==
  /\ link[c] = "live" /\ thinks[c] # Role(c)
  /\ thinks' = [thinks EXCEPT ![c] = Role(c)]
  /\ UNCHANGED <<link, disk, shadow, base, msg, seed, hasF, up, pending, lost, saved, doc, ptr, editors, readers, store, life, stored, holds, limit, plans, byReader, overSeed>>

\* ---- editing ----

\* the person or their agent changes the documents: only on a copy that believes it edits (a reader's Studio and
\* registry refuse), online or offline, joining included (nothing stops an edit between the save and the hello)
Edit(c) ==
  /\ link[c] \in {"joining", "live", "offline"} /\ thinks[c] = "edit" /\ disk[c] # Own[c] /\ disk[c] # None
  /\ disk' = [disk EXCEPT ![c] = Own[c]] /\ pending' = [pending EXCEPT ![c] = TRUE]
  /\ UNCHANGED <<link, thinks, shadow, base, msg, seed, hasF, up, lost, saved, doc, ptr, editors, readers, store, life, stored, holds, limit, plans, byReader, overSeed>>

\* the copy sends what changed since it last agreed, one message at a time, only while it believes it edits
Send(c) ==
  /\ link[c] = "live" /\ thinks[c] = "edit" /\ msg[c] = None /\ disk[c] # shadow[c] /\ disk[c] # None
  /\ msg' = [msg EXCEPT ![c] = disk[c]] /\ seed' = [seed EXCEPT ![c] = (shadow[c] = None)]
  /\ UNCHANGED <<link, thinks, disk, shadow, base, hasF, up, pending, lost, saved, doc, ptr, editors, readers, store, life, stored, holds, limit, plans, byReader, overSeed>>

\* the room takes a copy's message: a reader's is answered as not applied (ReaderFilter); an editor's is applied and sent to
\* every copy in the room, each keeping what it changed meanwhile on top
Receive(c) ==
  /\ link[c] = "live" /\ msg[c] # None
  /\ msg' = [msg EXCEPT ![c] = None] /\ seed' = [seed EXCEPT ![c] = FALSE]
  /\ IF ReaderFilter /\ c \in readers
       THEN /\ IF ReaderKeeps THEN UNCHANGED <<disk, shadow, pending, lost>>
               ELSE /\ disk' = [disk EXCEPT ![c] = doc] /\ shadow' = [shadow EXCEPT ![c] = doc]
                    /\ lost' = (lost \/ (pending[c] /\ doc # disk[c])) /\ pending' = [pending EXCEPT ![c] = FALSE]
            /\ UNCHANGED <<doc, ptr, up, holds, byReader, overSeed>>
     ELSE IF SeedOnce /\ seed[c] /\ doc # None
       \* a seed into a room that has a project already: answered with the room's, as a join is
       THEN LET new == IF KeepBase /\ base[c] # None /\ disk[c] # base[c] THEN disk[c] ELSE doc
            IN /\ disk' = [disk EXCEPT ![c] = new] /\ shadow' = [shadow EXCEPT ![c] = doc]
               /\ lost' = (lost \/ (pending[c] /\ new # disk[c]))
               /\ pending' = IF new # disk[c] THEN [pending EXCEPT ![c] = FALSE] ELSE pending
               /\ UNCHANGED <<doc, ptr, up, holds, byReader, overSeed>>
     ELSE /\ byReader' = (byReader \/ c \in readers)
          /\ overSeed' = (overSeed \/ (seed[c] /\ doc # None))
          /\ IF msg[c] = "ptr"
               THEN /\ ptr' = TRUE /\ holds' = (holds \ {"res"}) \cup {"room"} /\ up' = "done"
                    /\ UNCHANGED <<disk, shadow, pending, lost, doc>>
               ELSE /\ doc' = msg[c]
                    \* every copy in the room takes it; one with a change of its own (on disk, or on its way) keeps
                    \* that on top; the copy that sent it agrees with it
                    /\ LET others == {o \in In : link[o] = "live"} \ {c}
                           clean(o) == disk[o] = shadow[o] /\ msg[o] = None
                       IN /\ shadow' = [o \in Copies |-> IF o \in others \cup {c} THEN msg[c] ELSE shadow[o]]
                          /\ disk' = [o \in Copies |-> IF o \in others /\ clean(o) THEN msg[c] ELSE disk[o]]
                          \* a copy whose edit is overwritten by another's later change lost nothing it was not told of
                          /\ pending' = [o \in Copies |-> IF o = c /\ disk[c] = msg[c] THEN FALSE ELSE pending[o]]
                    /\ UNCHANGED <<ptr, up, holds, lost>>
  /\ UNCHANGED <<link, thinks, base, hasF, saved, editors, readers, store, life, stored, limit, plans>>

\* ---- media: A adds F, reserves its size, uploads its chunks, then sends the change naming it ----

AddF ==
  /\ link["A"] \in {"live", "offline"} /\ up = "none" /\ life = "live"
  /\ hasF' = [hasF EXCEPT !["A"] = TRUE] /\ up' = "want"
  /\ UNCHANGED <<link, thinks, disk, shadow, base, msg, seed, pending, lost, saved, doc, ptr, editors, readers, store, life, stored, holds, limit, plans, byReader, overSeed>>

Reserve ==
  /\ link["A"] = "live" /\ up = "want" /\ life = "live"
  /\ up' = "res" /\ holds' = holds \cup {"res"}
  /\ UNCHANGED <<link, thinks, disk, shadow, base, msg, seed, hasF, pending, lost, saved, doc, ptr, editors, readers, store, life, stored, limit, plans, byReader, overSeed>>

Upload ==
  /\ link["A"] = "live" /\ up = "res" /\ "res" \in holds
  /\ up' = "sent" /\ stored' = TRUE
  /\ UNCHANGED <<link, thinks, disk, shadow, base, msg, seed, hasF, pending, lost, saved, doc, ptr, editors, readers, store, life, holds, limit, plans, byReader, overSeed>>

SendPtr ==
  /\ link["A"] = "live" /\ thinks["A"] = "edit" /\ msg["A"] = None
  /\ IF UploadFirst THEN up = "sent" ELSE up \in {"res", "sent"}
  /\ msg' = [msg EXCEPT !["A"] = "ptr"]
  /\ UNCHANGED <<seed, link, thinks, disk, shadow, base, hasF, up, pending, lost, saved, doc, ptr, editors, readers, store, life, stored, holds, limit, plans, byReader, overSeed>>

\* A away a day, or its change refused as a reader's: the reservation lapses (daily cron); A reserves and sends again
Lapse ==
  /\ "res" \in holds /\ up \in {"res", "sent"} /\ msg["A"] # "ptr"
  /\ holds' = holds \ {"res"} /\ up' = "want"
  /\ UNCHANGED <<link, thinks, disk, shadow, base, msg, seed, hasF, pending, lost, saved, doc, ptr, editors, readers, store, life, stored, limit, plans, byReader, overSeed>>

\* the sweep deletes chunks nothing holds (with SweepGuard, a reservation holds them)
Sweep ==
  /\ stored /\ (holds = {} \/ (~SweepGuard /\ holds = {"res"}))
  /\ stored' = FALSE
  /\ UNCHANGED <<link, thinks, disk, shadow, base, msg, seed, hasF, up, pending, lost, saved, doc, ptr, editors, readers, store, life, holds, limit, plans, byReader, overSeed>>

\* a browser fetches F when it needs it
Fetch ==
  /\ link["B"] = "live" /\ ptr /\ stored /\ ~hasF["B"]
  /\ hasF' = [hasF EXCEPT !["B"] = TRUE]
  /\ UNCHANGED <<link, thinks, disk, shadow, base, msg, seed, up, pending, lost, saved, doc, ptr, editors, readers, store, life, stored, holds, limit, plans, byReader, overSeed>>

\* ---- the plan ----

\* upgraded: readers edit (promote); downgraded: the editors past the new limit read (Recheck)
Plan(n) ==
  /\ plans < 2 /\ n # limit /\ n \in 1..MaxPlan
  /\ limit' = n /\ plans' = plans + 1
  /\ IF n > limit
       THEN LET room == IF Cardinality(editors) >= n THEN 0 ELSE n - Cardinality(editors)
                k == IF Cardinality(readers) < room THEN Cardinality(readers) ELSE room
            IN \E p \in SUBSET readers : /\ Cardinality(p) = k
                                         /\ editors' = editors \cup p /\ readers' = readers \ p
       ELSE IF Recheck /\ Cardinality(editors) > n
              THEN \E k \in SUBSET editors : /\ Cardinality(k) = n
                                             /\ editors' = k /\ readers' = readers \cup (editors \ k)
              ELSE UNCHANGED <<editors, readers>>
  /\ UNCHANGED <<link, thinks, disk, shadow, base, msg, seed, hasF, up, pending, lost, saved, doc, ptr, store, life, stored, holds, byReader, overSeed>>

\* ---- deleting the project (hub/project-life.ts) ----

Delete ==
  /\ saved /\ life = "live"
  /\ life' = "deleting"
  /\ UNCHANGED <<link, thinks, disk, shadow, base, msg, seed, hasF, up, pending, lost, saved, doc, ptr, editors, readers, store, stored, holds, limit, plans, byReader, overSeed>>

\* the room tells every copy in it "deleted" and empties its storage; the space lets go of the project's scopes. A
\* copy told so is a local project again, with its folder as it is
Purge ==
  /\ life = "deleting"
  /\ life' = "gone"
  /\ link' = [c \in Copies |-> IF link[c] = "live" THEN "local" ELSE link[c]]
  /\ msg' = [c \in Copies |-> None] /\ seed' = [c \in Copies |-> FALSE]
  /\ doc' = None /\ ptr' = FALSE /\ editors' = {} /\ readers' = {} /\ store' = FALSE /\ holds' = {}
  /\ UNCHANGED <<thinks, disk, shadow, base, hasF, up, pending, lost, saved, stored, limit, plans, byReader, overSeed>>

Next ==
  \/ TurnOn \/ Open \/ AddF \/ Reserve \/ Upload \/ SendPtr \/ Lapse \/ Sweep \/ Fetch \/ Delete \/ Purge
  \/ \E n \in 1..MaxPlan : Plan(n)
  \/ \E c \in Copies : Join(c) \/ Drop(c) \/ Tell(c) \/ Edit(c) \/ Send(c) \/ Receive(c)

Spec == Init /\ [][Next]_vars

\* ---- rules across the layers ----

\* never more copies edit than the plan allows, through downgrades, drops and rejoins after offline edits
WithinPlan == Cardinality(editors) <= limit
\* nothing a reader sends changes the room: not its offline edits, not a media change from an upload under way
ReaderNoEffect == ~byReader
\* the room never names media R2 does not have, whatever the sweep, a lapse, a demotion or a delete did meanwhile
NoDangling == ptr => stored
\* a deleted project leaves nothing: an empty room nobody is in, nothing held in the space
DeletedEmpty == life = "gone" => (~store /\ doc = None /\ ~ptr /\ In = {} /\ holds = {})
\* the first upload never loses the project: the room has it, or A's folder still does
ProjectKept == doc # None \/ disk["A"] # None
\* no edit is ever taken off a disk before the room had it (offline, joining, demoted or told deleted, it stays)
NoLostEdit == ~lost
\* a copy's first upload into what it took for an empty room never lands on a project the room has meanwhile (two
\* copies that both found the room empty, the second's whole files over the first's later edits)
SeedFirst == ~overSeed
\* when nothing is on its way and no copy in the room has anything to send, every copy in it has the room's documents
Quiet == \A c \in Copies : msg[c] = None /\ (link[c] = "live" => disk[c] = shadow[c])
Agree == Quiet => \A c \in Copies : (link[c] = "live" /\ shadow[c] # None) => disk[c] = doc
=============================================================================
