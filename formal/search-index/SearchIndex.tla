---------------------------- MODULE SearchIndex ----------------------------
(* Search's index in the web version, kept in browser storage and shared by the tabs of one browser (#2437):
   web/src/search-db.ts (the turns, the lock, the files) and ops/search-index.ts (the stamp each write leaves, and what a
   tab knows of the index read again when the stamp is not the one it left).

   The opfs-sahpool VFS holds its files open, so one tab at a time may have them. A tab that wants them says so to the
   others and asks for a Web Lock; the lock goes to the tabs asking in turn. A tab that has the files keeps them for its
   searches and gives them up when another tab asks, or after IDLE with no search. A tab the browser freezes (a page
   left, kept for the back button) does neither until it is thawed, so it gives them up, or stops asking, as it is left;
   and a search that waits past WAIT (for a tab frozen in the middle of a search) searches an index of its own in memory.
   Its request stays, so that the searches after it do not wait again: a tab whose request is late searches in memory at
   once, and when the lock comes to it with no search waiting, it gives it back.
   Each search brings the index up to the lines it is given and writes what changed, with a new stamp; a tab whose
   knowledge of the index (each key's words, kept in memory between its searches) has another stamp than the files
   reads it again first.

   Exclusive: no two tabs have the files at once. Fresh: no tab writes from what it knew of an index another tab has
   written since. Told: a tab that has the files knows when another waits for them, so none waits out its IDLE. Left: a
   frozen tab has the files, or its request for them, only in the middle of a search. Ends: a
   search a tab asks for ends, unless that tab is frozen.

   The configs: SearchIndex as built (passes); NoLock, a tab opening the files without the lock (Exclusive violated);
   NoStamp, a tab trusting what it knows without checking the stamp (Fresh violated); NoHear, a tab that hears another
   ask only once it has the files, not while it asks for them itself (Told violated); NoLeave, a page left that keeps
   the files (Left violated); NoWait, a search waiting on the
   lock however long a frozen tab keeps it (Ends violated). *)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS Tabs, MaxWrites, Lock, Stamp, Hear, Leave, Wait

None == "none"
Other == MaxWrites + 1

VARIABLES
    pc,       \* each tab: "idle", "asking" (for the lock), "searching" (with the files), "memory" (in its own index)
    holder,   \* the tab the lock is granted to, or None
    queue,    \* the tabs asking for the lock, in the order they asked
    open,     \* each tab: whether it has the files open
    wanted,   \* each tab: whether another tab has said it wants the files since this one asked for them
    frozen,   \* each tab: whether the browser has frozen it
    disk,     \* the stamp the index in storage has: one more for each write
    known,    \* each tab: the stamp of the index as it knows it (Other: what it knows is of another index, its own in memory)
    stale     \* a tab wrote from what it knew of an index written since by another

vars == <<pc, holder, queue, open, wanted, frozen, disk, known, stale>>

TypeOK ==
    /\ pc \in [Tabs -> {"idle", "asking", "searching", "memory"}]
    /\ holder \in Tabs \cup {None}
    /\ open \in [Tabs -> BOOLEAN]
    /\ wanted \in [Tabs -> BOOLEAN]
    /\ frozen \in [Tabs -> BOOLEAN]
    /\ disk \in 0..MaxWrites
    /\ known \in [Tabs -> 0..Other]
    /\ stale \in BOOLEAN

Init ==
    /\ pc = [t \in Tabs |-> "idle"]
    /\ holder = None
    /\ queue = <<>>
    /\ open = [t \in Tabs |-> FALSE]
    /\ wanted = [t \in Tabs |-> FALSE]
    /\ frozen = [t \in Tabs |-> FALSE]
    /\ disk = 0
    /\ known = [t \in Tabs |-> Other]
    /\ stale = FALSE

Remove(s, t) == SelectSeq(s, LAMBDA x: x # t)
Asks(t) == \E i \in 1..Len(queue) : queue[i] = t
\* A request a search gave up on.
Late(t) == Asks(t) /\ pc[t] # "asking"

\* A search asked for: with the files already, it starts; else the tab tells the others and asks for the lock.
Ask(t) ==
    /\ pc[t] = "idle" /\ ~frozen[t]
    /\ IF holder = t
       THEN /\ pc' = [pc EXCEPT ![t] = "searching"]
            /\ UNCHANGED <<holder, queue, open, wanted>>
       ELSE IF Late(t)
       THEN /\ pc' = [pc EXCEPT ![t] = "memory"]
            /\ UNCHANGED <<holder, queue, open, wanted>>
       ELSE IF Lock
       THEN /\ pc' = [pc EXCEPT ![t] = "asking"]
            /\ queue' = Append(queue, t)
            /\ wanted' = [u \in Tabs |-> wanted[u] \/ (u # t /\ (holder = u \/ (Hear /\ pc[u] = "asking")))]
            /\ UNCHANGED <<holder, open>>
       \* NoLock: the files opened at once
       ELSE /\ pc' = [pc EXCEPT ![t] = "searching"]
            /\ open' = [open EXCEPT ![t] = TRUE]
            /\ UNCHANGED <<holder, queue, wanted>>
    /\ UNCHANGED <<frozen, disk, known, stale>>

\* The browser grants the lock to the first tab asking (navigator.locks), and that tab opens the files (unpauseVfs);
\* a tab whose request is late gives it back.
Grant ==
    /\ holder = None /\ queue # <<>>
    /\ LET t == Head(queue) IN
       /\ queue' = Tail(queue)
       /\ IF Late(t)
          THEN UNCHANGED <<holder, open, pc>>
          ELSE /\ holder' = t
               /\ open' = [open EXCEPT ![t] = TRUE]
               /\ pc' = [pc EXCEPT ![t] = "searching"]
    /\ UNCHANGED <<wanted, frozen, disk, known, stale>>

\* A search with the files: the stamp checked (what the tab knows read again when it is another), the lines that
\* changed written with a new stamp (or nothing written), and the files given up if another tab asked meanwhile.
Search(t) ==
    /\ pc[t] = "searching" /\ ~frozen[t]
    /\ LET k == IF Stamp /\ known[t] # disk THEN disk ELSE known[t] IN
       \E write \in BOOLEAN :
          /\ write => disk < MaxWrites
          /\ disk' = IF write THEN disk + 1 ELSE disk
          /\ stale' = (stale \/ (write /\ k # disk))
          /\ known' = [known EXCEPT ![t] = IF write THEN disk + 1 ELSE k]
    /\ pc' = [pc EXCEPT ![t] = "idle"]
    /\ IF wanted[t] /\ holder = t
       THEN /\ holder' = None
            /\ open' = [open EXCEPT ![t] = FALSE]
            /\ wanted' = [wanted EXCEPT ![t] = FALSE]
       ELSE /\ open' = IF holder = t THEN open ELSE [open EXCEPT ![t] = FALSE]
            /\ UNCHANGED <<holder, wanted>>
    /\ UNCHANGED <<queue, frozen>>

\* Between searches: the files given up when another tab asked, or after IDLE with none.
LetGo(t) ==
    /\ pc[t] = "idle" /\ holder = t /\ ~frozen[t]
    /\ holder' = None
    /\ open' = [open EXCEPT ![t] = FALSE]
    /\ wanted' = [wanted EXCEPT ![t] = FALSE]
    /\ UNCHANGED <<pc, queue, frozen, disk, known, stale>>

\* Past WAIT: the tab searches an index of its own in memory, its request still made.
GiveUp(t) ==
    /\ Wait /\ pc[t] = "asking" /\ ~frozen[t]
    /\ pc' = [pc EXCEPT ![t] = "memory"]
    /\ UNCHANGED <<holder, queue, open, wanted, frozen, disk, known, stale>>

\* The search in memory ends; what the tab knows is of that index now, so the files' index is read again next time.
Memory(t) ==
    /\ pc[t] = "memory" /\ ~frozen[t]
    /\ pc' = [pc EXCEPT ![t] = "idle"]
    /\ known' = [known EXCEPT ![t] = Other]
    /\ UNCHANGED <<holder, queue, open, wanted, frozen, disk, stale>>

\* A tab frozen: one not in the middle of a search gives the files up, or its request for them, as it is left.
Freeze(t) ==
    /\ ~frozen[t]
    /\ frozen' = [frozen EXCEPT ![t] = TRUE]
    /\ IF Leave /\ pc[t] # "searching"
       THEN /\ holder' = IF holder = t THEN None ELSE holder
            /\ open' = [open EXCEPT ![t] = FALSE]
            /\ wanted' = [wanted EXCEPT ![t] = FALSE]
            /\ queue' = Remove(queue, t)
            /\ pc' = IF pc[t] = "asking" THEN [pc EXCEPT ![t] = "memory"] ELSE pc
       ELSE UNCHANGED <<pc, holder, queue, open, wanted>>
    /\ UNCHANGED <<disk, known, stale>>
Thaw(t) == /\ frozen[t] /\ frozen' = [frozen EXCEPT ![t] = FALSE] /\ UNCHANGED <<pc, holder, queue, open, wanted, disk, known, stale>>

Next ==
    \/ Grant
    \/ \E t \in Tabs : Ask(t) \/ Search(t) \/ LetGo(t) \/ GiveUp(t) \/ Memory(t) \/ Freeze(t) \/ Thaw(t)

\* Every tab that is not frozen goes on; the browser need never thaw a frozen one.
Fairness ==
    /\ WF_vars(Grant)
    /\ \A t \in Tabs : WF_vars(Search(t)) /\ WF_vars(GiveUp(t)) /\ WF_vars(Memory(t))

Spec == Init /\ [][Next]_vars /\ Fairness

Exclusive == \A t, u \in Tabs : open[t] /\ open[u] => t = u
Fresh == ~stale
Told == holder # None /\ queue # <<>> => wanted[holder]
Left == \A t \in Tabs : frozen[t] /\ pc[t] # "searching" => holder # t /\ ~Asks(t)
Ends == \A t \in Tabs : pc[t] = "asking" ~> (pc[t] # "asking" \/ frozen[t])
=============================================================================
