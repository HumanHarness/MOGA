// A video layer's stills in the tab, decoded with the browser's own decoders (mediabunny) where the desktop asks ffmpeg:
// one frame at a time as the stage asks (footage), and look's still of a video (mediaStill). Reading a file's facts is
// web/src/media-read.ts: before a request is handled, every picture, video and sound under media/ is read once (ready),
// so what asks synchronously (a reference's length while listing; ffprobe's stand-in) is answered from that.
import type { Look } from '../../ops/input-look.ts';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'buffer';
import { VideoSampleSink, type Input, type VideoSample } from 'mediabunny';
import { stillOf, frameShown, inputOf as open, probeMedia, readAhead, readFacts, untagged } from './media-read.ts';

const MEDIA = /\.(mp4|mov|webm|m4v|mkv|mxf|mp3|wav|m4a|aac|ogg|flac|png|jpe?g|webp|gif|avif|bmp)$/i;

/** Reads one file's facts for probeMedia and the ffprobe stand-in (a video the tab just exported, which ready() never
 * saw). */
export const probe = (f: string) => readFacts(f).then(() => {});

/** Reads every picture, video and sound under the folder not read yet. */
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
  await readAhead(files);
}

/** ffprobe's JSON for a file read ahead (its path is the last argument), as spawnSync gives it: its video stream first
 * (as -select_streams v:0 answers), its sound after it. */
export function ffprobe(args: string[]) {
  const f = args[args.length - 1];
  try {
    const p = probeMedia(f);
    const fps = p.video?.fps ? `${Math.round(p.video.fps * 1000)}/1000` : undefined;
    const json = JSON.stringify({
      streams: [
        ...(p.video
          ? [{ codec_type: 'video', codec_name: p.video.codec, width: p.video.width, height: p.video.height, r_frame_rate: fps, avg_frame_rate: fps }]
          : []),
        ...(p.audio ? [{ codec_type: 'audio', codec_name: p.audio.codec }] : []),
      ],
      format: { ...(p.duration ? { duration: String(p.duration) } : {}), size: String(fs.statSync(f).size) },
    });
    return { status: 0, stdout: Buffer.from(json), stderr: Buffer.alloc(0) };
  } catch (e) {
    return { status: 1, stdout: Buffer.alloc(0), stderr: Buffer.from((e as Error).message) };
  }
}

/** Where a file's frames are being read: one decoder going forward, the frame it is at, the last JPEGs it made, and
 * the request in progress (one at a time per file). A frame is decoded once from its key frame and the next ones
 * follow from there; asking each frame on its own decoded from the key frame every time (a phone's footage with one
 * key frame at 0 s took 6 s a frame). */
type Cursor = {
  input: Input;
  it?: AsyncGenerator<VideoSample, void>;
  at?: VideoSample;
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
  const shows = (w?: VideoSample) => !!w && w.timestamp <= t + 1e-6 && t < w.timestamp + (w.duration || 1e-3) - 1e-6;
  // behind the decoder, or far ahead of it: start again from the key frame before t
  if (!c.at || t < c.at.timestamp || t > c.at.timestamp + AHEAD) {
    await c.it?.return();
    c.at?.close();
    c.it = new VideoSampleSink(v).samples(t);
    c.at = undefined;
  }
  while (!shows(c.at)) {
    const r = await c.it!.next();
    if (r.done) break;
    c.at?.close();
    c.at = r.value;
  }
  if (!c.at) throw new Error(`${path.basename(f)} has no frame at ${t}s`);
  // no wider than 1920 px, in the colours a render shows (an untagged clip is BT.601)
  const shown = await frameShown(c.at, await untagged(v));
  const w = Math.min(1920, shown.width);
  const h = Math.max(1, Math.round((shown.height * w) / shown.width));
  const canvas = new OffscreenCanvas(w, h);
  const g = canvas.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  shown.draw(g, 0, 0, w, h);
  shown.close();
  const jpg = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 })).arrayBuffer());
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
  o: { look?: Look; t?: number; region?: { x: number; y: number; w: number; h: number }; crop?: boolean } = {},
): Promise<string> {
  if (o.t === undefined) return f;
  const jpg = o.look ? await stillOf({ file: f }, { at: o.t, width: 1920, format: 'jpeg', look: o.look }) : await footage(f, 1000, Math.round(o.t * 1000));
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
