------------------------------ MODULE PauseHold ------------------------------
\* A pause while the native stage plays (studio/features/preview-stage.ts
\* askFrame and heldAt, moga-native stage.rs hold; #2776). The Studio hears of
\* each frame late and asks for the last one it heard of; the stage has drawn
\* others since. Hold = TRUE: the stage holds the frame it drew last and says
\* which. A seek, or the first frame of a play, is drawn as asked.
EXTENDS Naturals, Sequences
CONSTANTS Hold, Tell, Last, Plays
VARIABLES picture, running,      \* the stage: its frame, whether it plays
          head, playing, hold,   \* the Studio: playhead, plays, frame a pause holds
          asked, told,           \* what is on its way to the stage, and to the Studio
          play, stamp,           \* the plays asked, and the one the stage runs or ran
          back                   \* the picture went back with nobody asking
vars == <<picture, running, head, playing, hold, asked, told, play, stamp, back>>
None == Last + 1
Room == Len(asked) < 3 /\ Len(told) < 3
Init == /\ picture = 0 /\ running = FALSE /\ head = 0 /\ playing = FALSE
        /\ hold = None /\ asked = <<>> /\ told = <<>>
        /\ play = 0 /\ stamp = 0 /\ back = FALSE
Msg(kind, t, held, byHand, n) ==
    [kind |-> kind, t |-> t, held |-> held, byHand |-> byHand, play |-> n]

Play == /\ Room /\ ~playing /\ play < Plays /\ play' = play + 1 /\ playing' = TRUE /\ hold' = None
        /\ asked' = Append(asked, Msg("play", head, FALSE, TRUE, play + 1))
        /\ UNCHANGED <<picture, running, head, told, stamp, back>>
Pause == /\ Room /\ playing /\ playing' = FALSE /\ hold' = head
         /\ asked' = Append(asked, Msg("frame", head, Hold, FALSE, play))
         /\ UNCHANGED <<picture, running, head, told, play, stamp, back>>
Seek(t) == /\ Room /\ head' = t /\ playing' = FALSE /\ hold' = None
           /\ asked' = Append(asked, Msg("frame", t, FALSE, TRUE, play))
           /\ UNCHANGED <<picture, running, told, play, stamp, back>>
Draw == /\ Room /\ running /\ picture < Last /\ picture' = picture + 1
        /\ told' = Append(told, [kind |-> "time", t |-> picture + 1, held |-> FALSE, play |-> stamp])
        /\ UNCHANGED <<running, head, playing, hold, asked, play, stamp, back>>
Asked ==
    /\ asked # <<>>
    /\ LET m == Head(asked) IN
       /\ picture' = IF m.held THEN picture ELSE m.t
       /\ running' = (m.kind = "play")
       /\ stamp' = m.play
       /\ back' = (back \/ (picture' < picture /\ ~m.byHand))
       /\ told' = IF m.kind = "play" THEN told
                  ELSE Append(told, [kind |-> "shown", t |-> picture', held |-> m.held, play |-> m.play])
    /\ asked' = Tail(asked)
    /\ UNCHANGED <<head, playing, hold, play>>
Told ==
    /\ told # <<>> /\ told' = Tail(told)
    /\ LET m == Head(told)
           moves == Tell /\ m.kind = "shown" /\ m.held /\ ~playing /\ hold = head /\ m.play = play
       IN /\ head' = IF (m.kind = "time" /\ playing /\ m.play = play) \/ moves THEN m.t ELSE head
          /\ hold' = IF moves THEN None ELSE hold
          /\ asked' = IF moves THEN Append(asked, Msg("frame", m.t, FALSE, FALSE, play)) ELSE asked
    /\ UNCHANGED <<picture, running, playing, play, stamp, back>>
Next == Play \/ Pause \/ Draw \/ Asked \/ Told \/ \E t \in 0..Last : Seek(t)
Spec == Init /\ [][Next]_vars
NoStepBack == ~back
\* At rest the playhead is on the frame in the picture.
Agree == (asked = <<>> /\ told = <<>> /\ ~running) => head = picture
=============================================================================
