// Something that floats over a part of the window and is moved by its grip: the selection toolbar, and a comment's card
// over the preview. Pressed and dragged, it follows the pointer and stays inside the place it floats in; the arrow keys
// move it from the focused grip (Shift: further). Where it was left is kept on this device, from the place's left and
// bottom edges, so it comes back there however the window is resized.
import { cleanup, computed, keymap, signal, Storage, View, type GestureResponderEvent, type Signal, type ViewRef } from 'nsh';
import { Hint } from './button';
import { dragCursor } from './cursors';
import { Icon } from './icon';
import { inContent } from './zoom';
import { TOUCH } from './touch';

/** Where it is: from the place's left and bottom edges (px). */
export type At = { x: number; b: number };
type Size = { w: number; h: number };

/** An arrow key's step (px), and with Shift. */
const STEP = 8;
const STEP_FAR = 64;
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
 * height); `start` is where it is until it is moved. Give the place's layout to `onArea`, and `grip` to its Grip.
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
  const drop = () => {
    if (!dragging()) return;
    dragging.set(false);
    keep();
  };
  const grip = {
    dragging,
    onStartShouldSetResponder: () => true,
    onResponderGrant: (raw: GestureResponderEvent) => {
      const e = inContent(raw);
      const p = place();
      from = { px: e.pageX, py: e.pageY, x: p.x, b: p.b };
      dragging.set(true);
    },
    onResponderMove: (raw: GestureResponderEvent) => {
      const e = inContent(raw);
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
    /** The place it floats in: its layout. */
    onArea: (e: { bounds: { size: { width: number; height: number } } }) => area.set({ w: e.bounds.size.width, h: e.bounds.size.height }),
    grip,
  };
}

/** The grip a floating thing is moved by: pressed and dragged, or focused (Tab, or a press) and moved with the arrow keys.
 * A finger's size (44 pt) on a touch screen. */
export function Grip(props: { grip: ReturnType<typeof floating>['grip']; label: string; testID: string }) {
  const g = props.grip;
  let me: ViewRef | undefined;
  let off: (() => void) | undefined;
  const release = () => {
    off?.();
    off = undefined;
  };
  cleanup(release);
  return (
    <View
      ref={(r: ViewRef) => (me = r)}
      class={`${TOUCH ? 'h-11 w-11' : 'h-10 w-6'} items-center justify-center rounded-(--radius-sm) focus-visible:bg-accent ${g.dragging() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
      style={{ cursor: dragCursor(g.dragging()) }}
      focusable
      onFocus={() => {
        release();
        off = g.keys();
      }}
      onBlur={release}
      onStartShouldSetResponder={g.onStartShouldSetResponder}
      onResponderGrant={(e) => {
        me?.focus();
        g.onResponderGrant(e);
      }}
      onResponderMove={g.onResponderMove}
      onResponderRelease={g.onResponderRelease}
      onResponderTerminate={g.onResponderTerminate}
      accessibilityLabel={props.label}
      tooltip={<Hint>{props.label}</Hint>}
      testID={props.testID}
    >
      <Icon name="grip-vertical" size={16} tone="muted-foreground" />
    </View>
  );
}
