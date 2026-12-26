import { propertyFits, type PropertyField } from './preview-layout';
import { numberPrecision } from '../../core/number-precision.ts';
import { TREE_SELECTION } from './preview-branch';
// A value's row in the tab column (tsx-values.tsx): its name, its control and its keyframes. A value with keyframes
// sets its keyframe at the playhead (a new one where there is none); unfolded, it lists its keyframes, each a press
// away. A value without keyframes just sets where it rests. The only property chips are above the play bar.
import { computed, List, signal, Text, View, type JSX, type ListRef } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { stamp } from '../store';
import { POINTER } from '../ui/cursors';
import { Hint, IconButton } from '../ui/button';
import { ColorValue, type ColorPreset } from '../ui/color';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { PARAM_LOOK } from '../ui/param-look';
import { NumberField, Slider } from '../ui/scrub';
import { Picker } from '../ui/select';
import { Switch } from '../ui/switch';
import { colorOf, tokenTitle } from './choices';
import { choicesOpened } from './preview-stage';
import { seek } from './feedback';
import { scoped } from '../scope';
import { holdParam, setHeldParam } from './held-param';
import {
  draft,
  draftName,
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

export function TsxKeyButton(props: { x: Param | undefined; id: string }) {
  const x = () => props.x;
  return (
    <If when={x()?.keyable ? x() : null}>
      {(item) => (
        <IconButton
          size="sm"
          testID={props.id}
          icon={stopHere(params()!, item()) ? 'diamond-filled' : 'diamond-plus'}
          label={stopHere(params()!, item()) ? tr('preview.params_key_remove') : tr('preview.params_key_add')}
          tone={PARAM_LOOK[lookOf(params()!, item().name)].ink}
          onPress={() => void toggleKey(params()!, item())}
        />
      )}
    </If>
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
export function stepOf(x: Pick<Param, 'step' | 'min' | 'max'>) {
  if (x.step) return x.step;
  const span = x.min !== undefined && x.max !== undefined ? x.max - x.min : undefined;
  return span !== undefined ? (span <= 2 ? 0.01 : span <= 20 ? 0.1 : 1) : 0.1;
}

/** The curves into a keyframe offered by name; one set otherwise (by the agent) reads as 自定义. */
export const EASES: { value: 'smooth' | 'emphasized' | 'in' | 'linear' | 'spring'; ease: string | number[] }[] = [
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
   * (tune), nothing written; `set` writes it when it ends. */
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
    const precision = () => numberPrecision(x().prop, step());
    // each prop read where it is used, so the value follows the playhead (a spread is read once)
    return (
      <View class="flex-row items-center justify-end gap-(--space-2)">
        <If when={ranged()}>
          <Slider value={num()} min={min()} max={max()} step={step()} onChange={moving} onEnd={set} size="sm" label={label()} testID={`${id()}-range`} />
        </If>
        <If
          when={automaticAnchor(props.p, x())}
          else={
            <NumberField
              value={num()}
              min={min()}
              max={max()}
              step={precision().step}
              decimals={precision().decimals}
              fits={ranged() ? { min: min(), max: max() } : undefined}
              onChange={moving}
              onEnd={set}
              label={label()}
              testID={`${id()}-field`}
            />
          }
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
        onOpen={() => choicesOpened(x().name)}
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

// The 32-point rows touch so a short list occupies exactly its content height.
const STOP_ROW = 32;
const STOP_WINDOW = 9;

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

/** A single chronological list for both hand-set and baked keyframes. Only
 * the visible cells subscribe to the current keyframe, found once per frame. */
function StopList(props: { p: Params; x: Param; focus: () => void }) {
  let list: ListRef | undefined;
  const stops = () => props.x.stops!;
  const at = computed(() => stopAtPlayhead(stops(), frameOf(momentOf(props.p), props.p.fps), props.p.fps));
  const current = computed(() => {
    const t = stops()[at()]?.t;
    return t !== undefined && frameOf(t, props.p.fps) === frameOf(momentOf(props.p), props.p.fps) ? t : null;
  });
  return (
    <View>
      <If when={stops().length > STOP_WINDOW}>
        <View class="h-8 flex-row items-center gap-(--space-2) pl-(--space-2)">
          <Text class="min-w-0 flex-1 truncate tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">
            {tr('preview.params_keys', { n: stops().length })}
          </Text>
          <IconButton
            icon="focus"
            size="sm"
            label={tr('preview.params_stops_here')}
            onPress={() => list?.scrollToIndex({ index: at(), viewPosition: 0.5, animated: true })}
            testID={'param-stops-here-' + props.x.name}
          />
        </View>
      </If>
      <List
        ref={(r: ListRef) => (list = r)}
        each={stops()}
        keyExtractor={(s: Stop) => String(frameOf(s.t, props.p.fps))}
        estimatedItemSize={STOP_ROW}
        initialScrollIndex={stops().length > STOP_WINDOW ? at() : 0}
        style={{ height: Math.min(stops().length, STOP_WINDOW) * STOP_ROW }}
        testID={'param-stops-' + props.x.name}
      >
        {(s: () => Stop) => {
          const here = () => current() === s().t;
          const value = () => short(s().v) + (props.x.unit ?? '');
          return (
            <Press
              onPress={() => {
                props.focus();
                seek(props.p.start + s().t);
              }}
              class={
                'h-8 flex-row items-center gap-(--space-1) rounded-(--radius-sm) px-(--space-1) ' +
                (here() ? 'bg-surface-container-low/60' : PARAM_LOOK[lookOf(props.p, props.x.name)].hover)
              }
              style={{ cursor: POINTER }}
              accessibilityLabel={props.x.label + ' · ' + stamp(s().t) + ' · ' + value()}
              testID={'param-stop-' + props.x.name + '-' + frameOf(s().t, props.p.fps)}
            >
              <Icon name={here() ? 'diamond-filled' : 'diamond'} size={14} tone={ink(props.p, props.x.name)} />
              <Text class="tabular-nums text-(length:--type-label-medium) text-foreground">{stamp(s().t)}</Text>
              <Text class="min-w-0 flex-1 truncate text-right tabular-nums text-(length:--type-label-medium) font-medium text-foreground">{value()}</Text>
            </Press>
          );
        }}
      </List>
    </View>
  );
}

/** The rows whose keyframes are unfolded: a value written draws its row anew, and the list stays open. */
const stopsOpen = scoped<ReadonlySet<string>>(new Set());

// One row for element values and TSX nodes. Measure the full inner width,
// never the label's remaining width, so a layout change cannot undo itself.
export function PropertyRow(props: {
  p?: Params;
  x?: Param;
  label: string;
  /** The value's name as the source writes it, shown on hover when the label is a word for it (attr-labels.ts). */
  source?: string;
  id: string;
  focusId: string;
  focus: () => void;
  field: PropertyField;
  keyBelow?: boolean;
  children: JSX.Element | JSX.Element[];
}) {
  const stops = () => (props.p?.element ?? '') + ' ' + props.x?.name;
  const width = signal(0);
  const n = () => props.x?.stops?.length ?? 0;
  const open = () => stopsOpen().has(stops()) && n() > 0;
  const focus = () => {
    if (props.x?.keyable) props.focus();
  };
  const look = () => (props.p && props.x?.keyable ? PARAM_LOOK[lookOf(props.p, props.x.name)] : null);
  const selected = () => props.p && params()?.element === props.p.element && filtered() === props.x?.name;
  const inline = () =>
    (props.keyBelow || !open()) &&
    propertyFits(width(), props.label + (props.x?.unit ? ' ' + props.x.unit : ''), props.field, !!props.x?.keyable, n(), props.keyBelow);
  const fixed = () => props.field === 'color' || props.field === 'choice';
  return (
    <View class={TREE_SELECTION + (selected() && look() ? ' ' + look()!.fill : '')} testID={props.id}>
      <View class={TREE_SELECTION + ' px-(--space-2) py-(--space-1) gap-(--space-1) ' + (look()?.hover ?? 'hover:bg-accent')}>
        <View onLayout={(e) => width.set(e.bounds.size.width)} class={inline() ? 'min-h-9 flex-row items-center gap-(--space-2)' : 'gap-(--space-1)'}>
          <View class={(inline() ? 'min-w-0 flex-1 ' : '') + 'flex-row items-center min-h-6 gap-(--space-1)'}>
            <View
              role={props.x?.keyable ? 'button' : undefined}
              focusable={!!props.x?.keyable}
              onPress={focus}
              testID={props.focusId}
              class="flex-1 min-w-0 flex-row items-center gap-(--space-1)"
              tooltip={
                props.x?.description || (props.source && props.source !== props.label) ? (
                  <Hint>{[props.source !== props.label ? props.source : '', props.x?.description ?? ''].filter(Boolean).join(' · ')}</Hint>
                ) : undefined
              }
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
                  const next = new Set(stopsOpen());
                  if (!next.delete(stops())) next.add(stops());
                  stopsOpen.set(next);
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
          <StopList p={props.p!} x={props.x!} focus={focus} />
        </If>
      </View>
    </View>
  );
}
