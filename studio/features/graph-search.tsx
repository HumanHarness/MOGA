// The node search over a layer's graph (graph-find.ts says what it lists): a card with a field, the type and
// new/already-there chips, and the rows, at the point it was opened from (a wire let go on the background, a right
// click there) or at the top of the graph (the + button, Shift+A). The arrows move the highlight, Enter chooses it,
// Escape or a press outside closes it. Choosing a new kind writes it (taking the output the wire came from, or the node
// picked) and puts it where the search was opened; an input writes the wire; a node in the graph is picked and shown.
import { cleanup, keymap, Scroll, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { scoped } from '../scope';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { FIND_TYPES, findMatch, findRows, type FindChip, type Found } from './graph-find';
import { newId, STARTS } from './graph-gesture';
import { HEAD_H, layerGraph, placesFor, type Box } from './graph-model';
import type { ViewCtl, XY } from './graph-surface';
import { fitView } from './graph-tools';
import { unplaced } from './held-graph';
import { iconTone, nodeIcon, TYPE_LABEL } from './node-look';
import { editTsx, placeTsx, tsxOpen, tsxState } from './tsx-open';
import { findLayer } from './tsx-pick';
import { pickTsx } from './tsx-picked';

const LABEL = 'text-(length:--type-label-medium) leading-(--type-label-medium-line)';
const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
const CARD_W = 320;
const CARD_H = 380;

/** The search open: in which layer, where it was opened (the content's points; null at the top), the output a wire was
 * let go from, and the boxes picked (what a kind that takes others takes). */
export type FindOpen = { layer: string; at: XY | null; from: string | null; taking: string[] };
export const nodeFind = scoped<FindOpen | null>(null);
const query = scoped('');
const chips = scoped<FindChip[]>([]);
const hi = scoped(0);

/** Escape closes it, wherever the focus is, while it is open. */
let escape: (() => void) | undefined;
export function openFind(o: FindOpen) {
  query.set('');
  chips.set([]);
  hi.set(0);
  nodeFind.set(o);
  escape?.();
  escape = keymap.bind('escape', () => close(), { when: 'always', overFocused: true });
}
function close() {
  escape?.();
  escape = undefined;
  nodeFind.set(null);
}

/** A new node of `tag` written into the layer (taking `inputs`), put at `at` when the search was opened at a point, and
 * picked. Also the + button's write. */
export async function addKind(layer: TsxEl, tag: string, inputs: string[], at: XY | null) {
  const id = newId(
    tag,
    layer.children.map((c) => c.id),
  );
  if (!(await editTsx({ layer: layer.id, edit: { edit: 'add', node: { id, tag, attrs: STARTS[tag] ?? {} }, inputs } }))) return;
  const now = findLayer(tsxOpen()?.tree, layer.id);
  if (at && now) void placeTsx(layer.id, { at: { ...unplaced(now), [id]: { x: at.x, y: at.y - HEAD_H / 2 } } });
  pickTsx({ kind: 'node', layer: layer.id, node: id });
}

async function choose(layer: TsxEl, ctl: ViewCtl, o: FindOpen, f: Found) {
  if (f.kind === 'new' && f.why) return;
  close();
  if (f.kind === 'new') return addKind(layer, f.tag, f.inputs, o.at);
  if (f.kind === 'wire') return void (await editTsx({ layer: layer.id, edit: f.edit }));
  pickTsx({ kind: 'node', layer: layer.id, node: f.node });
  fitView(ctl, layerGraph(layer, placesFor(tsxState().places, layer.id)), [f.node]);
}

/** What each kind is and does in the Studio's language (发光：让画面向外晕开光), shown under its row and searched, so a
 * person who does not know the node's English name still finds it. */
export const KIND_WORDS: Record<string, () => string> = {
  Rect: () => tr('graph.kind_Rect'),
  Ellipse: () => tr('graph.kind_Ellipse'),
  Star: () => tr('graph.kind_Star'),
  Polygon: () => tr('graph.kind_Polygon'),
  Path: () => tr('graph.kind_Path'),
  Text: () => tr('graph.kind_Text'),
  Union: () => tr('graph.kind_Union'),
  Subtract: () => tr('graph.kind_Subtract'),
  Intersect: () => tr('graph.kind_Intersect'),
  Xor: () => tr('graph.kind_Xor'),
  Morph: () => tr('graph.kind_Morph'),
  Outline: () => tr('graph.kind_Outline'),
  Trim: () => tr('graph.kind_Trim'),
  Repeat: () => tr('graph.kind_Repeat'),
  Row: () => tr('graph.kind_Row'),
  Column: () => tr('graph.kind_Column'),
  Emitter: () => tr('graph.kind_Emitter'),
  Solver: () => tr('graph.kind_Solver'),
  Blur: () => tr('graph.kind_Blur'),
  Glow: () => tr('graph.kind_Glow'),
  Shadow: () => tr('graph.kind_Shadow'),
  Grade: () => tr('graph.kind_Grade'),
};
const named = (f: Found) => (f.kind === 'new' && KIND_WORDS[f.tag] ? [KIND_WORDS[f.tag]!()] : []);

function rowWords(f: Found) {
  if (f.kind === 'new')
    return {
      title: tr('graph.find_add', { kind: f.tag }),
      detail: f.why ?? (f.inputs.length ? tr('graph.find_taking', { node: f.inputs.join(', ') }) : (KIND_WORDS[f.tag]?.() ?? '')),
    };
  if (f.kind === 'wire') return { title: tr('graph.find_wire', { node: f.node, port: f.port }), detail: f.tag };
  return { title: tr('graph.find_go', { node: f.node }), detail: f.tag };
}

export function NodeFind(props: { layer: TsxEl; ctl: ViewCtl; boxes: () => Box[] }) {
  const open = () => (nodeFind()?.layer === props.layer.id ? nodeFind() : null);
  const rows = () => {
    const o = open();
    return o ? findMatch(findRows(props.layer, props.boxes(), o), query(), chips(), named) : [];
  };
  const at = () => {
    const o = open();
    const s = props.ctl.size();
    const z = props.ctl.zoom();
    const p = o?.at ? { x: o.at.x * z - props.ctl.pan().x, y: o.at.y * z - props.ctl.pan().y } : { x: (s.width - CARD_W) / 2, y: 8 };
    return { x: Math.max(8, Math.min(p.x, s.width - CARD_W - 8)), y: Math.max(8, Math.min(p.y, s.height - CARD_H - 8)) };
  };
  const toggle = (c: FindChip) => {
    chips.set(chips().includes(c) ? chips().filter((x) => x !== c) : [...chips(), c]);
    hi.set(0);
  };
  const pickHi = () => {
    const f = rows()[hi()];
    if (f && open()) void choose(props.layer, props.ctl, open()!, f);
  };
  // the arrows and Enter are the search's while its field has the focus
  let unbind: (() => void) | undefined;
  const unkeys = () => {
    unbind?.();
    unbind = undefined;
  };
  cleanup(unkeys);
  return (
    <If when={open()}>
      {/* a press outside closes it */}
      <Press onPress={close} accessibilityLabel={tr('graph.comp_cancel')} class="absolute inset-0" testID="graph-find-outside" />
      <View
        class="absolute gap-(--space-2) overflow-hidden rounded-(--radius-lg) bg-surface-container-high p-(--space-2) shadow-lg"
        style={{ left: at().x, top: at().y, width: CARD_W, maxHeight: CARD_H }}
        testID="graph-find"
      >
        <TextField
          value={query()}
          onChange={(v) => {
            query.set(v);
            hi.set(0);
          }}
          onSubmit={pickHi}
          onFocus={() => {
            unkeys();
            unbind = keymap.bind(
              { up: () => hi.set(Math.max(0, hi() - 1)), down: () => hi.set(Math.min(rows().length - 1, hi() + 1)) },
              { when: 'always', overFocused: true },
            );
          }}
          onBlur={unkeys}
          placeholder={tr('graph.find_placeholder')}
          label={tr('graph.find')}
          icon="search"
          autoFocus
          testID="graph-find-field"
        />
        <If when={open()!.from}>
          <Text class={`${SMALL} px-(--space-2) text-muted-foreground`} testID="graph-find-from">
            {tr('graph.find_from', { node: open()!.from! })}
          </Text>
        </If>
        <View class="flex-row flex-wrap gap-(--space-1) px-(--space-1)">
          {FIND_TYPES.map((t) => (
            <Chip label={t} size="sm" look={TYPE_LABEL[t]} selected={chips().includes(t)} onPress={() => toggle(t)} testID={`graph-find-chip-${t}`} />
          ))}
          <Chip
            label={tr('graph.find_new')}
            size="sm"
            icon="plus"
            selected={chips().includes('new')}
            onPress={() => toggle('new')}
            testID="graph-find-chip-new"
          />
          <Chip
            label={tr('graph.find_here')}
            size="sm"
            icon="box"
            selected={chips().includes('here')}
            onPress={() => toggle('here')}
            testID="graph-find-chip-here"
          />
        </View>
        <Scroll class="shrink" contentClass="gap-(--space-1)" testID="graph-find-rows">
          <If when={rows().length === 0}>
            <Text class={`${SMALL} px-(--space-2) py-(--space-2) text-muted-foreground`} testID="graph-find-none">
              {tr('graph.find_none')}
            </Text>
          </If>
          <Each of={rows()} key={(f) => f.key}>
            {(f, i) => {
              const off = () => f().kind === 'new' && !!(f() as { why?: string }).why;
              const w = () => rowWords(f());
              const tag = () => f().tag;
              return (
                <Press
                  onPress={() => void choose(props.layer, props.ctl, open()!, f())}
                  disabled={off()}
                  accessibilityLabel={`${w().title}${w().detail ? `, ${w().detail}` : ''}`}
                  class={`flex-row items-center gap-(--space-2) rounded-(--radius) px-(--space-2) py-(--space-1) ${i() === hi() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
                  style={{ opacity: off() ? 0.5 : 1 }}
                  testID={`graph-find-${f().key}${i() === hi() ? '-hi' : ''}`}
                >
                  <Icon name={nodeIcon({ tag: tag(), attrs: f().kind === 'new' ? (STARTS[tag()] ?? {}) : {} })} size={16} tone={iconTone(f().gives)} />
                  <View class="min-w-0 flex-1">
                    <Text class={`${LABEL} truncate text-foreground`}>{w().title}</Text>
                    <If when={w().detail}>
                      <Text class={`${SMALL} truncate text-muted-foreground`}>{w().detail}</Text>
                    </If>
                  </View>
                  <If when={f().gives}>
                    <View class={`rounded-(--radius-full) px-(--space-2) bg-label-${TYPE_LABEL[f().gives!]}/25`}>
                      <Text class={`${SMALL} text-foreground`}>{f().gives!}</Text>
                    </View>
                  </If>
                </Press>
              );
            }}
          </Each>
        </Scroll>
      </View>
    </If>
  );
}
