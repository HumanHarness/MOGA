// The tab column's part for an element's own tab, under its tabs (where a composition's tab lists its elements): the
// values it tunes (params.tsx), folded to its heading on a press, in one of two ways the person switches between.
// 属性 (attrs): every value, those with keyframes and those without. A value with keyframes sets its keyframe at the
// playhead (a new one where there is none); unfolded, it lists its keyframes, each a press away, with the curve into it.
// A value without keyframes just sets where it rests (a colour changed, nothing moving), or its diamond starts keyframes
// at the playhead. 关键帧 (keys): the keyframes A, B, C, each with how many values it sets; the one at the playhead
// unfolds to those values, the others folded under it, where a value set adds it to that keyframe. Over both, a chip for
// all and one per value with keyframes, in its colour: the play bar shows that value's keyframes alone.
import { computed, Scroll, signal, Text, View } from 'nsh';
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
import { Segmented } from '../ui/tabs';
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
  paramsMode,
  row,
  setParam,
  setParamsView,
  shown,
  stopHere,
  type Param,
  type Params,
  type Stop,
} from './params';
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

/** One value's control, as its kind has it. `adds`: a value set adds a keyframe at the playhead. */
function Control(props: { p: Params; x: Param; composition: string; adds?: boolean }) {
  const x = () => props.x;
  const v = () => shown(props.p, x());
  const id = () => `param-${x().name}`;
  const label = () => x().label;
  const set = (n: unknown) => setParam(x(), n, { key: props.adds });
  if (x().type === 'number') {
    const ranged = () => x().min !== undefined && x().max !== undefined;
    const num = () => Number(v()) || 0;
    const min = () => x().min ?? -1e6;
    const max = () => x().max ?? 1e6;
    const step = () => stepOf(x());
    const onChange = (n: number) => draft.set({ ...draft(), [x().name]: n });
    // each prop read where it is used, so the value follows the playhead (a spread is read once)
    return (
      <View class="flex-row items-center gap-(--space-2)">
        <If when={ranged()}>
          <Slider value={num()} min={min()} max={max()} step={step()} onChange={onChange} onEnd={set} size="sm" label={label()} testID={`${id()}-range`} />
        </If>
        <NumberField value={num()} min={min()} max={max()} step={step()} onChange={onChange} onEnd={set} label={label()} testID={`${id()}-field`} />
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
      onChange={(t) => draft.set({ ...draft(), [x().name]: t })}
      onSubmit={() => x().name in draft() && set(draft()[x().name])}
      onBlur={() => x().name in draft() && set(draft()[x().name])}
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
            if (e) easeStop(props.x.name, props.s.t, e.ease);
          }}
          label={tr('preview.params_ease')}
          size="sm"
          testID={`param-ease-${props.x.name}-${frameOf(props.s.t, props.p.fps)}`}
        />
      </If>
    </View>
  );
}

/** One value: its colour, name (and unit), how many keyframes it has (a press unfolds them), its keyframe diamond, and
 * its control under them. `adds`: a value set adds a keyframe at the playhead. */
function ParamRow(props: { p: Params; x: Param; composition: string; adds?: boolean }) {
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
          {/* the value whose keyframes the play bar's row follows (no value picked) */}
          <If when={!filtered() && row().follows === x().name}>
            <Text
              class="shrink-0 text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground"
              testID={`param-follows-${x().name}`}
            >
              {`· ${tr('preview.params_following')}`}
            </Text>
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
      <Control p={props.p} x={x()} composition={props.composition} adds={props.adds} />
      <If when={open() && n() > 0}>
        <View class="gap-(--space-1) pt-(--space-1)" testID={`param-stops-${x().name}`}>
          {x().stops!.map((s, i) => (
            <StopLine p={props.p} x={x()} s={s} first={i === 0} />
          ))}
        </View>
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

/** 关键帧: each keyframe (of the picked value, or any), its letter, moment, how many values it sets and their colours;
 * the one at the playhead unfolds to those values, the rest under a fold where a value set adds it here too. Off every
 * keyframe, the values are under that fold, and setting one adds a keyframe at the playhead. */
function Moments(props: { p: Params; composition: string }) {
  const more = signal(false);
  const at = () => keyHere();
  const rows = computed(() => {
    const k = at() >= 0 ? props.p.keys[at()] : undefined;
    const on = props.p.params.filter((x) => k && x.name in k.values);
    return { on, off: props.p.params.filter((x) => x.keyable && !on.includes(x)) };
  });
  const shownKeys = () => props.p.keys.map((k, i) => ({ k, i })).filter(({ k }) => !filtered() || filtered()! in k.values);
  return (
    <View class="gap-(--space-1)">
      {shownKeys().map(({ k, i }) => (
        <Press
          onPress={() => seek(props.p.start + k.t)}
          selected={at() === i}
          class={`h-9 flex-row items-center gap-(--space-2) rounded-(--radius-full) px-(--space-3) ${at() === i ? 'bg-tertiary-container' : 'hover:bg-accent'}`}
          style={{ cursor: POINTER }}
          accessibilityLabel={tr('preview.params_key', { name: keyName(i), time: stamp(k.t) })}
          testID={`param-key-${keyName(i)}`}
        >
          <Text
            class={`w-4 text-(length:--type-label-large) leading-(--type-label-large-line) font-medium ${at() === i ? 'text-on-tertiary-container' : 'text-foreground'}`}
          >
            {keyName(i)}
          </Text>
          <Text class="flex-1 tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{stamp(k.t)}</Text>
          <View class="flex-row gap-(--space-1)">
            {Object.keys(k.values).map((n) => (
              <View class={`h-2 w-2 rounded-(--radius-full) ${PARAM_LOOK[lookOf(props.p, n)].solid}`} />
            ))}
          </View>
          <View
            class="h-5 min-w-5 items-center justify-center rounded-(--radius-full) bg-surface-container-highest px-(--space-1)"
            tooltip={<Hint>{tr('preview.params_count', { n: Object.keys(k.values).length })}</Hint>}
          >
            <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-foreground">
              {String(Object.keys(k.values).length)}
            </Text>
          </View>
        </Press>
      ))}
      <If when={at() < 0}>
        <Text class="tabular-nums px-(--space-3) py-(--space-1) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {tr('preview.params_between', { time: stamp(momentOf(props.p)) })}
        </Text>
      </If>
      <View class="gap-(--space-1)" testID="param-key-rows">
        {rows().on.map((x) => (
          <ParamRow p={props.p} x={x} composition={props.composition} />
        ))}
      </View>
      <If when={rows().off.length > 0}>
        <Press
          onPress={() => more.set(!more())}
          class="h-8 flex-row items-center gap-(--space-2) rounded-(--radius-full) px-(--space-3) hover:bg-accent"
          testID="param-key-more"
        >
          <Icon name={more() ? 'chevron-down' : 'chevron-right'} size={16} tone="muted-foreground" />
          <Text class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">
            {tr('preview.params_other', { n: rows().off.length })}
          </Text>
        </Press>
        <If when={more()}>
          {rows().off.map((x) => (
            <ParamRow p={props.p} x={x} composition={props.composition} adds />
          ))}
        </If>
      </If>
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
      <View class="px-(--space-2)">
        <Segmented
          value={paramsMode()}
          items={[
            { value: 'attrs', label: tr('preview.params_by_attr') },
            { value: 'keys', label: tr('preview.params_by_key') },
          ]}
          onChange={(mode) => setParamsView({ mode })}
          testID="param-mode"
        />
      </View>
      <If when={p().keys.length > 0}>
        <Filters p={p()} />
      </If>
      <Scroll class="flex-1" contentClass="gap-(--space-1) pb-(--space-2)" testID="param-rows">
        <If when={paramsMode() === 'keys'}>
          <Moments p={p()} composition={comp()} />
        </If>
        <If when={paramsMode() === 'attrs'}>
          {p().params.map((x) => (
            <ParamRow p={p()} x={x} composition={comp()} />
          ))}
        </If>
      </Scroll>
    </View>
  );
}
