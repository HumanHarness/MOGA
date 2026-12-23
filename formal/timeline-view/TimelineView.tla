-------------------------- MODULE TimelineView --------------------------
EXTENDS Integers
CONSTANT Bug
VARIABLES preset, saved, choice, last, tail, left, width, head, playing, hand
prefs == <<preset, saved, choice, last>>
view == <<tail, left, width, head, playing, hand>>
vars == <<prefs, view>>
\* Six seconds, with a three-second clip either inside or wholly past the end.
Init == /\ preset \in 0..1
        /\ saved = 2 /\ choice = saved /\ last = saved
        /\ tail = 6 /\ left = 0 /\ width = 6
        /\ head = 0 /\ playing = FALSE /\ hand = FALSE

Enabled == IF choice = 2 THEN preset ELSE choice
Toggle == /\ last' = 1 - Enabled
          /\ saved' = IF Bug = "forget" /\ last' = preset THEN 2 ELSE last'
          /\ choice' = last'
          /\ UNCHANGED <<preset, view>>
Switch == /\ preset' = 1 - preset
          /\ UNCHANGED <<saved, choice, last, view>>
Reopen == /\ choice' = saved
          /\ UNCHANGED <<saved, preset, last, view>>

CanFit == width < 6 \/ (Bug # "fit" /\ left > 0)
Fit == /\ CanFit /\ width' = 6 /\ left' = 0 /\ hand' = FALSE
       /\ UNCHANGED <<prefs, tail, head, playing>>
Scroll == /\ left' \in 0..(tail-width) /\ hand' = playing
          /\ UNCHANGED <<prefs, tail, width, head, playing>>
Edit == /\ tail' \in {6,10}
        /\ left' = IF left > tail'-width THEN tail'-width ELSE left
        /\ UNCHANGED <<prefs, width, head, playing, hand>>
Zoom == /\ ~playing /\ width' = 3 /\ UNCHANGED <<prefs, left, tail, head, playing, hand>>
Play == /\ playing' = TRUE /\ head' \in 0..5
        /\ left' = IF hand \/ (Bug = "follow" /\ width = 6) \/ head' \in left..(left+width-1)
                    THEN left ELSE IF head' > 6-width THEN 6-width ELSE head'
        /\ UNCHANGED <<prefs, hand, tail, width>>
Stop == /\ playing' = FALSE /\ hand' = FALSE
        /\ UNCHANGED <<prefs, left, head, tail, width>>
Next == Toggle \/ Switch \/ Reopen \/ Fit \/ Scroll \/ Edit \/ Zoom \/ Play \/ Stop
Spec == Init /\ [][Next]_vars
ChoiceKept == choice = last
FitAvailable == ~CanFit => (width = 6 /\ left = 0)
HeadVisible == playing /\ ~hand => head \in left..(left+width-1)
Bounds == left \in 0..(tail-width)
=============================================================================
