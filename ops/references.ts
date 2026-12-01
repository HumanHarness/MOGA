// References (DP1.8): videos a person brings in to learn from: kept under the project's media/ folder, or linked where
// they already are on disk (moga.json "references", absolute paths; never copied). A reference opens
// like an asset, as one track of pixels: a person marks a stretch of it, and a part of its frame, as good or bad, and
// that mark lands in the library next to the marks on compositions, so an agent can ask "what here is worth copying,
// from when to when, and where on screen".
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

type Region = { x: number; y: number; w: number; h: number };

export const VIDEO = ['.mp4', '.mov', '.webm', '.m4v', '.mkv'];
export const IMAGE = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif'];
export const AUDIO = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'];
export const SUBTITLE = ['.srt', '.vtt', '.ass', '.ssa'];
export type MediaKind = 'video' | 'image' | 'audio' | 'subtitle';
export const mediaKind = (name: string): MediaKind | null => {
  const x = path.extname(name).toLowerCase();
  return VIDEO.includes(x) ? 'video' : IMAGE.includes(x) ? 'image' : AUDIO.includes(x) ? 'audio' : SUBTITLE.includes(x) ? 'subtitle' : null;
};

/** The images, sounds and subtitles under media/ (videos are listReferences'): path, kind and size in bytes. */
export function listMedia(dir: string): { path: string; name: string; kind: Exclude<MediaKind, 'video'>; bytes: number }[] {
  const root = path.join(dir, 'media');
  const out: { path: string; name: string; kind: Exclude<MediaKind, 'video'>; bytes: number }[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else {
        const k = mediaKind(e.name);
        if (k && k !== 'video') out.push({ path: path.relative(dir, f), name: e.name, kind: k, bytes: fs.statSync(f).size });
      }
    }
  };
  if (fs.existsSync(root)) walk(root);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

export type Reference = {
  /** media/ref.mov for a video in the project, an absolute path for a linked one: what marks and compare name it by. */
  path: string;
  name: string;
  duration: number;
  fps: number;
  width: number;
  height: number;
  bytes: number;
};

const probed = new Map<string, { mtime: number; ref: Reference }>();

/** The file of a reference: a path inside the project, or an absolute path to a linked video. */
export function referenceFile(dir: string, ref: string): string {
  const f = path.resolve(dir, ref);
  if (!path.isAbsolute(ref) && !f.startsWith(path.resolve(dir) + path.sep))
    throw new Error(`reference "${ref}" is outside the project: link it by its absolute path`);
  if (!fs.existsSync(f)) throw new Error(`reference "${ref}" not found (put videos under media/, or link them with link_reference)`);
  if (!VIDEO.includes(path.extname(f).toLowerCase())) throw new Error(`reference "${ref}" is not a video (${VIDEO.join(' ')})`);
  return f;
}
/** How a reference is named: relative inside the project, absolute outside it. */
export const referenceName = (dir: string, f: string) => {
  const r = path.relative(dir, f);
  return r.startsWith('..') || path.isAbsolute(r) ? path.resolve(f) : r.split(path.sep).join('/');
};

/** Duration, frame rate and size of a video, read with ffprobe (cached until the file changes). */
export function probeReference(dir: string, ref: string): Reference {
  const f = referenceFile(dir, ref);
  const st = fs.statSync(f);
  const hit = probed.get(f);
  if (hit && hit.mtime === st.mtimeMs) return hit.ref;
  const r = spawnSync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=width,height,r_frame_rate:format=duration',
    '-of',
    'json',
    f,
  ]);
  if (r.status) throw new Error('ffprobe: ' + r.stderr.toString().trim());
  const j = JSON.parse(r.stdout.toString()) as { streams?: { width: number; height: number; r_frame_rate: string }[]; format?: { duration?: string } };
  const s = j.streams?.[0];
  if (!s) throw new Error(`${ref} has no video`);
  const [n, d] = s.r_frame_rate.split('/').map(Number);
  const ref2: Reference = {
    path: referenceName(dir, f),
    name: path.basename(ref, path.extname(ref)),
    duration: +Number(j.format?.duration ?? 0).toFixed(3),
    fps: +(d ? n / d : n || 30).toFixed(3),
    width: s.width,
    height: s.height,
    bytes: st.size,
  };
  probed.set(f, { mtime: st.mtimeMs, ref: ref2 });
  return ref2;
}

/** Every video under media/, then the linked ones (a missing linked file is left out). */
export function listReferences(dir: string, linked: string[] = []): Reference[] {
  const root = path.join(dir, 'media');
  const out: Reference[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (VIDEO.includes(path.extname(e.name).toLowerCase())) out.push(probeReference(dir, path.relative(dir, f)));
    }
  };
  if (fs.existsSync(root)) walk(root);
  out.sort((a, b) => a.path.localeCompare(b.path));
  for (const l of linked) if (fs.existsSync(path.resolve(dir, l)) && !out.some((r) => r.path === path.resolve(dir, l))) out.push(probeReference(dir, l));
  return out;
}

/** One frame of a reference as a PNG: the whole frame with the region boxed, or (crop) only the region. */
export function referenceFrame(dir: string, ref: string, t: number, out: string, o: { region?: Region; crop?: boolean } = {}) {
  const f = referenceFile(dir, ref);
  const r = o.region;
  const vf = r
    ? o.crop
      ? `crop=${Math.round(r.w)}:${Math.round(r.h)}:${Math.round(r.x)}:${Math.round(r.y)}`
      : `drawbox=x=${Math.round(r.x)}:y=${Math.round(r.y)}:w=${Math.round(r.w)}:h=${Math.round(r.h)}:color=0x6750A4@0.9:t=6`
    : 'null';
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const p = spawnSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(Math.max(0, t)), '-i', f, '-frames:v', '1', '-vf', vf, out]);
  if (p.status || !fs.existsSync(out)) throw new Error('ffmpeg: ' + p.stderr.toString().trim());
  return out;
}

// Footage: a video shown inside a composition (a "video" layer). The stage page paints it one frame at a time, so the
// clip is decoded once into stills at the composition's frame rate (out/footage/<name>-<size>-<mtime>@<fps>/) and a
// frame is a file. Renders stay frame-exact and need no video codec in the browser.
const extracting = new Map<string, string[]>();
/** The still for frame n (0-based, at fps) of a video under media/ or a linked one; past the end it holds the last frame. */
export function footageFrame(dir: string, src: string, fps: number, n: number): string {
  const { out, frames } = footageStills(dir, src, fps);
  return path.join(out, frames[Math.max(0, Math.min(frames.length - 1, Math.floor(n)))]);
}
function footageStills(dir: string, src: string, fps: number): { out: string; frames: string[] } {
  const f = referenceFile(dir, src);
  const st = fs.statSync(f);
  const key = `${path.basename(f).replace(/[^A-Za-z0-9_.-]/g, '_')}-${st.size}-${Math.round(st.mtimeMs)}@${fps}`;
  const out = path.join(dir, 'out', 'footage', key);
  let frames = extracting.get(out);
  if (!frames) {
    if (!fs.existsSync(path.join(out, 'done'))) {
      fs.rmSync(out, { recursive: true, force: true });
      fs.mkdirSync(out, { recursive: true });
      // stills no wider than 3840 px, so a layer that zooms into part of a screen recording stays sharp; the layer scales them to its box
      const p = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', f, '-vf', `fps=${fps},scale='min(3840,iw)':-2`, '-q:v', '3', path.join(out, '%06d.jpg')]);
      if (p.status) throw new Error('ffmpeg: ' + p.stderr.toString().trim());
      fs.writeFileSync(path.join(out, 'done'), '');
    }
    frames = fs
      .readdirSync(out)
      .filter((x) => x.endsWith('.jpg'))
      .sort();
    if (!frames.length) throw new Error(`${src} has no frames`);
    extracting.set(out, frames);
  }
  return { out, frames };
}

/**
 * What the stage needs to decode a clip itself (WebCodecs) and still show the frame a render shows: the codec and its
 * configuration, every sample (byte offset, size, key frame, presentation time) in decode order, and `frames`, the
 * sample (in presentation order) behind each still footageFrame makes at fps. That is the choice ffmpeg's fps filter
 * makes: a still k shows the last frame whose time, rounded to the nearest k, is at most k (the first frame before it).
 * Null for a codec the stage cannot decode (anything but H.264); the stage then paints stills.
 */
export type FootageIndex = {
  codec: string;
  description: string;
  width: number;
  height: number;
  samples: { o: number; s: number; k: boolean; t: number }[];
  frames: number[];
};
const indexes = new Map<string, FootageIndex | null>();
export function footageIndex(dir: string, src: string, fps: number): FootageIndex | null {
  const f = referenceFile(dir, src);
  const st = fs.statSync(f);
  const key = `${f}-${st.size}-${Math.round(st.mtimeMs)}@${fps}`;
  if (indexes.has(key)) return indexes.get(key)!;
  const probe = (args: string[]) => {
    const p = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', ...args, '-of', 'json', f], { maxBuffer: 1 << 28 });
    if (p.status) throw new Error('ffprobe: ' + p.stderr.toString().trim());
    return JSON.parse(p.stdout.toString());
  };
  const s = probe(['-show_entries', 'stream=codec_name,codec_tag_string,width,height,time_base,start_time,extradata', '-show_data']).streams?.[0];
  let out: FootageIndex | null = null;
  const extra = Buffer.from(
    String(s?.extradata ?? '')
      .split('\n')
      .map((l) => l.slice(10, 49).replace(/ /g, ''))
      .join(''),
    'hex',
  );
  if (s?.codec_name === 'h264' && s.codec_tag_string === 'avc1' && extra[0] === 1 && extra.length > 4) {
    const [num, den] = String(s.time_base).split('/').map(Number);
    const start = Math.round(Number(s.start_time || 0) * (den / num));
    const samples = (probe(['-show_entries', 'packet=pts,pos,size,flags']).packets as { pts: number; pos: string; size: string; flags: string }[]).map((p) => ({
      o: Number(p.pos),
      s: Number(p.size),
      k: p.flags.startsWith('K'),
      t: ((p.pts - start) * num) / den,
    }));
    // stills, as the fps filter picks them: frame times rounded to the output rate (half away from zero)
    const shown = samples.map((x) => x.t).sort((a, b) => a - b);
    const r = shown.map((t) => Math.sign(t) * Math.round(Math.abs(t) * fps));
    const frames: number[] = [];
    const stills = footageStills(dir, src, fps).frames.length;
    for (let k = r[0], i = 0; frames.length < stills; k++) {
      while (i + 1 < r.length && r[i + 1] <= k) i++;
      frames.push(i);
    }
    const hex = (b: number) => b.toString(16).padStart(2, '0');
    out = {
      codec: `avc1.${hex(extra[1])}${hex(extra[2])}${hex(extra[3])}`,
      description: extra.toString('base64'),
      width: s.width,
      height: s.height,
      samples,
      frames,
    };
  }
  indexes.set(key, out);
  return out;
}

export type FoundMedia = { path: string; name: string; kind: MediaKind; bytes: number; modified: string; duration?: number; width?: number; height?: number };
const SKIP = new Set(['node_modules', '.git', 'Library', '.Trash', 'out', '.cache']);
/**
 * Media files under a folder on this computer: newest first, filtered by kind and by words in the name or folder
 * (every word must appear, any case). Videos and sounds carry their length, videos and images their size, read
 * with ffprobe for the first `probe` results only.
 */
export function findMedia(root: string, o: { kind?: MediaKind; query?: string; limit?: number; depth?: number; probe?: number } = {}): FoundMedia[] {
  if (!path.isAbsolute(root)) throw new Error('give the folder as an absolute path');
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error(`${root} is not a folder`);
  const words = (o.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const found: FoundMedia[] = [];
  let seen = 0;
  const walk = (d: string, depth: number) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.') || ++seen > 200_000) continue;
      const f = path.join(d, e.name);
      if (e.isDirectory()) {
        if (depth < (o.depth ?? 6) && !SKIP.has(e.name)) walk(f, depth + 1);
        continue;
      }
      const kind = mediaKind(e.name);
      if (!kind || (o.kind && kind !== o.kind)) continue;
      const hay = path.relative(root, f).toLowerCase();
      if (!words.every((w) => hay.includes(w))) continue;
      const st = fs.statSync(f);
      found.push({ path: f, name: e.name, kind, bytes: st.size, modified: st.mtime.toISOString() });
    }
  };
  walk(root, 0);
  found.sort((a, b) => b.modified.localeCompare(a.modified));
  const out = found.slice(0, o.limit ?? 50);
  for (const m of out.slice(0, o.probe ?? 20)) {
    if (m.kind === 'subtitle') continue;
    const p = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', m.path]);
    // no ffprobe on this machine (spawn error), or a file it cannot read: list it without duration and size
    if (p.status !== 0 || !p.stdout) continue;
    const j = JSON.parse(p.stdout.toString()) as { streams?: { width?: number; height?: number }[]; format?: { duration?: string } };
    const s = j.streams?.find((x) => x.width);
    if (m.kind !== 'image' && j.format?.duration && j.format.duration !== 'N/A') m.duration = +Number(j.format.duration).toFixed(2);
    if (s) Object.assign(m, { width: s.width, height: s.height });
  }
  return out;
}
