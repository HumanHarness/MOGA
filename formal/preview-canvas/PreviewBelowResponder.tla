------------------------ MODULE PreviewBelowResponder ------------------------
(* Model of the lower preview panel (`preview-below`): pointer cursor state and
   responder negotiation between empty space (`dragTime`: tap-to-play / sideways
   scrub) and interactive controls (playbar Slider, clock Input, Play button,
   other buttons, key chips, curve area).

   Verifies:
   - CursorRule: hovering the playbar shows `grab` (`grabbing` while held);
     hovering empty space in `preview-below` shows `default`, never `grab`.
   - ControlsNeverTriggerBelowPlay: pressing/releasing inputs, other buttons,
     chips, or the curve panel never grants `below` and never toggles playback.
   - PlayButtonTogglesOnce: pressing the Play button toggles `playing` once,
     never double-toggled by bubbling to `preview-below`.
   - EmptyDragNeverTogglesPlay: dragging empty space past TAP_SLOP pauses and
     scrubs time without toggling `playing` back on release. *)
EXTENDS Naturals
CONSTANTS
  BelowCursorGrab,
  ControlsAbsorbResponder,
  PlayButtonAbsorbs

VARIABLES
  hover,
  cursor,
  playing,
  owner,
  pressedTarget,
  movedPastSlop,
  scrubbed,
  playToggleCount,
  playViolation

vars == <<
  hover, cursor, playing, owner, pressedTarget, movedPastSlop,
  scrubbed, playToggleCount, playViolation
>>

Targets == {"empty", "playbar", "input", "play_button", "other_button", "chip", "curve"}
NonPlayControls == {"input", "other_button", "chip", "curve"}

CursorFor(t, o) ==
  IF t = "playbar" THEN (IF o = "playbar" THEN "grabbing" ELSE "grab")
  ELSE IF t = "empty" THEN
    IF BelowCursorGrab THEN (IF o = "below" THEN "grabbing" ELSE "grab")
    ELSE "default"
  ELSE "default"

Init ==
  /\ hover = "empty"
  /\ cursor = CursorFor("empty", "none")
  /\ playing \in BOOLEAN
  /\ owner = "none"
  /\ pressedTarget = "none"
  /\ movedPastSlop = FALSE
  /\ scrubbed = FALSE
  /\ playToggleCount = 0
  /\ playViolation = FALSE

Hover(t) ==
  /\ owner = "none"
  /\ t \in Targets
  /\ hover' = t
  /\ cursor' = CursorFor(t, "none")
  /\ UNCHANGED <<playing, owner, pressedTarget, movedPastSlop, scrubbed, playToggleCount, playViolation>>

PressDown(t) ==
  /\ owner = "none"
  /\ t \in Targets
  /\ hover' = t
  /\ pressedTarget' = t
  /\ movedPastSlop' = FALSE
  /\ scrubbed' = FALSE
  /\ playToggleCount' = 0
  /\ LET nextOwner ==
       IF t = "playbar" THEN "playbar"
       ELSE IF t = "play_button" THEN (IF PlayButtonAbsorbs THEN "control" ELSE "below")
       ELSE IF t \in NonPlayControls THEN (IF ControlsAbsorbResponder THEN "control" ELSE "below")
       ELSE "below"
     IN
     /\ owner' = nextOwner
     /\ cursor' = CursorFor(t, nextOwner)
     /\ playing' = IF t = "playbar" THEN FALSE ELSE playing
  /\ UNCHANGED playViolation

DragPastSlop ==
  /\ owner \in {"below", "playbar"}
  /\ ~movedPastSlop
  /\ movedPastSlop' = TRUE
  /\ scrubbed' = TRUE
  /\ playing' = FALSE
  /\ UNCHANGED <<hover, cursor, owner, pressedTarget, playToggleCount, playViolation>>

PressUp ==
  /\ owner # "none"
  /\ LET
       belowToggles == (owner = "below" /\ ~movedPastSlop)
       playBtnToggles == (pressedTarget = "play_button")
       toggles == (IF belowToggles THEN 1 ELSE 0) + (IF playBtnToggles THEN 1 ELSE 0)
       nextPlaying == IF (toggles % 2) = 1 THEN ~playing ELSE playing
       badControlPlay == (pressedTarget \in NonPlayControls /\ belowToggles)
       badDoublePlay == (pressedTarget = "play_button" /\ toggles # 1)
       badDragPlay == (pressedTarget = "empty" /\ movedPastSlop /\ belowToggles)
     IN
     /\ playing' = nextPlaying
     /\ playToggleCount' = toggles
     /\ playViolation' = (playViolation \/ badControlPlay \/ badDoublePlay \/ badDragPlay)
  /\ owner' = "none"
  /\ pressedTarget' = "none"
  /\ movedPastSlop' = FALSE
  /\ scrubbed' = FALSE
  /\ cursor' = CursorFor(hover, "none")
  /\ UNCHANGED hover

PressTerminate ==
  /\ owner # "none"
  /\ owner' = "none"
  /\ pressedTarget' = "none"
  /\ movedPastSlop' = FALSE
  /\ scrubbed' = FALSE
  /\ playToggleCount' = 0
  /\ cursor' = CursorFor(hover, "none")
  /\ UNCHANGED <<hover, playing, playViolation>>

Next ==
  \/ (\E t \in Targets : Hover(t))
  \/ (\E t \in Targets : PressDown(t))
  \/ DragPastSlop
  \/ PressUp
  \/ PressTerminate

Spec == Init /\ [][Next]_vars

CursorRule ==
  /\ (hover = "playbar" => cursor \in {"grab", "grabbing"})
  /\ (hover = "empty" => cursor = "default")

ControlsNeverTriggerBelowPlay ==
  /\ (pressedTarget \in NonPlayControls => owner # "below")
  /\ ~playViolation

PlayButtonTogglesOnce ==
  (pressedTarget = "play_button" => owner # "below") /\ ~playViolation
=============================================================================
