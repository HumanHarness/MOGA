// 烘焙测试 (Settings › Diagnostics › Performance, or `?bench=bake` in the web version's address): how fast this device
// bakes the composition shown, and how the UI keeps up meanwhile, measured the same way on the desktop, in Chrome and on
// an iPad, so they can be compared. Two phases, each baking every second again from nothing (`fresh` on the bake op):
//   1. bake: left alone, every second of the composition bakes with the preview's settings as they are (motion blur,
//      resolution, so the bake scale); per second, how long its bake took, and the frames the UI drew meanwhile;
//   2. scrub: the bake starts again, and every few seconds a press goes down and drags the playhead for 1.2 s, as a
//      finger on the play bar does, then lets go long enough for the bake to start again (background.ts waits for the
//      Studio to be quiet). Per press, how long the first frame after it took (a bake holding the UI's thread shows
//      here: the "卡一下" of a drag), and the worst gap while it was held.
// Read-only beyond that: it changes no setting and no project file; the seconds it bakes are the ones the preview keeps.
import { platform, signal, untracked } from 'nsh';
import { composition, playhead, timeline } from '../store';
import { here, scopes, type Win } from '../scope';
import { previewMotion, previewResolution, previewScale, sharedThread } from './preview-quality';

export type BenchSecond = { s: number; ms: number; skipped: boolean };
export type Gaps = { frames: number; late: number; veryLate: number; over100: number; worstMs: number; p95Ms: number };
export type BenchPress = { firstMs: number; worstMs: number; bakingAtPress: boolean };
export type BenchResult = {
  where: string;
  composition: string;
  duration: number;
  motion: string;
  resolution: string;
  scale: number;
  sharedThread: boolean;
  bake: { seconds: BenchSecond[]; wallMs: number; workMs: number; p50Ms: number; maxMs: number; stopped: number; ui: Gaps };
  scrub: { presses: BenchPress[]; ui: Gaps; stopped: number } | null;
};

export type BenchPhase = 'off' | 'ready' | 'bake' | 'scrub' | 'done';
export const benchPhase = signal<BenchPhase>('off');
/** What the running phase has got to: seconds baked of all, or seconds of scrubbing left. */
export const benchProgress = signal({ done: 0, of: 0 });
export const benchResult = signal<BenchResult | null>(null);
/** Read by bake-preview.ts's effect: a new run bakes every second again, from the playhead on. */
export const benchRun = signal(0);

const SCRUB_S = 20;
const PRESS_MS = 1200;
/** Between presses: the 1.5 s background.ts counts a press as recent, its 2 s of quiet, and a second of baking. */
const BETWEEN_MS = 4500;

/** The seconds baked fresh in this run: each one once, then as the preview would. */
let freshDone = new Set<number>();
let seconds: BenchSecond[] = [];
let stopped = 0;
let firstAt = 0;
let lastAt = 0;
let bakingNow = false;

/** bake-preview.ts asks, as second `s` starts baking: whether to bake it again even if it is kept. */
export function benchFresh(s: number): boolean {
  bakingNow = true;
  if (!firstAt) firstAt = performance.now();
  const p = untracked(benchPhase);
  return (p === 'bake' || p === 'scrub') && !freshDone.has(s);
}
/** bake-preview.ts tells: second `s` is done (`ms` its bake), or it stopped. */
export function benchBaked(s: number, ms: number, result: 'baked' | 'skipped' | 'stopped') {
  bakingNow = false;
  const p = untracked(benchPhase);
  if (p !== 'bake' && p !== 'scrub') return;
  if (result === 'stopped') return void stopped++;
  if (freshDone.has(s)) return;
  freshDone.add(s);
  lastAt = performance.now();
  if (p === 'bake') {
    seconds.push({ s, ms: Math.round(ms), skipped: result === 'skipped' });
    benchProgress.set({ done: freshDone.size, of: untracked(benchProgress).of });
  }
}

// ---- frames: one loop for the run, its gaps kept so each phase (and each press) reads its own stretch
let gaps: { at: number; gap: number }[] = [];
let raf = 0;
let prev = 0;
const loop = (now: number) => {
  if (prev) gaps.push({ at: now, gap: now - prev });
  prev = now;
  raf = requestAnimationFrame(loop);
};
function gapsOf(list: { gap: number }[]): Gaps {
  const g = list.map((x) => x.gap).sort((a, b) => a - b);
  return {
    frames: g.length,
    late: g.filter((x) => x > 25).length,
    veryLate: g.filter((x) => x > 50).length,
    over100: g.filter((x) => x > 100).length,
    worstMs: Math.round(g.at(-1) ?? 0),
    p95Ms: Math.round(g[Math.floor(g.length * 0.95)] ?? 0),
  };
}

/** Where presses land (background.ts listens on the page around the Studio's realm on the web). */
function page(): { dispatchEvent?: (e: Event) => boolean } {
  try {
    const up = (globalThis as { parent?: { document?: unknown; dispatchEvent?: (e: Event) => boolean } }).parent;
    if (up && up !== (globalThis as unknown) && up.document && up.dispatchEvent) return up;
  } catch {}
  return globalThis as { dispatchEvent?: (e: Event) => boolean };
}
function press(kind: 'pointerdown' | 'pointerup') {
  const P = (globalThis as { PointerEvent?: typeof PointerEvent }).PointerEvent;
  if (!P) return;
  try {
    page().dispatchEvent?.(new P(kind, { pointerId: 4242, bubbles: true }));
  } catch {}
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let cancel: (() => void) | null = null;

/** Starts a run in the window that asked; it ends on its own, or with stopBench. */
export function startBench() {
  const w = here();
  const name = w.run(() => composition());
  const duration = w.run(() => timeline()?.duration ?? 0);
  if (!name || !duration || typeof requestAnimationFrame !== 'function') return;
  let gone = false;
  cancel = () => (gone = true);
  void run(w, name, duration, () => gone).finally(() => {
    cancelAnimationFrame(raf);
    cancel = null;
  });
}
export function stopBench() {
  cancel?.();
  benchPhase.set('off');
}

async function run(w: Win, name: string, duration: number, gone: () => boolean) {
  const total = Math.ceil(duration);
  const settings = {
    motion: untracked(previewMotion),
    resolution: w.run(() => untracked(previewResolution)) ?? 'full',
    scale: w.run(() => untracked(previewScale)),
  };
  // ---- 1: left alone, every second bakes from nothing
  freshDone = new Set();
  seconds = [];
  stopped = 0;
  firstAt = lastAt = 0;
  gaps = [];
  prev = 0;
  raf = requestAnimationFrame(loop);
  benchProgress.set({ done: 0, of: total });
  benchPhase.set('bake');
  benchRun.set(benchRun() + 1);
  const cap = Date.now() + 15 * 60_000;
  while (!gone() && freshDone.size < total && Date.now() < cap) await sleep(250);
  if (gone()) return;
  const during = gaps.filter((g) => g.at >= firstAt && g.at <= (lastAt || performance.now()));
  const ms = seconds.filter((x) => !x.skipped).map((x) => x.ms);
  const sorted = [...ms].sort((a, b) => a - b);
  const bake = {
    seconds: [...seconds].sort((a, b) => a.s - b.s),
    wallMs: Math.round((lastAt || performance.now()) - firstAt),
    workMs: ms.reduce((a, b) => a + b, 0),
    p50Ms: sorted[Math.floor(sorted.length / 2)] ?? 0,
    maxMs: sorted.at(-1) ?? 0,
    stopped,
    ui: gapsOf(during),
  };
  // ---- 2: baking again from nothing, with presses dragging the playhead now and then
  freshDone = new Set();
  stopped = 0;
  gaps = [];
  const presses: BenchPress[] = [];
  benchPhase.set('scrub');
  benchRun.set(benchRun() + 1);
  const start = performance.now();
  const end = start + SCRUB_S * 1000;
  // the first press waits for the bake to have started (quiet first)
  await sleep(BETWEEN_MS);
  while (!gone() && performance.now() + PRESS_MS < end) {
    benchProgress.set({ done: Math.round((end - performance.now()) / 1000), of: SCRUB_S });
    const bakingAtPress = bakingNow;
    const t0 = performance.now();
    press('pointerdown');
    const from = w.run(() => untracked(playhead));
    // the playhead follows the "finger" every frame for PRESS_MS, across a tenth of the film and back
    await new Promise<void>((done) => {
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / PRESS_MS);
        w.run(() => playhead.set(Math.max(0, Math.min(duration - 0.01, from + Math.sin(k * Math.PI) * duration * 0.1))));
        if (k < 1 && !gone()) requestAnimationFrame(step);
        else done();
      };
      requestAnimationFrame(step);
    });
    press('pointerup');
    const held = gaps.filter((g) => g.at > t0 && g.at <= performance.now());
    const first = held[0];
    presses.push({
      firstMs: Math.round(first ? first.at - t0 : performance.now() - t0),
      worstMs: Math.round(Math.max(0, ...held.map((g) => g.gap))),
      bakingAtPress,
    });
    await sleep(BETWEEN_MS);
  }
  if (gone()) return;
  const scrub = { presses, ui: gapsOf(gaps.filter((g) => g.at >= start)), stopped };
  const result: BenchResult = {
    where: whereAmI(),
    composition: name,
    duration,
    ...settings,
    sharedThread,
    bake,
    scrub,
  };
  benchResult.set(result);
  benchPhase.set('done');
  // for a script reading the page (the console, or a WebDriver), as one line
  console.log(`[moga-bench] ${JSON.stringify(result)}`);
  (globalThis as { __mogaBench?: BenchResult }).__mogaBench = result;
}

function whereAmI(): string {
  if (platform.os !== 'web') return `MOGA desktop (${platform.os})`;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'browser';
  const touch = (typeof navigator !== 'undefined' && navigator.maxTouchPoints) || 0;
  const device = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1)
      ? 'iPad'
      : /Mac OS X/.test(ua)
        ? 'Mac'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'web';
  return `${browser} on ${device}`;
}

/** The result as lines of text, for 复制 and for pasting in a report. */
export function benchText(r: BenchResult): string {
  const s = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
  const ui = (g: Gaps) => `${g.frames} frames, >50 ms ${g.veryLate}, >100 ms ${g.over100}, p95 ${g.p95Ms} ms, worst ${g.worstMs} ms`;
  const lines = [
    `MOGA bake bench · ${r.where}`,
    `${r.composition} · ${r.duration.toFixed(1)} s · motion ${r.motion} · resolution ${r.resolution} · bake scale ${r.scale}${r.sharedThread ? ' · stage on UI thread' : ''}`,
    `bake: ${r.bake.seconds.filter((x) => !x.skipped).length}/${r.bake.seconds.length} seconds baked in ${s(r.bake.wallMs)} (work ${s(r.bake.workMs)}), per second p50 ${r.bake.p50Ms} ms, max ${r.bake.maxMs} ms, ${(r.duration / (r.bake.wallMs / 1000)).toFixed(2)}x realtime`,
    `bake UI: ${ui(r.bake.ui)}`,
  ];
  if (r.scrub) {
    lines.push(`scrub UI: ${ui(r.scrub.ui)}`);
    lines.push(
      `presses: ${r.scrub.presses.map((p) => `${p.firstMs}/${p.worstMs} ms${p.bakingAtPress ? '*' : ''}`).join(', ')} (first frame / worst while held, * = a bake was running)`,
    );
  }
  lines.push(`per second ms: ${r.bake.seconds.map((x) => (x.skipped ? `${x.s}:live` : `${x.s}:${x.ms}`)).join(' ')}`);
  return lines.join('\n');
}

/** `?bench=bake` in the web version's address: a run starts on its own once a composition is shown and has had a few
 * seconds to load (opened with `?open=` too, a script can measure a device with no one pressing anything). */
export function benchFromLink() {
  let href = '';
  try {
    href = ((globalThis.top ?? globalThis) as { location?: { href?: string } }).location?.href ?? '';
  } catch {
    return;
  }
  if (!href || new URL(href).searchParams.get('bench') !== 'bake') return;
  let shownSince = 0;
  const t = setInterval(() => {
    const w = scopes().find((s) => !s.closed);
    if (!w || benchPhase() !== 'off') return;
    const ready = w.run(() => !!composition() && !!timeline()?.duration);
    if (!ready) return void (shownSince = 0);
    shownSince ||= Date.now();
    if (Date.now() - shownSince < 8000) return;
    clearInterval(t);
    w.run(() => startBench());
  }, 500);
}
