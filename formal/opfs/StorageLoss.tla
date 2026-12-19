---------------------------- MODULE StorageLoss ----------------------------
\* #2046 draft: what a person loses when browser storage refuses writes, is
\* emptied under an open tab, or is full at the first start. One tab, two
\* files (the project's moga.json and a composition), each a version number;
\* -1 in storage is a file that is not there. The tab keeps every file in
\* memory (web/src/store.ts) and mirrors the touched ones; a refused write is
\* parked (store.ts failed, TRIES folded into one step) and tried again on
\* resume. Closing the tab drops memory. A loss is silent when the tab ends
\* with memory ahead of storage and nothing told the person.
\* Evicts: whether the browser may empty storage under the open tab.
\* Code = "today": the code as #2046 measured it. "fixed": the plan (the tab
\* says what is not stored, warns before it closes, writes the whole project
\* again when storage was emptied, and starts in memory when it cannot write).
\* TabRecovery.tla Recoverable says a refused edit stays in memory while the
\* tab is open; it has no Close, Evict or first start, which this adds.
EXTENDS Integers
CONSTANT Code, Evicts
Files == {"meta", "comp"}
VARIABLES mem, disk, touched, parked, full, open, told, silent, evicted, started
vars == <<mem, disk, touched, parked, full, open, told, silent, evicted, started>>

Init ==
  /\ mem = [f \in Files |-> 0]
  /\ disk = [f \in Files |-> 0]
  /\ touched = {} /\ parked = {}
  /\ full \in BOOLEAN
  /\ open = TRUE /\ told = FALSE /\ silent = FALSE /\ evicted = FALSE
  \* store.ts boot creates its folder first: with no room, today that throws
  \* and the tab does not start (web-storage-full.test.ts)
  /\ started = (~full \/ Code = "fixed")

dirty == \E f \in Files : disk[f] # mem[f]

Edit(f) ==
  /\ open /\ started /\ mem[f] < 2
  /\ mem' = [mem EXCEPT ![f] = mem[f] + 1]
  /\ touched' = touched \cup {f}
  /\ UNCHANGED <<disk, parked, full, open, told, silent, evicted, started>>

\* store.ts mirror: only the touched paths. The fixed tab also writes a file
\* storage lost (it notices its folder emptied on the next mirror).
Mirror ==
  /\ open /\ started /\ ~full
  /\ LET lost == IF Code = "fixed" THEN {f \in Files : disk[f] = -1} ELSE {}
         go == touched \cup lost
     IN /\ go # {}
        /\ disk' = [f \in Files |-> IF f \in go THEN mem[f] ELSE disk[f]]
  /\ touched' = {}
  /\ told' = (told /\ parked # {})
  /\ UNCHANGED <<mem, parked, full, open, silent, evicted, started>>

\* a write refused (QuotaExceededError): parked; today only console.warn
Refused ==
  /\ open /\ started /\ full /\ touched # {}
  /\ parked' = parked \cup touched /\ touched' = {}
  /\ told' = (told \/ Code = "fixed")
  /\ UNCHANGED <<mem, disk, full, open, silent, evicted, started>>

Room ==
  /\ full' = ~full
  /\ UNCHANGED <<mem, disk, touched, parked, open, told, silent, evicted, started>>

\* moga.ts visibilitychange: resumeMirror
Resume ==
  /\ open /\ parked # {}
  /\ touched' = touched \cup parked /\ parked' = {}
  /\ UNCHANGED <<mem, disk, full, open, told, silent, evicted, started>>

\* the browser reclaims the origin's file system while the tab is open
Evict ==
  /\ Evicts /\ open /\ ~evicted
  /\ disk' = [f \in Files |-> -1] /\ evicted' = TRUE
  /\ UNCHANGED <<mem, touched, parked, full, open, told, silent, started>>

\* the tab ends (closed, reloaded, discarded). The fixed tab asks first
\* whenever memory is ahead of storage (beforeunload), so a loss is not silent.
Close ==
  /\ open
  /\ open' = FALSE
  /\ silent' = (silent \/ (started /\ dirty /\ ~told /\ Code = "today"))
  /\ UNCHANGED <<mem, disk, touched, parked, full, told, evicted, started>>

Next == Mirror \/ Refused \/ Room \/ Resume \/ Evict \/ Close \/ \E f \in Files : Edit(f)
Spec == Init /\ [][Next]_vars

NoSilentLoss == ~silent
AlwaysStarts == started
\* while the tab is open, what is not in storage is still in memory and will be
\* tried again (TabRecovery.tla Recoverable, with eviction)
Recoverable == open => \A f \in Files : disk[f] = mem[f] \/ f \in touched \cup parked \/ (Code = "fixed" /\ disk[f] = -1)
=============================================================================
