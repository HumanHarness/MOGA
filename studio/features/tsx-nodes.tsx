// The tab column's part for a composition written in TSX (docs/decisions/nodes.md TB7, layout A of the mock-up): its
// layers, a layer's row opening its nodes under it and a node's row its values, each value one row with its field by
// kind (tsx-values.ts) and, for a number, its ◇ (keyframes started at the playhead) or ◆ (a keyframe set there). What the
// file is doing is always said: reading, ready, writing, could not be read (and why), and why the last edit was refused
// (tsx-phase.ts). A number or a colour is held under the hand (held-tsx.ts): tuned on the stage as it moves, written
// once as it is let go, and kept on the stage until the stage has loaded what was written.
import { Picker } from '../ui/select';
import { findElement } from '../../core/tsx-attr.ts';
import { windowOf } from '../../core/tsx-time.ts';
import { sliderOf } from '../../core/tool-panel.ts';
import { cameraAt } from '../../core/tool-mapping.ts';
import { controlSections } from '../../core/tool-console.ts';
import { ConsoleControl } from './control-console';
import { ParameterControl } from './camera-pad';
import { viewOnlyNow } from './read-only';
import { computed, List, Scroll, signal, Text, untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { graphOf, statesOf } from '../../core/node-edits.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { activeTab, playhead } from '../store';
import { scoped, scopedComputed } from '../scope';
import { IconButton } from '../ui/button';
import { ColorValue } from '../ui/color';
import { TextField } from '../ui/field';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { nodeIcon, nodeLabel } from './node-look';
import { NumberField, Slider } from '../ui/scrub';
import { Switch } from '../ui/switch';
import { Segmented } from '../ui/tabs';
import { holdTsx, setTsx, tsxDraft, type TsxValueAt } from './held-tsx';
import { iconsOnly } from './tab-layout';
import { TsxCode, tsxView, type TsxView } from './tsx-code-panel';
import { editTsx, tsxState, tsxOpen } from './tsx-open';
import { layersOf } from './tsx-keys';
import { shownPhase } from './tsx-phase';
import { layersPick, pickedLayer, pickedLayers, pickedNode } from './tsx-pick';
import { howOf, nextSel } from './graph-gesture';
import { LayersHeader } from './tsx-layers-header';
import { propsInPanel, PropsSwitch } from './tsx-props-switch';
import { pickTsx, tsxPick } from './tsx-picked';
import { valuesAt } from './stage-values';
import { keyAt, keyedAt, sourceOf, valueAt, valueOf, type Value } from '../../core/tsx-values.ts';

/** Open rows, by key: a layer's id, or layer/node. Kept while the app is open. */
const opened = scoped<ReadonlySet<string>>(new Set());
const toggle = (key: string) => {
  const next = new Set(opened());
  if (!next.delete(key)) next.add(key);
  opened.set(next);
};
/** Opens a layer's row, and a node's under it, so what was picked elsewhere (the graph view) shows here. */
export function reveal(layer: string, node?: string) {
  const next = new Set(opened());
  next.add(layer);
  if (node) next.add(`${layer}/${node}`);
  opened.set(next);
}

/** The column's part shows with a TSX tab in front, the column wide enough for names, and the rows not in the properties
 * panel (layout B with the panel open on its 属性 state, tsx-props.tsx). */
export const tsxShown = () => activeTab()?.kind === 'tsx' && !iconsOnly() && !propsInPanel();

/** A node's row with the gap under it, before it is measured (an open one is taller). */
const ROW_H = 34;
const LABEL = 'text-(length:--type-label-medium) leading-(--type-label-medium-line)';
const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';

/** The engine's own values at a time of the open nodes' values written as keyframes or an expression, by node/attr
 * (stage-values.ts), as last answered, and the time and file revision they are for. A row reads the value at the
 * playhead from here when it is for that time and that file; until then (asked, on its way) or where the engine has
 * none (the DOM stage, a value it does not answer) it works out straight-line keyframes itself, or shows nothing. */
const engineNow = scoped<{ t: number; revision: number; open: ReadonlySet<string>; values: Record<string, unknown> } | null>(null);
/** The time, revision and open rows asked for last: a read asks once for them, as a list on screen asks for its rows. */
let asked: { t: number; revision: number; open: ReadonlySet<string> } | null = null;

function askEngine(t: number, revision: number, open: ReadonlySet<string>) {
  if (asked && asked.t === t && asked.revision === revision && asked.open === open) return;
  asked = { t, revision, open };
  const wants: { id: string; attr: string }[] = [];
  for (const l of layersOf(untracked(tsxState).tree?.root ?? []))
    for (const n of l.children)
      if (open.has(`${l.id}/${n.id}`))
        for (const [attr, src] of Object.entries(n.attrs)) {
          const k = valueOf(src).kind;
          if (k === 'keys' || k === 'source') wants.push({ id: n.id, attr });
        }
  if (!wants.length) return;
  const mine = asked;
  void valuesAt(wants, t).then((v) => asked === mine && engineNow.set({ t, revision, open, values: v ?? {} }));
}

/** The engine's value of node/attr at the playhead, or null while there is none for this time and file. */
function engineValue(node: string, attr: string): unknown {
  const t = playhead();
  const revision = tsxState().revision;
  const open = opened();
  const e = engineNow();
  if (!e || e.t !== t || e.revision !== revision || e.open !== open) {
    queueMicrotask(() => askEngine(t, revision, open));
    return null;
  }
  return e.values[`${node}/${attr}`] ?? null;
}

/** The column's part (layout A): the rows, with the switch that moves them to the properties panel. */
export function TsxNodes() {
  return (
    <If when={tsxShown()}>
      <TsxRows />
    </If>
  );
}

const sections = scopedComputed(() => {
  const file = tsxOpen();
  return file && !viewOnlyNow() ? controlSections(file.path, file.tree) : null;
});
const expandedControls = scoped<ReadonlySet<string>>(new Set());
function InlineControls(props: { layer?: string }) {
  const layer = () => props.layer ?? '';
  const controls = () => sections()?.groups.get(layer()) ?? [];
  const consoleHere = () => sections()?.consoleLayer === layer();
  const key = () => JSON.stringify([tsxOpen()?.path, layer()]);
  const expanded = () => expandedControls().has(key());
  function toggleSection() {
    const next = new Set(expandedControls());
    if (!next.delete(key())) next.add(key());
    expandedControls.set(next);
  }
  return (
    <If when={consoleHere() || controls().length > 0}>
      <Row
        icon="sliders-horizontal"
        title={tr(props.layer ? 'toolpad.layerControls' : 'toolpad.compositionControls')}
        detail=""
        depth={props.layer ? 1 : 0}
        open={expanded()}
        picked={false}
        onPress={toggleSection}
        testID={props.layer ? 'tsx-controls-' + props.layer : 'tsx-controls'}
      />
      <If when={expanded()}>
        <Each of={[key()]} key={(k) => k}>
          {() => (
            <View class="gap-(--space-2) pb-(--space-2)">
              <If when={consoleHere()}>
                <ConsoleControl />
              </If>
              <If when={controls().length > 0}>
                <SingleControl layer={layer()} />
              </If>
            </View>
          )}
        </Each>
      </If>
    </If>
  );
}
function SingleControl(props: { layer: string }) {
  const selection = signal<{ path: string; index: number } | null>(null);
  const all = () => sections()?.groups.get(props.layer) ?? [];
  const options = computed(() => {
    const list = all(),
      file = tsxOpen();
    if (!file || !list.some((it) => it.at.camera)) return list;
    const camera = cameraAt(file.tree, playhead());
    return list.filter((it) => !it.at.camera || it.element === camera);
  });
  const pick = computed(() => {
    const list = options(),
      chosen = selection();
    return list.find((it) => chosen?.index === it.index && chosen.path === it.path) ?? list[0] ?? null;
  });
  return (
    <If when={pick()}>
      {(current) => (
        <View class="px-(--space-3) gap-(--space-1)">
          <If when={options().length > 1}>
            <Picker
              label={tr('preview.tsx_layers')}
              value={String(current().index)}
              outlined
              size="sm"
              items={options().map((it) => ({
                value: String(it.index),
                title: it.title ?? [it.element, ...it.at.axes.map((a) => (a.element ? a.element + '/' + a.attr : a.attr))].join(' · '),
              }))}
              onChange={(value) => selection.set({ path: current().path, index: Number(value) })}
              testID="inline-picker"
            />
          </If>
          <Each of={[current()]} key={(item) => JSON.stringify([item.path, item.index, item.element, item.at.binding?.slider, item.at.sources])}>
            {() => (
              <View
                style={{
                  height: pick()?.at.sources
                    ? pick()?.at.binding?.slider && pick()?.at.sources?.x !== 'wasd' && pick()?.at.sources?.x !== 'trackpad'
                      ? 285
                      : 410
                    : pick()?.at.binding?.slider
                      ? 232
                      : pick()?.at.binding
                        ? 405
                        : 508,
                }}
                testID={pick()?.at.camera ? 'inline-camera' : 'inline-parameters'}
              >
                <ParameterControl read={pick} />
              </View>
            )}
          </Each>
        </View>
      )}
    </If>
  );
}
/** The layers, their nodes and their values, the same in the column (A) and the properties panel (B). */
export function TsxRows() {
  const s = () => tsxState();
  const phase = () => shownPhase(s());
  return (
    <If
      when={activeTab()?.kind === 'tsx'}
      else={
        <Text class={`px-(--space-3) ${SMALL} text-muted-foreground`} testID="tsx-props-none">
          {tr('graph.props_none')}
        </Text>
      }
    >
      <View class="min-h-0 flex-1 gap-(--space-1)" testID="tsx-nodes">
        <View class="h-8 flex-row items-center gap-(--space-1) px-(--space-2)">
          <Text class={`flex-1 truncate ${LABEL} font-medium text-muted-foreground`}>
            {tr(tsxView() === 'code' ? 'preview.tsx_code' : 'preview.tsx_layers')}
          </Text>
          <PropsSwitch />
          <Segmented
            value={tsxView()}
            items={[
              { value: 'nodes', label: tr('preview.tsx_view.nodes'), icon: 'layers' },
              { value: 'code', label: tr('preview.tsx_view.code'), icon: 'file-code' },
            ]}
            onChange={(v: TsxView) => tsxView.set(v)}
            testID="tsx-view"
          />
          <Text class={`${SMALL} text-muted-foreground`} testID={`tsx-phase-${phase()}`}>
            {tr(`preview.tsx_phase.${phase()}`)}
          </Text>
        </View>
        <If when={s().phase === 'failed'}>
          <Text class={`px-(--space-3) ${SMALL} text-destructive`} testID="tsx-why">
            {s().why ?? ''}
          </Text>
        </If>
        <If when={s().refused}>
          <View class="mx-(--space-2) rounded-(--radius-lg) bg-surface-container-low px-(--space-3) py-(--space-2)" testID="tsx-refused">
            <Text class={`${SMALL} text-destructive`}>{tr('preview.tsx_refused', { why: s().refused ?? '' })}</Text>
          </View>
        </If>
        {/* a file read with no <Layer> (elements drawn straight in the composition) says so: its rows are not nodes */}
        <If
          when={
            tsxView() === 'nodes' &&
            s().phase === 'ready' &&
            !layersOf(s().tree?.root ?? []).length &&
            !sections()?.groups.size &&
            sections()?.consoleLayer == null
          }
        >
          <Text class={`px-(--space-3) ${SMALL} text-muted-foreground`} testID="tsx-no-layers">
            {tr('preview.tsx_no_layers')}
          </Text>
        </If>
        <If when={tsxView() === 'code'}>
          <TsxCode />
        </If>
        <If when={tsxView() === 'nodes'}>
          <If when={tsxPick().kind === 'layers'}>
            <LayersHeader reveal={reveal} />
          </If>
          <Scroll class="min-h-0 flex-1" contentClass="gap-(--space-1) pb-(--space-2)" testID="tsx-rows">
            <InlineControls />
            <Each of={layersOf(s().tree?.root ?? [])} key={(l: TsxEl) => l.id}>
              {(l: () => TsxEl) => <LayerRow layer={l()} />}
            </Each>
          </Scroll>
        </If>
      </View>
    </If>
  );
}

function Row(props: {
  /** The kind's icon and colour, as its box in the graph has them (node-look.ts). */
  icon: IconName;
  tone?: Tone;
  open: boolean;
  picked: boolean;
  title: string;
  detail: string;
  depth: number;
  onPress: (e?: { modifiers?: { shift?: boolean; platform?: boolean; control?: boolean } }) => void;
  testID: string;
}) {
  return (
    <View
      role="button"
      onPress={props.onPress}
      accessibilityLabel={`${props.title} ${props.detail}`}
      accessibilityState={{ selected: props.picked }}
      class={`h-8 flex-row items-center gap-(--space-2) rounded-(--radius-full) px-(--space-3) ${props.picked ? 'bg-secondary-container' : 'hover:bg-accent'} ${props.depth ? 'ml-(--space-4)' : ''}`}
      testID={props.testID}
    >
      <Icon name={props.open ? 'chevron-down' : 'chevron-right'} size={16} tone="muted-foreground" />
      <Icon name={props.icon} size={14} tone={props.tone ?? 'muted-foreground'} />
      <Text class={`flex-1 truncate ${LABEL} text-foreground`}>{props.title}</Text>
      <Text class={`${SMALL} text-muted-foreground`}>{props.detail}</Text>
    </View>
  );
}

/** A node's state, said beside it: Draw and Output have none. */
const stateWord = (s: 'drawn' | 'taken' | 'unused' | null) => (s ? tr(`preview.tsx_state.${s}`) : '');

function LayerRow(props: { layer: TsxEl }) {
  const open = () => opened().has(props.layer.id);
  // its nodes, Draw and Output among them, in the file's order; a node's state is said beside it, never only drawn
  const graph = computed(() => graphOf(props.layer));
  const states = computed(() => statesOf(graph()));
  return (
    <View class="gap-(--space-1)">
      <Row
        icon="layers"
        open={open()}
        picked={(tsxPick().kind === 'layer' && pickedLayer(tsxPick()) === props.layer.id) || pickedLayers(tsxPick()).includes(props.layer.id)}
        title={props.layer.id}
        detail={tr('preview.tsx_nodes', { n: props.layer.children.length })}
        depth={0}
        onPress={(e) => {
          // Shift adds the layer to those picked, ⌘/Ctrl takes it in or out: several layers, their shared values above
          const how = howOf(e?.modifiers);
          if (how !== 'only') {
            const p = tsxPick();
            const was = p.kind === 'layers' ? p.layers : pickedLayer(p) ? [pickedLayer(p)!] : [];
            return pickTsx(layersPick(nextSel(was, props.layer.id, how)));
          }
          toggle(props.layer.id);
          pickTsx({ kind: 'layer', layer: props.layer.id });
        }}
        testID={`tsx-layer-${props.layer.id}`}
      />
      <If when={open()}>
        <InlineControls layer={props.layer.id} />
        {/* a layer of hundreds of nodes: only the rows near the column's view are made, as the column scrolls */}
        <List viewport="parent" each={props.layer.children} keyExtractor={(n: TsxEl) => n.id} estimatedItemSize={ROW_H} contentClass="gap-(--space-1)">
          {(n: () => TsxEl) => {
            const key = () => `${props.layer.id}/${n().id}`;
            const state = () => states().get(n().id) ?? null;
            return (
              <View class="gap-(--space-1)">
                <Row
                  icon={nodeIcon(n())}
                  tone={nodeLabel(n()) ? `label-${nodeLabel(n())!}` : undefined}
                  open={opened().has(key())}
                  picked={pickedLayer(tsxPick()) === props.layer.id && pickedNode(tsxPick()) === n().id}
                  title={`${n().tag} · ${n().id}`}
                  detail={stateWord(state())}
                  depth={1}
                  onPress={() => {
                    toggle(key());
                    pickTsx({ kind: 'node', layer: props.layer.id, node: n().id });
                  }}
                  testID={`tsx-node-${n().id}`}
                />
                <If when={opened().has(key())}>
                  <NodeValues layer={props.layer.id} node={n()} />
                </If>
              </View>
            );
          }}
        </List>
      </If>
    </View>
  );
}

function NodeValues(props: { layer: string; node: TsxEl }) {
  // A name, the key button and the numeric field need 80 + 32 + 64 pt, plus gaps and insets.
  const compact = signal(false);
  const names = () => Object.keys(props.node.attrs).filter((a) => a !== 'id');
  return (
    <View
      class="ml-(--space-8) gap-(--space-1) rounded-(--radius-lg) bg-surface-container-low px-(--space-2) py-(--space-2)"
      onLayout={(e) => compact.set(e.bounds.size.width < 216)}
      testID={`tsx-values-${props.node.id}`}
    >
      <If when={names().length > 0} else={<Text class={`px-(--space-2) ${SMALL} text-muted-foreground`}>{tr('preview.tsx_no_values')}</Text>}>
        {/* a row is made again when its source changes: its field is the kind the new source is */}
        <Each of={names().map((name) => ({ name, src: props.node.attrs[name] ?? '' }))} key={(x: { name: string; src: string }) => `${x.name}=${x.src}`}>
          {(x: () => { name: string; src: string }) => <ValueRow compact={compact()} layer={props.layer} node={props.node.id} name={x().name} src={x().src} />}
        </Each>
      </If>
    </View>
  );
}

function ValueRow(props: { compact: boolean; layer: string; node: string; name: string; src: string }) {
  const v = () => valueOf(props.src);
  const id = () => `tsx-value-${props.node}-${props.name}`;
  const at = { layer: props.layer, node: props.node, attr: props.name };
  const slider = computed(() => {
    const tree = tsxState().tree,
      value = v();
    if (!tree || !(value.kind === 'number' || (value.kind === 'keys' && value.numeric))) return null;
    return sliderOf(tree, props.layer + '/' + props.node, props.name);
  });
  const stack = () => props.compact || !!slider();
  /** Source written as typed (an expression, keyframes of text): no draft, nothing on the stage. */
  const source = (src: string) => void editTsx({ layer: props.layer, edit: { edit: 'value', node: props.node, attr: props.name, value: src } });
  return (
    <View class={stack() ? 'gap-(--space-1) px-(--space-1)' : 'min-h-8 flex-row items-center gap-(--space-2) px-(--space-1)'} testID={id()}>
      <Text class={`${stack() ? '' : 'w-20'} truncate ${SMALL} text-muted-foreground`}>{props.name}</Text>
      <View class={`${stack() ? '' : 'flex-1'} flex-row items-center gap-(--space-1)`}>
        <Field slider={slider} v={v()} at={at} id={id()} source={source} />
      </View>
    </View>
  );
}

/** A number's held value: written as the number, or as a keyframe at the playhead when it has keyframes. */
function numberAt(at: Pick<TsxValueAt, 'layer' | 'node' | 'attr'>, v: Value, offset: number): TsxValueAt {
  const keys = v.kind === 'keys' ? v.stops : null;
  return {
    ...at,
    read: (src) => {
      const now = src === undefined ? undefined : valueOf(src);
      return now?.kind === 'number' ? now.n : now?.kind === 'keys' && now.numeric ? valueAt(now.stops, Math.max(0, untracked(playhead) - offset)) : undefined;
    },
    source: (n) =>
      sourceOf(
        keys ? { kind: 'keys', stops: keyAt(keys, Math.max(0, untracked(playhead) - offset), n as number), numeric: true } : { kind: 'number', n: n as number },
      ),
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

function Field(props: {
  slider: () => ReturnType<typeof sliderOf>;
  v: Value;
  at: Pick<TsxValueAt, 'layer' | 'node' | 'attr'>;
  id: string;
  source: (src: string) => void;
}) {
  const v = props.v;
  const name = props.at.attr;
  if (v.kind === 'number' || (v.kind === 'keys' && v.numeric)) {
    const tree = untracked(tsxState).tree;
    const layer = tree && findElement(tree, props.at.layer);
    const span = tree && layer && 'path' in layer && windowOf(tree, layer.path);
    const offset = span && !('why' in span) ? span.start : 0;
    const local = () => Math.max(0, playhead() - offset);
    const held = numberAt(props.at, v, offset);
    const keys = v.kind === 'keys' ? v.stops : null;
    const engine = () => {
      const e = keys ? engineValue(props.at.node, name) : null;
      return typeof e === 'number' ? e : null;
    };
    const now = () => (tsxDraft(props.at) as number | undefined) ?? engine() ?? (keys ? valueAt(keys, local()) : (v as { n: number }).n);
    return (
      <>
        <If
          when={keys}
          else={
            <IconButton
              icon="diamond-plus"
              label={tr('preview.tsx_key_start')}
              size="sm"
              onPress={() => props.source(sourceOf({ kind: 'keys', stops: [{ at: +local().toFixed(4), value: now() }], numeric: true }))}
              testID={`${props.id}-key`}
            />
          }
        >
          <IconButton
            icon="diamond-filled"
            label={tr('preview.tsx_key_here')}
            selected={!!keys && keyedAt(keys, local())}
            size="sm"
            onPress={() => props.source(held.source(now()))}
            testID={`${props.id}-key`}
          />
        </If>
        <If
          when={props.slider()}
          else={
            <NumberField
              value={now()}
              min={-1e6}
              max={1e6}
              step={0.01}
              onChange={(n) => holdTsx(held, n)}
              onEnd={(n) => void setTsx(held, n)}
              label={name}
              testID={`${props.id}-field`}
            />
          }
        >
          {(range) => (
            <View class="flex-1">
              <Slider
                label={name}
                size="sm"
                value={now()}
                min={range().min}
                max={range().max}
                step={range().step}
                onChange={(n) => holdTsx(held, n)}
                onEnd={(n) => void setTsx(held, n)}
                testID={props.id + '-slider'}
              />
            </View>
          )}
        </If>
      </>
    );
  }
  if (v.kind === 'color') {
    const held = colorAt(props.at);
    const now = () => (tsxDraft(props.at) as string | undefined) ?? v.color;
    return (
      <ColorValue
        value={now()}
        color={now()}
        title={now()}
        presets={[]}
        onMove={(c) => holdTsx(held, c)}
        onChange={(c) => void setTsx(held, c)}
        label={name}
        testID={`${props.id}-color`}
      />
    );
  }
  if (v.kind === 'switch')
    return <Switch checked={v.on} onChange={(on) => props.source(sourceOf({ kind: 'switch', on }))} label={name} testID={`${props.id}-switch`} />;
  if (v.kind === 'ref')
    return (
      <Text class={`${SMALL} text-foreground`} testID={`${props.id}-ref`}>
        {v.ids.join(' · ')}
      </Text>
    );
  // text, and anything that is no kind of its own (an expression, keyframes of text): edited as written, with what the
  // engine works it out to at the playhead beside it
  const worked = () => {
    const e = v.kind === 'text' ? null : engineValue(props.at.node, name);
    return e === null || e === undefined ? '' : `= ${typeof e === 'number' ? +e.toFixed(2) : String(e)}`;
  };
  return (
    <>
      <Typed
        initial={v.kind === 'text' ? v.text : sourceOf(v)}
        name={name}
        id={props.id}
        done={(t) => props.source(v.kind === 'text' ? sourceOf({ kind: 'text', text: t }) : t)}
      />
      <If when={worked()}>
        <Text class={`${SMALL} tabular-nums text-muted-foreground`} testID={`${props.id}-now`}>
          {worked()}
        </Text>
      </If>
    </>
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
