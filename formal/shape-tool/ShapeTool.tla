---------------------------- MODULE ShapeTool ----------------------------
EXTENDS Naturals, Sequences
\* studio/features/shape-tool.tsx holds the choice at press. Release sends
\* one write_tsx_nodes (core/node-edits.ts editTop, newLayer, addNode).
\* A second drag can start before the first write or its stage frame arrives.
CONSTANT Fault
Tags == {"Rect", "Ellipse", "Polygon", "Star"}
VARIABLES choice, held, moved, expected, layers
VARIABLES written, painted, overlays

Init == /\ choice = "Rect" /\ held = "" /\ moved = FALSE
        /\ expected = <<>> /\ layers = <<>>
        /\ written = 0 /\ painted = 0 /\ overlays = {}

Select == /\ choice' \in Tags \ {choice}
          /\ UNCHANGED <<held, moved, expected, layers>>
Press == /\ held = "" /\ Len(expected) < 2
         /\ held' = choice
         /\ UNCHANGED <<choice, moved, expected, layers>>
Move == /\ held # "" /\ ~moved /\ moved' = TRUE
        /\ UNCHANGED <<choice, held, expected, layers>>

\* The oracle records only the user's completed drags. A click or Escape
\* should leave the saved layers untouched, even if release follows.
Finish(commit) ==
  LET save == moved /\ commit
      shape == IF Fault = "lateChoice" THEN choice ELSE held
      layer == [tag |-> shape, drawn |-> Fault # "noDraw", output |-> TRUE]
  IN /\ held # ""
     /\ held' = "" /\ moved' = FALSE /\ UNCHANGED choice
     /\ expected' = IF save THEN Append(expected, held) ELSE expected
     /\ UNCHANGED <<written, painted>>
     /\ overlays' = IF save /\ Fault # "dropOnRelease" THEN overlays \cup {Len(expected) + 1} ELSE overlays
     /\ layers' = IF ~moved \/ (~commit /\ Fault # "saveCancel") \/ Fault = "pathOnly"
                  THEN layers
                  ELSE IF Fault = "twice" THEN Append(Append(layers, layer), layer)
                       ELSE Append(layers, layer)

Write == /\ written < Len(expected) /\ written' = written + 1
         /\ overlays' = IF Fault = "dropOnWrite" THEN overlays \ {written'} ELSE overlays
         /\ UNCHANGED <<choice, held, moved, expected, layers, painted>>
Paint == /\ painted < written /\ painted' \in (painted + 1)..written
         /\ overlays' = overlays \ (1..painted')
         /\ UNCHANGED <<choice, held, moved, expected, layers, written>>

Pop(s) == SubSeq(s, 1, Len(s) - 1)
Undo == /\ held = "" /\ Len(expected) > 0
        /\ painted = Len(expected)
        /\ painted' = painted - 1 /\ written' = written - 1 /\ UNCHANGED overlays
        /\ expected' = Pop(expected) /\ layers' = Pop(layers)
        /\ UNCHANGED <<choice, held, moved>>
Next == \/ /\ Select \/ Press \/ Move
           /\ UNCHANGED <<written, painted, overlays>>
        \/ Finish(FALSE) \/ Finish(TRUE) \/ Write \/ Paint \/ Undo

Once == Len(layers) = Len(expected)
NoGap == overlays = (painted + 1)..Len(expected)
DrawnAsPressed == \A i \in DOMAIN layers :
  /\ layers[i].tag = expected[i] /\ layers[i].drawn /\ layers[i].output
=============================================================================
