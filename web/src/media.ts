// What ffprobe and ffmpeg do for MOGA on the desktop, done in the tab with the browser's own decoders (mediabunny):
// reading a video's or a sound's length, size and frame rate, and a video's still for one frame (a video layer's
// footage). Reading is asynchronous here and synchronous in ops/references.ts, so the facts are read ahead: before a
// request is handled, every video and sound under media/ is read once (ready), and ffprobe's stand-in answers from them.
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'buffer';
import { ALL_FORMATS, BufferSource, CanvasSink, Input } from 'mediabunny';

const MEDIA = /\.(mp4|mov|webm|m4v|mkv|mp3|wav|m4a|aac|ogg|flac)$/i;
/** ffprobe's JSON for each file read, by its path. */
const probed = new Map<string, { mtime: number; json: string }>();
const inputs = new Map<string, { mtime: number; input: Input }>();

function open(f: string): Input {
  const mtime = fs.statSync(f).mtimeMs;
  const hit = inputs.get(f);
  if (hit && hit.mtime === mtime) return hit.input;
  const bytes = fs.readFileSync(f) as Uint8Array;
  const input = new Input({ source: new BufferSource(bytes.slice().buffer), formats: ALL_FORMATS });
  inputs.set(f, { mtime, input });
  return input;
}

async function probe(f: string) {
  const mtime = fs.statSync(f).mtimeMs;
  if (probed.get(f)?.mtime === mtime) return;
  let json: string;
  try {
    const input = open(f);
    const v = await input.getPrimaryVideoTrack();
    const duration = await input.computeDuration();
    const rate = v ? (await v.computePacketStats(120)).averagePacketRate : 0;
    const fps = Math.round((rate || 30) * 1000);
    json = JSON.stringify({
      streams: v ? [{ width: v.displayWidth, height: v.displayHeight, r_frame_rate: `${fps}/1000` }] : [],
      format: { duration: String(duration) },
    });
  } catch {
    json = JSON.stringify({ streams: [], format: {} });
  }
  probed.set(f, { mtime, json });
}

/** Reads every video and sound under the folder not read yet. */
export async function ready(dir: string) {
  const files: string[] = [];
  const walk = (d: string) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (MEDIA.test(e.name)) files.push(f);
    }
  };
  walk(path.join(dir, 'media'));
  await Promise.all(files.map(probe));
}

/** ffprobe's answer for a file read ahead (its path is the last argument), as spawnSync gives it. */
export function ffprobe(args: string[]) {
  const f = args[args.length - 1];
  const hit = f && probed.get(path.resolve(f));
  return hit
    ? { status: 0, stdout: Buffer.from(hit.json), stderr: Buffer.alloc(0) }
    : { status: 1, stdout: Buffer.alloc(0), stderr: Buffer.from(`${f} has not been read in this tab`) };
}

/** A video's still for frame n at fps, as a JPEG no wider than 1920 px (the desktop's /footage). */
export async function footage(f: string, fps: number, n: number): Promise<Uint8Array> {
  const v = await open(f).getPrimaryVideoTrack();
  if (!v) throw new Error(`${path.basename(f)} has no video`);
  const sink = new CanvasSink(v, { width: Math.min(1920, v.displayWidth) });
  const first = await v.getFirstTimestamp();
  const end = await v.computeDuration();
  const t = Math.min(Math.max(first, n / fps), Math.max(first, end - 1e-3));
  const got = (await sink.getCanvas(t)) ?? (await sink.getCanvas(first));
  if (!got) throw new Error(`${path.basename(f)} has no frame at ${t}s`);
  const c = got.canvas as OffscreenCanvas | HTMLCanvasElement;
  const blob =
    'convertToBlob' in c
      ? await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 })
      : await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.85));
  return new Uint8Array(await blob.arrayBuffer());
}
