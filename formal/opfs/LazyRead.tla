------------------------------- MODULE LazyRead -------------------------------
EXTENDS TLC
CONSTANTS Serialize, Ancestors
VARIABLES read, pending, disk, memory
vars == <<read, pending, disk, memory>>
Init == /\ read = "idle" /\ pending = "none" /\ disk = TRUE /\ memory = FALSE
\* loadFolder obtains a file, then take awaits its bytes or a handle.
Begin == /\ (~Serialize \/ pending # "claimed") /\ read = "idle" /\ disk /\ read' = "reading"
         /\ UNCHANGED <<pending, disk, memory>>
Delete == /\ pending = "none" /\ disk /\ pending' \in {"file", "folder"}
          /\ memory' = FALSE /\ UNCHANGED <<read, disk>>
\* mirror takes the pending path before awaiting removal.
Claim == /\ pending \in {"file", "folder"} /\ (~Serialize \/ read # "reading")
         /\ pending' = "claimed" /\ UNCHANGED <<read, disk, memory>>
Remove == /\ pending = "claimed" /\ disk' = FALSE /\ pending' = "none"
          /\ UNCHANGED <<read, memory>>
Finish == /\ read = "reading" /\ read' = "done"
          /\ memory' = (pending # "file" /\ (~Ancestors \/ pending # "folder"))
          /\ UNCHANGED <<pending, disk>>
Next == Begin \/ Delete \/ Claim \/ Remove \/ Finish \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
DeletedStaysGone == memory => (disk /\ pending = "none")
=============================================================================
