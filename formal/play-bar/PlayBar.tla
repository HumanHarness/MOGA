---------------------------- MODULE PlayBar ----------------------------
EXTENDS Naturals
CONSTANT Predict
VARIABLES head, handle, playing, previous
vars == <<head, handle, playing, previous>>
Last == 5
Init == /\ head = 0 /\ handle = 0 /\ previous = 0 /\ playing = FALSE

\* Seek, switch, loop, pause and end may all place a new baseline.
Place == /\ head' \in 0..Last /\ playing' \in BOOLEAN
         /\ handle' = head' /\ previous' = head'
\* Display ticks without a film sample. The old animation runs at wall speed.
Tick == /\ playing /\ UNCHANGED <<head, playing>>
        /\ previous' = handle
        /\ handle' = IF Predict /\ handle < Last THEN handle + 1 ELSE IF handle < head THEN handle + 1 ELSE handle
\* A new film frame. Old animation reanchors beyond two frames of drift.
Sample == /\ playing /\ head < Last /\ head' \in (head+1)..Last
          /\ UNCHANGED playing /\ previous' = handle
          /\ handle' = IF Predict /\ handle <= head' + 2 /\ head' <= handle + 2
                       THEN handle ELSE IF ~Predict /\ head' <= head + 2 THEN head ELSE head'
Next == Place \/ Tick \/ Sample
Forward == handle >= previous
Bounded == handle <= head /\ head <= handle + 2
Paused == ~playing => handle = head
Settles == (playing /\ handle < head) ~> (handle = head)
Spec == Init /\ [][Next]_vars /\ WF_vars(Tick)
=======================================================================
