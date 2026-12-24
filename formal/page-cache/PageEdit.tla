----------------------------- MODULE PageEdit -----------------------------
EXTENDS Naturals
\* A page's files are edited while its browser may be open. `Cached` hashes them, looks for a kept frame under that
\* hash, tells the browser when the hash is another than it was opened from, has it draw, and hashes them again.
CONSTANTS Tells, Looks, Closes
Versions == 1..2
None == 0
VARIABLES files, open, from, hash, phase, shown, clean, kept
\* files: the files now.  open: the version the open browser shows.  from: the hash it was last asked with.
\* clean: nothing was edited since this frame hashed them.  kept: what the frame kept under each hash shows.
vars == <<files, open, from, hash, phase, shown, clean, kept>>
Init == /\ files = 1 /\ open = None /\ from = None /\ hash = None
        /\ phase = "idle" /\ shown = None /\ clean = TRUE
        /\ kept = [v \in Versions |-> None]
\* at most one edit in one drawing: a change undone within it leaves the same hash
Edit == /\ phase \in {"idle", "shown"} \/ clean
        /\ files' = 3 - files
        /\ clean' = IF phase \in {"idle", "shown"} THEN clean ELSE FALSE
        /\ UNCHANGED <<open, from, hash, phase, shown, kept>>
Ask == /\ phase = "idle"
       /\ hash' = files /\ clean' = TRUE
       /\ IF kept[files] # None
          THEN shown' = kept[files] /\ phase' = "shown" /\ UNCHANGED <<open, from>>
          ELSE /\ open' = IF Tells /\ from # None /\ from # files THEN None ELSE open
               /\ from' = files /\ phase' = "open" /\ UNCHANGED shown
       /\ UNCHANGED <<files, kept>>
Open == /\ phase = "open" /\ phase' = "draw"
        /\ open' = IF open = None THEN files ELSE open
        /\ UNCHANGED <<files, from, hash, shown, clean, kept>>
Draw == /\ phase = "draw" /\ phase' = "drawn" /\ shown' = open
        /\ UNCHANGED <<files, open, from, hash, clean, kept>>
Keep == LET same == files = hash
        IN /\ phase = "drawn" /\ phase' = "shown"
           /\ kept' = IF same \/ ~Looks THEN [kept EXCEPT ![hash] = shown] ELSE kept
           /\ open' = IF ~same /\ Looks /\ Closes THEN None ELSE open
           /\ UNCHANGED <<files, from, hash, shown, clean>>
End == /\ phase = "shown" /\ phase' = "idle" /\ shown' = None
       /\ UNCHANGED <<files, open, from, hash, clean, kept>>
\* a frame's file goes with age
Forget == \E v \in Versions : /\ phase = "idle" /\ kept[v] # None
                              /\ kept' = [kept EXCEPT ![v] = None]
                              /\ UNCHANGED <<files, open, from, hash, phase, shown, clean>>
Next == Edit \/ Ask \/ Open \/ Draw \/ Keep \/ End \/ Forget
Spec == Init /\ [][Next]_vars
Current == phase = "shown" /\ clean => shown = hash
Kept == \A v \in Versions : kept[v] \in {None, v}
============================================================================
