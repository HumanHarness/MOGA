------------------------------ MODULE Segment ------------------------------
EXTENDS Naturals, Observations
\* Two projected positions of a second, each supplied by a warm frame or by
\* the capture job. The observations include every pair of positions in the
\* four-frame seconds of the fixture, for every pair of cold revisions.
CONSTANTS LiveMiss, PartialPublish
VARIABLES row, want, job, inputs, tag, output
vars == <<row, want, job, inputs, tag, output>>
Empty == <<0, 0>>
Requests == {1, 2}
Slots == {1, 2}
KeyEqual(i) == row[2*i]
PixelEqual(i) == row[2*i+1]

Init == /\ row \in Segments /\ want \in Requests /\ job = 0
        /\ inputs = Empty /\ tag = 0 /\ output = Empty
Select == /\ want' \in Requests /\ UNCHANGED <<row, job, inputs, tag, output>>
Begin == /\ job = 0 /\ job' = want /\ inputs' = Empty
         /\ UNCHANGED <<row, want, tag, output>>
Supply(i, r) ==
    /\ job # 0 /\ inputs[i] = 0
    \* A miss draws the pinned revision. A hit can use the other revision
    \* precisely when its key matches this job's frame.
    /\ (r = (IF LiveMiss THEN want ELSE job) \/ KeyEqual(i))
    /\ inputs' = [inputs EXCEPT ![i] = r]
    /\ UNCHANGED <<row, want, job, tag, output>>
Publish == /\ job # 0 /\ (PartialPublish \/ (\A i \in Slots : inputs[i] # 0))
           /\ tag' = job /\ output' = inputs /\ job' = 0 /\ inputs' = Empty
           /\ UNCHANGED <<row, want>>
Cancel == /\ job # 0 /\ job' = 0 /\ inputs' = Empty /\ UNCHANGED <<row, want, tag, output>>
Evict == /\ tag' = 0 /\ output' = Empty /\ UNCHANGED <<row, want, job, inputs>>
Next == Select \/ Begin \/ Cancel \/ Publish \/ Evict \/ (\E i \in Slots, r \in Requests : Supply(i,r))
Spec == Init /\ [][Next]_vars
PublishedSecond == (tag # 0 /\ (tag = want \/ row[1])) =>
                   (\A i \in Slots : output[i] # 0 /\ (output[i] = want \/ PixelEqual(i)))
=============================================================================
