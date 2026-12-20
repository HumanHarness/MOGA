---------------------- MODULE NewComposition ----------------------
\* studio/features/format.tsx, studio/shortcuts.ts, studio/presets/keys/moga.json
\* core/composition-rpc.ts, ops/registry/tsx-new.ts, ops/registry/compositions.ts
\* ops/registry/tsx-read.ts, studio/features/timeline-rows.ts
\* Two names suffice to create both kinds, revisit either and try a duplicate.
EXTENDS TLC

CONSTANTS ResetOnOpen, ForwardKind, InitialTrack
Names == {"a", "b"}
Kinds == {"layers", "tracks"}
VARIABLES dialog, choice, requested, saved, front, layout
vars == <<dialog, choice, requested, saved, front, layout>>

\* 'requested' remembers the person's intent independently of the file.
Empty == [kind |-> "none", tracks |-> {}]
Init ==
  /\ dialog = "closed"
  /\ choice = "layers"
  /\ requested = [n \in Names |-> "none"]
  /\ saved = [n \in Names |-> Empty]
  /\ front = "none"
  /\ layout = "none"

Open(via) ==
  /\ dialog = "closed"
  /\ dialog' = via
  /\ choice' = IF ResetOnOpen THEN "layers" ELSE choice
  /\ UNCHANGED <<requested, saved, front, layout>>

Pick(k) ==
  /\ dialog # "closed"
  /\ choice # k
  /\ dialog' = "picked"
  /\ choice' = k
  /\ UNCHANGED <<requested, saved, front, layout>>

Cancel ==
  /\ dialog # "closed"
  /\ dialog' = "closed"
  /\ UNCHANGED <<choice, requested, saved, front, layout>>

Submit(n) ==
  /\ dialog # "closed"
  /\ IF saved[n] # Empty
     THEN UNCHANGED vars
     ELSE LET k == IF ForwardKind THEN choice ELSE "layers"
              rows == IF k = "tracks" /\ InitialTrack THEN {"v1"} ELSE {}
          IN /\ saved' = [saved EXCEPT ![n] = [kind |-> k, tracks |-> rows]]
             /\ requested' = [requested EXCEPT ![n] = choice]
             /\ front' = n
             /\ layout' = saved'[n].kind
             /\ dialog' = "closed"
             /\ UNCHANGED choice

Revisit(n) ==
  /\ dialog = "closed"
  /\ saved[n] # Empty
  /\ front' = n
  /\ layout' = saved[n].kind
  /\ UNCHANGED <<dialog, choice, requested, saved>>

Next ==
  \/ \E via \in {"button", "shortcut"} : Open(via)
  \/ \E k \in Kinds : Pick(k)
  \/ Cancel
  \/ \E n \in Names : Submit(n) \/ Revisit(n)

DefaultLayers == dialog \in {"button", "shortcut"} => choice = "layers"
Persisted == \A n \in Names : saved[n].kind = requested[n]
UsableTracks == \A n \in Names : saved[n].tracks = (IF saved[n].kind = "tracks" THEN {"v1"} ELSE {})
OpenedKind == IF front = "none" THEN layout = "none" ELSE layout = requested[front]
====================================================================
