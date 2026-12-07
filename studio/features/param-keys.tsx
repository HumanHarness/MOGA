// The keyframes of an element's own tab on the play bar, and the magnet for snapping to them. The keyframes sit on a row of their
// own directly above the track, as wide as it so each stands over its moment, one diamond per moment and never two.
// With a value picked (its chip), the row holds that value's keyframes alone, in its colour; with none, it follows the
// value whose keyframe is nearest the playhead, its keyframes in its colour and the moments only other values have a
// keyframe at small and muted, so it changes as the playhead moves (param-looks.ts keyRow). The diamond at the playhead
// is larger and outlined. A press takes the playhead there; a diamond of the value followed held and dragged sideways
// (past DRAG_PX; less is a press) moves that keyframe to another moment on a whole frame (set_param, once let go), never
// past the value's keyframe before or after it, caught by the other keyframes and the playhead while snapping is on,
// the playhead following it and the stage showing the keyframe's value there as it goes (tune). With a value picked,
// its keyframes are edited here (key-edit.ts): a press picks one out, a second press opens its value (key-popover.tsx),
// and a hollow diamond at the playhead adds one there. The magnet (SnapToggle) turns snapping on and off: dragging
// time on the play bar stops at a keyframe near the pointer (snapTo).
import { signal, View, type GestureResponderEvent } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { playhead, playing, stamp } from '../store';
import { POINTER } from '../ui/cursors';
import { Hint, IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { PARAM_LOOK } from '../ui/param-look';
import { inContent } from '../ui/zoom';
import { seek } from './feedback';
import { addGhost, closeValue, focusMoved, focusedKey, ghost, pressKey } from './key-edit';
import { KeyPopover } from './key-popover';
import { cancelStop, dropStop, holdStop, type KeyDrag } from './held-keys';
import { DRAG_PX, keyDrag, type RowKey } from './param-looks';
import { filtered, frameOf, lookOf, marks, params, row, setParamsView, shown as valueOf, snapping, snapTo } from './params';

/** How near (px) a dragged moment has to come to a keyframe to be caught by it. */
export const SNAP_PX = 8;
/** A diamond's press target (px): at least 24, whatever the diamond's size. */
const HIT = 24;

/** The row of keyframes over the play bar's track, on its clock (`from` to `to`), only in an element's tab with
 * keyframes. */
export function KeyRow(props: { from: number; to: number }) {
  const width = signal(0);
  /** The keyframe being dragged (value and moment), and where it is now. */
  const drag = signal<{ name: string; t: number; to: number } | null>(null);
  const span = () => props.to - props.from || 1;
  const x = (t: number) => ((t - props.from) / span()) * width();
  const shown = () => row().keys.filter((k) => k.t >= props.from - 1e-3 && k.t <= props.to + 1e-3);
  const names = (k: RowKey) => {
    const p = params();
    return k.names.map((n) => p?.params.find((x) => x.name === n)?.label ?? n).join('、');
  };
  let x0 = 0;
  let moved = false;
  /** The keyframe held, for the holder: the element's values as its drag started. */
  let held: KeyDrag | null = null;
  const keyOf = (d: { name: string; t: number }, p: KeyDrag['p']) => (held ??= { p, name: d.name, t: d.t });
  /** Where the keyframe is drawn on the row while it is held. */
  const show = (to: number | null) => {
    const d = drag();
    if (d && to !== null) drag.set({ ...d, to });
  };
  const grab = (k: RowKey) => (e: GestureResponderEvent) => {
    x0 = inContent(e).pageX;
    moved = false;
    held = null;
    playing.set(false);
    drag.set({ name: k.name, t: k.t, to: k.t });
  };
  const move = (e: GestureResponderEvent) => {
    const d = drag();
    const p = params();
    if (!d || !p) return;
    const dx = inContent(e).pageX - x0;
    // under DRAG_PX it is still a press
    if (!moved && Math.abs(dx) < DRAG_PX) return;
    // the value left open before this drag is written as the drag starts
    if (!moved) closeValue();
    moved = true;
    const per = span() / Math.max(1, width());
    const raw = d.t + dx * per;
    const caught = snapping() && Math.abs(raw - playhead()) <= SNAP_PX * per ? playhead() : snapTo(raw, SNAP_PX * per, d.t);
    const x = p.params.find((v) => v.name === d.name);
    const ts = x?.stops?.map((s) => p.start + s.t) ?? [];
    // the playhead follows the keyframe, and the stage shows its value there, before anything is written
    holdStop(keyOf(d, p), keyDrag(ts, d.t, caught, p.fps, p.start, p.end), show);
  };
  const release = () => {
    const d = drag();
    const p = params();
    drag.set(null);
    if (!d || !p) return;
    // a press: with the value picked, picks the keyframe out (or opens its value); else takes the playhead there
    if (!moved) return filtered() ? pressKey(d.name, d.t) : seek(d.t);
    if (frameOf(d.to, p.fps) === frameOf(d.t, p.fps)) {
      cancelStop(keyOf(d, p), show);
      return seek(d.t);
    }
    void dropStop(keyOf(d, p), show);
    seek(d.to);
    if (filtered()) focusMoved(d.name, d.to);
  };
  const cancel = () => {
    const d = drag();
    drag.set(null);
    if (!d || !moved) return;
    const p = params();
    if (p) cancelStop(keyOf(d, p), show);
    seek(d.t);
  };
  const ghostLabel = () => {
    const g = ghost();
    if (!g) return '';
    const v = valueOf(g.p, g.x);
    return tr('preview.key_add_here', { t: stamp(playhead() - g.p.start), v: typeof v === 'number' ? String(+v.toFixed(2)) : String(v ?? '') });
  };
  const at = (k: RowKey) => {
    const d = drag();
    return d && d.name === k.name && d.t === k.t ? d.to : k.t;
  };
  return (
    <If when={row().keys.length > 0}>
      <View
        class="h-7 rounded-(--radius-sm) bg-surface-container"
        onLayout={(e) => width.set(e.bounds.size.width)}
        accessibilityLabel={tr('preview.keys_row')}
        testID="playbar-keys"
      >
        {/* rows kept by moment and value, so the one held keeps the pointer while the playhead follows it */}
        <Each of={shown()} key={(k) => `${k.frame}:${k.name}:${k.mine}`}>
          {(k) => {
            const p = () => params()!;
            const label = () => `${names(k())} · ${stamp(k().t - p().start)}`;
            const box = () => `absolute items-center justify-center rounded-(--radius-xs) hover:bg-accent ${k().here ? 'z-10' : ''}`;
            const style = () => ({ left: x(at(k())) - HIT / 2, top: 2, width: HIT, height: HIT, cursor: POINTER });
            return k().mine ? (
              <View
                class={box()}
                style={style()}
                onStartShouldSetResponder={() => true}
                onResponderGrant={(e) => grab(k())(e)}
                onResponderMove={move}
                onResponderRelease={release}
                onResponderTerminate={cancel}
                accessibilityLabel={label()}
                tooltip={<Hint>{filtered() && k().here ? tr('preview.key_press_again', { what: label() }) : label()}</Hint>}
                testID={`playbar-key-${k().frame}`}
              >
                <View class="items-center justify-center" testID={`playbar-key-${k().frame}-${k().name}`}>
                  <Icon name="diamond-filled" size={k().here ? 18 : 14} tone={PARAM_LOOK[lookOf(p(), k().name)].ink} />
                  <If when={k().here}>
                    <View
                      class="absolute inset-0 items-center justify-center"
                      testID={focusedKey() ? `playbar-key-${k().frame}-focus` : `playbar-key-${k().frame}-here`}
                    >
                      <Icon name="diamond" size={18} tone="foreground" />
                    </View>
                  </If>
                </View>
              </View>
            ) : (
              <Press
                class={box()}
                style={style()}
                onPress={() => seek(k().t)}
                accessibilityLabel={label()}
                tooltip={<Hint>{label()}</Hint>}
                testID={`playbar-key-${k().frame}`}
              >
                <Icon name="diamond-filled" size={k().here ? 12 : 10} tone="muted-foreground" />
              </Press>
            );
          }}
        </Each>
        {/* the picked value has no keyframe at the playhead: a hollow diamond there adds one (key-edit.ts) */}
        <If when={ghost() && playhead() >= props.from - 1e-3 && playhead() <= props.to + 1e-3}>
          <Press
            class="absolute items-center justify-center rounded-(--radius-xs) hover:bg-accent"
            style={{ left: x(playhead()) - HIT / 2, top: 2, width: HIT, height: HIT, cursor: POINTER }}
            onPress={addGhost}
            accessibilityLabel={ghostLabel()}
            tooltip={<Hint>{ghostLabel()}</Hint>}
            testID="playbar-key-ghost"
          >
            <Icon name="diamond" size={16} tone={PARAM_LOOK[lookOf(ghost()!.p, ghost()!.x.name)].ink} />
          </Press>
        </If>
        <If when={focusedKey()}>
          <KeyPopover left={x(focusedKey()!.p.start + focusedKey()!.s.t) - HIT / 2} size={HIT} />
        </If>
      </View>
    </If>
  );
}

/** The magnet in an element's tab with keyframes: turns snapping on and off. */
export function SnapToggle() {
  return (
    <If when={marks().length > 0}>
      <IconButton
        icon="magnet"
        size="sm"
        selected={snapping()}
        label={snapping() ? tr('preview.snap_on') : tr('preview.snap_off')}
        onPress={() => setParamsView({ snap: !snapping() })}
        testID="snap-toggle"
      />
    </If>
  );
}
