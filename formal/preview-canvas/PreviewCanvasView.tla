-------------------------- MODULE PreviewCanvasView --------------------------
(* Model of the preview canvas view synchronization between Studio
   (preview-zoom.tsx, preview-stage.ts, preview-format.ts) and the WebGPU
   engine stage (runtime/engine-stage.html, runtime/engine-stage.ts).

   Verifies:
   - NoDrawOnViewChange: pan/zoom `view` messages update CSS layout only and
     never trigger a WebGPU re-draw or surface reconfigure.
   - NoDuplicateViewPost: Studio deduplicates consecutive identical `view`
     messages via `lastView`.
   - NoBlackBackdrop: engine-stage.html stays transparent, never black.
   - InvalidViewSafe: a transient 0x0 viewport (`"zero"`) resets safely without
     dividing by zero.
   - HoverMatchesCanvasWhenSettled: once `loaded` and all queued `view`
     messages have landed, the stage's placed canvas matches Studio's view
     and Studio's coordinate format matches the stage's compiled format, even
     when a `view` arrived while the engine was still loading/refreshing. *)
EXTENDS Naturals, Sequences
CONSTANTS
  Views,
  Formats,
  HandleView,
  ViewBeforeEngineGate,
  TransparentBg,
  RedrawOnView,
  DedupView,
  FallbackLoadedFormat,
  GuardZeroViewport

VARIABLES
  studioView,
  lastSentView,
  pendingViews,
  engineReady,
  studioReady,
  stageView,
  tsxHasFormat,
  stageFormat,
  loadedFormat,
  backdrop,
  viewDrawViolation,
  dupPostViolation,
  divByZero

vars == <<
  studioView, lastSentView, pendingViews, engineReady, studioReady, stageView,
  tsxHasFormat, stageFormat, loadedFormat, backdrop, viewDrawViolation,
  dupPostViolation, divByZero
>>

StudioFormat ==
  IF tsxHasFormat THEN stageFormat
  ELSE IF loadedFormat # 0 THEN loadedFormat
  ELSE 1

Init ==
  /\ studioView = "fit"
  /\ lastSentView = "none"
  /\ pendingViews = <<>>
  /\ engineReady = FALSE
  /\ studioReady = FALSE
  /\ stageView = "default"
  /\ tsxHasFormat \in BOOLEAN
  /\ stageFormat \in Formats
  /\ loadedFormat = 0
  /\ backdrop = IF TransparentBg THEN "transparent" ELSE "black"
  /\ viewDrawViolation = FALSE
  /\ dupPostViolation = FALSE
  /\ divByZero = FALSE

(* User zooms, pans, or resizes the preview canvas (including a transient 0x0 layout). *)
UserZoomOrPan(v) ==
  /\ v \in Views
  /\ v # studioView
  /\ studioView' = v
  /\ UNCHANGED <<
       lastSentView, pendingViews, engineReady, studioReady, stageView,
       tsxHasFormat, stageFormat, loadedFormat, backdrop, viewDrawViolation,
       dupPostViolation, divByZero
     >>

(* Studio's sendView() posts { type: "view", ... } when ready. *)
SendView ==
  /\ studioReady
  /\ Len(pendingViews) < 2
  /\ (DedupView => studioView # lastSentView)
  /\ pendingViews' = Append(pendingViews, studioView)
  /\ lastSentView' = studioView
  /\ dupPostViolation' = (dupPostViolation \/ (studioView = lastSentView))
  /\ UNCHANGED <<
       studioView, engineReady, studioReady, stageView, tsxHasFormat,
       stageFormat, loadedFormat, backdrop, viewDrawViolation, divByZero
     >>

(* Engine stage receives the head of the message queue (FIFO postMessage order). *)
DeliverView ==
  /\ Len(pendingViews) > 0
  /\ LET v == Head(pendingViews) IN
     /\ pendingViews' = Tail(pendingViews)
     /\ IF ~HandleView \/ (~ViewBeforeEngineGate /\ ~engineReady) THEN
          /\ UNCHANGED <<stageView, viewDrawViolation, divByZero>>
        ELSE
          /\ IF v = "zero" THEN
               /\ stageView' = "default"
               /\ divByZero' = (divByZero \/ ~GuardZeroViewport)
             ELSE
               /\ stageView' = v
               /\ UNCHANGED divByZero
          /\ viewDrawViolation' = (viewDrawViolation \/ RedrawOnView)
  /\ UNCHANGED <<
       studioView, lastSentView, engineReady, studioReady, tsxHasFormat,
       stageFormat, loadedFormat, backdrop, dupPostViolation
     >>

(* Engine finishes compiling & drawing and replies `loaded` with its true format. *)
FinishLoad ==
  /\ (~engineReady \/ ~studioReady)
  /\ engineReady' = TRUE
  /\ studioReady' = TRUE
  /\ loadedFormat' = IF FallbackLoadedFormat THEN stageFormat ELSE 0
  /\ UNCHANGED <<
       studioView, lastSentView, pendingViews, stageView, tsxHasFormat,
       stageFormat, backdrop, viewDrawViolation, dupPostViolation, divByZero
     >>

(* A live refresh recompiles the composition while studioReady stays TRUE (no cover). *)
StartRefresh ==
  /\ studioReady /\ engineReady
  /\ engineReady' = FALSE
  /\ UNCHANGED <<
       studioView, lastSentView, pendingViews, studioReady, stageView,
       tsxHasFormat, stageFormat, loadedFormat, backdrop, viewDrawViolation,
       dupPostViolation, divByZero
     >>

Next ==
  \/ (\E v \in Views : UserZoomOrPan(v))
  \/ SendView
  \/ DeliverView
  \/ FinishLoad
  \/ StartRefresh

Spec ==
  /\ Init
  /\ [][Next]_vars
  /\ WF_vars(FinishLoad)
  /\ WF_vars(SendView)
  /\ WF_vars(DeliverView)

NoDrawOnViewChange == ~viewDrawViolation
NoDuplicateViewPost == ~dupPostViolation
NoBlackBackdrop == backdrop = "transparent"
InvalidViewSafe == ~divByZero

ExpectedStageView == IF studioView = "zero" THEN "default" ELSE studioView

HoverMatchesCanvasWhenSettled ==
  (studioReady /\ engineReady /\ pendingViews = <<>> /\ lastSentView = studioView)
    => (StudioFormat = stageFormat /\ stageView = ExpectedStageView)
=============================================================================
