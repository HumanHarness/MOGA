// Proxies (as Premiere's and WeftCut's): a lighter copy of a heavy clip that the stage plays while someone edits, so a
// 4K or ProRes clip plays smoothly where its own bytes would not. At most 720 px high, H.264 with a key frame every half
// second and no B-frames (a jump decodes at most half a second), no sound (the stage plays the clip's own,
// ops/sound-conform.ts). Every frame is the original's, at the original's time: the proxy is used only when it has as
// many frames as the clip, and its index takes the clip's own stills-to-frames map, so the frame the stage shows at a
// moment is the one a render shows then. Only the stage's own decoder reads a proxy (runtime/footage.ts), while it plays
// or scrubs; stills, renders, exports and an agent's look read the clip itself. A proxy is a cache, kept with the clip's
// stills (ops/footage-cache.ts): within their budget, the one used longest ago going first, and made again when asked.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { addedToClip, usedClip } from './footage-cache.ts';
import { ffmpeg } from './ffmpeg.ts';
import { clipFolder, clipIndexAsync, clipProbe, referenceFile, type FootageIndex } from './references.ts';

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
  if (!fs.existsSync(path.join(out, 'done'))) return null;
  usedClip(out);
  return file;
}

export const proxyArgs = (f: string, to: string) => [
  '-v',
  'error',
  '-y',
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
  `scale=-2:'2*trunc(min(${PROXY_HEIGHT},ih)/2)'`,
  '-c:v',
  'libx264',
  '-preset',
  'veryfast',
  '-crf',
  '23',
  '-bf',
  '0',
  '-force_key_frames',
  'expr:gte(t,n_forced*0.5)',
  '-pix_fmt',
  'yuv420p',
  '-tag:v',
  'avc1',
  '-movflags',
  '+faststart',
  to,
];

const making = new Map<string, Promise<string | null>>();
/** Clips whose proxy came out with other frames than theirs: not made again while this process runs. */
const refused = new Set<string>();
// one proxy at a time: making one takes a core or more for a while, and the stage plays the clip meanwhile
let queue: Promise<unknown> = Promise.resolve();

/** Makes the clip's proxy, once: two asks share one run. Null when it cannot be one (its frames are not the clip's). */
export function makeProxy(dir: string, src: string): Promise<string | null> {
  const f = referenceFile(dir, src);
  const { out, file } = proxyOf(dir, src);
  const was = making.get(out);
  if (was) return was;
  if (refused.has(out)) return Promise.resolve(null);
  if (fs.existsSync(path.join(out, 'done'))) return Promise.resolve(file);
  const made = queue.then(async (): Promise<string | null> => {
    fs.mkdirSync(out, { recursive: true });
    const tmp = path.join(out, `.part-${process.pid}.mp4`);
    try {
      await run(ffmpeg(), proxyArgs(f, tmp));
      // the same frames, or none: a proxy with one frame more or less would show the wrong one at every moment after it
      const [own, mine] = await Promise.all([clipIndexAsync(f, clipProbe(dir, src), 30), clipIndexAsync(tmp, `${tmp}.probe.json`, 30)]);
      if (!mine.index || mine.samples !== own.samples) {
        refused.add(out);
        fs.rmSync(out, { recursive: true, force: true });
        return null;
      }
      fs.renameSync(tmp, file);
      fs.rmSync(`${tmp}.probe.json`, { force: true });
      fs.writeFileSync(path.join(out, 'done'), '');
      addedToClip(out, fs.statSync(file).size);
      return file;
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  });
  queue = made.catch(() => {});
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

const run = (cmd: string, args: string[]) =>
  new Promise<void>((ok, fail) => {
    const p = spawn(cmd, args);
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', fail);
    p.on('close', (code) => (code ? fail(new Error(`${cmd}: ${err.trim()}`)) : ok()));
  });
