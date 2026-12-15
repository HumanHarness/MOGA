import { propertyFits, type PropertyField } from './preview-layout';
import { Branch, TREE_SELECTION } from './preview-branch';
// The tab column's part for an element's own tab, under its tabs (where a composition's tab lists its elements): the
// values it tunes (params.tsx), folded to its heading on a press: every value, those with keyframes and those without.
// A value with keyframes sets its keyframe at the playhead (a new one where there is none); unfolded, it lists its
// keyframes, each a press away, with the curve into it. A value without keyframes just sets where it rests (a colour
// changed, nothing moving). The only property chips are above the play bar.
import { cleanup, computed, List, Scroll, signal, Text, View, type JSX, type ListRef } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { scoped, here as currentWindow } from '../scope';
import { paramsVersion } from '../timeline-read';
import { composition, timeline, playhead, stamp } from '../store';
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
import { holdParam, setHeldParam } from './held-param';
import { layerFocus, openGroup } from './layer-focus';
import { focusValues, toggleValues, valuesOpen, valueFocus } from './adjusted';
import {
  draft,
  draftName,
  easeStop,
  paramTarget,
  filtered,
  frameOf,
  lookOf,
  momentOf,
  params,
  focusParam,
  toggleKey,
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
export function stepOf(x: Pick<Param, 'step' | 'min' | 'max'>) {
  if (x.step) return x.step;
  const span = x.min !== undefined && x.max !== undefined ? x.max - x.min : undefined;
  return span !== undefined ? (span <= 2 ? 0.01 : span <= 20 ? 0.1 : 1) : 0.1;
}

/** The curves into a keyframe offered by name; one set otherwise (by the agent) reads as 自定义. */
export const EASES: { value: 'smooth' | 'emphasized' | 'in' | 'linear' | 'spring'; ease: unknown }[] = [
  { value: 'smooth', ease: [0.2, 0, 0, 1] },
  { value: 'emphasized', ease: [0.05, 0.7, 0.1, 1] },
  { value: 'in', ease: [0.3, 0, 1, 1] },
  { value: 'linear', ease: 'linear' },
  { value: 'spring', ease: '{md.sys.motion.spring.standard.spatial.default}' },
];
const flat = (e: unknown) => JSON.stringify(e && typeof e === 'object' && 'bezier' in e ? (e as { bezier: unknown }).bezier : (e ?? [0.2, 0, 0, 1]));
export const easeName = (e: unknown) => EASES.find((x) => JSON.stringify(x.ease) === flat(e))?.value ?? 'custom';

/** A choice as a person reads it: a colour look by its file's name, none as none. */
const choiceTitle = (o: string) => (o === '' ? tr('preview.params_none') : /\.cube$/i.test(o) ? o.slice(o.lastIndexOf('/') + 1, -5) : o);

const automaticAnchor = (p: Params, x: Param) => (x.prop === 'anchorX' || x.prop === 'anchorY') && shown(p, x) === null;

/** An intrinsically sized element's centre is known only when drawn. Entering a local pixel position makes it explicit. */
function AutoAnchorField(props: { label: string; id: string; set: (v: number) => void }) {
  const input = signal('');
  const commit = () => {
    const s = input().trim();
    input.set('');
    if (s && Number.isFinite(Number(s))) props.set(Number(s));
  };
  return (
    <TextField
      value={input()}
      onChange={(v) => input.set(v)}
      onBlur={commit}
      onSubmit={commit}
      onEscape={() => input.set('')}
      placeholder={tr('preview.params_auto_center')}
      label={props.label}
      testID={props.id}
    />
  );
}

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
  const set = (n: unknown) => (props.onValue ? props.onValue(n) : void setHeldParam(props.p, x(), n));
  /** A value on its way (a slider held, a colour dragged, a field typed in): shown at once in its row and on the stage
   * (tune, once a display frame), nothing written; `set` writes it when it ends. */
  const moving = (n: unknown) => {
    if (props.onValue) return props.onValue(n);
    if (x().keyable && params()?.element === props.p.element && filtered() !== x().name) focusParam(x().name, props.p);
    holdParam(props.p, x(), n);
  };
  if (x().type === 'number') {
    const ranged = () => x().min !== undefined && x().max !== undefined;
    const num = () => Number(v()) || 0;
    const min = () => x().min ?? -1e6;
    const max = () => x().max ?? 1e6;
    const step = () => stepOf(x());
    // each prop read where it is used, so the value follows the playhead (a spread is read once)
    return (
      <View class="flex-row items-center justify-end gap-(--space-2)">
        <If when={ranged()}>
          <Slider value={num()} min={min()} max={max()} step={step()} onChange={moving} onEnd={set} size="sm" label={label()} testID={`${id()}-range`} />
        </If>
        <If
          when={automaticAnchor(props.p, x())}
          else={<NumberField value={num()} min={min()} max={max()} step={step()} onChange={moving} onEnd={set} label={label()} testID={`${id()}-field`} />}
        >
          <AutoAnchorField label={label()} id={`${id()}-auto`} set={set} />
        </If>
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
        items={(x().options ?? []).map((o) => ({ value: o, title: choiceTitle(o) }))}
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
      onSubmit={() => !props.onValue && draftName(props.p, x()) in draft() && set(draft()[draftName(props.p, x())])}
      onBlur={() => !props.onValue && draftName(props.p, x()) in draft() && set(draft()[draftName(props.p, x())])}
      label={label()}
      testID={`${id()}-text`}
    />
  );
}

const ink = (p: Params, name: string) => PARAM_LOOK[lookOf(p, name)].ink;
const short = (v: unknown) => (typeof v === 'number' ? String(+v.toFixed(2)) : String(v));

function StopEase(props: { p: Params; x: Param; s: Stop }) {
  return (
    <Picker
      items={[...EASES.map((e) => ({ value: e.value, title: tr(`preview.ease_${e.value}`) })), { value: 'custom', title: tr('preview.ease_custom') }]}
      value={easeName(props.s.ease)}
      onChange={(v) => {
        const e = EASES.find((x) => x.value === v);
        if (e) void easeStop(props.x.name, props.s.t, e.ease, paramTarget(props.p));
      }}
      label={tr('preview.params_ease')}
      size="sm"
      testID={`param-ease-${props.x.name}-${frameOf(props.s.t, props.p.fps)}`}
    />
  );
}

type StopsProps = { p: Params; x: Param; focus: () => void };

function StopChip(props: StopsProps & { s: Stop; here: boolean }) {
  return (
    <Chip
      size="sm"
      ink={ink(props.p, props.x.name)}
      icon={props.here ? 'diamond-filled' : 'diamond'}
      label={stamp(props.s.t) + '  ' + short(props.s.v) + (props.x.unit ?? '')}
      onPress={() => {
        props.focus();
        seek(props.p.start + props.s.t);
      }}
      testID={'param-stop-' + props.x.name + '-' + frameOf(props.s.t, props.p.fps)}
    />
  );
}

// A small set wraps in place. Only the active stop needs an easing picker.
function ShortStops(props: StopsProps) {
  const current = computed(() => stopHere(props.p, props.x));
  return (
    <View class="gap-(--space-1) pt-(--space-1)" testID={'param-stops-' + props.x.name}>
      <View class="flex-row flex-wrap gap-(--space-2)">
        <Each of={props.x.stops!} key={(s: Stop) => s.t}>
          {(s: () => Stop) => <StopChip p={props.p} x={props.x} focus={props.focus} s={s()} here={current()?.t === s().t} />}
        </Each>
      </View>
      <If when={current() && current()!.t !== props.x.stops![0]?.t}>
        <View class="flex-row justify-end">
          <StopEase p={props.p} x={props.x} s={current()!} />
        </View>
      </If>
    </View>
  );
}

/** A keyframe row's height (h-8) and the gap under it, for the rows not laid out yet. */
const STOP_ROW = 34;
/** How tall a long list's window is: about nine rows. */
const STOP_WINDOW = 9;
const LONG_HEIGHT = STOP_WINDOW * STOP_ROW;
/** Wrap up to two windows of moments. Beyond that, virtualize the list. */
const INLINE_STOPS = 2 * STOP_WINDOW;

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
function LongStops(props: StopsProps) {
  const current = computed(() => stopHere(props.p, props.x));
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
          <Each of={[s()]}>
            {(k: () => Stop) => (
              <View class="h-8 flex-row items-center gap-(--space-2)">
                <View class="min-w-0 flex-1 items-start">
                  <StopChip focus={props.focus} p={props.p} x={props.x} s={k()} here={current()?.t === k().t} />
                </View>
                <If when={i() > 0}>
                  <StopEase p={props.p} x={props.x} s={k()} />
                </If>
              </View>
            )}
          </Each>
        )}
      </List>
    </View>
  );
}

// One row for element values and TSX nodes. Measure the full inner width,
// never the label's remaining width, so a layout change cannot undo itself.
export function PropertyRow(props: {
  p?: Params;
  x?: Param;
  label: string;
  id: string;
  focusId: string;
  focus: () => void;
  field: PropertyField;
  children: JSX.Element | JSX.Element[];
}) {
  const opened = signal(false);
  const width = signal(0);
  const n = () => props.x?.stops?.length ?? 0;
  const open = () => opened() && n() > 0;
  const focus = () => {
    if (props.x?.keyable) props.focus();
  };
  const look = () => (props.p && props.x?.keyable ? PARAM_LOOK[lookOf(props.p, props.x.name)] : null);
  const selected = () => props.p && params()?.element === props.p.element && filtered() === props.x?.name;
  const inline = () => !open() && propertyFits(width(), props.label + (props.x?.unit ? ' ' + props.x.unit : ''), props.field, !!props.x?.keyable, n());
  const fixed = () => props.field === 'color' || props.field === 'choice';
  return (
    <View
      class={TREE_SELECTION + ' px-(--space-2) py-(--space-1) gap-(--space-1) ' + (selected() && look() ? look()!.fill : (look()?.hover ?? 'hover:bg-accent'))}
      testID={props.id}
    >
      <View onLayout={(e) => width.set(e.bounds.size.width)} class={inline() ? 'min-h-9 flex-row items-center gap-(--space-2)' : 'gap-(--space-1)'}>
        <View class={(inline() ? 'min-w-0 flex-1 ' : '') + 'flex-row items-center min-h-6 gap-(--space-1)'}>
          <View
            role={props.x?.keyable ? 'button' : undefined}
            focusable={!!props.x?.keyable}
            onPress={focus}
            testID={props.focusId}
            class="flex-1 min-w-0 flex-row items-center gap-(--space-1)"
            tooltip={props.x?.description ? <Hint>{props.x.description}</Hint> : undefined}
          >
            <Text class="min-w-0 shrink text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">{props.label}</Text>
            <If when={props.x?.unit}>
              <Text class="text-(length:--type-label-medium) text-muted-foreground">{props.x!.unit}</Text>
            </If>
          </View>
          <If when={n() > 0 && look()}>
            <Press
              onPress={() => {
                focus();
                opened.set(!open());
              }}
              class={
                'h-6 flex-row items-center gap-(--space-1) rounded-(--radius-full) px-(--space-2) ' +
                (selected() ? 'bg-surface-container-low/60' : look()!.fill)
              }
              style={{ cursor: POINTER }}
              accessibilityLabel={tr('preview.params_keys', { n: n() })}
              tooltip={<Hint>{tr('preview.params_keys', { n: n() })}</Hint>}
              testID={'param-stops-toggle-' + props.x!.name}
            >
              <Text class={'tabular-nums text-(length:--type-label-small) font-medium ' + look()!.on}>{String(n())}</Text>
              <Icon name={open() ? 'chevron-down' : 'chevron-right'} size={14} tone={look()!.onTone} />
            </Press>
          </If>
        </View>
        <View class={(inline() && fixed() ? (props.x?.keyable ? 'w-40 ' : 'w-32 ') : '') + 'flex-row items-center justify-end gap-(--space-1)'}>
          {props.children}
        </View>
      </View>
      <If when={open()}>
        <If when={n() > INLINE_STOPS} else={<ShortStops p={props.p!} x={props.x!} focus={focus} />}>
          <LongStops p={props.p!} x={props.x!} focus={focus} />
        </If>
      </If>
    </View>
  );
}

function ParamRow(props: { nested?: boolean; p: Params; x: Param; composition: string }) {
  const x = () => props.x;
  const field = (): PropertyField => {
    const v = x();
    return v.type === 'text' || (v.type === 'number' && ((v.min !== undefined && v.max !== undefined) || automaticAnchor(props.p, v))) ? 'wide' : v.type;
  };
  const atKey = () => !!stopHere(props.p, x());
  const look = () => PARAM_LOOK[lookOf(props.p, x().name)];
  const focus = () => {
    if (!x().keyable) return;
    if (openGroup() !== null) {
      const row = { composition: props.composition, scene: openGroup()!, layer: props.p.element };
      if (props.nested && !valuesOpen(row)) toggleValues(row);
      focusValues(row);
    }
    focusParam(x().name, props.p);
  };
  return (
    <>
      <PropertyRow p={props.p} x={x()} label={x().label} field={field()} focus={focus} id={'param-row-' + x().name} focusId={'param-focus-' + x().name}>
        <View class={field() === 'number' || field() === 'boolean' ? '' : 'flex-1 min-w-0'}>
          <Control p={props.p} x={x()} composition={props.composition} />
        </View>
        <If when={x().keyable}>
          <IconButton
            icon={atKey() ? 'diamond-filled' : x().stops?.length ? 'diamond-plus' : 'diamond'}
            size="sm"
            tone={look().ink}
            label={atKey() ? tr('preview.params_key_remove') : tr('preview.params_key_add')}
            disabled={automaticAnchor(props.p, x())}
            onPress={() => {
              focus();
              void toggleKey(props.p, x());
            }}
            testID={`param-key-toggle-${x().name}`}
          />
        </If>
      </PropertyRow>
      <If when={x().type === 'color'}>
        <GradedNote p={props.p} name={x().name} />
      </If>
    </>
  );
}

/** The adjustment elements grading the element at the playhead, by the names a person reads. */
export const gradersNow = (p: Params, t: number) => (p.graded ?? []).filter((g) => t >= g.start && t < g.end).map((g) => g.name || g.id);

/** Under a colour value: the adjustment elements that grade it at the playhead, so the colour set here is not
 * mistaken for the colour the film shows. */
function GradedNote(props: { p: Params; name: string }) {
  const names = () => gradersNow(props.p, playhead());
  return (
    <If when={names().length > 0}>
      <View class="flex-row items-center gap-(--space-1) px-(--space-1)" testID={`param-graded-${props.name}`}>
        <Icon name="sliders-horizontal" size={14} tone="muted-foreground" />
        <Text class="min-w-0 shrink text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">
          {tr('preview.params_graded', { names: names().join(', ') })}
        </Text>
      </View>
    </If>
  );
}

/** The values list shows: an element's own tab in front, with values to tune, and the column wide enough for names. */
export const paramsShown = () => {
  const p = params();
  return !!p && p.params.length > 0 && !iconsOnly() && ((openGroup() === null && !!layerFocus()) || valueFocus()?.layer.endsWith('@camera'));
};

/** Filter the isolated element's rows independently of the play bar selection. */
export function ParamList() {
  const selected = signal<string | null>(null);
  const target = () => elementKey(params()?.element ?? '');
  const count = computed(() => params()?.params.reduce((n, x) => n + (x.stops?.length ?? 0), 0) ?? 0);
  const only = () => count() > 0 && selected() === target();
  const visible = computed(() => params()?.params.filter((x) => !only() || x.stops?.length) ?? []);
  const comp = () => valueFocus()?.composition ?? '';
  const heading = () => (
    <View class="flex-row items-center gap-(--space-1)">
      <Press
        onPress={() => setTabs({ params: !paramsOpen() })}
        accessibilityLabel={paramsOpen() ? tr('preview.params_fold') : tr('preview.params_unfold')}
        class="h-8 flex-1 min-w-0 flex-row items-center gap-(--space-2) rounded-(--radius-full) px-(--space-3) hover:bg-accent"
        testID="param-list-toggle"
      >
        <Icon name={paramsOpen() ? 'chevron-down' : 'chevron-right'} size={16} tone="muted-foreground" />
        <Text class="flex-1 tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">
          {tr('preview.params', { n: params()!.params.length })}
        </Text>
      </Press>
      <If when={paramsOpen() && count() > 0}>
        <Press
          testID="param-keyed-only"
          onPress={() => selected.set(only() ? null : target())}
          accessibilityLabel={only() ? tr('preview.values_all', { n: params()!.params.length }) : tr('preview.values_keyed')}
          tooltip={<Hint>{only() ? tr('preview.values_all', { n: params()!.params.length }) : tr('preview.values_keyed')}</Hint>}
          class={'h-7 flex-row items-center gap-(--space-1) px-(--space-2) rounded-(--radius-full) ' + (only() ? 'bg-primary-container' : 'bg-accent')}
        >
          <Icon name="diamond-filled" size={14} tone="muted-foreground" />
          <Text class="tabular-nums text-(length:--type-label-medium) text-foreground">{String(count())}</Text>
        </Press>
      </If>
    </View>
  );
  return (
    <If when={paramsShown()}>
      <View class={`min-h-0 gap-(--space-1) ${paramsOpen() ? 'flex-1' : ''}`} testID="param-list">
        <If when={paramsOpen()} else={heading()}>
          <Scroll class="min-h-0 flex-1" contentClass="gap-(--space-1) pb-(--space-2)" testID="param-rows">
            {heading()}
            <Each of={visible()} key={(x: Param) => JSON.stringify([target(), x.name, x.type])}>
              {(x: () => Param) => <ParamRow p={params()!} x={x()} composition={comp()} />}
            </Each>
          </Scroll>
        </If>
      </View>
    </If>
  );
}

function InlineValues(props: { nested?: boolean; p: Params; composition: string; keyedOnly: boolean }) {
  const visible = computed(() => props.p.params.filter((x) => !props.keyedOnly || !props.p.keys.length || x.stops?.length));
  return (
    <Each of={visible()} key={(x: Param) => JSON.stringify([props.p.element, x.name, x.type])}>
      {(x: () => Param) => (
        <Branch nested={props.nested} last={visible().at(-1)?.name === x().name}>
          <View class="ml-(--space-8)">
            <ParamRow nested={props.nested} p={props.p} x={x()} composition={props.composition} />
          </View>
        </Branch>
      )}
    </Each>
  );
}

function Values(props: { keyedOnly: boolean; nested?: boolean }) {
  const p = () => params()!;
  const comp = () => valueFocus()?.composition ?? '';
  tokenList(comp());
  return <InlineValues nested={props.nested} p={p()} composition={comp()} keyedOnly={props.keyedOnly} />;
}

/** Under an element's row in a composition's tab: only its values with keyframes (the ones a person comes back to), or
 * all of them; kept while the app is open. */
const showingAll = scoped<ReadonlySet<string>>(new Set());
const elementKey = (id: string) => JSON.stringify([composition(), id]);
const keyedOnly = (id: string) => !showingAll().has(elementKey(id));
export function showAnimated(id: string) {
  const next = new Set(showingAll());
  next.delete(elementKey(id));
  showingAll.set(next);
}

/** The values of the element adjusted in a composition's tab, opened under its row in the element list
 * (tab-elements.tsx), so with many elements they are where the element is, never a scroll away under the list. */
// An expanded sibling keeps its own read and edit target. Only the active
// element supplies chips to the shared play bar.
function SiblingValues(props: { id: string; trackOnly?: boolean }) {
  const data = signal<Params | null>(null);
  const failed = signal('');
  const w = currentWindow();
  let latest = 0;
  cleanup(() => {
    latest++;
  });
  const current = computed(() => {
    const tl = timeline();
    const version = paramsVersion();
    const n = ++latest;
    const row = tl?.composition === composition() && tl?.paramsVersion === version ? tl?.rowParams?.[props.id] : undefined;
    if (row?.element === props.id && row.keys) {
      const cached = { ...row, keys: row.keys };
      return () => cached;
    }
    void rpc('element_params', { composition: composition(), element: props.id }, w).then(
      (p) =>
        w.run(() => {
          if (n === latest) {
            data.set({ ...p, keys: p.keys ?? [] });
            failed.set('');
          }
        }),
      (e: Error) =>
        w.run(() => {
          if (n === latest) {
            data.set(null);
            failed.set(e.message);
          }
        }),
    );
    return data;
  });
  return (
    <If when={current()()} else={<Text class="text-muted-foreground text-(length:--type-body-small)">{failed() || tr('common.loading')}</Text>}>
      {(p) => <InlineValues nested={props.trackOnly !== undefined} p={p()} composition={composition()} keyedOnly={props.trackOnly ?? keyedOnly(props.id)} />}
    </If>
  );
}
export function ElementValues(props: { id: string; trackOnly?: boolean }) {
  const here = () => valueFocus()?.layer === props.id && params()?.element === props.id;
  return (
    <View class="gap-(--space-1)" testID={`element-values-${props.id}`}>
      <If when={valueFocus()?.layer === props.id} else={<SiblingValues id={props.id} trackOnly={props.trackOnly} />}>
        <If
          when={here() && params()!.params.length > 0}
          else={
            <Text class="px-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
              {here() ? tr('preview.adjust_none') : tr('common.loading')}
            </Text>
          }
        >
          <If when={props.trackOnly === undefined && params()!.keys.length > 0}>
            <View class="flex-row px-(--space-1)">
              <Chip
                label={keyedOnly(props.id) ? tr('preview.values_all', { n: params()!.params.length }) : tr('preview.values_keyed')}
                icon={keyedOnly(props.id) ? 'list-filter' : 'diamond-filled'}
                size="sm"
                onPress={() => (keyedOnly(props.id) ? showingAll.set(new Set(showingAll()).add(elementKey(props.id))) : showAnimated(props.id))}
                testID={`element-values-toggle-${props.id}`}
              />
            </View>
          </If>
          <Values nested={props.trackOnly !== undefined} keyedOnly={props.trackOnly ?? keyedOnly(props.id)} />
        </If>
      </If>
    </View>
  );
}
