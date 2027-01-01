// One moga-gpu kept running per project to draw a TSX composition's stills (covers, ops/covers.ts; the still, look and
// sheet tools), instead of starting the engine for every call (#1675). Starting it, finding a GPU and compiling the
// source took most of a cover's time; kept, a 1080p cover costs its draw and its read back.
//
// - Speaks the engine protocol (engine/src/protocol.rs) to `moga-gpu --serve --media <project>`, which reads the
//   project's pictures and clips and finds the faces a source draws with as `--source` does, so a still drawn here is
//   the one the command line draws.
// - Kept while it is used and let go of IDLE_MS after the last still: its input closed, it ends. A project not drawn
//   for a while holds no GPU memory, and one that is drawn again starts it once. One waits at most, the last used, and
//   a second after its last still it keeps its compiled programs and no pictures, clips or targets. Neither an engine waiting nor its
//   timer keeps this process running (a command line ends once its still is drawn): only a request asked does.
// - One request at a time (the engine is borrowed for the whole of each). A still that is stopped (its fiber
//   interrupted) asks nothing more; an answer already asked for is read and dropped, so the next one reads its own.
// - A source is loaded again only when it or a file it imports changed.
// - A font added to the project (fonts/fonts.css) starts another engine: a running one reads the project's faces once.
// - A width asks the engine to shrink the frame on the GPU before reading it back (`pixels` with `width`): a 640-pixel
//   cover of a 1080p composition reads 0.9 MB, not 7.9.
// - A composition with `<Html>` layers is not drawn here: its pages are drawn by CEF in the command line's process
//   (`--outside cef`, ops/engine-render.ts engineCommand), which a session does not run. `stills` answers null for it.
import { spawn, type ChildProcessByStdio } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { Effect, Semaphore } from 'effect';
import { engineMissing } from './engine-package.ts';
import { engineBinary, engineEnv, engineMemoryArgs, ENGINE_MEMORY_UPGRADE } from './engine-render.ts';
import { sourceFiles } from './engine-preview.ts';
import { partReader } from './parts.ts';
import { writePng } from './png-work.ts';
import { viewChange, workingChange } from '../runtime/engine-colours.ts';
import type { EngineView } from './render.ts';
import { projectWorking } from './project-working.ts';
import { sheetStamp } from './project-fonts.ts';

/** How long a project's engine is kept after its last still. */
export const IDLE_MS = 30_000;

type Rate = { num: number; den: number };
type Answer = { json: Record<string, unknown> & { error?: string }; bytes: Buffer };
type Loaded = { key: string; rate: Rate; pages: boolean };
export type SessionStill = { frame: number; t: number; file: string; noGlyph?: string; unsupportedGlyphs?: string[] };

/** A running `moga-gpu --serve`: asked in order, answered in order. */
type Engine = {
  pool: string;
  /** the project's font sheet when it started: it reads the project's faces once, so another sheet takes another engine */
  fonts: string;
  ask(req: object, bytes?: Buffer): Effect.Effect<Answer, Error>;
  permit: Semaphore.Semaphore;
  loaded: Loaded | null;
  /** No further requests. A final answer may still be buffered on stdout. */
  retired: boolean;
  close(): void;
  /** the stills drawing with it now, and the timer letting go of it once none is */
  users: number;
  idle?: NodeJS.Timeout;
};

const frame = (b: Buffer) => {
  const len = Buffer.alloc(4);
  len.writeUInt32LE(b.length);
  return [len, b];
};

class Retired extends Error {}

function start(dir: string, memory: string[]): Engine {
  const p: ChildProcessByStdio<Writable, Readable, Readable> = spawn(engineBinary(), ['--serve', '--media', dir, ...memory], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: engineEnv(),
    windowsHide: true,
  });
  const waiting: ((a: Answer | Error) => void)[] = [];
  let err = '';
  let json: Buffer | null = null;
  // held (keeping this process running) only while an answer is owed
  const hold = (on: boolean) => {
    for (const h of [p, p.stdin, p.stdout, p.stderr] as unknown as { ref(): void; unref(): void }[]) {
      if (on) h.ref();
      else h.unref();
    }
  };
  hold(false);
  const engine: Engine = {
    pool: memory[1]!,
    fonts: sheetStamp(dir),
    permit: Semaphore.makeUnsafe(1),
    loaded: null,
    retired: false,
    users: 0,
    ask: (req, bytes) =>
      Effect.callback<Answer, Error>((resume) => {
        if (engine.retired) return resume(Effect.fail(new Retired('moga-gpu already exited')));
        if (!waiting.length) hold(true);
        waiting.push((a) => resume(a instanceof Error ? Effect.fail(a) : Effect.succeed(a)));
        p.stdin.write(Buffer.concat([...frame(Buffer.from(JSON.stringify(req))), ...frame(bytes ?? Buffer.alloc(0))]));
      }),
    close: () => p.stdin.end(),
  };
  p.stdout.on(
    'data',
    partReader((part) => {
      if (!json) {
        json = part;
        return;
      }
      const said = JSON.parse(json.toString()) as Answer['json'];
      json = null;
      // its GPU was lost or refused a frame (gpu::LOST, gpu::REFUSED) and it is ending: the next still starts another, on a new device
      if (said?.lost) retire();
      waiting.shift()?.({ json: said, bytes: part });
      if (!waiting.length) hold(false);
    }),
  );
  p.stderr.on('data', (d: Buffer) => (err = (err + d).slice(-4000)));
  const retire = () => {
    engine.retired = true;
    if (kept.get(dir) === engine) kept.delete(dir);
    clearTimeout(engine.idle);
  };
  const end = (why: Error) => {
    retire();
    for (const w of waiting.splice(0)) w(why);
    hold(false);
  };
  // exit can precede the last complete answer. Only close proves no more bytes will arrive.
  let pipe: Retired | undefined;
  p.on('exit', retire);
  p.on('error', (e) => end(new Error(fs.existsSync(engineBinary()) ? `moga-gpu (${engineBinary()}): ${e.message}` : engineMissing())));
  p.on('close', (code, by) => end(pipe ?? new Error(`moga-gpu ended (${code ?? by}): ${err.trim().split('\n').at(-1) ?? ''}`)));
  p.stdin.on('error', (e: NodeJS.ErrnoException) => {
    retire();
    if (e.code === 'EPIPE') pipe = new Retired(`moga-gpu: ${e.message}`);
    else end(new Error(`moga-gpu: ${e.message}`));
  });
  return engine;
}

const kept = new Map<string, Engine>();
/** The engine of the project in `dir` while the still asking draws: the one kept, or a new one when there is none or
 * it has ended. Let go of IDLE_MS after the last still using it. */
const engineOf = (dir: string) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      let e = kept.get(dir);
      const memory = engineMemoryArgs();
      if (e && !e.users && e.pool !== memory[1]) {
        letGoOfEngine(dir);
        e = undefined;
      }
      if (e && e.fonts !== sheetStamp(dir)) {
        // one still drawing ends with its last still
        letGoOfEngine(dir);
        kept.delete(dir);
        e = undefined;
      }
      if (!e) kept.set(dir, (e = start(dir, memory)));
      letGoOfOthers(dir);
      clearTimeout(e.idle);
      e.users++;
      return e;
    }),
    (e) =>
      Effect.sync(() => {
        if (--e.users) return;
        // one that ended (no engine built, a crash) draws nothing more: the next still starts another, so it is not
        // kept, nor a timer for it (#1805: each project drawn held one for IDLE_MS)
        if (e.retired) return;
        if (kept.get(dir) !== e) return e.close();
        letGoOfOthers(dir);
        e.idle = setTimeout(() => {
          if (kept.get(dir) === e) kept.delete(dir);
          e.close();
        }, IDLE_MS).unref();
      }),
  );

/** Engines that wait are let go of but for `dir`'s. The project list asks each project for a cover once, and an engine
 * waiting for each held up to 1.6 GB of video memory apiece for a still that did not come (#3246). */
function letGoOfOthers(dir: string): void {
  for (const other of kept.keys()) if (other !== dir) letGoOfEngine(other);
}

/** Let go of the engine of the project in `dir` now, not IDLE_MS after its last still: for a project closed or
 * deleted. One still drawing keeps it until that still is done. */
export function letGoOfEngine(dir: string): void {
  const e = kept.get(dir);
  if (!e || e.users) return;
  clearTimeout(e.idle);
  kept.delete(dir);
  e.close();
}
/** How many projects' engines are kept now (for leak checks). */
export const keptEngines = (): number => kept.size;

const fail = (what: string, a: Answer) => (a.json.error ? Effect.fail(new Error(`${what}: ${a.json.error}`)) : Effect.succeed(a));

/** `rel` of the files in `sources` loaded into `e`, unless it is already and nothing it imports changed. */
const load = (e: Engine, dir: string, rel: string, sources: string, lang: string | undefined, view: EngineView | undefined) =>
  Effect.gen(function* () {
    // the project's working space (ops/project-colour.ts), before any frame is drawn: a change draws every frame anew
    const working = workingChange(e, projectWorking(dir));
    if (working) yield* fail('working', yield* e.ask(working));
    // the display view the stills leave through (docs/decisions/colour.md#views), found by the engine in the config
    // the project's moga.json names; none for MOGA's own output
    const asked = viewChange(e, view ? { display: view.display, view: view.view } : null);
    if (asked) {
      const a = yield* e.ask(asked);
      if (a.json.error) {
        // the engine draws through none now
        viewChange(e, null);
        return yield* Effect.fail(new Error(`view ${view!.display} / ${view!.view}: ${a.json.error}`));
      }
    }
    const src = sourceFiles(path.join(sources, rel), undefined, lang);
    const key = JSON.stringify([src.entry, lang ?? '', Object.entries(src.files).sort(([a], [b]) => a.localeCompare(b))]);
    if (e.loaded?.key === key) return e.loaded;
    e.loaded = null;
    const checked = yield* fail(`load ${rel}`, yield* e.ask({ op: 'load', entry: src.entry, files: src.files, ...(lang ? { lang } : {}) }));
    if (checked.json.memoryProtocol !== 1) {
      e.close();
      return yield* Effect.fail(new Error(ENGINE_MEMORY_UPGRADE));
    }
    const diagnostics = (checked.json.diagnostics ?? []) as { severity: string; line: number; column: number; message: string }[];
    const errors = diagnostics.filter((d) => d.severity === 'error');
    if (errors.length)
      return yield* Effect.fail(new Error(`the engine cannot draw ${rel}: ${errors.map((d) => `${d.line}:${d.column} ${d.message}`).join('; ')}`));
    const meta = (yield* e.ask({ op: 'meta' })).json as { rate?: Rate } | null;
    if (!meta?.rate) return yield* Effect.fail(new Error(`the engine cannot draw ${rel}`));
    const paged = yield* fail('pageBake', yield* e.ask({ op: 'pageBake', at: { frame: 0, rate: meta.rate }, count: 1 }));
    e.loaded = { key, rate: meta.rate, pages: paged.json.none !== true };
    return e.loaded;
  });

/** PNGs of these frames of the TSX composition `rel` of the project in `dir`, named as the renderer names stills
 * (f00012.png), at most `width` wide (in proportion; the composition's own size when it is narrower or none is
 * asked), from the files in `sources` when given. Null for a composition with `<Html>` layers, which the command line draws. */
export const sessionStills = (
  dir: string,
  rel: string,
  frames: number[],
  o: { outDir: string; width?: number; transparent?: boolean; lang?: string; view?: EngineView; sources?: string },
): Effect.Effect<SessionStill[] | null, Error> =>
  Effect.suspend(() => {
    // Only the private in-engine work before the first outward effect is repeatable.
    let repeatable = true;
    return Effect.scoped(
      Effect.gen(function* () {
        const e = yield* engineOf(path.resolve(dir));
        return yield* e.permit.withPermit(
          Effect.gen(function* () {
            const loaded = yield* load(e, dir, rel, o.sources ?? dir, o.lang, o.view);
            if (loaded.pages) return null;
            fs.mkdirSync(o.outDir, { recursive: true });
            const out: SessionStill[] = [];
            for (const f of frames) {
              const at = { frame: f, rate: loaded.rate };
              const request = { op: 'pixels', at, ...(o.width ? { width: o.width } : {}), ...(o.transparent ? { ground: false } : {}) };
              const a = yield* fail(`frame ${f}`, yield* e.ask(request));
              const { width, height, noGlyph, unsupportedGlyphs } = a.json as { width: number; height: number; noGlyph?: string; unsupportedGlyphs?: string[] };
              if (a.bytes.length !== width * height * 4)
                return yield* Effect.fail(new Error(`moga-gpu read back ${a.bytes.length} bytes for ${width}×${height}`));
              const file = path.join(o.outDir, `f${String(f).padStart(5, '0')}.png`);
              repeatable = false;
              fs.writeFileSync(file, yield* Effect.tryPromise({ try: () => writePng(a.bytes, width, height), catch: (e) => e as Error }));
              out.push({
                frame: f,
                t: (f * loaded.rate.den) / loaded.rate.num,
                file,
                ...(noGlyph ? { noGlyph } : {}),
                ...(unsupportedGlyphs ? { unsupportedGlyphs } : {}),
              });
            }
            return out;
          }),
        );
      }),
    ).pipe(Effect.retry({ times: 1, while: (e) => repeatable && e instanceof Retired }));
  });
