// `<Html>` elements baked whole, ahead of being shown (docs/decisions/gpu-engine.md, "Html frames kept"): a page is
// too slow to draw live in time (HTML-in-Canvas, 60–66 ms a 1080p frame against a 33 ms frame at 30 fps), so while the
// preview rests, every frame each page will show is drawn once and kept, as the desktop keeps them
// (out/baked/pages/, runtime/engine-page-frames.ts). Playing then reads them back instead of drawing them.
//
// The engine says which page frames a stretch of the composition shows (`pageBake`: laid out only, nothing drawn),
// named in preview mode on the web and export mode on the desktop. Those not kept yet (`/api/pages-kept`) are drawn one at
// a time, nearest the playhead first: from it to the end, then back from it to the start, by whoever draws pages
// here: this browser (HTML-in-Canvas, under a key of its own so the preview's page is not stepped away from the
// frame it shows) or the desktop's page server (CEF, `"bake": true`, which keeps them itself).
import type { Answered, Ask } from './engine-media.ts';
import type { PageWanted } from './engine-pages.ts';
import type { pageFrames } from './engine-page-frames.ts';

// declared here rather than imported from engine-serve.ts, which imports this module
type Rate = { num: number; den: number };

/** Frames laid out by one `pageBake`: short, so the preview's own asks wait little behind it. */
const STRETCH = 10;
/** How often a bake held back by the preview looks again, and how long a scrub rests before a bake starts, in ms. */
const RESTING = 250;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The order a bake from `at` takes a composition of `frames`: stretches `[start, count]`, from `at` to the end,
 * then back from `at` to the start. */
export function stretches(at: number, frames: number, stretch = STRETCH): [number, number][] {
  const out: [number, number][] = [];
  const from = Math.max(0, Math.min(at, frames - 1));
  for (let s = from; s < frames; s += stretch) out.push([s, Math.min(stretch, frames - s)]);
  for (let end = from; end > 0; end -= stretch) out.push([Math.max(0, end - stretch), Math.min(stretch, end)]);
  return out;
}

export type PageBakeOptions = {
  ask: (req: Ask, bytes?: Uint8Array) => Promise<Answered>;
  frames: Pick<ReturnType<typeof pageFrames>, 'tell' | 'refresh' | 'refuses'>;
  /** The Web Studio keeps preview frames independently of exports. */
  preview?: boolean;
  /** draws one page frame exactly and keeps it under `name` (`page` carries a key of its own); whether it was kept */
  bake: (page: PageWanted, name: string, signal: AbortSignal) => Promise<boolean>;
  /** which of these names are kept already */
  keptOf: (names: string[]) => Promise<string[]>;
  /** the preview's picked resolution: a page drawn smaller is another drawing, with a name of its own */
  scale?: () => number;
  /** the preview is playing or drawing its own pages: the bake waits */
  busy: () => boolean;
};

export function pageBaker(o: PageBakeOptions) {
  let run = 0;
  const atScale = () => {
    const scale = o.scale?.() ?? 1;
    return scale < 1 ? { scale } : {};
  };
  let active: AbortController | undefined;
  const stop = () => {
    run++;
    active?.abort();
    active = undefined;
  };
  /** Names baked or found kept since the composition last changed. */
  const have = new Set<string>();

  const waitIdle = async (me: number) => {
    while (me === run && o.busy()) await sleep(RESTING);
    return me === run;
  };

  const loop = async (me: number, at: number, rate: Rate) => {
    // a page edited since: its frames have other names now
    await o.frames.refresh();
    if (me !== run) return;
    const meta = (await o.ask({ op: 'meta' })).answer as { frames?: number } | null;
    const frames = meta?.frames ?? 0;
    for (const [start, count] of stretches(at, frames)) {
      if (!(await waitIdle(me))) return;
      const ask = () => o.ask({ op: 'pageBake', at: { frame: start, rate }, count, ...(o.preview ? { preview: true } : {}), ...atScale() });
      let a = (await ask()).answer as { pages?: PageWanted[]; unhashed?: string[]; none?: boolean } | null;
      // no `<Html>` element in the composition: nothing to bake anywhere, and the engine is left to the preview
      if (me !== run || a?.none) return;
      if (a?.unhashed?.length) {
        await o.frames.tell(a.unhashed);
        if (me !== run) return;
        a = (await ask()).answer as typeof a;
      }
      if (me !== run) return;
      const pages = (a?.pages ?? []).filter((p) => p.names?.[0] && !have.has(p.names[0]) && !o.frames.refuses(p.src));
      if (!pages.length) continue;
      const found = await o.keptOf(pages.map((p) => p.names![0]!));
      if (me !== run) return;
      for (const name of found) have.add(name);
      for (const p of pages) {
        const name = p.names![0]!;
        if (have.has(name) || o.frames.refuses(p.src)) continue;
        if (!(await waitIdle(me))) return;
        active = new AbortController();
        const ok = await o.bake({ ...p, key: `bake:${p.key}` }, name, active.signal);
        if (me !== run) return;
        active = undefined;
        if (ok) have.add(name);
      }
    }
  };

  return {
    /** Bakes every page frame not kept yet, nearest `at` first; a bake already going stops. */
    from(at: number, rate: Rate) {
      stop();
      // A quota eviction can remove a frame between two idle stretches.
      if (o.preview) have.clear();
      const me = run;
      // a scrub draws frame after frame: only where it stops is baked from
      setTimeout(() => {
        if (me === run) void loop(me, at, rate).catch((e) => console.warn(`moga: html bake: ${String(e)}`));
      }, RESTING);
    },
    stop,
    /** What frames draw changed (a new composition, an edit): names known kept are asked again. */
    forget() {
      stop();
      have.clear();
    },
  };
}
