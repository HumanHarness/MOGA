--------------------------- MODULE FillAhead ---------------------------
EXTENDS Naturals, FiniteSets, Sequences
\* A preview at rest fills the frames of a film that played slow, nearest the playhead first: into memory, and on to
\* disk, one at a time. Memory holds Memory of them and the disk Disk; the frame on the screen (1) stays in memory.
\*   Wait    the frame filled last is written before another takes a place in memory
\*   Notice  the disk letting go of a frame of this film ends the filling
\*   Ask     a frame on disk is not drawn again
CONSTANTS Film, Memory, Disk, Wait, Notice, Ask
VARIABLES memory, disk, filled, owed, full
vars == <<memory, disk, filled, owed, full>>
Frames == 1..Film
OnDisk == {disk[i] : i \in DOMAIN disk}
Min(s) == CHOOSE f \in s : \A g \in s : f <= g
Max(s) == CHOOSE f \in s : \A g \in s : f >= g

Init == memory = {1} /\ disk = <<1>> /\ filled = {} /\ owed = 0 /\ full = FALSE

Lacking == {f \in Frames \ (memory \cup filled) : ~(Ask /\ f \in OnDisk)}
MayFill == /\ Lacking # {}
           /\ ~(Wait /\ owed # 0)
           /\ Cardinality(memory) < Memory \/ ~full
Fill == /\ MayFill
        /\ LET f == Min(Lacking)
               kept == IF Cardinality(memory) < Memory THEN memory ELSE memory \ {Max(memory)}
           IN memory' = kept \cup {f} /\ filled' = filled \cup {f} /\ owed' = f
        /\ UNCHANGED <<disk, full>>

\* The disk lets go of the frame written longest ago.
Write == /\ owed # 0 /\ owed' = 0
         /\ LET all == Append(SelectSeq(disk, LAMBDA f : f # owed), owed)
                over == Len(all) > Disk
            IN IF owed \notin memory THEN UNCHANGED <<disk, full>>
               ELSE /\ disk' = IF over THEN Tail(all) ELSE all
                    /\ full' = (full \/ (Notice /\ over))
         /\ UNCHANGED <<memory, filled>>

\* A short play, and another rest.
Again == filled # {} /\ owed = 0 /\ filled' = {} /\ UNCHANGED <<memory, disk, owed, full>>

Next == Fill \/ Write \/ Again
Spec == Init /\ [][Next]_vars /\ WF_vars(Fill) /\ WF_vars(Write) /\ WF_vars(Again)

Bounded == Cardinality(memory) <= Memory /\ Len(disk) <= Disk
\* What was filled is somewhere, or the disk has no room for the film.
NothingLost == full \/ \A f \in filled : f \in memory \/ f \in OnDisk
\* Filling ends, however often the preview comes to rest.
Ends == <>[]~MayFill
Whole == (Disk >= Film) => <>[](OnDisk \cup memory = Frames)
========================================================================
