// Cutting a composition element as footage is cut: which part of its picture shows (its crop, a rectangle dragged on the
// frame) and which stretch of its time plays (the element's start and end, dragged on the play bar, its `in` following
// the start so what plays stays where it was). Both are edits of the element (edit_elements), as an agent makes them;
// the crop keeps the picture's scale, so cropping shrinks the box around what stays, as After Effects' region of interest.
import { computed, effect, signal, untracked, View, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc, type Region } from '../api';
import { Hint, IconButton } from '../ui/button';
import { PRECISE, scrubCursor } from '../ui/cursors';
import { inContent } from '../ui/zoom';
import { composition, playhead, refresh, selection, timeline } from '../store';
import { frameRate } from './frame-rate';
import { here, perScope, scoped } from '../scope';
import { heldField } from './held-stage';
import { picksOf } from './feedback';
import { layerFocus } from './layer-focus';
import { fitOf, type Crop } from './crop-fit';

/** A composition element as the crop and trim tools read it: its props, its stretch, and the composition it shows. */
type Nested = {
  composition: string;
  element: string;
  props: Record<string, any>;
  /** Its box at the playhead (composition px), unturned: where the crop rectangle is drawn from. */
  box: Region | null;
  start: number;
  end: number;
  nested: { width: number; height: number; duration: number; fps: number };
};
/** The one composition element picked, read again after every edit. */
export const nestedPick = scoped<Nested | null>(null);
/** Whether the crop rectangle shows over the picked composition element. */
export const cropping = scoped(false);

/** The one element picked, when it shows another composition of the project (not a group nested inline). */
const pickedNested = () => {
  // one element: its pick, or the layer a selection names (an element at the top of a composition has no scene to pick it in)
  const s = selection();
  const picks = picksOf(s);
  const layer = picks.length === 1 ? picks[0]!.layer : !picks.length && s?.layer && !s.layers?.length ? s.layer : null;
  if (!layer || !composition()) return null;
  const track = timeline()?.tracks.find((t) => t.parts.some((p) => p.layer === layer));
  if (track?.type !== 'composition' || !track.composition) return null;
  const part = track.parts.find((p) => p.layer === layer)!;
  return { element: part.layer, nested: track.composition, start: part.start, end: part.end };
};

/** The newest read of the pick: a crop or trim just written is held until it is in, or the rectangle and the stretch
 * would show the old ones in between. */
const reading = perScope(() => ({ last: Promise.resolve() }));

/** Reads the picked composition element again (its props, and the composition it shows), after every refresh. The pick
 * is followed by what names it (`key`), not by the whole selection: the selection changes on every move while the
 * feedback toolbar's start or end chip is dragged, and each change asked for two timelines (41 of each in one drag). */
function load(w: ReturnType<typeof here>, key: () => string) {
  key();
  timeline();
  const p = untracked(pickedNested),
    name = untracked(composition);
  // while the crop rectangle shows, its box follows the playhead
  const t = cropping() ? playhead() : untracked(playhead);
  if (!p) {
    untracked(() => {
      nestedPick.set(null);
      cropping.set(false);
    });
    return;
  }
  reading(w).last = Promise.all([
    rpc('timeline', { composition: name, element: p.element, t: +t.toFixed(3) }, w),
    rpc('timeline', { composition: p.nested }, w),
  ])
    .then(([el, n]) =>
      w.run(() => {
        if (untracked(composition) !== name || !('at' in el) || !('element' in el.element)) return;
        nestedPick.set({
          composition: name,
          element: p.element,
          props: el.element.element.props ?? {},
          box: el.at.elements.find((x) => x.element === p.element)?.box ?? null,
          start: p.start,
          end: p.end,
          nested: { width: n.width, height: n.height, duration: n.duration, fps: n.fps },
        });
      }),
    )
    .catch(() => w.run(() => nestedPick.set(null)));
}

/** The crop switch for the selection toolbar: there while one composition element is picked. */
export function CropToggle() {
  const w = here();
  const key = computed(() => {
    const p = pickedNested();
    return p ? [composition(), p.element, p.nested, p.start, p.end].join('\n') : '';
  });
  effect(() => load(w, key));
  return (
    <If when={nestedPick()}>
      <IconButton icon="crop" label={tr('preview.crop')} size="sm" selected={cropping()} onPress={() => cropping.update((v) => !v)} testID="toolbar-crop" />
    </If>
  );
}

/** The picture's place in the frame: where its point (X, Y) is drawn, and back. */
function placement(c: Nested, b: Region) {
  const { width: W, height: H } = c.nested;
  const own = fitOf(c.props, 0, 0, W, H).crop ?? { w: W, h: H };
  const bw = Number(c.props.w) || own.w,
    bh = Number(c.props.h) || own.h;
  const f = fitOf(c.props, bw, bh, W, H);
  const s = b.w / bw;
  return {
    W,
    H,
    f,
    toFrame: (X: number, Y: number) => ({ x: b.x + (f.ox + X * f.sx) * s, y: b.y + (f.oy + Y * f.sy) * s }),
    toPicture: (x: number, y: number) => ({ X: ((x - b.x) / s - f.ox) / f.sx, Y: ((y - b.y) / s - f.oy) / f.sy }),
  };
}

/** The handles: four edges and four corners, each moving the sides it names. */
const HANDLES: { id: string; l?: 1; r?: 1; t?: 1; b?: 1 }[] = [
  { id: 'tl', l: 1, t: 1 },
  { id: 't', t: 1 },
  { id: 'tr', r: 1, t: 1 },
  { id: 'r', r: 1 },
  { id: 'br', r: 1, b: 1 },
  { id: 'b', b: 1 },
  { id: 'bl', l: 1, b: 1 },
  { id: 'l', l: 1 },
];
/** A handle's square (pt) and the least crop a drag leaves (picture px). */
const KNOB = 10;
const LEAST = 4;

/**
 * The crop rectangle over the picked composition element, on the frame `k` points per composition pixel: the part of
 * its picture that shows, with a handle on each edge and corner. A drag moves those sides, out as far as the whole
 * picture; let go, the element is cropped there and its box shrinks or grows around it, so nothing else moves.
 */
export function CropFrame(props: { k: number }) {
  // the crop as dragged, in picture px, while a handle is held
  const held = signal<Crop | null>(null);
  const now = computed(() => {
    const c = nestedPick(),
      b = c?.box;
    if (!c || !b || !cropping()) return null;
    const P = placement(c, b);
    const crop = held() ?? P.f.crop ?? { x: 0, y: 0, w: P.W, h: P.H };
    const a = P.toFrame(crop.x, crop.y),
      z = P.toFrame(crop.x + crop.w, crop.y + crop.h);
    return { c, b, P, crop, rect: { x: a.x * props.k, y: a.y * props.k, w: (z.x - a.x) * props.k, h: (z.y - a.y) * props.k } };
  });
  const cropGesture = (n: NonNullable<ReturnType<typeof now>>) =>
    heldField<Crop>(
      'crop:' + n.c.element,
      () => start,
      held.set,
      (crop) => ({ $timeline: { edit: 'media', element: n.c.element, props: cropPlacement(n.c, n.b, crop).props } }),
      async (crop) => {
        await saveCrop(n.c, n.b, crop);
        return true;
      },
    );
  let gesture: ReturnType<typeof cropGesture> | undefined;
  let from = { x: 0, y: 0 },
    start: Crop = { x: 0, y: 0, w: 0, h: 0 };
  const drag = (h: (typeof HANDLES)[number]) => ({
    onStartShouldSetResponder: () => true,
    onResponderGrant: (e: GestureResponderEvent) => {
      const p = inContent(e);
      from = { x: p.pageX, y: p.pageY };
      const n = now()!;
      start = { ...n.crop };
      gesture = cropGesture(n);
      held.set(start);
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const n = now();
      if (!n) return;
      const p = inContent(e);
      // the pointer's travel, in picture px
      const o = n.P.toPicture(0, 0),
        d = n.P.toPicture((p.pageX - from.x) / props.k, (p.pageY - from.y) / props.k);
      const dx = d.X - o.X,
        dy = d.Y - o.Y;
      let x0 = start.x,
        y0 = start.y,
        x1 = start.x + start.w,
        y1 = start.y + start.h;
      if (h.l) x0 = Math.max(0, Math.min(x1 - LEAST, x0 + dx));
      if (h.r) x1 = Math.min(n.P.W, Math.max(x0 + LEAST, x1 + dx));
      if (h.t) y0 = Math.max(0, Math.min(y1 - LEAST, y0 + dy));
      if (h.b) y1 = Math.min(n.P.H, Math.max(y0 + LEAST, y1 + dy));
      gesture?.move({ x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) });
    },
    onResponderRelease: () => {
      if (held() === start) held.set(null);
      void gesture?.commit();
      gesture = undefined;
    },
    onResponderTerminate: () => {
      gesture?.cancel();
      gesture = undefined;
      held.set(null);
    },
  });
  return (
    <If when={now()}>
      <View class="absolute inset-0" style={{ pointerEvents: 'box-none' }} testID="crop-frame">
        {/* the region that stays: a solid 2 pt edge and nothing inside, as the marquee */}
        <View
          class="absolute"
          style={{ left: now()!.rect.x, top: now()!.rect.y, width: now()!.rect.w, height: now()!.rect.h, pointerEvents: 'none' }}
          testID="crop-rect"
        >
          <View class="absolute inset-x-0 top-0 h-0.5 bg-primary" />
          <View class="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
          <View class="absolute inset-y-0 left-0 w-0.5 bg-primary" />
          <View class="absolute inset-y-0 right-0 w-0.5 bg-primary" />
        </View>
        {HANDLES.map((h) => {
          const r = () => now()!.rect;
          const x = () => (h.l ? r().x : h.r ? r().x + r().w : r().x + r().w / 2);
          const y = () => (h.t ? r().y : h.b ? r().y + r().h : r().y + r().h / 2);
          return (
            <View
              class="absolute rounded-(--radius-sm) bg-primary"
              style={{ left: x() - KNOB / 2, top: y() - KNOB / 2, width: KNOB, height: KNOB, cursor: PRECISE }}
              tooltip={<Hint>{tr('preview.crop_hint')}</Hint>}
              {...drag(h)}
              testID={`crop-${h.id}`}
            />
          );
        })}
      </View>
    </If>
  );
}

/** Crops the element to `crop` (picture px), keeping the picture's scale and place: its box becomes the crop's size. */
function cropPlacement(c: Nested, drawn: Region, crop: Crop) {
  const P = placement(c, drawn);
  const whole = crop.x <= 0 && crop.y <= 0 && crop.w >= P.W && crop.h >= P.H;
  const a = P.toFrame(crop.x, crop.y),
    z = P.toFrame(crop.x + crop.w, crop.y + crop.h);
  // the box's centre moves with the part that stays; x and y are the element's centre
  const dx = (a.x + z.x) / 2 - (drawn.x + drawn.w / 2),
    dy = (a.y + z.y) / 2 - (drawn.y + drawn.h / 2);
  const props = {
    crop: whole ? null : crop,
    w: +(crop.w * P.f.sx).toFixed(2),
    h: +(crop.h * P.f.sy).toFixed(2),
    x: +(Number(c.props.x ?? 0) + dx).toFixed(2),
    y: +(Number(c.props.y ?? 0) + dy).toFixed(2),
  };
  return { a, z, props };
}
export async function saveCrop(c: Nested, drawn: Region, crop: Crop) {
  const { a, z, props } = cropPlacement(c, drawn, crop);
  const w = here();
  await rpc('edit_elements', { composition: c.composition, elements: [{ element: c.element, props }] }, w);
  // the pick's outline is the part that stays, until the stage draws it again
  w.run(() => {
    const s = selection();
    if (s?.layer === c.element) selection.set({ ...s, box: { x: a.x, y: a.y, w: z.x - a.x, h: z.y - a.y } });
  });
  await w.run(refresh);
  await reading(w).last;
}

/** The least a trimmed element keeps (s). */
const MIN_LEN = 0.1;

/**
 * The picked composition element's stretch on the play bar (`from` to `to`, the bar's own range), with a handle at
 * each end: the start's trims its head (its `in` moves with it, so what plays stays at the same moments), the end's
 * its tail, no further than the nested composition has to play unless it loops or holds. Under the track, so the track
 * stays a scrub surface and the ticks stay over it.
 */
export function TrimBar(props: { from: number; to: number }) {
  const width = signal(0);
  const held = signal<{ start: number; end: number; which: 'start' | 'end' } | null>(null);
  const span = () => {
    const h = held(),
      c = nestedPick();
    // a layer's tab of this very element: its bar is the element's stretch already, nothing to trim on it
    if (!c || (layerFocus()?.layer === c.element && !h)) return null;
    const s = h ?? { start: c.start, end: c.end, which: null };
    // off the bar altogether: nothing of it to draw
    return s.end <= props.from || s.start >= props.to ? null : s;
  };
  // on the bar's track, never past its ends: an end beyond the bar (a layer's tab shows a stretch of the composition) is drawn at the bar's end
  const x = (t: number) => ((Math.max(props.from, Math.min(props.to, t)) - props.from) / (props.to - props.from || 1)) * width();
  /** Whether an end of the stretch is on the bar, so its handle shows. */
  const onBar = (t: number) => t >= props.from - 1e-6 && t <= props.to + 1 / 30 + 1e-6;
  const trimGesture = (c: Nested, which: 'start' | 'end') =>
    heldField<NonNullable<ReturnType<typeof held>>>(
      'trim:' + c.element,
      () => ({ start: c.start, end: c.end, which }),
      held.set,
      (h) => ({ $timeline: { edit: 'media', ...trimEntry(c, h.start, h.end) } }),
      async (h) => {
        await saveTrim(c, h.start, h.end);
        return true;
      },
    );
  let gesture: ReturnType<typeof trimGesture> | undefined;
  let x0 = 0;
  const drag = (which: 'start' | 'end') => ({
    onStartShouldSetResponder: () => true,
    onResponderGrant: (e: GestureResponderEvent) => {
      const c = nestedPick()!;
      x0 = inContent(e).pageX;
      gesture = trimGesture(c, which);
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const c = nestedPick();
      if (!c) return;
      const fps = frameRate();
      const on = (t: number) => Math.round(t * fps) / fps;
      const dt = ((inContent(e).pageX - x0) / Math.max(1, width())) * (props.to - props.from);
      const rate = c.props.rate === undefined ? 1 : Number(c.props.rate);
      const inAt = Number(c.props.in) || 0;
      const endless = !!(c.props.loop || c.props.hold);
      if (which === 'start') {
        // no earlier than its own start (in 0), no later than just before its end
        const t = on(Math.max(c.start - inAt / rate, 0, Math.min(c.end - MIN_LEN, c.start + dt)));
        gesture?.move({ start: t, end: c.end, which });
        playhead.set(t);
      } else {
        const last = endless ? (timeline()?.duration ?? c.end) : c.start + (c.nested.duration - inAt) / rate;
        const t = on(Math.min(last, timeline()?.duration ?? last, Math.max(c.start + MIN_LEN, c.end + dt)));
        gesture?.move({ start: c.start, end: t, which });
        playhead.set(t - 1 / fps);
      }
    },
    onResponderRelease: () => {
      void gesture?.commit();
      gesture = undefined;
    },
    onResponderTerminate: () => {
      gesture?.cancel();
      gesture = undefined;
    },
  });
  return (
    <If when={span()}>
      <View
        class="absolute inset-x-0 bottom-0"
        style={{ height: KNOB, pointerEvents: 'box-none', overflow: 'hidden' }}
        onLayout={(e) => width.set(e.bounds.size.width)}
        testID="trim-bar"
      >
        <View
          class="absolute rounded-(--radius-full) bg-primary/25"
          style={{ left: x(span()!.start), width: Math.max(0, x(span()!.end) - x(span()!.start)), top: KNOB / 2 - 2, height: 4, pointerEvents: 'none' }}
          testID="trim-span"
        />
        {(['start', 'end'] as const).map((which) => (
          <If when={onBar(span()![which])}>
            <View
              class="absolute items-center justify-center"
              style={{
                left: Math.max(0, Math.min(width() - KNOB, x(span()![which]) - KNOB / 2)),
                top: 0,
                width: KNOB,
                height: KNOB,
                cursor: scrubCursor(held()?.which === which),
              }}
              tooltip={<Hint>{tr(which === 'start' ? 'preview.trim_in' : 'preview.trim_out')}</Hint>}
              {...drag(which)}
              testID={`trim-${which}`}
            >
              <View class="h-full w-1 rounded-(--radius-full) bg-primary" />
            </View>
          </If>
        ))}
      </View>
    </If>
  );
}

/** Trims the element to start–end on its composition's clock; a new start moves its `in` by as much, at its rate. */
function trimEntry(c: Nested, start: number, end: number) {
  const rate = c.props.rate === undefined ? 1 : Number(c.props.rate);
  const inAt = Math.max(0, (Number(c.props.in) || 0) + (start - c.start) * rate);
  return { element: c.element, start: +start.toFixed(3), end: +end.toFixed(3), ...(start !== c.start ? { props: { in: +inAt.toFixed(3) } } : {}) };
}
export async function saveTrim(c: Nested, start: number, end: number) {
  const entry = trimEntry(c, start, end);
  const w = here();
  await rpc('edit_elements', { composition: c.composition, elements: [entry] }, w);
  await w.run(refresh);
  await reading(w).last;
}
