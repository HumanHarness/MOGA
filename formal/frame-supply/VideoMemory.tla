------------------------------ MODULE VideoMemory ------------------------------
(***************************************************************************)
(* What one process keeps on the GPU for later (whole frames, layers),    *)
(* held under the figure the system gives the process                     *)
(* (docs/decisions/frame-supply.md#video-memory). It stands for           *)
(* engine/src/memory/video.rs and the caches that fill to what it allows  *)
(* (engine/src/frame_cache.rs, engine/src/layer_cache.rs).                *)
(*                                                                         *)
(* The system says how much the process uses in all, not what for. What   *)
(* it uses beside the kept textures (decoders, targets) is worked out     *)
(* from that, and a texture let go is still in use until the GPU is done  *)
(* with it, which nobody says. So after textures were let go the rest is  *)
(* known only between two bounds, and a look moves what is allowed only   *)
(* as far as both agree. Taking either for the truth is wrong: counted as *)
(* somebody else's, what was let go makes the next look allow too little, *)
(* and more goes than had to (FreedIsOthers); counted as still there, it  *)
(* makes it allow too much, and the cache fills and empties for ever      *)
(* (FreedIsHeld).                                                         *)
(*                                                                         *)
(*  Low, High  which of the two bounds a look goes by (both: the design)  *)
(*  Heeds    a refusal (out of memory) lowers what may be kept            *)
(*  Regains  what a refusal took is given back a step at a look           *)
(*  Share    the most of them, whatever the figure leaves: whole frames   *)
(*           stop there, the disk has the rest                            *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS Figures, MaxOther, MaxMoves, Low, High, Heeds, Regains, Share

VARIABLES
  figure,   \* what the system lets the process use
  other,    \* used beside the kept textures
  kept,     \* textures kept for later
  leaving,  \* let go since the last look, still in use on the GPU
  late,     \* let go before the last look, still in use on the GPU
  gone,     \* all that was let go since the last look, still in use or not
  allowed,  \* what may be kept, as last worked out
  cap,      \* what a refusal left; Top: none
  real,     \* what the device really has, which the figure may overstate
  refused,  \* the device refused a texture since the last look
  moves     \* how often figure, other and real have moved

vars == <<figure, other, kept, leaving, late, gone, allowed, cap, real, refused, moves>>

Top == CHOOSE f \in Figures : \A g \in Figures : g <= f
Less(a, b) == IF a > b THEN a - b ELSE 0
Min(a, b) == IF a < b THEN a ELSE b
Max(a, b) == IF a > b THEN a ELSE b
Used == other + kept + leaving + late
Most == Min(Share, Min(allowed, cap))

TypeOK ==
  /\ figure \in Figures /\ real \in Figures
  /\ other \in 0..MaxOther
  /\ kept \in 0..Top /\ leaving \in 0..(2 * Top) /\ late \in 0..(2 * Top)
  /\ gone \in 0..(2 * Top) /\ allowed \in 0..Top /\ cap \in 0..Top
  /\ refused \in BOOLEAN /\ moves \in 0..MaxMoves

Init ==
  /\ figure \in Figures /\ real = Top
  /\ other = 0 /\ kept = 0 /\ leaving = 0 /\ late = 0 /\ gone = 0
  /\ allowed = 0 /\ cap = Top /\ refused = FALSE /\ moves = 0

\* The caches fill to what is allowed. The device refuses what it cannot hold.
Keep ==
  /\ kept < Most
  /\ IF Used < real
     THEN kept' = kept + 1 /\ UNCHANGED <<cap, refused>>
     ELSE /\ cap' = IF Heeds THEN kept \div 2 ELSE cap
          /\ refused' = TRUE /\ UNCHANGED kept
  /\ UNCHANGED <<figure, other, leaving, late, gone, allowed, real, moves>>

GiveWay ==
  /\ kept > Most
  /\ kept' = kept - 1 /\ leaving' = leaving + 1 /\ gone' = gone + 1
  /\ UNCHANGED <<figure, other, late, allowed, cap, real, refused, moves>>

\* The GPU is done with what was let go.
Finish ==
  /\ leaving + late > 0
  /\ leaving' = 0 /\ late' = 0
  /\ UNCHANGED <<figure, other, kept, gone, allowed, cap, real, refused, moves>>

\* A look is long after the frames in flight at the one before it.
Look ==
  /\ late = 0
  /\ LET low == Less(figure, Less(Used, kept))
         high == Less(figure, Less(Used, kept + gone))
     IN  allowed' = IF Low /\ High THEN Max(low, Min(high, allowed))
                    ELSE IF Low THEN low ELSE high
  /\ refused' = FALSE /\ gone' = 0 /\ late' = leaving /\ leaving' = 0
  /\ cap' = IF Regains THEN Min(Top, cap + 1) ELSE cap
  /\ UNCHANGED <<figure, other, kept, real, moves>>

Move ==
  /\ moves < MaxMoves /\ moves' = moves + 1
  /\ \/ \E f \in Figures : figure' = f /\ UNCHANGED <<other, real>>
     \/ \E n \in 0..MaxOther : other' = n /\ UNCHANGED <<figure, real>>
     \/ \E r \in Figures : real' = r /\ UNCHANGED <<figure, other>>
  /\ UNCHANGED <<kept, leaving, late, gone, allowed, cap, refused>>

Next == Keep \/ GiveWay \/ Finish \/ Look \/ Move

Spec == Init /\ [][Next]_vars /\ WF_vars(Keep) /\ WF_vars(GiveWay) /\ WF_vars(Finish) /\ WF_vars(Look)

\* A look never lowers what is allowed below what the figure leaves beside what is not ours.
NoOvershoot == [][Look => allowed' >= Min(allowed, Less(figure, other))]_vars

\* Once nothing moves, what is kept fills what the figure leaves, up to its share, and no more.
Fair == Min(Share, Less(figure, other))
Settles == <>[](moves = MaxMoves => (real < figure \/ kept = Fair))
\* What was refused is not asked for again before the next look, where a frame drawn would ask with each refresh.
Heeded == refused => kept >= Most
\* A share is never passed, however much the figure leaves.
WithinShare == kept <= Share
================================================================================
