// The stage's messages (runtime/host.ts) answered by MOGA's own engine: `load` fetches the composition as the engine's
// source (/api/engine-source) and its faces, `frame` draws one time, `play` runs the clock and answers `time` each frame
// and `ended` at the end. What the engine cannot draw exactly comes back as an `error` naming why, so the Studio keeps
// the DOM stage for it.
type Msg = { type: string; t?: number; seq?: number; request?: number; composition?: string; theme?: string };
type Engine = {
  addFont(bytes: Uint8Array, family?: string, ranges?: Uint32Array, weight?: number, italic?: boolean): void;
  loadFiles(entry: string, files: string): string;
  meta(): string;
  drawAt(t: number): unknown;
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

async function load(m: Msg) {
  const gen = ++loadGen;
  running = false;
  const e = await boot();
  const q = new URLSearchParams({ composition: m.composition ?? '', ...(m.theme ? { theme: m.theme } : {}) });
  const got = (await (await fetch(`/api/engine-source?${q}`)).json()) as {
    entry?: string;
    files?: Record<string, string>;
    sheets?: string[];
    skipped?: string;
    error?: string;
  };
  if (gen !== loadGen) return;
  if (!got.entry || !got.files) throw new Error(got.skipped ?? got.error ?? 'no engine source');
  await addFonts(e, got.sheets ?? []);
  const checked = JSON.parse(e.loadFiles(got.entry, JSON.stringify(got.files))) as {
    diagnostics: { severity: string; line: number; column: number; message: string }[];
  };
  const errors = checked.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length) throw new Error(errors.map((d) => `${d.line}:${d.column} ${d.message}`).join('\n'));
  const meta = JSON.parse(e.meta()) as { width: number; height: number; fps: number; duration: number };
  canvas.width = meta.width;
  canvas.height = meta.height;
  duration = meta.duration;
  e.drawAt(t);
  reply({ type: 'loaded', engine: true, duration, fps: meta.fps, width: meta.width, height: meta.height, componentTags: [], seq: m.seq });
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
    reply({ type: 'time', t });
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
    return reply({ type: 'shown', t, request: m.request });
  }
  if (m.type === 'play' && typeof m.t === 'number') return play(m.t);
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
