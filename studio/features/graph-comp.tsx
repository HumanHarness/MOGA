// The composition's graph (graph-view.tsx; docs/decisions/graph-view.md): a box per layer, top first, and the references
// that cross layers (parent, matte, an adjustment's to, a sound's level, a `prop` in an expression). A press on a box
// opens that layer's graph; a press on a wire picks it, and a parent or a matte picked is cut from the crumb row. A
// layer's dot held draws a wire: let go on another layer, it asks whether the layer it came from becomes that layer's
// parent or its matte, each said with why not where it cannot (a parent loop), and the one chosen is written once
// (set_parent for composition layers, set_tsx_attr for mattes). Pure parts: graph-gesture.ts compLinkAsk and compUnlinkAsk.
import { secondPress } from './double-press';
import { LayoutInputs } from './graph-inputs';
import { Canvas, Scroll, Text, token, View, cleanup, keymap, signal, type ScrollRef } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { scoped } from '../scope';
import { cameraMark } from './node-look';
import { Icon } from '../ui/icon';
import { COMP_ATTRS, compBoxesIn, compChoices, compLinkAsk, compUnlinkAsk, howOf, nextSel, rectOf, type CompAttr, type Rect } from './graph-gesture';
import { graphHand } from './graph-select';
import { layersPick, pickedLayers } from './tsx-pick';
import { COMP_H, COMP_ROW, COMP_W, compExtras, compGraph, compLayers, wireLabel, extent, NOTE_H, NOTE_W, type CompGraph, type CompWire } from './graph-model';
import { compAboutLines, compBoxAt, CompSection, compSectionPicked } from './graph-comp-extras';
import { noteLink, NoteView, notePicked } from './graph-note';
import { controls, drag, graphSaid, Surface, type ViewCtl, type XY } from './graph-surface';
import { reveal } from './tsx-opened';
import { layerRef } from '../../core/tsx-values.ts';
import type { AttrEdit } from './tsx-phase';
import { editTsx, tsxOpen } from './tsx-open';
import { pickTsx, tsxPick } from './tsx-picked';

const LABEL = 'text-(length:--type-label-medium) leading-(--type-label-medium-line)';
const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
const DOT = 12;
const DOT_HIT = 22;
const WIRE_HIT = 7;

/** A wire of the composition's graph picked: its own, since the shared pick (tsx-pick.ts) is of one layer's things. */
export const compWire = scoped<CompWire | null>(null);
export const compWireHint = () => tr('graph.hint_ref', wireLabel(compWire()!));
/** The box drawn by a drag on the composition's background while it is held: the layers it touches are picked. */
const compMarquee = scoped<Rect | null>(null);
/** A wire held from a layer's dot: where the hand is, and the layer it is over. */
const held = scoped<{ from: string; at: XY; over: string | null } | null>(null);
/** A layer's parent or matte list open under its box. */
const attrMenu = scoped<{ layer: string; attr: CompAttr; at: XY } | null>(null);
/** A wire let go on a layer: what it writes is chosen there. */
const choosing = scoped<{ from: string; to: string; at: XY } | null>(null);

// Preserve a layer's world pose through the same operation as the timeline parent picker.
function writeWire(set: AttrEdit['set']) {
  if (set.attr === 'parent' && tsxOpen()?.path.startsWith('compositions/')) {
    const parent = set.value === null ? null : layerRef(set.value);
    if (parent !== undefined) return editTsx({ parent: { element: set.element, parent } });
  }
  return editTsx({ set });
}

/** The composition's graph wire picked, cut: a parent or a matte taken away; anything else is said where it is written. */
export async function cutCompWire() {
  const w = compWire();
  if (!w) return;
  const a = compUnlinkAsk(w);
  if ('why' in a) return void graphSaid.set(a.why);
  if (await writeWire(a.set)) compWire.set(null);
}

/** What letting go on `to` could write, per attribute. */
const asksFor = (from: string, to: string) => {
  const layers = compLayers(tsxOpen()!.tree);
  return COMP_ATTRS.map((attr) => ({ attr, ask: compLinkAsk(layers, from, to, attr) }));
};

export function CompView(props: { ctl: ViewCtl }) {
  const graph = (): CompGraph => compGraph(tsxOpen()!.tree);
  const at = () => new Map(graph().boxes.map((b) => [b.id, b]));
  const extras = () => compExtras(tsxOpen()!.tree, graph().boxes);
  const size = () =>
    extent(
      graph().boxes.map((b) => ({ x: b.x, y: b.y, h: COMP_ROW })),
      [...extras().frames, ...extras().notes.map((n) => ({ x: n.x, y: n.y, w: NOTE_W, h: NOTE_H }))],
    );
  const over = (p: XY) => compBoxAt(graph().boxes, p);
  // a drag on the background picks the layers its box touches (added to those picked with Shift or ⌘/Ctrl held);
  // the composition's graph stays open on them, and their shared values show in the layer list
  let base: string[] = [];
  let a: XY = { x: 0, y: 0 };
  const select = {
    hand: () => graphHand(),
    from: (at: XY, keys: Parameters<typeof howOf>[0]) => {
      base = howOf(keys) === 'only' ? [] : pickedLayers(tsxPick());
      a = at;
      compMarquee.set(rectOf(a, a));
    },
    to: (at: XY) => {
      const r = rectOf(a, at);
      compMarquee.set(r);
      pickTsx(layersPick([...base, ...compBoxesIn(r, graph().boxes, COMP_W, COMP_H).filter((id) => !base.includes(id))]));
    },
    done: () => compMarquee.set(null),
  };
  const curves = () =>
    graph().wires.flatMap((w) => {
      const a = at().get(w.from);
      const b = at().get(w.to);
      return a && b ? [{ w, a: { x: a.x + COMP_W, y: a.y + COMP_H / 2 }, b: { x: b.x, y: b.y + COMP_H / 2 } }] : [];
    });
  const isPicked = (w: CompWire) => {
    const p = compWire();
    return !!p && p.from === w.from && p.to === w.to && p.attr === w.attr;
  };
  /** While a wire is held: whether each other layer takes it as a parent or a matte. */
  const marks = () => {
    const h = held();
    if (!h) return null;
    return new Map(graph().boxes.map((b) => [b.id, b.id === h.from ? 'from' : asksFor(h.from, b.id).some((x) => 'set' in x.ask) ? 'takes' : 'refuses']));
  };
  const boxAt = (p: XY, not: string) =>
    graph().boxes.find((b) => b.id !== not && p.x >= b.x - DOT_HIT && p.x <= b.x + COMP_W && p.y >= b.y && p.y <= b.y + COMP_H)?.id ?? null;
  const near = (p: XY) => {
    let best: CompWire | null = null;
    let d = WIRE_HIT;
    for (const c of curves()) {
      const [p0, p1, p2, p3] = controls(c);
      for (let i = 0; i <= 32; i++) {
        const t = i / 32;
        const u = 1 - t;
        const x = u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x;
        const y = u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y;
        const e = Math.hypot(x - p.x, y - p.y);
        if (e < d) {
          d = e;
          best = c.w;
        }
      }
    }
    return best;
  };
  return (
    <Surface
      ctl={props.ctl}
      width={size().width}
      height={size().height + 120}
      select={select}
      onPress={(p) => {
        choosing.set(null);
        graphSaid.set(null);
        notePicked.set(null);
        compSectionPicked.set(null);
        attrMenu.set(null);
        compWire.set(near(p));
        if (tsxPick().kind === 'layers') pickTsx({ kind: 'none' });
      }}
    >
      <Canvas
        class="absolute inset-0"
        style={{ pointerEvents: 'none' }}
        draw={(cx) => {
          // each note's dashed line to the layers it is about, and the line held from a note's or a section's dot
          const l = noteLink();
          cx.strokeStyle = token('label-amber') as string;
          cx.lineWidth = 1.5;
          cx.setLineDash([4, 4]);
          for (const [p0, p1, p2, p3] of [...compAboutLines(extras().notes, graph().boxes), ...(l?.layer === '' ? [[l.a, l.a, l.at, l.at] as XY[]] : [])]) {
            cx.beginPath();
            cx.moveTo(p0!.x, p0!.y);
            cx.bezierCurveTo(p1!.x, p1!.y, p2!.x, p2!.y, p3!.x, p3!.y);
            cx.stroke();
          }
          for (const c of curves()) {
            const [p0, p1, p2, p3] = controls(c);
            const on = isPicked(c.w);
            cx.strokeStyle = (on ? token('primary') : token('label-pink')) as string;
            cx.lineWidth = on ? 3.5 : 1.75;
            cx.setLineDash([6, 4]);
            cx.beginPath();
            cx.moveTo(p0.x, p0.y);
            cx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
            cx.stroke();
          }
          const h = held();
          const a = h && at().get(h.from);
          if (h && a) {
            const [p0, p1, p2, p3] = controls({ a: { x: a.x + COMP_W, y: a.y + COMP_H / 2 }, b: h.at });
            cx.strokeStyle = (h.over && marks()?.get(h.over) === 'refuses' ? token('destructive') : token('primary')) as string;
            cx.lineWidth = 2.5;
            cx.setLineDash([]);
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
            accessibilityLabel={tr('graph.ref', wireLabel(c().w))}
            testID={`graph-ref-${c().w.from}-${c().w.to}-${c().w.attr}${isPicked(c().w) ? '-picked' : ''}`}
          />
        )}
      </Each>
      <If when={compMarquee()}>
        <View
          class="absolute rounded-(--radius-xs) bg-primary/10"
          style={{ left: compMarquee()!.x, top: compMarquee()!.y, width: compMarquee()!.w, height: compMarquee()!.h, pointerEvents: 'none' }}
          testID="graph-comp-marquee"
        />
      </If>
      <Each of={extras().frames} key={(f) => f.id}>
        {(f) => <CompSection frame={f()} part="under" ctl={props.ctl} over={over} />}
      </Each>
      <Each of={graph().boxes} key={(b) => b.id}>
        {(b) => {
          const mark = () => marks()?.get(b().id) ?? null;
          const picked = () => pickedLayers(tsxPick()).includes(b().id);
          let from: XY = { x: 0, y: 0 };
          const wire = drag(props.ctl, 'linking', {
            start: () => {
              from = { x: b().x + COMP_W, y: b().y + COMP_H / 2 };
              choosing.set(null);
              held.set({ from: b().id, at: from, over: null });
            },
            near: () => from,
            move: (d) => {
              const p = { x: from.x + d.x, y: from.y + d.y };
              held.set({ from: b().id, at: p, over: boxAt(p, b().id) });
            },
            end: () => {
              const h = held();
              held.set(null);
              const to = h?.over ? at().get(h.over) : undefined;
              // asked just under the layer it was let go on
              if (h && to) choosing.set({ from: h.from, to: to.id, at: { x: to.x, y: to.y + COMP_H + 8 } });
            },
            cancel: () => held.set(null),
          });
          return (
            <View style={{ position: 'absolute', left: b().x, top: b().y, width: COMP_W, height: COMP_H, opacity: mark() === 'refuses' ? 0.4 : 1 }}>
              <View
                role="button"
                onPress={(e) => {
                  // Shift adds the layer to those picked, ⌘/Ctrl takes it in or out; a press alone opens its graph
                  const how = howOf(e?.modifiers);
                  if (how !== 'only') return pickTsx(layersPick(nextSel(pickedLayers(tsxPick()), b().id, how)));
                  if (tsxOpen()?.tree.definitions?.[b().tag] && !secondPress('graph-instance:' + b().id) && (e?.clickCount ?? 1) < 2) {
                    compWire.set(null);
                    pickTsx(layersPick([b().id]));
                    return;
                  }
                  pickTsx({ kind: 'layer', layer: b().id });
                  reveal(b().id);
                }}
                accessibilityLabel={`${b().tag} ${b().id}`}
                class={`h-full gap-(--space-1) rounded-(--radius-lg) px-(--space-3) pt-(--space-2) ${picked() || mark() ? '' : 'hover:bg-accent'} ${mark() === 'takes' ? 'bg-tertiary-container' : mark() === 'from' || picked() ? 'bg-primary-container' : 'bg-surface-container-high'}`}
                testID={`graph-layer-${b().id}${mark() ? `-${mark()}` : picked() ? '-picked' : ''}`}
              >
                <View class="flex-row items-center gap-(--space-2)">
                  <Icon name={b().tag === 'Camera' ? cameraMark.icon : 'layers'} size={14} tone={b().tag === 'Camera' ? cameraMark.tone : 'muted-foreground'} />
                  <Text class={`flex-1 truncate ${LABEL} font-medium text-foreground`}>{b().id}</Text>
                  <If when={b().blend}>
                    <Text class={SMALL + ' text-muted-foreground'} testID={'graph-blend-' + b().id}>
                      {b().blend}
                    </Text>
                  </If>
                  <If
                    when={tsxOpen()?.tree.definitions?.[b().tag]}
                    else={
                      <Text class={SMALL + ' text-muted-foreground'}>
                        {b().tag === 'Camera' ? tr('timeline.add_camera') : b().nodes ? tr('preview.tsx_nodes', { n: b().nodes }) : tr('graph.own_picture')}
                      </Text>
                    }
                  >
                    <Press onPress={() => pickTsx({ kind: 'layer', layer: b().id })} accessibilityLabel={b().tag} testID={'graph-enter-' + b().id}>
                      <Text class={LABEL + ' text-primary'}>{b().tag + ' ›'}</Text>
                    </Press>
                  </If>
                </View>
              </View>
              {/* its parent and its matte, said in the box and chosen from a list: a wire from a dot does the same */}
              <View class="absolute flex-row gap-(--space-1)" style={{ left: 8, top: COMP_H - 34, width: COMP_W - 22 }}>
                <AttrChip layer={b().id} attr="parent" />
                <AttrChip layer={b().id} attr="matte" />
              </View>
              <View
                class="absolute rounded-(--radius-full) bg-label-pink"
                style={{ left: COMP_W - DOT / 2, top: COMP_H / 2 - DOT / 2, width: DOT, height: DOT, pointerEvents: 'none' }}
              />
              <View
                {...wire.props}
                class="absolute rounded-(--radius-full)"
                style={{ left: COMP_W - DOT_HIT / 2, top: COMP_H / 2 - DOT_HIT / 2, width: DOT_HIT, height: DOT_HIT, cursor: 'crosshair' }}
                accessibilityLabel={tr('graph.link_from', { node: b().id })}
                testID={`graph-comp-from-${b().id}`}
              />
            </View>
          );
        }}
      </Each>
      <Each of={extras().frames} key={(f) => f.id}>
        {(f) => <CompSection frame={f()} part="over" ctl={props.ctl} over={over} />}
      </Each>
      <Each of={extras().notes} key={(n) => n.id}>
        {(n) => <NoteView note={n()} shown={() => n()} layer={null} ctl={props.ctl} over={over} />}
      </Each>
      <If when={attrMenu()}>
        <AttrMenu ctl={props.ctl} layer={attrMenu()!.layer} attr={attrMenu()!.attr} at={attrMenu()!.at} />
      </If>
      <If when={choosing()}>
        <Choice ctl={props.ctl} from={choosing()!.from} to={choosing()!.to} at={choosing()!.at} />
      </If>
    </Surface>
  );
}

/** Where a wire was let go on a layer: the attributes it can write there, each with why not where it cannot. */
function position(ctl: ViewCtl, at: XY, w: number, h: number) {
  const z = ctl.zoom(),
    p = ctl.pan(),
    size = ctl.size();
  const x = (p.x + 4) / z,
    y = (p.y + 4) / z;
  const right = (p.x + size.width - 4) / z,
    bottom = (p.y + size.height - 4) / z;
  const width = Math.min(w, Math.max(1, right - x)),
    maxHeight = Math.min(h, Math.max(1, bottom - y));
  const above = at.y - COMP_H - 12 - maxHeight;
  return {
    left: Math.max(x, Math.min(right - width, at.x)),
    top: Math.max(y, at.y + maxHeight <= bottom ? at.y : above >= y ? above : bottom - maxHeight),
    width,
    maxHeight,
  };
}
function Choice(props: { ctl: ViewCtl; from: string; to: string; at: XY }) {
  const asks = () => asksFor(props.from, props.to);
  const pick = async (attr: CompAttr) => {
    const a = asks().find((x) => x.attr === attr)!.ask;
    choosing.set(null);
    if ('set' in a) await writeWire(a.set);
  };
  return (
    <View
      class="absolute gap-(--space-1) rounded-(--radius-lg) bg-surface-container-highest p-(--space-2)"
      style={position(props.ctl, props.at, 320, 260)}
      testID="graph-comp-choice"
    >
      <Scroll>
        <LayoutInputs el={compLayers(tsxOpen()!.tree).find((el) => el.id === props.to)!} from={props.from} close={() => choosing.set(null)} />
        <Each of={asks()} key={(x) => x.attr}>
          {(x) => (
            <Press
              onPress={() => void pick(x().attr)}
              disabled={'why' in x().ask}
              accessibilityLabel={tr(`graph.comp_set_${x().attr}`, { from: props.from, to: props.to })}
              class="rounded-(--radius) px-(--space-3) py-(--space-2) hover:bg-accent"
              testID={`graph-comp-set-${x().attr}`}
            >
              <Text class={`${LABEL} ${'why' in x().ask ? 'text-muted-foreground' : 'text-foreground'}`}>
                {tr(`graph.comp_set_${x().attr}`, { from: props.from, to: props.to })}
              </Text>
              <If when={'why' in x().ask || (x().ask as { replaces?: string }).replaces}>
                <Text class={`${SMALL} text-muted-foreground`}>
                  {'why' in x().ask ? (x().ask as { why: string }).why : tr('graph.comp_replaces', { was: (x().ask as { replaces?: string }).replaces ?? '' })}
                </Text>
              </If>
            </Press>
          )}
        </Each>
        <Press
          onPress={() => choosing.set(null)}
          accessibilityLabel={tr('graph.comp_cancel')}
          class="rounded-(--radius) px-(--space-3) py-(--space-2) hover:bg-accent"
          testID="graph-comp-cancel"
        >
          <Text class={`${LABEL} text-muted-foreground`}>{tr('graph.comp_cancel')}</Text>
        </Press>
      </Scroll>
    </View>
  );
}

/** A layer's parent or matte in its box: the layer it names, or 无; pressed, the list to choose another from. */
function AttrChip(props: { layer: string; attr: CompAttr }) {
  const now = () => compChoices(compLayers(tsxOpen()!.tree), props.layer, props.attr).find((c) => c.now)?.from ?? null;
  const open = () => attrMenu()?.layer === props.layer && attrMenu()?.attr === props.attr;
  return (
    <Press
      onPress={() => {
        choosing.set(null);
        if (open()) return attrMenu.set(null);
        const b = compGraph(tsxOpen()!.tree).boxes.find((x) => x.id === props.layer);
        if (b) attrMenu.set({ layer: props.layer, attr: props.attr, at: { x: b.x, y: b.y + COMP_H + 6 } });
      }}
      accessibilityLabel={tr(`graph.comp_${props.attr}_is`, { v: now() ?? tr('graph.comp_none') })}
      class={`h-6 min-w-0 flex-1 flex-row items-center gap-(--space-1) rounded-(--radius-full) px-(--space-2) ${open() ? 'bg-secondary-container' : 'bg-surface-container-highest hover:bg-accent'}`}
      testID={`graph-comp-${props.attr}-${props.layer}`}
    >
      <Text class={`${SMALL} text-muted-foreground`}>{tr(`graph.comp_${props.attr}`)}</Text>
      <Text
        class={`min-w-0 flex-1 truncate ${SMALL} ${now() ? 'text-foreground' : 'text-muted-foreground'}`}
        testID={`graph-comp-${props.attr}-${props.layer}-is-${now() ?? 'none'}`}
      >
        {now() ?? tr('graph.comp_none')}
      </Text>
      <Icon name="chevron-down" size={12} tone="muted-foreground" />
    </Press>
  );
}

/** The list under a layer's box: 无 and every other layer, the one now checked; a layer that cannot be it (a parent that
 * would loop) says why and cannot be chosen. Chosen, it is written once (set_tsx_attr). */
function AttrMenu(props: { ctl: ViewCtl; layer: string; attr: CompAttr; at: XY }) {
  const choices = () => compChoices(compLayers(tsxOpen()!.tree), props.layer, props.attr);
  const pick = async (c: ReturnType<typeof choices>[number]) => {
    attrMenu.set(null);
    if (c.set) await writeWire(c.set);
  };
  let list: ScrollRef | undefined;
  const cursor = signal<string | null | undefined>(undefined);
  const move = (step: number) => {
    const rows = choices();
    let index = rows.findIndex((c) => (cursor() === undefined ? c.now : c.from === cursor()));
    do {
      index += step;
    } while (rows[index]?.why);
    const row = rows[index];
    if (row) {
      cursor.set(row.from);
      const top = rows.slice(0, index).reduce((n, r) => n + (r.why ? 54 : 36), 0);
      list?.scrollTo({ y: Math.max(0, top - 36), animated: false });
    }
  };
  cleanup(
    keymap.bind(
      {
        up: () => move(-1),
        down: () => move(1),
        escape: () => attrMenu.set(null),
        enter: () => {
          const c = choices().find((c) => (cursor() === undefined ? c.now : c.from === cursor()));
          if (c && !c.why) void pick(c);
        },
      },
      { when: 'always', overFocused: true },
    ),
  );
  return (
    <View
      class="absolute gap-(--space-1) rounded-(--radius-lg) bg-surface-container-highest p-(--space-2) shadow-lg"
      style={position(props.ctl, props.at, 240, 50 + choices().length * 58)}
      testID={`graph-comp-menu-${props.attr}-${props.layer}`}
    >
      <Text class={`px-(--space-3) pt-(--space-1) ${SMALL} text-muted-foreground`}>{tr(`graph.comp_pick_${props.attr}`, { layer: props.layer })}</Text>
      <Scroll ref={(r) => (list = r)}>
        <Each of={choices()} key={(c) => c.from ?? ''}>
          {(c) => (
            <Press
              onPress={() => void pick(c())}
              disabled={!!c().why}
              accessibilityLabel={c().from ?? tr('graph.comp_none')}
              accessibilityState={{ selected: c().now }}
              class={`rounded-(--radius) px-(--space-3) py-(--space-2) ${cursor() === c().from ? 'bg-primary-container' : c().now ? 'bg-secondary-container' : 'hover:bg-accent'}`}
              testID={`graph-comp-pick-${props.attr}-${c().from ?? 'none'}`}
            >
              <View class="flex-row items-center gap-(--space-2)">
                <Text class={`flex-1 ${LABEL} ${c().why ? 'text-muted-foreground' : 'text-foreground'}`}>{c().from ?? tr('graph.comp_none')}</Text>
                <If when={c().now}>
                  <Icon name="check" size={14} tone="foreground" />
                </If>
              </View>
              <If when={c().why}>
                <Text class={`${SMALL} text-muted-foreground`}>{c().why}</Text>
              </If>
            </Press>
          )}
        </Each>
      </Scroll>
    </View>
  );
}
