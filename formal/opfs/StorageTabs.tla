---------------------------- MODULE StorageTabs ----------------------------
\* #2046: browser storage emptied under two open tabs of one site. Each tab
\* keeps the projects it read in memory and mirrors what it changes to the one
\* storage they share (web/src/store.ts); tab a never read project q (it
\* waits in storage, unloaded), tab b has both p and q open. A file is the set
\* of edits it holds (an edit is the tab that made it); Gone is a file that is
\* not there. A mirror merges as the tabs do (tabs.ts): a file this tab
\* changed takes storage's edits and its own (merged onto storage's), a file it
\* did not change takes storage's, and the other tab takes what a mirror wrote
\* unless it changed it since. A tab that found storage emptied, or started
\* afresh by another tab, has nothing it agreed with storage left to merge
\* from: its own files win (storage-emptied.ts emptiedUnder).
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
\* Restart: a third tab started afresh on the emptied storage (FreshStart):
\* it writes an empty start project p and a start: generation, and tells.
\* "none": no such tab. "adopt": the code before: a tab that writes its memory
\* over it keeps the start generation and tells nobody, so the other tab, with
\* the same old generation, also sees restarted and writes its own files over
\* the first's write-back (an edit is lost). "renew": the code now
\* (storage-loss.ts keep): it writes a repair generation of its own and tells,
\* so the other tab sees repaired and merges.
\* A loss is silent when a tab closes holding an edit storage lacks, no other
\* open tab holds it, its page did not ask, and storage is not wholly empty
\* (then the next start says what went: StorageLoss.tla). An edit made since
\* storage was emptied is overwritten when it is in neither storage nor an
\* open tab though no tab closed with it (NoOverwrite).
\* NoGen: "none": both tabs read the generation at their start. Otherwise
\* storage was full when both started, so neither has one (0), and storage
\* holds none: such a tab takes p, the start project it read, gone for
\* storage emptied, and its first write, once storage has room, writes a
\* generation and tells. Told of a new generation, "restart" (the code
\* before, b140cb82f) reads it as a tab with one does: a start one is a fresh
\* start, its files win, and the other tab's edit is lost (NoOverwrite).
\* "keep" (the code before, 6aa2bcb54): that first generation is a start one
\* too, and a start one is taken, a repair one merged onto; but a third tab's
\* fresh start on emptied storage (Restart) is then taken as well, and the
\* project only the other tab holds is never written back (NoSilentLoss).
\* "first" (the code now, storage-loss.ts look and keep): a start generation
\* comes only from a start that read storage empty (FreshStart); the first
\* one a tab writes later, or a start that found projects there, is a first
\* one (Firsts). A tab with none takes a first one, writes its memory over a
\* start one (restarted) and merges onto a repair one. A first one is never
\* written over: it emptied nothing, so a tab with a generation that finds
\* it merges onto it as onto a repair one. NoOverwrite counts edits
\* from the start, until storage is emptied (then from there on, as with a
\* generation).
\* Not modelled: refused writes (StorageLoss.tla; a write-back's generation
\* storage refused stays owed, storage-loss.ts due, test/web-local-copy) and
\* the first start.
EXTENDS Integers
CONSTANT Code, Tells, Restart, NoGen, Looks
Tabs == {"a", "b"}
Files == {"p", "q"}
Held == [t \in Tabs |-> IF t = "a" THEN {"p"} ELSE {"p", "q"}]
Gone == {"gone"}
VARIABLES mem, disk, touched, sent, seen, gens, starts, firsts, heard, open,
          silent, evicted, restarted, late, left
vars == <<mem, disk, touched, sent, seen, gens, starts, firsts, heard, open,
          silent, evicted, restarted, late, left>>

Init ==
  /\ disk = [f \in Files |-> {}]
  /\ mem = [t \in Tabs |-> [f \in Files |-> IF f \in Held[t] THEN {} ELSE Gone]]
  /\ touched = [t \in Tabs |-> {}]
  \* the generation written at the first start, read by both tabs
  \* (none when storage was full at both starts)
  /\ LET g == IF NoGen = "none" THEN 1 ELSE 0
     IN sent = g /\ seen = [t \in Tabs |-> g] /\ gens = g /\ starts = IF g = 1 THEN {1} ELSE {}
  /\ firsts = {}
  /\ heard = [t \in Tabs |-> FALSE]
  /\ open = [t \in Tabs |-> TRUE]
  /\ silent = FALSE /\ evicted = FALSE /\ restarted = FALSE
  /\ late = [f \in Files |-> {}] /\ left = [f \in Files |-> {}]

wholeGone == \A f \in Files : disk[f] = Gone
\* the page asks before the tab closes: a write waits for the mirror, or the
\* tab was told of a new generation and has not looked yet
asks(t) == touched[t] # {} \/ heard[t]

Edit(t, f) ==
  /\ open[t] /\ f \in Held[t] /\ t \notin mem[t][f]
  /\ mem' = [mem EXCEPT ![t][f] = mem[t][f] \cup {t}]
  /\ touched' = [touched EXCEPT ![t] = touched[t] \cup {f}]
  /\ late' = IF evicted \/ NoGen # "none" THEN [late EXCEPT ![f] = late[f] \cup {t}] ELSE late
  /\ UNCHANGED <<disk, sent, seen, gens, starts, firsts, heard, open, silent, evicted, restarted, left>>

\* a tab with no generation: p gone, or told of a new one
Stale(t) ==
  IF Code = "exists" THEN sent = 0
  ELSE IF Code = "generation" /\ seen[t] = 0 THEN disk["p"] = Gone \/
         (heard[t] /\ sent # 0 /\ (NoGen = "restart" \/
           (NoGen = "keep" /\ sent \notin starts) \/
           (NoGen = "first" /\ sent \notin firsts)))
  ELSE sent # seen[t]

\* A mirror runs with something to write or when told; Looks (storage-loss.ts
\* LOOK_EVERY): also every few seconds with nothing to write, when it acts
\* only on what it finds stale (found kept, it writes nothing and keeps its
\* generation, or none: storage-loss.ts look).
Mirror(t) ==
  /\ open[t] /\ (touched[t] # {} \/ heard[t] \/ (Looks /\ Stale(t)))
  /\ LET none == Code = "generation" /\ seen[t] = 0
         stale == Stale(t)
         \* written over another tab's fresh start (store.ts 'restarted')
         over == Code = "generation" /\ stale /\ sent \in starts
         \* nothing agreed with storage is left: this tab's files win
         mine == stale /\ (sent = 0 \/ over)
         go == touched[t] \cup (IF stale THEN Held[t] ELSE {})
         val(f) == IF mine \/ disk[f] = Gone THEN mem[t][f]
                   ELSE IF f \in touched[t] THEN disk[f] \cup mem[t][f]
                   ELSE disk[f]
         d2 == [f \in Files |-> IF f \in go THEN val(f) ELSE disk[f]]
         \* a write-back's generation, or a first one (start) once storage has
         \* room (storage-loss.ts due)
         first == none /\ ~stale /\ sent = 0 /\ touched[t] # {}
         fresh == (stale /\ (sent = 0 \/ (over /\ Restart = "renew"))) \/ first
     IN /\ disk' = d2
        /\ mem' = [u \in Tabs |-> [f \in Files |->
              IF f \in go /\ f \in Held[u] /\ (u = t \/ f \notin touched[u]) THEN d2[f] ELSE mem[u][f]]]
        \* the first generation is a start one in the code before, a first one now
        /\ starts' = IF first /\ NoGen # "first" THEN starts \cup {gens + 1} ELSE starts
        /\ firsts' = IF first THEN firsts \cup {gens + 1} ELSE firsts
        /\ IF Code = "exists"
             THEN /\ sent' = IF stale THEN 1 ELSE sent
                  /\ UNCHANGED <<seen, gens>>
                  /\ heard' = [heard EXCEPT ![t] = FALSE]
             ELSE /\ sent' = IF fresh THEN gens + 1 ELSE sent
                  /\ gens' = IF fresh THEN gens + 1 ELSE gens
                  /\ seen' = [seen EXCEPT ![t] = IF fresh THEN gens + 1 ELSE sent]
                  /\ heard' = [u \in Tabs |-> IF u = t THEN FALSE ELSE heard[u] \/ (fresh /\ Tells)]
  /\ touched' = [touched EXCEPT ![t] = {}]
  /\ UNCHANGED <<open, silent, evicted, restarted, late, left>>

\* the browser reclaims the site's storage while tabs are open
Evict ==
  /\ ~evicted /\ \E t \in Tabs : open[t]
  /\ disk' = [f \in Files |-> Gone] /\ sent' = 0 /\ evicted' = TRUE
  \* counted from here on, as with a generation (NoGen)
  /\ late' = [f \in Files |-> {}]
  /\ UNCHANGED <<mem, touched, seen, gens, starts, firsts, heard, open, silent, restarted, left>>

\* a third tab starts on storage with no generation: its empty start project
\* and a start generation, told to the others (store.ts boot, keepSentinel)
FreshStart ==
  /\ Restart # "none" /\ evicted /\ ~restarted /\ sent = 0
  /\ disk' = [disk EXCEPT !["p"] = {"c"}]
  /\ sent' = gens + 1 /\ gens' = gens + 1 /\ starts' = starts \cup {gens + 1}
  /\ heard' = [u \in Tabs |-> heard[u] \/ Tells]
  /\ restarted' = TRUE
  /\ UNCHANGED <<mem, touched, seen, firsts, open, silent, evicted, late, left>>

Close(t) ==
  /\ open[t]
  /\ open' = [open EXCEPT ![t] = FALSE]
  /\ silent' = (silent \/ (~asks(t) /\ ~wholeGone /\
        \E f \in Held[t] : disk[f] # mem[t][f]
           /\ ~\E u \in Tabs \ {t} : open[u] /\ f \in Held[u] /\ mem[u][f] = mem[t][f]))
  \* what it held goes with it: said (it asked, or the next start says it),
  \* or a silent loss above
  /\ left' = [f \in Files |-> left[f] \cup (IF f \in Held[t] THEN mem[t][f] ELSE {})]
  /\ UNCHANGED <<mem, disk, touched, sent, seen, gens, starts, firsts, heard, evicted, restarted, late>>

Next == Evict \/ FreshStart \/ \E t \in Tabs : Mirror(t) \/ Close(t) \/ \E f \in Files : Edit(t, f)
Spec == Init /\ [][Next]_vars

NoSilentLoss == ~silent
NoOverwrite ==
  \A f \in Files : \A e \in late[f] :
     e \in disk[f] \/ e \in left[f] \/ \E u \in Tabs : open[u] /\ e \in mem[u][f]
=============================================================================
