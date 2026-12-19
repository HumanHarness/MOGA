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
\* EditEnds says what the person writing over a file on its way here does (live-sealed.ts FetchStamps):
\*   TRUE   the code: the copy's next look at the disk (its stamp changed) ends that fetch, and the bytes are a change
\*          here (held for the key, sent with it).
\*   FALSE  before: the fetch went on, reading the file still answered what was on its way, and its bytes were later
\*          put over the person's.
\* The look comes after the write, not with it (`wrote`: written over a file on its way, not yet looked at). Every send
\* looks first (schedule), and so do an arrival (fetch) and a change from the room (applied). StateLooks says whether
\* the room's whole project, heard after a reconnect or a start again (`state`), does too:
\*   TRUE   the code: it looks (looked()), so a write since is kept on top.
\*   FALSE  before: it measured only the other files' stamps, so the file still read as what was on its way, and a
\*          removal by the other device meanwhile removed the person's bytes.
\* Not modelled: a version is its bytes, so the same bytes named by other chunks (encryption turned on or off: sealed
\* against plain, writeLocal's sameOnDisk) and a lazy copy's file left in the cloud (away) are outside this model;
\* test/e2ee-live.test.ts checks that only bytes on disk, never a pointer on its way or away, count as those bytes.
\* Nor is a file that is there but cannot be read now (sync.md#unreadable): it is never a removal or a write until it
\* can be read, so it only delays an Edit; test/e2ee-locked.test.ts checks it with a read that answers EBUSY.
EXTENDS Naturals

CONSTANTS Fixed, EditEnds, StateLooks, MaxV

VARIABLES room, disk, shadow, fetching, key, mine, gone, nextV, bad, pend, wrote

vars == <<room, disk, shadow, fetching, key, mine, gone, nextV, bad, pend, wrote>>

Init ==
  /\ room = 1 /\ disk = 1 /\ shadow = 1   \* in step, the key here
  /\ fetching = 0                         \* the version on its way here (0: none)
  /\ key = TRUE
  /\ mine = {}                            \* versions the person wrote here
  /\ gone = FALSE                         \* the person removed the file here since it was last here
  /\ nextV = 2
  /\ bad = "none"
  /\ pend = 0                             \* the person's last version here not yet in the room (0: none)
  /\ wrote = FALSE                        \* written over what is on its way, not yet looked at

\* What the copy reads for the file, measured against `against` (the room's value it passes, livePointer's `room`).
ReadOn(f, against) ==
  IF f # 0 THEN f
  ELSE IF key \/ Fixed THEN disk
  ELSE IF against # 0 THEN against ELSE 0
Read(against) == ReadOn(fetching, against)
\* What is on its way once the copy looked at the disk: nothing, when the person wrote over it.
Looked == IF wrote THEN 0 ELSE fetching

\* ——— the other device, through the room ———
OtherWrite ==
  /\ nextV <= MaxV
  /\ room' = nextV /\ nextV' = nextV + 1
  /\ UNCHANGED <<disk, shadow, fetching, key, mine, gone, bad, pend, wrote>>
OtherRemove ==
  /\ room # 0 /\ room' = 0
  /\ UNCHANGED <<disk, shadow, fetching, key, mine, gone, nextV, bad, pend, wrote>>

\* ——— the person here ———
Edit ==
  /\ nextV <= MaxV
  /\ disk' = nextV /\ nextV' = nextV + 1 /\ mine' = mine \cup {nextV} /\ gone' = FALSE /\ pend' = nextV
  \* written over what was on its way: the next look ends that fetch, and the bytes are a change here
  /\ wrote' = (EditEnds /\ (wrote \/ fetching # 0))
  /\ UNCHANGED <<room, shadow, fetching, key, bad>>
Remove ==
  /\ disk # 0 /\ fetching = 0
  /\ disk' = 0 /\ gone' = TRUE /\ pend' = 0
  /\ UNCHANGED <<room, shadow, fetching, key, mine, nextV, bad, wrote>>
Lock == key /\ key' = FALSE /\ UNCHANGED <<room, disk, shadow, fetching, mine, gone, nextV, bad, pend, wrote>>
Unlock == ~key /\ key' = TRUE /\ UNCHANGED <<room, disk, shadow, fetching, mine, gone, nextV, bad, pend, wrote>>

\* ——— this copy ———
\* The copy looks at the disk (the timer before a send): a write over what is on its way ends that fetch.
Look ==
  /\ wrote
  /\ fetching' = 0 /\ wrote' = FALSE
  /\ UNCHANGED <<room, disk, shadow, key, mine, gone, nextV, bad, pend>>

\* The room's change heard, after a look at the disk when `look`: a change here is kept on top; otherwise the disk is
\* made what the room names (writeLocal reads it again, against the room's new value).
HearAs(look) ==
  /\ room # shadow
  /\ shadow' = room
  /\ LET f == IF look THEN Looked ELSE fetching
          w == IF look THEN FALSE ELSE wrote IN
     IF ReadOn(f, shadow) # shadow
       THEN fetching' = f /\ wrote' = w /\ UNCHANGED <<disk, gone>>
       ELSE LET have == ReadOn(f, room) IN
            IF have = room THEN fetching' = f /\ wrote' = w /\ UNCHANGED <<disk, gone>>
            ELSE IF room = 0 THEN disk' = 0 /\ fetching' = 0 /\ gone' = FALSE /\ wrote' = FALSE
            \* a fetch already on its way keeps the stamp it began with (FetchStamps.begin)
            ELSE fetching' = room /\ wrote' = w /\ UNCHANGED <<disk, gone>>
  /\ UNCHANGED <<room, key, mine, nextV, bad, pend>>
\* A change from the room (`applied`), and the room's whole project after a reconnect or start again (`state`).
Hear == HearAs(TRUE)
Rejoin == HearAs(StateLooks)

\* What changed here goes to the room, caught up with it: a removal always, bytes only sealed (with the key).
\* A start again reads every file this way too.
Send ==
  /\ room = shadow /\ ~wrote
  /\ LET local == Read(shadow) IN
     /\ local # shadow
     /\ local = 0 \/ key
     /\ room' = local /\ shadow' = local
     /\ bad' = IF local = 0 /\ ~gone THEN "removed what the person never removed"
               ELSE IF local # 0 /\ local \notin mine THEN "sent bytes the person never wrote over the room's"
               ELSE bad
     /\ pend' = IF local = pend THEN 0 ELSE pend
  /\ UNCHANGED <<disk, fetching, key, mine, gone, nextV, wrote>>

\* What is on its way arrives, only with the key, and only while the room still names it; looked at first, so bytes
\* written over it stay.
Arrive ==
  /\ fetching # 0 /\ key
  /\ IF fetching = shadow /\ ~wrote THEN disk' = fetching ELSE UNCHANGED disk
  /\ fetching' = 0 /\ wrote' = FALSE
  /\ UNCHANGED <<room, shadow, key, mine, gone, nextV, bad, pend>>

Next == OtherWrite \/ OtherRemove \/ Edit \/ Remove \/ Lock \/ Unlock \/ Look \/ Hear \/ Rejoin \/ Send \/ Arrive
Spec == Init /\ [][Next]_vars

TypeOK == room \in 0..MaxV /\ disk \in 0..MaxV /\ shadow \in 0..MaxV /\ fetching \in 0..MaxV /\ key \in BOOLEAN /\ pend \in 0..MaxV /\ wrote \in BOOLEAN

\* The copy removes from the room only a file the person removed here.
NoPhantomRemove == bad # "removed what the person never removed"
\* The copy sends only bytes the person wrote here: never a stale version back over the room's newer one.
NoStaleSend == bad # "sent bytes the person never wrote over the room's"
\* The person's bytes here stay until they reach the room: never put over by what was on its way, nor by the room's.
NoLostEdit == pend # 0 => disk = pend
\* Caught up, with the key and nothing on its way or changed here, the file here is the room's.
Agree == (key /\ room = shadow /\ fetching = 0 /\ Read(shadow) = shadow) => disk = room
=============================================================================
