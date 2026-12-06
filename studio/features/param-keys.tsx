// The keyframes of an element's own tab on the play bar, and the buttons for them. The keyframes sit on a row of their
// own directly above the track, as wide as it so each stands over its moment, one diamond per moment and never two.
// With a value picked (its chip), the row holds that value's keyframes alone, in its colour; with none, it follows the
// value whose keyframe is nearest the playhead, its keyframes in its colour and the moments only other values have a
// keyframe at small and muted, so it changes as the playhead moves (param-looks.ts keyRow). The diamond at the playhead
// is larger and outlined. A press takes the playhead there; a diamond of the value followed dragged sideways moves that
// keyframe to another moment (set_param), caught by the other keyframes and the playhead while snapping is on. The
// buttons (KeyTools, a group of their own that sits wherever the play row puts it) step to the keyframe before and
// after, say which value the row follows, and turn snapping on and off: dragging time on the play bar stops at a
// keyframe near the pointer (snapTo).
import { signal, Text, View, type GestureResponderEvent } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { playhead, playing, stamp } from '../store';
import { POINTER } from '../ui/cursors';
import { Hint, IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { PARAM_LOOK } from '../ui/param-look';
import { inContent } from '../ui/zoom';
import { seek } from './feedback';
import type { RowKey } from './param-looks';
import { filtered, frameOf, lookOf, marks, moveStop, params, row, setParamsView, snapping, snapTo, stepKey } from './params';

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
  const grab = (k: RowKey) => (e: GestureResponderEvent) => {
    x0 = inContent(e).pageX;
    playing.set(false);
    drag.set({ name: k.name, t: k.t, to: k.t });
  };
  const move = (e: GestureResponderEvent) => {
    const d = drag();
    const p = params();
    if (!d || !p) return;
    const per = span() / Math.max(1, width());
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
        {shown().map((k) => {
          const p = params()!;
          const look = PARAM_LOOK[lookOf(p, k.name)];
          const label = `${names(k)} · ${stamp(k.t - p.start)}`;
          const box = `absolute items-center justify-center rounded-(--radius-xs) hover:bg-accent ${k.here ? 'z-10' : ''}`;
          const style = { left: x(at(k)) - HIT / 2, top: 2, width: HIT, height: HIT, cursor: POINTER };
          return k.mine ? (
            <View
              class={box}
              style={style}
              onStartShouldSetResponder={() => true}
              onResponderGrant={grab(k)}
              onResponderMove={move}
              onResponderRelease={release}
              onResponderTerminate={() => drag.set(null)}
              accessibilityLabel={label}
              tooltip={<Hint>{label}</Hint>}
              testID={`playbar-key-${k.frame}`}
            >
              <View class="items-center justify-center" testID={`playbar-key-${k.frame}-${k.name}`}>
                <Icon name="diamond-filled" size={k.here ? 18 : 14} tone={look.ink} />
                <If when={k.here}>
                  <View class="absolute inset-0 items-center justify-center" testID={`playbar-key-${k.frame}-here`}>
                    <Icon name="diamond" size={18} tone="foreground" />
                  </View>
                </If>
              </View>
            </View>
          ) : (
            <Press
              class={box}
              style={style}
              onPress={() => seek(k.t)}
              accessibilityLabel={label}
              tooltip={<Hint>{label}</Hint>}
              testID={`playbar-key-${k.frame}`}
            >
              <Icon name="diamond-filled" size={k.here ? 12 : 10} tone="muted-foreground" />
            </Press>
          );
        })}
      </View>
    </If>
  );
}

/** The keyframe buttons in an element's tab with keyframes: to the one before and after the playhead (the picked
 * value's, or any value's), which value the row follows (or shows alone), and the magnet that turns snapping on and
 * off. */
export function KeyTools() {
  const go = (dir: -1 | 1) => {
    const t = stepKey(dir);
    if (t === undefined) return;
    playing.set(false);
    seek(t);
  };
  const follows = () => {
    const p = params();
    const n = row().follows;
    const x = n ? p?.params.find((v) => v.name === n) : undefined;
    return p && x ? { label: x.label, look: PARAM_LOOK[lookOf(p, x.name)] } : null;
  };
  return (
    <If when={marks().length > 0}>
      <View class="flex-row items-center gap-(--space-1)" testID="key-tools">
        <IconButton icon="step-back" size="sm" label={tr('preview.key_prev')} onPress={() => go(-1)} testID="key-prev" />
        <IconButton icon="step-forward" size="sm" label={tr('preview.key_next')} onPress={() => go(1)} testID="key-next" />
        <If when={follows()}>
          <View class="min-w-0 shrink flex-row items-center gap-(--space-2) px-(--space-1)" testID="key-follows">
            <Text class="shrink-0 text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">
              {filtered() ? tr('preview.keys_only') : tr('preview.keys_follow')}
            </Text>
            <View class={`h-2 w-2 shrink-0 rounded-(--radius-full) ${follows()!.look.solid}`} />
            <Text
              class="min-w-0 shrink truncate text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-foreground"
              testID="key-follows-name"
            >
              {follows()!.label}
            </Text>
          </View>
        </If>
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
