// The preview owns navigation. Exactly one editor follows the pick, inline or in Properties.
import { nearbyRows, RangeHeader } from './tab-range-header';
import { seek } from './feedback';
import { onFrame, previewTime } from './time-source';
import { TRANSFORM } from './tsx-layers';
import { attributeOffset } from '../../core/tool-bindings.ts';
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
import type { TsxEl } from '../../core/tsx-tree.ts';
import { activeTab, playhead } from '../store';
import { here, scoped, scopedComputed } from '../scope';
import { op } from '../api';
import { playing } from '../store';
import { held } from './held-param';
import { Button, IconButton } from '../ui/button';
import { ColorValue } from '../ui/color';
import { TextField } from '../ui/field';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { nodeIcon, nodeLabel } from './node-look';
import { NumberField, Slider } from '../ui/scrub';
import { Switch } from '../ui/switch';
import { holdTsx, setTsx, tsxDraft, type TsxValueAt } from './held-tsx';
import { iconsOnly } from './tab-layout';
import { editTsx, tsxState, tsxOpen, tsxFormat } from './tsx-open';
import { layersOf } from './tsx-keys';
import { shownPhase } from './tsx-phase';
import { findLayer, layersPick, pickedLayer, pickedLayers, pickedNode } from './tsx-pick';
import { howOf, nextSel } from './graph-gesture';
import { LayersHeader } from './tsx-layers-header';
import { propsInPanel } from './tsx-props-switch';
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

export const tsxShown = () => activeTab()?.kind === 'tsx' && !iconsOnly();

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
function InlineControls(props: { layer?: string; inset?: boolean }) {
  const layer = () => props.layer ?? '';
  const controls = () => sections()?.groups.get(layer()) ?? [];
  const consoleHere = () => sections()?.consoleLayer === layer();
  const key = () => JSON.stringify([tsxOpen()?.path, layer()]);
  return (
    <If when={consoleHere() || controls().length > 0}>
      <Each of={[key()]} key={(k) => k}>
        {() => (
          <View class="gap-(--space-2) pb-(--space-2)">
            <If when={consoleHere()}>
              <>
                <ConsoleControl inset={props.inset} />
                <Each of={sections()?.consoleMembers ?? []} key={(it) => it.index}>
                  {(it) => <BakeControl item={it()} />}
                </Each>
              </>
            </If>
            <If when={controls().length > 0}>
              <SingleControl inset={props.inset} layer={layer()} />
            </If>
          </View>
        )}
      </Each>
    </If>
  );
}
function SingleControl(props: { layer: string; inset?: boolean }) {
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
        <View class={props.inset ? 'gap-(--space-1)' : 'px-(--space-3) gap-(--space-1)'}>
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
          <If when={current().at.binding?.owner !== undefined}>
            <BakeControl item={current()} />
          </If>
        </View>
      )}
    </If>
  );
}

type BakePreview = { before: string; targets: { element: string; attr: string; keys: number }[] };
function BakeControl(props: { item: { element: string; path: string; index: number; title?: string } }) {
  const w = here(),
    hand = held(w);
  const busy = signal(false),
    error = signal('');
  const plan = signal<{ revision: number; index: number; preview: BakePreview } | null>(null);
  const available = () =>
    !busy() &&
    !hand.holding() &&
    !playing() &&
    !viewOnlyNow() &&
    !tsxState().flight &&
    !tsxState().queue.length &&
    tsxState().phase === 'ready' &&
    props.item.path === tsxState().path;
  const current = computed(() => {
    const pending = plan();
    return pending && pending.revision === tsxState().revision && pending.index === props.item.index ? pending.preview : null;
  });
  function prepare() {
    if (!available()) return;
    const { element, path, index } = props.item;
    const { text, revision } = tsxState();
    if (text === null) return;
    busy.set(true);
    error.set('');
    void op<BakePreview>('control_bake_target', { path, element, control: index }, w).then(
      (preview) =>
        w.run(() => {
          busy.set(false);
          plan.set({ index, revision, preview });
        }),
      (e) =>
        w.run(() => {
          busy.set(false);
          error.set(e instanceof Error ? e.message : String(e));
        }),
    );
  }
  function commit() {
    const p = current();
    if (!available() || !p) return;
    plan.set(null);
    void editTsx({ bake: { element: props.item.element, control: props.item.index, before: p.before } }, w);
  }
  return (
    <View class="gap-(--space-1)">
      <If
        when={current()}
        else={
          <Button
            testID="control-bake"
            size="sm"
            variant="outlined"
            disabled={!available()}
            label={tr('toolpad.bake') + ' · ' + (props.item.title ?? props.item.element)}
            onPress={prepare}
          />
        }
      >
        {(p) => (
          <View class="gap-(--space-1)">
            <Text class={SMALL + ' text-muted-foreground'}>{tr('toolpad.bakeConfirm', { n: p().targets.reduce((n, t) => n + t.keys, 0) })}</Text>
            <Text class={SMALL + ' text-foreground'}>
              {p()
                .targets.map((t) => t.element + '.' + t.attr)
                .join(' · ')}
            </Text>
            <View class="flex-row gap-(--space-1)">
              <Button testID="control-bake-cancel" size="sm" variant="tonal" label={tr('toolpad.cancel')} onPress={() => plan.set(null)} />
              <Button testID="control-bake-confirm" size="sm" disabled={!available()} label={tr('toolpad.bake')} onPress={commit} />
            </View>
          </View>
        )}
      </If>
      <If when={error()}>
        <Text class={SMALL + ' text-destructive'}>{error()}</Text>
      </If>
    </View>
  );
}

function elements() {
  const tree = tsxOpen()?.tree;
  const direct = tree?.root[0]?.children ?? [];
  const inputs = new Set(sections()?.independent.map((it) => it.element));
  return [...new Set([...direct, ...layersOf(direct)])].filter((el) => el.tag !== 'Null' || !inputs.has(el.id));
}

function locate(id: string) {
  const tree = tsxOpen()?.tree;
  if (!tree) return;
  const at = findElement(tree, id);
  if ('why' in at) return;
  const span = windowOf(tree, at.path);
  if (!('why' in span) && (playhead() < span.start || playhead() >= span.end)) seek(onFrame(span.start, previewTime.length(), previewTime.fps()));
}

function TsxRows() {
  const all = computed(elements);
  const near = nearbyRows(
    all,
    (el) => {
      const tree = tsxOpen()?.tree;
      if (!tree) return;
      const at = findElement(tree, el.id);
      if ('why' in at) return;
      const time = windowOf(tree, at.path);
      return 'why' in time ? undefined : time;
    },
    tsxFormat,
    tsxShown,
  );
  const outside = computed(() => {
    const id = pickedLayer(tsxPick());
    return id && near() !== all() && all().some((l) => l.id === id) && !near().some((l) => l.id === id) ? id : undefined;
  });
  const s = () => tsxState();
  return (
    <View class="min-h-0 flex-1 gap-(--space-1)" testID="tsx-nodes">
      <View class="min-h-0 flex-1" testID={`tsx-phase-${shownPhase(s())}`}>
        <If when={s().phase === 'failed'}>
          <Text class={SMALL + ' text-destructive'} testID="tsx-why">
            {s().why ?? ''}
          </Text>
        </If>
        <If when={s().refused}>
          <Text class={SMALL + ' text-destructive'} testID="tsx-refused">
            {tr('preview.tsx_refused', { why: s().refused ?? '' })}
          </Text>
        </If>
        <If when={!propsInPanel() && tsxPick().kind === 'layers'}>
          <LayersHeader reveal={reveal} />
        </If>
        <If when={all().length > 0}>
          <RangeHeader
            count={near().length}
            total={all().length}
            tracks={false}
            outside={outside()}
            locate={() => {
              const id = outside();
              if (id) locate(id);
            }}
          />
        </If>
        <Scroll class="min-h-0 flex-1" contentClass="gap-(--space-1) pb-(--space-2)" testID="tsx-rows">
          <Each of={near()} key={(l: TsxEl) => tsxOpen()?.path + '/' + l.id}>
            {(l: () => TsxEl) => <LayerRow layer={l()} />}
          </Each>
          <If when={!propsInPanel() && tsxPick().kind === 'none'}>
            <InlineControls />
          </If>
        </Scroll>
      </View>
    </View>
  );
}

export function TsxInspector() {
  const layer = () => findLayer(tsxOpen()?.tree, pickedLayer(tsxPick()) ?? '');
  const node = () => layer()?.children.find((n) => n.id === pickedNode(tsxPick()));
  const title = () =>
    node()?.id ??
    layer()?.id ??
    tsxOpen()
      ?.path.split('/')
      .pop()
      ?.replace(/\.tsx$/, '') ??
    '';
  return (
    <If
      when={tsxOpen()}
      else={
        <Text class={SMALL + ' text-muted-foreground'} testID="tsx-props-none">
          {tr('graph.props_none')}
        </Text>
      }
    >
      <Scroll class="min-h-0 flex-1" contentClass="gap-(--space-3) pb-(--space-3)" testID="tsx-inspector">
        <If
          when={tsxPick().kind === 'layers'}
          else={
            <View class="gap-(--space-3)">
              <View class="flex-row items-center gap-(--space-1)">
                <If when={layer()}>
                  <IconButton
                    icon="arrow-left"
                    size="sm"
                    label={node() ? layer()!.id : tr('toolpad.compositionControls')}
                    onPress={() => pickTsx(node() ? { kind: 'layer', layer: layer()!.id } : { kind: 'none' })}
                    testID="tsx-parent"
                  />
                </If>
                <Text class="flex-1 truncate font-medium text-foreground text-(length:--type-body-medium)" testID="tsx-selection">
                  {title()}
                </Text>
              </View>
              <If
                when={layer()}
                else={
                  <View class="gap-(--space-3)" testID="tsx-global">
                    <If when={tsxFormat()}>
                      {(f) => (
                        <Text class={SMALL + ' tabular-nums text-muted-foreground'}>
                          {f().width} × {f().height} · {f().fps} fps · {f().duration} s
                        </Text>
                      )}
                    </If>
                    <InlineControls inset />
                  </View>
                }
              >
                <Each of={[layer()!]} key={(l) => tsxOpen()?.path + '/' + l.id}>
                  {(l) => (
                    <If when={node()} else={<LayerValues layer={l()} inset />}>
                      {(n) => (
                        <Each of={[n()]} key={(it) => it.id}>
                          {(it) => <NodeValues layer={l().id} node={it()} inset />}
                        </Each>
                      )}
                    </If>
                  )}
                </Each>
              </If>
            </View>
          }
        >
          <LayersHeader reveal={reveal} />
        </If>
      </Scroll>
    </If>
  );
}

function LayerValues(props: { layer: TsxEl; inset?: boolean }) {
  return (
    <View class="gap-(--space-2)" testID={'tsx-properties-' + props.layer.id}>
      <InlineControls layer={props.layer.id} inset={props.inset} />
      <NodeValues layer="" node={props.layer} inset={props.inset} />
    </View>
  );
}

function Row(props: {
  /** The kind's icon and colour, as its box in the graph has them (node-look.ts). */
  icon: IconName;
  tone?: Tone;
  open: boolean;
  picked: boolean;
  title: string;
  count?: number;
  leaf?: boolean;
  depth: number;
  onPress: (e?: { modifiers?: { shift?: boolean; platform?: boolean; control?: boolean } }) => void;
  testID: string;
}) {
  return (
    <View
      role="button"
      onPress={props.onPress}
      accessibilityLabel={props.count ? props.title + ' ' + tr('preview.tsx_nodes', { n: props.count }) : props.title}
      accessibilityState={{ selected: props.picked }}
      class={`h-8 flex-row items-center gap-(--space-2) rounded-(--radius-full) px-(--space-3) ${props.picked ? 'bg-secondary-container' : 'hover:bg-accent'} ${props.depth ? 'ml-(--space-4)' : ''}`}
      testID={props.testID}
    >
      <If when={!props.leaf}>
        <Icon name={props.open ? 'chevron-down' : 'chevron-right'} size={16} tone="muted-foreground" />
      </If>
      <Icon name={props.icon} size={14} tone={props.tone ?? 'muted-foreground'} />
      <Text class={`flex-1 truncate ${LABEL} text-foreground`}>{props.title}</Text>
      <If when={props.count}>
        <View
          class="flex-row items-center gap-(--space-1) bg-surface-container-high rounded-(--radius-full) px-(--space-2) py-(--space-1)"
          testID={props.testID + '-count'}
        >
          <Icon name="workflow" size={14} tone="muted-foreground" />
          <Text class={SMALL + ' tabular-nums text-muted-foreground'}>{props.count}</Text>
        </View>
      </If>
    </View>
  );
}

function LayerRow(props: { layer: TsxEl }) {
  const open = () => opened().has(props.layer.id);
  const nodes = () => (props.layer.tag === 'Layer' ? props.layer.children : []);
  return (
    <View class="gap-(--space-1)">
      <Row
        icon={props.layer.tag === 'Layer' ? 'layers' : nodeIcon(props.layer)}
        leaf={propsInPanel() && !nodes().length}
        open={open()}
        picked={(tsxPick().kind === 'layer' && pickedLayer(tsxPick()) === props.layer.id) || pickedLayers(tsxPick()).includes(props.layer.id)}
        title={props.layer.id}
        count={nodes().length}
        depth={0}
        onPress={(e) => {
          // Shift adds the layer to those picked, ⌘/Ctrl takes it in or out: several layers, their shared values above
          const how = howOf(e?.modifiers);
          if (how !== 'only') {
            const p = tsxPick();
            const was = p.kind === 'layers' ? p.layers : pickedLayer(p) ? [pickedLayer(p)!] : [];
            return pickTsx(layersPick(nextSel(was, props.layer.id, how)));
          }
          const close = open() && tsxPick().kind === 'layer' && pickedLayer(tsxPick()) === props.layer.id;
          if (close) toggle(props.layer.id);
          else {
            reveal(props.layer.id);
            locate(props.layer.id);
          }
          pickTsx(close ? { kind: 'none' } : { kind: 'layer', layer: props.layer.id });
        }}
        testID={`tsx-layer-${props.layer.id}`}
      />
      <If when={open()}>
        <If when={!propsInPanel() && tsxPick().kind === 'layer' && pickedLayer(tsxPick()) === props.layer.id}>
          <LayerValues layer={props.layer} />
        </If>
        {/* a layer of hundreds of nodes: only the rows near the column's view are made, as the column scrolls */}
        <List viewport="parent" each={nodes()} keyExtractor={(n: TsxEl) => n.id} estimatedItemSize={ROW_H} contentClass="gap-(--space-1)">
          {(n: () => TsxEl) => {
            const key = () => `${props.layer.id}/${n().id}`;
            return (
              <View class="gap-(--space-1)">
                <Row
                  icon={nodeIcon(n())}
                  tone={nodeLabel(n()) ? `label-${nodeLabel(n())!}` : undefined}
                  open={opened().has(key())}
                  picked={pickedLayer(tsxPick()) === props.layer.id && pickedNode(tsxPick()) === n().id}
                  title={n().id}
                  leaf={propsInPanel()}
                  depth={1}
                  onPress={() => {
                    const close = !propsInPanel() && opened().has(key());
                    if (close) toggle(key());
                    else reveal(props.layer.id, n().id);
                    locate(props.layer.id);
                    pickTsx(close ? { kind: 'layer', layer: props.layer.id } : { kind: 'node', layer: props.layer.id, node: n().id });
                  }}
                  testID={`tsx-node-${n().id}`}
                />
                <If when={!propsInPanel() && opened().has(key())}>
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

function NodeValues(props: { layer: string; node: TsxEl; inset?: boolean }) {
  // A name, the key button and the numeric field need 80 + 32 + 64 pt, plus gaps and insets.
  const compact = signal(false);
  const names = () => {
    const attrs = Object.keys(props.node.attrs).filter((a) => a !== 'id');
    if (props.layer) return attrs;
    if (props.node.tag === 'Layer') return [...new Set([...TRANSFORM, ...attrs.filter((a) => !['start', 'duration', 'end', 'fps', 'time'].includes(a))])];
    return attrs.filter((a) => !['start', 'duration', 'end', 'fps', 'time', 'src', 'target'].includes(a));
  };
  const initial = (name: string) => props.node.attrs[name] ?? (name === 'opacity' || name === 'scale' ? '{1}' : '{0}');
  return (
    <View
      class={
        props.inset
          ? 'gap-(--space-2)'
          : `${props.layer ? 'ml-(--space-8)' : 'ml-(--space-3)'} gap-(--space-1) rounded-(--radius-lg) bg-surface-container-low px-(--space-2) py-(--space-2)`
      }
      onLayout={(e) => compact.set(e.bounds.size.width < 216)}
      testID={`tsx-values-${props.node.id}`}
    >
      <If when={names().length > 0} else={<Text class={`px-(--space-2) ${SMALL} text-muted-foreground`}>{tr('preview.tsx_no_values')}</Text>}>
        {/* a row is made again when its source changes: its field is the kind the new source is */}
        <Each of={names().map((name) => ({ name, src: initial(name) }))} key={(x: { name: string; src: string }) => `${x.name}=${x.src}`}>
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
    return sliderOf(tree, props.layer ? props.layer + '/' + props.node : props.node, props.name);
  });
  const stack = () => props.compact || !!slider();
  /** Source written as typed (an expression, keyframes of text): no draft, nothing on the stage. */
  const source = (src: string) =>
    void editTsx(
      !props.layer
        ? { set: { element: props.node, attr: props.name, value: src } }
        : { layer: props.layer, edit: { edit: 'value', node: props.node, attr: props.name, value: src } },
    );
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
    const offset = !props.at.layer && tree ? attributeOffset(tree, props.at.node, name) : span && !('why' in span) ? span.start : 0;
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
      <View class="min-w-0 flex-1">
        <Typed
          initial={v.kind === 'text' ? v.text : sourceOf(v)}
          name={name}
          id={props.id}
          done={(t) => props.source(v.kind === 'text' ? sourceOf({ kind: 'text', text: t }) : t)}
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
