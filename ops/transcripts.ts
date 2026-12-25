// The transcripts a project holds (core/transcript.ts), as its operations read them, and the subtitle file beside a
// video or sound: with no transcript, its lines are what that file says, with their times, so nothing transcribes it
// again (#2435).
import fs from 'node:fs';
import path from 'node:path';
import { parseTranscript, transcriptPath, type Transcript } from '../core/transcript.ts';
import { MEDIA_ID, pathOf } from './media-ids.ts';
import { kindInMedia, SUBTITLE } from './references.ts';
import { readSubtitles, type SubtitleCue } from './subtitles.ts';

/** A media file's transcript, or null when there is none yet. */
export function readTranscript(dir: string, id: string): Transcript | null {
  const f = path.join(dir, transcriptPath(id));
  return fs.existsSync(f) ? parseTranscript(JSON.parse(fs.readFileSync(f, 'utf8'))) : null;
}

const isSubtitle = (n: string) => SUBTITLE.includes(path.extname(n).toLowerCase());
const stemOf = (n: string) => path.basename(n, path.extname(n));

/** The subtitle files of one folder by the stem of the file they can sit beside, as a player looks for one: talk.srt
 * and talk.zh.vtt under talk (beside talk.mp4), each also under its own stem. Under each stem, the one of its own name
 * first, then by name. Built once per folder, so a folder of many files is looked up once per file, not searched. */
function subtitlesByStem(names: string[]): Map<string, string[]> {
  const by = new Map<string, string[]>();
  const put = (stem: string, n: string) => {
    const had = by.get(stem);
    if (had) had.push(n);
    else by.set(stem, [n]);
  };
  for (const n of names) {
    if (!isSubtitle(n)) continue;
    const base = stemOf(n);
    put(base, n);
    const dot = base.lastIndexOf('.');
    if (dot > 0) put(base.slice(0, dot), n);
  }
  for (const [stem, list] of by) list.sort((a, b) => Number(stemOf(b) === stem) - Number(stemOf(a) === stem) || a.localeCompare(b));
  return by;
}

/** The subtitle files beside a media file (`rel`, its path in the project), best first; none when there is none. */
function subtitlesBeside(dir: string, rel: string): string[] {
  let names: string[];
  try {
    names = fs.readdirSync(path.join(dir, path.dirname(rel)));
  } catch {
    return [];
  }
  return (subtitlesByStem(names).get(stemOf(rel)) ?? []).map((n) => path.posix.join(path.posix.dirname(rel), n));
}

/** What the subtitle file beside a media file says: the first one beside it that reads and has lines, its path and its
 * lines (each with words, ending after it starts). An empty file, or one that does not read, counts as no file, so the
 * recording is transcribed as usual. */
export function besideCues(dir: string, rel: string): { file: string; cues: SubtitleCue[] } | null {
  for (const file of subtitlesBeside(dir, rel)) {
    let cues: SubtitleCue[];
    try {
      cues = readSubtitles(dir, file).cues.filter((c) => c.text.trim() && c.end > c.start);
    } catch {
      continue;
    }
    if (cues.length) return { file, cues };
  }
  return null;
}

/** The language a subtitle file's name gives (talk.zh.srt: zh), or undefined. */
export const langOfSubtitle = (rel: string) => /\.([a-z]{2,3}(?:-[A-Za-z]{2,4})?)\.[a-z]+$/.exec(rel)?.[1];

/** The media files something is written down for, by path: a transcript, or a non-empty subtitle file beside a video
 * or sound. The library marks them without reading what it says (so a subtitle file that does not read still marks
 * it); one pass over media/, each file looked up once. */
export function transcribedPaths(dir: string): Set<string> {
  const at = path.join(dir, path.dirname(transcriptPath('x')));
  const ids = fs.existsSync(at) ? fs.readdirSync(at).map((f) => path.basename(f, '.json')) : [];
  const out = new Set(ids.filter((id) => MEDIA_ID.test(id)).flatMap((id) => pathOf(dir, id) ?? []));
  const media = path.join(dir, 'media');
  const folders = new Map<string, string[]>();
  for (const f of fs.existsSync(media) ? (fs.readdirSync(media, { recursive: true }) as string[]) : []) {
    const n = path.basename(f);
    // an empty subtitle file says nothing: it marks nothing
    if (isSubtitle(n) && !fs.statSync(path.join(media, f), { throwIfNoEntry: false })?.size) continue;
    const folder = path.posix.join('media', path.dirname(f).split(path.sep).join('/'));
    const had = folders.get(folder);
    if (had) had.push(n);
    else folders.set(folder, [n]);
  }
  for (const [folder, names] of folders) {
    const beside = subtitlesByStem(names);
    if (!beside.size) continue;
    for (const n of names) {
      const kind = kindInMedia(n);
      if ((kind === 'video' || kind === 'audio') && beside.has(stemOf(n))) out.add(path.posix.join(folder, n));
    }
  }
  return out;
}
