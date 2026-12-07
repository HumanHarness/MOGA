// The tab column's part for an element's own tab, under its tabs (where a composition's tab lists its elements): the
// values it tunes (params.tsx), folded to its heading on a press: every value, those with keyframes and those without.
// A value with keyframes sets its keyframe at the playhead (a new one where there is none); unfolded, it lists its
// keyframes, each a press away, with the curve into it. A value without keyframes just sets where it rests (a colour
// changed, nothing moving), or its diamond starts keyframes at the playhead. Over them, a chip for all and one per value
// with keyframes, in its colour: the play bar shows every keyframe, or that value's alone, and a press on one there
// takes the playhead to it.
import { computed, List, Scroll, signal, Text, View, type ListRef } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { stamp } from '../store';
import { POINTER } from '../ui/cursors';
import { Hint, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { ColorValue, type ColorPreset } from '../ui/color';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { PARAM_LOOK } from '../ui/param-look';
import { NumberField, Slider } from '../ui/scrub';
import { Picker } from '../ui/select';
import { Switch } from '../ui/switch';
import { colorOf, tokenList, tokenTitle } from './choices';
import { seek } from './feedback';
import { layerFocus } from './layer-focus';
import {
  draft,
  easeStop,
  filtered,
  frameOf,
  keyFilter,
  keyHere,
  keyName,
  keyed,
  lookOf,
  momentOf,
  params,
  setParam,
  shown,
  stopHere,
  type Param,
  type Params,
  type Stop,
} from './params';
import { tune, untune } from './preview-stage';
import { iconsOnly, paramsOpen, setTabs } from './tab-layout';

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

/** The curves into a keyframe offered by name; one set otherwise (by the agent) reads as 自定义. */
const EASES: { value: string; ease: unknown }[] = [
  { value: 'smooth', ease: [0.2, 0, 0, 1] },
  { value: 'emphasized', ease: [0.05, 0.7, 0.1, 1] },
  { value: 'in', ease: [0.3, 0, 1, 1] },
  { value: 'linear', ease: 'linear' },
  { value: 'spring', ease: '{md.sys.motion.spring.standard.spatial.default}' },
];
const flat = (e: unknown) => JSON.stringify(e && typeof e === 'object' && 'bezier' in e ? (e as { bezier: unknown }).bezier : (e ?? [0.2, 0, 0, 1]));
const easeName = (e: unknown) => EASES.find((x) => JSON.stringify(x.ease) === flat(e))?.value ?? 'custom';

/** One value's control, as its kind has it. `id`: its test ids' start (param-<name>). `onValue`: hears every change as
 * it is made (a slider dragged, a key typed, a colour picked) and nothing is set here (a keyframe's open value,
 * key-edit.ts, writes it as it closes). */
export function Control(props: { p: Params; x: Param; composition: string; id?: string; onValue?: (v: unknown) => void }) {
  const x = () => props.x;
  const v = () => shown(props.p, x());
  const id = () => props.id ?? `param-${x().name}`;
  const label = () => x().label;
  /** The value written, once: as a slider or a colour is let go, a field is left, a choice is made. The stage keeps
   * drawing what was tuned until what was written has loaded, so the old value never shows in between. */
  const set = (n: unknown) => (props.onValue ? props.onValue(n) : untune(setParam(x(), n)));
  /** A value on its way (a slider held, a colour dragged, a field typed in): shown at once in its row and on the stage
   * (tune, once a display frame), nothing written; `set` writes it when it ends. */
  const moving = (n: unknown) => {
    if (props.onValue) return props.onValue(n);
    draft.set({ ...draft(), [x().name]: n });
    tune(props.p.element, x().prop, n);
  };
  if (x().type === 'number') {
    const ranged = () => x().min !== undefined && x().max !== undefined;
    const num = () => Number(v()) || 0;
    const min = () => x().min ?? -1e6;
    const max = () => x().max ?? 1e6;
    const step = () => stepOf(x());
    // each prop read where it is used, so the value follows the playhead (a spread is read once)
    return (
      <View class="flex-row items-center gap-(--space-2)">
        <If when={ranged()}>
          <Slider value={num()} min={min()} max={max()} step={step()} onChange={moving} onEnd={set} size="sm" label={label()} testID={`${id()}-range`} />
        </If>
        <NumberField value={num()} min={min()} max={max()} step={step()} onChange={moving} onEnd={set} label={label()} testID={`${id()}-field`} />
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
        onMove={moving}
        onChange={set}
        label={label()}
        testID={`${id()}-color`}
      />
    );
  }
  if (x().type === 'boolean') return <Switch checked={!!v()} onChange={set} label={label()} testID={`${id()}-switch`} />;
  if (x().type === 'choice')
    return (
      <Picker
        items={(x().options ?? []).map((o) => ({ value: o, title: o }))}
        value={String(v() ?? '')}
        onChange={set}
        label={label()}
        grow
        size="sm"
        testID={`${id()}-choice`}
      />
    );
  return (
    <TextField
      value={String(v() ?? '')}
      onChange={moving}
      onSubmit={() => !props.onValue && x().name in draft() && set(draft()[x().name])}
      onBlur={() => !props.onValue && x().name in draft() && set(draft()[x().name])}
      label={label()}
      testID={`${id()}-text`}
    />
  );
}

const ink = (p: Params, name: string) => PARAM_LOOK[lookOf(p, name)].ink;
const short = (v: unknown) => (typeof v === 'number' ? String(+v.toFixed(2)) : String(v));

/** One keyframe of a value, under its row: its moment (a press takes the playhead there, where the row sets it), its
 * value, and the curve into it (none on the first). */
function StopLine(props: { p: Params; x: Param; s: Stop; first: boolean }) {
  const here = () => frameOf(props.s.t, props.p.fps) === frameOf(momentOf(props.p), props.p.fps);
  return (
    <View class={`h-8 flex-row items-center gap-(--space-2) rounded-(--radius-full) pl-(--space-2) ${here() ? 'bg-surface-container-highest' : ''}`}>
      <Press
        onPress={() => seek(props.p.start + props.s.t)}
        class="min-w-0 flex-1 flex-row items-center gap-(--space-2) rounded-(--radius-full)"
        style={{ cursor: POINTER }}
        accessibilityLabel={`${props.x.label} · ${stamp(props.s.t)}`}
        testID={`param-stop-${props.x.name}-${frameOf(props.s.t, props.p.fps)}`}
      >
        <Icon name={here() ? 'diamond-filled' : 'diamond'} size={14} tone={ink(props.p, props.x.name)} />
        <Text class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{stamp(props.s.t)}</Text>
        <Text class="min-w-0 shrink truncate tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-foreground">
          {short(props.s.v)}
        </Text>
      </Press>
      <If when={!props.first}>
        <Picker
          items={[...EASES.map((e) => ({ value: e.value, title: tr(`preview.ease_${e.value}`) })), { value: 'custom', title: tr('preview.ease_custom') }]}
          value={easeName(props.s.ease)}
          onChange={(v) => {
            const e = EASES.find((x) => x.value === v);
            if (e) void easeStop(props.x.name, props.s.t, e.ease);
          }}
          label={tr('preview.params_ease')}
          size="sm"
          testID={`param-ease-${props.x.name}-${frameOf(props.s.t, props.p.fps)}`}
        />
      </If>
    </View>
  );
}

/** A value's keyframes listed one by one, all made: a hand-set handful. */
function ShortStops(props: { p: Params; x: Param }) {
  return (
    <View class="gap-(--space-1) pt-(--space-1)" testID={`param-stops-${props.x.name}`}>
      {props.x.stops!.map((s, i) => (
        <StopLine p={props.p} x={props.x} s={s} first={i === 0} />
      ))}
    </View>
  );
}

/** Past this many keyframes (a baked path), a value's list makes only the rows near its window. */
export const LONG = 200;
/** A keyframe row's height (h-8) and the gap under it, for the rows not laid out yet. */
const STOP_ROW = 34;
/** How tall a long list's window is: about nine rows. */
const LONG_HEIGHT = 9 * STOP_ROW;

/** The keyframe the playhead is on, or the last one before it (the first before them all). */
export function stopAtPlayhead(stops: readonly Stop[], frame: number, fps: number) {
  let lo = 0,
    hi = stops.length - 1,
    i = 0;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (frameOf(stops[m]!.t, fps) <= frame) {
      i = m;
      lo = m + 1;
    } else hi = m - 1;
  }
  return i;
}

/** A baked path's keyframes: a window of its own that makes only the rows near it (nsh's List), opened at the
 * playhead's keyframe, with a press back to it after scrolling away. */
function LongStops(props: { p: Params; x: Param }) {
  let list: ListRef | undefined;
  const at = () => stopAtPlayhead(props.x.stops!, frameOf(momentOf(props.p), props.p.fps), props.p.fps);
  return (
    <View class="gap-(--space-1) pt-(--space-1)">
      <View class="h-8 flex-row items-center gap-(--space-2) pl-(--space-2)">
        <Text class="min-w-0 flex-1 truncate tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">
          {tr('preview.params_keys', { n: props.x.stops!.length })}
        </Text>
        <IconButton
          icon="focus"
          size="sm"
          label={tr('preview.params_stops_here')}
          onPress={() => list?.scrollToIndex({ index: at(), viewPosition: 0.5, animated: true })}
          testID={`param-stops-here-${props.x.name}`}
        />
      </View>
      <List
        ref={(r: ListRef) => (list = r)}
        each={props.x.stops!}
        keyExtractor={(s: Stop) => String(frameOf(s.t, props.p.fps))}
        estimatedItemSize={STOP_ROW}
        initialScrollIndex={at()}
        contentClass="gap-(--space-1)"
        style={{ height: LONG_HEIGHT }}
        testID={`param-stops-${props.x.name}`}
      >
        {(s: () => Stop, i: () => number) => (
          // a recycled cell given another keyframe makes its row again, so what a row keeps is its own keyframe's
          <Each of={[s()]}>{(k: () => Stop) => <StopLine p={props.p} x={props.x} s={k()} first={i() === 0} />}</Each>
        )}
      </List>
    </View>
  );
}

/** One value: its colour, name (and unit), how many keyframes it has (a press unfolds them), its keyframe diamond, and
 * its control under them. */
function ParamRow(props: { p: Params; x: Param; composition: string }) {
  const x = () => props.x;
  const open = signal(false);
  const atKey = () => !!stopHere(props.p, x());
  const n = () => x().stops?.length ?? 0;
  const look = () => PARAM_LOOK[lookOf(props.p, x().name)];
  return (
    <View class="gap-(--space-1) rounded-(--radius-lg) px-(--space-3) py-(--space-2) hover:bg-accent" testID={`param-row-${x().name}`}>
      <View class="h-8 flex-row items-center gap-(--space-2)">
        <View class={`h-2 w-2 rounded-(--radius-full) ${look().solid}`} />
        <View class="min-w-0 flex-1 flex-row items-center gap-(--space-1)" tooltip={x().description ? <Hint>{x().description!}</Hint> : undefined}>
          <Text class="min-w-0 shrink truncate text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">
            {x().label}
          </Text>
          <If when={x().unit}>
            <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{x().unit!}</Text>
          </If>
        </View>
        <If when={n() > 0}>
          <Press
            onPress={() => open.set(!open())}
            class={`h-6 flex-row items-center gap-(--space-1) rounded-(--radius-full) px-(--space-2) ${look().fill}`}
            style={{ cursor: POINTER }}
            accessibilityLabel={tr('preview.params_keys', { n: n() })}
            tooltip={<Hint>{tr('preview.params_keys', { n: n() })}</Hint>}
            testID={`param-stops-toggle-${x().name}`}
          >
            <Text class={`tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) font-medium ${look().on}`}>{String(n())}</Text>
            <Icon name={open() ? 'chevron-down' : 'chevron-right'} size={14} tone={look().onTone} />
          </Press>
        </If>
        <If when={x().keyable}>
          <IconButton
            icon={atKey() ? 'diamond-filled' : n() ? 'diamond-plus' : 'diamond'}
            size="sm"
            tone={n() ? look().ink : 'muted-foreground'}
            label={atKey() ? tr('preview.params_key_remove') : tr('preview.params_key_add')}
            onPress={() => (atKey() ? setParam(x(), undefined, { remove: true }) : setParam(x(), shown(props.p, x()), { key: true }))}
            testID={`param-key-toggle-${x().name}`}
          />
        </If>
      </View>
      <Control p={props.p} x={x()} composition={props.composition} />
      <If when={open() && n() > 0}>
        <If when={n() > LONG} else={<ShortStops p={props.p} x={x()} />}>
          <LongStops p={props.p} x={x()} />
        </If>
      </If>
    </View>
  );
}

/** A chip for all the values' keyframes, and one per value with keyframes, in its colour with how many it has: the
 * play bar shows the picked one's alone. */
function Filters(props: { p: Params }) {
  return (
    <View class="flex-row flex-wrap gap-(--space-1) px-(--space-2)" testID="param-filters">
      <Chip
        label={tr('preview.params_all')}
        count={String(props.p.keys.length)}
        selected={!filtered()}
        size="sm"
        onPress={() => keyFilter.set(null)}
        testID="param-filter-all"
      />
      {keyed(props.p).map((x) => (
        <Chip
          label={x.label}
          count={String(x.stops!.length)}
          icon="diamond-filled"
          ink={ink(props.p, x.name)}
          look={filtered() === x.name ? PARAM_LOOK[lookOf(props.p, x.name)] : undefined}
          size="sm"
          onPress={() => keyFilter.set(filtered() === x.name ? null : x.name)}
          testID={`param-filter-${x.name}`}
        />
      ))}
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
          <Rows />
        </If>
      </View>
    </If>
  );
}

function Rows() {
  const p = () => params()!;
  const comp = () => layerFocus()?.composition ?? '';
  // the colours a value offers are the composition's: asked for once
  tokenList(comp());
  return (
    <View class="min-h-0 flex-1 gap-(--space-2)">
      <If when={p().keys.length > 0}>
        <Filters p={p()} />
      </If>
      <Scroll class="flex-1" contentClass="gap-(--space-1) pb-(--space-2)" testID="param-rows">
        {p().params.map((x) => (
          <ParamRow p={p()} x={x} composition={comp()} />
        ))}
      </Scroll>
    </View>
  );
}
