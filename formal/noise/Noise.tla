---- MODULE Noise ----
EXTENDS Integers
\* After normalisation, hash returns one of 4091 levels. Overapproximate
\* its scaled floor by every bucket, independently of the input seed.
VARIABLE pattern
Init == pattern \in -98303..98303
Next == UNCHANGED pattern
Exact(n) == -16777216 < n /\ n < 16777216
\* Monotonicity covers every cell within a 32768px image at size >= 0.5.
Cells == /\ Exact(pattern * 131)
         /\ Exact(pattern * 131 + 65536)
         /\ Exact(pattern * 71)
         /\ Exact(pattern * 71 + 65536)
Bands == Exact(pattern * 3) /\ Exact(pattern * 3 + 2)
====
