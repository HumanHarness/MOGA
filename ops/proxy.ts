// Local preview copies only. Stills, inspection and exports open the original.
// Job ownership and process-wide admission belong to the render pipeline.
import path from 'node:path';

import { runFfmpeg, softwareH264 } from './ffmpeg.ts';
import { vaapiNode } from './linux-gpu.ts';
import { clipIndexAsync, clipProbe, proxyProbe, referenceFile, type FootageIndex } from './references.ts';
import { resolved } from './proxy-settings.ts';
import { proxyArgs, proxyVariant, readVariant, selectVariant, writeVariant, type ProxyVariant, type Encoder } from './proxy-variants.ts';
import type { ProxyControl, ProxySpec, ProxyWork } from './proxy-work.ts';

export { proxyArgs };
export const PROXY_HEIGHT = 720;
const eligible = (w: number, h: number, decodable: boolean) => !decodable || Math.max(w, h) > 1280 || Math.min(w, h) > PROXY_HEIGHT;
/** The hardware encoders to try, in order. */
const encoders = (vaapi?: string): Encoder[] => (process.platform === 'darwin' ? ['h264_videotoolbox'] : vaapi ? ['h264_nvenc', 'h264_vaapi'] : ['h264_nvenc']);
const small = new Set<string>();
const proxied = (src: string) => !/^\/?out[\\/]/.test(src);
type Queue = (work: ProxyWork) => (() => Promise<{ status: string; error?: string }>) | undefined;
const queues = new Map<string, Set<Queue>>();
const report = new Map<Queue, (event: string, e: unknown, src: string) => void>();
function failed(dir: string, event: string, e: unknown, src: string) {
  const first = queues.get(dir)?.values().next().value;
  if (first) report.get(first)?.(event, e, src);
}
/** How many proxy queues are bound now: one per renderer not yet closed (tests check each is let go). */
export const proxyQueues = (): number => report.size;
export function bindProxyQueue(dir: string, queue: Queue, onError: (event: string, e: unknown, src: string) => void) {
  report.set(queue, onError);
  const local = queues.get(dir) ?? new Set<Queue>();
  queues.set(dir, local);
  local.add(queue);
  return () => {
    report.delete(queue);
    local.delete(queue);
    if (!local.size) queues.delete(dir);
  };
}

/** On Windows, NVENC held about 320 MiB more than libx264 for a short proxy
 * with similar elapsed time. Limit the software preference to that workload. */
export function preferSoftwareProxy(platform: NodeJS.Platform, spec: ProxySpec, width: number, height: number, frames: number) {
  return (
    platform === 'win32' && spec.format === 'h264' && spec.size <= 720 && frames <= 120 && Math.max(width, height) <= 1920 && Math.min(width, height) <= 1080
  );
}

async function encode(v: ProxyVariant, tmp: string, control: ProxyControl, source: Awaited<ReturnType<typeof proxyProbe>>): Promise<Encoder> {
  const { signal, progress } = control;
  const total = source.times.length;
  const vaapi = process.platform === 'linux' ? vaapiNode() : undefined;
  const run = async (encoder: Encoder, firstFrameMs?: number) => {
    signal.throwIfAborted();
    progress('encoding', 0, total);
    await runFfmpeg('ffmpeg', proxyArgs(v.source, tmp, source.timeBase, encoder, v.spec.size, source.fullRange, encoder === 'h264_vaapi' ? vaapi : undefined), {
      signal,
      background: true,
      firstFrameMs,
      progress: (n) => progress('encoding', n, total),
    });
    return encoder;
  };
  if (v.spec.format === 'h264') {
    if (preferSoftwareProxy(process.platform, v.spec, source.width, source.height, total)) {
      try {
        return await control.software(() => run('libx264'));
      } catch (e) {
        signal.throwIfAborted();
        // A hardware-only FFmpeg build may lack libx264. Keep the software slot
        // while retrying so this job still owns its place and memory lease.
        if (!/unknown encoder|encoder .*not found/i.test(String(e))) throw e;
        return run('h264_nvenc', 10_000);
      }
    }
    for (const encoder of encoders(vaapi))
      try {
        // Leave time for software even if both hardware drivers hang during initialization.
        return await run(encoder, 10_000);
      } catch (e) {
        signal.throwIfAborted();
        if (/no progress|no space left|permission denied|not on the PATH/i.test(String(e))) throw e;
      }
  }
  return control.software(() => run(v.spec.format === 'prores' ? 'prores_ks' : v.spec.format === 'dnxhr' ? 'dnxhd' : softwareH264()));
}

export function proxyWork(v: ProxyVariant, manual: boolean, needed = false): ProxyWork {
  const { dir, src, spec } = v;
  const work: ProxyWork = {
    dir,
    src,
    key: v.out,
    manual,
    ...spec,
    run: async (control) => {
      const { progress, signal } = control;
      if (!readVariant(v)) {
        progress('probing');
        const source = await proxyProbe(v.source, v.sourceProbe, signal, true);
        signal.throwIfAborted();
        const auto = eligible(source.width, source.height, source.decodable) || needed;
        if (!auto && !work.manual && resolved(dir).mode !== 'proxy') {
          small.add(v.out);
          return { original: true };
        }
        await control.beforeEncode();
        await writeVariant(v, signal, async (tmp) => {
          const encoder = await encode(v, tmp, control, source);
          progress('validating', source.times.length, source.times.length);
          const proxy = await proxyProbe(tmp, tmp + '.probe.json', signal, false);
          if (spec.format === 'h264' && !proxy.decodable) throw new Error('Unreadable H.264 proxy');
          return { source: { ...source, auto }, proxy, encoder };
        });
      }
      const ready = readVariant(v);
      if (!ready) throw new Error('Proxy was removed before validation finished');
      return { width: ready.width, height: ready.height, encoder: ready.encoder };
    },
  };
  return work;
}

function submit(v: ProxyVariant, manual: boolean, needed = false) {
  const local = queues.get(path.resolve(v.dir));
  if (!local?.size) throw new Error('No active proxy job runner for this project');
  const work = proxyWork(v, manual, needed);
  return Array.from(local, (q) => q(work))[0];
}

/** Import never has to wait for probing, admission, encoding or validation. */
export function prepareProxy(dir: string, src: string, needed = false, spec = resolved(dir)) {
  if (!proxied(src) || spec.mode === 'original') return;
  try {
    const v = proxyVariant(dir, src, spec);
    if ((spec.mode === 'auto' && !needed && small.has(v.out)) || readVariant(v)) return;
    submit(v, false, needed);
  } catch (e) {
    failed(dir, 'proxy.prepare', e, src);
  }
}

/** Explicit callers await the same job that imports and playback request. */
export async function makeProxy(dir: string, src: string): Promise<string | null> {
  const v = proxyVariant(dir, src, resolved(dir));
  if (readVariant(v)) return v.file;
  const result = await submit(v, true)?.();
  if (result?.status === 'failed') throw new Error(result.error);
  return readVariant(v) ? v.file : null;
}

// WebCodecs reads only indexed H.264 copies. A byte-range request keeps the
// identity of the file that supplied its index even after settings change.
function browserVariant(dir: string, src: string, pinned?: string, undecodable = false) {
  if (!proxied(src)) return null;
  const p = resolved(dir);
  if (!pinned && p.mode === 'original' && !undecodable) return null;
  const spec: ProxySpec = { size: p.size, format: 'h264' };
  const v = selectVariant(dir, src, spec, pinned);
  if (!pinned && p.mode === 'auto' && v && !readVariant(v)?.auto) return null;
  return v;
}
/** A finished H.264 proxy of `src` at any size, whatever the playback setting: the timeline's stills read it in
 * place of the file (ops/clip-stills.ts), as a still is drawn far below the proxy's resolution. */
export function anyProxy(dir: string, src: string): string | null {
  if (!proxied(src)) return null;
  return selectVariant(dir, src, { size: resolved(dir).size, format: 'h264' })?.file ?? null;
}
export function readyProxy(dir: string, src: string, pinned?: string) {
  return browserVariant(dir, src, pinned)?.file ?? null;
}

export async function proxyTiming(dir: string, src: string) {
  const v = browserVariant(dir, src);
  const marker = v && readVariant(v);
  if (!v || !marker) {
    prepareProxy(dir, src);
    return null;
  }
  return { times: marker.times, end: marker.end, variant: v.id };
}

export async function playIndexAsync(dir: string, src: string, fps: number): Promise<(FootageIndex & { proxy?: true; variant?: string }) | null> {
  const own = await clipIndexAsync(referenceFile(dir, src), clipProbe(dir, src), fps);
  if (!proxied(src)) return own.index;
  const p = resolved(dir);
  const v = browserVariant(dir, src, undefined, !own.index);
  if ((!v || v.spec.size !== p.size) && (p.mode === 'proxy' || eligible(own.index?.width ?? 0, own.height, !!own.index))) prepareProxy(dir, src);
  if (!v) return own.index;
  try {
    const mine = await clipIndexAsync(v.file, v.probe, fps);
    if (mine.index && mine.samples === own.samples) return { ...mine.index, frames: own.frames, proxy: true, variant: v.id };
  } catch (e) {
    failed(dir, 'proxy.open', e, src);
  }
  return own.index;
}
