// The stage's messages (runtime/host.ts) answered by MOGA's own engine: `load` fetches the composition as the engine's
// source (/api/engine-source) and its faces, `frame` draws one time, `play` runs the clock and answers `time` each frame
// and `ended` at the end. What the engine cannot draw exactly comes back as an `error` naming why, so the Studio keeps
// the DOM stage for it. Picking and following answer from the engine's own boxes (`boxes`, `hit`): `follow`, `pick`,
// `hit` (a marquee or lasso), `drawn` and `near`, each in the DOM stage's words (runtime/host.ts); `solo` draws only
// the elements named, or leaves those hidden out.
import { onFrame, picks, type Box, type Outline } from './region.ts';
import { groundsLast, nearestOver } from '../core/near.ts';
import { tunedSource, type Editable } from './engine-tune.ts';

type Pick = { scene: string; layer: string };
type Msg = {
  type: string;
  t?: number;
  to?: number;
  seq?: number;
  request?: number;
  composition?: string;
  /** a TSX composition of the project, by path (compositions/<name>.tsx), loaded as written */
  tsx?: string;
  theme?: string;
  picks?: Pick[];
  x?: number;
  y?: number;
  hover?: boolean;
  region?: Box;
  path?: Outline;
  layers?: string[];
  layer?: string;
  hidden?: string[];
  max?: number;
  tune?: Tune | null;
  wants?: { id: string; attr: string }[];
};
type Tune = Record<string, Record<string, unknown>>;
/** core/preview-boxes.ts `PreviewBox`, as the engine answers it: the local box's corners in frame pixels. */
type EngineBox = { id: string; quad: [number, number][]; visible: boolean };
type Engine = {
  addFont(bytes: Uint8Array, family?: string, ranges?: Uint32Array, weight?: number, italic?: boolean): void;
  loadFiles(entry: string, files: string): string;
  meta(): string;
  drawAt(t: number): unknown;
  boxes(t: number, ids: string): string;
  hit(t: number, x: number, y: number): string;
  valueAt(id: string, attr: string, t: number): string;
  setShown(solo: string, hidden: string): void;
};
type Face = { family: string; weight: number | null; italic: boolean; ranges: [number, number][]; url?: string; base64?: string };
type NshWindow = Window & { nsh?: { postMessage(data: string): void } };

const reply = (m: unknown) => {
  const s = JSON.stringify(m);
  const w = window as NshWindow;
  if (w.nsh) w.nsh.postMessage(s);
  else if (parent !== window) parent.postMessage(s, '*');
};

const canvas = document.getElementById('stage') as HTMLCanvasElement;
let engine: Engine | null = null;
let facesIn: ((css: string) => string) | null = null;
let fontsAdded = false;
let duration = 0;
let t = 0;
let running = false;
let loadGen = 0;
/** Each element the Studio can pick, by id, with the group (scene) it is in (ops/engine-preview.ts `pickable`). */
let owners: Record<string, string> = {};
let follow: Pick[] = [];
/** The Studio's solo and hide (runtime/host.ts `soloedOut`): what it leaves out is neither drawn nor picked. */
let solo: string[] = [];
let hidden: string[] = [];
const shownHere = (id: string) => (!solo.length || solo.includes(id)) && !hidden.includes(id);
let width = 0;
let height = 0;

/** Where the elements named are drawn at `at`, in drawing order (back to front), each as the box around its corners. */
function boxesAt(at: number, ids: string[]): { id: string; box: Box }[] {
  if (!engine || !ids.length) return [];
  return (JSON.parse(engine.boxes(at, JSON.stringify(ids))) as EngineBox[])
    .filter((b) => b.visible)
    .map((b) => {
      const xs = b.quad.map((q) => q[0]),
        ys = b.quad.map((q) => q[1]);
      const x = Math.min(...xs),
        y = Math.min(...ys);
      return { id: b.id, box: { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y } };
    });
}
const followed = () =>
  boxesAt(
    t,
    follow.map((p) => p.layer),
  ).map(({ id, box }) => ({ scene: follow.find((p) => p.layer === id)!.scene, layer: id, box }));
/** Every pickable element drawn at `at`, with its group and box (runtime/host.ts `drawnNow`). */
const drawnAt = (at: number) => boxesAt(at, Object.keys(owners).filter(shownHere)).map(({ id, box }) => ({ element: id, scene: owners[id]!, box }));
/** The message's own time (`t`, or `t` to `to`, a note's stretch), else the frame shown. */
const timesOf = (m: Msg) => (typeof m.t !== 'number' ? [t] : typeof m.to === 'number' && m.to > m.t ? [m.t, m.to] : [m.t]);

async function boot(): Promise<Engine> {
  if (engine) return engine;
  if (!('gpu' in navigator)) throw new Error('this web view has no WebGPU: the preview stays on the DOM stage');
  const pkg = await import('/engine/pkg/moga_gpu.js' as string);
  await pkg.default();
  facesIn = pkg.WebEngine.facesIn;
  engine = (await pkg.createEngine(canvas)) as Engine;
  return engine;
}

/** Every face of a stylesheet, its files fetched relative to the sheet. */
async function addSheet(e: Engine, href: string) {
  const css = await (await fetch(href)).text();
  const faces = JSON.parse(facesIn!(css)) as Face[];
  await Promise.all(
    faces.map(async (f) => {
      const bytes = f.base64
        ? Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))
        : new Uint8Array(await (await fetch(new URL(f.url!, new URL(href, location.href)))).arrayBuffer());
      e.addFont(bytes, f.family, new Uint32Array(f.ranges.flat()), f.weight ?? undefined, f.italic);
    }),
  );
}

/** The stage's faces (the stylesheets runtime/stage.html links) and the packs'. */
async function addFonts(e: Engine, sheets: string[]) {
  if (fontsAdded) return;
  const html = await (await fetch(new URL('./stage.html', location.href))).text();
  const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => new URL(m[1]!, new URL('./stage.html', location.href)).href);
  for (const href of [...links, ...sheets]) await addSheet(e, href).catch(() => {});
  fontsAdded = true;
}

/** What is loaded: the composition and theme, and the values tuned and not yet written (the load's, then each `tune`). */
let shown: { composition: string; tsx?: string; theme?: string; tune: Tune | null } | null = null;
/** The source last loaded untuned, with the spans the engine can edit in it: a tune of a placing number is set there. */
let untuned: { entry: string; files: Record<string, string>; editable: Editable[] } | null = null;

/** The engine's source for what `shown` names, loaded into the engine; false when a newer load or tune replaced it. */
async function source(e: Engine, gen: () => boolean): Promise<{ pickable?: Record<string, string> } | false> {
  const s = shown!;
  const q = new URLSearchParams({
    ...(s.tsx ? { tsx: s.tsx } : { composition: s.composition, ...(s.theme ? { theme: s.theme } : {}) }),
    ...(s.tune ? { tune: JSON.stringify(s.tune) } : {}),
  });
  const got = (await (await fetch(`/api/engine-source?${q}`)).json()) as {
    entry?: string;
    files?: Record<string, string>;
    sheets?: string[];
    skipped?: string;
    error?: string;
    pickable?: Record<string, string>;
  };
  if (!gen()) return false;
  if (!got.entry || !got.files) throw new Error(got.skipped ?? got.error ?? 'no engine source');
  await addFonts(e, got.sheets ?? []);
  const editable = compile(e, got.entry, got.files);
  untuned = s.tune ? null : { entry: got.entry, files: got.files, editable };
  return got;
}

/** Compiles the files into the engine; answers the spans it can edit, or throws its errors. */
function compile(e: Engine, entry: string, files: Record<string, string>): Editable[] {
  const checked = JSON.parse(e.loadFiles(entry, JSON.stringify(files))) as {
    diagnostics: { severity: string; line: number; column: number; message: string }[];
    editable?: Editable[];
  };
  const errors = checked.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length) throw new Error(errors.map((d) => `${d.line}:${d.column} ${d.message}`).join('\n'));
  return checked.editable ?? [];
}

async function load(m: Msg) {
  const gen = ++loadGen;
  running = false;
  const e = await boot();
  shown = { composition: m.composition ?? '', tsx: m.tsx, theme: m.theme, tune: m.tune ?? null };
  const got = await source(e, () => gen === loadGen);
  if (!got) return;
  const meta = JSON.parse(e.meta()) as { width: number; height: number; fps: number; duration: number };
  canvas.width = width = meta.width;
  canvas.height = height = meta.height;
  owners = got.pickable ?? {};
  duration = meta.duration;
  e.drawAt(t);
  reply({ type: 'loaded', engine: true, duration, fps: meta.fps, width: meta.width, height: meta.height, componentTags: [], seq: m.seq });
}

/** A tuned placing number is set in the untuned source and compiled again here (runtime/engine-tune.ts), at once; any
 * other tune is converted with the composition and loaded again (about a second: the converter runs each time), the
 * frame shown staying until it lands, and tunes that come meanwhile are taken together once it does. */
let tuning = false;
async function tune(over: Tune | null) {
  if (!shown || !engine) return;
  shown = { ...shown, tune: over };
  if (tuning) return;
  const fast = untuned && (over ? tunedSource(untuned.files[untuned.entry]!, untuned.editable, over, !!shown.tsx) : untuned.files[untuned.entry]!);
  if (untuned && fast) {
    compile(engine, untuned.entry, { ...untuned.files, [untuned.entry]: fast });
    if (!running) engine.drawAt(t);
    return;
  }
  tuning = true;
  try {
    for (let want = shown.tune; ; want = shown.tune) {
      const gen = loadGen;
      const got = await source(engine, () => gen === loadGen);
      if (!got || shown.tune === want) break;
    }
    if (!running) engine.drawAt(t);
  } finally {
    tuning = false;
  }
}

function play(from: number) {
  const e = engine;
  if (!e) return;
  running = true;
  const t0 = performance.now() - from * 1000;
  const tick = () => {
    if (!running) return;
    t = (performance.now() - t0) / 1000;
    if (t >= duration) {
      running = false;
      t = duration;
      e.drawAt(t);
      return reply({ type: 'ended' });
    }
    e.drawAt(t);
    reply(follow.length ? { type: 'time', t, boxes: followed() } : { type: 'time', t });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

async function handle(m: Msg) {
  if (m.type === 'load') return load(m);
  if (m.type === 'frame' && typeof m.t === 'number') {
    running = false;
    t = m.t;
    engine?.drawAt(t);
    if (follow.length) reply({ type: 'boxes', t, boxes: followed() });
    return reply({ type: 'shown', t, request: m.request });
  }
  if (m.type === 'follow') {
    follow = Array.isArray(m.picks) ? m.picks.filter((p) => typeof p?.scene === 'string' && typeof p?.layer === 'string') : [];
    return reply({ type: 'boxes', t, boxes: followed() });
  }
  if (!engine) return;
  if (m.type === 'solo') {
    solo = Array.isArray(m.layers) ? m.layers : m.layer ? [m.layer] : [];
    hidden = Array.isArray(m.hidden) ? m.hidden : [];
    engine.setShown(JSON.stringify(solo), JSON.stringify(hidden));
    if (!running) engine.drawAt(t);
    return;
  }
  if (m.type === 'pick' && typeof m.x === 'number' && typeof m.y === 'number') {
    // the element under the point and the groups holding it, innermost first, as far as the Studio can pick them
    const under = (JSON.parse(engine.hit(t, m.x, m.y)) as string[]).filter((id) => id in owners && shownHere(id));
    const found = boxesAt(t, under).sort((a, b) => under.indexOf(a.id) - under.indexOf(b.id));
    const ordered = groundsLast(
      found.map(({ id, box }) => ({ layer: id, box })),
      { w: width, h: height },
    );
    return reply({ type: 'pick', hover: !!m.hover, seq: m.seq, scene: owners[ordered[0]?.layer ?? ''] ?? '', layers: ordered });
  }
  if (m.type === 'hit' && m.region) {
    const r = m.region;
    const path = Array.isArray(m.path) ? m.path : null;
    const inRegion = (at: number) =>
      drawnAt(at).filter(({ box }) => {
        const seen = onFrame(box, width, height);
        return !!seen && picks(seen, r, path);
      });
    if (typeof m.t === 'number' && typeof m.to === 'number' && m.to > m.t) {
      // a stretch: every frame of it
      const seen = new Set<string>();
      let first = '';
      for (let at = m.t; at <= m.to + 1e-6; at += 1 / 30)
        for (const d of inRegion(at)) {
          first ||= d.scene;
          seen.add(d.element);
        }
      return reply({ type: 'hit', seq: m.seq, scene: first, layers: [...seen], boxes: {} });
    }
    const got = inRegion(typeof m.t === 'number' ? m.t : t);
    return reply({
      type: 'hit',
      seq: m.seq,
      scene: got[0]?.scene ?? '',
      layers: got.map((d) => d.element),
      boxes: Object.fromEntries(got.map((d) => [d.element, d.box])),
    });
  }
  if (m.type === 'values') {
    const e = engine;
    const at = typeof m.t === 'number' ? m.t : t;
    const values = Object.fromEntries((m.wants ?? []).map(({ id, attr }) => [`${id}/${attr}`, JSON.parse(e.valueAt(id, attr, at)) as unknown]));
    return reply({ type: 'values', seq: m.seq, values });
  }
  if (m.type === 'drawn') return reply({ type: 'drawn', seq: m.seq, drawn: drawnAt(typeof m.t === 'number' ? m.t : t) });
  if (m.type === 'near') {
    const times = timesOf(m);
    const frames = times.map(drawnAt);
    const near = nearestOver(frames, m.layers ?? [], { w: width, h: height }, m.max);
    return reply({
      type: 'near',
      seq: m.seq,
      near: near.map(({ frame, ...n }) => ({
        ...n,
        scene: frames[frame]!.find((d) => d.element === n.element)!.scene,
        ...(times.length > 1 ? { t: times[frame] } : {}),
      })),
    });
  }
  if (m.type === 'play' && typeof m.t === 'number') return play(m.t);
  if (m.type === 'tune') return tune(m.tune ?? null);
  if (m.type === 'pause') {
    running = false;
    return reply({ type: 'time', t });
  }
}

addEventListener('message', (e) => {
  if (typeof e.data !== 'string' || !e.data.startsWith('{')) return;
  let m: Msg;
  try {
    m = JSON.parse(e.data);
  } catch {
    return;
  }
  handle(m).catch((err) => reply({ type: 'error', message: String(err?.message ?? err), ...(m.type === 'load' ? { seq: m.seq } : {}) }));
});
reply({ type: 'hello', engine: true });
