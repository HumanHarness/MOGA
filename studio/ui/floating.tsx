// Something that floats over a part of the window and is moved by its own surface: the selection toolbar, and a
// comment's card over the preview. Pressed anywhere no control is and dragged, it follows the pointer and stays inside
// the place it floats in, raised while it can be picked up; the arrow keys move it while it has the focus (Shift:
// further). Where it was left is kept on this device, from the place's left and
// bottom edges, so it comes back there however the window is resized.
import { cleanup, computed, keymap, signal, Storage, View, type GestureResponderEvent, type Signal, type ViewRef } from 'nsh';
import { dragCursor } from './cursors';
import { SPRING } from './motion';
import { elevation } from './shape';
import { inContent } from './zoom';

/** Where it is: from the place's left and bottom edges (px). */
export type At = { x: number; b: number };
type Size = { w: number; h: number };

/** An arrow key's step (px), and with Shift. */
const STEP = 8;
const STEP_FAR = 64;
/** How far a press travels before it is a drag (pt): less is a tap, which moves nothing. */
const TAP = 3;
/** Which way each arrow key moves it: right, and up (the bottom edge grows). */
const ARROWS: Record<string, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1] };

// one kept place per key, read once: it outlives the view, which comes and goes with what it shows
const kept = new Map<string, Signal<At | null>>();
function keptAt(key: string) {
  const had = kept.get(key);
  if (had) return had;
  const at = signal<At | null>(null);
  kept.set(key, at);
  void Storage.getItem(key).then((v) => {
    try {
      const p = v && JSON.parse(v);
      if (p && typeof p.x === 'number' && typeof p.b === 'number') at.set(p);
    } catch {
      // a kept place from another version: where it starts again
    }
  });
  return at;
}

/**
 * A floating thing's place. `key` keeps it on this device; `size` is what must stay inside the place (its width and
 * height); `start` is where it is until it is moved. Give the place's layout to `onArea`, and the floating thing to
 * `surface`.
 */
export function floating(o: { key: string; size: () => Size; start: (area: Size, size: Size) => At }) {
  const at = keptAt(o.key);
  const area = signal<Size>({ w: 0, h: 0 });
  const dragging = signal(false);
  const clamp = (p: At): At => ({
    x: Math.max(0, Math.min(area().w - o.size().w, p.x)),
    b: Math.max(0, Math.min(area().h - o.size().h, p.b)),
  });
  const place = computed(() => clamp(at() ?? o.start(area(), o.size())));
  const keep = () => void Storage.setItem(o.key, JSON.stringify(place()));
  let from = { px: 0, py: 0, x: 0, b: 0 };
  let moved = false;
  const drop = () => {
    if (!dragging()) return;
    dragging.set(false);
    if (moved) keep();
  };
  const grip = {
    dragging,
    /** Whether the press held now has travelled far enough to be a drag. */
    moved: () => moved,
    onStartShouldSetResponder: () => true,
    onResponderGrant: (raw: GestureResponderEvent) => {
      const e = inContent(raw);
      const p = place();
      from = { px: e.pageX, py: e.pageY, x: p.x, b: p.b };
      moved = false;
      dragging.set(true);
    },
    onResponderMove: (raw: GestureResponderEvent) => {
      const e = inContent(raw);
      // a press that has not moved is a tap: it leaves the place as it was
      if (!moved && Math.hypot(e.pageX - from.px, e.pageY - from.py) < TAP) return;
      moved = true;
      at.set(clamp({ x: from.x + e.pageX - from.px, b: from.b - (e.pageY - from.py) }));
    },
    onResponderRelease: drop,
    onResponderTerminate: drop,
    /** The arrow keys, while the grip has the focus (they step the playhead elsewhere). */
    keys: () => {
      const keys: Record<string, () => void> = {};
      for (const [k, d] of Object.entries(ARROWS))
        for (const [mod, by] of [
          ['', STEP],
          ['shift+', STEP_FAR],
        ] as const)
          keys[mod + k] = () => {
            const p = place();
            at.set(clamp({ x: p.x + d[0] * by, b: p.b + d[1] * by }));
            keep();
          };
      return keymap.bind(keys, { forFocus: true, repeat: true });
    },
  };
  return {
    place,
    dragging,
    area,
    /** Puts it somewhere at once (place() still keeps it inside: a resize by a corner moves it too), and keeps where it is. */
    moveTo: (p: At) => at.set(p),
    keep,
    /** The place it floats in: its layout. */
    onArea: (e: { bounds: { size: { width: number; height: number } } }) => area.set({ w: e.bounds.size.width, h: e.bounds.size.height }),
    grip,
  };
}

/** A floating surface's elevation, M3's levels (theme.json `elevation-*`): at rest (3, a floating toolbar's), and raised
 * (5) while it is hovered, pressed or dragged, so a person sees it can be picked up. */
const REST = elevation(3);
const RAISED = elevation(5);
/** The shadow moves on the effects spring (md.sys.motion.spring.expressive.effects.default: damping ratio 1, stiffness
 * 1600), as anything that changes without moving does. */
const LIFT = { transitionProperty: 'box-shadow', transitionTimingFunction: `spring(${SPRING.effects.stiffness}, ${SPRING.effects.damping})` } as const;
/** For the views that hold the surface's content: a press on their empty parts goes through to the ground under them;
 * their controls and words still take their own. Labels that are only words take `pointerEvents: 'none'` (LABEL). */
export const PASS = { pointerEvents: 'box-none' } as const;
export const LABEL = { pointerEvents: 'none' } as const;

/**
 * The floating thing's own surface is what moves it: a press on any part of it no control takes (its background, a
 * label) and a drag carry it, inside the place it floats in (and focus it); a tap there does nothing. Hovered (a
 * pointer) or pressed (a finger), it rises to a higher elevation, and the pointer is the open hand over the empty
 * surface, closed while it is held; its controls keep their own. Focused, the arrow keys move it.
 *
 * Spread `props` on the surface and give it `style()` (its elevation, on a spring) and `ref`; put a
 * `Ground` first inside it, and `PASS` on the views between the ground and the controls, so that a press on a button or
 * a field is the control's alone (NSH's buttons do not take the responder, so a handler on the surface would also hear
 * them).
 */
export function surface(float: ReturnType<typeof floating>) {
  const g = float.grip;
  const hover = signal(false);
  const held = signal(false);
  const raised = () => hover() || held() || g.dragging();
  let me: ViewRef | undefined;
  let off: (() => void) | undefined;
  const release = () => {
    off?.();
    off = undefined;
  };
  cleanup(release);
  // focused once a press becomes a drag (a tap leaves the focus where it was: in the words, say)
  let focused = false;
  const up = () => {
    focused = false;
    held.set(false);
    g.onResponderRelease();
  };
  return {
    raised,
    ref: (r: ViewRef) => (me = r),
    /** The surface's style: its elevation, moving on the effects spring. */
    style: () => ({ ...LIFT, boxShadow: raised() ? RAISED : REST }),
    props: {
      focusable: true,
      onFocus: () => {
        release();
        off = g.keys();
      },
      onBlur: release,
      onMouseEnter: () => hover.set(true),
      onMouseLeave: () => hover.set(false),
    },
    /** The ground's: the hand, and the drag. */
    ground: {
      style: () => ({ cursor: dragCursor(g.dragging()) }),
      onStartShouldSetResponder: () => true,
      onResponderGrant: (e: GestureResponderEvent) => {
        held.set(true);
        g.onResponderGrant(e);
      },
      onResponderMove: (e: GestureResponderEvent) => {
        g.onResponderMove(e);
        if (g.moved() && !focused) {
          focused = true;
          me?.focus();
        }
      },
      onResponderRelease: up,
      onResponderTerminate: up,
    },
  };
}

/** The empty surface under a floating thing's content, which takes the presses nothing else does: the drag that moves
 * it. First inside the surface; its corners follow the surface's (`round`). */
export function Ground(props: { lift: ReturnType<typeof surface>; round: string; testID: string }) {
  const g = props.lift.ground;
  return (
    <View
      class={`absolute inset-0 ${props.round}`}
      style={g.style()}
      onStartShouldSetResponder={g.onStartShouldSetResponder}
      onResponderGrant={g.onResponderGrant}
      onResponderMove={g.onResponderMove}
      onResponderRelease={g.onResponderRelease}
      onResponderTerminate={g.onResponderTerminate}
      testID={props.testID}
    >
      {/* raised: what a test reads, as the shadow itself cannot be (`<testID>-raised`) */}
      <If when={props.lift.raised()}>
        <View class="absolute left-0 top-0 h-px w-px" style={{ pointerEvents: 'none' }} testID={`${props.testID}-raised`} />
      </If>
    </View>
  );
}
