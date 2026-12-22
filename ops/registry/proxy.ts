import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FfmpegMemoryError, runFfmpeg } from '../ffmpeg.ts';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Context } from '../context.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { engineBinary } from '../engine-render.ts';
import { MEDIA_REF, pathOf } from '../media-ids.ts';
import { referenceFile, referenceName } from '../references.ts';
import { adapt, preferences, resolved, savePreferences } from '../proxy-settings.ts';
import { proxyArgs, proxyVariant } from '../proxy-variants.ts';
import { prepareProxy, proxyWork } from '../proxy.ts';
import { proxyDemand, queueProxy } from '../proxy-jobs.ts';

function projectClip(ctx: Context, src: string) {
  const { dir, config } = ctx.project;
  const id = MEDIA_REF.exec(src);
  const ref = id ? pathOf(dir, id[1]) : src;
  if (!ref) throw new Error('Unknown video in this project');
  const linked = (config.references ?? []).some((l) => path.resolve(dir, l) === path.resolve(dir, ref));
  const f = referenceFile(dir, linked ? ref : ref.replace(/^\/(media\/)/, '$1'));
  const rel = path.relative(fs.realpathSync(dir), fs.realpathSync(f));
  if (!linked && (!rel.startsWith('media' + path.sep) || !path.relative(dir, f).startsWith('media' + path.sep)))
    throw new Error('Choose a video in media/ or a linked reference');
  return referenceName(dir, f);
}

// A listed encoder can still be unusable. Prove both directions using the
// installed native reader. The Studio uses browser decoders even in engine mode.
const run = promisify(execFile);
const checks = new Map<string, Promise<boolean>>();
function supported(format: 'prores' | 'dnxhr') {
  const tool = path.join(path.dirname(engineBinary()), process.platform === 'win32' ? 'moga-media.exe' : 'moga-media');
  if (!fs.existsSync(tool)) return Promise.resolve(false);
  const key = JSON.stringify([tool, fs.statSync(tool).mtimeMs, format]);
  const cached = checks.get(key);
  if (cached) return cached;
  const check = (async () => {
    const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'moga-proxy-'));
    const file = path.join(tmp, 'test.mov');
    const opts = { timeout: 15000, windowsHide: true };
    try {
      const args = proxyArgs('testsrc2=size=640x360:rate=24:duration=0.25', file, '1/24', format === 'prores' ? 'prores_ks' : 'dnxhd');
      args.splice(args.indexOf('-i'), 0, '-f', 'lavfi');
      await runFfmpeg('ffmpeg', args, { signal: AbortSignal.timeout(opts.timeout), waitMs: 2000 });
      await run(tool, [file, '--fps', '24', '--shuffle', '--stills', '6'], opts);
      return true;
    } catch (error) {
      // A media check refused under pressure can succeed after memory is returned.
      if (error instanceof FfmpegMemoryError) {
        checks.delete(key);
        throw error;
      }
      return false;
    } finally {
      await fs.promises.rm(tmp, { recursive: true, force: true });
    }
  })();
  checks.set(key, check);
  return check;
}
export const PROXY_OPERATIONS: Operation[] = [
  rpcOperation('proxy_settings', {
    fr: 'FR4',
    writes: true,
    idempotent: true,
    description:
      'Read or set local video preview preferences for this project on this device. Only the native player can use ProRes Proxy and DNxHR LB. Stills and exports always read originals.',
    run: async (ctx, input) => {
      const dir = ctx.project.dir;
      const browser = ctx.surface === 'http';
      const available = async (format: 'prores' | 'dnxhr') => {
        try {
          return !browser && (await supported(format));
        } catch (error) {
          if (error instanceof FfmpegMemoryError && input.format !== format) return false;
          throw error;
        }
      };
      const formats = { h264: true, prores: await available('prores'), dnxhr: await available('dnxhr') };
      if (input.format && !formats[input.format]) throw new Error('This player cannot create and read that format. Choose H.264.');
      const p = { ...preferences(dir), ...input };
      if (Object.keys(input).length) savePreferences(dir, p);
      return { ...p, effectiveSize: resolved(dir, p).size, formats };
    },
  }),
  rpcOperation('create_proxy', {
    fr: 'FR4',
    writes: true,
    positional: ['src'],
    description:
      'Create or retry the selected local preview copy for a video in media/ or a linked reference. Follow with jobs or stop with cancel. The CLI waits until finished.',
    run: async (ctx, { src }) => {
      const dir = ctx.project.dir;
      const p = resolved(dir);
      if (p.format !== 'h264' && (ctx.surface === 'http' || !(await supported(p.format))))
        throw new Error('This player cannot create and read that format. Choose H.264.');
      const work = proxyWork(proxyVariant(dir, projectClip(ctx, src), p), true);
      const job = queueProxy(ctx.renderer, work)!;
      return ctx.surface === 'cli' ? ctx.renderer.wait(job.id) : job;
    },
  }),
  rpcOperation('proxy_demand', {
    fr: 'FR4',
    writes: true,
    description:
      'Tell the preview queue which project videos this window needs next. Times are seconds until visible. Include decode misses only for uninterrupted playback.',
    run: (ctx, d) => {
      const dir = ctx.project.dir;
      const seen = new Set<string>();
      const clips = (d.busy ? [] : d.clips).flatMap((c) => {
        try {
          const src = projectClip(ctx, c.src);
          if (seen.has(src)) return [];
          seen.add(src);
          return [{ ...c, src }];
        } catch {
          return [];
        }
      });
      const demand = { ...d, clips };
      proxyDemand(dir, demand);
      const p = preferences(dir);
      const effectiveSize = adapt(dir, p, demand);
      const spec = { ...p, size: effectiveSize };
      if (!d.busy && p.mode !== 'original') for (const c of clips) prepareProxy(dir, c.src, c.missing || (!c.at && d.late), spec);
      return { effectiveSize };
    },
  }),
];
