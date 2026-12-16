// Baking the preview (docs/decisions/studio.md#baked-frames): frames of a composition drawn ahead by MOGA's engine and
// kept on this computer, so the preview shows them instead of drawing them again. The engine draws them (moga-gpu
// `--bake`), the frames the preview and an export draw, and keeps each losslessly as MOG2 in out/baked/engine/ under
// its frame key (what it draws, this engine, and the project's files: ops/engine-baked.ts `bakedStamp`): the file and
// key the engine preview's own bake keeps a frame under (runtime/engine-bake.ts), so each shows what the other baked,
// and an edit bakes again only the frames it changed. Only a TSX composition bakes, as only one exports (#1497): a
// composition in JSON is migrated to TSX (convert_project), and until then plays live. Part of the operation registry.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { rpcOperation, type Operation } from '../operation.ts';
import type { Context } from '../context.ts';
import type { BakeStatus } from '../../core/bake-rpc.ts';
import { bakeBudget } from '../disk-budget.ts';
import { BAKED_ENGINE, bakedStamp, pruneBakedFrames } from '../engine-baked.ts';
import { engineBinary, engineCommand, hasPages } from '../engine-render.ts';
import { tsxTarget } from '../tsx-target.ts';

/** How far the second baking now got, for the Studio (`/api/events` `bake`): its project, composition and second, and
 * the share of its frames done, a few times a second. */
export type BakeProgress = {
  project: string;
  composition: string;
  second: number;
  share: number;
  request?: string;
};
export const bakeEvents = new EventEmitter();
const PROGRESS_MS = 100;

/** What a bake needs of a composition's format, as `moga-gpu --summary` tells it. */
type Format = { fps: number; frames: number; pages: boolean };

/** The composition's format, as the engine compiles it; an error names what does not compile. */
function formatOf(file: string): Promise<Format> {
  return new Promise((resolve, reject) => {
    const p = spawn(engineBinary(), ['--source', file, '--summary'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '',
      err = '';
    p.stdout.on('data', (b: Buffer) => (out += b));
    p.stderr.on('data', (b: Buffer) => (err += b));
    p.on('error', (e) => reject(new Error(`moga-gpu (${engineBinary()}): ${e.message}`)));
    p.on('close', () => {
      try {
        const said = JSON.parse(out) as {
          composition: { fps: number; duration: number; elements?: { kind?: string }[] } | null;
          diagnostics: { message: string }[];
        };
        const c = said.composition;
        if (!c) throw new Error(`the engine cannot draw it: ${said.diagnostics.map((d) => d.message).join('; ')}`);
        resolve({ fps: c.fps, frames: Math.round(c.duration * c.fps), pages: hasPages(c.elements) });
      } catch (e) {
        reject(out ? e : new Error(`moga-gpu --summary: ${err.trim().split('\n').at(-1) ?? ''}`));
      }
    });
  });
}

/** The composition as the engine draws it: its TSX file and format, or null for one in JSON (or a language). */
async function engineTarget(ctx: Context, i: { composition: string; lang?: string }): Promise<{ file: string; f: Format } | null> {
  const rel = tsxTarget(ctx.project.dir, { composition: i.composition, lang: i.lang });
  if (!rel) return null;
  const file = path.join(ctx.project.dir, rel);
  return { file, f: await formatOf(file) };
}

/** The seconds a composition in JSON has: none of them bakes. */
const jsonSeconds = (ctx: Context, i: { composition: string; lang?: string }) => {
  const c = ctx.project.compiled({ composition: i.composition, lang: i.lang });
  return Math.ceil(c.frames / c.meta.fps);
};

/** Frames `from`..`to` (both in) of a second's range as the engine draws them. */
const framesOf = (f: Format, second: number) => {
  const fps = Math.round(f.fps);
  const from = second * fps;
  return { from, to: Math.min(f.frames, from + fps) - 1 };
};

type Engine = { file: string; f: Format };
type Said = {
  n?: number;
  key?: string;
  done?: boolean;
  drawn?: number;
  kept?: number;
  keys?: string[];
};

/** moga-gpu over frames from..to of `e`: `--keys` lists their keys, `--bake` draws and keeps those not kept. Each line it
 * prints is handed to `line`; the last is its summary. Stopped (the process killed) by `signal`. */
function engine(ctx: Context, e: Engine, from: number, to: number, mode: string[], line: (s: Said) => void, signal?: AbortSignal): Promise<Said> {
  const run = engineCommand(e.f.pages, ctx.project.dir);
  const args = ['--source', e.file, '--media', ctx.project.dir, '--from', String(from), '--to', String(to), '--stamp', bakedStamp(ctx.project.dir), ...mode];
  return new Promise((resolve, reject) => {
    const p = spawn(run.bin, [...args, ...run.outside], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: run.env,
      signal,
      killSignal: 'SIGKILL',
    });
    let rest = '',
      err = '',
      last: Said | undefined;
    p.stdout.on('data', (b: Buffer) => {
      const lines = (rest + b).split('\n');
      rest = lines.pop()!;
      for (const l of lines) {
        if (!l.trim()) continue;
        last = JSON.parse(l) as Said;
        line(last);
      }
    });
    p.stderr.on('data', (b: Buffer) => (err += b));
    p.on('error', reject);
    p.on('close', (code) => {
      if (code === 0 && last?.done !== undefined) resolve(last);
      else if (code === 0 && mode.includes('--keys') && last) resolve(last);
      else reject(new Error(err.trim().split('\n').at(-1) || `moga-gpu exited ${code}`));
    });
  });
}

/** Every frame's key, and whether its file is kept, by second. */
async function keysBySecond(ctx: Context, e: Engine) {
  const fps = Math.round(e.f.fps);
  const seconds = Math.ceil(e.f.frames / fps);
  const said = e.f.frames ? await engine(ctx, e, 0, e.f.frames - 1, ['--keys'], () => {}) : { keys: [] };
  const keys = (said as { keys?: string[] }).keys ?? [];
  const dir = path.join(ctx.project.dir, BAKED_ENGINE);
  const kept = new Set(fs.existsSync(dir) ? fs.readdirSync(dir) : []);
  return Array.from({ length: seconds }, (_, s) => {
    const of = keys.slice(s * fps, (s + 1) * fps);
    return {
      second: s,
      keys: of,
      baked: of.length > 0 && of.every((k) => kept.has(`${k}.rgba.z`)),
    };
  });
}

export const BAKE_OPERATIONS: Operation[] = [
  rpcOperation('bake_status', {
    writes: false,
    idempotent: true,
    fr: 'FR4',
    description:
      "List the seconds of a composition whose frames the engine has baked as it is now. With keys, each second's frame keys (the files in out/baked/engine/).",
    positional: ['composition'],
    run: async (ctx, i) => {
      const e = await engineTarget(ctx, i);
      if (!e) return { seconds: jsonSeconds(ctx, i), baked: [] };
      const all = await keysBySecond(ctx, e);
      const status: BakeStatus = {
        seconds: all.length,
        baked: all.filter((s) => s.baked).map((s) => s.second),
      };
      if (i.keys) status.frames = Object.fromEntries(all.map((s) => [s.second, s.keys]));
      return status;
    },
  }),
  rpcOperation('bake', {
    writes: true,
    idempotent: true,
    fr: 'FR4',
    description:
      'Bake seconds of a composition for the preview: each frame drawn by the engine, as the preview and an export draw it, and kept in out/baked/engine/ by its key, which the preview shows instead of drawing it. Frames already baked as the composition is now are kept. Without seconds, the whole film. Only a TSX composition bakes; one in JSON plays live until it is migrated (convert_project).',
    positional: ['composition'],
    run: async (ctx, i) => {
      const t0 = Date.now();
      const e = await engineTarget(ctx, i);
      const base = {
        composition: i.composition,
        theme: i.theme ?? 'light',
        motion: i.motion ?? 'full',
        scale: 1,
        previewScale: 1,
      };
      if (!e) {
        const all = jsonSeconds(ctx, i);
        const asked = (i.seconds ?? Array.from({ length: all }, (_, s) => s)).filter((s: number) => s >= 0 && s < all);
        return {
          ...base,
          seconds: asked.length,
          baked: 0,
          kept: 0,
          skipped: asked.length,
          ms: Date.now() - t0,
        };
      }
      const fps = Math.round(e.f.fps);
      const all = Math.ceil(e.f.frames / fps);
      const seconds = [...new Set<number>(i.seconds ?? Array.from({ length: all }, (_, s) => s))].filter((s) => s >= 0 && s < all).sort((a, b) => a - b);
      const keys: Record<number, string[]> = {};
      let baked = 0,
        kept = 0,
        drawn = 0;
      const project = path.resolve(ctx.project.dir);
      // one engine run per stretch of seconds in a row: it starts (compiles, loads faces, opens the device) once
      const runs: number[][] = [];
      for (const s of seconds) {
        const last = runs.at(-1);
        if (last && last.at(-1) === s - 1) last.push(s);
        else runs.push([s]);
      }
      try {
        for (const run of runs) {
          ctx.signal?.throwIfAborted();
          const from = framesOf(e.f, run[0]!).from,
            to = framesOf(e.f, run.at(-1)!).to;
          // the frames each second has had kept so far, told as its share
          const done = new Map<number, number>();
          let told = 0;
          const said = await engine(
            ctx,
            e,
            from,
            to,
            ['--bake', path.join(ctx.project.dir, BAKED_ENGINE), ...(i.fresh ? ['--fresh'] : [])],
            (l) => {
              if (l.n === undefined) return;
              const second = Math.floor(l.n / fps);
              const n = (done.get(second) ?? 0) + 1;
              done.set(second, n);
              const { from: a, to: b } = framesOf(e.f, second);
              const now = Date.now();
              if (n < b - a + 1 && now - told < PROGRESS_MS) return;
              told = now;
              const p: BakeProgress = {
                project,
                composition: i.composition,
                second,
                share: Math.min(1, n / (b - a + 1)),
                request: i.request,
              };
              bakeEvents.emit('bake', p);
            },
            ctx.signal,
          );
          drawn += said.drawn ?? 0;
          for (const s of run) {
            const { from: a, to: b } = framesOf(e.f, s);
            keys[s] = (said.keys ?? []).slice(a - from, b - from + 1);
            if (done.has(s)) baked++;
            else kept++;
          }
        }
      } finally {
        pruneBakedFrames(ctx.project.dir, bakeBudget(i.keep));
      }
      return {
        ...base,
        seconds: seconds.length,
        baked,
        kept,
        skipped: 0,
        drawn,
        ...(i.keys ? { frames: keys } : {}),
        ms: Date.now() - t0,
      };
    },
  }),
];
