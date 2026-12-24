----------------------------- MODULE LookAlone -----------------------------
\* One element of a composition in TSX looked at alone (studio/features/alone.ts): its tab shows the same file as the
\* composition's, so going between them loads nothing. The Studio only asks the stage to draw and play that element
\* (`shown`), and the stage (studio/ext/moga-native/src/stage.rs) makes a new session of the source at every edit. The
\* element may be deleted and come back (an undo) while its tab is in front. So, once the stage has taken every ask and
\* load and the Studio has read the file:
\*
\*   Drawn   the stage draws what the tab in front shows: the element alone, or everything in the composition's tab and
\*           in a tab whose element is gone
\*   Heard   and plays the sounds of the same
\*
\* Carry = FALSE starts each session showing everything: an edit made in the element's tab brings the rest of the film
\* back, and Drawn fails. OwnSound = FALSE hands the speakers the whole film's sounds at each load, and Heard fails.
\* Falls = FALSE keeps showing a deleted element alone: the frame stays empty, and Drawn fails.
EXTENDS Naturals, Sequences

CONSTANTS Elements, MaxSwitches, MaxEdits, Carry, OwnSound, Falls

VARIABLES
  tab,       \* what the tab in front names: an element, or All
  file,      \* the elements in the file
  read,      \* the elements in the tree the Studio last read
  asked,     \* the look the Studio last asked for
  asks,      \* looks asked and not taken by the stage
  loads,     \* sources compiled and not taken
  drawn,     \* what the stage's session draws
  heard,     \* what the speakers were handed
  switches, edits

All == "all"
vars == <<tab, file, read, asked, asks, loads, drawn, heard, switches, edits>>

Look(t, have) == IF t = All \/ t \in have \/ ~Falls THEN t ELSE All
\* the Studio asks again only when what it shows changes
Ask(look) == /\ asked' = look
             /\ asks' = IF look = asked THEN asks ELSE Append(asks, look)

Init == /\ tab = All /\ file = Elements /\ read = Elements /\ asked = All /\ asks = <<>>
        /\ loads = 0 /\ drawn = All /\ heard = All /\ switches = 0 /\ edits = 0

Switch == \E t \in Elements \cup {All} :
  /\ switches < MaxSwitches /\ t /= tab
  /\ switches' = switches + 1 /\ tab' = t /\ Ask(Look(t, read))
  /\ UNCHANGED <<file, read, loads, drawn, heard, edits>>

\* a value changed, an element deleted, or one back
Edit == \E have \in SUBSET Elements :
  /\ edits < MaxEdits
  /\ edits' = edits + 1 /\ file' = have /\ loads' = loads + 1
  /\ UNCHANGED <<tab, read, asked, asks, drawn, heard, switches>>

Read == /\ read /= file /\ read' = file /\ Ask(Look(tab, file))
        /\ UNCHANGED <<tab, file, loads, drawn, heard, switches, edits>>

Compiled == /\ loads > 0 /\ loads' = loads - 1
            /\ drawn' = IF Carry THEN drawn ELSE All
            /\ heard' = IF Carry /\ OwnSound THEN drawn ELSE All
            /\ UNCHANGED <<tab, file, read, asked, asks, switches, edits>>

\* sounds are handed over again only when what is heard changes
Answer == /\ asks /= <<>> /\ asks' = Tail(asks) /\ drawn' = Head(asks)
          /\ heard' = IF Head(asks) /= drawn THEN Head(asks) ELSE heard
          /\ UNCHANGED <<tab, file, read, asked, loads, switches, edits>>

Next == Switch \/ Edit \/ Read \/ Compiled \/ Answer
Spec == Init /\ [][Next]_vars

Settled == asks = <<>> /\ loads = 0 /\ read = file
Shown == IF tab \in file THEN tab ELSE All
Drawn == Settled => drawn = Shown
Heard == Settled => heard = Shown
=============================================================================
