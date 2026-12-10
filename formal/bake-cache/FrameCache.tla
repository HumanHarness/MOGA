--------------------------- MODULE FrameCache ---------------------------
EXTENDS Naturals, Observations

\* Each row compares two actual (revision, address) requests within a backend.
\* The generated tuples describe equality of the full keys, keys with the
\* shutter or interpolation ease omitted, and independently cold-rendered pictures, respectively.
\* One resident slot suffices to witness a false hit. Two jobs can complete
\* in either order. Editing, undo and scrubbing select either address again.
CONSTANTS KeyChoice, Relabel
VARIABLES row, want, flight, tag, image
vars == <<row, want, flight, tag, image>>
Requests == {1, 2}
SameKey(a, b) == a = b \/ (row[KeyChoice])
SamePicture(a, b) == a = b \/ row[4]

Init == /\ row \in Observed /\ want \in Requests /\ flight = {}
        /\ tag = 0 /\ image = 0
Select == /\ want' \in Requests /\ UNCHANGED <<row, flight, tag, image>>
Start == /\ flight' = flight \cup {want} /\ UNCHANGED <<row, want, tag, image>>
Finish(r) == /\ r \in flight /\ flight' = flight \ {r}
             /\ tag' = (IF Relabel THEN want ELSE r) /\ image' = r
             /\ UNCHANGED <<row, want>>
Cancel(r) == /\ r \in flight /\ flight' = flight \ {r}
             /\ UNCHANGED <<row, want, tag, image>>
Evict == /\ tag' = 0 /\ image' = 0 /\ UNCHANGED <<row, want, flight>>
Next == Select \/ Start \/ Evict \/ (\E r \in Requests : Finish(r) \/ Cancel(r))
Spec == Init /\ [][Next]_vars
HitIsCurrent == (tag # 0 /\ SameKey(tag, want)) => SamePicture(image, want)
=============================================================================
