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
