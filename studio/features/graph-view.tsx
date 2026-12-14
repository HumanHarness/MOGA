// The graph view (节点图, docs/decisions/graph-view.md; nodes.md TB10, TB11): a panel of its own that draws how a
// composition written in TSX is built, and writes it. With a layer picked, its graph: each node a box at its place
// (graph.json, else laid out by what it takes), each typed port in its type's colour, a wire per reference (dashed where
// it is named inside an expression), Draw's list one row per node in stacking order, top last. With nothing picked, the
// composition's graph: a box per layer, top first, and the references that cross layers (prop, parent, matte, an
// adjustment's to, a sound's level). A press picks everywhere (tsx-pick.ts): a box its node, a wire that wire, the
// background the layer alone, a layer's box in the composition's graph that layer.
//
// Writing (TB11; graph-gesture.ts is what a hand does, formal/graph-held checks it): a box's header held moves the box,
// drawn under the hand at once and written once as it is let go (place_nodes, through held-graph.ts); an output's dot
// held draws a wire, the inputs that take it marked and the rest dimmed, the reason said beside the pointer, written
// once as it is let go over one that takes it (write_tsx_nodes link, or Draw's list); a wire picked is cut, a node
// picked deleted, a node added from the node search (graph-search.tsx). Frames are drawn around boxes, moved with what they hold, resized,
// renamed and deleted (place_nodes frame). Ctrl/⌘ + the wheel zooms, the wheel scrolls, and a held drag near an edge
// scrolls on. Where the view was moved and zoomed to is the Studio's, never the file's.
import { Canvas, computed, Text, token, View, type CanvasRenderingContext2D, type KeyEvent } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { Frame } from '../../core/node-places.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { scoped } from '../scope';
import { COMP, controls, cutLine, drag, gestureNow, graphSaid, Surface, viewCtl, ZOOM_MAX, ZOOM_MIN, type ViewCtl, type XY } from './graph-surface';
import { addNote, aboutLines, boxAt, noteLink, NoteView, notePicked } from './graph-note';
import { crossed, cutWires, fitView, graphHere, graphTool, nearView, relayout, toggleCut, viewRect, type GraphHere } from './graph-tools';
import { FRAME_HEAD, FrameView, frameDrafts, framePicked } from './graph-frame';
import { Button, IconButton } from '../ui/button';
import { dragCursor } from '../ui/cursors';
import { Icon } from '../ui/icon';
import { boxIcon, iconTone, TYPE_LABEL } from './node-look';
import { RightMenu } from '../ui/menu';
import { staggered } from '../ui/stagger';
import { linkAsk, movedTo, newId, unlinkAsk, type Target } from './graph-gesture';
import { NodeFind, openFind } from './graph-search';
import {
  BOX_W,
  NOTE_H,
  NOTE_W,
  boxHeight,
  extent,
  HEAD_H,
  layerGraph,
  placesFor,
  listStep,
  portAt,
  ROW_H,
  type Box,
  type LayerGraph,
  type PortType,
  type Wire,
} from './graph-model';
import { cancelPlace, commitPlace, graphHeld, graphHeldMany, holdPlace, placeDraft, unplaced } from './held-graph';
import { CompView, compWire, cutCompWire } from './graph-comp';
import { CompTools } from './graph-comp-extras';
import { PresetsButton, PresetsRow, presetsOpen } from './graph-presets';
import { reveal } from './tsx-nodes';
import { editTsx, placeTsx, tsxOpen, tsxState } from './tsx-open';
import { findLayer, pickedLayer, pickedNode, type TsxPick } from './tsx-pick';
import { pickTsx, tsxPick } from './tsx-picked';
import { graphHand, howOf, spaceUpGraph, marquee, marqueeFor, nextSel, pickMany, selected, wireMenu } from './graph-select';

const LABEL = 'text-(length:--type-label-medium) leading-(--type-label-medium-line)';
const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
/** Where a box goes while it is being made: its size, a tonal block (ui/skeleton.tsx's colour). */
const COMING = 'absolute rounded-(--radius-sm) bg-surface-container-highest';

/** Each type's colour, on its ports and its wires (the mock-up's: Path teal, Vector amber, Pixel green, Points pink). */
const DOT = 12;
/** How big an output's dot is to a hand: bigger than drawn, so it is easy to take. */
const DOT_HIT = 22;
/** How near (points) a press must come to a wire to pick it. */
const WIRE_HIT = 7;

/** A wire being drawn from an output: where the hand is (the content's points), what it is over, and what letting it go
 * there would write. */
type LinkDraft = { layer: string; from: string; at: XY; target: Target; ask: ReturnType<typeof linkAsk> };
const linkDraft = scoped<LinkDraft | null>(null);

/** The places the file open in front keeps beside it, once read_tsx answers them; none until then (laid out by what
 * each node takes). */
const placesNow = () => tsxState().places;

export function GraphPane() {
  const open = () => tsxOpen();
  const pick = () => tsxPick();
  const layer = (): TsxEl | null => {
    const id = pickedLayer(pick());
    return id ? findLayer(open()?.tree, id) : null;
  };
  const ctl = viewCtl(() => layer()?.id ?? COMP);
  return (
    <View class="flex-1" testID="graph-pane">
      <If
        when={open()}
        else={
          <View class="flex-1 items-center justify-center p-(--space-6)">
            <Text class={`${SMALL} text-center text-muted-foreground`} testID="graph-empty">
              {tr('graph.no_tsx')}
            </Text>
          </View>
        }
      >
        <Crumbs layer={layer()} ctl={ctl} />
        <If when={layer()} else={<CompView ctl={ctl} />}>
          <LayerView layer={layer()!} ctl={ctl} />
        </If>
      </If>
    </View>
  );
}

/** Where the view is (the composition, and the layer when one is picked; a press on the composition goes back to it),
 * what can be done to what is picked, and the zoom. A write the file refused says why here. */
function Crumbs(props: { layer: TsxEl | null; ctl: ViewCtl }) {
  const name = () => tsxOpen()?.tree.root[0]?.id ?? '';
  const pick = () => tsxPick();
  const node = () => (props.layer ? props.layer.children.find((c) => c.id === pickedNode(pick())) : undefined);
  const said = () => graphSaid() ?? tsxState().refused;
  return (
    <View>
      <View class="h-11 flex-row items-center gap-(--space-1) px-(--space-2)">
        <Press
          onPress={() => pickTsx({ kind: 'none' })}
          accessibilityLabel={tr('graph.comp', { name: name() })}
          class={`h-7 flex-row items-center gap-(--space-1) rounded-(--radius-full) px-(--space-3) ${props.layer ? 'hover:bg-accent' : 'bg-secondary-container'}`}
          testID="graph-crumb-comp"
        >
          <Icon name="layers" size={14} tone="muted-foreground" />
          <Text class={`${LABEL} text-foreground`}>{name()}</Text>
        </Press>
        <If when={props.layer}>
          <Icon name="chevron-right" size={14} tone="muted-foreground" />
          <View class="h-7 flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-secondary-container px-(--space-3)" testID="graph-crumb-layer">
            <Text class={`${LABEL} text-on-secondary-container`}>{props.layer!.id}</Text>
            <Text class={`${SMALL} text-on-secondary-container`}>{props.layer!.tag}</Text>
          </View>
        </If>
        <Text
          class={`min-w-0 flex-1 truncate px-(--space-2) ${SMALL} ${said() ? 'text-destructive' : 'text-muted-foreground'}`}
          testID={said() ? 'graph-refused' : 'graph-hint'}
        >
          {said() ? tr('graph.refused', { why: said()! }) : !props.layer && compWire() ? tr('graph.hint_ref', compWire()!) : hintOf(pick())}
        </Text>
        <If when={props.layer}>
          <Button
            size="sm"
            variant="text"
            icon="plus"
            label={tr('graph.add')}
            onPress={() => openFind({ layer: props.layer!.id, at: null, from: null, taking: node()?.id ?? null })}
            testID="graph-add"
          />
          <IconButton
            size="sm"
            icon="square-dashed"
            label={tr('graph.frame_add')}
            onPress={() => void addFrame(props.layer!, props.ctl)}
            testID="graph-frame-add"
          />
          <IconButton
            size="sm"
            icon="sticky-note"
            label={tr('graph.note_add')}
            onPress={() => void addNote(props.layer!, pickedNode(pick()))}
            testID="graph-note-add"
          />
          <IconButton
            size="sm"
            icon="hand"
            selected={graphHand()}
            label={tr('graph.hand_tool')}
            onPress={() => graphHand.set(!graphHand())}
            testID={`graph-hand-tool${graphHand() ? '-on' : ''}`}
          />
          <IconButton
            size="sm"
            icon="scissors"
            selected={graphTool() === 'cut'}
            label={tr('graph.cut_tool')}
            onPress={toggleCut}
            testID={`graph-cut-tool${graphTool() === 'cut' ? '-on' : ''}`}
          />
          <PresetsButton />
          <IconButton size="sm" icon="network" label={tr('graph.layout')} onPress={() => toolsFor(props.layer!, props.ctl).layout()} testID="graph-layout" />
          <If when={pick().kind === 'wire'}>
            <IconButton size="sm" icon="unlink" label={tr('graph.unlink')} onPress={() => cut(props.layer!, pick())} testID="graph-unlink" />
          </If>
          <If when={node() && node()!.tag !== 'Draw' && node()!.tag !== 'Output'}>
            <IconButton
              size="sm"
              icon="trash"
              label={tr('graph.delete', { node: node()!.id })}
              onPress={() => remove(props.layer!, node()!.id)}
              testID="graph-delete"
            />
          </If>
        </If>
        <If when={!props.layer && compWire()}>
          <IconButton size="sm" icon="unlink" label={tr('graph.unlink')} onPress={() => void cutCompWire()} testID="graph-comp-unlink" />
        </If>
        <If when={!props.layer}>
          <CompTools />
        </If>
        <If when={props.layer}>
          <IconButton size="sm" icon="maximize" label={tr('graph.fit')} onPress={() => toolsFor(props.layer!, props.ctl).fit()} testID="graph-fit" />
        </If>
        <IconButton
          size="sm"
          icon="zoom-out"
          label={tr('graph.zoom_out')}
          disabled={props.ctl.zoom() <= ZOOM_MIN}
          onPress={() => props.ctl.setZoom(props.ctl.zoom() - 0.25)}
          testID="graph-zoom-out"
        />
        <Text class={`w-10 text-center ${SMALL} tabular-nums text-muted-foreground`} testID="graph-zoom">
          {`${Math.round(props.ctl.zoom() * 100)}%`}
        </Text>
        <IconButton
          size="sm"
          icon="zoom-in"
          label={tr('graph.zoom_in')}
          disabled={props.ctl.zoom() >= ZOOM_MAX}
          onPress={() => props.ctl.setZoom(props.ctl.zoom() + 0.25)}
          testID="graph-zoom-in"
        />
      </View>
      <If when={props.layer && presetsOpen()}>
        <PresetsRow layer={props.layer!} />
      </If>
    </View>
  );
}

const hintOf = (p: TsxPick) =>
  p.kind === 'none' || p.kind === 'layers'
    ? tr(p.kind === 'none' ? 'graph.hint_comp' : 'graph.hint_layers')
    : p.kind === 'layer'
      ? tr('graph.hint_layer')
      : p.kind === 'node'
        ? tr('graph.hint_node', { node: p.node })
        : tr('graph.hint_wire', { from: p.from, to: p.to, port: p.port });

// ---------------------------------------------------------------- writes a press makes

/** The node deleted (and every reference to it, as delete_nodes does); the layer picked. */
async function remove(layer: TsxEl, id: string) {
  if (await editTsx({ layer: layer.id, edit: { edit: 'delete', nodes: [id] } })) pickTsx({ kind: 'layer', layer: layer.id });
}
/** The wire picked cut: out of Draw's list, or out of what takes it; one that is written in the file is refused. */
async function cut(layer: TsxEl, p: TsxPick) {
  if (p.kind !== 'wire') return;
  const a = unlinkAsk(layer, p);
  if ('why' in a) return void tsxStateSay(a.why);
  if (await editTsx({ layer: layer.id, edit: a.edit })) pickTsx({ kind: 'layer', layer: layer.id });
}
const tsxStateSay = (why: string) => graphSaid.set(why);

/** A frame drawn around the box picked (a `<Section>` holding it, written just above it in the TSX), or an empty one at
 * the top left of what is in view; then where it sits, so it is drawn where it was made. */
async function addFrame(layer: TsxEl, ctl: ViewCtl) {
  const g = layerGraph(layer, placesFor(placesNow(), layer.id));
  const id = newId(
    'section',
    layer.children.map((c) => c.id),
  );
  const b = g.boxes.find((x) => x.id === pickedNode(tsxPick()));
  const title = tr('graph.frame_title');
  const attrs: Record<string, string> = { title: JSON.stringify(title), of: b ? `{[ref(${JSON.stringify(b.id)})]}` : '{[]}' };
  framePicked.set(`${layer.id}/${id}`);
  if (!(await editTsx({ layer: layer.id, edit: { edit: 'add', node: { id, tag: 'Section', attrs } } }))) return;
  if (b) return;
  const fr: Frame = { id, x: ctl.pan().x / ctl.zoom() + 24, y: ctl.pan().y / ctl.zoom() + 24 + FRAME_HEAD, w: 320, h: 200, title };
  void placeTsx(layer.id, { at: unplaced(layer), frame: { add: fr } });
}

/** F and L for one layer's graph: fit it into view (the node picked, when one is), and lay it out again (the group
 * picked only, when one is). */
function toolsFor(layer: TsxEl, ctl: ViewCtl): GraphHere {
  const g = () => layerGraph(layer, placesFor(placesNow(), layer.id));
  const frame = () => {
    const k = framePicked();
    return k?.startsWith(`${layer.id}/`) ? k.slice(layer.id.length + 1) : null;
  };
  return {
    fit: () => fitView(ctl, g(), pickedNode(tsxPick()) ? [pickedNode(tsxPick())!] : undefined),
    layout: () => relayout(layer, g(), frame() ? { frame: frame()! } : null),
    note: () => void addNote(layer, pickedNode(tsxPick())),
    find: () => openFind({ layer: layer.id, at: null, from: null, taking: pickedNode(tsxPick()) ?? null }),
  };
}

// ---------------------------------------------------------------- a layer's graph

/** The input a wire held at `at` is over: a port's row of a box (its first input when over the box elsewhere), not the
 * box it comes from. */
function targetAt(boxes: Box[], from: string, at: XY): Target {
  for (const b of boxes) {
    if (b.id === from || at.x < b.x - DOT_HIT || at.x > b.x + BOX_W || at.y < b.y || at.y > b.y + boxHeight(b)) continue;
    for (const p of b.ports) {
      if (p.through) continue;
      if (Math.abs(portAt(b, p.name).y - at.y) <= ROW_H / 2) return { node: b.id, port: p.name };
    }
    return { node: b.id, port: 'in' };
  }
  return null;
}

function LayerView(props: { layer: TsxEl; ctl: ViewCtl }) {
  const id = () => props.layer.id;
  // derived once per change, not per reader: 200 boxes each read the graph, and a layer's graph is O(nodes) to make
  const placed = computed((): LayerGraph => layerGraph(props.layer, placesFor(placesNow(), id())));
  /** The graph as drawn: a box held where the hand has it, the boxes in a frame held moved with it. */
  const graph = computed(() => {
    const g = placed();
    const fr = g.frames.map((f) => frameDrafts()[`${id()}/${f.id}`] ?? { ...f, dx: 0, dy: 0 });
    const shifted = (b: Box): XY => {
      for (const f of fr) if ((f.dx || f.dy) && f.of.includes(b.id)) return { x: b.x + f.dx, y: b.y + f.dy };
      return b;
    };
    return {
      ...g,
      frames: fr,
      boxes: g.boxes.map((b) => ({ ...b, ...(placeDraft(id(), b.id) ?? shifted(b)) })),
      notes: g.notes.map((n) => ({ ...n, ...placeDraft(id(), n.id) })),
    };
  });
  const byId = computed(() => new Map(graph().boxes.map((b) => [b.id, b])));
  const size = () =>
    extent(
      [...graph().boxes.map((b) => ({ x: b.x, y: b.y, h: boxHeight(b) })), ...graph().notes.map((n) => ({ x: n.x + NOTE_W - BOX_W, y: n.y, h: NOTE_H }))],
      graph().frames,
    );
  const pick = () => tsxPick();
  const sel = marqueeFor(
    id,
    () => graph().boxes,
    () => pickedNode(pick()),
  );
  const curves = computed(() => graph().wires.flatMap((w) => curveOf(w, byId())));
  const placedById = computed(() => new Map(placed().boxes.map((b) => [b.id, b])));
  /** What is in view: boxes and wire labels more than a view away are not made (200 boxes are thousands of views). */
  const shownRect = computed(() => viewRect(props.ctl));
  const inView = (x: number, y: number, w: number, h: number) => nearView(shownRect(), x, y, w, h);
  const boxesShown = computed(() => graph().boxes.filter((b) => inView(b.x, b.y, BOX_W, boxHeight(b))));
  // the pane shows at once, a block where each box goes (COMING), and the boxes are made a few a frame after (ui/stagger.ts)
  const made = staggered(() => boxesShown().length);
  const boxesMade = computed(() => boxesShown().slice(0, made()));
  const boxesComing = computed(() => boxesShown().slice(made()));
  const curvesShown = computed(() => curves().filter((c) => inView(mid(c).x, mid(c).y, 0, 0)));
  const link = () => (linkDraft()?.layer === id() ? linkDraft() : null);
  /** While a wire is held: what each box would do with it (taken, refused, or the box it comes from). */
  const marks = () => {
    const l = link();
    if (!l) return null;
    const out = new Map<string, 'takes' | 'refuses' | 'from'>();
    for (const b of graph().boxes) {
      if (b.id === l.from) out.set(b.id, 'from');
      else {
        const a = linkAsk(props.layer, l.from, { node: b.id, port: 'in' });
        out.set(b.id, a && 'edit' in a ? 'takes' : 'refuses');
      }
    }
    return out;
  };
  return (
    <If
      when={props.layer.children.length > 0}
      else={
        <View class="flex-1 items-center justify-center p-(--space-6)">
          <Text class={`${SMALL} text-center text-muted-foreground`} testID="graph-no-nodes">
            {tr('graph.no_nodes', { layer: props.layer.id, tag: props.layer.tag })}
          </Text>
        </View>
      }
    >
      <View
        class="flex-1"
        onMouseEnter={() => graphHere.set(toolsFor(props.layer, props.ctl))}
        onMouseLeave={() => graphHere.set(null)}
        onKeyUp={(e: KeyEvent) => e.key === ' ' && spaceUpGraph()}
      >
        <Surface
          ctl={props.ctl}
          width={size().width}
          height={size().height}
          cut={{
            on: () => graphTool() === 'cut',
            done: (stroke) => {
              const hit = crossed(
                curves().map((c) => ({ wire: c.wire, points: Array.from({ length: 25 }, (_, i) => pointOn(c, i / 24)) })),
                stroke,
              );
              graphSaid.set(null);
              void cutWires(id(), hit, tsxStateSay);
            },
          }}
          select={sel}
          menu={(at) => boxAt(graph().boxes, at) ?? openFind({ layer: id(), at, from: null, taking: pickedNode(pick()) ?? null })}
          onPress={(at) => {
            const w = nearestWire(curves(), at.x, at.y);
            graphSaid.set(null);
            framePicked.set(null);
            notePicked.set(null);
            pickTsx(w ? { kind: 'wire', layer: id(), from: w.wire.from, to: w.wire.to, port: w.wire.port } : { kind: 'layer', layer: id() });
          }}
        >
          {/* in a view of their own, so a frame drawn after the boxes still lies under them */}
          <View class="absolute inset-0" style={{ pointerEvents: 'box-none' }}>
            <Each of={graph().frames} key={(f) => f.id}>
              {(f) => <FrameView part="under" frame={f()} layer={props.layer} ctl={props.ctl} at={(n) => placed().boxes.find((b) => b.id === n)} />}
            </Each>
          </View>
          {/* only as big as the view (one as big as 200 boxes' graph held hundreds of MB), drawn moved to where it is */}
          <Canvas
            class="absolute"
            style={{ pointerEvents: 'none', ...shownRect() }}
            draw={(cx) => {
              cx.translate(-shownRect().left, -shownRect().top);
              drawWires(cx, curves(), pick(), ghostOf(link(), byId()), cutLine(), [
                ...aboutLines(graph().notes, byId()),
                ...(noteLink()?.layer === id() ? [[noteLink()!.a, noteLink()!.a, noteLink()!.at, noteLink()!.at] as [XY, XY, XY, XY]] : []),
              ]);
            }}
            testID="graph-wires"
          />
          {/* each wire, as an empty view at its middle: its words for screen readers, its testID for tests */}
          <Each of={curvesShown()} key={(c) => keyOf(c.wire)}>
            {(c) => (
              <View
                class="absolute"
                style={{ left: mid(c()).x - 4, top: mid(c()).y - 4, width: 8, height: 8, pointerEvents: 'none' }}
                accessibilityLabel={tr(c().wire.through ? 'graph.wire_through' : 'graph.wire', { from: c().wire.from, to: c().wire.to, port: c().wire.port })}
                testID={`graph-wire-${keyOf(c().wire)}${isWire(pick(), c().wire) ? '-picked' : ''}`}
              />
            )}
          </Each>
          <Each of={boxesComing()} key={(b) => b.id}>
            {(b) => <View class={COMING} style={{ left: b().x, top: b().y, width: BOX_W, height: boxHeight(b()) }} testID={`graph-coming-${b().id}`} />}
          </Each>
          <Each of={boxesMade()} key={(b) => b.id}>
            {(b) => (
              <NodeBox
                box={b()}
                shown={() => placedById().get(b().id) ?? b()}
                boxes={() => graph().boxes}
                layer={props.layer}
                ctl={props.ctl}
                picked={selected(id(), pickedNode(pick())).includes(b().id)}
                mark={marks()?.get(b().id) ?? null}
              />
            )}
          </Each>
          <If when={marquee()?.layer === id()}>
            <View
              class="absolute rounded-(--radius-xs) bg-primary/10"
              style={{ left: marquee()!.rect.x, top: marquee()!.rect.y, width: marquee()!.rect.w, height: marquee()!.rect.h, pointerEvents: 'none' }}
              testID="graph-marquee"
            />
          </If>
          <View class="absolute inset-0" style={{ pointerEvents: 'box-none' }}>
            <Each of={graph().frames} key={(f) => f.id}>
              {(f) => <FrameView part="over" frame={f()} layer={props.layer} ctl={props.ctl} at={(n) => placed().boxes.find((b) => b.id === n)} />}
            </Each>
          </View>
          <Each of={graph().notes} key={(n) => n.id}>
            {(n) => (
              <NoteView
                note={n()}
                shown={() => placed().notes.find((x) => x.id === n().id) ?? n()}
                layer={props.layer}
                ctl={props.ctl}
                over={(at) => boxAt(graph().boxes, at)}
              />
            )}
          </Each>
          <If when={link()}>
            <View
              class="absolute rounded-(--radius-sm) bg-inverse-surface px-(--space-2) py-(--space-1)"
              style={{ left: link()!.at.x + 14, top: link()!.at.y + 10, maxWidth: 280, pointerEvents: 'none' }}
              testID={`graph-link-${link()!.ask && 'edit' in link()!.ask! ? 'takes' : link()!.ask ? 'refused' : 'none'}`}
            >
              <Text class={`${SMALL} text-inverse-on-surface`}>{linkSaid(link()!)}</Text>
            </View>
          </If>
        </Surface>
        <NodeFind layer={props.layer} ctl={props.ctl} boxes={() => graph().boxes} />
      </View>
    </If>
  );
}

/** What is said beside a wire held: where letting it go writes it, why not, or what to do. */
function linkSaid(l: LinkDraft) {
  if (!l.ask) return tr('graph.link_hint', { from: l.from });
  if ('why' in l.ask) return tr('graph.link_refused', { why: l.ask.why });
  return tr('graph.link_to', { from: l.from, to: l.target!.node, port: l.target!.port });
}

const keyOf = (w: Wire) => `${w.from}-${w.to}-${w.port}`;
const isWire = (p: TsxPick, w: Wire) => p.kind === 'wire' && p.from === w.from && p.to === w.to && p.port === w.port;

function NodeBox(props: {
  box: Box;
  /** Where the box is without a hand on it. */
  shown: () => Box;
  boxes: () => Box[];
  layer: TsxEl;
  ctl: ViewCtl;
  picked: boolean;
  mark: 'takes' | 'refuses' | 'from' | null;
}) {
  const b = () => props.box;
  const layer = () => props.layer.id;
  const head = () =>
    props.mark === 'takes'
      ? 'bg-tertiary-container'
      : props.picked || props.mark === 'from'
        ? 'bg-primary-container'
        : b().out && !b().fixed
          ? `bg-label-${TYPE_LABEL[b().out!]}/25`
          : 'bg-surface-container-highest';
  const ink = () =>
    props.mark === 'takes' ? 'text-on-tertiary-container' : props.picked || props.mark === 'from' ? 'text-on-primary-container' : 'text-foreground';
  const adapter = () =>
    graphHeld(
      layer(),
      b().id,
      () => ({ x: props.shown().x, y: props.shown().y }),
      () => unplaced(props.layer),
    );
  let at0: XY = { x: 0, y: 0 };
  let a = adapter();
  // a picked box held moves every box picked with it, written together
  let group: Record<string, XY> | null = null;
  const move = drag(props.ctl, 'moving', {
    start: () => {
      at0 = { x: props.shown().x, y: props.shown().y };
      const ids = selected(layer(), pickedNode(tsxPick()));
      const shown = Object.fromEntries(props.boxes().map((x) => [x.id, placeDraft(layer(), x.id) ?? { x: x.x, y: x.y }]));
      group = ids.length > 1 && ids.includes(b().id) ? Object.fromEntries(ids.filter((i) => shown[i]).map((i) => [i, shown[i]!])) : null;
      const g0 = group;
      a = g0
        ? graphHeldMany(
            layer(),
            Object.keys(g0),
            () => g0,
            () => unplaced(props.layer),
          )
        : adapter();
    },
    near: () => ({ x: at0.x + BOX_W / 2, y: at0.y + HEAD_H / 2 }),
    move: (d) => {
      const g0 = group;
      holdPlace(a, g0 ? Object.fromEntries(Object.entries(g0).map(([i, p]) => [i, movedTo(p, d.x, d.y)])) : movedTo(at0, d.x, d.y));
    },
    end: (moved) => {
      if (moved) void commitPlace(a);
    },
    cancel: () => cancelPlace(a),
  });
  let from: XY = { x: 0, y: 0 };
  const wire = drag(props.ctl, 'linking', {
    start: () => {
      from = portAt(b(), null);
      linkDraft.set({ layer: layer(), from: b().id, at: from, target: null, ask: null });
    },
    near: () => from,
    move: (d) => {
      const at = { x: from.x + d.x, y: from.y + d.y };
      const target = targetAt(props.boxes(), b().id, at);
      linkDraft.set({ layer: layer(), from: b().id, at, target, ask: linkAsk(props.layer, b().id, target) });
    },
    end: () => {
      const l = linkDraft();
      linkDraft.set(null);
      if (l?.ask && 'edit' in l.ask) void editTsx({ layer: layer(), edit: l.ask.edit });
      else if (l && !l.target) openFind({ layer: layer(), at: l.at, from: l.from, taking: null });
    },
    cancel: () => linkDraft.set(null),
  });
  return (
    <View
      class={`absolute rounded-(--radius-sm) bg-surface-container ${props.picked ? 'shadow-lg' : 'shadow-sm'}`}
      style={{ left: b().x, top: b().y, width: BOX_W, height: boxHeight(b()), opacity: props.mark === 'refuses' ? 0.4 : 1 }}
      testID={`graph-box-${b().id}${props.mark ? `-${props.mark}` : ''}`}
    >
      <View
        {...move.props}
        onPress={(e) => {
          if (move.moved()) return;
          graphSaid.set(null);
          framePicked.set(null);
          notePicked.set(null);
          pickMany(layer(), nextSel(selected(layer(), pickedNode(tsxPick())), b().id, howOf(e.modifiers)), b().id);
          reveal(layer(), b().id);
        }}
        accessibilityLabel={`${b().tag} ${b().id}${stateWord(b().state)}`}
        class={`flex-row items-center gap-(--space-2) rounded-t-(--radius-sm) px-(--space-3) ${head()}`}
        style={{ height: HEAD_H, cursor: dragCursor(gestureNow() === 'moving') }}
        testID={`graph-node-${b().id}${props.picked ? '-picked' : ''}`}
      >
        <Icon name={boxIcon(props.layer, b())} size={14} tone={iconTone(b().out, !!(props.picked || props.mark || b().fixed))} />
        <Text class={`flex-1 truncate ${LABEL} font-medium ${ink()}`}>{b().id}</Text>
        <Text class={`${SMALL} ${props.picked ? 'text-on-primary-container' : 'text-muted-foreground'}`}>{b().tag}</Text>
        <If when={b().state}>
          <Text class={`${SMALL} ${b().state === 'unused' ? 'text-label-amber' : props.picked ? 'text-on-primary-container' : 'text-muted-foreground'}`}>
            {stateWord(b().state).trim()}
          </Text>
        </If>
      </View>
      <If when={b().out}>
        <PortDot type={b().out} side="out" y={HEAD_H / 2} id={`graph-out-${b().id}`} />
        {/* the output's dot, bigger to a hand than drawn: held, it draws a wire */}
        {/* right-clicked, a menu of the boxes that take it, then their inputs: a wire without a drag */}
        <RightMenu
          items={() => wireMenu(props.layer, props.boxes(), b().id)}
          class="absolute"
          style={{ left: BOX_W - DOT_HIT / 2, top: HEAD_H / 2 - DOT_HIT / 2, width: DOT_HIT, height: DOT_HIT }}
          testID={`graph-wire-menu-${b().id}`}
        >
          <View
            {...wire.props}
            class="rounded-(--radius-full)"
            style={{ width: DOT_HIT, height: DOT_HIT, cursor: 'crosshair' }}
            accessibilityLabel={tr('graph.link_from', { node: b().id })}
            testID={`graph-link-from-${b().id}`}
          />
        </RightMenu>
      </If>
      <Each of={b().ports} key={(p) => p.name}>
        {(p) => {
          const y = () => portAt(b(), p().name).y - b().y;
          const many = () => p().refs.length > 1;
          return (
            <>
              <PortDot type={p().type} side="in" y={y()} tall={many() ? p().refs.length : 1} id={`graph-in-${b().id}-${p().name}`} />
              <View
                class="absolute flex-row items-center gap-(--space-2) px-(--space-3)"
                style={{ left: 0, top: y() - ROW_H / 2, width: BOX_W, height: ROW_H, pointerEvents: 'none' }}
              >
                <Text class={`${SMALL} text-muted-foreground`}>{p().name}</Text>
                <If when={many()}>
                  <View
                    class="h-4 min-w-4 items-center justify-center rounded-(--radius-full) bg-surface-container-highest px-(--space-1)"
                    testID={`graph-count-${b().id}-${p().name}`}
                  >
                    <Text class={`${SMALL} tabular-nums text-muted-foreground`}>{p().refs.length}</Text>
                  </View>
                </If>
                <Text class={`flex-1 truncate text-right ${SMALL} tabular-nums ${p().through ? 'italic text-muted-foreground' : 'text-foreground'}`}>
                  {p().refs.length ? p().refs.join(' · ') : tr('graph.unlinked')}
                </Text>
              </View>
            </>
          );
        }}
      </Each>
      <Each of={b().values} key={(v) => v.name}>
        {(v, i) => (
          <View
            class="absolute flex-row items-center gap-(--space-2) px-(--space-3)"
            style={{ left: 0, top: boxHeight(b()) - 6 - (b().values.length - i()) * ROW_H, width: BOX_W, height: ROW_H, pointerEvents: 'none' }}
            testID={`graph-value-${b().id}-${v().name}`}
          >
            <Text class={`${SMALL} text-muted-foreground`}>{v().name}</Text>
            <Text class={`flex-1 truncate text-right ${SMALL} tabular-nums text-foreground`}>{shortSource(v().src)}</Text>
          </View>
        )}
      </Each>
    </View>
  );
}

/** A node's state, said after its name; Draw and Output have none. */
const stateWord = (s: Box['state']) => (s ? ` ${tr(`preview.tsx_state.${s}`)}` : '');

/** A value's source as one short line: a string's text, an expression's or a list's own words, cut by the box. */
function shortSource(src: string) {
  const s = src.trim();
  if (/^"[^"]*"$/.test(s)) return s.slice(1, -1);
  const inner = s.replace(/^\{([\s\S]*)\}$/, '$1').replace(/\s+/g, ' ');
  if (/^\[\s*\{\s*at:/.test(inner)) return tr('graph.keys', { n: (inner.match(/\bat:/g) ?? []).length });
  return inner;
}

/** A port: its colour and its shape both say its type (Path a circle, Vector a diamond, Pixel a square, Points a
 * pill), so a type reads without colour too. A port that takes a list is as tall as the wires it takes. */
function PortDot(props: { type: PortType | null; side: 'in' | 'out'; y: number; id: string; tall?: number }) {
  const bg = () => (props.type ? `bg-label-${TYPE_LABEL[props.type]}` : 'bg-muted-foreground');
  const t = () => props.type;
  const h = () => (props.tall && props.tall > 1 ? Math.min(ROW_H - 4, DOT + (props.tall - 1) * listStep(props.tall)) : t() === 'Points' ? DOT - 4 : DOT);
  const w = () => (t() === 'Points' ? DOT + 4 : t() === 'Vector' ? DOT - 2 : DOT);
  const round = () =>
    t() === 'Path' || t() === 'Points' || (props.tall ?? 1) > 1 ? 'rounded-(--radius-full)' : t() === 'Pixel' ? 'rounded-(--radius-xs)' : '';
  return (
    <View
      class={`absolute ${round()} ${bg()}`}
      style={{
        left: (props.side === 'in' ? 0 : BOX_W) - w() / 2,
        top: props.y - h() / 2,
        width: w(),
        height: h(),
        pointerEvents: 'none',
        transform: t() === 'Vector' && (props.tall ?? 1) <= 1 ? [{ rotate: '45deg' }] : [],
      }}
      accessibilityLabel={props.type ?? ''}
      testID={props.id}
    />
  );
}

// ---------------------------------------------------------------- wires

type Curve = { wire: Wire; a: { x: number; y: number }; b: { x: number; y: number }; type: PortType | null };
function curveOf(w: Wire, boxes: Map<string, Box>): Curve[] {
  const from = boxes.get(w.from);
  const to = boxes.get(w.to);
  if (!from || !to) return [];
  return [{ wire: w, a: portAt(from, null), b: portAt(to, w.port, w.from), type: from.out }];
}
function pointOn(c: Curve, t: number) {
  const [p0, p1, p2, p3] = controls(c);
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}
const mid = (c: Curve) => pointOn(c, 0.5);
/** The wire nearest a point, when it passes within WIRE_HIT of it. */
export function nearestWire(curves: Curve[], x: number, y: number): Curve | null {
  let best: Curve | null = null;
  let d = WIRE_HIT;
  for (const c of curves)
    for (let i = 0; i <= 32; i++) {
      const p = pointOn(c, i / 32);
      const e = Math.hypot(p.x - x, p.y - y);
      if (e < d) {
        d = e;
        best = c;
      }
    }
  return best;
}

/** The wire held from an output, to where the hand is: primary over an input that takes it, the error colour over one
 * that does not. */
type Ghost = { a: XY; b: XY; ok: boolean | null };
function ghostOf(l: LinkDraft | null, boxes: Map<string, Box>): Ghost | null {
  const from = l && boxes.get(l.from);
  if (!l || !from) return null;
  return { a: portAt(from, null), b: l.at, ok: l.ask ? 'edit' in l.ask : null };
}

function drawWires(cx: CanvasRenderingContext2D, curves: Curve[], pick: TsxPick, ghost: Ghost | null, stroke: XY[] | null, about: [XY, XY, XY, XY][]) {
  // each note's dashed line to the boxes it is about
  cx.strokeStyle = token('label-amber') as string;
  cx.lineWidth = 1.5;
  cx.setLineDash([4, 4]);
  for (const [p0, p1, p2, p3] of about) {
    cx.beginPath();
    cx.moveTo(p0.x, p0.y);
    cx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
    cx.stroke();
  }
  cx.setLineDash([]);
  for (const c of curves) {
    const on = isWire(pick, c.wire) || (pick.kind === 'node' && (pick.node === c.wire.from || pick.node === c.wire.to));
    const [p0, p1, p2, p3] = controls(c);
    cx.strokeStyle = (on ? token('primary') : c.type ? token(`label-${TYPE_LABEL[c.type]}`) : token('muted-foreground')) as string;
    cx.globalAlpha = on ? 1 : 0.75;
    cx.lineWidth = isWire(pick, c.wire) ? 3.5 : on ? 2.5 : 1.75;
    cx.setLineDash(c.wire.through ? [6, 4] : []);
    cx.beginPath();
    cx.moveTo(p0.x, p0.y);
    cx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
    cx.stroke();
  }
  cx.globalAlpha = 1;
  if (ghost) {
    const [p0, p1, p2, p3] = controls(ghost);
    cx.strokeStyle = (ghost.ok === false ? token('destructive') : token('primary')) as string;
    cx.lineWidth = 2.5;
    cx.setLineDash(ghost.ok ? [] : [4, 4]);
    cx.beginPath();
    cx.moveTo(p0.x, p0.y);
    cx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
    cx.stroke();
  }
  // the cut tool's stroke, as it is drawn
  if (stroke && stroke.length > 1) {
    cx.strokeStyle = token('destructive') as string;
    cx.lineWidth = 2;
    cx.setLineDash([6, 4]);
    cx.beginPath();
    cx.moveTo(stroke[0]!.x, stroke[0]!.y);
    for (const p of stroke.slice(1)) cx.lineTo(p.x, p.y);
    cx.stroke();
  }
  cx.setLineDash([]);
}
