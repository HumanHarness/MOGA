// Model-checks formal/frame-gesture/FrameGesture.tla with TLC (formal/tlc.mjs): who has the preview's frame and how
// each gesture ends (studio/features/frame-gesture.ts, frame-owner.ts, camera-tool.tsx, preview.tsx, transform-box.tsx,
// text-edit.tsx, preview-stage.ts, store.ts; the orbit's point under the press, #1768; the axis handles, #2000, AxisHandle.tla; its rotation rings and world / local axes, AxisRotate.tla; the preview's viewpoints, #1769, Viewpoint.tla), once with the code's protections and once with each turned off.
import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(
  fileURLToPath(new URL('.', import.meta.url)),
  'FrameGesture',
  {
    // the code: every protection on
    FrameGesture: 'pass',
    // the code at fc514d0d3 (#1807 and #1825 in, the rest of #1801 not yet): Alt + wheel, another tab before the wheel
    // rests, the rig comes: the camera of the composition behind is drawn moved on the one in front
    Before: 'DrawnOnFront',
    // #1807: a camera drag begun over another holds the old drag's camera and time
    NoEndBeforeBegin: 'HeldIsGesture',
    // #1807: the middle button let go away from the frame leaves the pan on
    NoEndOnLeave: 'NothingLeftHeld',
    // the box dragged with the select tool, a camera tool picked (Shift+V) and Alt + wheel: the dolly holds the camera,
    // which commits the box's drag behind the hand, so Escape can no longer let it go (and a pan begun the same way over
    // it writes twice)
    NoOneOwner: 'EscapedNeverWritten',
    // the wheel's dolly goes on after another composition comes to the front, drawn on its stage
    NoEndOnFront: 'DrawnOnFront',
    // a write on its way when another composition comes to the front: its load carries the tune
    NoTuneByLoad: 'DrawnOnFront',
    // Escape clears the pick and the drag goes on, written on release
    NoEscCancels: 'EscapedNeverWritten',
    // a pan or a wheel over an open field: the held value commits the field's words behind it
    NoFieldFirst: 'FieldEndsFirst',
    // a double click acts on a pick from a load no longer on
    NoOwnPick: 'NoStaleDouble',
    // a drag let go before its rig came moves whichever camera films when the write lands
    NoNamedCamera: 'WriteIsOwn',
    // #1768: an orbit's point answered after its drag ended (or out of order) is taken by the drag on now, which turns
    // about the point another press asked for
    NoOwnAbout: 'AboutIsOwn',
  },
  [
    {
      // #2000: the axis handles on an element in depth (transform-box.tsx, held-axis.ts, tsx-transform.ts shift)
      module: 'AxisHandle',
      expect: {
        AxisHandle: 'pass',
        // a camera cut moved by an outside write, then a press on the arrows the last load drew: the drag works with a
        // camera that no longer films
        AxisNoOwnLoad: 'AxisFromFilming',
        // pressed, dragged, an undo (or an agent) changes the element, let go: the shift lands on values it never saw
        AxisNoBaseKept: 'WriteOnPressed',
        // Escape lets the pick go and the drag goes on, written on release
        AxisNoEscCancels: 'EscapedNeverWritten',
        // another tab (or the project reopened) during the drag: the drag goes on, drawn on the other composition
        AxisNoEndOnFront: 'DrawnOnFront',
      },
    },
    {
      // #2000: the rotation rings and the world / local switch (axis-gizmo.tsx, axis-space.tsx, held-axis.ts,
      // core/axis-rings.ts, tsx-transform.ts rotate { x, y, z })
      module: 'AxisRotate',
      expect: {
        AxisRotate: 'pass',
        // a camera cut moved by an outside write, then a press on a ring the last load drew
        RotNoOwnLoad: 'HandleFromFilming',
        // pressed, turned, an undo (or an agent) changes the element, let go: the turn lands on values it never saw
        RotNoBaseKept: 'WriteOnPressed',
        // Escape and the turn goes on, written on release
        RotNoEscCancels: 'EscapedNeverWritten',
        // another tab during the turn: it goes on, drawn on the other composition
        RotNoEndOnFront: 'DrawnOnFront',
        // world / local switched during the drag: the write goes along axes the press never drew
        RotNoSpaceAtPress: 'PressedSpace',
        // a cut moved during a ring's drag: a ring read round at the press is read as a line, the turn jumps
        RotNoGripAtPress: 'SteadyGrip',
        // every value written, not only those turned: a keyed rotateX gets a key it never asked for
        RotNoOnlyChanged: 'UntouchedKept',
        // a turn of a value worked out in the file (a link) overwrites the link
        RotNoRefuseWorked: 'WorkedKept',
      },
    },
    {
      // #1769: the preview's viewpoints (viewpoint.ts, camera-tool.tsx's viewpoint drags, axis-gizmo.tsx)
      module: 'Viewpoint',
      expect: {
        Viewpoint: 'pass',
        // another viewpoint chosen during a drag: the drag goes on, drawn from a view it was not pressed in
        ViewNoEndOnSwitch: 'DragInOneView',
        // the camera tools in a viewpoint move the camera: a navigation in a free view writes move_camera
        ViewNoNavMovesView: 'NavNeverWrites',
        // an arrow pressed on boxes the stage measured from the last viewpoint: the shift is read through the wrong view
        ViewNoBoxesOfView: 'AxisSeenAsShown',
        // Escape on an orbit in a top view: the free view it became stays
        ViewNoEscRestore: 'EscRestores',
      },
    },
  ],
);
