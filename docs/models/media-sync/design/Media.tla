---- MODULE Media ----
\* One media file in a live-synced project, imported on device A (a desktop) and wanted on device B.
\* This model is the design in docs/decisions/sync.md#media: replaced and deleted bytes are kept
\* 30 days, A keeps a deleted file's bytes in its trash, and B drops a copy the index moved past.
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
  /\ aOnline /\ ~room.deleted
  /\ \E h \in Hashes : blob[h] = "uploading" /\ h \in aDisk
       /\ blob' = [blob EXCEPT ![h] = "stored"]
  /\ UNCHANGED <<room, aDisk, aOnline, bHeard, bCopy, bSpace, aged>>

AGoesOffline == aOnline /\ aOnline' = FALSE /\ UNCHANGED <<room, blob, aDisk, bHeard, bCopy, bSpace, aged>>
AComesBack == ~aOnline /\ aOnline' = TRUE /\ UNCHANGED <<room, blob, aDisk, bHeard, bCopy, bSpace, aged>>

\* A changes the file (a new version, new hash); the old version's bytes stay in the cloud 30 days
AReplaces ==
  /\ aOnline /\ room.hash = "h1" /\ ~room.deleted
  /\ room' = [room EXCEPT !.hash = "h2"]
  /\ blob' = [blob EXCEPT !["h2"] = "uploading", !["h1"] = IF @ = "stored" THEN "stored" ELSE "gone"]
  /\ aDisk' = (aDisk \ {"h1"}) \cup {"h2"}
  /\ UNCHANGED <<aOnline, bHeard, bCopy, bSpace, aged>>

\* deleting only marks the entry; A's bytes go to its trash (kept 30 days) and the upload stops
ADeletes ==
  /\ aOnline /\ ~room.deleted
  /\ room' = [room EXCEPT !.deleted = TRUE]
  /\ UNCHANGED <<blob, aDisk, aOnline, bHeard, bCopy, bSpace, aged>>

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
\* hearing a new version: a ready copy of the old one turns stale, a download of it stops
BHears ==
  /\ bHeard # room
  /\ bHeard' = room
  /\ bCopy' = IF bCopy.h = room.hash THEN bCopy
             ELSE IF bCopy.st = "ready" THEN [bCopy EXCEPT !.st = "stale"]
             ELSE IF bCopy.st \in {"downloading", "paused"} THEN [bCopy EXCEPT !.st = "none"]
             ELSE bCopy
  /\ UNCHANGED <<room, blob, aDisk, aOnline, bSpace, aged>>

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

\* a finished download is shown only if it is still the version B knows of (its hash is checked)
BFinishes ==
  /\ bCopy.st = "downloading" /\ blob[bCopy.h] = "stored" /\ bCopy.h = bHeard.hash
  /\ bCopy' = [bCopy EXCEPT !.st = "ready"]
  /\ UNCHANGED <<room, blob, aDisk, aOnline, bHeard, bSpace, aged>>

OldVersionExpires ==
  /\ room.hash = "h2" /\ blob["h1"] = "stored"
  /\ blob' = [blob EXCEPT !["h1"] = "gone"]
  /\ UNCHANGED <<room, aDisk, aOnline, bHeard, bCopy, bSpace, aged>>

BDownloadFails ==
  /\ bCopy.st \in {"downloading", "paused"} /\ blob[bCopy.h] = "gone"
  /\ bCopy' = [bCopy EXCEPT !.st = "none"]
  /\ UNCHANGED <<room, blob, aDisk, aOnline, bHeard, bSpace, aged>>

Next ==
  \/ AUploads \/ AGoesOffline \/ AComesBack \/ AReplaces \/ ADeletes \/ ARestores \/ ThirtyDaysPass \/ OldVersionExpires
  \/ BHears \/ BStartsDownload \/ BDiskFills \/ BFreesSpace \/ BFinishes \/ BDownloadFails

Spec == Init /\ [][Next]_vars

\* B never shows a file other than the version the project names, as far as B knows
NeverWrongFile == bCopy.st = "ready" => bCopy.h = bHeard.hash

\* Until 30 days after a delete, the file can always be got back: the cloud or A still has its bytes
NothingLost == ~aged => (blob[room.hash] = "stored" \/ room.hash \in aDisk)

\* Goal (expected to break): B ends up with the file the project names
BNeverHasIt == ~(bCopy.st = "ready" /\ bCopy.h = room.hash /\ ~room.deleted)
====
