// A layer opened on the timeline panel (its chevron, or its keyframe chip) shows a keyframe row under it for each value it
// can animate (the chip: only those with keyframes). A row's header names the value and has ‹ (the playhead to its
// keyframe before), its value at the playhead as a number field (held-key.ts), the keyframe toggle (filled when a keyframe sits at the playhead: a press takes it out, hollow: a
// press puts one in with the value there) and › (the next); its lane draws the value's keyframes as diamonds on the
// composition's clock, a faint line between two. The values come from element_params, read again with the rows.
// Picked keyframes (key-pick.ts, held-picked.ts) are drawn larger; a value's name pressed picks all its keyframes; the
// pick toolbar then carries their ease, curves, copy and delete (KeyActions). Resting on a keyframe opens a popover under
// it with its own value, ease and delete.
// Design: docs/decisions/timeline.md#keyframe-rows.
import { numberPrecision } from '../../core/number-precision.ts';
import { keyShape, type KeyShape } from '../../core/key-shape.ts';
import { optics } from './tsx-transform-3d';
import { paramLabel } from './attr-labels';
import { signal, Text, untracked, View, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { ElementParams } from '../../core/params.ts';
import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { editOrigin } from './tsx-open';
import { op, rpc } from '../api';
import { here, scoped } from '../scope';
import { keyedElements, keyParams, loadKeys, opened, pickedOn, rows, type Opened } from './timeline-rows';
import { TREE_STEP, tsxKeyToggle } from './timeline-tree';
import { textKeyRows } from './unit-rows';
import { panelMoments, snapLine } from './timeline-snapping';
import { SNAP_PX, snapBy } from './timeline-snap';
import { playhead, refresh, selection, tell, timelineComposition } from '../store';
import { Button as Press } from 'nsh/base';
import { Hint, IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { MiddleText } from '../ui/middle-text';
import { ColorValue } from '../ui/color';
import { colorOf, tokenTitle } from './choices';
import { NumberField } from '../ui/scrub';
import { keyAdapter, keyDraft, valueAt } from './held-key';
import { held } from './held-stage';
import { EASES, easeName, stepOf } from './param-rows';
import { Picker } from '../ui/select';
import { togglesOne } from '../ui/held';
import { inContent } from '../ui/zoom';
import { keyId, keyOf, keysInBox, pressed, type LaneSlot } from './key-pick';
import { cancelPicked, deletePickedKeys, dropPicked, easePicked, holdPicked, keyBox, keyCopying, keyPicked, keyShift, type PickedDrag } from './held-picked';
import { DRAG_PX } from './param-looks';
import { moveBy, moveDraft } from './held-timing';
import { keyLit, lit } from './feedback-lit';
import { errorWords } from './error-words';

export type KeyParam = ElementParams['params'][number];

/** A diamond's size, and how far a key row's header is indented under its layer's (px). */
export const INDENT = 28;
/** A keyframe row's height: its number field (28) with room above and below. */
export const KEY_ROW = 34;
/** A diamond's press target (px). */
const HIT = 24;
/** How long the pointer rests on a keyframe before its popover opens, and how long after it leaves both before it closes (ms). */
const REST_MS = 500;
const LEAVE_MS = 300;

/** The keyframe whose popover is open, the top of its row down the lanes, and whether it was pressed in (then it stays
 * open when the pointer leaves, until a press elsewhere on the lanes, Escape, or another keyframe's). */
export const keyPop = scoped<{ id: string; top: number; pinned: boolean } | null>(null);
let leaving: ReturnType<typeof setTimeout> | undefined;
const keepPop = () => clearTimeout(leaving);
const leavePop = () => {
  clearTimeout(leaving);
  const w = here();
  leaving = setTimeout(() => w.run(() => !untracked(keyPop)?.pinned && keyPop.set(null)), LEAVE_MS);
};

/** Whether an element is a TSX node: a layer's row, or a clip on a track, that carries its path. */
const isTsx = (element: string) => !!rows()?.rows.some((r) => (r.id === element && r.tsx) || r.clips.some((c) => c.element === element && c.tsx));

/** The tag of a layer's element (its node's in a composition in TSX), which names its values (attr-labels.ts). */
const tagOf = (r: TimelineRow) => r.tsx?.tag ?? keyParams()[r.id]?.tag;

/** Opens a row (or, open the same way already, closes it): a layer's, or a track's, which opens `elements`, its picked
 * clip and the nodes inside it (timeline-rows.ts keyedElements). */
export function toggleOpen(id: string, how: Opened, w = here(), elements = [id]) {
  const now = { ...opened() };
  if (now[id] === how) delete now[id];
  else now[id] = how;
  opened.set(now);
  if (now[id] && elements.length) void loadKeys(timelineComposition() ?? '', elements, w);
}

/** The row a row's keyframe rows are drawn for: a layer's own; on a track, its picked clip as a layer's row would be,
 * locked with its track (none when nothing on it is picked). Keyframes belong to the clip and travel with it. */
export function keyRowOf(r: TimelineRow): TimelineRow | null {
  if (r.layer) return r;
  const c = pickedOn(r, selection());
  return c
    ? {
        id: c.element,
        label: c.name ?? c.element,
        ...(r.locked ? { locked: true } : {}),
        layer: { type: c.type, ...(c.keys ? { keys: c.keys } : {}) },
        ...(c.tsx ? { tsx: c.tsx } : {}),
        clips: [c],
      }
    : null;
}

/** A camera's two folds of values. */
type CameraSection = 'transform' | 'lens';
const folded = scoped<Record<string, boolean>>({});
export function CameraFold(props: { row: TimelineRow; group: CameraSection }) {
  const id = props.row.id + '/' + props.group;
  const closed = () => folded()[id];
  return (
    <Press
      class="flex-row items-center gap-(--space-2) pl-(--space-6) hover:bg-accent"
      style={{ height: KEY_ROW }}
      onPress={() => folded.set({ ...folded(), [id]: !closed() })}
      testID={`timeline-${props.group}-${props.row.id}`}
    >
      <Icon name={closed() ? 'chevron-right' : 'chevron-down'} size={14} tone="muted-foreground" />
      <Text class="text-(length:--type-label-medium) font-semibold text-foreground">
        {props.group === 'lens' ? tr('timeline.camera_lens') : tr('timeline.camera_transform')}
      </Text>
    </Press>
  );
}
/** The values a row shows keyframe rows for, opened as it is (`how`): those it can animate, or those with keyframes. */
function valuesOf(r: TimelineRow, how: Opened): (KeyParam | CameraSection)[] {
  const p = keyParams()[r.id];
  if (!p) return [];
  // a text's animator is a group of its own, after its other values (unit-rows.ts)
  if (p.tag === 'Text') return textKeyRows(p, how === 'all');
  const keys = p.params.filter((x) => x.keyable && (how === 'all' || x.stops?.length));
  if (r.tsx?.tag !== 'Camera' || how !== 'all') return keys;
  const list: (KeyParam | CameraSection)[] = [];
  for (const group of ['transform', 'lens'] as const) {
    const groupKeys = keys.filter((k) => optics.has(k.name) === (group === 'lens'));
    if (!groupKeys.length) continue;
    list.push(group);
    if (!folded()[r.id + '/' + group]) list.push(...groupKeys);
  }
  return list;
}

/** One row an opened row shows under it: a value's keyframe row, a camera's fold, or a node's group header ('node'),
 * each with the row (layer, clip or node) whose element it is. */
export type KeyItem = { row: TimelineRow & { depth?: number }; k: KeyParam | CameraSection | 'node' };

/** The nodes' groups whose values are shown, by element id; unset: open when only keyed values are shown. */
export const nodesOpen = scoped<Record<string, boolean>>({});
export const nodeShown = (id: string, how: Opened) => nodesOpen()[id] ?? how === 'keyed';

/** A node written inside a track's clip as a row of its own, its element's path under the clip's. */
function nodeRowOf(clip: TimelineRow, n: { id: string; tag: string; keyed: boolean }): TimelineRow {
  const own = n.id.slice(clip.id.length + 1);
  return {
    id: n.id,
    label: own,
    ...(clip.locked ? { locked: true } : {}),
    layer: { type: n.tag },
    ...(clip.tsx ? { tsx: { path: `${clip.tsx.path}/${own}`, tag: n.tag, children: [], keyed: n.keyed } } : {}),
    clips: clip.clips,
  };
}

/** The rows an opened row shows under it, top first: its element's values (a track's: its picked clip's), then, on a
 * track, each node written inside the clip that has values to show, as a group header and, open, its values. */
export function keyItemsOf(row: TimelineRow): KeyItem[] {
  const how = opened()[row.id];
  const r = how ? keyRowOf(row) : null;
  if (!how || !r) return [];
  const items: KeyItem[] = valuesOf(r, how).map((k) => ({ row: r, k }));
  for (const n of r.clips[0]?.nodes ?? []) {
    const node = nodeRowOf(r, n);
    const values = valuesOf(node, how);
    if (!values.length) continue;
    items.push({ row: node, k: 'node' });
    if (nodeShown(n.id, how)) items.push(...values.map((k) => ({ row: { ...node, depth: 1 }, k })));
  }
  return items;
}
/** The keyframe chip's words: how many values have keyframes, and how many keyframes. */
export const chipLabel = (k: { values: number; frames: number }) => tr('timeline.keys_chip', { values: k.values, frames: k.frames });

/** The frame a time is on. */
const frameOf = (t: number, fps: number) => Math.round(t * fps);

export function KeyHeader(props: { row: TimelineRow & { depth?: number }; param: KeyParam }) {
  const w = here();
  const p = () => keyParams()[props.row.id]!;
  const stops = () => props.param.stops ?? [];
  const local = () => playhead() - p().start;
  const here_ = () => stops().find((s) => frameOf(s.t, p().fps) === frameOf(local(), p().fps));
  const before = () => [...stops()].reverse().find((s) => frameOf(s.t, p().fps) < frameOf(local(), p().fps));
  const after = () => stops().find((s) => frameOf(s.t, p().fps) > frameOf(local(), p().fps));
  const toggle = () => {
    const at = here_();
    const t = at ? at.t : frameOf(local(), p().fps) / p().fps;
    const c = timelineComposition();
    const element = props.row.id;
    const name = props.param.name;
    const now = props.row.tsx && !at ? valueAt(p(), name, untracked(playhead), true) : undefined;
    if (props.row.tsx && !at && now === undefined) return;
    const tsx = props.row.tsx ? tsxKeyToggle(stops(), at, t, now) : null;
    const ifOrigin = tsx?.op === 'set_tsx_attr' ? editOrigin(c, w) : undefined;
    if (tsx?.op === 'set_tsx_attr' && !ifOrigin) return;
    const done =
      tsx?.op === 'set_tsx_attr'
        ? op('set_tsx_attr', { path: c, ifOrigin, element, attr: name, value: tsx.value }, w)
        : rpc('set_param', { composition: c, element, name, ...(tsx ? tsx.input : { t, ...(at ? { remove: true } : { split: true }) }) }, w);
    void done.then(
      () => w.run(refresh),
      (e: unknown) => w.run(() => tell(errorWords(e))),
    );
  };
  const id = `${props.row.id}-${props.param.name}`;
  return (
    <View
      class="flex-row items-center gap-(--space-1)"
      style={{ height: KEY_ROW, paddingLeft: INDENT + ((props.row.depth ?? 0) + (props.param.group === 'units' ? 1 : 0)) * TREE_STEP }}
      testID={`timeline-key-head-${id}`}
    >
      {/* its name pressed picks all its keyframes, as in After Effects */}
      <Press
        onPress={() =>
          keyPicked.set(new Set(stops().map((s) => keyId({ element: props.row.id, name: props.param.name, frame: frameOf(s.t, rows()?.fps ?? p().fps) }))))
        }
        accessibilityLabel={tr('timeline.keys_pick_all')}
        tooltip={paramLabel(props.param, tagOf(props.row)) !== props.param.prop ? <Hint>{props.param.prop}</Hint> : undefined}
        class="min-w-0 flex-1 rounded-(--radius-xs) hover:bg-accent"
        testID={`timeline-key-name-${id}`}
      >
        <MiddleText
          text={paramLabel(props.param, tagOf(props.row))}
          class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground"
        />
      </Press>
      <KeyValue row={props.row} param={props.param} />
      <View class="flex-row">
        <IconButton
          icon="chevron-left"
          label={tr('timeline.key_before')}
          size="sm"
          disabled={!before()}
          onPress={() => before() && playhead.set(p().start + before()!.t)}
          testID={`timeline-key-before-${id}`}
        />
        <IconButton
          icon={here_() ? 'diamond-filled' : 'diamond-plus'}
          label={here_() ? tr('timeline.key_remove') : tr('timeline.key_add')}
          size="sm"
          selected={!!here_()}
          onPress={toggle}
          testID={`timeline-key-toggle-${id}`}
        />
        <IconButton
          icon="chevron-right"
          label={tr('timeline.key_after')}
          size="sm"
          disabled={!after()}
          onPress={() => after() && playhead.set(p().start + after()!.t)}
          testID={`timeline-key-after-${id}`}
        />
        <View class="h-8 w-8" />
      </View>
    </View>
  );
}

/** A keyframe row's slot for a box drawn over the lanes (key-pick.ts keysInBox). */
export function laneSlotOf(r: TimelineRow, k: KeyParam, h: number): LaneSlot {
  const element = keyRowOf(r)?.id ?? r.id;
  const p = keyParams()[element];
  const fps = rows()?.fps ?? p?.fps ?? 30;
  return { h, key: { element, name: k.name, start: p?.start ?? 0, frames: (k.stops ?? []).map((s) => frameOf(s.t, fps)) } };
}

/** A keyframe row's lane. Pressed where there is no keyframe it lets the picked ones go; dragged from there it draws a box
 * across the lanes and picks the keyframes inside (Shift, ⌘ or Ctrl adds them to those picked). */
export function KeyLane(props: { row: TimelineRow; param: KeyParam; x: (t: number) => number; per: () => number; lanes: () => readonly LaneSlot[] }) {
  const p = () => keyParams()[props.row.id]!;
  const fps = () => rows()?.fps ?? p().fps;
  // its keyframes travel with its clip: drawn as far over as the clip while it is dragged
  const by = () => {
    const m = moveDraft();
    return m?.element === props.row.id || m?.members?.includes(props.row.id) ? moveBy() : 0;
  };
  const at = (t: number) => props.x(p().start + by() + t);
  const stops = () => props.param.stops ?? [];
  const idOf = (t: number) => keyId({ element: props.row.id, name: props.param.name, frame: frameOf(t, fps()) });
  // a picked keyframe is drawn as many frames over as the picked ones are held
  const shown = (t: number) => (keyPicked().has(idOf(t)) ? t + keyShift() / fps() : t);
  const locked = () => !!props.row.locked || !!props.row.layer?.locked;
  let page = { x: 0, y: 0 };
  let origin = { x: 0, y: 0 };
  let add = false;
  // where this row's top is down the lanes
  const top = () => {
    const lanes = props.lanes();
    const at = lanes.findIndex((s) => s.key?.element === props.row.id && s.key.name === props.param.name);
    return lanes.slice(0, Math.max(0, at)).reduce((y, s) => y + s.h, 0);
  };
  return (
    <View
      class="relative"
      style={{ height: KEY_ROW }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e: GestureResponderEvent) => {
        const c = inContent(e);
        page = { x: c.pageX, y: c.pageY };
        origin = { x: e.locationX, y: top() + e.locationY };
        keyPop.set(null);
        add = !!e.modifiers?.shift || togglesOne(e.modifiers);
      }}
      onResponderMove={(e: GestureResponderEvent) => {
        const c = inContent(e);
        const dx = c.pageX - page.x;
        const dy = c.pageY - page.y;
        if (!keyBox() && Math.hypot(dx, dy) < DRAG_PX) return;
        keyBox.set({ x0: origin.x, y0: origin.y, x1: origin.x + dx, y1: origin.y + dy });
      }}
      onResponderRelease={() => {
        const b = keyBox();
        keyBox.set(null);
        if (!b) return keyPicked.set(new Set());
        const inside = keysInBox(props.lanes(), fps(), b.y0, b.y1, b.x0 * props.per(), b.x1 * props.per());
        keyPicked.set(add ? new Set([...keyPicked(), ...inside]) : inside);
      }}
      onResponderTerminate={() => keyBox.set(null)}
      testID={`timeline-key-lane-${props.row.id}-${props.param.name}`}
    >
      {stops()
        .slice(1)
        .map((s, k) => {
          const a = () => at(shown(stops()[k]!.t));
          return <View class="absolute h-px bg-muted-foreground/30" style={{ top: 14, left: a(), width: Math.max(0, at(shown(s.t)) - a()) }} />;
        })}
      {/* copying: the picked ones also stay drawn where they were */}
      {stops().map((s) => (
        <If when={keyCopying() && keyPicked().has(idOf(s.t))}>
          <View
            class="absolute items-center justify-center"
            style={{ left: at(s.t) - HIT / 2, top: (KEY_ROW - HIT) / 2, width: HIT, height: HIT, pointerEvents: 'none' }}
          >
            <Icon name="diamond-filled" size={12} tone="muted-foreground" />
          </View>
        </If>
      ))}
      {stops().map((s, k) => (
        <Diamond
          id={idOf(s.t)}
          left={at(shown(s.t))}
          locked={locked()}
          top={top}
          per={props.per}
          fps={fps()}
          shape={keyShape(stops(), k)}
          outside={shown(s.t) < -1e-6 || shown(s.t) > p().end - p().start + 1e-6}
          testID={`timeline-key-${props.row.id}-${props.param.name}-${k}`}
        />
      ))}
    </View>
  );
}

/** One keyframe on a key row, shaped by how the value moves through it: a press picks it, leaving the playhead (Shift, ⌘ or Ctrl adds it or takes it out); held
 * and dragged sideways, it moves the picked ones by whole frames, once let go (held-picked.ts), before the element's
 * start or past its end too (`outside`: drawn faded, still shaping the value inside, as in After Effects); with Alt it
 * copies them. */
function Diamond(props: {
  id: string;
  left: number;
  locked: boolean;
  top: () => number;
  per: () => number;
  fps: number;
  shape: KeyShape;
  outside: boolean;
  testID: string;
}) {
  const on = () => keyPicked().has(props.id);
  let rest: ReturnType<typeof setTimeout> | undefined;
  let x0 = 0;
  let add = false;
  let was = false;
  let drag: PickedDrag | null = null;
  let froms: number[] = [];
  let moments: number[] = [];
  return (
    <View
      class={`absolute items-center justify-center ${props.outside && !on() ? 'opacity-40' : ''}`}
      style={{ left: props.left - HIT / 2, top: (KEY_ROW - HIT) / 2, width: HIT, height: HIT }}
      onStartShouldSetResponder={() => true}
      onMouseEnter={() => {
        clearTimeout(rest);
        keepPop();
        // resting on it opens its popover after a moment
        rest = setTimeout(() => {
          if (!keyBox() && keyPop()?.id !== props.id) keyPop.set({ id: props.id, top: props.top(), pinned: false });
        }, REST_MS);
      }}
      onMouseLeave={() => {
        clearTimeout(rest);
        leavePop();
      }}
      onResponderGrant={(e: GestureResponderEvent) => {
        clearTimeout(rest);
        keyPop.set(null);
        x0 = inContent(e).pageX;
        add = !!e.modifiers?.shift || togglesOne(e.modifiers);
        was = keyPicked().has(props.id);
        // a press adds it at once (taken out on release, when it was in and did not move)
        if (!(add && was)) keyPicked.set(pressed(keyPicked(), props.id, add));
        drag = null;
      }}
      onResponderMove={(e: GestureResponderEvent) => {
        const dx = inContent(e).pageX - x0;
        if (props.locked || (!drag && Math.abs(dx) < DRAG_PX)) return;
        const r = rows();
        if (!drag) {
          // with Alt they are copied there, the ones dragged from staying
          drag = { composition: timelineComposition() ?? '', picked: keyPicked(), fps: props.fps, version: r?.version ?? null, copy: !!e.modifiers?.alt };
          // the picked ones as they stand, and what they can snap to: the playhead, edges, other keyframes, seconds
          froms = pickedMoments(drag.picked, props.fps);
          moments = panelMoments({ playhead: playhead(), skipKeys: drag.picked });
        }
        const s = snapBy(froms, Math.round(dx * props.per() * props.fps), props.fps, moments, SNAP_PX * props.per());
        // as in After Effects, they go before the element's start or past its end too: they still shape its value there
        snapLine.set(s.at);
        holdPicked(drag, s.by);
      }}
      onResponderRelease={() => {
        if (drag) void dropPicked(drag);
        else if (add && was) keyPicked.set(pressed(keyPicked(), props.id, true));
        drag = null;
        snapLine.set(null);
      }}
      onResponderTerminate={() => {
        if (drag) cancelPicked(drag);
        drag = null;
        snapLine.set(null);
      }}
      accessibilityLabel={on() ? tr('timeline.key_picked') : tr('timeline.key_pick')}
      testID={props.testID}
    >
      <Icon name={keyIcon(props.shape)} size={on() ? 22 : 20} tone={on() || keyLit(lit(), props.id, props.fps) ? 'primary' : 'muted-foreground'} />
    </View>
  );
}

/** A keyframe's icon by how the value moves through it (core/key-shape.ts), as After Effects draws them. */
/** A keyframe's icon: its left half how the value moves into it, its right half how it moves out (core/key-shape.ts). */
export const keyIcon = (s: KeyShape) => `key-${s.in}-${s.out}` as const;

/** The keyframe chip on a layer's header: the keyframe icon and how many values have keyframes; its tooltip says both
 * counts. A press opens the layer to those values alone, a second closes them. */
export function KeyChip(props: { row: TimelineRow }) {
  // a track's: its picked clip's
  const k = () => keyRowOf(props.row)?.layer?.keys;
  const w = here();
  const on = () => opened()[props.row.id] === 'keyed';
  return (
    <If when={k()}>
      <Press
        onPress={() => toggleOpen(props.row.id, 'keyed', w, keyedElements(props.row, selection()))}
        accessibilityLabel={chipLabel(k()!)}
        tooltip={<Hint>{chipLabel(k()!)}</Hint>}
        class={`h-6 flex-row items-center gap-(--space-1) rounded-(--radius-full) px-(--space-2) ${on() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
        testID={`timeline-keys-${props.row.id}`}
      >
        <Icon name="diamond" size={12} tone={on() ? 'on-secondary-container' : 'muted-foreground'} />
        <Text class={`text-(length:--type-label-small) leading-(--type-label-small-line) ${on() ? 'text-on-secondary-container' : 'text-muted-foreground'}`}>
          {k()!.values}
        </Text>
      </Press>
    </If>
  );
}

/** A key row's value at the playhead: a number field (dragged across or typed, held and written once, on the keyframe
 * at the playhead when the value has keyframes), else the value as words. */
function KeyValue(props: { row: TimelineRow; param: KeyParam }) {
  const name = props.param.name;
  const element = props.row.id;
  const a = keyAdapter(timelineComposition() ?? '', element, name, () => untracked(playhead), !!props.row.tsx);
  const v = () => {
    const d = keyDraft()[`${element}:${name}`];
    const p = keyParams()[element];
    return d !== undefined ? d : p ? valueAt(p, name, playhead(), !!props.row.tsx) : undefined;
  };
  const id = `timeline-key-value-${element}-${name}`;
  function commit(value: string | number) {
    held().hold(a, value);
    void held().commit(a.key);
  }
  if (props.param.type === 'color') {
    const color = () => String(v() ?? '');
    return (
      <View class="w-28 flex-row items-center">
        <ColorValue
          label={paramLabel(props.param, tagOf(props.row))}
          testID={id}
          value={color()}
          color={colorOf(color(), timelineComposition())}
          title={color().startsWith('{') ? tokenTitle(color()) : color()}
          presets={[]}
          outputFormat="hex"
          onMove={(c) => held().hold(a, c)}
          onChange={commit}
        />
      </View>
    );
  }
  return (
    <If
      when={props.param.type === 'number'}
      else={<Text class="w-16 truncate text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{String(v() ?? '')}</Text>}
    >
      <NumberField
        value={Number(v()) || 0}
        min={props.param.min ?? -1e6}
        max={props.param.max ?? 1e6}
        step={numberPrecision(props.param.prop, stepOf(props.param)).step}
        decimals={numberPrecision(props.param.prop, stepOf(props.param)).decimals}
        onChange={(n) => held().hold(a, n)}
        onEnd={commit}
        label={paramLabel(props.param, tagOf(props.row))}
        testID={id}
      />
    </If>
  );
}

/** The picked keyframes' moments on the composition's clock. */
const pickedMoments = (picked: ReadonlySet<string>, fps: number) =>
  [...picked].map(keyOf).flatMap((k) => {
    const p = keyParams()[k.element];
    return p ? [p.start + k.frame / fps] : [];
  });

/** Resting on a keyframe opens a small popover under it: its value as a number field, its ease, and delete. Each writes
 * on that keyframe's time, whatever the playhead: set_param, ease_keyframes, delete_keyframes. */
export function KeyPopover(props: { x: (t: number) => number }) {
  const w = here();
  const key = () => {
    const o = keyPop();
    if (!o) return null;
    const k = keyOf(o.id);
    const p = keyParams()[k.element];
    const fps = rows()?.fps ?? p?.fps ?? 30;
    const param = p?.params.find((x) => x.name === k.name);
    const stops = param?.stops ?? [];
    const at = stops.findIndex((s) => frameOf(s.t, fps) === k.frame);
    if (!p || !param || at < 0) return null;
    // a value's first keyframe has nothing to ease from
    return {
      o,
      k,
      p,
      param,
      tsx: isTsx(k.element),
      t: p.start + k.frame / fps,
      ease: at > 0 ? easeName(stops[at]!.ease) : null,
    };
  };
  const one = () => new Set(keyPop() ? [keyPop()!.id] : []);
  // made again for each change: the holder keeps the one it was first held with, by its key
  const a = () => {
    const k = keyOf(keyPop()!.id);
    // where the keyframe is as it is written, its clip moved since or not: nowhere once its values are gone
    const at = () => {
      const p = untracked(keyParams)[k.element];
      const fps = untracked(rows)?.fps ?? p?.fps ?? 30;
      const stop = p?.params.find((x) => x.name === k.name)?.stops?.find((s) => frameOf(s.t, fps) === k.frame);
      return p && stop ? p.start + stop.t : undefined;
    };
    return keyAdapter(timelineComposition() ?? '', k.element, k.name, at, isTsx(k.element));
  };
  const v = () => {
    const x = key()!;
    const d = keyDraft()[`${x.k.element}:${x.k.name}`];
    return d !== undefined ? d : valueAt(x.p, x.k.name, x.t, x.tsx);
  };
  // how wide it is, to centre it under the keyframe
  const wide = signal(0);
  const pin = () => {
    const o = untracked(keyPop);
    if (o && !o.pinned) keyPop.set({ ...o, pinned: true });
    return false;
  };
  return (
    <If when={key()}>
      <View
        class="absolute flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-surface-container-high p-(--space-1) shadow-lg"
        style={{ top: key()!.o.top + KEY_ROW, left: Math.max(0, props.x(key()!.t) - wide() / 2) }}
        onLayout={(e) => wide.set(e.bounds.size.width)}
        onMouseEnter={keepPop}
        onMouseLeave={leavePop}
        onStartShouldSetResponderCapture={pin}
        testID="timeline-key-popover"
      >
        <If
          when={key()!.param.type === 'number'}
          else={
            <Text class="w-16 truncate px-(--space-2) text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
              {String(v() ?? '')}
            </Text>
          }
        >
          <NumberField
            value={Number(v()) || 0}
            min={key()!.param.min ?? -1e6}
            max={key()!.param.max ?? 1e6}
            step={numberPrecision(key()!.param.prop, stepOf(key()!.param)).step}
            decimals={numberPrecision(key()!.param.prop, stepOf(key()!.param)).decimals}
            onChange={(n) => held().hold(a(), n)}
            onEnd={(n) => {
              const x = a();
              held().hold(x, n);
              void held().commit(x.key);
            }}
            label={paramLabel(key()!.param, key()!.p.tag)}
            testID="timeline-key-pop-value"
          />
        </If>
        <If when={key()!.ease !== null}>
          <Picker
            items={[...EASES.map((e) => ({ value: e.value, title: tr(`preview.ease_${e.value}`) })), { value: 'custom', title: tr('preview.ease_custom') }]}
            value={key()!.ease}
            placeholder={tr('preview.params_ease')}
            onChange={(v) => {
              const e = EASES.find((x) => x.value === v);
              if (e) easePicked(e.ease, w, one());
            }}
            label={tr('preview.params_ease')}
            size="sm"
            testID="timeline-key-pop-ease"
          />
        </If>
        <IconButton
          icon="trash"
          label={tr('timeline.key_delete_one')}
          size="sm"
          onPress={() => {
            const ids = one();
            keyPop.set(null);
            void deletePickedKeys(w, ids);
          }}
          testID="timeline-key-pop-delete"
        />
      </View>
    </If>
  );
}
