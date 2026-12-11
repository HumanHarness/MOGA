// A layer opened on the timeline panel (its chevron, or its keyframe chip) shows a keyframe row under it for each value it
// can animate (the chip: only those with keyframes). A row's header names the value and has ‹ (the playhead to its
// keyframe before), its value at the playhead as a number field (held-key.ts), the keyframe toggle (filled when a keyframe sits at the playhead: a press takes it out, hollow: a
// press puts one in with the value there) and › (the next); its lane draws the value's keyframes as diamonds on the
// composition's clock, a faint line between two. The values come from element_params, read again with the rows.
// Design: docs/decisions/timeline.md#keyframe-rows.
import { Text, untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { ElementParams } from '../../core/params.ts';
import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { rpc } from '../api';
import { here } from '../scope';
import { keyParams, loadKeys, opened, type Opened } from './timeline-rows';
import { composition, playhead, refresh, tell } from '../store';
import { Button as Press } from 'nsh/base';
import { Hint, IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { MiddleText } from '../ui/middle-text';
import { NumberField } from '../ui/scrub';
import { keyAdapter, keyDraft, keyHeld, valueAt } from './held-key';
import { stepOf } from './param-rows';

export type KeyParam = ElementParams['params'][number];

/** A diamond's size, and how far a key row's header is indented under its layer's (px). */
const DIAMOND = 12;
const INDENT = 28;

/** Opens a layer (or, open the same way already, closes it). */
export function toggleOpen(id: string, how: Opened, w = here()) {
  const now = { ...opened() };
  if (now[id] === how) delete now[id];
  else now[id] = how;
  opened.set(now);
  if (now[id]) void loadKeys(composition() ?? '', [id], w);
}

/** The values a layer shows rows for, opened as it is: those it can animate, or those with keyframes. */
export function keyRowsOf(r: TimelineRow): KeyParam[] {
  const how = opened()[r.id];
  const p = keyParams()[r.id];
  if (!how || !p) return [];
  return p.params.filter((x) => x.keyable && (how === 'all' || x.stops?.length));
}

/** The keyframe chip's words: how many values have keyframes, and how many keyframes. */
export const chipLabel = (k: { values: number; frames: number }) => tr('timeline.keys_chip', { values: k.values, frames: k.frames });

/** The frame a time is on. */
const frameOf = (t: number, fps: number) => Math.round(t * fps);

export function KeyHeader(props: { row: TimelineRow; param: KeyParam }) {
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
    void rpc(
      'set_param',
      { composition: composition(), element: props.row.id, name: props.param.name, t, ...(at ? { remove: true } : { split: true }) },
      w,
    ).then(
      () => w.run(refresh),
      (e: unknown) => w.run(() => tell(String((e as Error)?.message ?? e))),
    );
  };
  const id = `${props.row.id}-${props.param.name}`;
  return (
    <View class="flex-row items-center gap-(--space-1)" style={{ height: 28, paddingLeft: INDENT }} testID={`timeline-key-head-${id}`}>
      <MiddleText text={props.param.label} class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground" />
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
          icon={here_() ? 'diamond-filled' : 'diamond'}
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

export function KeyLane(props: { row: TimelineRow; param: KeyParam; x: (t: number) => number }) {
  const p = () => keyParams()[props.row.id]!;
  const at = (t: number) => props.x(p().start + t);
  const stops = () => props.param.stops ?? [];
  return (
    <View class="relative" style={{ height: 28 }} testID={`timeline-key-lane-${props.row.id}-${props.param.name}`}>
      {stops()
        .slice(1)
        .map((s, k) => (
          <View class="absolute h-px bg-muted-foreground/30" style={{ top: 14, left: at(stops()[k]!.t), width: Math.max(0, at(s.t) - at(stops()[k]!.t)) }} />
        ))}
      {stops().map((s) => (
        <View
          class="absolute items-center justify-center"
          style={{ left: at(s.t) - DIAMOND / 2, top: (28 - DIAMOND) / 2, width: DIAMOND, height: DIAMOND, pointerEvents: 'none' }}
        >
          <Icon name="diamond-filled" size={12} tone="primary" />
        </View>
      ))}
    </View>
  );
}

/** The keyframe chip on a layer's header: the keyframe icon and how many values have keyframes; its tooltip says both
 * counts. A press opens the layer to those values alone, a second closes them. */
export function KeyChip(props: { row: TimelineRow }) {
  const k = () => props.row.layer?.keys;
  const w = here();
  const on = () => opened()[props.row.id] === 'keyed';
  return (
    <If when={k()}>
      <Press
        onPress={() => toggleOpen(props.row.id, 'keyed', w)}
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
  const a = keyAdapter(composition() ?? '', element, name, () => untracked(playhead));
  const v = () => {
    const d = keyDraft()[`${element}:${name}`];
    const p = keyParams()[element];
    return d !== undefined ? d : p ? valueAt(p, name, playhead()) : undefined;
  };
  const id = `timeline-key-value-${element}-${name}`;
  return (
    <If
      when={props.param.type === 'number'}
      else={<Text class="w-16 truncate text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{String(v() ?? '')}</Text>}
    >
      <NumberField
        value={Number(v()) || 0}
        min={props.param.min ?? -1e6}
        max={props.param.max ?? 1e6}
        step={stepOf(props.param)}
        onChange={(n) => keyHeld().hold(a, n)}
        onEnd={(n) => {
          keyHeld().hold(a, n);
          void keyHeld().commit(a.key);
        }}
        label={props.param.label}
        testID={id}
      />
    </If>
  );
}
