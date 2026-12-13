// The graph view (节点图, docs/decisions/graph-view.md; nodes.md TB10): a panel of its own that draws how a composition
// written in TSX is built. With a layer picked, its graph: each node a box at its place (graph.json, else laid out by
// what it takes), each typed port in its type's colour, a wire per reference (dashed where it is named inside an
// expression), Draw's list one row per node in stacking order, top last. With nothing picked, the composition's graph:
// a box per layer, top first, and the references that cross layers (prop, parent, matte, an adjustment's to, a sound's
// level). A press picks everywhere (tsx-pick.ts): a box its node, a wire that wire, the background the layer alone, a
// layer's box in the composition's graph that layer. The view is moved by a drag on its background or the wheel; where
// it was moved to is the Studio's, never the file's. Writing from it (boxes moved, wires drawn) is TB11.
import { Canvas, signal, Text, token, View, type CanvasRenderingContext2D, type GestureResponderEvent, type JSX, type PressEvent, type WheelEvent } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { scoped } from '../scope';
import { Icon } from '../ui/icon';
import { dragCursor } from '../ui/cursors';
import { inContent } from '../ui/zoom';
import type { Label } from '../ui/labels';
import {
  BOX_W,
  boxHeight,
  COMP_ROW,
  compGraph,
  extent,
  HEAD_H,
  layerGraph,
  placesFor,
  portAt,
  ROW_H,
  type Box,
  type CompGraph,
  type LayerGraph,
  type PortType,
  type Wire,
} from './graph-model';
import { reveal } from './tsx-nodes';
import { tsxOpen, tsxState } from './tsx-open';
import { findLayer, pickedNode, type TsxPick } from './tsx-pick';
import { pickTsx, tsxPick } from './tsx-picked';

const LABEL = 'text-(length:--type-label-medium) leading-(--type-label-medium-line)';
const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';

/** Each type's colour, on its ports and its wires (the mock-up's: Path teal, Vector amber, Pixel green, Points pink). */
const TYPE_LABEL: Record<PortType, Label> = { Path: 'teal', Vector: 'amber', Pixel: 'green', Points: 'pink' };
const DOT = 12;
/** How near (points) a press must come to a wire to pick it. */
const WIRE_HIT = 7;

/** Where each view was moved to, by what it shows (a layer's id, or the composition's): kept while the app is open. */
const pans = scoped<Record<string, { x: number; y: number }>>({});
const COMP = '';

/** The places the file open in front keeps beside it, once read_tsx answers them; none until then (laid out by what
 * each node takes). */
const placesNow = () => (tsxState() as { places?: Parameters<typeof placesFor>[0] }).places ?? null;

export function GraphPane() {
  const open = () => tsxOpen();
  const pick = () => tsxPick();
  const layer = (): TsxEl | null => {
    const p = pick();
    return p.kind === 'none' ? null : findLayer(open()?.tree, p.layer);
  };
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
        <Crumbs layer={layer()} />
        <If when={layer()} else={<CompView />}>
          <LayerView layer={layer()!} />
        </If>
      </If>
    </View>
  );
}

/** Where the view is: the composition, and the layer when one is picked; a press on the composition goes back to it. */
function Crumbs(props: { layer: TsxEl | null }) {
  const name = () => tsxOpen()?.tree.root[0]?.id ?? '';
  return (
    <View class="h-9 flex-row items-center gap-(--space-1) px-(--space-2)">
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
      <View class="flex-1" />
      <Text class={`${SMALL} text-muted-foreground`} testID="graph-hint">
        {hintOf(tsxPick())}
      </Text>
    </View>
  );
}

const hintOf = (p: TsxPick) =>
  p.kind === 'none'
    ? tr('graph.hint_comp')
    : p.kind === 'layer'
      ? tr('graph.hint_layer')
      : p.kind === 'node'
        ? tr('graph.hint_node', { node: p.node })
        : tr('graph.hint_wire', { from: p.from, to: p.to, port: p.port });

/** The area the boxes sit on, moved by a drag on its background or the wheel. `onPress` gets the point pressed in the
 * content's own coordinates, when the press was on the background. */
function Surface(props: { view: string; width: number; height: number; onPress: (x: number, y: number) => void; children?: JSX.Element }) {
  const pan = () => pans()[props.view] ?? { x: 0, y: 0 };
  const setPan = (p: { x: number; y: number }) => pans.set({ ...pans(), [props.view]: { x: Math.max(0, p.x), y: Math.max(0, p.y) } });
  const held = signal(false);
  let from = { x: 0, y: 0, px: 0, py: 0 };
  let moved = false;
  return (
    <View
      class="flex-1 overflow-hidden"
      style={{ cursor: dragCursor(held()) }}
      onWheel={(e: WheelEvent) => {
        const k = e.deltaMode === 'lines' ? 24 : 1;
        setPan({ x: pan().x + e.delta.x * k, y: pan().y + e.delta.y * k });
      }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e: GestureResponderEvent) => {
        const p = inContent(e);
        from = { x: pan().x, y: pan().y, px: p.pageX, py: p.pageY };
        moved = false;
        held.set(true);
      }}
      onResponderMove={(e: GestureResponderEvent) => {
        const p = inContent(e);
        const dx = p.pageX - from.px;
        const dy = p.pageY - from.py;
        if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
        if (moved) setPan({ x: from.x - dx, y: from.y - dy });
      }}
      onResponderRelease={() => held.set(false)}
      onPress={(e: PressEvent) => {
        if (!moved) props.onPress(e.position.x + pan().x, e.position.y + pan().y);
      }}
      onResponderTerminate={() => held.set(false)}
      testID={`graph-surface${props.view ? `-${props.view}` : ''}`}
    >
      <View class="absolute" style={{ left: -pan().x, top: -pan().y, width: props.width, height: props.height }}>
        {props.children}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- a layer's graph

function LayerView(props: { layer: TsxEl }) {
  const graph = (): LayerGraph => layerGraph(props.layer, placesFor(placesNow(), props.layer.id));
  const byId = () => new Map(graph().boxes.map((b) => [b.id, b]));
  const size = () =>
    extent(
      graph().boxes.map((b) => ({ x: b.x, y: b.y, h: boxHeight(b) })),
      graph().frames,
    );
  const pick = () => tsxPick();
  const curves = () => graph().wires.flatMap((w) => curveOf(w, byId()));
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
      <Surface
        view={props.layer.id}
        width={size().width}
        height={size().height}
        onPress={(x, y) => {
          const w = nearestWire(curves(), x, y);
          pickTsx(w ? { kind: 'wire', layer: props.layer.id, from: w.wire.from, to: w.wire.to, port: w.wire.port } : { kind: 'layer', layer: props.layer.id });
        }}
      >
        <Each of={graph().frames} key={(f) => f.id}>
          {(f) => (
            <View
              class="absolute rounded-(--radius-xl) bg-surface-container"
              style={{ left: f().x, top: f().y, width: f().w, height: f().h, pointerEvents: 'none' }}
              testID={`graph-frame-${f().id}`}
            >
              <Text class={`px-(--space-3) py-(--space-2) ${LABEL} text-muted-foreground`}>{f().title}</Text>
            </View>
          )}
        </Each>
        <Canvas class="absolute inset-0" style={{ pointerEvents: 'none' }} draw={(cx) => drawWires(cx, curves(), pick())} testID="graph-wires" />
        {/* each wire, as an empty view at its middle: its words for screen readers, its testID for tests */}
        <Each of={curves()} key={(c) => keyOf(c.wire)}>
          {(c) => (
            <View
              class="absolute"
              style={{ left: mid(c()).x - 4, top: mid(c()).y - 4, width: 8, height: 8, pointerEvents: 'none' }}
              accessibilityLabel={tr(c().wire.through ? 'graph.wire_through' : 'graph.wire', { from: c().wire.from, to: c().wire.to, port: c().wire.port })}
              testID={`graph-wire-${keyOf(c().wire)}${isWire(pick(), c().wire) ? '-picked' : ''}`}
            />
          )}
        </Each>
        <Each of={graph().boxes} key={(b) => b.id}>
          {(b) => <NodeBox box={b()} layer={props.layer.id} picked={pickedNode(pick()) === b().id} />}
        </Each>
      </Surface>
    </If>
  );
}

const keyOf = (w: Wire) => `${w.from}-${w.to}-${w.port}`;
const isWire = (p: TsxPick, w: Wire) => p.kind === 'wire' && p.from === w.from && p.to === w.to && p.port === w.port;

function NodeBox(props: { box: Box; layer: string; picked: boolean }) {
  const b = () => props.box;
  const head = () => (props.picked ? 'bg-primary-container' : b().fixed ? 'bg-surface-container-highest' : 'bg-surface-container-high');
  const ink = () => (props.picked ? 'text-on-primary-container' : 'text-foreground');
  return (
    <View
      class="absolute rounded-(--radius-lg) bg-surface-container"
      style={{ left: b().x, top: b().y, width: BOX_W, height: boxHeight(b()) }}
      testID={`graph-box-${b().id}`}
    >
      <Press
        onPress={() => {
          pickTsx({ kind: 'node', layer: props.layer, node: b().id });
          reveal(props.layer, b().id);
        }}
        accessibilityLabel={`${b().tag} ${b().id}${stateWord(b().state)}`}
        class={`flex-row items-center gap-(--space-2) rounded-(--radius-lg) px-(--space-3) ${head()}`}
        style={{ height: HEAD_H }}
        testID={`graph-node-${b().id}${props.picked ? '-picked' : ''}`}
      >
        <Text class={`flex-1 truncate ${LABEL} font-medium ${ink()}`}>{b().id}</Text>
        <Text class={`${SMALL} ${props.picked ? 'text-on-primary-container' : 'text-muted-foreground'}`}>{b().tag}</Text>
        <If when={b().state}>
          <Text class={`${SMALL} ${b().state === 'unused' ? 'text-label-amber' : props.picked ? 'text-on-primary-container' : 'text-muted-foreground'}`}>
            {stateWord(b().state).trim()}
          </Text>
        </If>
      </Press>
      <If when={b().out}>
        <PortDot type={b().out} side="out" y={HEAD_H / 2} id={`graph-out-${b().id}`} />
      </If>
      <Each of={b().ports} key={(p) => p.name}>
        {(p) => (
          <Each of={b().tag === 'Draw' && p().name === 'in' && p().refs.length ? p().refs : [null]} key={(r) => r ?? ''}>
            {(r) => {
              const y = () => portAt(b(), p().name, r() ?? undefined).y - b().y;
              return (
                <>
                  <PortDot type={p().type} side="in" y={y()} id={`graph-in-${b().id}-${p().name}${r() ? `-${r()}` : ''}`} />
                  <View
                    class="absolute flex-row items-center gap-(--space-2) px-(--space-3)"
                    style={{ left: 0, top: y() - ROW_H / 2, width: BOX_W, height: ROW_H }}
                  >
                    <Text class={`${SMALL} tabular-nums text-muted-foreground`}>{b().tag === 'Draw' && r() ? `${p().refs.indexOf(r()!) + 1}` : p().name}</Text>
                    <Text class={`flex-1 truncate text-right ${SMALL} tabular-nums ${p().through ? 'italic text-muted-foreground' : 'text-foreground'}`}>
                      {r() ?? (p().refs.length ? p().refs.join(' · ') : tr('graph.unlinked'))}
                    </Text>
                  </View>
                </>
              );
            }}
          </Each>
        )}
      </Each>
      <Each of={b().values} key={(v) => v.name}>
        {(v, i) => (
          <View
            class="absolute flex-row items-center gap-(--space-2) px-(--space-3)"
            style={{ left: 0, top: boxHeight(b()) - 6 - (b().values.length - i()) * ROW_H, width: BOX_W, height: ROW_H }}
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

function PortDot(props: { type: PortType | null; side: 'in' | 'out'; y: number; id: string }) {
  const bg = () => (props.type ? `bg-label-${TYPE_LABEL[props.type]}` : 'bg-muted-foreground');
  return (
    <View
      class={`absolute rounded-(--radius-full) ${bg()}`}
      style={{ left: props.side === 'in' ? -DOT / 2 : BOX_W - DOT / 2, top: props.y - DOT / 2, width: DOT, height: DOT, pointerEvents: 'none' }}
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
/** The control points of a wire: out to the right of its start, in from the left of its end. */
function controls(c: { a: { x: number; y: number }; b: { x: number; y: number } }) {
  const dx = Math.max(40, Math.abs(c.b.x - c.a.x) / 2);
  return [c.a, { x: c.a.x + dx, y: c.a.y }, { x: c.b.x - dx, y: c.b.y }, c.b] as const;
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

function drawWires(cx: CanvasRenderingContext2D, curves: Curve[], pick: TsxPick) {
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
  cx.setLineDash([]);
}

// ---------------------------------------------------------------- the composition's graph

const COMP_W = 200;
const COMP_H = 56;

function CompView() {
  const graph = (): CompGraph => compGraph(tsxOpen()!.tree);
  const at = () => new Map(graph().boxes.map((b) => [b.id, b]));
  const size = () => extent(graph().boxes.map((b) => ({ x: b.x, y: b.y, h: COMP_ROW })));
  const curves = () =>
    graph().wires.flatMap((w) => {
      const a = at().get(w.from);
      const b = at().get(w.to);
      return a && b ? [{ w, a: { x: a.x + COMP_W, y: a.y + COMP_H / 2 }, b: { x: b.x, y: b.y + COMP_H / 2 } }] : [];
    });
  return (
    <Surface view={COMP} width={size().width} height={size().height} onPress={() => {}}>
      <Canvas
        class="absolute inset-0"
        style={{ pointerEvents: 'none' }}
        draw={(cx) => {
          for (const c of curves()) {
            const [p0, p1, p2, p3] = controls(c);
            cx.strokeStyle = token('label-pink') as string;
            cx.lineWidth = 1.75;
            cx.setLineDash([6, 4]);
            cx.beginPath();
            cx.moveTo(p0.x, p0.y);
            cx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
            cx.stroke();
          }
          cx.setLineDash([]);
        }}
        testID="graph-comp-wires"
      />
      <Each of={curves()} key={(c) => `${c.w.from}-${c.w.to}-${c.w.attr}`}>
        {(c) => (
          <View
            class="absolute"
            style={{ left: (c().a.x + c().b.x) / 2 - 4, top: (c().a.y + c().b.y) / 2 - 4, width: 8, height: 8, pointerEvents: 'none' }}
            accessibilityLabel={tr('graph.ref', { from: c().w.from, to: c().w.to, attr: c().w.attr })}
            testID={`graph-ref-${c().w.from}-${c().w.to}-${c().w.attr}`}
          />
        )}
      </Each>
      <Each of={graph().boxes} key={(b) => b.id}>
        {(b) => (
          <Press
            onPress={() => {
              pickTsx({ kind: 'layer', layer: b().id });
              reveal(b().id);
            }}
            accessibilityLabel={`${b().tag} ${b().id}`}
            class="absolute justify-center gap-(--space-1) rounded-(--radius-lg) bg-surface-container-high px-(--space-3) hover:bg-accent"
            style={{ left: b().x, top: b().y, width: COMP_W, height: COMP_H }}
            testID={`graph-layer-${b().id}`}
          >
            <View class="flex-row items-center gap-(--space-2)">
              <Text class={`flex-1 truncate ${LABEL} font-medium text-foreground`}>{b().id}</Text>
              <Text class={`${SMALL} text-muted-foreground`}>{b().tag}</Text>
            </View>
            <Text class={`${SMALL} text-muted-foreground`}>{b().nodes ? tr('preview.tsx_nodes', { n: b().nodes }) : tr('graph.own_picture')}</Text>
          </Press>
        )}
      </Each>
    </Surface>
  );
}
