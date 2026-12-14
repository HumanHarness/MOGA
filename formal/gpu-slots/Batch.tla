---- MODULE Batch ----
EXTENDS Naturals, Sequences, Observed

\* Slots sees an eligible run as a single push and pop. All siblings remain
\* live inside that texture until they composite back into their parent.
CONSTANT Fault
VARIABLE batch
Init == batch = <<>>

Open ==
    /\ batch = <<>>  \* engine/src/gpu/batch.rs:95
    /\ \E i \in DOMAIN Rectangles : batch' = <<i>>

\* Runs contains the prefixes admitted by fits in engine/src/gpu/batch.rs:5-18.
\* The control forgets all but the most recent sibling when asking to join.
Join ==
    /\ Len(batch) \in 1..3  \* engine/src/gpu/batch.rs:61
    /\ \E i \in DOMAIN Rectangles :
        LET prior == IF Fault = "last" THEN <<batch[Len(batch)]>> ELSE batch
        IN /\ Append(prior, i) \in Runs  \* engine/src/gpu/batch.rs:67-72
           /\ batch' = Append(batch, i)

Composite ==
    /\ batch # <<>>  \* engine/src/gpu.rs:1113-1116
    /\ batch' = <<>>

Next == Open \/ Join \/ Composite
Spec == Init /\ [][Next]_batch

\* The composite of one layer must never sample another layer's pixels.
\* Compare the original half-open bounds independently of Rust's running union.
DisjointPixels ==
    \A i, j \in DOMAIN batch :
        i < j =>
            LET a == Rectangles[batch[i]]
                b == Rectangles[batch[j]]
            IN \E axis \in {1, 2} :
                a[axis + 2] <= b[axis] \/ b[axis + 2] <= a[axis]
====
