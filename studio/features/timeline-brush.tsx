// Comment mode on the timeline: press and drag to brush a stretch (WeftCut's marquee, on time only) across as many
// tracks as the drag covers, the tracks scrolling under it, while the preview follows the pointer; the lanes, the
// ruler and the brush's handles it draws on. Split from timeline.tsx.
import { inContent } from '../ui/zoom';
import { computed, Text, untracked, View, type JSX, type ScrollRef } from 'nsh';
import { type Timeline } from '../api';
import { playhead, selection, timeline, duration, type ElementPick } from '../store';
import { beforeShift, spans } from './compare';
import { spot, type Point } from '../ui/spot';
import { adds, clickLayer, pickedHere, openLayer, secondPress, seek, setEnd, span } from './feedback';
import { t as tr } from 'nsh/i18n';
import { bind, here, perScope, scoped } from '../scope';
import { partsOf, shownRows } from './timeline-rows';
import { HEAD, ROW, extent, label, left, pps, ticks } from './timeline-view';

// ---- comment mode: press and drag to brush a stretch (WeftCut's marquee, on time only); the preview follows the pointer
export const GAP = 4; // mb-(--space-1) under every lane
export const PART_TOP = 4; // top-(--space-2): an element's block sits this far into its track's row
export type Part = Timeline['tracks'][number]['parts'][number] & { track: string };
export type At = { pageX: number; pageY: number };
export type Brush = {
  x0: number;
  y0: number;
  t0: number;
  track?: number;
  dy0: number;
  /** How far the tracks were scrolled when the press went down: rows that scroll under a still pointer count too. */
  sy0: number;
  at: At;
  part?: Part;
  moved: boolean;
  adding: boolean;
  /** What was picked when the press went down: a brush with Shift (or Command) adds what it touches to it. */
  before: ElementPick[];
};
/** A window's timeline as drawn and held: each track row (y and height), the brush in progress, the tracks' scroll view
 * and its sizes, the edge scroll's frame, and where a scrub went down. */
export const drawn = perScope(() => ({
  rows: [] as { y: number; h: number }[],
  brush: null as Brush | null,
  tracksRef: undefined as ScrollRef | undefined,
  tracksView: { h: 0, content: 0 },
  edgeRaf: undefined as ReturnType<typeof setTimeout> | number | undefined,
  scrubFrom: { x: 0, page: 0 },
}));

// ---- the tracks scroll under a brush: by the wheel while the pointer holds, or by themselves when it nears an edge
/** How far the tracks are scrolled down (px). */
export const scrollY = scoped(0);
/** A press is down on the tracks (a brush or a tap): what floats over the window keeps out of its way meanwhile. */
export const brushing = scoped(false);
export const EDGE = 32; // px from the top or bottom of the tracks where a brush starts scrolling them
export const EDGE_SPEED = 14; // px a frame at the very edge (and past it)
export const nextFrame = (f: () => void) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(f) : setTimeout(f, 16));
export const stopFrame = (h: ReturnType<typeof setTimeout> | number) =>
  typeof cancelAnimationFrame === 'function' && typeof h === 'number' ? cancelAnimationFrame(h) : clearTimeout(h as ReturnType<typeof setTimeout>);
export function scrollTracks(y: number) {
  const v = Math.max(0, Math.min(Math.max(0, drawn().tracksView.content - drawn().tracksView.h), y));
  if (v === untracked(scrollY)) return false;
  drawn().tracksRef?.scrollTo({ y: v, animated: false });
  scrollY.set(v);
  return true;
}
/** The tracks scrolled (the wheel, or an edge): the rows under the held pointer changed, so the brush follows them. */
export function onTracksScroll(y: number) {
  if (y === untracked(scrollY)) return;
  scrollY.set(y);
  const b = drawn().brush;
  if (b) brushMove(b.at);
}
/** Pixels a frame the tracks scroll for a pointer at y (in the tracks' viewport): nearer the edge, faster. */
export function edgeStep(y: number, h: number, edge = EDGE, max = EDGE_SPEED) {
  if (h <= edge * 2) return 0;
  if (y < edge) return -Math.ceil(max * Math.min(1, (edge - y) / edge));
  if (y > h - edge) return Math.ceil(max * Math.min(1, (y - (h - edge)) / edge));
  return 0;
}
export function edgeScroll() {
  drawn().edgeRaf = undefined;
  const b = drawn().brush;
  if (!b?.moved || b.track === undefined || !drawn().rows[b.track]) return;
  const y = pointerRow(b, b.at) - untracked(scrollY);
  const step = edgeStep(y, drawn().tracksView.h);
  if (!step || !scrollTracks(untracked(scrollY) + step)) return;
  brushMove(b.at, true);
  const w = here();
  drawn().edgeRaf = nextFrame(() => w.run(edgeScroll));
}
/** Where the pointer is in the tracks' content (px from the first track's top): the press, its travel, and the scroll since. */
export const pointerRow = (b: Brush, e: At) => drawn().rows[b.track!].y + b.dy0 + (e.pageY - b.y0) + (untracked(scrollY) - b.sy0);

export const fps = () => timeline()?.fps ?? 30;
/** Frame-exact: a mark names the frame a person saw. */
export const snap = (t: number) => {
  const d = duration();
  return +(Math.round(Math.max(0, Math.min(d, t)) * fps()) / fps()).toFixed(4);
};
export const rowAt = (y: number) => {
  if (!drawn().rows.length) return undefined;
  const i = drawn().rows.findIndex((r) => y < r.y + r.h);
  return i < 0 ? drawn().rows.length - 1 : Math.max(0, i);
};
export function brushStart(
  e: { pageX: number; pageY: number; locationY: number; modifiers?: { shift: boolean; platform: boolean } },
  t: number,
  track?: number,
  part?: Part,
) {
  // a brush or a tap picks anew or adds to what is picked, as the pick mode says (Shift or Command adds either way), so
  // one selection can gather elements from anywhere in the film while the timeline scrolls; a tap on nothing (or
  // Escape) lets it all go
  const adding = adds(e.modifiers);
  // a press on an element's block is measured from its row's top, as one on the row itself
  const dy0 = e.locationY + (part ? PART_TOP : 0);
  brushing.set(true);
  drawn().brush = {
    x0: e.pageX,
    y0: e.pageY,
    t0: snap(t),
    track,
    dy0,
    sy0: untracked(scrollY),
    at: { pageX: e.pageX, pageY: e.pageY },
    part,
    moved: false,
    adding,
    before: adding ? pickedHere() : [],
  };
}
export function brushMove(e: At, fromEdge = false) {
  const b = drawn().brush;
  const tl = timeline();
  if (!b || !tl) return;
  b.at = { pageX: e.pageX, pageY: e.pageY };
  const dx = e.pageX - b.x0,
    dy = e.pageY - b.y0 + (untracked(scrollY) - b.sy0);
  if (!b.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
  b.moved = true;
  const t = snap(b.t0 + dx / pps());
  const from = Math.min(b.t0, t),
    to = Math.max(b.t0, t);
  const r1 = b.track !== undefined && drawn().rows[b.track] ? (rowAt(pointerRow(b, e)) ?? b.track) : undefined;
  if (b.part && r1 === b.track) {
    // inside one element: part of its time
    const p = b.part;
    const f = Math.max(from, p.start),
      g = Math.min(to, p.end);
    selection.set({ scope: 'layer', scene: p.scene, layer: p.layer, track: p.track, from: f, to: Math.max(f, g), label: tr('pick.layer', { name: p.layer }) });
  } else if (to > from) {
    // a stretch of the film, and every element the brush touches: on the tracks it covers, on screen for any of it
    const lo = Math.min(b.track ?? -1, r1 ?? -1),
      hi = Math.max(b.track ?? -1, r1 ?? -1);
    const touched: ElementPick[] =
      lo < 0
        ? []
        : shownRows()
            .slice(lo, hi + 1)
            .flatMap(partsOf)
            .filter((p) => p.start < to && p.end > from)
            .map((p) => ({ scene: p.scene, layer: p.layer }));
    const picks = [...b.before];
    for (const k of touched) if (!picks.some((x) => x.scene === k.scene && x.layer === k.layer)) picks.push(k);
    const layers = [...new Set(picks.map((k) => k.layer))];
    selection.set({
      scope: 'range',
      from,
      to,
      ...(layers.length ? { layers, picks, scene: picks[0]!.scene } : {}),
      label: layers.length ? `${tr('pick.range')} · ${layers.join(' ')}` : tr('pick.range'),
    });
  }
  seek(t);
  // near the top or bottom of the tracks, keep scrolling them while the pointer stays there
  if (!fromEdge && drawn().edgeRaf === undefined && b.track !== undefined) edgeScroll();
}
export function brushEnd() {
  const b = drawn().brush;
  drawn().brush = null;
  brushing.set(false);
  const raf = drawn().edgeRaf;
  if (raf !== undefined) stopFrame(raf);
  drawn().edgeRaf = undefined;
  if (!b || b.moved) return;
  // a tap: on an element, pick it (anew, or added) or let it go (twice, open it in a tab); anywhere else, let the
  // selection go; either way, see that frame
  if (b.part && secondPress(`part:${b.part.scene}/${b.part.layer}`)) return openLayer(b.part.scene, b.part.layer);
  else if (b.part) clickLayer(b.part.scene, b.part.layer, undefined, b.adding);
  else selection.set(null);
  seek(b.t0);
}

/** A track row the brushed stretch takes layers from: its band is stronger than on the rows it only passes. */
export const brushed = (track?: number) => {
  const s = selection();
  const r = track === undefined ? undefined : shownRows()[track];
  return !!r && (s?.scope === 'range' || (s?.scope === 'frame' && !!s.region)) && !!s.layers?.length && partsOf(r).some((p) => s.layers!.includes(p.layer));
};

export function Lane(props: {
  row: string;
  children?: JSX.Element | JSX.Element[] | null;
  testID?: string;
  scrub?: (x: number) => void;
  label?: string;
  /** A track's row, counted from the first track: a brush started here takes the layers of the rows it covers. */
  track?: number;
  /** A height of its own (pixels), for a lane that grows (feedback that stacks into rows). */
  height?: number;
}) {
  // a scrub follows the pointer from where it went down: locationX stays in the view the finger went down on, so after
  // the first point it is the pointer's travel (pageX) that moves the playhead, not where it is now over whichever mark
  // or label lies under it
  const grant = (e: Point) => {
    if (!props.scrub) return brushStart(e, e.locationX / pps(), props.track);
    drawn().scrubFrom = { x: e.locationX, page: e.pageX };
    props.scrub(e.locationX);
  };
  const move = (e: Point) => (props.scrub ? props.scrub(drawn().scrubFrom.x + e.pageX - drawn().scrubFrom.page) : brushMove(e));
  return (
    <View
      style={props.height !== undefined ? { height: props.height } : undefined}
      class={`${props.row} relative mb-(--space-1) overflow-hidden bg-surface-container-lowest`}
      ref={spot(props.testID)}
      testID={props.testID}
      onLayout={props.track !== undefined ? bind((e) => (drawn().rows[props.track!] = { y: e.bounds.origin.y, h: e.bounds.size.height + GAP })) : undefined}
    >
      <View
        class="absolute inset-y-0"
        style={{ left: -left() * pps(), width: extent() }}
        // the guide drags here with these same handlers (its pointer brushes a stretch the way a hand does)
        ref={spot(props.testID && `${props.testID}-body`, undefined, { drag: { grant, move, release: () => !props.scrub && brushEnd() } })}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => grant(inContent(e))}
        onResponderMove={(e) => move(inContent(e))}
        onResponderRelease={props.scrub ? undefined : brushEnd}
        onResponderTerminate={props.scrub ? undefined : brushEnd}
        accessibilityLabel={props.label}
      >
        <If when={span().to > span().from}>
          <View
            class={`absolute top-0 bottom-0 ${brushed(props.track) ? 'bg-primary/25' : 'bg-primary/10'}`}
            style={{ left: span().from * pps(), width: (span().to - span().from) * pps(), pointerEvents: 'none' }}
          />
        </If>
        {props.children}
      </View>
    </View>
  );
}

/** A compare tab on a whole step: where its changes lie on one side, a bar on a lane of its own (before over after), so
 * a stretch that moved, grew or shrank (3 to 10 s before, 2 to 20 s after) reads at a glance. The before side's bar is
 * where it plays on the one playhead (shifted when the changes are lined up). Press and drag to scrub, as on the ruler. */
export function Span(props: { side: 'before' | 'after'; pps: number; d: number }) {
  const at = (x: number) => seek(Math.max(0, Math.min(props.d - 1 / 30, x / props.pps)));
  const s = computed(() => spans()[props.side]);
  const shift = () => (props.side === 'before' ? beforeShift() : 0);
  const text = () => `${s()!.from.toFixed(1)}–${s()!.to.toFixed(1)} s`;
  return (
    <Lane row={ROW.lane} scrub={at} label={tr(props.side === 'before' ? 'compare.span_before' : 'compare.span_after')} testID={`compare-span-${props.side}`}>
      <If when={s()}>
        <View
          class={`absolute top-(--space-1) bottom-(--space-1) justify-center overflow-hidden rounded-(--radius-sm) px-(--space-2) ${props.side === 'before' ? 'bg-surface-container-highest' : 'bg-primary-container'}`}
          style={{ left: (s()!.from - shift()) * props.pps, width: Math.max(2, (s()!.to - s()!.from) * props.pps), pointerEvents: 'none' }}
          testID={`span-${props.side}`}
        >
          <Text
            class={`truncate tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) ${props.side === 'before' ? 'text-muted-foreground' : 'text-on-primary-container'}`}
          >
            {text()}
          </Text>
        </View>
      </If>
    </Lane>
  );
}

export function Ruler(props: { pps: number; d: number; tl: Timeline }) {
  const r = computed(() => ticks(props.d, props.pps));
  const at = (x: number) => seek(Math.min(props.d - 1 / 30, x / props.pps));
  return (
    <Lane row={ROW.ruler} scrub={at} label={tr('timeline.ruler')} testID="ruler">
      {r().out.map((k) => (
        <>
          <View
            class={`absolute bottom-0 w-px ${k.major ? 'h-3 bg-muted-foreground/60' : 'h-1.5 bg-muted-foreground/25'}`}
            style={{ left: k.x, pointerEvents: 'none' }}
          />
          {k.major ? (
            <Text
              class="absolute bottom-(--space-1) text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground"
              style={{ left: k.x + 4, pointerEvents: 'none' }}
            >
              {label(k.t, r().major)}
            </Text>
          ) : null}
        </>
      ))}
      <View
        class="absolute top-0 h-2.5 w-2.5 rounded-b-(--radius-sm) bg-destructive"
        style={{ left: playhead() * props.pps - HEAD / 2, pointerEvents: 'none' }}
        testID="playhead"
      />
      <If when={selection()}>
        <Handle end="from" />
        <Handle end="to" />
      </If>
    </Lane>
  );
}

/** One end of the selection's stretch on the ruler: drag it and the preview follows, so the end lands on the frame
 * where the problem starts or stops. */
export function Handle(props: { end: 'from' | 'to' }) {
  let x0 = 0;
  let t0 = 0;
  return (
    <View
      class={`absolute top-0 bottom-0 w-3 items-center ${props.end === 'from' ? '-ml-(--space-4)' : ''}`}
      style={{ left: span()[props.end] * pps() }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => {
        x0 = inContent(e).pageX;
        t0 = span()[props.end];
      }}
      onResponderMove={(e) => setEnd(props.end, t0 + (inContent(e).pageX - x0) / pps())}
      accessibilityLabel={props.end === 'from' ? tr('timeline.from') : tr('timeline.to')}
      testID={`range-${props.end}`}
    >
      <View class={`h-full w-1.5 bg-primary ${props.end === 'from' ? 'rounded-l-(--radius-sm)' : 'rounded-r-(--radius-sm)'}`} />
    </View>
  );
}
