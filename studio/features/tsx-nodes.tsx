import { RightMenu } from '../ui/menu';
import { layerMenu } from './layer-menu';
import { isSoundEffect, soundEntries, soundKinds } from './sound-menu';
import { EffectRow } from './effect-rows';
import { EffectAdd } from './effect-add';
import { LayerEffectAdd } from './layer-effect-add';
import { effectDrop } from './palette-effects';
// Navigation and property disclosure are independent. Every editor reads the same file and draft.
import { nearbyRows, RangeHeader } from './tab-range-header';
import { seek } from './feedback';
import { onFrame, previewTime } from './time-source';
import { Picker } from '../ui/select';
import { findElement } from '../../core/tsx-attr.ts';
import { windowOf } from '../../core/tsx-time.ts';
import { rows as timelineData, rowsOf } from './timeline-rows';
import { cameraAt } from '../../core/tool-mapping.ts';
import { controlSections } from '../../core/tool-console.ts';
import { ConsoleControl } from './control-console';
import { ParameterControl } from './camera-pad';
import { viewOnlyNow } from './read-only';
import { cleanup, type ScrollRef, type ViewRef, computed, List, Scroll, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { activeTab, playhead } from '../store';
import { perScope, scoped, scopedComputed } from '../scope';
import { Button, IconButton, RowSwitch } from '../ui/button';
import { PropertyRow } from './param-rows';
import { Branch, NODE_HEIGHT } from './preview-branch';
import { Row } from './tsx-tree-row';
import { cameraMark, nodeIcon, nodeLabel } from './node-look';
import { iconsOnly } from './tab-layout';
import { editTsx, tsxState, tsxOpen, tsxFormat } from './tsx-open';
import { BakePanel } from './bake-panel';
import { DrivenField } from './graph-focus';
import { TextValues, type RowProps } from './text-values';
import { readMap } from '../../core/tsx-mapping.ts';
import { rigControls } from '../../core/tsx-inputs.ts';
import { RigField, showRig } from './rig-field';
import { Field } from './tsx-field';
import { valueOf } from '../../core/tsx-values.ts';
import { byName, focusParam, lookOf, params, stopHere, toggleKey, type Param } from './params';
import { PARAM_LOOK } from '../ui/param-look';
import { attributes, keyCounts, layersOf, propertyControl } from './tsx-keys';
import { CameraValues, showSection } from './camera-values';
import { attrLabel, rotationLabel } from './attr-labels';
import { visibleTransform, inDepth, canSwitchDepth } from '../../core/layer-depth.ts';
import { transformOf } from './tsx-transform-3d';
import { shownPhase } from './tsx-phase';
import { layersPick, pickedLayer, pickedLayers, pickedNode } from './tsx-pick';
import { howOf, nextSel } from './graph-gesture';
import { LayersHeader } from './tsx-layers-header';
import { pickTsx, tsxPick } from './tsx-picked';
import { engineValueAt } from './tsx-engine-values';
import { ScaleRow, scaleRowFits } from './scale-row';
import { SCALE_ATTRS } from '../../core/scale-lock.ts';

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
export function revealAttribute(layer: string) {
  remember(new Set([...opened(), groupKey(layer)]));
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
  if (owner) showSection(next, owner, x.name.split('/').at(-1)!);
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

const rows = perScope(() => ({ refs: new Map<string, ViewRef>(), view: undefined as ScrollRef | undefined, offset: 0, pending: '' }));
function scrollToParam(key: string) {
  const state = rows(),
    row = state.refs.get(key),
    view = state.view;
  if (!row || !view || state.pending !== key) return;
  void Promise.all([view.measure(), row.measure()])
    .then(([box, at]) => {
      if (!box || !at || state.pending !== key || state.refs.get(key) !== row) return;
      state.pending = '';
      // Center a linked row in the available space, with room for its group and neighboring values.
      const inset = Math.max(0, (box.bounds.size.height - at.bounds.size.height) / 2);
      view.scrollTo({ y: Math.max(0, state.offset + at.pagePosition.y - box.pagePosition.y - inset), animated: false });
    })
    .catch(() => {});
}
export function revealMapping(path: string[], attr: string) {
  const key = path.join('/') + '/' + attr,
    x = byName().get(key);
  const state = rows();
  state.pending = key;
  if (x?.owner === '') {
    revealParam(x);
    state.view?.scrollTo({ y: 0, animated: false });
    state.pending = '';
  } else {
    if (path.length === 1) {
      const next = new Set(opened());
      next.add(groupKey(path[0]!));
      showSection(next, path[0]!, attr);
      remember(next);
    } else reveal(path[0]!, path.at(-1)!);
    scrollToParam(key);
  }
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

/** The engine's value of node/attr at the playhead for the rows open now (tsx-engine-values.ts). */
const engineValue = (node: string, attr: string) => engineValueAt(node, attr, inspected());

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
type InlineItem = NonNullable<ReturnType<typeof sections>>['independent'][number];
const compactControl = (item: InlineItem) => item.at.binding?.owner !== undefined && !item.at.sources;
function IndependentControl(props: { item: InlineItem; inset?: boolean }) {
  const expanded = signal(false);
  return (
    <View class={props.inset ? 'gap-(--space-1)' : 'px-(--space-3) gap-(--space-1)'} testID="inline-parameters">
      <ParameterControl read={() => props.item} options={{ expanded: expanded(), toggle: () => expanded.set(!expanded()) }} />
      <If when={expanded()}>
        <BakeControl item={props.item} />
      </If>
    </View>
  );
}
function InlineControls(props: { layer?: string; inset?: boolean }) {
  const layer = () => props.layer ?? '';
  const controls = () => sections()?.groups.get(layer()) ?? [];
  const rows = computed(() => controls().filter(compactControl));
  const consoleHere = () => sections()?.consoleLayer === layer();
  const key = () => JSON.stringify([tsxOpen()?.path, layer()]);
  return (
    <If when={consoleHere() || controls().length > 0}>
      <Each of={[key()]} key={(k) => k}>
        {() => (
          <View class="gap-(--space-2) pb-(--space-2)">
            <Each
              of={params()?.params.filter((x) => x.owner === layer() && !rows().some((item) => item.element + '/value' === x.name)) ?? []}
              key={(x: Param) => x.name}
            >
              {(x: () => Param) => (
                <PropertyRow
                  p={params() ?? undefined}
                  x={x()}
                  label={x().label}
                  id={'control-' + x().name}
                  focusId={'control-' + x().name + '-focus'}
                  focus={() => focusParam(x().name)}
                  field="wide"
                >
                  <Text class={SMALL + ' truncate text-muted-foreground'}>{x().name}</Text>
                </PropertyRow>
              )}
            </Each>
            <Each of={rows()} key={(it) => JSON.stringify([it.index, it.element])}>
              {(it) => <IndependentControl item={it()} inset={props.inset} />}
            </Each>
            <If when={consoleHere()}>
              <>
                <ConsoleControl inset={props.inset} />
                <Each of={sections()?.consoleMembers ?? []} key={(it) => it.index}>
                  {(it) => <BakeControl item={it()} />}
                </Each>
              </>
            </If>
            <If when={controls().length > rows().length}>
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
  const all = () =>
    sections()
      ?.groups.get(props.layer)
      ?.filter((it) => !compactControl(it)) ?? [];
  const options = computed(() => {
    const list = all(),
      file = tsxOpen();
    if (!file || !list.some((it) => it.at.camera)) return list;
    const camera = cameraAt(file.tree, playhead(), file.path === rowsOf() || file.path === 'compositions/' + rowsOf() + '.tsx' ? timelineData() : null);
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

function BakeControl(props: { item: { element: string; path: string; index: number } }) {
  const open = signal(false);
  return (
    <View class="gap-(--space-1)">
      <Button
        testID="control-bake"
        size="sm"
        variant={open() ? 'tonal' : 'outlined'}
        disabled={viewOnlyNow()}
        label={tr('toolpad.bakeLinked')}
        onPress={() => open.set(!open())}
      />
      <If when={open()}>
        <BakePanel
          testID="control-bake-panel"
          target={{ kind: 'control', path: props.item.path, element: props.item.element, index: props.item.index }}
          onDone={() => open.set(false)}
        />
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
  const state = rows();
  cleanup(() => {
    state.view = undefined;
    state.offset = 0;
    state.pending = '';
    state.refs.clear();
  });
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
        <Scroll
          ref={(r) => (state.view = r)}
          onScroll={(e) => (state.offset = e.offset.y)}
          class="min-h-0 flex-1"
          contentClass="gap-(--space-1) pb-(--space-2)"
          testID="tsx-rows"
        >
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
      <If when={props.layer.tag === 'Null' && !props.only}>
        <View class="ml-(--space-8)">
          <Button
            size="sm"
            variant="text"
            icon="workflow"
            label={tr('graph.controls')}
            testID={'rig-open-' + props.layer.id}
            onPress={() => showRig(props.layer.id)}
          />
          <Each of={Object.entries(rigControls(props.layer))} key={(r) => r[0] + r[1].type}>
            {(r) => (
              <View class="flex-row h-10 items-center gap-(--space-1)">
                <Text class={SMALL + ' text-foreground'}>{r()[0]}</Text>
                <RigField el={props.layer} name={r()[0]} control={r()[1]} id={'control-' + props.layer.id + '-' + r()[0]} />
              </View>
            )}
          </Each>
        </View>
      </If>
      <NodeValues only={props.only} layer="" node={props.layer} more={props.more} />
    </View>
  );
}

function LayerRow(props: { layer: TsxEl }) {
  const deep = () => inDepth(tsxState().tree, props.layer);
  const keys = () => only(props.layer.id);
  const open = () => keys() || opened().has(props.layer.id);
  const own = () =>
    keys()
      ? params()?.params.some(
          (x) => x.stops?.length && (x.owner === props.layer.id || (x.name.split('/').length === 2 && x.name.startsWith(props.layer.id + '/'))),
        )
      : opened().has(groupKey(props.layer.id));
  // a clip's sound effects are its rows as a layer's nodes are (sound-menu.ts)
  const sound = () => props.layer.tag === 'Audio' || props.layer.tag === 'Video';
  const nodes = () =>
    props.layer.tag === 'Layer' ? props.layer.children : sound() ? props.layer.children.filter((c) => isSoundEffect(c.tag, soundKinds())) : [];
  const visible = computed(() => (keys() ? nodes().filter((n) => count(props.layer.id + '/' + n.id)) : nodes()));
  const composition = () => /^compositions\/(.+)\.tsx$/.exec(tsxState().path ?? '')?.[1];
  // by its path where its id is also another's (the composition's own, often)
  const clipName = () => {
    const tree = tsxState().tree;
    return tree && 'why' in findElement(tree, props.layer.id) ? `${tree.root[0]!.id}/${props.layer.id}` : props.layer.id;
  };
  const menu = () => [
    ...layerMenu(props.layer.id),
    ...(sound() && composition() && !viewOnlyNow() ? [{ type: 'separator' as const }, ...soundEntries(composition()!, clipName())] : []),
  ];
  return (
    <View {...effectDrop(props.layer, reveal)}>
      <RightMenu items={menu}>
        <Row
          icon={props.layer.tag === 'Layer' ? 'layers' : nodeIcon(props.layer)}
          tone={props.layer.tag === 'Camera' ? cameraMark.tone : undefined}
          keys={count(props.layer.id)}
          only={keys()}
          onKeys={() => showKeys(props.layer.id)}
          properties={!!own()}
          tools={
            <>
              <If when={sound() && composition() && !viewOnlyNow() && !keys()}>
                <EffectAdd composition={composition()!} element={clipName()} id={props.layer.id} />
              </If>
              <If when={props.layer.tag === 'Layer' && !viewOnlyNow() && !keys()}>
                <LayerEffectAdd layer={props.layer} />
              </If>
              <If when={own() && !keys() && canSwitchDepth(props.layer)}>
                <RowSwitch
                  icon="box"
                  on={deep()}
                  label={deep() ? tr('timeline.switch_flat') : tr('timeline.switch_depth')}
                  testID={'tsx-depth-' + props.layer.id}
                  onPress={() => void editTsx({ set: { element: props.layer.id, attr: 'threeD', value: deep() ? '{false}' : '{true}' } })}
                />
              </If>
            </>
          }
          toggleProperties={() => {
            if (keys()) return showKeys(props.layer.id);
            if (!own() && canSwitchDepth(props.layer) && deep()) return revealMapping([props.layer.id], 'originZ');
            toggle(groupKey(props.layer.id));
          }}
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
      </RightMenu>
      <If when={own()}>
        <LayerValues only={keys()} layer={props.layer} more={open() && visible().length > 0} />
      </If>
      <If when={open()}>
        {/* a layer of hundreds of nodes: only the rows near the column's view are made, as the column scrolls */}
        <List viewport="parent" each={visible()} keyExtractor={(n: TsxEl) => n.id} estimatedItemSize={NODE_HEIGHT}>
          {(n: () => TsxEl) => {
            const key = () => `${props.layer.id}/${n().id}`;
            if (sound())
              return (
                <EffectRow
                  clip={props.layer}
                  effect={n()}
                  last={visible().at(-1)?.id === n().id}
                  only={keys()}
                  tree={{ opened: (k) => opened().has(k), toggle, count, keysOnly: only, showKeys }}
                  row={ValueRow}
                />
              );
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
  const transform = computed(() => (props.layer ? [] : transformOf(tsxState().tree, props.node)));
  // its transform shown at the defaults it is drawn with where it does not write them (tsx-transform-3d.ts)
  const sources = computed(() => ({ ...Object.fromEntries(transform()), ...attributes(props.node, tsxState().tree ?? undefined) }));
  const visibleNames = () => {
    const attrs = Object.keys(sources()).filter(
      (a) => visibleTransform(tsxState().tree, props.node, a) && a !== 'id' && (props.only || !Object.hasOwn(rigControls(props.node), a)),
    );
    if (props.layer) return attrs;
    // The active transform first, followed by the layer's other attributes.
    const own = transform().map(([name]) => name);
    return [...new Set([...own, ...attrs.filter((a) => !['start', 'duration', 'end', 'fps', 'src'].includes(a))])];
  };
  // scale, scaleX, scaleY and scaleZ as one row with a proportion lock (scale-row.tsx), where the first of them stands
  const oneScale = computed(() => !props.layer && scaleRowFits(sources()));
  const names = computed(() => {
    const shown = visibleNames().filter((a) => !props.only || byName().get([props.layer, props.node.id, a].filter(Boolean).join('/'))?.stops?.length);
    if (!oneScale()) return shown;
    const first = shown.findIndex((a) => (SCALE_ATTRS as readonly string[]).includes(a));
    return shown.filter((a, i) => i === first || !(SCALE_ATTRS as readonly string[]).includes(a)).map((a, i) => (i === first ? 'scale' : a));
  });
  const sourceOf = (name: string) => (name === 'scale' && oneScale() ? SCALE_ATTRS.map((a) => sources()[a] ?? '').join('|') : sources()[name]!);
  return (
    <View testID={`tsx-values-${props.node.id}`}>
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
        <If
          when={!props.layer && !props.only && props.node.tag === 'Camera'}
          else={
            <If
              when={!props.layer && props.node.tag === 'Text'}
              else={
                <View>
                  {/* a row is made again when its source changes: its field is the kind the new source is */}
                  <Each of={names().map((name) => ({ name, src: sourceOf(name) }))} key={(x: { name: string; src: string }) => `${x.name}=${x.src}`}>
                    {(x: () => { name: string; src: string }) => (
                      <If
                        when={x().name === 'scale' && oneScale()}
                        else={
                          <ValueRow
                            last={!props.more && names().at(-1) === x().name}
                            layer={props.layer}
                            tag={props.node.tag}
                            node={props.node.id}
                            name={x().name}
                            label={rotationLabel(x().name, inDepth(tsxState().tree, props.node))}
                            src={x().src}
                          />
                        }
                      >
                        <ScaleRow last={!props.more && names().at(-1) === x().name} node={props.node} sources={sources()} />
                      </If>
                    )}
                  </Each>
                </View>
              }
            >
              <TextValues node={props.node} names={names()} sources={sources()} all={!props.only} more={props.more} row={ValueRow} />
            </If>
          }
        >
          <CameraValues node={props.node} names={names()} sources={sources()} opened={opened} toggle={toggle} row={ValueRow} />
        </If>
      </If>
    </View>
  );
}

export function ValueRow(props: RowProps & { graph?: boolean; nested?: boolean }) {
  const v = computed(() => (props.src === '' ? { kind: 'ref' as const, ids: [], list: false } : valueOf(props.src)));
  const id = () => `${props.graph ? 'graph' : 'tsx'}-value-${props.node}-${props.name}`;
  const at = { layer: props.layer, node: props.node, attr: props.name };
  const element = () => (props.layer ? props.layer + '/' + props.node : props.node);
  const x = () => byName().get(element() + '/' + props.name);
  const control = computed(() => propertyControl(tsxState().tree, element(), props.tag, props.name, v(), x()));
  const state = rows(),
    key = [props.graph && 'graph', props.layer, props.node, props.name].filter(Boolean).join('/');
  let ref: ViewRef | undefined;
  cleanup(() => {
    if (state.refs.get(key) === ref) state.refs.delete(key);
  });
  const driven = readMap(props.src);
  // A numeric expression the engine works out to a number here can become ordinary keys (bake-panel.tsx).
  const baking = signal(false);
  // Until the engine answers (or where it cannot), the preview says whether it is a number.
  const bakeable = () => {
    const now = engineValue(props.node, props.name);
    return !viewOnlyNow() && props.src.includes('=>') && (now === null || now === undefined || typeof now === 'number');
  };
  /** Source written as typed (an expression, keyframes of text): no draft, nothing on the stage. */
  const source = (src: string) =>
    void editTsx(
      !props.layer
        ? { set: { element: props.node, attr: props.name, value: src } }
        : { layer: props.layer, edit: { edit: 'value', node: props.node, attr: props.name, value: src } },
    );
  return (
    <Branch nested={props.nested ?? !!props.layer} last={props.last}>
      <View
        class={(props.step ? 'ml-(--space-12)' : 'ml-(--space-8)') + ' py-(--space-1)'}
        ref={(r) => {
          ref = r;
          state.refs.set(key, r);
        }}
        onLayout={() => {
          if (state.pending === key) scrollToParam(key);
        }}
      >
        <PropertyRow
          p={params() ?? undefined}
          x={x()}
          label={
            props.label ??
            attrLabel(props.tag, props.name) +
              (props.tag === 'Camera' && ((props.name === 'lens' && v().kind !== 'text') || props.name === 'aperture') ? ' px' : '')
          }
          source={props.name}
          id={id()}
          focusId={id() + '-focus'}
          field={x()?.type === 'color' ? 'color' : x()?.type === 'boolean' ? 'boolean' : control().field}
          focus={() => focusParam(x()!.name)}
        >
          <If
            when={driven}
            else={
              <>
                <Field engineValue={engineValue} param={x()} control={control} v={v()} at={at} id={id()} source={source} />
                <If when={x()?.keyable ? x() : null}>
                  {(item) => (
                    <IconButton
                      size="sm"
                      testID={id() + '-key'}
                      icon={stopHere(params()!, item()) ? 'diamond-filled' : 'diamond-plus'}
                      label={stopHere(params()!, item()) ? tr('preview.params_key_remove') : tr('preview.params_key_add')}
                      tone={PARAM_LOOK[lookOf(params()!, item().name)].ink}
                      disabled={playhead() < (item().node?.offset ?? 0)}
                      onPress={() => void toggleKey(params()!, item())}
                    />
                  )}
                </If>
              </>
            }
          >
            <DrivenField target={{ element: element(), attr: props.name }} id={id()} />
          </If>
          <If when={bakeable() || baking()}>
            <IconButton
              size="sm"
              testID={id() + '-bake'}
              icon="chart-spline"
              label={tr('toolpad.bakeOpen')}
              selected={baking()}
              onPress={() => baking.set(!baking())}
            />
          </If>
        </PropertyRow>
        <If when={baking()}>
          <View class="pt-(--space-1) pr-(--space-2)">
            <BakePanel
              testID={id() + '-bake-panel'}
              target={{ kind: 'property', path: path(), element: element(), attr: props.name }}
              onDone={() => baking.set(false)}
            />
          </View>
        </If>
      </View>
    </Branch>
  );
}
