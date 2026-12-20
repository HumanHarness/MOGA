---------------------------- MODULE ShapeTool ----------------------------
EXTENDS Naturals, Sequences
\* studio/features/shape-tool.tsx holds the choice at press. Release sends
\* one write_tsx_nodes (core/node-edits.ts editTop, newLayer, addNode).
\* Each write and undo settles before the next action, as in the monkey.
CONSTANT Fault
Tags == {"Rect", "Ellipse", "Polygon", "Star"}
VARIABLES choice, held, moved, expected, layers

Init == /\ choice = "Rect" /\ held = "" /\ moved = FALSE
        /\ expected = <<>> /\ layers = <<>>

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
     /\ layers' = IF ~moved \/ (~commit /\ Fault # "saveCancel") \/ Fault = "pathOnly"
                  THEN layers
                  ELSE IF Fault = "twice" THEN Append(Append(layers, layer), layer)
                       ELSE Append(layers, layer)

Pop(s) == SubSeq(s, 1, Len(s) - 1)
Undo == /\ held = "" /\ Len(expected) > 0
        /\ expected' = Pop(expected) /\ layers' = Pop(layers)
        /\ UNCHANGED <<choice, held, moved>>
Next == Select \/ Press \/ Move \/ Finish(FALSE) \/ Finish(TRUE) \/ Undo

Once == Len(layers) = Len(expected)
DrawnAsPressed == \A i \in DOMAIN layers :
  /\ layers[i].tag = expected[i] /\ layers[i].drawn /\ layers[i].output
=============================================================================
