---------------------------- MODULE StorageTabs ----------------------------
\* #2046: browser storage emptied under two open tabs of one site. Each tab
\* keeps the projects it read in memory and mirrors what it changes to the one
\* storage they share (web/src/store.ts); tab a never read project q (it
\* waits in storage, unloaded), tab b has both p and q open. A file is a
\* version number; -1 is a file that is not there. A mirror merges as the
\* tabs do (tabs.ts): a file this tab did not change since it last agreed with
\* storage takes storage's, and the other tab takes what a mirror wrote unless
\* it changed it since.
\* When a tab's mirror finds storage emptied, it writes all of its memory again
\* (StorageLoss.tla models one tab). How it finds out:
\* Code = "exists": the code before (5fa96686c): the mirror's own file
\* (.moga-kept) is gone. Once one tab wrote it back, the other finds it there
\* and never writes its memory back: q, which only b holds, is lost.
\* Code = "generation": the code now (web/src/storage-loss.ts): the file holds
\* a generation; each tab keeps the one it read or wrote, and a different one
\* (or none) is storage emptied. A tab that writes a new generation tells the
\* others (Tells), which look at once, and their page asks before closing
\* until they have (store.ts hear: local.writing).
\* A loss is silent when a tab closes holding a version storage lacks, no
\* other open tab holds it, its page did not ask, and storage is not wholly
\* empty (then the next start says what went: StorageLoss.tla).
\* Not modelled: a tab started afresh on the emptied storage (store.ts
\* 'restarted'), refused writes and the first start (StorageLoss.tla).
EXTENDS Integers
CONSTANT Code, Tells
Tabs == {"a", "b"}
Files == {"p", "q"}
Held == [t \in Tabs |-> IF t = "a" THEN {"p"} ELSE {"p", "q"}]
VARIABLES mem, disk, touched, sent, seen, gens, heard, open, silent, evicted
vars == <<mem, disk, touched, sent, seen, gens, heard, open, silent, evicted>>

Init ==
  /\ disk = [f \in Files |-> 0]
  /\ mem = [t \in Tabs |-> [f \in Files |-> IF f \in Held[t] THEN 0 ELSE -1]]
  /\ touched = [t \in Tabs |-> {}]
  \* the generation written at the first start, read by both tabs
  /\ sent = 1 /\ seen = [t \in Tabs |-> 1] /\ gens = 1
  /\ heard = [t \in Tabs |-> FALSE]
  /\ open = [t \in Tabs |-> TRUE]
  /\ silent = FALSE /\ evicted = FALSE

wholeGone == \A f \in Files : disk[f] = -1
\* the page asks before the tab closes: a write waits for the mirror, or the
\* tab was told of a new generation and has not looked yet
asks(t) == touched[t] # {} \/ heard[t]

Edit(t, f) ==
  /\ open[t] /\ f \in Held[t] /\ mem[t][f] < 1
  /\ mem' = [mem EXCEPT ![t][f] = mem[t][f] + 1]
  /\ touched' = [touched EXCEPT ![t] = touched[t] \cup {f}]
  /\ UNCHANGED <<disk, sent, seen, gens, heard, open, silent, evicted>>

Mirror(t) ==
  /\ open[t] /\ (touched[t] # {} \/ heard[t])
  /\ LET emptied == IF Code = "exists" THEN sent = 0 ELSE sent # seen[t]
         go == touched[t] \cup (IF emptied THEN Held[t] ELSE {})
         val(f) == IF f \in touched[t] \/ disk[f] = -1 THEN mem[t][f] ELSE disk[f]
         d2 == [f \in Files |-> IF f \in go THEN val(f) ELSE disk[f]]
         fresh == emptied /\ sent = 0
     IN /\ disk' = d2
        /\ mem' = [u \in Tabs |-> [f \in Files |->
              IF f \in go /\ f \in Held[u] /\ (u = t \/ f \notin touched[u]) THEN d2[f] ELSE mem[u][f]]]
        /\ IF Code = "exists"
             THEN /\ sent' = IF emptied THEN 1 ELSE sent
                  /\ UNCHANGED <<seen, gens>>
                  /\ heard' = [heard EXCEPT ![t] = FALSE]
             ELSE /\ sent' = IF fresh THEN gens + 1 ELSE sent
                  /\ gens' = IF fresh THEN gens + 1 ELSE gens
                  /\ seen' = [seen EXCEPT ![t] = IF fresh THEN gens + 1 ELSE sent]
                  /\ heard' = [u \in Tabs |-> IF u = t THEN FALSE ELSE heard[u] \/ (fresh /\ Tells)]
  /\ touched' = [touched EXCEPT ![t] = {}]
  /\ UNCHANGED <<open, silent, evicted>>

\* the browser reclaims the site's storage while tabs are open
Evict ==
  /\ ~evicted /\ \E t \in Tabs : open[t]
  /\ disk' = [f \in Files |-> -1] /\ sent' = 0 /\ evicted' = TRUE
  /\ UNCHANGED <<mem, touched, seen, gens, heard, open, silent>>

Close(t) ==
  /\ open[t]
  /\ open' = [open EXCEPT ![t] = FALSE]
  /\ silent' = (silent \/ (~asks(t) /\ ~wholeGone /\
        \E f \in Held[t] : disk[f] # mem[t][f]
           /\ ~\E u \in Tabs \ {t} : open[u] /\ f \in Held[u] /\ mem[u][f] = mem[t][f]))
  /\ UNCHANGED <<mem, disk, touched, sent, seen, gens, heard, evicted>>

Next == Evict \/ \E t \in Tabs : Mirror(t) \/ Close(t) \/ \E f \in Files : Edit(t, f)
Spec == Init /\ [][Next]_vars

NoSilentLoss == ~silent
=============================================================================
