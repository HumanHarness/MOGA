import { t as tr } from 'nsh/i18n';
import { CONFIG_SPACE, configSpaceOf, interpretation } from '../../core/colour-interpretations.ts';
import { Picker } from '../ui/select';
import { choices } from '../../core/tsx-inputs.ts';
import { Text, View, signal, untracked } from 'nsh';
import { colorOf, tokenTitle } from './choices';
import { choicesOpened } from './preview-stage';
import type { propertyControl } from './tsx-keys';
import { setParam, filtered, focusParam, params, shown, type Param } from './params';
import { tsxState } from './tsx-open';
import { findLayer } from './tsx-pick';
import { inputSpaces, mediaColour, targetSpaces } from './media-colour';
const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
import { keyAt, sourceOf, valueAt, valueOf, type Value } from '../../core/tsx-values.ts';
import { holdTsx, setTsx, tsxDraft, type TsxValueAt } from './held-tsx';
import { holdParam, setHeldParam } from './held-param';
import { Chip } from '../ui/chip';
import { op } from '../api';
import { here } from '../scope';
import { playhead, refresh, tell, timelineComposition } from '../store';
import { MAX_SPEED } from '../../core/tsx-speed.ts';
import { Switch } from '../ui/switch';
import { NumberField, Slider } from '../ui/scrub';
import { TextField } from '../ui/field';
import { ColorValue } from '../ui/color';
import { ReferenceField } from './tsx-reference';
import { attributeOffset } from '../../core/tool-bindings.ts';
import { numberPrecision } from '../../core/number-precision.ts';
import { errorWords } from './error-words';
/** A number's held value: written as the number, or as a keyframe at the playhead when it has keyframes. */
export function numberAt(at: Pick<TsxValueAt, 'layer' | 'node' | 'attr'>, v: Value, offset: number): TsxValueAt {
  const keys = v.kind === 'keys' ? v.stops : null;
  return {
    ...at,
    read: (src) => {
      const now = src === undefined ? undefined : valueOf(src);
      return now?.kind === 'number' ? now.n : now?.kind === 'keys' && now.numeric ? valueAt(now.stops, untracked(playhead) - offset) : undefined;
    },
    source: (n) =>
      sourceOf(keys ? { kind: 'keys', stops: keyAt(keys, untracked(playhead) - offset, n as number), numeric: true } : { kind: 'number', n: n as number }),
  };
}
const colorAt = (at: Pick<TsxValueAt, 'layer' | 'node' | 'attr'>): TsxValueAt => ({
  ...at,
  read: (src) => {
    const now = src === undefined ? undefined : valueOf(src);
    return now?.kind === 'color' ? now.color : undefined;
  },
  source: (c) => sourceOf({ kind: 'color', color: c as string }),
});

function logTitle(node: string, value: string) {
  if (value === 'inherit') {
    const src = findLayer(tsxState().tree, node)?.attrs.src;
    const file = src && valueOf(src);
    const preset = file && file.kind === 'text' ? mediaColour(file.text) : undefined;
    return tr('attr.log_inherit') + (preset ? ' · ' + preset.name : '');
  }
  const space = configSpaceOf(value);
  if (space !== undefined) return `${space} · ${tr('library.log_config')}`;
  const preset = interpretation(value);
  return preset ? preset.maker + ' · ' + preset.name : value;
}

/** A colour space transform's end: the working space, a camera's Log codes, or a space of the project's configuration. */
function spaceTitle(value: string) {
  if (value === 'working') return tr('attr.cst_working');
  if (value.startsWith('ocio:')) return value.slice(5);
  const preset = interpretation(value);
  return preset ? preset.maker + ' · ' + preset.name : value;
}
const SPACE_ATTRS = ['logPreset', 'cstSource', 'cstTarget'];
// a space of the project's configuration (`ocio:<name>`) is listed beside the built-in ones while a layer names it
const withCurrent = (list: string[], now: string) => (now && !list.includes(now) ? [...list, now] : list);
/** A layer's logPreset choices: inherit and the built-in interpretations, then the project's colour configuration's
 * spaces, and what it names now if none of them is it (a space the config no longer has). */
const logChoices = (now: string) => withCurrent([...choices.logPreset!, ...inputSpaces().map((n) => CONFIG_SPACE + n)], now);
/** A colour space transform's ends, the built-in ones then the configuration's: a source is read in (an input
 * space), a target converted into and back (a space usable both ways). */
const cstChoices = (name: string, now: string) =>
  withCurrent([...choices[name]!, ...(name === 'cstTarget' ? targetSpaces() : inputSpaces()).map((n) => CONFIG_SPACE + n)], now);

export function Field(props: {
  engineValue: (name: string) => unknown;
  param?: Param;
  control: () => ReturnType<typeof propertyControl>;
  v: Value;
  at: Pick<TsxValueAt, 'layer' | 'node' | 'attr'>;
  id: string;
  source: (src: string) => void;
}) {
  const v = props.v;
  const name = props.at.attr;
  if (props.control().speed && v.kind === 'number') return <SpeedField at={props.at} v={v} id={props.id} />;
  if (v.kind === 'number' || (v.kind === 'keys' && v.numeric)) {
    const tree = untracked(tsxState).tree;
    const offset = props.param?.node?.offset ?? (tree ? attributeOffset(tree, props.at.node) : 0);
    const focus = () => {
      if (props.param && filtered() !== props.param.name) focusParam(props.param.name);
    };
    const local = () => playhead() - offset;
    const held = numberAt(props.at, v, offset);
    const keys = v.kind === 'keys' ? v.stops : null;
    const precision = () => numberPrecision(name, props.control().declared?.step ?? props.control().slider?.step);
    const sampled = () => (props.param && params() ? Number(shown(params()!, props.param)) : null);
    const now = () => (tsxDraft(props.at) as number | undefined) ?? sampled() ?? (keys ? valueAt(keys, local()) : (v as { n: number }).n);
    return (
      <>
        <If when={props.control().slider}>
          {(range) => (
            <View class="flex-1">
              <Slider
                label={name}
                size="sm"
                value={now()}
                min={range().min}
                max={range().max}
                step={range().step}
                onChange={(n) => {
                  focus();
                  holdTsx(held, n);
                }}
                onEnd={(n) => void setTsx(held, n)}
                testID={props.id + '-slider'}
              />
            </View>
          )}
        </If>
        <NumberField
          value={now()}
          min={props.control().declared?.min ?? -1e6}
          max={props.control().declared?.max ?? 1e6}
          step={precision().step}
          decimals={precision().decimals}
          fits={props.control().slider ?? undefined}
          onChange={(n) => {
            focus();
            holdTsx(held, n);
          }}
          onEnd={(n) => void setTsx(held, n)}
          label={name}
          testID={`${props.id}-field`}
        />
      </>
    );
  }
  const keyed = v.kind === 'keys' && props.param;
  const read = () => shown(params()!, props.param!);
  const write = (c: string | boolean) => void setParam(params()!, props.param!, c);
  if (props.param?.type === 'color' || (!props.param && v.kind === 'color')) {
    const held = colorAt(props.at);
    const now = () => (tsxDraft(props.at) as string | undefined) ?? (v.kind === 'color' ? v.color : v.kind === 'text' ? v.text : String(read()));
    return (
      <ColorValue
        value={now()}
        color={colorOf(now(), timelineComposition())}
        title={/^\{[^{}]+\}$/.test(now()) ? tokenTitle(now()) : now()}
        presets={[]}
        onMove={(c) => {
          if (keyed) holdParam(params()!, props.param!, c);
          else holdTsx(held, c);
        }}
        onChange={(c) => (keyed ? void setHeldParam(params()!, props.param!, c) : void setTsx(held, c))}
        label={name}
        testID={`${props.id}-color`}
      />
    );
  }
  if (v.kind === 'switch' || (keyed && keyed.type === 'boolean'))
    return (
      <Switch
        checked={v.kind === 'switch' ? v.on : !!read()}
        onChange={(on) => (keyed ? write(on) : props.source(sourceOf({ kind: 'switch', on })))}
        label={name}
        testID={`${props.id}-switch`}
      />
    );
  // a choice the value's own table lists (a sound effect's: an Eq's shape), else the format's for its name
  const listed = props.param?.type === 'choice' ? props.param.options : undefined;
  if ((props.param?.type === 'choice' || (SPACE_ATTRS.includes(name) && v.kind === 'text')) && (listed || choices[name]))
    return (
      <Picker
        label={name}
        size="sm"
        testID={props.id + '-choice'}
        wide={name === 'cstSource' || name === 'cstTarget'}
        items={(name === 'logPreset'
          ? logChoices
          : name === 'cstSource' || name === 'cstTarget'
            ? (now: string) => cstChoices(name, now)
            : (now: string) => withCurrent(listed ?? choices[name]!, now))(!props.param && v.kind === 'text' ? v.text : String(read())).map((value) => ({
          title: name === 'logPreset' ? logTitle(props.at.node, value) : SPACE_ATTRS.includes(name) ? spaceTitle(value) : value,
          // the button names the curve and gamut alone, the menu its maker too
          short: name === 'cstSource' || name === 'cstTarget' ? (interpretation(value)?.name ?? undefined) : undefined,
          value,
        }))}
        value={!props.param && v.kind === 'text' ? v.text : String(read())}
        onChange={(t) => (keyed ? write(t) : props.source(sourceOf({ kind: 'text', text: t })))}
        onOpen={() => choicesOpened(name)}
      />
    );
  if (v.kind === 'ref') return <ReferenceField at={props.at} id={props.id} v={v} source={props.source} />;
  // text, and anything that is no kind of its own (an expression, keyframes of text): edited as written, with what the
  // engine works it out to at the playhead beside it
  const worked = () => {
    const e = v.kind === 'text' ? null : props.engineValue(name);
    return e === null || e === undefined ? '' : `= ${typeof e === 'number' ? +e.toFixed(2) : String(e)}`;
  };
  return (
    <>
      <View class="min-w-0 flex-1">
        <Typed
          initial={keyed ? String(read()) : v.kind === 'text' ? v.text : v.kind === 'color' ? v.color : sourceOf(v)}
          name={name}
          id={props.id}
          done={(t) => (keyed ? write(t) : props.source(v.kind === 'text' || v.kind === 'color' ? sourceOf({ kind: 'text', text: t }) : t))}
        />
      </View>
      <If when={worked()}>
        <Text class={`${SMALL} tabular-nums text-muted-foreground`} testID={`${props.id}-now`}>
          {worked()}
        </Text>
      </If>
    </>
  );
}

/** The speeds a clip is most often set to, as an editor's speed menu offers them. */
const SPEEDS = [0.5, 1, 2, 3, 4, 5];

/** A clip's constant speed (docs/decisions/media.md#speed): typed or dragged, or one of the usual steps, written by
 * set_speed, which keeps the stretch of its file it shows, so the clip ends sooner or later. While it is dragged the
 * stage plays the held speed; a speed with keyframes is a number field like any other (Field). */
function SpeedField(props: { at: Pick<TsxValueAt, 'layer' | 'node' | 'attr'>; v: { kind: 'number'; n: number }; id: string }) {
  const now = () => (tsxDraft(props.at) as number | undefined) ?? props.v.n;
  const held: TsxValueAt = {
    ...numberAt(props.at, props.v, 0),
    write: async (value) => {
      const composition = untracked(timelineComposition);
      if (!composition) return false;
      const w = here();
      try {
        await op('set_speed', { composition, element: props.at.node, speed: Number(value) }, w);
        await w.run(refresh);
        return true;
      } catch (e) {
        w.run(() => tell(errorWords(e)));
        return false;
      }
    },
  };
  const set = (speed: number) => void setTsx(held, speed);
  return (
    <View class="min-w-0 flex-1 gap-(--space-1)">
      <NumberField
        value={now()}
        min={0}
        max={MAX_SPEED}
        step={0.05}
        decimals={numberPrecision('speed', 0.05).decimals}
        onChange={(n) => holdTsx(held, n)}
        onEnd={set}
        label={props.at.attr}
        testID={`${props.id}-field`}
      />
      {/* two even rows of three, so the steps line up whatever the column's width */}
      <Each of={[SPEEDS.slice(0, 3), SPEEDS.slice(3)]} key={(row: number[]) => row.join()}>
        {(row: () => number[]) => (
          <View class="flex-row gap-(--space-1)">
            <Each of={row()} key={(x: number) => String(x)}>
              {(x: () => number) => (
                <View class="flex-1">
                  <Chip size="sm" label={`${x()}×`} selected={now() === x()} onPress={() => set(x())} testID={`${props.id}-speed-${x()}`} />
                </View>
              )}
            </Each>
          </View>
        )}
      </Each>
    </View>
  );
}

/** A field typed in: written as it is left or submitted, when it changed. */
function Typed(props: { initial: string; name: string; id: string; done: (t: string) => void }) {
  // what is typed, until it is written; null shows the value as it is in the file
  const draft = signal<string | null>(null);
  const end = () => {
    const t = draft();
    if (t !== null && t !== props.initial) props.done(t);
    draft.set(null);
  };
  return (
    <TextField value={draft() ?? props.initial} onChange={(t) => draft.set(t)} onSubmit={end} onBlur={end} label={props.name} testID={`${props.id}-text`} />
  );
}
