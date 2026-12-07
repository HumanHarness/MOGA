// What ffprobe and ffmpeg do for MOGA on the desktop, done in the tab with the browser's own decoders (mediabunny):
// reading a video's or a sound's length, size and frame rate, and a video's still for one frame (a video layer's
// footage). Reading is asynchronous here and synchronous in ops/references.ts, so the facts are read ahead: before a
// request is handled, every video and sound under media/ is read once (ready), and ffprobe's stand-in answers from them.
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'buffer';
import { ALL_FORMATS, CanvasSink, CustomSource, Input, type WrappedCanvas } from 'mediabunny';

const MEDIA = /\.(mp4|mov|webm|m4v|mkv|mp3|wav|m4a|aac|ogg|flac)$/i;
/** ffprobe's JSON for each file read, by its path. */
const probed = new Map<string, { mtime: number; json: string }>();
const inputs = new Map<string, { mtime: number; input: Input }>();

function open(f: string): Input {
  const mtime = fs.statSync(f).mtimeMs;
  const hit = inputs.get(f);
  if (hit && hit.mtime === mtime) return hit.input;
  // read in place, a range at a time (mediabunny keeps a few MB of it): never a second copy of the whole file
  const input = new Input({ source: fileSource(f), formats: ALL_FORMATS });
  inputs.set(f, { mtime, input });
  return input;
}

/** A file in the tab's file system as mediabunny reads it: its size, then the byte ranges it asks for. */
function fileSource(f: string) {
  return new CustomSource({
    getSize: () => fs.statSync(f).size,
    read: (start, end) => {
      const out = new Uint8Array(end - start);
      const fd = fs.openSync(f, 'r');
      try {
        fs.readSync(fd, out, 0, end - start, start);
      } finally {
        fs.closeSync(fd);
      }
      return out;
    },
    prefetchProfile: 'fileSystem',
  });
}

/** Reads one file's facts for the ffprobe stand-in (a video the tab just exported, which ready() never saw). */
export async function probe(f: string) {
  const mtime = fs.statSync(f).mtimeMs;
  if (probed.get(f)?.mtime === mtime) return;
  let json: string;
  try {
    const input = open(f);
    const v = await input.getPrimaryVideoTrack();
    const duration = await input.computeDuration();
    const rate = v ? (await v.computePacketStats(120)).averagePacketRate : 0;
    const fps = Math.round((rate || 30) * 1000);
    const a = v ? await input.getPrimaryAudioTrack() : null;
    json = JSON.stringify({
      // the video first, as -select_streams v:0 answers; its sound after it, for a check of a whole file (render)
      streams: v
        ? [
            { codec_type: 'video', codec_name: v.codec ?? undefined, width: v.displayWidth, height: v.displayHeight, r_frame_rate: `${fps}/1000` },
            ...(a ? [{ codec_type: 'audio', codec_name: a.codec ?? undefined }] : []),
          ]
        : [],
      format: { duration: String(duration), size: String(fs.statSync(f).size) },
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

/** Where a file's frames are being read: one decoder going forward, the frame it is at, the last JPEGs it made, and
 * the request in progress (one at a time per file). A frame is decoded once from its key frame and the next ones
 * follow from there; asking each frame on its own decoded from the key frame every time (a phone's footage with one
 * key frame at 0 s took 6 s a frame). */
type Cursor = {
  input: Input;
  it?: AsyncGenerator<WrappedCanvas, void>;
  at?: WrappedCanvas;
  jpgs: Map<string, Uint8Array>;
  busy: Promise<unknown>;
};
const cursors = new Map<string, Cursor>();
/** How far ahead a frame may be and still be read by going on from the current one rather than seeking anew. */
const AHEAD = 2;
const KEPT = 8;

/** A video's still for frame n at fps, as a JPEG no wider than 1920 px (the desktop's /footage). */
export function footage(f: string, fps: number, n: number): Promise<Uint8Array> {
  // a file the project names but this tab does not have (a Marketplace project's media not downloaded yet, or lost from
  // browser storage) is a rejection the caller answers with a 404, never a throw out of the service worker's message
  // handler: that reached the start screen as "could not start", once for every frame the video layer asked for
  let input: Input;
  try {
    input = open(f);
  } catch (e) {
    return Promise.reject(e instanceof Error ? e : new Error(String(e)));
  }
  let c = cursors.get(f);
  if (!c || c.input !== input) cursors.set(f, (c = { input, jpgs: new Map(), busy: Promise.resolve() }));
  const cur = c;
  const next = cur.busy.then(
    () => frameAt(f, cur, fps, n),
    () => frameAt(f, cur, fps, n),
  );
  cur.busy = next.catch(() => {});
  return next;
}

async function frameAt(f: string, c: Cursor, fps: number, n: number): Promise<Uint8Array> {
  const v = await c.input.getPrimaryVideoTrack();
  if (!v) throw new Error(`${path.basename(f)} has no video`);
  const first = await v.getFirstTimestamp();
  const end = await v.computeDuration();
  const t = Math.min(Math.max(first, n / fps), Math.max(first, end - 1e-3));
  const key = `${n}/${fps}`;
  const kept = c.jpgs.get(key);
  if (kept) return kept;
  const shows = (w?: WrappedCanvas) => !!w && w.timestamp <= t + 1e-6 && t < w.timestamp + (w.duration || 1e-3) - 1e-6;
  // behind the decoder, or far ahead of it: start again from the key frame before t
  if (!c.at || t < c.at.timestamp || t > c.at.timestamp + AHEAD) {
    await c.it?.return();
    c.it = new CanvasSink(v, { width: Math.min(1920, v.displayWidth) }).canvases(t);
    c.at = undefined;
  }
  while (!shows(c.at)) {
    const r = await c.it!.next();
    if (r.done) break;
    c.at = r.value;
  }
  if (!c.at) throw new Error(`${path.basename(f)} has no frame at ${t}s`);
  const canvas = c.at.canvas as OffscreenCanvas | HTMLCanvasElement;
  const blob =
    'convertToBlob' in canvas
      ? await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 })
      : await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/jpeg', 0.85));
  const jpg = new Uint8Array(await blob.arrayBuffer());
  c.jpgs.set(key, jpg);
  if (c.jpgs.size > KEPT) c.jpgs.delete(c.jpgs.keys().next().value!);
  return jpg;
}

/** What look shows of a file under media/ or a reference, written to out (ops/references.ts referenceFrame on the
 * desktop): a picture as it is; a video's frame at t, with the circled region outlined as ffmpeg's drawbox does, or
 * only that region (crop). */
export async function mediaStill(
  f: string,
  out: string,
  o: { t?: number; region?: { x: number; y: number; w: number; h: number }; crop?: boolean } = {},
): Promise<string> {
  if (o.t === undefined) return f;
  const jpg = await footage(f, 1000, Math.round(o.t * 1000));
  let bytes: Uint8Array = jpg;
  const r = o.region;
  if (r) {
    const pic = await createImageBitmap(new Blob([jpg as Uint8Array<ArrayBuffer>]));
    // the region is in the video's own pixels; the still may be scaled down to 1920 wide
    const k = pic.width / ((await open(f).getPrimaryVideoTrack())?.displayWidth || pic.width);
    const c = o.crop ? new OffscreenCanvas(Math.max(1, Math.round(r.w * k)), Math.max(1, Math.round(r.h * k))) : new OffscreenCanvas(pic.width, pic.height);
    const g = c.getContext('2d')!;
    if (o.crop) g.drawImage(pic, -r.x * k, -r.y * k);
    else {
      g.drawImage(pic, 0, 0);
      g.strokeStyle = 'rgba(103, 80, 164, 0.9)';
      g.lineWidth = 6;
      g.strokeRect(r.x * k + 3, r.y * k + 3, r.w * k - 6, r.h * k - 6);
    }
    bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 })).arrayBuffer());
    pic.close();
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, Buffer.from(bytes));
  return out;
}
