// What an element found by the palette looks like as a picture: cut from a frame of its composition, as the selection
// toolbar's cards cut it (nearby.tsx), at the moment it opens on (half a second into its stretch), fitted into the
// card's picture box with what is around it showing. The frame, the element's box on it and the composition's size are
// asked for once per element and theme and kept; until they are in, or when the element is not drawn then, the card
// shows its kind's icon (or the whole frame when only its box is missing).
import { Image, signal, View, type JSX } from 'nsh';
import { op, outUrl, viewable, type Region } from '../api';
import { mode } from '../store';
import { here, perScope, scoped } from '../scope';
import { ask } from './library-cover';
import { PICTURE_RADIUS } from './library-tile';

/** An element as the search operation finds it: its composition, its id, the nested composition it is in, and its
 * stretch on the composition's clock ("5.333–8s"). */
export type FoundElement = {
  composition: string;
  id: string;
  in?: string;
  time?: string;
};
type Shot = { url: string; box?: Region; w: number; h: number };

/** How far into its stretch the picture is taken: where the palette opens it (open-element.ts). */
const LAND_S = 0.5;
/** The share of the picture box the element fills at most, so what is around it shows. */
const FILL = 0.8;

/** The moment to draw it at: half a second into its stretch, or its middle when that is shorter. */
export function momentOf(time?: string): number {
  const m = time?.match(/^(-?[\d.]+)\s*[–-]\s*(-?[\d.]+)/);
  if (!m) return 0;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return +Math.min(a + LAND_S, (a + b) / 2).toFixed(3);
}

/** Where the frame sits in a `box` sized picture box so the element's box is fitted and centred: never larger than the
 * still's own pixels (so it stays sharp), never smaller than the whole frame fitted (an element as big as the frame
 * shows the frame). */
export function fitOf(el: Region, frame: { w: number; h: number }, box: { w: number; h: number }) {
  const k = Math.min((box.w * FILL) / Math.max(1, el.w), (box.h * FILL) / Math.max(1, el.h), 1);
  const s = Math.max(k, Math.min(box.w / frame.w, box.h / frame.h));
  return {
    position: 'absolute' as const,
    width: frame.w * s,
    height: frame.h * s,
    left: (box.w - el.w * s) / 2 - el.x * s,
    top: (box.h - el.h * s) / 2 - el.y * s,
  };
}

/** The key an element's picture is kept under (wantSoon takes it). */
export const elementFrameKey = (e: FoundElement) => `element:${e.composition}#${e.in ?? ''}#${e.id}@${momentOf(e.time)}:${mode()}`;
const shots = scoped<Record<string, Shot | null>>({});
const asked = perScope(() => new Set<string>());

/** An element's frame and box (asked for the first time this is read; undefined until it is in, null when it has none). */
export function shotOf(e: FoundElement): Shot | null | undefined {
  const k = elementFrameKey(e);
  const got = shots()[k];
  if (got !== undefined || asked().has(k)) return got;
  asked().add(k);
  const w = here();
  const theme = mode();
  const t = momentOf(e.time);
  const keep = (s: Shot | null) => w.run(() => shots.set({ ...shots(), [k]: s }));
  ask(k, () =>
    Promise.all([
      op<{ width: number; height: number }>('timeline', { composition: e.composition }, w),
      op<{ elements: { element: string; in?: string; box: Region }[] }>('elements_at', { composition: e.composition, t }, w).catch(() => ({ elements: [] })),
      op<{ file: string }[]>('still', { composition: e.composition, theme, t: [t] }, w),
    ])
      .then(([tl, at, still]) => {
        const on = at.elements.filter((x) => x.element === e.id);
        const box = (on.find((x) => !e.in || x.in === e.in) ?? on[0])?.box;
        keep(
          still[0]
            ? {
                url: outUrl(still[0].file),
                w: tl.width,
                h: tl.height,
                ...(box ? { box } : {}),
              }
            : null,
        );
      })
      .catch(() => keep(null)),
  );
  return undefined;
}

/** The element's picture filling its box once `shown`, else `fallback`. */
export function ElementPicture(props: { el: FoundElement; shown: boolean; fallback: JSX.Element; testID?: string }) {
  const size = signal<{ w: number; h: number } | null>(null);
  const shot = () => (props.shown ? shotOf(props.el) : undefined);
  return (
    <View class="absolute inset-0 items-center justify-center" onLayout={(e) => size.set({ w: e.bounds.size.width, h: e.bounds.size.height })}>
      {shot() && size() ? (
        <Image src={viewable(shot()!.url)} style={fitOf(shot()!.box ?? { x: 0, y: 0, w: shot()!.w, h: shot()!.h }, shot()!, size()!)} testID={props.testID} />
      ) : (
        props.fallback
      )}
    </View>
  );
}

/** A card's 16:9 picture box for an element (the palette's grid). */
export function ElementCover(props: { el: FoundElement; shown: boolean; fallback: JSX.Element; testID?: string }) {
  return (
    <View class="items-center justify-center overflow-hidden bg-surface-container-lowest" style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}>
      <ElementPicture {...props} />
    </View>
  );
}

/** An element's small picture at the end of its row (the palette's list), 56 × 40 as a library row's. */
export function ElementThumb(props: { el: FoundElement; shown: boolean; fallback: JSX.Element; testID?: string }) {
  return (
    <View class="h-10 w-14 items-center justify-center overflow-hidden rounded-(--radius-sm) bg-surface-container-lowest">
      <ElementPicture {...props} />
    </View>
  );
}
