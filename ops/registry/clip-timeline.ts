// The timeline of a file played on its own in the preview, not a composition: a reference video, or a sound under
// media/. Either is one track, the whole file on its own clock, with the comments made on it (ops/note-on.ts) and, for
// a video, the marks; so the Studio's play bar, its comment row, volume and loop work on a sound as on a video.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Context } from '../context.ts';
import { notesOnFor } from '../inbox.ts';
import { Library } from '../library.ts';
import { AUDIO, probeReference } from '../references.ts';

/** A sound's length in seconds, read with ffprobe (cached until the file changes). */
const lengths = new Map<string, { mtime: number; d: number }>();
export function soundLength(dir: string, rel: string): number {
  const f = path.resolve(dir, rel);
  if (!f.startsWith(path.resolve(dir, 'media') + path.sep)) throw new Error(`sound "${rel}" is not under media/`);
  if (!AUDIO.includes(path.extname(f).toLowerCase())) throw new Error(`"${rel}" is not a sound (${AUDIO.join(' ')})`);
  const st = fs.statSync(f);
  const hit = lengths.get(f);
  if (hit && hit.mtime === st.mtimeMs) return hit.d;
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', f]);
  if (r.status) throw new Error('ffprobe: ' + r.stderr.toString().trim());
  const d = +Number((JSON.parse(r.stdout.toString()) as { format?: { duration?: string } }).format?.duration ?? 0).toFixed(3);
  lengths.set(f, { mtime: st.mtimeMs, d });
  return d;
}

/** The timeline answer for a reference video or a sound (`media`, its path under media/). */
export function clipTimeline(ctx: Context, i: { reference?: string; media?: string }) {
  if (i.reference) {
    // a reference is pixels: one track, the whole video, with the marks made on it
    const r = probeReference(ctx.project.dir, i.reference);
    return {
      composition: null,
      asset: null,
      reference: r.path,
      duration: r.duration,
      fps: r.fps,
      width: r.width,
      height: r.height,
      compositions: [],
      tracks: [{ track: r.name, asset: null, composition: null, type: 'video', parts: [{ in: '', element: r.name, start: 0, end: r.duration }] }],
      examples: new Library(ctx.project).examples({ reference: r.path }).map(({ snapshot: _s, ...e }) => e),
      notes: notesOnFor(ctx, `reference:${r.path}`), // comments on the video itself, on its own clock (ops/note-on.ts)
    };
  }
  // a sound: no pixels, so no marks (a mark keeps a frame); its comments on its own clock
  const media = i.media!.replace(/^\.?\//, '');
  const d = soundLength(ctx.project.dir, media);
  const name = path.basename(media, path.extname(media));
  return {
    composition: null,
    asset: null,
    reference: null,
    media,
    duration: d,
    fps: 30,
    width: 0,
    height: 0,
    compositions: [],
    tracks: [{ track: name, asset: null, composition: null, type: 'audio', parts: [{ in: '', element: name, start: 0, end: d }] }],
    examples: [],
    notes: notesOnFor(ctx, `media:${media}`),
  };
}
