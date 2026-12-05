// Baked frames on the stage (DP2, docs/decisions/studio.md#baked-frames): where the frame the playhead lands on is
// baked (ops/bake.ts made it in a page laid out as this one, so it is these pixels), the stage shows that picture
// instead of laying the frame out and painting it; anywhere else it paints live, as before. Pictures are decoded off the
// main thread (runtime/baked-worker.ts) into a small ring kept by distance from the playhead (WeftCut's FrameRing:
// frames behind it go first), bounded in bytes, never a whole film: a page on an iPad is killed when it holds too
// much. A frame the ring does not hold yet is painted live, and asked for, with the frames around it.
//
// The page's own pick, hit, near and drawn answers read the live layout: before them the frame is painted live
// (`live()`). Shown alone, hidden elements and followed boxes are a way of looking the bake knows nothing of: while any
// is on, the stage paints live.

type Keys = { fps: number; keys: (string | null)[]; baked: boolean[] };
type Answer = { key: string; bmp?: ImageBitmap; bytes?: number; error?: string };

/** The ring's size in bytes: a few full frames at the preview's size (a 2× iPad frame is about 10 MB). */
const RING_BYTES = 64 * 2 ** 20;
/** Frames asked for around the playhead, each way (ahead first while playing). */
const AROUND = 6;
/** Frames asked for at once: a scrub that races ahead drops the older asks. */
const IN_FLIGHT = 2;

let state: { q: string; k: Keys } | null = null;
let loading: Promise<void> | null = null;
let canvas: HTMLCanvasElement | null = null;
let shown: string | null = null;
/** The decoding worker; false where the page may not start one. */
let worker: Worker | null | false = null;
const ring = new Map<string, { bmp: ImageBitmap; bytes: number; n: number }>();
let ringBytes = 0;
const asked = new Set<string>();
let queue: number[] = [];
let at = 0;
let off = false;
let bypass = false;
/** Counts for the bench and the tests: frames shown baked, painted live, and pictures decoded. */
export const counts = { shown: 0, live: 0, decoded: 0 };

/** The view the keys are for: the page's width in CSS pixels (what runtime/host.ts fits the stage to), its pixel ratio,
 * and the browser that paints it, brand and full version (a frame is the same pixels only from the same build). */
export const view = () => ({ width: document.documentElement.clientWidth || innerWidth, dpr: devicePixelRatio || 1, browser: browser ?? '' });
let browser: string | null = null;
/** This browser's brands and full versions, as ops/bake.ts reads its own page's (the same code there). */
async function browserOf(): Promise<string> {
  const ua = (navigator as { userAgentData?: { getHighEntropyValues(h: string[]): Promise<{ fullVersionList?: { brand: string; version: string }[] }> } })
    .userAgentData;
  const list = ua ? ((await ua.getHighEntropyValues(['fullVersionList'])).fullVersionList ?? []) : [];
  return list
    .filter((b) => !/not.?a.?brand/i.test(b.brand))
    .map((b) => `${b.brand}/${b.version}`)
    .sort()
    .join(',');
}

/**
 * Frames are baked in Chromium (ops/bake.ts), so only a Chromium page shows them: they are its own pixels. Another
 * engine (WebKit: Safari, the iPad, the macOS app's web view) paints every frame live, and asks for nothing.
 */
const CHROMIUM = /Chrome\/|Chromium\/|Edg\//.test(navigator.userAgent);

/** Asks which frames of a composition are baked for this view. Until the answer is in, nothing shows baked. */
export function load(o: { composition?: string; theme?: string; lang?: string } | null): Promise<void> {
  clear();
  state = null;
  if (!o?.composition || !CHROMIUM) return Promise.resolve();
  const mine = (loading = (async () => {
    browser ??= await browserOf();
    const v = view();
    if (!v.browser) return null;
    const q = new URLSearchParams({ composition: o.composition!, width: String(v.width), dpr: String(v.dpr), browser: v.browser });
    if (o.theme) q.set('theme', o.theme);
    if (o.lang) q.set('lang', o.lang);
    return fetch('../api/bake?' + q).then(async (r) => ({ q, k: r.ok ? ((await r.json()) as Keys) : null }));
  })()
    .then((a) => {
      if (loading === mine && a?.k?.keys) state = { q: a.q.toString(), k: a.k };
    })
    .catch(() => {}));
  return mine;
}
/** Asks again which frames are baked (more were baked meanwhile). */
export async function refresh(): Promise<void> {
  if (!state) return;
  const was = state;
  const k = await fetch('../api/bake?' + was.q)
    .then((r) => (r.ok ? (r.json() as Promise<Keys>) : null))
    .catch(() => null);
  if (k?.keys && state === was) state = { q: was.q, k };
}
/** The baked stretches as [from, to) frame ranges, for the play bar's band, and those never baked (painted live). */
export function stretches(): { fps: number; frames: number; runs: [number, number][]; live: [number, number][] } | null {
  if (!state) return null;
  const k = state.k;
  const runsOf = (on: (n: number) => boolean) => {
    const runs: [number, number][] = [];
    for (let n = 0; n < k.keys.length; n++) {
      if (!on(n)) continue;
      const last = runs[runs.length - 1];
      if (last && last[1] === n) last[1] = n + 1;
      else runs.push([n, n + 1]);
    }
    return runs;
  };
  return { fps: k.fps, frames: k.keys.length, runs: runsOf((n) => k.baked[n]), live: runsOf((n) => !k.keys[n]) };
}
/** Whether the stage paints live whatever is baked: shown alone, hidden elements, followed boxes. */
export function paintLive(on: boolean) {
  off = on;
  if (on) hide();
}

/**
 * The hook runtime/runtime.ts calls before it paints t: true when the baked frame is on screen (nothing to paint),
 * false when the stage paints it live.
 */
export function show(t: number): boolean {
  const s = state;
  if (!s || off || bypass) return (hide(), false);
  const n = Math.round(t * s.k.fps);
  const forward = n >= at;
  at = n;
  const key = s.k.keys[n];
  const got = key && s.k.baked[n] ? ring.get(key) : undefined;
  ask(n, forward);
  if (!got) {
    counts.live++;
    return (hide(), false);
  }
  if (shown !== key) draw(got.bmp);
  shown = key!;
  counts.shown++;
  return true;
}
/** Paints the frame live now if a baked picture stands in for it, so the layout under it is the frame's. */
export function live(paint: () => void) {
  if (!shown) return;
  hide();
  bypass = true;
  try {
    paint();
  } finally {
    bypass = false;
  }
}

function hide() {
  if (canvas && shown) canvas.style.display = 'none';
  shown = null;
}
function draw(bmp: ImageBitmap) {
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'baked';
    // over the stage, one canvas pixel to each device pixel, never in the way of a pointer
    canvas.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:2147483647';
    document.body.appendChild(canvas);
  }
  if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
    canvas.width = bmp.width;
    canvas.height = bmp.height;
  }
  const dpr = devicePixelRatio || 1;
  canvas.style.width = bmp.width / dpr + 'px';
  canvas.style.height = bmp.height / dpr + 'px';
  const g = canvas.getContext('2d')!;
  g.clearRect(0, 0, bmp.width, bmp.height);
  g.drawImage(bmp, 0, 0);
  canvas.style.display = '';
}

window.mogaBaked = show;

/** Asks for frame n and the frames around it that are baked and not held, nearest first (ahead first going forward). */
function ask(n: number, forward: boolean) {
  const s = state!;
  const order: number[] = [n];
  for (let d = 1; d <= AROUND; d++) order.push(...(forward ? [n + d, n - d] : [n - d, n + d]));
  queue = order.filter((m) => m >= 0 && m < s.k.keys.length && s.k.baked[m] && !ring.has(s.k.keys[m]!) && !asked.has(s.k.keys[m]!));
  pump();
}
function pump() {
  const s = state;
  if (!s) return;
  while (asked.size < IN_FLIGHT && queue.length) {
    const key = s.k.keys[queue.shift()!]!;
    if (ring.has(key) || asked.has(key)) continue;
    asked.add(key);
    decode(key, new URL('../baked/' + key, document.baseURI).href);
  }
}
/** Decodes a frame in the worker, or here where the page may not start one. */
function decode(key: string, url: string) {
  if (worker === null)
    try {
      worker = new Worker(new URL('./baked-worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<Answer>) => landed(e.data);
    } catch {
      worker = false;
    }
  if (worker) return worker.postMessage({ key, url });
  import('./baked-worker.ts')
    .then((m) => m.decodeFrame(url))
    .then(
      (d) => landed({ key, ...d }),
      (e: Error) => landed({ key, error: String(e) }),
    );
}
function landed({ key, bmp, bytes }: Answer) {
  asked.delete(key);
  const s = state;
  const n = s ? s.k.keys.indexOf(key, Math.max(0, at - AROUND * 4)) : -1;
  if (!bmp || !s || n < 0) {
    bmp?.close();
    return pump();
  }
  counts.decoded++;
  ring.set(key, { bmp, bytes: bytes!, n });
  ringBytes += bytes!;
  trim(key);
  // the frame the playhead is on, painted live meanwhile: its picture is the same pixels, and stands in from now on
  if (!shown && !off && s.k.keys[at] === key) {
    draw(bmp);
    shown = key;
  }
  pump();
}
/** Keeps the ring within its bytes: the frames farthest from the playhead go, those behind it counting double. */
function trim(keep: string) {
  if (ringBytes <= RING_BYTES) return;
  const far = (n: number) => (n < at ? (at - n) * 2 : n - at);
  for (const [key, f] of [...ring].sort((a, b) => far(b[1].n) - far(a[1].n))) {
    if (ringBytes <= RING_BYTES) break;
    if (key === keep || key === shown) continue;
    f.bmp.close();
    ring.delete(key);
    ringBytes -= f.bytes;
  }
}
function clear() {
  hide();
  for (const f of ring.values()) f.bmp.close();
  ring.clear();
  ringBytes = 0;
  queue = [];
}
