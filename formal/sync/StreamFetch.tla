---------------------------- MODULE StreamFetch ----------------------------
EXTENDS Naturals
CONSTANT Policy
\* One destination of ops/cloud-fetch.ts fetchPlaced. Two chunks, one retry
\* per chunk. The prefix in ops/download.ts is separate from the temporary
\* file in ops/chunk-fetch.ts. A transient failure may keep a resumable
\* prefix. A retry must never append that prefix twice to the staged file.
\* ops/write-atomic.ts renameWhenFree is one step per path. A process crash
\* and the subsequent sweep belong to CrashWrite.
VARIABLES phase, staged, prefix, tries, temp, disk, cancelled, valid
vars == <<phase, staged, prefix, tries, temp, disk, cancelled, valid>>
Init == /\ phase = "read" /\ staged = 0 /\ prefix = FALSE /\ tries = 0
        /\ temp = TRUE /\ disk = "old" /\ cancelled = FALSE /\ valid = FALSE

Read == /\ phase = "read" /\ ~prefix
        /\ prefix' = TRUE
        /\ UNCHANGED <<phase, staged, tries, temp, disk, cancelled, valid>>
Cut == /\ phase = "read" /\ prefix /\ tries = 0
       /\ tries' = 1
       /\ staged' = IF Policy = "duplicate" THEN staged + 1 ELSE staged
       /\ UNCHANGED <<phase, prefix, temp, disk, cancelled, valid>>
\* Only the completed chunk with its digest checked reaches the writer.
Append == /\ phase = "read" /\ prefix
          /\ staged' = staged + 1 /\ prefix' = FALSE /\ tries' = 0
          /\ phase' = IF staged' >= 2 THEN "check" ELSE "read"
          /\ disk' = IF Policy = "direct" THEN "partial" ELSE disk
          /\ UNCHANGED <<temp, cancelled, valid>>
\* Whole-file size and digest. A mismatch must take the failure path.
Check == /\ phase = "check" /\ valid' \in BOOLEAN
         /\ phase' = IF valid' \/ Policy = "unchecked" THEN "ready" ELSE "cleanup"
         /\ UNCHANGED <<staged, prefix, tries, temp, disk, cancelled>>
\* Exhausted retries may keep a prefix for a later call. A permanent
\* failure (missing or corrupt chunk, write or rename error) drops it.
Exhaust == /\ phase = "read" /\ prefix /\ tries = 1
           /\ phase' = "cleanup"
           /\ UNCHANGED <<staged, prefix, tries, temp, disk, cancelled, valid>>
Error == /\ phase \in {"read", "ready"}
         /\ phase' = "cleanup"
         /\ prefix' = FALSE
         /\ disk' = IF Policy = "unlink" THEN "absent" ELSE disk
         /\ UNCHANGED <<staged, tries, temp, cancelled, valid>>
Cancel == /\ phase \in {"read", "check", "ready"} /\ ~cancelled
          /\ cancelled' = TRUE
          /\ phase' = IF Policy = "late" /\ phase = "ready" THEN "ready" ELSE "cleanup"
          /\ UNCHANGED <<staged, prefix, tries, temp, disk, valid>>
Cleanup == /\ phase = "cleanup" /\ phase' = "failed"
           /\ temp' = (Policy = "leak") /\ prefix' = (prefix /\ ~cancelled)
           /\ UNCHANGED <<staged, tries, disk, cancelled, valid>>
Rename == /\ phase = "ready" /\ phase' = "done"
          /\ disk' = "new" /\ temp' = FALSE
          /\ UNCHANGED <<staged, prefix, tries, cancelled, valid>>
Next == Read \/ Cut \/ Append \/ Check \/ Exhaust \/ Error \/ Cancel \/ Cleanup \/ Rename
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
Atomic == IF phase = "done" THEN disk = "new" ELSE disk = "old"
Verified == disk = "new" => valid
Stopped == cancelled => disk = "old"
Released == phase \in {"failed", "done"} => (~temp /\ (cancelled => ~prefix))
Once == staged <= 2 /\ (phase = "read" => staged < 2)
Finishes == <>(phase \in {"failed", "done"})
=============================================================================
