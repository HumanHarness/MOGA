// The transcripts a project holds (core/transcript.ts), as its operations read them, and the subtitle file beside a
// video or sound: with no transcript, its lines are what that file says, with their times, so nothing transcribes it
// again (#2435).
import fs from 'node:fs';
import path from 'node:path';
import { parseTranscript, transcriptPath, type Transcript } from '../core/transcript.ts';
import { MEDIA_ID, pathOf } from './media-ids.ts';
import { kindInMedia, SUBTITLE } from './references.ts';

/** A media file's transcript, or null when there is none yet. */
export function readTranscript(dir: string, id: string): Transcript | null {
  const f = path.join(dir, transcriptPath(id));
  return fs.existsSync(f) ? parseTranscript(JSON.parse(fs.readFileSync(f, 'utf8'))) : null;
}

const isSubtitle = (n: string) => SUBTITLE.includes(path.extname(n).toLowerCase());
const stemOf = (n: string) => path.basename(n, path.extname(n));

/** Of the names in a folder, the subtitle file beside the file `name`, as a player looks for one (talk.mp4: talk.srt,
 * or with a language, talk.zh.vtt): the one of its own name first, then by name. */
function besideIn(names: string[], name: string): string | undefined {
  const stem = stemOf(name);
  const found = names.filter((n) => {
    if (!isSubtitle(n)) return false;
    const base = stemOf(n);
    return base === stem || (base.startsWith(stem + '.') && !base.slice(stem.length + 1).includes('.'));
  });
  return found.sort((a, b) => Number(stemOf(b) === stem) - Number(stemOf(a) === stem) || a.localeCompare(b))[0];
}

/** The subtitle file beside a media file (`rel`, its path in the project), or null when there is none. */
export function subtitleBeside(dir: string, rel: string): string | null {
  let names: string[];
  try {
    names = fs.readdirSync(path.join(dir, path.dirname(rel)));
  } catch {
    return null;
  }
  const n = besideIn(names, path.basename(rel));
  return n ? path.posix.join(path.posix.dirname(rel), n) : null;
}

/** The language a subtitle file's name gives (talk.zh.srt: zh), or undefined. */
export const langOfSubtitle = (rel: string) => /\.([a-z]{2,3}(?:-[A-Za-z]{2,4})?)\.[a-z]+$/.exec(rel)?.[1];

/** The media files something is written down for, by path: a transcript, or a subtitle file beside a video or sound.
 * The library marks them without reading what it says. */
export function transcribedPaths(dir: string): Set<string> {
  const at = path.join(dir, path.dirname(transcriptPath('x')));
  const ids = fs.existsSync(at) ? fs.readdirSync(at).map((f) => path.basename(f, '.json')) : [];
  const out = new Set(ids.filter((id) => MEDIA_ID.test(id)).flatMap((id) => pathOf(dir, id) ?? []));
  const media = path.join(dir, 'media');
  const folders = new Map<string, string[]>();
  for (const f of fs.existsSync(media) ? (fs.readdirSync(media, { recursive: true }) as string[]) : []) {
    const folder = path.posix.join('media', path.dirname(f).split(path.sep).join('/'));
    folders.set(folder, [...(folders.get(folder) ?? []), path.basename(f)]);
  }
  for (const [folder, names] of folders)
    if (names.some(isSubtitle))
      for (const n of names) {
        const kind = kindInMedia(n);
        if ((kind === 'video' || kind === 'audio') && besideIn(names, n)) out.add(path.posix.join(folder, n));
      }
  return out;
}
