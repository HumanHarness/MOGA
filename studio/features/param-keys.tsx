// The keyframes of an element's own tab on the play bar, and the tool row's buttons for them. Each keyframe is a
// diamond on the track itself, in the colour of the value it sets: every value's on a lane of its own, or the value
// picked by its chip alone (params.tsx marks). A press takes the playhead there; a drag sideways moves that keyframe to
// another moment (set_param), caught by the other keyframes and the playhead while snapping is on. In the tool row, the
// keyframe before and after the playhead are a press away, and a magnet turns snapping on and off: dragging time on the
// play bar stops at a keyframe near the pointer (snapTo).
import { signal, View, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { playhead, playing, stamp } from '../store';
import { POINTER } from '../ui/cursors';
import { Hint, IconButton } from '../ui/button';
import { Icon, type Tone } from '../ui/icon';
import { LOOK } from '../ui/labels';
import { inContent } from '../ui/zoom';
import { seek } from './feedback';
import { frameOf, marks, moveStop, params, setParamsView, snapping, snapTo, stepKey } from './params';

/** How near (px) a dragged moment has to come to a keyframe to be caught by it. */
export const SNAP_PX = 8;
/** A diamond's size, and how far apart its lanes sit (px). */
const SIZE = 14;
const PITCH = 11;

/** The keyframes on the play bar's track, on its own clock (`from` to `to`), over the track so each is pressed and
 * dragged itself; the track still scrubs between them. */
export function KeyTicks(props: { from: number; to: number }) {
  const box = signal({ w: 0, h: 0 });
  /** The keyframe being dragged (value and moment), and where it is now. */
  const drag = signal<{ name: string; t: number; to: number } | null>(null);
  const span = () => props.to - props.from || 1;
  const x = (t: number) => ((t - props.from) / span()) * box().w;
  const pitch = (lanes: number) => (lanes > 1 ? Math.min(PITCH, (box().h - SIZE) / (lanes - 1)) : 0);
  const y = (lane: number, lanes: number) => box().h / 2 + (lane - (lanes - 1) / 2) * pitch(lanes);
  const shown = () => marks().filter((m) => m.t >= props.from - 1e-3 && m.t <= props.to + 1e-3);
  let x0 = 0;
  const grab = (m: { name: string; t: number }) => (e: GestureResponderEvent) => {
    x0 = inContent(e).pageX;
    playing.set(false);
    drag.set({ name: m.name, t: m.t, to: m.t });
  };
  const move = (e: GestureResponderEvent) => {
    const d = drag();
    const p = params();
    if (!d || !p) return;
    const per = span() / Math.max(1, box().w);
    const raw = d.t + (inContent(e).pageX - x0) * per;
    const caught = snapping() && Math.abs(raw - playhead()) <= SNAP_PX * per ? playhead() : snapTo(raw, SNAP_PX * per, d.t);
    const to = Math.max(p.start, Math.min(p.end, frameOf(caught, p.fps) / p.fps));
    drag.set({ ...d, to });
  };
  const release = () => {
    const d = drag();
    const p = params();
    drag.set(null);
    if (!d || !p) return;
    if (frameOf(d.to, p.fps) === frameOf(d.t, p.fps)) return seek(d.t);
    moveStop(d.name, d.t - p.start, d.to - p.start);
    seek(d.to);
  };
  const at = (m: { name: string; t: number }) => {
    const d = drag();
    return d && d.name === m.name && d.t === m.t ? d.to : m.t;
  };
  const p = () => params();
  return (
    <View
      class="absolute inset-0"
      style={{ pointerEvents: 'box-none' }}
      onLayout={(e) => box.set({ w: e.bounds.size.width, h: e.bounds.size.height })}
      testID="playbar-keys"
    >
      {shown().map((m) => (
        <View
          class="absolute items-center justify-center"
          style={{ left: x(at(m)) - SIZE / 2, top: y(m.lane, m.lanes) - SIZE / 2, width: SIZE, height: SIZE, cursor: POINTER }}
          onStartShouldSetResponder={() => true}
          onResponderGrant={grab(m)}
          onResponderMove={move}
          onResponderRelease={release}
          onResponderTerminate={() => drag.set(null)}
          accessibilityLabel={`${m.label} · ${stamp(m.at)}`}
          tooltip={<Hint>{`${m.label} · ${stamp(m.at)}`}</Hint>}
          testID={`playbar-key-${m.name}-${frameOf(m.at, p()?.fps ?? 30)}`}
        >
          <Icon name="diamond-filled" size={SIZE} tone={LOOK[m.look].ink as Tone} />
        </View>
      ))}
    </View>
  );
}

/** The tool row's keyframe buttons in an element's tab with keyframes: to the one before and after the playhead, and
 * the magnet that turns snapping on and off. */
export function KeyTools() {
  const go = (dir: -1 | 1) => {
    const t = stepKey(dir);
    if (t === undefined) return;
    playing.set(false);
    seek(t);
  };
  return (
    <If when={marks().length > 0}>
      <View class="flex-row items-center gap-(--space-1)" testID="key-tools">
        <IconButton icon="step-back" size="sm" label={tr('preview.key_prev')} onPress={() => go(-1)} testID="key-prev" />
        <IconButton icon="step-forward" size="sm" label={tr('preview.key_next')} onPress={() => go(1)} testID="key-next" />
        <IconButton
          icon="magnet"
          size="sm"
          selected={snapping()}
          label={snapping() ? tr('preview.snap_on') : tr('preview.snap_off')}
          onPress={() => setParamsView({ snap: !snapping() })}
          testID="snap-toggle"
        />
      </View>
    </If>
  );
}
