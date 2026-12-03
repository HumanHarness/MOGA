// Tuning what an agent set, value by value, with one set of controls for every kind of value: a number on a line-handle
// slider and a field, a place or a time in a field dragged sideways (x and y side by side), a text or a token in a text
// field, yes or no on a switch; each keyframe and preset used is a group of its own. Under an element waiting for a
// decision it tunes the change before it is kept; under an element of the history it goes on changing it (edit), each
// detail can go back to what it was before the change, and confirming appends a step of the person's own.
import { computed, signal, Text, View } from 'nsh';
import { Picker } from '../ui/select';
import {
  attrOf,
  choicesOf,
  choosable,
  colorName,
  colorOf,
  colorPresets,
  fontItems,
  isColor,
  isNumberToken,
  isToken,
  numberTokens,
  paramsOf,
  schemaOf,
  type ParamSpec,
  tokenNumber,
  tokenTitle,
  word,
} from './choices';
import { NewToken, openTokens, type TokenKind } from './tokens';
import { ColorValue } from '../ui/color';
import { Combo } from '../ui/combo';
import { NumberField, Slider, TextValue } from '../ui/scrub';
import { CurveEditor, type Bezier } from '../ui/curve';
import { Switch } from '../ui/switch';
import { Button, IconButton } from '../ui/button';
import { op, type Unit } from '../api';
import { refresh } from '../store';
import { loadChanges, loadPending, pending, tuning } from './review';
import { loadVersions } from '../store';
import { t as tr } from 'nsh/i18n';
import { here } from '../scope';

/** "/scenes/intro/layers/headline/props/y" → "intro › headline › props.y" */
export function fieldName(path: string) {
  const parts = path.split('/').filter((x) => x && x !== 'scenes' && x !== 'layers' && x !== 'assets');
  const i = parts.findIndex((x) => ['props', 'anim', 'meta', 'motion', 'preview'].includes(x));
  return i < 0 ? parts.join(' › ') : [...parts.slice(0, i), parts.slice(i).join('.')].join(' › ');
}

/** A value the change set, as a path to it, with what it was before and what the agent set. kind says how it is set:
 * a number on a slider and a field; a place or a time (x, y, at, dur) in a field only, a slider says nothing about
 * where; a text or a token in a text field; a switch for yes and no. */
type Kind = 'number' | 'place' | 'time' | 'text' | 'bool' | 'choice' | 'color' | 'font';
type Knob = { path: string; key: string; kind: Kind; before?: unknown; after: unknown };
/** Several values that belong together: the element's props, a keyframe, a motion preset used, a camera. */
type Group = { path: string; title?: string; knobs: Knob[]; param?: string };
const PLACE = new Set(['x', 'y', 'cx', 'cy', 'left', 'top', 'right', 'bottom', 'x1', 'y1', 'x2', 'y2', 'by']);
const TIME = new Set(['at', 'dur', 'start', 'end', 'delay', 'stagger']);
// what names a keyframe or a preset, never a value to tune
/** The token menu's first item: the value kept as a new token. */
const NEW = '+new';
const NAMES = new Set(['id', 'prop', 'use', 'type', 'tag']);
/** Every value a change set inside its fields, down to the leaves (a field can be a whole props object, a camera, the
 * keyframes): what changed, and inside a keyframe or a preset used every value of it, so one is tuned whole. */
function knobsOf(u: Unit): Knob[] {
  const out: Knob[] = [];
  const walk = (path: string, key: string, before: unknown, after: unknown, whole: boolean) => {
    if (NAMES.has(key)) return;
    if (Array.isArray(after)) {
      after.forEach((v, i) => {
        const id = v && typeof v === 'object' && typeof (v as { id?: unknown }).id === 'string' ? (v as { id: string }).id : String(i);
        const was = Array.isArray(before) ? (before.find((x) => x?.id === id) ?? before[i]) : undefined;
        walk(`${path}/${id}`, id, was, v, key === 'anim' || key === 'motion' ? true : whole);
      });
      return;
    }
    if (after && typeof after === 'object') {
      for (const [k, v] of Object.entries(after)) walk(`${path}/${k}`, k, (before as Record<string, unknown> | undefined)?.[k], v, whole);
      return;
    }
    if (!whole && JSON.stringify(before) === JSON.stringify(after)) return;
    const kind: Kind | null =
      typeof after === 'number' && Number.isFinite(after)
        ? TIME.has(key)
          ? 'time'
          : PLACE.has(key)
            ? 'place'
            : 'number'
        : typeof after === 'string'
          ? key === 'font'
            ? 'font'
            : isColor(key, after)
              ? 'color'
              : choosable(path, key, after)
                ? 'choice'
                : 'text'
          : typeof after === 'boolean'
            ? 'bool'
            : null;
    if (kind) out.push({ path, key, kind, after, ...(before !== undefined ? { before } : {}) });
  };
  for (const f of u.fields) if (f.path !== '/') walk(f.path, f.path.split('/').at(-1)!, f.before, f.after, false);
  return out;
}
/** The knobs by what they belong to, in order: a keyframe or a preset used is a group with its own title. */
function groupsOf(u: Unit, knobs: Knob[]): Group[] {
  const groups: Group[] = [];
  for (const k of knobs) {
    const m = k.path.match(/^(.*\/(anim|motion)\/[^/]+)\//);
    const at = m ? m[1]! : k.path.slice(0, k.path.lastIndexOf('/'));
    let g = groups.find((x) => x.path === at);
    if (!g) {
      const field = u.fields.find((f) => at === f.path || at.startsWith(f.path + '/'));
      const item = m && field ? (valueIn(field.after, at.slice(field.path.length)) as { prop?: string; use?: string } | undefined) : undefined;
      const n = m ? Number(at.split('/').at(-1)) + 1 : 0;
      const title = m
        ? m[2] === 'anim'
          ? tr('review.tune_keyframe', {
              n: String(Number.isFinite(n) ? n : 1),
              prop: item?.prop
                ? isParam(item.prop)
                  ? tr('review.code_param_named', { name: item.prop.replace(PARAM, '') })
                  : word(`call.prop.${item.prop}`, item.prop)
                : '',
            })
          : tr('review.tune_motion', { n: String(Number.isFinite(n) ? n : 1), use: item?.use ?? '' })
        : at.endsWith('/props')
          ? undefined
          : short(at);
      g = { path: at, title, knobs: [], ...(item?.prop && isParam(item.prop) ? { param: item.prop.replace(PARAM, '') } : {}) };
      groups.push(g);
    }
    g.knobs.push(k);
  }
  return groups;
}
/** A value under a field's own value, by the rest of its path. */
function valueIn(v: unknown, rest: string): unknown {
  let at: unknown = v;
  for (const seg of rest.split('/').filter(Boolean)) {
    if (Array.isArray(at)) at = at.find((x) => x?.id === seg) ?? at[Number(seg)];
    else at = (at as Record<string, unknown> | undefined)?.[seg];
  }
  return at;
}
/** A slider's reach around the agent's value: as far again as the change went, and never less than the value's own size. */
function reach(after: number, before?: number) {
  const lo = Math.min(after, before ?? after);
  const hi = Math.max(after, before ?? after);
  if (lo >= 0 && hi <= 1 && hi > 0.05) return { min: 0, max: 1, step: 0.01 };
  // a small value (a letter spacing in em) reaches a little, a big one (a size in px) at least 10
  const small = [after, before].some((x) => x !== undefined && x !== 0 && Math.abs(x) < 1);
  const span = Math.max(hi - lo, Math.abs(after) * 0.5, small ? 0.1 : 10);
  const whole = Number.isInteger(after) && (before === undefined || Number.isInteger(before));
  const step = whole ? 1 : 10 ** Math.floor(Math.log10(span / 50));
  const min = lo - span < 0 && lo >= 0 ? 0 : lo - span;
  const round = (v: number) => Math.round(v / step) * step;
  return { min: round(min), max: round(hi + span), step };
}
/** A field's step from the value it holds: whole numbers by one, others by a tenth or a hundredth. */
const stepOf = (k: Knob) => {
  const vals = [k.after, k.before].filter((x): x is number => typeof x === 'number');
  if (k.kind === 'time') return vals.every((x) => Number.isInteger(x * 10)) ? 0.1 : 0.01;
  return vals.every(Number.isInteger) ? 1 : vals.every((x) => Number.isInteger(x * 10)) ? 0.1 : 0.01;
};
const short = (path: string) =>
  fieldName(path)
    .split(' › ')
    .at(-1)!
    .replace(/^props\./, '')
    .replace(/^(anim|motion)\.\d+\./, '')
    .replace(/^param:/, '');
/** A code layer's own value ("param:<name>"): named as its page names it (MOGA_CODE.params.<name>). */
const PARAM = /^param:/;
const isParam = (key: string) => PARAM.test(key);
const shown = (v: unknown, step = 0.01) =>
  typeof v === 'number' ? (step >= 1 ? String(Math.round(v)) : v.toFixed(2).replace(/\.?0+$/, '')) : v === undefined ? '' : String(v);
const KEY_WORDS: Record<string, 'review.tune_at' | 'review.tune_dur' | 'review.tune_from' | 'review.tune_to'> = {
  at: 'review.tune_at',
  dur: 'review.tune_dur',
  from: 'review.tune_from',
  to: 'review.tune_to',
};
/** What a value is called in its row: a keyframe's own words for when and how far, else the prop's name. */
const nameOf = (k: Knob, schema?: Record<string, { description?: string }> | null) => {
  if (KEY_WORDS[k.key] && /\/(anim|motion)\//.test(k.path)) return tr(KEY_WORDS[k.key]!);
  const attr = attrOf(k.path, k.key);
  if (attr) return schema?.[attr]?.description?.split(/[,(—]/)[0]!.trim() || attr;
  // a code layer's value by the name its page reads it by
  if (isParam(k.key)) return k.key.replace(PARAM, '');
  // the Studio's word for a prop (fontSize → 字号), its name in the file when it has none
  return word(`call.prop.${k.key}`, short(k.path));
};

/**
 * Under the element looked at, while it waits: every value the agent set, to tune it a little before keeping it (a
 * position a little off, a size a little small, a keyframe a little late). Each kind of value has its control: a number
 * a line-handle slider and a field, a place or a time a field dragged sideways (x and y side by side), a text or a token
 * a text field, yes or no a switch; each keyframe and preset used is a group of its own. The after side of the compare
 * follows; keeping the element keeps these values, and the agent hears what it set and what the person set instead.
 */
/** Whether an element has values to tune here (Tune shows something for it). */
export const tunes = (u: Unit, edit = false) => !!knobsOf(u).length && !!u.composition && u.file.startsWith('compositions/') && (edit || pending(u));
/** `shape`: its corners, when it opens under a row it continues (as a split button's halves meet: small where they join). */
export function Tune(props: { u: Unit; edit?: { from: string; to: string; onDone: () => void }; shape?: string }) {
  const knobs = knobsOf(props.u);
  const groups = groupsOf(props.u, knobs);
  // each value its own memo: dragging one repaints its row only, not every row reading the tuned values
  const memos = new Map(
    knobs.map((k) => [
      k.path,
      computed(() => {
        const t = tuning();
        return t?.unit === props.u.id && k.path in t.values ? t.values[k.path] : k.after;
      }),
    ]),
  );
  const value = (k: Knob) => memos.get(k.path)!();
  // a component's props: their names and enums from its schema
  const schema = () => (props.u.composition && props.u.layer && knobs.some((k) => attrOf(k.path, k.key)) ? schemaOf(props.u.composition, props.u.layer) : null);
  // a code layer's values: as its params declare them (a name a person reads, a unit, a range, a few to pick from)
  const paramName = (k: Knob) => (isParam(k.key) ? k.key.replace(PARAM, '') : groups.find((g) => g.knobs.includes(k) && /\/(from|to)$/.test(k.path))?.param);
  const specs = () => (props.u.composition && props.u.layer && knobs.some(paramName) ? paramsOf(props.u.composition, props.u.layer) : null);
  const specOf = (k: Knob): ParamSpec | undefined => {
    const n = paramName(k);
    return n ? specs()?.[n] : undefined;
  };
  const labelOf = (s: ParamSpec | undefined) => (s?.label ? (s.unit ? `${s.label} (${s.unit})` : s.label) : undefined);
  const nm = (k: Knob) => (isParam(k.key) ? labelOf(specOf(k)) : undefined) ?? nameOf(k, schema());
  const titleOf = (g: Group) => {
    const l = g.param ? labelOf(specs()?.[g.param]) : undefined;
    return l ? g.title!.replace(tr('review.code_param_named', { name: g.param! }), tr('review.code_param_named', { name: l })) : g.title;
  };
  const tuned = (k: Knob) => value(k) !== k.after;
  const set = (k: Knob, v: unknown) => {
    const values = { ...(tuning()?.unit === props.u.id ? tuning()!.values : {}) };
    if (v === k.after) delete values[k.path];
    else values[k.path] = v;
    tuning.set(Object.keys(values).length ? { unit: props.u.id, values } : null);
  };
  // what was there before the change, for a detail of it to go back to (a value the change added has none)
  const undoable = (ks: Knob[]) => !!props.edit && ks.every((k) => k.before !== undefined) && ks.some((k) => value(k) !== k.before);
  const reset = (ks: Knob[]) => (
    <View class="flex-row items-center">
      <If when={undoable(ks)}>
        <IconButton
          icon="undo-2"
          label={tr('review.edit_undo_detail')}
          size="sm"
          onPress={() => ks.forEach((k) => set(k, k.before))}
          testID={`tune-undo-${ks[0]!.path}`}
        />
      </If>
      <View class="h-8 w-8">
        <If when={ks.some(tuned)}>
          <IconButton
            icon="rotate-ccw-clock"
            label={props.edit ? tr('review.edit_reset') : tr('review.tune_reset')}
            size="sm"
            onPress={() => ks.forEach((k) => set(k, k.after))}
            testID={`tune-reset-${ks[0]!.path}`}
          />
        </If>
      </View>
    </View>
  );
  // a value kept as a new token of the project's: the form under its row, the value following the token once made
  const saving = signal<string | null>(null);
  const saveForm = (k: Knob, kind: TokenKind, start: () => unknown) => (
    <If when={saving() === k.path}>
      <NewToken
        kind={kind}
        value={start()}
        onDone={(ref) => {
          saving.set(null);
          if (ref) set(k, ref);
        }}
        testID={`tune-new-token-${k.path}`}
      />
    </If>
  );
  // the project's own token set, opened in a tab on its colours
  const manage = () => openTokens('color');
  // a value as its row reads it: a choice by its name, a number to its step
  const say = (k: Knob, v: unknown) =>
    k.kind === 'color'
      ? colorName(String(v))
      : k.kind === 'font'
        ? (fontItems(String(v)).find((i) => i.value === v)?.title ?? String(v))
        : isNumberToken(v)
          ? tokenTitle(String(v))
          : k.kind === 'choice'
            ? (choicesOf(k.path, k.key, v, schema())?.find((i) => i.value === v)?.title ?? String(v))
            : shown(v, stepOf(k));
  const label = (text: string, ks: Knob[]) => (
    <View class="w-20 min-w-0">
      <Text class="truncate text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-foreground">{text}</Text>
      {/* a value of the code layer's own, not one of MOGA's props: said so under its name */}
      <If when={isParam(ks[0]!.key) && !ks.some(tuned)}>
        <Text class="truncate text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground" testID={`tune-param-${ks[0]!.path}`}>
          {tr('review.code_param')}
        </Text>
      </If>
      <If when={ks.some(tuned)}>
        <Text
          class="truncate tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground"
          testID={`tune-value-${ks[0]!.path}`}
        >
          {ks.map((k) => tr('review.tuned_from', { agent: say(k, k.after), mine: say(k, value(k)) })).join(' · ')}
        </Text>
      </If>
    </View>
  );
  const field = (k: Knob, prefix?: string) => {
    const step = stepOf(k);
    return (
      <View class="flex-row items-center gap-(--space-1)">
        {prefix ? <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{prefix}</Text> : null}
        <NumberField
          value={value(k) as number}
          min={k.kind === 'time' ? 0 : -1e6}
          max={1e6}
          step={step}
          px={step >= 1 ? 1 : 4}
          onChange={(v) => set(k, v)}
          label={tr('review.tune_label', { name: prefix ?? nm(k) })}
          changed={tuned(k)}
          testID={`tune-field-${k.path}`}
        />
      </View>
    );
  };
  const row = (g: Group, k: Knob, i: number) => {
    // a keyframe's speed curve (ease: { bezier: [x1, y1, x2, y2] }): its four numbers are one curve, drawn and dragged
    const curve = k.path.match(/^(.*\/ease\/bezier)\/([0-3])$/);
    const four = curve ? [0, 1, 2, 3].map((n) => g.knobs.find((o) => o.path === `${curve[1]}/${n}`)) : [];
    if (curve && four.every((o) => o?.kind === 'number')) {
      if (curve[2] !== '0') return null;
      const ks = four as Knob[];
      return (
        <View class="flex-row items-start gap-(--space-2)">
          {label(tr('review.tune_curve'), [])}
          <View class="min-w-0 flex-1">
            <CurveEditor
              value={ks.map((o) => value(o) as number) as Bezier}
              onChange={(p) => p.forEach((v, n) => set(ks[n]!, v))}
              label={tr('review.tune_label', { name: tr('review.tune_curve') })}
              changed={ks.some(tuned)}
              testID={`tune-curve-${curve[1]}`}
            />
          </View>
          {reset(ks)}
        </View>
      );
    }
    // x and y read as one place: one row, two fields; the second is drawn with the first
    const pair = k.key === 'x' ? g.knobs.find((o) => o.key === 'y' && o.kind === 'place') : undefined;
    if (k.key === 'y' && g.knobs.some((o, j) => j < i && o.key === 'x' && o.kind === 'place')) return null;
    const ks = pair ? [k, pair] : [k];
    // a number, or a size token: a slider and a field, or the token it follows, and either to the other
    const numberRow = () => {
      const num = (v: unknown) => tokenNumber(v, props.u.composition) ?? 0;
      const sp = specOf(k);
      const auto = reach(num(k.after), k.before === undefined ? undefined : num(k.before));
      const r = { min: sp?.min ?? auto.min, max: sp?.max ?? auto.max, step: sp?.step ?? auto.step };
      const name = () => nm(k);
      const free = (
        <View class="flex-row items-center gap-(--space-2)">
          {label(name(), ks)}
          <Slider
            value={num(value(k))}
            min={r.min}
            max={r.max}
            step={r.step}
            onChange={(v) => set(k, v)}
            label={tr('review.tune_label', { name: name() })}
            size="sm"
            testID={`tune-slider-${k.path}`}
          />
          {field(k)}
          <Picker
            icon="swatch-book"
            items={[{ value: NEW, title: tr('tokens.save_as') }, ...numberTokens(k.key)]}
            value={null}
            onChange={(v) => (v === NEW ? saving.set(k.path) : set(k, v))}
            label={tr('tokens.use')}
            align="end"
            testID={`tune-token-${k.path}`}
          />
          {reset(ks)}
        </View>
      );
      return (
        <View class="gap-(--space-2)">
          <If when={isToken(value(k))} else={free}>
            <View class="flex-row items-center gap-(--space-2)">
              {label(name(), ks)}
              <View class="min-w-0 flex-1 flex-row">
                <Picker
                  items={numberTokens(k.key)}
                  value={value(k) as string}
                  onChange={(v) => set(k, v)}
                  label={tr('review.tune_label', { name: name() })}
                  outlined
                  grow
                  testID={`tune-choice-${k.path}`}
                />
              </View>
              <IconButton icon="unlink" label={tr('tokens.detach')} size="sm" onPress={() => set(k, num(value(k)))} testID={`tune-detach-${k.path}`} />
              {reset(ks)}
            </View>
          </If>
          {saveForm(k, 'size', () => num(value(k)))}
        </View>
      );
    };
    if (k.kind === 'number') return numberRow();
    if (k.kind === 'place' || k.kind === 'time')
      return (
        <View class="flex-row items-center gap-(--space-2)">
          {label(pair ? tr('review.tune_place') : nm(k), ks)}
          <View class="flex-1 flex-row flex-wrap items-center justify-end gap-(--space-3)">{pair ? [field(k, 'X'), field(pair, 'Y')] : field(k)}</View>
          {reset(ks)}
        </View>
      );
    if (k.kind === 'bool')
      return (
        <View class="flex-row items-center gap-(--space-2)">
          {label(nm(k), ks)}
          <View class="flex-1 flex-row justify-end">
            <Switch
              checked={value(k) as boolean}
              onChange={(on) => set(k, on)}
              label={tr('review.tune_label', { name: nm(k) })}
              testID={`tune-switch-${k.path}`}
            />
          </View>
          {reset(ks)}
        </View>
      );
    const text = (
      <View class="flex-row items-center gap-(--space-2)">
        {label(nm(k), ks)}
        <TextValue value={value(k) as string} onChange={(v) => set(k, v)} label={tr('review.tune_label', { name: nm(k) })} testID={`tune-text-${k.path}`} />
        {reset(ks)}
      </View>
    );
    const colorRow =
      k.kind === 'color' ? (
        <View class="flex-row items-center gap-(--space-2)">
          {label(nm(k), ks)}
          <ColorValue
            value={value(k) as string}
            color={colorOf(value(k) as string, props.u.composition)}
            title={colorName(value(k) as string)}
            presets={colorPresets(value(k) as string, props.u.composition)}
            onChange={(v) => set(k, v)}
            label={tr('review.tune_label', { name: nm(k) })}
            onSave={() => saving.set(k.path)}
            onManage={manage}
            words={{ save: tr('tokens.save_as'), manage: tr('tokens.manage') }}
            testID={`tune-color-${k.path}`}
          />
          {reset(ks)}
        </View>
      ) : null;
    if (k.kind === 'color')
      return (
        <View class="gap-(--space-2)">
          {colorRow}
          {saveForm(k, 'color', () => colorOf(value(k) as string, props.u.composition))}
        </View>
      );
    if (k.kind === 'font')
      return (
        <View class="gap-(--space-2)">
          {saveForm(k, 'font', () => {
            const v = String(value(k));
            return isToken(v) ? (fontItems(v).find((i) => i.value === v)?.font ?? 'sans') : v;
          })}
          <View class="flex-row items-center gap-(--space-2)">
            {label(nm(k), ks)}
            <Combo
              size="sm"
              items={fontItems(value(k) as string)}
              value={value(k) as string}
              onChange={(v) => set(k, v)}
              label={tr('review.tune_label', { name: nm(k) })}
              placeholder={tr('review.font_search')}
              empty={tr('review.font_none')}
              testID={`tune-font-${k.path}`}
            />
            <IconButton icon="swatch-book" label={tr('tokens.save_as')} size="sm" onPress={() => saving.set(k.path)} testID={`tune-token-${k.path}`} />
            {reset(ks)}
          </View>
        </View>
      );
    const options = specOf(k)?.options;
    if (options?.length)
      return (
        <View class="flex-row items-center gap-(--space-2)">
          {label(nm(k), ks)}
          <View class="min-w-0 flex-1 flex-row">
            <Picker
              items={options.map((o) => ({ value: o, title: o }))}
              value={value(k) as string}
              onChange={(v) => set(k, v)}
              label={tr('review.tune_label', { name: nm(k) })}
              outlined
              grow
              testID={`tune-choice-${k.path}`}
            />
          </View>
          {reset(ks)}
        </View>
      );
    if (k.kind !== 'choice') return text;
    // a size or number token the agent set: the same row as a number, the token kept or let go
    if (isNumberToken(k.after)) return numberRow();
    // one of a few: a menu of them by name (a colour token with its swatch), never the token as written
    const items = () => choicesOf(k.path, k.key, value(k), schema());
    return (
      <If when={items()} else={text}>
        <View class="flex-row items-center gap-(--space-2)">
          {label(nm(k), ks)}
          <View class="min-w-0 flex-1 flex-row">
            <Picker
              items={items() ?? []}
              value={value(k) as string}
              onChange={(v) => set(k, v)}
              label={tr('review.tune_label', { name: nm(k) })}
              outlined
              grow
              testID={`tune-choice-${k.path}`}
            />
          </View>
          {reset(ks)}
        </View>
      </If>
    );
  };
  const confirm = async () => {
    const e = props.edit!;
    const t = tuning();
    const values = t && t.unit === props.u.id ? Object.entries(t.values).map(([path, value]) => ({ unit: props.u.id, path, value })) : [];
    if (!values.length) return e.onDone();
    const w = here();
    await op('edit_change', { from: e.from, to: e.to, values });
    await w.run(() => {
      tuning.set(null);
      e.onDone();
      return Promise.all([refresh(), loadVersions(), loadChanges(e.from, e.to), loadPending()]);
    });
  };
  const cancel = () => {
    tuning.set(null);
    props.edit!.onDone();
  };
  return (
    <If when={knobs.length && props.u.composition && props.u.file.startsWith('compositions/') && (props.edit || pending(props.u))}>
      <View
        class={`gap-(--space-3) ${props.shape ?? 'rounded-(--radius)'} bg-surface-container px-(--space-4) py-(--space-3)`}
        testID={`${props.edit ? 'edit' : 'tune'}-${props.u.id}`}
      >
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {props.edit ? tr('review.edit_hint') : tr('review.tune_hint')}
        </Text>
        {groups.map((g) => (
          <View
            class={`gap-(--space-2) ${g.title ? 'rounded-(--radius-sm) bg-surface-container-high px-(--space-3) py-(--space-2)' : ''}`}
            testID={`tune-group-${g.path}`}
          >
            {g.title ? (
              <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">{titleOf(g)}</Text>
            ) : null}
            {g.knobs.map((k, i) => row(g, k, i))}
          </View>
        ))}
        <If when={props.edit}>
          <View class="flex-row justify-end gap-(--space-2)">
            <Button label={tr('common.cancel')} variant="text" size="sm" onPress={cancel} testID={`edit-cancel-${props.u.id}`} />
            <Button
              label={tr('review.edit_confirm')}
              icon="check"
              variant="filled"
              size="sm"
              onPress={() => void confirm()}
              testID={`edit-confirm-${props.u.id}`}
            />
          </View>
        </If>
      </View>
    </If>
  );
}
