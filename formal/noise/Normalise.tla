---- MODULE Normalise ----
EXTENDS Integers
\* Binary exponent of a nonzero finite float32, subnormals included.
VARIABLES e, shifts
Init == /\ e \in -149..127
        /\ shifts = 0
Done == 0 <= e /\ e < 16
Next == IF Done \/ shifts = 10 THEN UNCHANGED <<e, shifts>>
        ELSE /\ e' = IF e < 0 THEN e + 16 ELSE e - 16
             /\ shifts' = shifts + 1
Fits == shifts = 10 => Done
\* In [1, 65536), the least significant bit is at least 2^-23.
WholeFraction == Done => e - 23 + 23 >= 0
====
