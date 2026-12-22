------------------------------ MODULE Toggle ------------------------------
EXTENDS Integers

\* core/tsx-properties.ts supplies missing values to studio/features/tsx-keys.ts
\* and ops/registry/tsx-read.ts. studio/features/timeline-tree.ts turns a
\* last key back into a literal. Frames here are on the composition clock,
\* including before a clip's start (negative local time) and past its end.
CONSTANTS IncludeDefaults, AllowOutside
VARIABLES selected, frame, doc, undo, expected
vars == <<selected, frame, doc, undo, expected>>

Editable == {"implicit", "explicit"}
Fields == Editable \cup {"pitch", "formula"}
Surfaces == {"preview", "layer", "clip"}
Frames == {1, 2, 4}
Offset(surface) == IF surface = "clip" THEN 2 ELSE 0
Value(field) == IF field = "implicit" THEN 1 ELSE 0
Initial == [f \in Fields |-> [written |-> f # "implicit", keys |-> {}, value |-> Value(f)]]
Visible(f) == f \in Editable /\ (IncludeDefaults \/ doc[f].written)
Local(surface) ==
  IF AllowOutside \/ frame >= Offset(surface) THEN frame - Offset(surface) ELSE 0
Here(surface) == Local(surface) \in doc[selected].keys

Init == /\ selected \in Fields
        /\ frame \in Frames
        /\ doc = Initial
        /\ undo = <<>>
        /\ expected = [f \in Fields |-> {}]

Select == /\ selected' \in Fields \ {selected}
          /\ UNCHANGED <<doc, frame, undo, expected>>
Seek == /\ frame' \in Frames \ {frame}
        /\ UNCHANGED <<doc, selected, undo, expected>>
Flip(keys, t) == IF t \in keys THEN keys \ {t} ELSE keys \cup {t}
Toggle(surface) ==
  /\ Visible(selected)
  /\ undo' = <<doc, expected>>
  /\ doc' = [doc EXCEPT ![selected].written = TRUE,
                          ![selected].keys = Flip(@, Local(surface))]
  /\ expected' = [expected EXCEPT ![selected] = Flip(@, frame)]
  /\ UNCHANGED <<selected, frame>>
Undo == /\ undo # <<>>
        /\ doc' = undo[1]
        /\ expected' = undo[2]
        /\ undo' = <<>>
        /\ UNCHANGED <<selected, frame>>

\* Each run uses one surface, with one undo slot and seek positions before, on, and after the clip.
VARIABLE panel
Spec == (Init /\ panel \in Surfaces) /\ [][(Select \/ Seek \/ Toggle(panel) \/ Undo) /\ UNCHANGED panel]_<<vars, panel>>
Available == Visible(selected) = (selected \in Editable)
AtPlayhead == Here(panel) = (frame \in expected[selected])
Resting == \A f \in Fields : doc[f].value = Value(f) /\ (doc[f].keys # {} => doc[f].written)
Protected == \A f \in Fields \ Editable : doc[f] = Initial[f]
=============================================================================
