// Make an HTML deck's authorized project media portable as bytes, not as linked files or executable URLs.
import fs from 'node:fs';
import path from 'node:path';
import { docLayers, layersOf } from '../core/core.ts';
import type { Compiled } from '../core/types.ts';

export type DeckMedia = Record<string, { mime: string; base64: string }>;
const LIMIT = 48 * 1024 * 1024;
const formats = {
  video: { '.mp4': 'video/mp4', '.webm': 'video/webm' },
  audio: { '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.flac': 'audio/flac' },
} as const;
type Kind = keyof typeof formats;

// Header checks prevent a renamed document (including a playlist) from entering the offline deck as a media file.
// An allowed container can still use a codec that a recipient's browser does not support.
function matches(bytes: Buffer, mime: string): boolean {
  const has = (start: number, want: string) => bytes.subarray(start, start + want.length).toString('ascii') === want;
  if (mime === 'audio/wav') return has(0, 'RIFF') && has(8, 'WAVE');
  if (mime === 'audio/mpeg') return has(0, 'ID3') || (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0);
  if (mime === 'audio/ogg') return has(0, 'OggS');
  if (mime === 'audio/flac') return has(0, 'fLaC');
  if (mime === 'video/webm') return bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  return has(4, 'ftyp');
}

export function collectDeckMedia(projectDir: string, c: Compiled): DeckMedia {
  const docs = [c, ...Object.values(c.nested ?? {})];
  // a video's own sound in one stays unheard there, as its other sounds cannot be heard at all
  if (docs.slice(1).some((d) => d.meta.sounds?.some((s) => !s.video)))
    throw new Error('An HTML deck cannot yet play audio inside a separately referenced composition; place the audio on the main composition’s clock.');
  const wanted = new Map<string, Kind>();
  const add = (src: unknown, kind: Kind, label: string) => {
    if (typeof src !== 'string' || !src) throw new Error(`HTML deck: ${label} has no ${kind} source`);
    if (wanted.has(src) && wanted.get(src) !== kind) throw new Error(`HTML deck: "${src}" cannot be both audio and video`);
    wanted.set(src, kind);
  };
  for (const d of docs) {
    for (const l of layersOf(d)) {
      if (l.type !== 'video') continue;
      if (l.anim.some((a) => a.prop === 'src')) throw new Error(`HTML deck: "${l.id}" changes video source by keyframe; use separate video elements`);
      add(l.props.src, 'video', l.id);
    }
    // The compiler omits an audio element whose src is empty. Name it rather than silently exporting no sound.
    for (const { layer: l } of docLayers(d.doc)) {
      const a = l.use && d.doc.assets?.[l.use];
      if ((l.type || (a && a.type)) === 'audio') add(l.props?.src ?? (a && a.props?.src), 'audio', l.id);
    }
  }
  // a video's own sound is read from the video's bytes, carried once as the video
  for (const sound of c.meta.sounds ?? []) if (!sound.video) add(sound.src, 'audio', sound.id ?? 'composition audio');
  if (!wanted.size) return {};
  const project = fs.realpathSync(projectDir);
  const root = path.join(project, 'media');
  let total = 0;
  const loaded = new Map<string, { mime: string; base64: string }>();
  return Object.fromEntries(
    [...wanted].map(([src, kind]) => {
      // A stage-doc "/media/…" and a legacy "media/…" both mean project-local media, never a disk root or URL.
      const rel = src.replace(/^\//, '');
      const segments = rel.split('/');
      if (
        segments[0] !== 'media' ||
        segments.length < 2 ||
        segments.some((s) => !s || s === '.' || s === '..' || /[\\:]/.test(s) || [...s].some((ch) => ch.charCodeAt(0) < 32))
      )
        throw new Error(`HTML deck cannot embed "${src}": use a project-local file under media/; links and remote media are not included`);
      const ext = path.extname(rel).toLowerCase();
      const mime = (formats[kind] as Record<string, string>)[ext];
      if (!mime) throw new Error(`HTML deck cannot embed "${src}" as ${kind}; supported formats: ${Object.keys(formats[kind]).join(', ')}`);
      const file = path.join(project, ...segments);
      const cached = loaded.get(file);
      if (cached) return [src, cached];
      let real: string;
      try {
        real = fs.realpathSync(file);
      } catch {
        throw new Error(`HTML deck media "${src}" is unavailable on this device`);
      }
      if (real !== file || !real.startsWith(root + path.sep))
        throw new Error(`HTML deck cannot embed linked media "${src}"; copy the original into the project first`);
      const stat = fs.statSync(real);
      if (!stat.isFile()) throw new Error(`HTML deck media "${src}" is not a file`);
      if (stat.size > LIMIT - total) throw new Error('The selected composition exceeds the 48 MiB embedded media limit for HTML decks');
      const bytes = fs.readFileSync(real);
      if (bytes.length !== stat.size) throw new Error(`HTML deck media "${src}" changed while it was being exported; try again`);
      if (!matches(bytes, mime)) throw new Error(`HTML deck media "${src}" is not a valid ${mime} container`);
      total += bytes.length;
      const value = { mime, base64: bytes.toString('base64') };
      loaded.set(file, value);
      return [src, value];
    }),
  );
}
