------------------------------- MODULE Locked -------------------------------
\* One media file of a live-synced, end-to-end encrypted project, on a device whose key comes and goes
\* (ops/live-sealed.ts, ops/live-copy.ts read/writeLocal/flush/fetch, docs/decisions/sync.md#e2ee). Another device
\* writes or removes the file in the room; the person here writes or removes it on disk; this copy hears the room,
\* sends what changed here, fetches what the room names, and starts again (shadow and what is on its way are kept).
\* A value is a version of the file's bytes (0: no file); a new one is never equal to an older one.
\*
\* Fixed says how a copy without the key reads the file (livePointer):
\*   TRUE   the code: the file as it is on disk (its plain sha256 needs no key); the room's pointer only when it is that
\*          very file. A change of bytes then waits for the key (heldForKey) and the room's change is fetched.
\*   FALSE  before: whatever the room names whenever the room names one, and absent when it names none, whatever is
\*          on disk. A file never fetched counts as here, and one the room changed counts as unchanged here.
EXTENDS Naturals

CONSTANTS Fixed, MaxV

VARIABLES room, disk, shadow, fetching, key, mine, gone, nextV, bad

vars == <<room, disk, shadow, fetching, key, mine, gone, nextV, bad>>

Init ==
  /\ room = 1 /\ disk = 1 /\ shadow = 1   \* in step, the key here
  /\ fetching = 0                         \* the version on its way here (0: none)
  /\ key = TRUE
  /\ mine = {}                            \* versions the person wrote here
  /\ gone = FALSE                         \* the person removed the file here since it was last here
  /\ nextV = 2
  /\ bad = "none"

\* What the copy reads for the file, measured against `against` (the room's value it passes, livePointer's `room`).
Read(against) ==
  IF fetching # 0 THEN fetching
  ELSE IF key \/ Fixed THEN disk
  ELSE IF against # 0 THEN against ELSE 0

\* ——— the other device, through the room ———
OtherWrite ==
  /\ nextV <= MaxV
  /\ room' = nextV /\ nextV' = nextV + 1
  /\ UNCHANGED <<disk, shadow, fetching, key, mine, gone, bad>>
OtherRemove ==
  /\ room # 0 /\ room' = 0
  /\ UNCHANGED <<disk, shadow, fetching, key, mine, gone, nextV, bad>>

\* ——— the person here ———
Edit ==
  /\ nextV <= MaxV
  /\ disk' = nextV /\ nextV' = nextV + 1 /\ mine' = mine \cup {nextV} /\ gone' = FALSE
  /\ fetching' = 0   \* written over what was on its way: a change here
  /\ UNCHANGED <<room, shadow, key, bad>>
Remove ==
  /\ disk # 0 /\ fetching = 0
  /\ disk' = 0 /\ gone' = TRUE
  /\ UNCHANGED <<room, shadow, fetching, key, mine, nextV, bad>>
Lock == key /\ key' = FALSE /\ UNCHANGED <<room, disk, shadow, fetching, mine, gone, nextV, bad>>
Unlock == ~key /\ key' = TRUE /\ UNCHANGED <<room, disk, shadow, fetching, mine, gone, nextV, bad>>

\* ——— this copy ———
\* The room's change heard: a change here is kept on top; otherwise the disk is made what the room names (writeLocal
\* reads it again, against the room's new value).
Hear ==
  /\ room # shadow
  /\ shadow' = room
  /\ IF Read(shadow) # shadow
       THEN UNCHANGED <<disk, fetching, gone>>
       ELSE LET have == Read(room) IN
            IF have = room THEN UNCHANGED <<disk, fetching, gone>>
            ELSE IF room = 0 THEN disk' = 0 /\ fetching' = 0 /\ gone' = FALSE
            ELSE fetching' = room /\ UNCHANGED <<disk, gone>>
  /\ UNCHANGED <<room, key, mine, nextV, bad>>

\* What changed here goes to the room, caught up with it: a removal always, bytes only sealed (with the key).
\* A start again reads every file this way too.
Send ==
  /\ room = shadow
  /\ LET local == Read(shadow) IN
     /\ local # shadow
     /\ local = 0 \/ key
     /\ room' = local /\ shadow' = local
     /\ bad' = IF local = 0 /\ ~gone THEN "removed what the person never removed"
               ELSE IF local # 0 /\ local \notin mine THEN "sent bytes the person never wrote over the room's"
               ELSE bad
  /\ UNCHANGED <<disk, fetching, key, mine, gone, nextV>>

\* What is on its way arrives, only with the key, and only while the room still names it.
Arrive ==
  /\ fetching # 0 /\ key
  /\ IF fetching = shadow THEN disk' = fetching ELSE UNCHANGED disk
  /\ fetching' = 0
  /\ UNCHANGED <<room, shadow, key, mine, gone, nextV, bad>>

Next == OtherWrite \/ OtherRemove \/ Edit \/ Remove \/ Lock \/ Unlock \/ Hear \/ Send \/ Arrive
Spec == Init /\ [][Next]_vars

TypeOK == room \in 0..MaxV /\ disk \in 0..MaxV /\ shadow \in 0..MaxV /\ fetching \in 0..MaxV /\ key \in BOOLEAN

\* The copy removes from the room only a file the person removed here.
NoPhantomRemove == bad # "removed what the person never removed"
\* The copy sends only bytes the person wrote here: never a stale version back over the room's newer one.
NoStaleSend == bad # "sent bytes the person never wrote over the room's"
\* Caught up, with the key and nothing on its way or changed here, the file here is the room's.
Agree == (key /\ room = shadow /\ fetching = 0 /\ Read(shadow) = shadow) => disk = room
=============================================================================
