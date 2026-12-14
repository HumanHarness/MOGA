---- MODULE Slots ----
EXTENDS Naturals, Sequences, FiniteSets, Observed

\* Each profile is a measured frame key and three rows of {layer, scratch} pairs,
\* one row per depth. Slots with equal keys name the same texture (engine/src/gpu/targets.rs:161-170).
CONSTANT Fault
VARIABLES profile, stack, phase
vars == <<profile, stack, phase>>
depth == Len(stack) - 1
top == stack[Len(stack)]

RangeOfRow(d) == {profile.layers[d][i] : i \in DOMAIN profile.layers[d]}

Init ==
    /\ profile \in Profiles
    /\ stack = <<[kind |-> "frame", slot |-> profile.frame, scratch |-> 0]>>
    /\ phase = 0

\* A new pass clears a layer while keeping every lower texture for a later load.
\* engine/src/gpu.rs:903-923 (Push), 925-942 (MaskEnd).
Open(kind) ==
    /\ phase = 0
    /\ depth < Len(profile.layers)
    /\ \E key \in RangeOfRow(depth + 1) :
        LET slot == IF Fault = "mask" /\ kind = "content" THEN top.slot ELSE key.slot
        IN stack' = Append(stack, [kind |-> kind, slot |-> slot, scratch |-> key.scratch])
    /\ UNCHANGED <<profile, phase>>

Push == Open("plain")
Mask == Open("mask")
Content == /\ top.kind = "mask"   \* engine/src/gpu.rs:926
           /\ Open("content")

\* Each effect on pop writes scratch then writes back, at most a filter followed by a blur.
\* No new child opens until the final composite. engine/src/gpu.rs:1013-1071.
ToScratch ==
    /\ top.kind \in {"plain", "content"}
    /\ phase \in {0, 2}
    /\ phase' = phase + 1
    /\ UNCHANGED <<profile, stack>>

WriteBack ==
    /\ phase \in {1, 3}
    /\ phase' = phase + 1
    /\ UNCHANGED <<profile, stack>>

\* The last use of content also consumes its mask. A mask alone contributes no draw.
\* A subsequent sibling can obtain the same slot. engine/src/gpu.rs:960-973,1072-1082.
Pop ==
    /\ depth > 0
    /\ phase \in {0, 2, 4}
    /\ stack' = SubSeq(stack, 1, Len(stack) - (IF top.kind = "content" THEN 2 ELSE 1))
    /\ phase' = 0
    /\ UNCHANGED profile

Next == Push \/ Mask \/ Content \/ ToScratch \/ WriteBack \/ Pop
Spec == Init /\ [][Next]_vars

\* No pass may destroy a texture still needed for a load, backdrop or masked composite.
\* The pair of passes also needs a separate scratch texture while reading or writing the layer.
LiveSlotsDistinct ==
    LET live == {stack[i].slot : i \in DOMAIN stack}
        scratch == IF Fault = "scratch" THEN top.slot ELSE top.scratch
    IN  /\ Cardinality(live) = Len(stack)
        /\ phase \in {1, 3} => scratch \notin live
====
