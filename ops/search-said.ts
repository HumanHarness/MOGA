// Moments by what is said in them (#2436): each line of a media file's transcript (transcripts/<media id>.json, read as
// captions break it into lines, core/captions.ts) is a search hit of its own, named by its file and seconds,
// media:<id>@12.4-15.0, so a search names the moment and not only the file. A file's lines are worked out again only
// when its transcript changes.
import fs from 'node:fs';
import path from 'node:path';
import { captionLines, heard } from '../core/captions.ts';
import { transcriptPath } from '../core/transcript.ts';
import { MEDIA_ID, pathOf } from './media-ids.ts';
import { readTranscript } from './transcripts.ts';
import type { Hit } from './search-rank.ts';

/** A line said in a media file: its words and the seconds of the file it is said in. */
export type SaidLine = { text: string; start: number; end: number };
/** One file's lines, and the path of the file they are said in. */
export type Said = { media: string; path: string; lines: SaidLine[] };

/** As wide as a caption line at most (a CJK character 1, a Latin letter 0.5): one thing said, read at a glance. */
const WIDE = 18;
const cache = new Map<string, { stamp: string; said: Said }>();

/** The lines of one file's transcript, or null when it has none. */
export function saidIn(dir: string, media: string): Said | null {
  const f = path.join(dir, transcriptPath(media));
  const st = fs.statSync(f, { throwIfNoEntry: false });
  const at = pathOf(dir, media);
  if (!st || !at) return null;
  const key = `${dir}\0${media}`;
  const stamp = `${st.mtimeMs}:${st.size}:${at}`;
  const had = cache.get(key);
  if (had?.stamp === stamp) return had.said;
  const t = readTranscript(dir, media);
  if (!t) return null;
  const lines = captionLines(heard(t.words, { at: 0, dur: t.duration }), WIDE, t.duration).map((l) => ({
    text: l.text,
    start: round(l.start),
    end: round(l.end),
  }));
  const said = { media, path: at, lines };
  cache.set(key, { stamp, said });
  return said;
}

/** The lines of every transcript the project holds. */
export function allSaid(dir: string): Said[] {
  const at = path.join(dir, path.dirname(transcriptPath('x')));
  const ids = fs.existsSync(at) ? fs.readdirSync(at).map((f) => path.basename(f, '.json')) : [];
  return ids.filter((id) => MEDIA_ID.test(id)).flatMap((id) => saidIn(dir, id) ?? []);
}

const round = (s: number) => Math.round(s * 10) / 10;

/** A moment's id: its file and the seconds of the line, 7f3a@12.4-15.0. */
export const momentId = (media: string, l: SaidLine) => `${media}@${l.start.toFixed(1)}-${l.end.toFixed(1)}`;
export const MOMENT = /^([\p{L}\p{N}_-]{1,48})@(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/u;

/** m:ss.s, as a person reads a time in a recording. */
export const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

/** A moment named by its id: the line said then, and the lines just before and after it. Any time inside a line finds
 * that line; a time between lines finds the next one said. */
export function moment(dir: string, id: string): { said: Said; line: SaidLine; before?: SaidLine; after?: SaidLine } | null {
  const m = MOMENT.exec(id);
  const said = m && saidIn(dir, m[1]!);
  if (!m || !said) return null;
  const t = Number(m[2]);
  const k = said.lines.findIndex((l) => l.end > t);
  if (k < 0) return null;
  return { said, line: said.lines[k]!, before: said.lines[k - 1], after: said.lines[k + 1] };
}

/** Each line said in a transcribed file, a moment of its own (media:<id>@<from>-<to>), only for words: a file holds
 * hundreds of them. Made once each time its transcript is read, not again on every search. */
const saidHit = new WeakMap<Said, Hit[]>();
export function saidHits(dir: string): Hit[] {
  return allSaid(dir).flatMap((s) => {
    let out = saidHit.get(s);
    if (!out) {
      const name = path.basename(s.path);
      out = s.lines.map((l) => {
        const id = momentId(s.media, l);
        return { kind: 'said', id, title: l.text, address: `media:${id}`, detail: `${name} · ${clock(l.start)}–${clock(l.end)}` };
      });
      saidHit.set(s, out);
    }
    return out;
  });
}
