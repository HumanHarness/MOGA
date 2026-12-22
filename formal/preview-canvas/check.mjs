// Model-checks the preview canvas view synchronization (PreviewCanvasView.tla) and lower preview panel cursor &
// responder isolation (PreviewBelowResponder.tla), with mutant configs proving each bug and performance regression
// breaks its invariant.
import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(
  fileURLToPath(new URL('.', import.meta.url)),
  'PreviewCanvasView',
  {
    PreviewCanvasView: 'pass',
    IgnoreView: 'HoverMatchesCanvasWhenSettled violated',
    ViewAfterReadyGate: 'HoverMatchesCanvasWhenSettled violated',
    BlackBackdrop: 'NoBlackBackdrop violated',
    DrawOnView: 'NoDrawOnViewChange violated',
    NoViewDedup: 'NoDuplicateViewPost violated',
    IgnoreLoadedFormat: 'HoverMatchesCanvasWhenSettled violated',
    NoZeroGuard: 'InvalidViewSafe violated',
  },
  [
    {
      module: 'Marquee',
      expect: {
        Marquee: 'pass',
        ReadEveryMove: 'OneReadPerDrag violated',
        LateHint: 'HintBelongsToPress violated',
        BoundsOnly: 'HandlesAfterFollow violated',
      },
    },
    {
      module: 'TransformDraft',
      expect: {
        TransformDraft: 'pass',
        DropAtSend: 'NoJump violated',
        SaveOnMove: 'OneCommit violated',
      },
    },
    {
      module: 'PreviewBelowResponder',
      expect: {
        PreviewBelowResponder: 'pass',
        BelowGrabCursor: 'CursorRule violated',
        LeakyControls: 'ControlsNeverTriggerBelowPlay violated',
        LeakyPlayButton: 'PlayButtonTogglesOnce violated',
      },
    },
  ],
);
