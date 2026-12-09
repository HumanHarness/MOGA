// What an element found by the palette looks like as a picture: cut from a frame of its composition, as the selection
// toolbar's cards cut it (nearby.tsx), at the moment it opens on (half a second into its stretch, or the playhead's
// time for one on screen now), fitted into the
// card's picture box with what is around it showing. The frame, the element's box on it and the composition's size are
// asked for once per element and theme and kept; until they are in, or when the element is not drawn then, the card
// shows its kind's icon (or the whole frame when only its box is missing).
import { View, type JSX } from 'nsh';
import { op, outUrl, type Region } from '../api';
import { mode } from '../store';
import { here, perScope, scoped } from '../scope';
import { ask, CutPicture } from './library-cover';
import { PICTURE_RADIUS } from './library-tile';

/** An element as the search operation finds it: its composition, its id, the nested composition it is in, and its
 * stretch on the composition's clock ("5.333–8s"); `at`, the playhead's time for one on screen now. */
export type FoundElement = {
  composition: string;
  id: string;
  in?: string;
  time?: string;
  /** The playhead's time, for one on screen now. */
  at?: number;
};
type Shot = { url: string; box?: Region; w: number; h: number };

/** How far into its stretch the picture is taken: where the palette opens it (open-element.ts). */
const LAND_S = 0.5;
/** The moment to draw it at: half a second into its stretch, or its middle when that is shorter. */
export function momentOf(time?: string): number {
  const m = time?.match(/^(-?[\d.]+)\s*[–-]\s*(-?[\d.]+)/);
  if (!m) return 0;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return +Math.min(a + LAND_S, (a + b) / 2).toFixed(3);
}

/** When to draw it: the playhead's time for one on screen now, else momentOf its stretch. */
export const whenOf = (e: FoundElement) => e.at ?? momentOf(e.time);

/** The key an element's picture is kept under (wantSoon takes it). */
export const elementFrameKey = (e: FoundElement) => `element:${e.composition}#${e.in ?? ''}#${e.id}@${whenOf(e)}:${mode()}`;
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
  const t = whenOf(e);
  const keep = (s: Shot | null) => w.run(() => shots.set({ ...shots(), [k]: s }));
  ask(k, () =>
    Promise.all([
      op<{ width: number; height: number }>('timeline', { composition: e.composition }, w),
      op<{ elements: { element: string; in?: string; box: Region }[] }>('elements_at', { composition: e.composition, t }, w).catch(() => ({ elements: [] })),
      // perf: background (ask: the queue, one at a time while the Studio is quiet)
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
  const shot = () => (props.shown ? shotOf(props.el) : undefined);
  return (
    <View class="absolute inset-0 items-center justify-center">
      {shot() ? (
        <CutPicture url={shot()!.url} box={shot()!.box ?? { x: 0, y: 0, w: shot()!.w, h: shot()!.h }} frame={shot()!} testID={props.testID} />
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
