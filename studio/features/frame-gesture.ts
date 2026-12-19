// Who has the preview's frame, one gesture at a time, and how each ends when something else happens (#1801;
// formal/frame-gesture/FrameGesture.tla, `pnpm verify:frame-gesture`). A camera tool's left drag, an Alt + middle pan
// and Alt + wheel notches (camera-tool.tsx), the transform box's drag (transform-box.tsx), a pen or shape stroke and a
// marquee, lasso or click (preview.tsx) each take the frame as they begin (`take`). Taking it finishes the text being
// edited on the frame first (text-edit.tsx), so its words are written before anything else is, and ends the gesture
// on, written as drawn, whichever tool is on now: the held value holds one entry per kind and holding one commits the
// other, so a drag left on would hold again after that write and write twice. Before another composition comes to the
// front (`leave`), the gesture on is written as drawn and the field finished, both into the composition they began on;
// Escape (`cancel`) lets the gesture on go, writing nothing. A gesture let go by its own hand says so (`done`), and its
// owner checks it still has the frame (`mine`) before it acts on a late move or answer. Pure: the Studio binds one per
// window (frame-owner.ts); test/frame-gesture.test.ts walks it at random beside the real held-value table.
import { machine } from '../../core/machine.ts';

export type FrameGesture = 'idle' | 'camera' | 'pan' | 'wheel' | 'transform' | 'draw' | 'pick';
type Taking = Exclude<FrameGesture, 'idle'>;
const TAKING: Taking[] = ['camera', 'pan', 'wheel', 'transform', 'draw', 'pick'];

/** Where the frame may go: a gesture takes it from idle and gives it back; another begins only once it is idle again. */
export const GESTURE: Record<FrameGesture, FrameGesture[]> = {
  idle: TAKING,
  camera: ['idle'],
  pan: ['idle'],
  wheel: ['idle'],
  transform: ['idle'],
  draw: ['idle'],
  pick: ['idle'],
};

/** How a gesture is ended from outside: written as drawn (`commit`), or let go writing nothing (`cancel`). */
export type Ending = 'commit' | 'cancel';
export type Ender = (how: Ending) => void;

export function frameGestures(log: (msg: string) => void = console.error) {
  const table = machine('frame gesture', GESTURE, log);
  let on: { kind: Taking; end: Ender; n: number } | null = null;
  let field: Ender | null = null;
  let seq = 0;

  /** The gesture on ends `how`, by its own ender; whether there was one. */
  function end(how: Ending): boolean {
    const o = on;
    if (!o) return false;
    table.move(o.kind, 'idle');
    on = null;
    o.end(how);
    return true;
  }
  /** The field on the frame ends `how`; whether one was open. */
  function endField(how: Ending): boolean {
    const f = field;
    field = null;
    f?.(how);
    return !!f;
  }

  return {
    /** A gesture begins: the field finishes, the gesture on ends as drawn, then `kind` has the frame. Its number. */
    take(kind: Taking, ender: Ender): number {
      endField('commit');
      end('commit');
      table.move('idle', kind);
      on = { kind, end: ender, n: ++seq };
      return seq;
    },
    /** Whether gesture `n` still has the frame. */
    mine: (n: number) => on?.n === n,
    /** Gesture `n` ended by its own hand (let go, or the responder taken away). */
    done(n: number) {
      if (on?.n !== n) return;
      table.move(on.kind, 'idle');
      on = null;
    },
    /** Another composition is about to come to the front: the field finishes and the gesture on is written as drawn,
     * both where they began. Whether either was on. */
    leave() {
      const typed = endField('commit');
      return end('commit') || typed;
    },
    /** Escape: the gesture on is let go, writing nothing. Whether there was one (then Escape does nothing else). */
    cancel: () => end('cancel'),
    /** A text field opens on the frame: what finishes it (`commit`) or lets it go (`cancel`). */
    field(ender: Ender) {
      endField('commit');
      field = ender;
    },
    /** The field closed by its own keys or focus. */
    fieldDone(ender?: Ender) {
      if (!ender || field === ender) field = null;
    },
    /** The gesture on now, and whether a field is open. */
    now: (): FrameGesture => on?.kind ?? 'idle',
    fieldOpen: () => !!field,
  };
}

export type FrameGestures = ReturnType<typeof frameGestures>;
