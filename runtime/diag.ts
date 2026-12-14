// Diagnosis: named spans on the hot paths of playing and rendering, and a delay that can be put into any one of them.
// Off by default and then nearly free (one boolean test). On, each span is kept in a ring buffer (no allocation per
// span) and read back as a Chrome trace (chrome://tracing, Perfetto). A delay added to one span shows whether it is on
// the critical path (causal profiling, as Coz does it): if a millisecond more there costs the frame rate a
// millisecond's worth, it is worth speeding up; if the frame rate does not move, it is not, however long it takes.
//
// Turned on in a page by ?diag=1 (or ?diag=stage.paint:5,footage.draw:2 for delays in ms), in Node by MOGA_DIAG=1
// (or MOGA_DIAG=render.capture:5). Names are "part.step": stage.paint, footage.frame, footage.draw, host.time,
// render.paint, render.grab, render.capture, render.write, render.encode. In Node, MOGA_DIAG_OUT=<file> writes the
// trace there when the process exits.

const spec = (() => {
  const g = globalThis as { location?: { search: string }; process?: { env: Record<string, string | undefined> } };
  if (g.location) return new URLSearchParams(g.location.search).get('diag');
  return g.process?.env.MOGA_DIAG ?? null;
})();

/** Whether spans are being kept. */
export const on = spec !== null && spec !== '0';
const delays = new Map<string, number>();
if (on)
  for (const part of spec!.split(',')) {
    const [name, ms] = part.split(':');
    if (ms && Number(ms) > 0) delays.set(name, Number(ms));
  }

const SIZE = 1 << 16;
const names: string[] = [];
const ids = new Map<string, number>();
const which = new Uint16Array(SIZE);
const starts = new Float64Array(SIZE);
const ends = new Float64Array(SIZE);
let next = 0;
const now = () => performance.now();
const id = (name: string) => ids.get(name) ?? (ids.set(name, names.push(name) - 1), names.length - 1);
const keep = (name: string, t0: number) => {
  const i = next++ & (SIZE - 1);
  which[i] = id(name);
  starts[i] = t0;
  ends[i] = now();
};
// a busy wait: the delay is spent where the span is (a timer would let other work run in it)
const stall = (ms: number) => {
  const until = now() + ms;
  while (now() < until);
};

/**
 * Always kept, whatever `on` says, and nearly free (a few integer adds a frame): how much the stage drew. `frames`
 * played (counted by host.ts as it plays), `painted` elements painted, and `still` those whose box (transform, opacity, clip, filter) came out
 * exactly as the frame before: work that changed nothing on screen. The Studio's probe (studio/perf.ts) reads it once a
 * second; perf scripts read it as `window.MOGA_TALLY`.
 */
export const tally = { frames: 0, painted: 0, still: 0, decodedSamples: 0, decodeLate: 0 };
/** Tallies one element painted: its box is its place, turn, scale and opacity from `p` plus `more` (clip, blur, zoom);
 * the same box as the frame before is still. */
export function box(e: { _box?: string }, p: Record<string, any>, more: string) {
  const now = `${p.x},${p.y},${p.anchorX},${p.anchorY},${p.tiltX},${p.tiltY},${p.rotate},${p.scale},${p.opacity},${more}`;
  tally.painted++;
  lastStill = e._box === now;
  if (lastStill) tally.still++;
  e._box = now;
}
let lastStill = false;

/**
 * What each element cost while `costs.on` (the profile operation turns it on in its own page; otherwise nothing is
 * kept): per element id, the frames it was painted in, the ms of the stage's own work for it (its props, a component's
 * renderAt), the ms a code layer's page took to draw its frame, and the frames its box came out as the frame before.
 */
export const costs = { on: false, by: new Map<string, { n: number; ms: number; waitMs: number; still: number }>() };
const costOf = (id: string) => costs.by.get(id) ?? (costs.by.set(id, { n: 0, ms: 0, waitMs: 0, still: 0 }), costs.by.get(id)!);
/** Where one element's paint starts (0 when costs are off); costEnd counts it against the element. */
export function costStart(): number {
  if (!costs.on) return 0;
  lastStill = false;
  return now();
}
export function costEnd(id: string, t0: number): void {
  if (!t0) return;
  const c = costOf(id);
  c.n++;
  c.ms += now() - t0;
  if (lastStill) c.still++;
}
/** The costs so far; `on` given starts the count over (true) or stops it (false). */
export function costsSince(on?: boolean) {
  if (on !== undefined) {
    costs.on = on;
    costs.by.clear();
  }
  return Object.fromEntries(costs.by);
}
/** A code layer's frame, timed until its page has drawn it when costs are on. */
export function waited<T>(id: string, p: Promise<T>): Promise<T> {
  if (!costs.on) return p;
  const t0 = now();
  return p.finally(() => (costOf(id).waitMs += now() - t0));
}
if ('document' in globalThis) (globalThis as { MOGA_TALLY?: typeof tally }).MOGA_TALLY = tally;

/** Runs fn as the span `name` (and its delay, if one is set). */
export function span<T>(name: string, fn: () => T): T {
  if (!on) return fn();
  const t0 = now();
  const d = delays.get(name);
  if (d) stall(d);
  const r = fn();
  if (r instanceof Promise) return r.finally(() => keep(name, t0)) as T;
  keep(name, t0);
  return r;
}

/** The spans kept so far (the latest SIZE), as Chrome trace events. */
export function trace(pid = 1) {
  const out: { name: string; ph: 'X'; ts: number; dur: number; pid: number; tid: number }[] = [];
  for (let k = Math.max(0, next - SIZE); k < next; k++) {
    const i = k & (SIZE - 1);
    out.push({ name: names[which[i]], ph: 'X', ts: starts[i] * 1000, dur: (ends[i] - starts[i]) * 1000, pid, tid: 1 });
  }
  return out;
}

/** Per span: how many, total and p95 time in ms. */
export function summary() {
  const by = new Map<string, number[]>();
  for (const e of trace()) (by.get(e.name) ?? by.set(e.name, []).get(e.name)!).push(e.dur / 1000);
  return Object.fromEntries(
    [...by].map(([n, d]) => {
      d.sort((a, b) => a - b);
      return [n, { n: d.length, total: +d.reduce((a, b) => a + b, 0).toFixed(2), p95: +d[Math.floor(d.length * 0.95)].toFixed(3) }];
    }),
  );
}

// Node: the trace written on exit where MOGA_DIAG_OUT says
const g = globalThis as { process?: { env: Record<string, string | undefined>; on(e: string, f: () => void): void } };
const out = on && !('location' in globalThis) ? g.process?.env.MOGA_DIAG_OUT : undefined;
if (out)
  g.process!.on('exit', () => {
    const fs = (globalThis as { process?: { getBuiltinModule?(m: string): any } }).process?.getBuiltinModule?.('node:fs');
    fs?.writeFileSync(out, JSON.stringify({ traceEvents: trace(), summary: summary() }));
  });
