---- MODULE Media ----
\* One media file in a live-synced project, imported on device A (a desktop) and wanted on device B.
\* This model is the NAIVE way: the room's index says which bytes the project uses (by hash), and
\* bytes are thrown away as soon as nothing names them. design/Media.tla is the design in
\* docs/decisions/sync.md#media.
EXTENDS Naturals

Hashes == {"h1", "h2"}

VARIABLES
  room,     \* the media index entry in the room: which bytes, deleted or not
  blob,     \* the cloud copy of each version: none, uploading, stored, gone
  aDisk,    \* versions whose bytes A still has on its disk
  aOnline,  \* A is connected
  bHeard,   \* what B last heard of the index entry
  bCopy,    \* B's own copy: none, downloading, paused, ready, stale; and which version
  bSpace,   \* B has disk space
  aged      \* 30 days have passed since the delete

vars == <<room, blob, aDisk, aOnline, bHeard, bCopy, bSpace, aged>>

Init ==
  /\ room = [hash |-> "h1", deleted |-> FALSE]
  /\ blob = [h \in Hashes |-> IF h = "h1" THEN "uploading" ELSE "none"]
  /\ aDisk = {"h1"}
  /\ aOnline = TRUE
  /\ bHeard = room
  /\ bCopy = [st |-> "none", h |-> "h1"]
  /\ bSpace = TRUE
  /\ aged = FALSE

\* ---- device A ----
AUploads ==
  /\ aOnline
  /\ \E h \in Hashes : blob[h] = "uploading" /\ h \in aDisk
       /\ blob' = [blob EXCEPT ![h] = "stored"]
  /\ UNCHANGED <<room, aDisk, aOnline, bHeard, bCopy, bSpace, aged>>

AGoesOffline == aOnline /\ aOnline' = FALSE /\ UNCHANGED <<room, blob, aDisk, bHeard, bCopy, bSpace, aged>>
AComesBack == ~aOnline /\ aOnline' = TRUE /\ UNCHANGED <<room, blob, aDisk, bHeard, bCopy, bSpace, aged>>

\* A changes the file (a new version, new hash); naive: the old bytes are thrown away at once
AReplaces ==
  /\ aOnline /\ room.hash = "h1" /\ ~room.deleted
  /\ room' = [room EXCEPT !.hash = "h2"]
  /\ blob' = [blob EXCEPT !["h2"] = "uploading", !["h1"] = "gone"]
  /\ aDisk' = (aDisk \ {"h1"}) \cup {"h2"}
  /\ UNCHANGED <<aOnline, bHeard, bCopy, bSpace, aged>>

\* naive: deleting removes the bytes everywhere at once
ADeletes ==
  /\ aOnline /\ ~room.deleted
  /\ room' = [room EXCEPT !.deleted = TRUE]
  /\ blob' = [blob EXCEPT ![room.hash] = "gone"]
  /\ aDisk' = aDisk \ {room.hash}
  /\ UNCHANGED <<aOnline, bHeard, bCopy, bSpace, aged>>

ARestores ==
  /\ aOnline /\ room.deleted /\ ~aged
  /\ room' = [room EXCEPT !.deleted = FALSE]
  /\ UNCHANGED <<blob, aDisk, aOnline, bHeard, bCopy, bSpace, aged>>

ThirtyDaysPass ==
  /\ room.deleted /\ ~aged
  /\ aged' = TRUE
  /\ blob' = [blob EXCEPT ![room.hash] = "gone"]
  /\ aDisk' = aDisk \ {room.hash}
  /\ UNCHANGED <<room, aOnline, bHeard, bCopy, bSpace>>

\* ---- device B ----
BHears ==
  /\ bHeard # room
  /\ bHeard' = room
  /\ UNCHANGED <<room, blob, aDisk, aOnline, bCopy, bSpace, aged>>

BStartsDownload ==
  /\ ~bHeard.deleted /\ blob[bHeard.hash] = "stored"
  /\ bCopy.st \in {"none", "stale"}
  /\ bCopy' = [st |-> IF bSpace THEN "downloading" ELSE "paused", h |-> bHeard.hash]
  /\ UNCHANGED <<room, blob, aDisk, aOnline, bHeard, bSpace, aged>>

BDiskFills ==
  /\ bSpace /\ bCopy.st = "downloading"
  /\ bSpace' = FALSE /\ bCopy' = [bCopy EXCEPT !.st = "paused"]
  /\ UNCHANGED <<room, blob, aDisk, aOnline, bHeard, aged>>

BFreesSpace ==
  /\ ~bSpace
  /\ bSpace' = TRUE
  /\ bCopy' = IF bCopy.st = "paused" THEN [bCopy EXCEPT !.st = "downloading"] ELSE bCopy
  /\ UNCHANGED <<room, blob, aDisk, aOnline, bHeard, aged>>

\* naive: whatever finished downloading is shown
BFinishes ==
  /\ bCopy.st = "downloading" /\ blob[bCopy.h] = "stored"
  /\ bCopy' = [bCopy EXCEPT !.st = "ready"]
  /\ UNCHANGED <<room, blob, aDisk, aOnline, bHeard, bSpace, aged>>

BDownloadFails ==
  /\ bCopy.st \in {"downloading", "paused"} /\ blob[bCopy.h] = "gone"
  /\ bCopy' = [bCopy EXCEPT !.st = "none"]
  /\ UNCHANGED <<room, blob, aDisk, aOnline, bHeard, bSpace, aged>>

Next ==
  \/ AUploads \/ AGoesOffline \/ AComesBack \/ AReplaces \/ ADeletes \/ ARestores \/ ThirtyDaysPass
  \/ BHears \/ BStartsDownload \/ BDiskFills \/ BFreesSpace \/ BFinishes \/ BDownloadFails

Spec == Init /\ [][Next]_vars

\* B never shows a file other than the version the project names, as far as B knows
NeverWrongFile == bCopy.st = "ready" => bCopy.h = bHeard.hash

\* Until 30 days after a delete, the file can always be got back: the cloud or A still has its bytes
NothingLost == ~aged => (blob[room.hash] = "stored" \/ room.hash \in aDisk)

\* Goal (expected to break): B ends up with the file the project names
BNeverHasIt == ~(bCopy.st = "ready" /\ bCopy.h = room.hash /\ ~room.deleted)
====
