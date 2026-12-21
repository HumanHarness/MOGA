------------------------- MODULE TransformDraft -------------------------
(* One flat element, up to three moves. Geometry can arrive later than the
   picture. A write starts a reload, which takes over only after its boxes
   arrive. A tune or measurement from the old document can still be pending. *)
EXTENDS Naturals
CONSTANTS KeepDraft, WriteOnRelease
VARIABLES phase, hand, draft, painted, measured, history, writes
vars == <<phase, hand, draft, painted, measured, history, writes>>

Init ==
  /\ phase = "drag" /\ hand = 0 /\ draft = 0 /\ painted = 0
  /\ measured = 0 /\ history = 0 /\ writes = 0

Move ==
  /\ phase = "drag" /\ hand < 3
  /\ hand' = hand + 1 /\ draft' = hand'
  /\ IF WriteOnRelease THEN UNCHANGED <<history, writes>>
        ELSE /\ history' = hand' /\ writes' = writes + 1
  /\ UNCHANGED <<phase, painted, measured>>

Draw ==
  /\ phase \in {"drag", "writing"} /\ painted # hand
  /\ painted' = hand
  /\ UNCHANGED <<phase, hand, draft, measured, history, writes>>

Measure ==
  /\ measured # painted /\ measured' = painted
  /\ UNCHANGED <<phase, hand, draft, painted, history, writes>>

Release ==
  /\ phase = "drag" /\ hand > 0 /\ phase' = "writing"
  /\ UNCHANGED <<hand, draft, painted, measured, history, writes>>

Cancel ==
  /\ phase = "drag" /\ phase' = "cancelled"
  /\ draft' = 0 /\ painted' = history /\ measured' = history
  /\ UNCHANGED <<hand, history, writes>>

Commit ==
  /\ phase = "writing" /\ phase' = "loading"
  /\ history' = hand /\ writes' = writes + 1
  /\ draft' = IF KeepDraft THEN draft ELSE 0
  /\ UNCHANGED <<hand, painted, measured>>

Loaded ==
  /\ phase = "loading" /\ phase' = "loaded" /\ painted' = history
  /\ UNCHANGED <<hand, draft, measured, history, writes>>

Boxes ==
  /\ phase = "loaded" /\ phase' = "done"
  /\ measured' = painted /\ draft' = 0
  /\ UNCHANGED <<hand, painted, history, writes>>

Next == Move \/ Draw \/ Measure \/ Release \/ Cancel \/ Commit \/ Loaded \/ Boxes
Spec == Init /\ [][Next]_vars
OneCommit == writes = (IF phase \in {"loading", "loaded", "done"} THEN 1 ELSE 0)
NoJump == (IF draft = 0 THEN measured ELSE draft) = (IF phase = "cancelled" THEN 0 ELSE hand)
Settled == phase \in {"done", "cancelled"} => painted = history /\ measured = history /\ draft = 0
=========================================================================
