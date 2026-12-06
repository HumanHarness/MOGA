// The values a person tunes on a code element or a component (element_params: a code element's params, a component's
// schema props), in an element's own tab under the tab column's tabs, where a composition's tab lists its elements.
// One row each, its control made from its kind: a number (a range when it has one, a field that takes typing and a
// drag), a colour (the design system's, or one's own), a switch, a choice, a text. The value set is where it rests, or,
// for one that has keyframes, its keyframe at the playhead (a new one where there is none; set_param). The moments any of
// them has a keyframe at are the keyframes A, B, C: chips over the rows, and diamonds on the play bar (KeyTicks); a press
// on one takes the playhead there, and the rows then show and set that keyframe's values. A diamond on a row adds a
// keyframe of that value at the playhead, filled where it has one there, and then takes it away.
import { computed, Scroll, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { op } from '../api';
import { here, scopedComputed } from '../scope';
import { playhead, playing, revision, stamp, tell } from '../store';
import { POINTER } from '../ui/cursors';
import { Hint, IconButton } from '../ui/button';
import { ColorValue, type ColorPreset } from '../ui/color';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { NumberField, Slider } from '../ui/scrub';
import { Picker } from '../ui/select';
import { Switch } from '../ui/switch';
import { colorOf, tokenList, tokenTitle } from './choices';
import { seek } from './feedback';
import { layerFocus } from './layer-focus';
import { iconsOnly, paramsOpen, setTabs } from './tab-layout';

export type ParamType = 'number' | 'color' | 'boolean' | 'text' | 'choice';
export type Stop = { t: number; v: unknown; ease?: unknown };
export type Param = {
  name: string;
  prop: string;
  label: string;
  type: ParamType;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: string[];
  description?: string;
  value: unknown;
  keyable: boolean;
  stops?: Stop[];
};
/** element_params' answer: the element's place on its composition's clock, its values and the keyframes they make. */
export type Params = {
  element: string;
  type: string;
  tag?: string;
  start: number;
  end: number;
  fps: number;
  params: Param[];
  keys: { t: number; values: Record<string, unknown> }[];
  now?: Record<string, unknown>;
};

/** Counts the values set here: what was asked for before one is asked for again (the file's change follows). */
const mine = signal(0);
const asked = new Map<string, ReturnType<typeof signal<Params | null>>>();
/** element_params for an element (at a moment), asked once per key and kept for the last few. */
function ask(key: string, input: { composition: string; element: string; t?: number }): Params | null {
  let s = asked.get(key);
  if (!s) {
    const got = signal<Params | null>(null);
    s = got;
    asked.set(key, got);
    if (asked.size > 48) asked.delete(asked.keys().next().value!);
    void op<Params>('element_params', input)
      .then((a) => got.set(a))
      .catch(() => undefined);
  }
  return s() ?? null;
}
const keyOf = (f: { composition: string; layer: string }, n = mine()) => `${f.composition}#${f.layer}#${revision()}#${n}`;

/** The element in front's values and keyframes: its tab's element, asked again when its composition changes. The last
 * answer stays while the next one comes. */
export const params = scopedComputed<Params | null>((prev) => {
  const f = layerFocus();
  if (!f) return null;
  const a = ask(keyOf(f), { composition: f.composition, element: f.layer });
  return a ?? (prev && prev.element === f.layer ? prev : null);
});

const frameOf = (t: number, fps: number) => Math.round(t * fps);
/** The playhead, as a moment of the element (seconds from its start, on a whole frame). */
const momentOf = (p: Params) => Math.max(0, frameOf(playhead() - p.start, p.fps)) / p.fps;
/** The keyframe the playhead stands on, by its place in time (-1: between them). */
export const keyHere = scopedComputed(() => {
  const p = params();
  if (!p) return -1;
  const f = frameOf(momentOf(p), p.fps);
  return p.keys.findIndex((k) => frameOf(k.t, p.fps) === f);
});
/** A keyframe's letter: A, B, C… (after Z, its number). */
export const keyName = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String(i + 1));

/** Each keyframed value at the playhead between keyframes (asked while it stands still; the last answer while it plays). */
const now = scopedComputed<Record<string, unknown> | null>((prev) => {
  const p = params();
  const f = layerFocus();
  if (!p || !f || !p.keys.length) return null;
  if (playing()) return prev ?? null;
  const fr = frameOf(momentOf(p), p.fps);
  return ask(`${keyOf(f)}@${fr}`, { composition: f.composition, element: f.layer, t: fr / p.fps })?.now ?? prev ?? null;
});

/** What is being set and not yet answered: shown at once, by the value's name. */
const draft = signal<Record<string, unknown>>({});

/** A value's stop at the playhead, if it has one there. */
const stopHere = (p: Params, x: Param) => x.stops?.find((s) => frameOf(s.t, p.fps) === frameOf(momentOf(p), p.fps));
/** A value as the rows show it: being set, its keyframe here, where it is at the playhead, or where it rests. */
function shown(p: Params, x: Param): unknown {
  const d = draft();
  if (x.name in d) return d[x.name];
  if (!x.stops?.length) return x.value;
  return stopHere(p, x)?.v ?? now()?.[x.name] ?? x.stops[0]!.v;
}

/** Sets a value (set_param): where it rests, or for one with keyframes its keyframe at the playhead. `remove` takes
 * that keyframe away; `key` starts keyframes on one that has none. Then the answer is asked for again at once. */
function setParam(x: Param, v: unknown, how: { remove?: boolean; key?: boolean } = {}) {
  const f = layerFocus();
  const p = params();
  if (!f || !p) return;
  const w = here();
  const at = x.stops?.length || how.key || how.remove ? { t: momentOf(p) } : {};
  draft.set({ ...draft(), [x.name]: v });
  const input = { composition: f.composition, element: f.layer };
  void op('set_param', { ...input, name: x.name, ...(how.remove ? { remove: true } : { value: v }), ...at }, w)
    .then(() => op<Params>('element_params', input, w))
    .then((a) =>
      w.run(() => {
        // the answer goes in under the next count, so the rows never show the old value in between
        const n = mine() + 1;
        asked.set(keyOf(f, n), signal<Params | null>(a));
        mine.set(n);
        const { [x.name]: _, ...rest } = draft();
        draft.set(rest);
      }),
    )
    .catch((e: Error) =>
      w.run(() => {
        const { [x.name]: _, ...rest } = draft();
        draft.set(rest);
        tell(e.message);
      }),
    );
}

/** The design system's colours a colour value offers, by role, each set as its token so it follows the theme. */
const ROLES = [
  'primary',
  'secondary',
  'tertiary',
  'error',
  'primary-container',
  'secondary-container',
  'tertiary-container',
  'surface',
  'on-surface',
  'inverse-surface',
];
function colorPresets(composition: string): { title: string; items: ColorPreset[] }[] {
  const items = ROLES.map((r) => `{md.sys.color.${r}}`).map((ref) => ({ value: ref, color: colorOf(ref, composition), title: tokenTitle(ref) }));
  return [{ title: tr('preview.params_colors'), items }];
}
const isToken = (v: string) => /^\{[^{}]+\}$/.test(v);

/** A number's step: its own, else one fit to its range (a hundredth of 0–1, a tenth up to 20, whole above). */
function stepOf(x: Param) {
  if (x.step) return x.step;
  const span = x.min !== undefined && x.max !== undefined ? x.max - x.min : undefined;
  return span !== undefined ? (span <= 2 ? 0.01 : span <= 20 ? 0.1 : 1) : 0.1;
}

/** One value's control, as its kind has it. */
function Control(props: { p: Params; x: Param; composition: string }) {
  const x = () => props.x;
  const v = () => shown(props.p, x());
  const id = () => `param-${x().name}`;
  const label = () => x().label;
  if (x().type === 'number') {
    const ranged = () => x().min !== undefined && x().max !== undefined;
    const num = () => Number(v()) || 0;
    const min = () => x().min ?? -1e6;
    const max = () => x().max ?? 1e6;
    const step = () => stepOf(x());
    const onChange = (n: number) => draft.set({ ...draft(), [x().name]: n });
    const onEnd = (n: number) => setParam(x(), n);
    // each prop read where it is used, so the value follows the playhead (a spread is read once)
    return (
      <View class="flex-row items-center gap-(--space-2)">
        <If when={ranged()}>
          <Slider value={num()} min={min()} max={max()} step={step()} onChange={onChange} onEnd={onEnd} size="sm" label={label()} testID={`${id()}-range`} />
        </If>
        <NumberField value={num()} min={min()} max={max()} step={step()} onChange={onChange} onEnd={onEnd} label={label()} testID={`${id()}-field`} />
      </View>
    );
  }
  if (x().type === 'color') {
    const s = () => String(v() ?? '');
    return (
      <ColorValue
        value={s()}
        color={colorOf(s(), props.composition)}
        title={isToken(s()) ? tokenTitle(s()) : s()}
        presets={colorPresets(props.composition)}
        onChange={(c) => setParam(x(), c)}
        label={label()}
        testID={`${id()}-color`}
      />
    );
  }
  if (x().type === 'boolean') return <Switch checked={!!v()} onChange={(on) => setParam(x(), on)} label={label()} testID={`${id()}-switch`} />;
  if (x().type === 'choice')
    return (
      <Picker
        items={(x().options ?? []).map((o) => ({ value: o, title: o }))}
        value={String(v() ?? '')}
        onChange={(o) => setParam(x(), o)}
        label={label()}
        grow
        size="sm"
        testID={`${id()}-choice`}
      />
    );
  return (
    <TextField
      value={String(v() ?? '')}
      onChange={(t) => draft.set({ ...draft(), [x().name]: t })}
      onSubmit={() => x().name in draft() && setParam(x(), draft()[x().name])}
      onBlur={() => x().name in draft() && setParam(x(), draft()[x().name])}
      label={label()}
      testID={`${id()}-text`}
    />
  );
}

/** The keyframes A, B, C as chips: a press takes the playhead to that keyframe (the rows then show its values). */
function KeyChips(props: { p: Params }) {
  return (
    <View class="flex-row flex-wrap gap-(--space-1) px-(--space-2)" testID="param-keys">
      {props.p.keys.map((k, i) => (
        <Press
          onPress={() => seek(props.p.start + k.t)}
          selected={keyHere() === i}
          class={`h-7 flex-row items-center gap-(--space-1) rounded-(--radius-full) px-(--space-2) ${keyHere() === i ? 'bg-tertiary-container' : 'bg-surface-container-high hover:bg-surface-container-highest'}`}
          style={{ cursor: POINTER }}
          accessibilityLabel={tr('preview.params_key', { name: keyName(i), time: stamp(k.t) })}
          tooltip={<Hint>{tr('preview.params_key', { name: keyName(i), time: stamp(k.t) })}</Hint>}
          testID={`param-key-${keyName(i)}`}
        >
          <Icon name={keyHere() === i ? 'diamond-filled' : 'diamond'} size={14} tone={keyHere() === i ? 'on-tertiary-container' : 'primary'} />
          <Text
            class={`tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium ${keyHere() === i ? 'text-on-tertiary-container' : 'text-foreground'}`}
          >
            {keyName(i)}
          </Text>
        </Press>
      ))}
    </View>
  );
}

/** One value: its name (and unit), its keyframe diamond, and its control under them. */
function ParamRow(props: { p: Params; x: Param; composition: string }) {
  const x = () => props.x;
  const atKey = () => !!stopHere(props.p, x());
  const keyed = () => !!x().stops?.length;
  return (
    <View class="gap-(--space-1) rounded-(--radius-lg) px-(--space-3) py-(--space-2) hover:bg-accent" testID={`param-row-${x().name}`}>
      <View class="h-8 flex-row items-center gap-(--space-2)">
        <View class="min-w-0 flex-1 flex-row items-center gap-(--space-1)" tooltip={x().description ? <Hint>{x().description!}</Hint> : undefined}>
          <Text class="min-w-0 shrink truncate text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">
            {x().label}
          </Text>
          <If when={x().unit}>
            <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{x().unit!}</Text>
          </If>
        </View>
        <If when={x().keyable}>
          <IconButton
            icon={atKey() ? 'diamond-filled' : keyed() ? 'diamond-plus' : 'diamond'}
            size="sm"
            tone={keyed() ? 'primary' : 'muted-foreground'}
            label={atKey() ? tr('preview.params_key_remove') : tr('preview.params_key_add')}
            onPress={() => (atKey() ? setParam(x(), undefined, { remove: true }) : setParam(x(), shown(props.p, x()), { key: true }))}
            testID={`param-key-toggle-${x().name}`}
          />
        </If>
      </View>
      <Control p={props.p} x={x()} composition={props.composition} />
    </View>
  );
}

/** The column's part for an element's own tab: its values, folded to its heading on a press. */
export function ParamList() {
  const any = computed(() => {
    const p = params();
    return !!layerFocus() && !!p && p.params.length > 0;
  });
  return (
    <If when={any() && !iconsOnly()}>
      <View class={`min-h-0 gap-(--space-1) ${paramsOpen() ? 'flex-1' : ''}`} testID="param-list">
        <Press
          onPress={() => setTabs({ params: !paramsOpen() })}
          accessibilityLabel={paramsOpen() ? tr('preview.params_fold') : tr('preview.params_unfold')}
          class="h-8 flex-row items-center gap-(--space-2) rounded-(--radius-full) px-(--space-3) hover:bg-accent"
          testID="param-list-toggle"
        >
          <Icon name={paramsOpen() ? 'chevron-down' : 'chevron-right'} size={16} tone="muted-foreground" />
          <Text class="flex-1 tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">
            {tr('preview.params', { n: params()!.params.length })}
          </Text>
          <If when={params()!.keys.length > 0}>
            <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
              {keyHere() >= 0 ? tr('preview.params_at_key', { name: keyName(keyHere()) }) : tr('preview.params_keys', { n: params()!.keys.length })}
            </Text>
          </If>
        </Press>
        <If when={paramsOpen()}>
          <ScrollRows />
        </If>
      </View>
    </If>
  );
}

function ScrollRows() {
  const p = () => params()!;
  const comp = () => layerFocus()?.composition ?? '';
  // the colours a value offers are the composition's: asked for once
  tokenList(comp());
  return (
    <View class="min-h-0 flex-1 gap-(--space-2)">
      <If when={p().keys.length > 0}>
        <KeyChips p={p()} />
      </If>
      <Scroll class="flex-1" contentClass="gap-(--space-1) pb-(--space-2)" testID="param-rows">
        {p().params.map((x) => (
          <ParamRow p={p()} x={x} composition={comp()} />
        ))}
      </Scroll>
    </View>
  );
}

/** The keyframes on the play bar of an element's tab: a diamond at each, on the bar's own clock (`from` to `to`); a
 * press takes the playhead there. Under the track, so the track stays a scrub surface. */
export function KeyTicks(props: { from: number; to: number }) {
  const width = signal(0);
  const SIZE = 14;
  const x = (t: number) => ((t - props.from) / (props.to - props.from || 1)) * width();
  const keys = () => {
    const p = params();
    return p && layerFocus() ? p.keys.map((k, i) => ({ t: p.start + k.t, i })).filter((k) => k.t >= props.from - 1e-3 && k.t <= props.to + 1e-3) : [];
  };
  return (
    <View
      class="absolute inset-x-0 bottom-0"
      style={{ height: SIZE, pointerEvents: 'box-none' }}
      onLayout={(e) => width.set(e.bounds.size.width)}
      testID="playbar-keys"
    >
      {keys().map((k) => (
        <Press
          onPress={() => seek(k.t)}
          class="absolute items-center justify-center"
          style={{ left: x(k.t) - SIZE / 2, top: 0, width: SIZE, height: SIZE, cursor: POINTER }}
          accessibilityLabel={tr('preview.params_key', { name: keyName(k.i), time: stamp(k.t - (params()?.start ?? 0)) })}
          tooltip={<Hint>{tr('preview.params_key', { name: keyName(k.i), time: stamp(k.t - (params()?.start ?? 0)) })}</Hint>}
          testID={`playbar-key-${keyName(k.i)}`}
        >
          <Icon name={keyHere() === k.i ? 'diamond-filled' : 'diamond'} size={keyHere() === k.i ? 16 : 14} tone="primary" />
        </Press>
      ))}
    </View>
  );
}
