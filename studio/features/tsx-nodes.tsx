// Navigation and property disclosure are independent. Every editor reads the same file and draft.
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
import { Branch, NODE_HEIGHT, TREE_SELECTION } from './preview-branch';
import { Row, PropertyName } from './tsx-tree-row';
import { nodeIcon, nodeLabel } from './node-look';
import { NumberField, Slider } from '../ui/scrub';
import { Switch } from '../ui/switch';
import { holdTsx, setTsx, tsxDraft, type TsxValueAt } from './held-tsx';
import { iconsOnly } from './tab-layout';
import { editTsx, tsxState, tsxOpen, tsxFormat } from './tsx-open';
import { byName, filtered, focusParam, lookOf, params, shown, stopHere, toggleKey, type Param } from './params';
import { PARAM_LOOK } from '../ui/param-look';
import { attributes, keyCounts, layersOf } from './tsx-keys';
import { shownPhase } from './tsx-phase';
import { layersPick, pickedLayer, pickedLayers, pickedNode } from './tsx-pick';
import { howOf, nextSel } from './graph-gesture';
import { LayersHeader } from './tsx-layers-header';
import { pickTsx, tsxPick } from './tsx-picked';
import { valuesAt } from './stage-values';
import { keyAt, sourceOf, valueAt, valueOf, type Value } from '../../core/tsx-values.ts';

const files = scoped<ReadonlyMap<string, ReadonlySet<string>>>(new Map());
const empty = new Set<string>();
const path = () => tsxOpen()?.path ?? '';
const opened = scopedComputed(() => files().get(path()) ?? empty);
const inspected = scopedComputed(() => {
  const layer = pickedLayer(tsxPick()),
    node = pickedNode(tsxPick());
  return layer && node ? new Set(opened()).add(layer + '/' + node) : opened();
});
const remember = (next: Set<string>) => files.set(new Map(files()).set(path(), next));
const groupKey = (layer: string) => 'properties:' + layer;
function toggle(key: string) {
  const next = new Set(opened());
  if (!next.delete(key)) next.add(key);
  remember(next);
}
export function reveal(layer: string, node?: string, properties = false) {
  const next = new Set(opened());
  next.add(layer);
  if (node) next.add(layer + '/' + node);
  else if (properties) next.add(groupKey(layer));
  remember(next);
}

const counts = scopedComputed(() => keyCounts(params()));
const count = (id: string) => counts().get(id) ?? 0;
const only = (id: string) => count(id) > 0 && opened().has('@keys/' + id);
function showKeys(id: string) {
  toggle('@keys/' + id);
  if (only(id)) {
    const first = params()?.params.find((x) => x.stops?.length && (x.owner === id || x.name.startsWith(id + '/')));
    if (first) focusParam(first.name);
  }
}
export function revealParam(x: Param | null) {
  if (!x?.node) return;
  const next = new Set(opened());
  const [layer, node] = x.name.split('/');
  const owner = x.owner ?? layer!;
  if (!owner) {
    next.delete('@layout/closed');
    next.add('@layout/global');
  } else if (x.owner !== undefined || x.name.split('/').length === 2) next.add(groupKey(owner));
  else {
    next.add(owner);
    next.add(owner + '/' + node);
  }
  remember(next);
}

function GlobalValues(props: { inset?: boolean }) {
  return (
    <View class="gap-(--space-2) px-(--space-2)" testID="tsx-global">
      <If when={tsxFormat()}>
        {(f) => (
          <Text class={SMALL + ' tabular-nums text-muted-foreground'}>
            {f().width} × {f().height} · {f().fps} fps · {f().duration} s
          </Text>
        )}
      </If>
      <InlineControls inset={props.inset} />
    </View>
  );
}

export const tsxShown = () => activeTab()?.kind === 'tsx' && !iconsOnly();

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
  const open = inspected();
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
            <Each of={params()?.params.filter((x) => x.owner === layer()) ?? []} key={(x: Param) => x.name}>
              {(x: () => Param) => (
                <View class="flex-row items-center gap-(--space-2)">
                  <PropertyName x={x()} label={x().label} id={'control-' + x().name} />
                  <Text class={SMALL + ' truncate text-muted-foreground'}>{x().name}</Text>
                </View>
              )}
            </Each>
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
                  minHeight: pick()?.at.sources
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

export function locate(id: string) {
  const tree = tsxOpen()?.tree;
  if (!tree) return;
  const at = findElement(tree, id);
  if ('why' in at) return;
  const span = windowOf(tree, at.path);
  if (!('why' in span) && (playhead() < span.start || playhead() >= span.end)) seek(onFrame(span.start, previewTime.length(), previewTime.fps()));
}

function TsxRows() {
  const all = computed(elements);
  const globalOpen = () =>
    opened().has('@layout/global') ||
    (!opened().has('@layout/closed') && !!sections()?.groups.get('')?.length) ||
    (!opened().has('@layout/closed') && sections()?.consoleLayer === '');
  const toggleGlobal = () => {
    const next = new Set(opened());
    if (globalOpen()) {
      next.delete('@layout/global');
      next.add('@layout/closed');
    } else {
      next.delete('@layout/closed');
      next.add('@layout/global');
    }
    remember(next);
  };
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
        <If when={tsxPick().kind === 'layers'}>
          <LayersHeader reveal={reveal} />
        </If>
        <If when={tsxOpen()}>
          <RangeHeader
            action={
              <IconButton
                size="sm"
                icon="sliders-horizontal"
                selected={globalOpen()}
                label={tr('toolpad.compositionControls')}
                onPress={toggleGlobal}
                testID="tsx-composition-properties"
              />
            }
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
          <If when={globalOpen()}>
            <GlobalValues />
          </If>
          <Each of={near()} key={(l: TsxEl) => tsxOpen()?.path + '/' + l.id}>
            {(l: () => TsxEl) => <LayerRow layer={l()} />}
          </Each>
        </Scroll>
      </View>
    </View>
  );
}

function LayerValues(props: { only?: boolean; layer: TsxEl; more: boolean }) {
  return (
    <View testID={'tsx-properties-' + props.layer.id}>
      <If when={sections()?.groups.get(props.layer.id)?.length || sections()?.consoleLayer === props.layer.id}>
        <Branch last={false}>
          <View class="ml-(--space-8)">
            <InlineControls layer={props.layer.id} />
          </View>
        </Branch>
      </If>
      <NodeValues only={props.only} layer="" node={props.layer} more={props.more} />
    </View>
  );
}

function LayerRow(props: { layer: TsxEl }) {
  const keys = () => only(props.layer.id);
  const open = () => keys() || opened().has(props.layer.id);
  const own = () =>
    keys()
      ? params()?.params.some(
          (x) => x.stops?.length && (x.owner === props.layer.id || (x.name.split('/').length === 2 && x.name.startsWith(props.layer.id + '/'))),
        )
      : opened().has(groupKey(props.layer.id));
  const nodes = () => (props.layer.tag === 'Layer' ? props.layer.children : []);
  const visible = computed(() => (keys() ? nodes().filter((n) => count(props.layer.id + '/' + n.id)) : nodes()));
  return (
    <View>
      <Row
        icon={props.layer.tag === 'Layer' ? 'layers' : nodeIcon(props.layer)}
        keys={count(props.layer.id)}
        only={keys()}
        onKeys={() => showKeys(props.layer.id)}
        properties={!!own()}
        toggleProperties={() => (keys() ? showKeys(props.layer.id) : toggle(groupKey(props.layer.id)))}
        fold={
          nodes().length
            ? () => {
                if (keys()) return showKeys(props.layer.id);
                if (open() && pickedLayer(tsxPick()) === props.layer.id && (tsxPick().kind === 'node' || tsxPick().kind === 'wire'))
                  pickTsx({ kind: 'layer', layer: props.layer.id });
                toggle(props.layer.id);
              }
            : undefined
        }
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
          locate(props.layer.id);
          if (nodes().length) reveal(props.layer.id);
          if ((sections()?.groups.get(props.layer.id)?.length || sections()?.consoleLayer === props.layer.id) && !opened().has(groupKey(props.layer.id)))
            toggle(groupKey(props.layer.id));
          pickTsx({ kind: 'layer', layer: props.layer.id });
        }}
        testID={`tsx-layer-${props.layer.id}`}
      />
      <If when={own()}>
        <LayerValues only={keys()} layer={props.layer} more={open() && visible().length > 0} />
      </If>
      <If when={open()}>
        {/* a layer of hundreds of nodes: only the rows near the column's view are made, as the column scrolls */}
        <List viewport="parent" each={visible()} keyExtractor={(n: TsxEl) => n.id} estimatedItemSize={NODE_HEIGHT}>
          {(n: () => TsxEl) => {
            const key = () => `${props.layer.id}/${n().id}`;
            return (
              <Branch last={visible().at(-1)?.id === n().id}>
                <Row
                  icon={nodeIcon(n())}
                  tone={nodeLabel(n()) ? `label-${nodeLabel(n())!}` : undefined}
                  open={opened().has(key())}
                  picked={pickedLayer(tsxPick()) === props.layer.id && pickedNode(tsxPick()) === n().id}
                  title={n().id}
                  keys={count(key())}
                  only={keys() || only(key())}
                  onKeys={() => showKeys(keys() ? props.layer.id : key())}
                  properties={keys() || only(key()) || opened().has(key())}
                  toggleProperties={() => (keys() || only(key()) ? showKeys(keys() ? props.layer.id : key()) : toggle(key()))}
                  depth={1}
                  onPress={() => {
                    if (!opened().has(key())) reveal(props.layer.id, n().id);
                    locate(props.layer.id);
                    pickTsx({ kind: 'node', layer: props.layer.id, node: n().id });
                  }}
                  testID={`tsx-node-${n().id}`}
                />
                <If when={keys() || only(key()) || opened().has(key())}>
                  <NodeValues only={keys() || only(key())} layer={props.layer.id} node={n()} />
                </If>
              </Branch>
            );
          }}
        </List>
      </If>
    </View>
  );
}

function NodeValues(props: { only?: boolean; layer: string; node: TsxEl; more?: boolean }) {
  // Reserve 216 pt for label, field, key and gaps after one or two lanes.
  const compact = signal(false);
  const visibleNames = () => {
    const attrs = Object.keys(props.node.attrs).filter((a) => a !== 'id');
    if (props.layer) return attrs;
    if (props.node.tag === 'Layer') return [...new Set([...TRANSFORM, ...attrs.filter((a) => !['start', 'duration', 'end', 'fps', 'time'].includes(a))])];
    return attrs.filter((a) => !['start', 'duration', 'end', 'fps', 'time', 'src', 'target'].includes(a));
  };
  const names = computed(() =>
    visibleNames().filter((a) => !props.only || byName().get([props.layer, props.node.id, a].filter(Boolean).join('/'))?.stops?.length),
  );
  const sources = computed(() => attributes(props.node));
  return (
    <View onLayout={(e) => compact.set(e.bounds.size.width < 216 + (props.layer ? 56 : 32))} testID={`tsx-values-${props.node.id}`}>
      <If
        when={names().length > 0}
        else={
          <Branch nested={!!props.layer} last={!props.more}>
            <View class="ml-(--space-8) h-10 justify-center">
              <Text class={SMALL + ' text-muted-foreground'}>{tr('preview.tsx_no_values')}</Text>
            </View>
          </Branch>
        }
      >
        {/* a row is made again when its source changes: its field is the kind the new source is */}
        <Each of={names().map((name) => ({ name, src: sources()[name]! }))} key={(x: { name: string; src: string }) => `${x.name}=${x.src}`}>
          {(x: () => { name: string; src: string }) => (
            <ValueRow
              last={!props.more && names().at(-1) === x().name}
              compact={compact()}
              layer={props.layer}
              node={props.node.id}
              name={x().name}
              src={x().src}
            />
          )}
        </Each>
      </If>
    </View>
  );
}

function ValueRow(props: { last: boolean; compact: boolean; layer: string; node: string; name: string; src: string }) {
  const v = () => valueOf(props.src);
  const id = () => `tsx-value-${props.node}-${props.name}`;
  const at = { layer: props.layer, node: props.node, attr: props.name };
  const slider = computed(() => {
    const tree = tsxState().tree,
      value = v();
    if (!tree || !(value.kind === 'number' || (value.kind === 'keys' && value.numeric))) return null;
    return sliderOf(tree, props.layer ? props.layer + '/' + props.node : props.node, props.name);
  });
  const x = () => byName().get([props.layer, props.node, props.name].filter(Boolean).join('/'));
  const stack = () => props.compact || !!slider();
  /** Source written as typed (an expression, keyframes of text): no draft, nothing on the stage. */
  const source = (src: string) =>
    void editTsx(
      !props.layer
        ? { set: { element: props.node, attr: props.name, value: src } }
        : { layer: props.layer, edit: { edit: 'value', node: props.node, attr: props.name, value: src } },
    );
  return (
    <Branch nested={!!props.layer} last={props.last} anchor={stack() ? 16 : 20}>
      <View class="ml-(--space-8) py-(--space-1)">
        <View
          class={
            TREE_SELECTION +
            ' px-(--space-2) py-(--space-1) gap-(--space-1) ' +
            (stack() ? '' : 'min-h-9 flex-row items-center ') +
            (x() && filtered() === x()!.name ? PARAM_LOOK[lookOf(params()!, x()!.name)].fill : 'hover:bg-accent')
          }
          testID={id()}
        >
          <View class={stack() ? 'h-6 flex-row' : 'min-w-0 flex-1 flex-row'}>
            <PropertyName x={x()} label={props.name} id={id()} />
          </View>
          <View class={(stack() || x() ? '' : 'flex-1 ') + 'flex-row items-center justify-end gap-(--space-1)'}>
            <Field param={x()} slider={slider} v={v()} at={at} id={id()} source={source} />
          </View>
        </View>
      </View>
    </Branch>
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
  param?: Param;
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
    const offset = props.param?.node?.offset ?? (tree ? attributeOffset(tree, props.at.node, name) : 0);
    const focus = () => {
      if (props.param && filtered() !== props.param.name) focusParam(props.param.name);
    };
    const local = () => Math.max(0, playhead() - offset);
    const held = numberAt(props.at, v, offset);
    const keys = v.kind === 'keys' ? v.stops : null;
    const sampled = () => (props.param && params() ? Number(shown(params()!, props.param)) : null);
    const now = () => (tsxDraft(props.at) as number | undefined) ?? sampled() ?? (keys ? valueAt(keys, local()) : (v as { n: number }).n);
    return (
      <>
        <If
          when={props.slider()}
          else={
            <NumberField
              value={now()}
              min={-1e6}
              max={1e6}
              step={0.01}
              onChange={(n) => {
                focus();
                holdTsx(held, n);
              }}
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
        <If when={props.param}>
          {(x) => (
            <IconButton
              size="sm"
              testID={props.id + '-key'}
              icon={stopHere(params()!, x()) ? 'diamond-filled' : 'diamond-plus'}
              label={stopHere(params()!, x()) ? tr('preview.params_key_remove') : tr('preview.params_key_add')}
              tone={PARAM_LOOK[lookOf(params()!, x().name)].ink}
              disabled={playhead() < offset}
              onPress={() => void toggleKey(params()!, x())}
            />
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
