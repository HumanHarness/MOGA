---------------------------- MODULE StorageLoss ----------------------------
\* #2046: what a person loses when browser storage refuses writes, is emptied
\* under an open tab or between visits, or is full at the first start. One
\* tab, two files (the project's moga.json and a composition), each a version
\* number; -1 is a file that is not there (in storage), or only the empty
\* project a tab starts with (in memory). The tab keeps every file in memory
\* (web/src/store.ts) and mirrors the touched ones; a refused write is parked
\* (store.ts failed, TRIES folded into one step) and tried again on resume.
\* Closing the tab drops memory. A loss is silent when the tab ends with memory
\* ahead of storage and nothing told the person: neither the page's question
\* before it closes (web/src/leave-guard.ts) nor the next start's notice of
\* what the browser cleared (web/src/local-copy.ts lostAtStart).
\* Evicts: whether the browser may empty storage under the open tab.
\* Code = "today": the code before the web part of #2046 (ec45ce24c).
\* Code = "fixed": the code now (web/src/local-copy.ts and its callers):
\* - StartInMemory: no room for the tab's folder at the first start, so the
\*   tab starts in memory (memOnly), stores nothing this visit, and says so;
\* - a refused write is said in the status (told: 未保存到本机);
\* - the page asks before closing while a write is pending or parked, or the
\*   tab runs in memory with a change;
\* - a mirror (with something to write, or after the tab comes back to the
\*   foreground: look) that finds the mirror's own file gone writes the whole
\*   of memory again;
\* - Looks: an idle tab also looks every few seconds (Look, storage-loss.ts
\*   LOOK_EVERY), so storage emptied under a tab that writes nothing is
\*   written back without waiting for an edit or the foreground (WrittenBack).
\*   Without it (the code before, abce463bb), an idle tab never looks.
\* - storage found empty at the next start is said, by the page's mark.
\* Not modelled: the page hears of a pending write by a message from the
\* engine worker, so a close in the instant between an edit and that message
\* is not asked about; a tab ended in the middle of writing everything again
\* leaves part of it, which the next start does not call cleared.
\* TabRecovery.tla Recoverable says a refused edit stays in memory while the
\* tab is open; it has no Close, Evict or first start, which this adds.
EXTENDS Integers
CONSTANT Code, Evicts, Looks
Files == {"meta", "comp"}
VARIABLES mem, disk, touched, parked, full, open, told, silent, evicted, started, memOnly, look
vars == <<mem, disk, touched, parked, full, open, told, silent, evicted, started, memOnly, look>>

Init ==
  /\ full \in BOOLEAN
  \* store.ts boot creates its folder first: with no room, today that throws
  \* and the tab does not start (web-storage-full.test.ts); fixed, it starts
  \* in memory (local-copy.ts open) with nothing stored
  /\ memOnly = (full /\ Code = "fixed")
  /\ mem = [f \in Files |-> IF memOnly THEN -1 ELSE 0]
  /\ disk = [f \in Files |-> IF memOnly THEN -1 ELSE 0]
  /\ touched = {} /\ parked = {}
  /\ open = TRUE /\ told = memOnly /\ silent = FALSE /\ evicted = FALSE
  /\ started = (~full \/ Code = "fixed")
  /\ look = FALSE

dirty == \E f \in Files : disk[f] # mem[f]
\* the page asks before the tab closes (leave-guard.ts, local-copy.ts unsaved)
asks == touched # {} \/ parked # {} \/ (memOnly /\ dirty)
\* storage holds nothing of the project: the next start says what went
wholeGone == \A f \in Files : disk[f] = -1

Edit(f) ==
  /\ open /\ started /\ mem[f] < 2
  /\ mem' = [mem EXCEPT ![f] = mem[f] + 1]
  /\ touched' = touched \cup {f}
  /\ UNCHANGED <<disk, parked, full, open, told, silent, evicted, started, memOnly, look>>

\* store.ts mirror: the touched paths. The fixed tab also writes every file
\* storage lost once it sees the mirror's own file gone (SENTINEL), which it
\* looks for on a mirror with something to write, or after resuming (look).
\* A tab in memory mirrors nothing.
Mirror ==
  /\ open /\ started /\ ~full /\ ~memOnly
  /\ LET lost == IF Code = "fixed" THEN {f \in Files : disk[f] = -1} ELSE {}
         go == IF touched # {} \/ look THEN touched \cup lost ELSE {}
     IN /\ go # {}
        /\ disk' = [f \in Files |-> IF f \in go THEN mem[f] ELSE disk[f]]
  /\ touched' = {} /\ look' = FALSE
  /\ told' = (told /\ parked # {})
  /\ UNCHANGED <<mem, parked, full, open, silent, evicted, started, memOnly>>

\* a write refused (QuotaExceededError): parked; today only console.warn,
\* fixed also the status (local-copy.ts refuse)
Refused ==
  /\ open /\ started /\ full /\ ~memOnly /\ touched # {}
  /\ parked' = parked \cup touched /\ touched' = {}
  /\ told' = (told \/ Code = "fixed")
  /\ UNCHANGED <<mem, disk, full, open, silent, evicted, started, memOnly, look>>

Room ==
  /\ full' = ~full
  /\ UNCHANGED <<mem, disk, touched, parked, open, told, silent, evicted, started, memOnly, look>>

\* moga.ts visibilitychange: resumeMirror. Fixed, it also looks for emptied
\* storage at the next mirror.
Resume ==
  /\ open /\ (parked # {} \/ (Code = "fixed" /\ ~look))
  /\ touched' = touched \cup parked /\ parked' = {}
  /\ look' = (look \/ Code = "fixed")
  /\ UNCHANGED <<mem, disk, full, open, told, silent, evicted, started, memOnly>>

\* store.ts mirror with nothing to write: every LOOK_EVERY (storage-loss.ts)
\* it still reads the mirror's own file, and the Mirror that follows writes
\* what storage lost
Look ==
  /\ Looks /\ open /\ started /\ ~memOnly /\ ~look
  /\ look' = TRUE
  /\ UNCHANGED <<mem, disk, touched, parked, full, open, told, silent, evicted, started, memOnly>>

\* the browser reclaims the origin's file system while the tab is open
Evict ==
  /\ Evicts /\ open /\ ~evicted
  /\ disk' = [f \in Files |-> -1] /\ evicted' = TRUE
  /\ UNCHANGED <<mem, touched, parked, full, open, told, silent, started, memOnly, look>>

\* the tab ends (closed, reloaded, discarded). Fixed, it is not silent when the
\* page asked first, or when storage holds nothing and the next start says so.
Close ==
  /\ open
  /\ open' = FALSE
  /\ silent' = (silent \/ (started /\ dirty /\ IF Code = "today" THEN TRUE ELSE ~asks /\ ~wholeGone))
  /\ UNCHANGED <<mem, disk, touched, parked, full, told, evicted, started, memOnly, look>>

Next == Mirror \/ Refused \/ Room \/ Resume \/ Evict \/ Close \/ Look \/ \E f \in Files : Edit(f)
\* the mirror runs every second (moga.ts) and the look every few seconds: each
\* happens unless the tab closes or storage fills first; edits, Resume (the
\* foreground) and the browser are not fair: they may never happen
Spec == Init /\ [][Next]_vars /\ WF_vars(Mirror) /\ WF_vars(Look)

NoSilentLoss == ~silent
AlwaysStarts == started
\* while the tab is open, what is not in storage is still in memory and will be
\* tried again, was lost by storage and is written again at the next mirror,
\* or is in a tab that says it runs in memory (TabRecovery.tla Recoverable)
Recoverable ==
  open => \A f \in Files : disk[f] = mem[f] \/ f \in touched \cup parked \/ (Code = "fixed" /\ disk[f] = -1) \/ memOnly
\* a parked write is said in the status (cloud_sync_status local: 未保存到本机)
SaysUnsaved == parked # {} => told
\* a file storage lost while memory holds it
lostHere == \E f \in Files : disk[f] = -1 /\ mem[f] # -1
\* storage emptied under the open tab is written back from memory, even when
\* the tab writes nothing and stays in the background, unless storage fills
\* or the tab ends first (then NoSilentLoss and the next start say it); a tab
\* in memory stores nothing (StartInMemory)
WrittenBack == (open /\ ~full /\ ~memOnly /\ lostHere) ~> (~open \/ full \/ ~lostHere)
=============================================================================
