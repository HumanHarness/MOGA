---------------------------- MODULE CrashWrite ----------------------------
\* #2046: one desktop operation changing one project file, stopped by a
\* process exit, a full disk or a power cut, then a start that records what
\* is on disk and lets live sync send it. Complements MultiFile.tla (#1619),
\* which covers a two-file undo or redo and assumes the disk keeps every
\* completed write. Values: "old", "new", "half" (a cut write), "empty" (a
\* file whose data never reached the disk). test/crash-recovery.test.ts runs
\* the same points on the real code with an injected fault.
\* Write  = "rename": beside the file and renamed in (ops/write-atomic.ts,
\*          ops/project.ts writeJSON: the code);
\*          "inplace": truncated and written (writeJSON before #2046).
\* Order  = "last": history's body is stored first (write-atomic's
\*          beforeReplace, history.ts around), the file is put in after it,
\*          and a failure before the commit is whole puts the file back
\*          (putBack) and cuts the commit off the log (the code);
\*          "first": the file is written before history stores it (before).
\* Flush  = whether the file and its folder are fsync'd before the commit
\*          (history.ts flush: the code "yes"). Until then the write is not
\*          durable: a power cut may drop the rename (the file is "old").
\* TempSync = whether the new body is fsync'd beside the file before the
\*          rename (write-atomic's write inside an operation: the code "yes");
\*          without it the rename may reach the disk before the data, and a
\*          power cut before the commit leaves the file "empty".
\* PutBack = how a failed commit puts the file back: "rename" of the old body
\*          kept aside by a hard link until the commit lands, which needs no
\*          new space (ops/history-aside.ts: the code); "write" of the old
\*          body beside it and renamed in (before), which a full disk can
\*          refuse too, leaving the change with the error.
\* Cuts   = "exit": only the process ends; "power": the power may go too.
\* Guard  = whether sync holds a file that does not parse, or an empty one
\*          (ops/live-tsx.ts read: the code "yes").
\* CrashWrite.cfg is the code; the other configs keep the old behaviour as
\* counterexamples (formal/sync/check.mjs).
EXTENDS Naturals
CONSTANTS Write, Order, Flush, Guard, Cuts, TempSync, PutBack
VARIABLES pc, file, durable, commit, answer, room
vars == <<pc, file, durable, commit, answer, room>>

Init ==
  /\ pc = "start" /\ file = "old" /\ durable = TRUE /\ commit = FALSE
  /\ answer = "none" /\ room = "old"

\* "write": the file is changed; "store": history's body; "commit": the log line
Steps == IF Order = "first" THEN <<"write", "store", "commit">> ELSE <<"store", "write", "commit">>
At(i) == Steps[i]
pcIndex == CASE pc = "start" -> 1 [] pc = "s2" -> 2 [] pc = "s3" -> 3 [] OTHER -> 4
nextPc(i) == CASE i = 1 -> "s2" [] i = 2 -> "s3" [] OTHER -> "done"

\* the rename is not on the disk by itself: only the flush before the commit
\* makes it last
DoWrite ==
  /\ file' = "new"
  /\ durable' = FALSE
Step ==
  /\ pc \in {"start", "s2", "s3"}
  /\ LET s == At(pcIndex) IN
       /\ IF s = "write" THEN DoWrite
          ELSE /\ file' = file
               /\ durable' = (durable \/ (s = "commit" /\ Flush = "yes"))
       /\ commit' = (commit \/ s = "commit")
  /\ pc' = nextPc(pcIndex)
  /\ answer' = IF nextPc(pcIndex) = "done" THEN "ok" ELSE answer
  /\ UNCHANGED room

\* a full disk at the current step: the operation answers an error. Written in
\* place, the file is left cut; beside it, the file is as it was.
Full ==
  /\ pc \in {"start", "s2", "s3"}
  /\ LET s == At(pcIndex) IN
       file' \in CASE s = "write" /\ Write = "inplace" -> {"half"}
                 \* a failure after the file is in puts back its body from
                 \* before: by a rename it cannot meet the full disk; written
                 \* again it can, and the file stays changed
                 [] s = "commit" /\ Order = "last" ->
                      IF PutBack = "rename" THEN {"old"} ELSE {"old", file}
                 [] OTHER -> {file}
  /\ durable' = durable
  /\ pc' = "down" /\ answer' = "error"
  /\ UNCHANGED <<commit, room>>

\* the process ends: what it wrote stays (the system has it), a write in place
\* may be cut
Exit ==
  /\ pc \in {"start", "s2", "s3", "done"}
  /\ \/ file' = file
     \/ /\ pc # "done" /\ Write = "inplace" /\ At(pcIndex) = "write"
        /\ file' = "half"
  /\ pc' = "down"
  /\ UNCHANGED <<durable, commit, answer, room>>

\* the power goes: a change of the file that was never flushed may be lost, as
\* the old file (the rename never reached the disk) or, when its body was not
\* flushed before the rename, an empty one (the rename did, the data did not)
Power ==
  /\ Cuts = "power"
  /\ pc \in {"start", "s2", "s3", "done"}
  /\ file' \in IF durable THEN {file}
               ELSE IF TempSync = "yes" THEN {"old", file}
               ELSE {"old", "empty", file}
  /\ durable' = TRUE
  /\ pc' = "down"
  /\ UNCHANGED <<commit, answer, room>>

parses(v) == v \in {"old", "new"}
\* the next start: live sync reads the file and sends what changed
Sync ==
  /\ pc = "down"
  /\ room' = IF Guard = "yes" /\ ~parses(file) THEN room ELSE file
  /\ pc' = "synced"
  /\ UNCHANGED <<file, durable, commit, answer>>

Next == Step \/ Full \/ Exit \/ Power \/ Sync
Spec == Init /\ [][Next]_vars

\* what the others get is a whole file
WholeRoom == parses(room)
\* the file on this computer is whole after any stop
WholeFile == pc \in {"down", "synced"} => parses(file) \/ commit
\* history names what is on disk after a stop: a committed change is there
CommitOnDisk == pc \in {"down", "synced"} /\ commit => file = "new"
\* an operation that answered an error changed nothing
FailedIsNothing == answer = "error" => file = "old"
=============================================================================
