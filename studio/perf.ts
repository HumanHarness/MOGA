// The Studio's performance probe: always on and nearly free, it keeps one summary a second of how the app ran, so the
// diagnostics, a crash's black box and the perf scripts all read the same numbers.
//   frames    while something watches (playback, a perf script): frames this window drew, those that came late (more
//             than 25 ms after the one before: a missed frame at 60 Hz) and very late (more than 50 ms), the worst gap
//   long      main-thread work that held a frame back (Long Animation Frames where the browser has them, else long
//             tasks; WebKit has neither, so on an iPad only the frame gaps above tell it): how many, and their ms
//   ticks     how many times each part of the UI updated (`tick('progress.frame')`): a part that updates more often
//             than it needs to, or while nothing it shows changed, is work taken from the stage on the web, where the
//             Studio and the stage share one main thread
//   dom       on the web, while watched: the DOM changes the UI made, by the testID of the part they happened in (a
//             part that keeps redrawing while playing, and has nothing to do with playing, is a cascade to cut)
//   back      values that should only grow but went back (`grow('rail.progress', v)`): the rail's download ring
//   stage     what the stage drew in the last second while playing (runtime/diag.ts tally): frames, elements painted,
//             and those painted exactly as the frame before (still: work that changed nothing on screen), the
//             elements the page holds and the playhead
// The latest 120 seconds stay in memory (`window.__mogaPerf.seconds()`). While anything happens, the last 30 are also
// written to the browser's storage (`moga.perf.last`): iOS kills a tab that holds too much without a JS error, so only
// what is already on disk survives, and the next launch logs it (`perf.crashed`) when the page did not close cleanly.
import { note } from './log';

export type StageSecond = { frames: number; painted: number; still: number; layers: number; t: number };
export type Second = {
  /** ms since the epoch at the end of this second */
  at: number;
  frames: number;
  late: number;
  veryLate: number;
  worstMs: number;
  long: number;
  longMs: number;
  ticks: Record<string, number>;
  /** DOM changes the UI made this second while watched (the web), by the nearest testID they happened under */
  dom: Record<string, number>;
  /** of those, the ones that wrote what was already there (an attribute or a text set to its own value) */
  domSame: Record<string, number>;
  back: Record<string, number>;
  stage?: StageSecond;
  heapMB?: number;
};

const KEEP = 120;
const DISK = 30;
const KEY = 'moga.perf.last';
const CLEAN = 'moga.perf.clean';
const RUNS = 'moga.perf.runs';

const blank = (): Second => ({ at: 0, frames: 0, late: 0, veryLate: 0, worstMs: 0, long: 0, longMs: 0, ticks: {}, dom: {}, domSame: {}, back: {} });
let cur = blank();
const seconds: Second[] = [];
const grown = new Map<string, number>();
let lastStage: Omit<StageSecond, 'layers' | 't'> | null = null;

/** One update of a part of the UI. */
export function tick(name: string, n = 1) {
  cur.ticks[name] = (cur.ticks[name] ?? 0) + n;
}

/** A value that should only grow while it is shown (null or undefined: no longer shown, the next one starts afresh). */
export function grow(name: string, v: number | null | undefined) {
  if (v == null) return void grown.delete(name);
  const was = grown.get(name);
  if (was !== undefined && v < was - 1e-9) cur.back[name] = (cur.back[name] ?? 0) + 1;
  grown.set(name, v);
}

/** The stage's tally, as it sends it once a second while playing (runtime/engine-stage.ts `perf`): kept as this second's change. */
export function stageTally(m: { frames: number; painted: number; still: number; layers: number; t: number }) {
  const was = lastStage;
  lastStage = { frames: m.frames, painted: m.painted, still: m.still };
  // a new stage page starts counting again from 0
  if (!was || m.frames < was.frames) return;
  cur.stage = { frames: m.frames - was.frames, painted: m.painted - was.painted, still: m.still - was.still, layers: m.layers, t: m.t };
}

// ---- frames: sampled only while something watches, so an idle app runs no frame loop
let watchers = 0;
let raf = 0;
let prev = 0;
const frame = (now: number) => {
  if (prev) {
    const gap = now - prev;
    cur.frames++;
    if (gap > 25) cur.late++;
    if (gap > 50) cur.veryLate++;
    if (gap > cur.worstMs) cur.worstMs = Math.round(gap);
  }
  prev = now;
  raf = requestAnimationFrame(frame);
};
// ---- the UI's DOM changes, on the web, while watched: what a part of the Studio redrew, wherever its state came from
// (nsh mounts each view as an element, `data-testid` its testID); the stage is a page of its own and is not counted here
let seen: MutationObserver | null = null;
const region = (n: Node | null) => {
  for (let e = n instanceof Element ? n : (n?.parentElement ?? null); e; e = e.parentElement) {
    const id = (e as HTMLElement).dataset?.testid;
    if (id) return id;
  }
  return '(no testID)';
};
function observeDom() {
  const MO = (globalThis as { MutationObserver?: typeof MutationObserver }).MutationObserver;
  let doc: Document | undefined;
  try {
    // the app runs in a realm of its own (an iframe); the views it mounts are in the page around it
    doc = ((globalThis as { parent?: { document?: Document } }).parent?.document ?? (globalThis as { document?: Document }).document) || undefined;
  } catch {
    doc = undefined;
  }
  if (!MO || !doc?.body) return;
  seen = new MO((records) => {
    for (const r of records) {
      const id = region(r.target);
      // the diagnostics card showing these numbers and the recording bar counting down redraw on their own: not counted
      if (id.startsWith('diagnostics-perf') || id.startsWith('perf-bar')) continue;
      cur.dom[id] = (cur.dom[id] ?? 0) + 1;
      // the value as it stands now (the last write of this batch): a write that left it as it was changed nothing
      const now = r.type === 'attributes' ? (r.target as Element).getAttribute(r.attributeName!) : r.type === 'characterData' ? r.target.nodeValue : undefined;
      if (now !== undefined && now === r.oldValue) cur.domSame[id] = (cur.domSame[id] ?? 0) + 1;
    }
  });
  seen.observe(doc.body, { subtree: true, childList: true, attributes: true, characterData: true, attributeOldValue: true, characterDataOldValue: true });
}

/** Samples frames, and on the web the UI's DOM changes, until the returned function is called (several may watch at
 * once). */
export function watch(): () => void {
  if (typeof requestAnimationFrame !== 'function') return () => {};
  if (watchers++ === 0) {
    prev = 0;
    raf = requestAnimationFrame(frame);
    observeDom();
  }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--watchers === 0) {
      cancelAnimationFrame(raf);
      seen?.disconnect();
      seen = null;
    }
  };
}

// ---- long main-thread work
function observeLong() {
  const PO = (globalThis as { PerformanceObserver?: typeof PerformanceObserver }).PerformanceObserver;
  const kinds = PO?.supportedEntryTypes ?? [];
  const kind = kinds.includes('long-animation-frame') ? 'long-animation-frame' : kinds.includes('longtask') ? 'longtask' : null;
  if (!PO || !kind) return;
  new PO((list) => {
    for (const e of list.getEntries()) {
      cur.long++;
      cur.longMs += Math.round(e.duration);
    }
  }).observe({ type: kind, buffered: false });
}

// ---- the black box
const disk = (globalThis as { localStorage?: Storage }).localStorage;
const busy = (s: Second) => s.frames > 0 || s.long > 0 || !!s.stage || Object.keys(s.ticks).length > 0 || Object.keys(s.dom).length > 0;
function save() {
  if (!disk) return;
  try {
    disk.setItem(KEY, JSON.stringify(seconds.slice(-DISK)));
    disk.setItem(CLEAN, '0');
  } catch {
    // storage full or refused: the probe never gets in the way
  }
}
/** What the black box held from a run that did not close cleanly, read as this one started. */
let crashed: Second[] | null = null;
/** How the session before this one ended, for what adapts to it (the iPad's memory budget): whether it was killed,
 * where its playhead and how many elements the stage held at its last second, and how many sessions in a row before
 * this one closed cleanly (0 after a killed one). */
export type LastSession = { crashed: boolean; t: number | null; layers: number | null; cleanRuns: number };
let last: LastSession | null = null;
/** The session before this one (read once, as this one starts). */
export function lastSession(): LastSession {
  if (last) return last;
  last = { crashed: false, t: null, layers: null, cleanRuns: 0 };
  if (!disk) return last;
  try {
    const kept = disk.getItem(KEY);
    const runs = Number(disk.getItem(RUNS)) || 0;
    if (kept && disk.getItem(CLEAN) === '0') {
      crashed = JSON.parse(kept) as Second[];
      const end = crashed.at(-1);
      last = { crashed: true, t: end?.stage?.t ?? null, layers: end?.stage?.layers ?? null, cleanRuns: 0 };
      note('warn', 'perf.crashed', {
        msg: 'the page did not close cleanly last time',
        data: { seconds: crashed.length, at: end ? new Date(end.at).toISOString() : null, playhead: last.t, last: crashed.slice(-10) },
      });
    } else last.cleanRuns = runs;
    // this session counts as clean until the next launch finds it was not
    disk.setItem(RUNS, String(last.crashed ? 1 : runs + 1));
    disk.setItem(CLEAN, '1');
  } catch {
    // unreadable: nothing to report
  }
  return last;
}
function lastRun() {
  if (!disk) return;
  lastSession();
  addEventListener('pagehide', () => {
    try {
      disk.setItem(CLEAN, '1');
    } catch {
      // storage refused: the next launch reads this run as killed
    }
  });
}

function roll() {
  const heap = (globalThis as { performance?: { memory?: { usedJSHeapSize: number } } }).performance?.memory?.usedJSHeapSize;
  if (heap) cur.heapMB = Math.round(heap / 1048576);
  cur.at = Date.now();
  const done = cur;
  cur = blank();
  if (!busy(done)) return;
  seconds.push(done);
  if (seconds.length > KEEP) seconds.shift();
  save();
}

const probes = new Map<string, () => string[]>();
/** What a part of the UI has in hand now, by name (`__mogaPerf.now()`): nothing once it let go. The hands' monkey
 * (scripts/ui-perf/hands-check.ts) asks it after each step. */
export function probe(name: string, read: () => string[]) {
  probes.set(name, read);
}

let started = false;
/** Starts the probe once, as the app starts. */
export function startPerf() {
  if (started) return;
  started = true;
  observeLong();
  if (typeof addEventListener === 'function') lastRun();
  setInterval(roll, 1000);
  (globalThis as { __mogaPerf?: unknown }).__mogaPerf = {
    seconds: () => seconds.slice(),
    current: () => cur,
    crashed: () => crashed,
    lastSession,
    watch,
    now: () => Object.fromEntries([...probes].map(([name, read]) => [name, read()])),
  };
}

/** Seconds summed up, for the diagnostics: frames a second while watched, the late ones, long work, the parts of the UI
 * that updated and redrew most (per second), the stage's still share and the latest memory. */
export function sum(list: Second[]) {
  const watched = list.filter((s) => s.frames > 0);
  const add = (pick: (s: Second) => Record<string, number>) => {
    const all: Record<string, number> = {};
    for (const s of list) for (const [k, n] of Object.entries(pick(s))) all[k] = (all[k] ?? 0) + n;
    return Object.entries(all)
      .map(([name, n]) => ({ name, perSecond: +(n / Math.max(1, list.length)).toFixed(1) }))
      .sort((a, b) => b.perSecond - a.perSecond);
  };
  const painted = list.reduce((n, s) => n + (s.stage?.painted ?? 0), 0);
  const still = list.reduce((n, s) => n + (s.stage?.still ?? 0), 0);
  return {
    seconds: list.length,
    fps: watched.length ? Math.round(watched.reduce((n, s) => n + s.frames, 0) / watched.length) : null,
    late: list.reduce((n, s) => n + s.late, 0),
    veryLate: list.reduce((n, s) => n + s.veryLate, 0),
    worstMs: Math.max(0, ...list.map((s) => s.worstMs)),
    long: list.reduce((n, s) => n + s.long, 0),
    longMs: list.reduce((n, s) => n + s.longMs, 0),
    ticks: add((s) => s.ticks),
    dom: add((s) => s.dom),
    domSame: Object.fromEntries(add((s) => s.domSame).map((x) => [x.name, x.perSecond])),
    back: add((s) => s.back),
    stillPct: painted ? Math.round((still / painted) * 100) : null,
    painted,
    heapMB: list.findLast((s) => s.heapMB)?.heapMB ?? null,
  };
}
/** The latest `n` seconds kept. */
export const latest = (n: number) => seconds.slice(-n);
