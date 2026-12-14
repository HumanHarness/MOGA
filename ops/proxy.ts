// Proxies (as Premiere's and WeftCut's): a lighter copy of a heavy clip that the stage plays while someone edits, so a
// 4K or ProRes clip plays smoothly where its own bytes would not. At most 720 px high, H.264 with a key frame every half
// second and no B-frames (a jump decodes at most half a second), no sound (the stage plays the clip's own,
// ops/sound-conform.ts). Every frame is the original's, at the original's time: the proxy is used only when it has as
// many frames as the clip, and its index takes the clip's own stills-to-frames map, so the frame the stage shows at a
// moment is the one a render shows then. The stage and engine read proxies only for preview, while playing
// or scrubs; stills, renders, exports and an agent's look read the clip itself. A proxy is a cache, kept with the clip's
// stills (ops/footage-cache.ts): within their budget, the one used longest ago going first, and made again when asked.
import fs from 'node:fs';
import path from 'node:path';
import { addedToClip, usedClip } from './footage-cache.ts';
import { ffmpeg, runFfmpeg } from './ffmpeg.ts';
import { clipFolder, clipIndexAsync, clipProbe, referenceFile, sourceTiming, type FootageIndex } from './references.ts';

/** The tallest proxy: a clip taller than this gets one. */
export const PROXY_HEIGHT = 720;

const proxyOf = (dir: string, src: string) => {
  const out = `${clipFolder(dir, src)}.proxy`;
  return { out, file: path.join(out, 'proxy.mp4'), probe: path.join(out, 'proxy.probe.json') };
};

/** A proxy is for a clip in the project or linked to it, not for MOGA's own files under out/ (baked seconds). */
const proxied = (src: string) => !/^\/?out\//.test(src);

/** The clip's proxy file when it is made (and noted as used, so the cache keeps it while the stage reads it), else null. */
export function readyProxy(dir: string, src: string): string | null {
  if (!proxied(src)) return null;
  const { out, file } = proxyOf(dir, src);
  if (!fs.existsSync(path.join(out, 'done')) || !fs.existsSync(file)) return null;
  usedClip(out);
  return file;
}

type Encoder = 'h264_videotoolbox' | 'h264_nvenc' | 'h264_vaapi' | 'libx264';
const encoders: Encoder[] =
  process.platform === 'darwin' ? ['h264_videotoolbox'] : process.platform === 'win32' ? ['h264_nvenc'] : ['h264_nvenc', 'h264_vaapi'];
const quality: Record<Encoder, string[]> = {
  h264_videotoolbox: ['-b:v', '5M'],
  h264_nvenc: ['-preset', 'p4', '-rc', 'vbr', '-cq', '23', '-b:v', '0', '-forced-idr', '1'],
  h264_vaapi: ['-qp', '23'],
  libx264: ['-preset', 'veryfast', '-crf', '23'],
};
export const proxyArgs = (f: string, to: string, encoder: Encoder = 'libx264') => [
  '-v',
  'error',
  '-y',
  ...(encoder === 'h264_vaapi' ? ['-vaapi_device', '/dev/dri/renderD128'] : []),
  '-i',
  f,
  '-map',
  '0:v:0',
  '-an',
  '-sn',
  '-dn',
  // every frame at its own time: none dropped, none repeated
  '-fps_mode',
  'passthrough',
  '-vf',
  `scale=-2:'2*trunc(min(${PROXY_HEIGHT},ih)/2)'` + (encoder === 'h264_vaapi' ? ',format=nv12,hwupload' : ',format=yuv420p'),
  '-c:v',
  encoder,
  ...quality[encoder],
  '-bf',
  '0',
  '-force_key_frames',
  'expr:gte(t,n_forced*0.5)',
  '-tag:v',
  'avc1',
  '-movflags',
  '+faststart',
  to,
];

const making = new Map<string, Promise<string | null>>();
/** Clips whose proxy came out with other frames than theirs: not made again while this process runs. */
const refused = new Set<string>();
// Two jobs let a second import start while the first is probing, without launching
// an encoder per file on a folder drop. Only one software encoder runs at a time.
const lanes: Promise<unknown>[] = [Promise.resolve(), Promise.resolve()];
let software: Promise<unknown> = Promise.resolve();
let lane = 0;
async function encode(f: string, tmp: string): Promise<Encoder> {
  for (const encoder of encoders) {
    try {
      await runFfmpeg(ffmpeg(), proxyArgs(f, tmp, encoder));
      return encoder;
    } catch {
      // An installed encoder may have no matching device or no free session.
    }
  }
  const run = software.then(() => runFfmpeg(ffmpeg(), proxyArgs(f, tmp)));
  software = run.catch(() => {});
  await run;
  return 'libx264';
}

// Limit probes too. A folder drop can otherwise start hundreds of ffprobe processes
// before the first job reaches the encoder queue.
const probing = new Set<string>();
const probes: Promise<void>[] = [Promise.resolve(), Promise.resolve()];
let probe = 0;
/** Queue the same work on import and on first playback. A failed proxy never fails the import. */
export function prepareProxy(dir: string, src: string) {
  if (!proxied(src)) return;
  const key = JSON.stringify([dir, src]);
  if (probing.has(key)) return;
  const slot = probe++ % probes.length;
  const job = probes[slot]
    .then(() => playIndexAsync(dir, src, 30))
    .then(
      () => {},
      () => {},
    )
    .finally(() => probing.delete(key));
  probes[slot] = job;
  probing.add(key);
}

/** The engine samples the proxy by frame number but maps stills on the original time base. */
export async function proxyTiming(dir: string, src: string) {
  if (!readyProxy(dir, src)) {
    prepareProxy(dir, src);
    return null;
  }
  return sourceTiming(referenceFile(dir, src), clipProbe(dir, src));
}

/** Makes the clip's proxy, once: two asks share one run. Null when it cannot be one (its frames are not the clip's). */
export function makeProxy(dir: string, src: string): Promise<string | null> {
  const f = referenceFile(dir, src);
  const { out, file } = proxyOf(dir, src);
  const was = making.get(out);
  if (was) return was;
  if (refused.has(out)) return Promise.resolve(null);
  if (readyProxy(dir, src)) return Promise.resolve(file);
  const slot = lane++ % lanes.length;
  const made = lanes[slot].then(async (): Promise<string | null> => {
    fs.mkdirSync(out, { recursive: true });
    const tmp = path.join(out, `.part-${process.pid}.mp4`);
    try {
      const encoder = await encode(f, tmp);
      // the same frames, or none: a proxy with one frame more or less would show the wrong one at every moment after it
      const [own, mine] = await Promise.all([clipIndexAsync(f, clipProbe(dir, src), 30), clipIndexAsync(tmp, `${tmp}.probe.json`, 30)]);
      if (!mine.index || mine.samples !== own.samples) {
        refused.add(out);
        return null;
      }
      if (proxyOf(dir, src).out !== out) return null;
      const timing = await sourceTiming(f, clipProbe(dir, src));
      fs.renameSync(tmp, file);
      const marker = path.join(out, 'done');
      fs.writeFileSync(`${tmp}.done`, JSON.stringify({ ...timing, encoder }));
      fs.renameSync(`${tmp}.done`, marker);
      addedToClip(out, fs.statSync(file).size);
      return file;
    } finally {
      fs.rmSync(tmp, { force: true });
      fs.rmSync(`${tmp}.probe.json`, { force: true });
      fs.rmSync(`${tmp}.done`, { force: true });
    }
  });
  lanes[slot] = made.catch(() => {});
  const p = made.finally(() => making.delete(out));
  making.set(out, p);
  return p;
}

/**
 * What the stage decodes for a clip while it plays: its proxy's index with the clip's own stills-to-frames map
 * (`proxy: true`: read its bytes with &proxy), when the clip is taller than PROXY_HEIGHT or in a codec the stage cannot
 * decode, and its proxy is made; else the clip's own index (null: stills). A clip that wants a proxy and has none
 * starts making it, for the next time the stage opens the clip.
 */
export async function playIndexAsync(dir: string, src: string, fps: number): Promise<(FootageIndex & { proxy?: true }) | null> {
  const own = await clipIndexAsync(referenceFile(dir, src), clipProbe(dir, src), fps);
  if (!proxied(src) || !(own.height > PROXY_HEIGHT || (!own.index && own.height > 0))) return own.index;
  const ready = readyProxy(dir, src);
  if (!ready) {
    makeProxy(dir, src).catch(() => {});
    return own.index;
  }
  const mine = await clipIndexAsync(ready, proxyOf(dir, src).probe, fps);
  if (!mine.index || mine.samples !== own.samples) return own.index;
  return { ...mine.index, frames: own.frames, proxy: true };
}
