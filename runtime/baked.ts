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
type Answer = { key: string; bmp?: ImageBitmap; bytes?: number; ms?: { fetch: number; decode: number }; error?: string };

/** The ring's size in bytes: a few full frames at the preview's size (a 2× iPad frame is about 10 MB). */
const RING_BYTES = 64 * 2 ** 20;
/** Frames asked for around the playhead: ahead (the way it moves) and behind. */
const AHEAD = 8;
const BEHIND = 2;
/** Decoders working at once, each on one frame: a scrub that races ahead drops the older asks. */
const WORKERS = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1));
/** How long a baked frame still decoding may keep the picture on screen before the frame is painted live (ms): a
 * decode takes a few ms, a heavy frame's paint ten times that. */
const HOLD_MS = 60;
const AROUND = AHEAD + BEHIND;

let state: { q: string; k: Keys } | null = null;
let loading: Promise<void> | null = null;
let canvas: HTMLCanvasElement | null = null;
let shown: string | null = null;
/** The decoding workers, each with the frame it decodes; false where the page may not start one. */
let workers: { w: Worker; key: string | null }[] | null | false = null;
const ring = new Map<string, { bmp: ImageBitmap; bytes: number; n: number }>();
let ringBytes = 0;
const asked = new Set<string>();
let queue: number[] = [];
let at = 0;
let off = false;
let bypass = false;
/** Counts for the bench and the tests: frames shown baked, painted live, and pictures decoded. */
export const counts = { shown: 0, live: 0, decoded: 0, held: 0, late: 0, fetchMs: 0, decodeMs: 0 };
/** The frame on screen and when it got there (performance.now()), baked or painted: what the bench times a scrub by. */
const screen = { n: -1, at: 0 };
const onScreen = (n: number) => ((screen.n = n), (screen.at = performance.now()));
/** A baked frame asked for that is still decoding: the picture on screen stays until it lands, or HOLD_MS. */
let waiting: { key: string; t: number; n: number; timer: ReturnType<typeof setTimeout> } | null = null;
function unwait() {
  if (waiting) clearTimeout(waiting.timer);
  waiting = null;
}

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
  const n = Math.round(t * (s?.k.fps ?? window.MOGA?.compiled?.meta.fps ?? 30));
  if (!s || off || bypass) return (hide(), onScreen(n), false);
  const forward = n >= at;
  const stride = Math.max(1, Math.min(30, Math.abs(n - at)));
  at = n;
  const key = s.k.keys[n];
  const got = key && s.k.baked[n] ? ring.get(key) : undefined;
  ask(n, forward, stride);
  unwait();
  if (got) {
    if (shown !== key) draw(got.bmp);
    shown = key!;
    counts.shown++;
    onScreen(n);
    return true;
  }
  if (key && s.k.baked[n]) {
    // baked but not decoded yet: it lands sooner than a heavy frame paints; past HOLD_MS it is painted live after all
    counts.held++;
    waiting = {
      key,
      t,
      n,
      timer: setTimeout(() => {
        const w = waiting;
        if (!w || w.key !== key) return;
        waiting = null;
        counts.late++;
        bypass = true;
        try {
          window.renderFrame(w.t);
        } finally {
          bypass = false;
        }
      }, HOLD_MS),
    };
    return true;
  }
  counts.live++;
  return (hide(), onScreen(n), false);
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
  unwait();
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
/** For the bench and the tests: what was shown baked, painted live, decoded, and what the ring holds. */
(window as unknown as { mogaBakedStats: () => object }).mogaBakedStats = () => ({
  ...counts,
  worker: workers !== false,
  ring: ring.size,
  ringMB: ringBytes / 2 ** 20,
  screen: { ...screen },
});

/** Asks for frame n and the frames around it that are baked and not held, nearest first: ahead the way the playhead
 * moves, at the stride it moves by (a fast drag skips frames, and so does what is asked for). */
function ask(n: number, forward: boolean, stride: number) {
  const s = state!;
  const order: number[] = [n];
  const dir = forward ? 1 : -1;
  for (let d = 1; d <= AHEAD; d++) order.push(n + d * dir * stride);
  for (let d = 1; d <= BEHIND; d++) order.push(n - d * dir);
  queue = order.filter((m) => m >= 0 && m < s.k.keys.length && s.k.baked[m] && !ring.has(s.k.keys[m]!) && !asked.has(s.k.keys[m]!));
  pump();
}
function pump() {
  const s = state;
  if (!s) return;
  while (asked.size < (workers ? workers.length : 1) && queue.length) {
    const key = s.k.keys[queue.shift()!]!;
    if (ring.has(key) || asked.has(key)) continue;
    asked.add(key);
    decode(key, new URL('../baked/' + key, document.baseURI).href);
  }
}
/** Decodes a frame in the worker, or here where the page may not start one. */
function decode(key: string, url: string) {
  if (workers === null)
    try {
      const pool = Array.from({ length: WORKERS }, () => ({
        w: new Worker(new URL('./baked-worker.ts', import.meta.url), { type: 'module' }),
        key: null as string | null,
      }));
      for (const x of pool)
        x.w.onmessage = (e: MessageEvent<Answer>) => {
          x.key = null;
          landed(e.data);
        };
      workers = pool;
    } catch {
      workers = false;
    }
  const free = workers ? workers.find((x) => !x.key) : null;
  if (free) {
    free.key = key;
    return free.w.postMessage({ key, url });
  }
  if (workers) return asked.delete(key);
  import('./baked-worker.ts')
    .then((m) => m.decodeFrame(url))
    .then(
      (d) => landed({ key, ...d }),
      (e: Error) => landed({ key, error: String(e) }),
    );
}
function landed({ key, bmp, bytes, ms }: Answer) {
  if (ms) {
    counts.fetchMs += ms.fetch;
    counts.decodeMs += ms.decode;
  }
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
  // the frame asked for: on screen now
  if (waiting?.key === key && !off) {
    onScreen(waiting.n);
    unwait();
    draw(bmp);
    shown = key;
    counts.shown++;
  } else if (!shown && !off && s.k.keys[at] === key) {
    // painted live meanwhile: its picture is the same pixels, and stands in from now on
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
