// Moments by what is said in them (#2436): each line of a media file's transcript (transcripts/<media id>.json, read as
// captions break it into lines, core/captions.ts) and each line of a subtitle file in media/ (as written, ops/subtitles.ts)
// is a search hit of its own, named by its file and seconds, media:<id>@12.4-15.0, so a search names the moment and not
// only the file. So is each caption a composition shows (core/tsx-captions.ts), named by the composition, its track and its seconds,
// composition:<name>/<track>@12.4-15.0. Lines are worked out again only when their source (the transcript, the subtitle file,
// the composition) changes.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { captionLines, heard } from '../core/captions.ts';
import { captionHolders } from '../core/tsx-captions.ts';
import type { PlacedSound } from '../core/sound-track.ts';
import { transcriptPath } from '../core/transcript.ts';
import { tsxMediaNamed } from './media-used.ts';
import { MEDIA_ID, mediaTable, pathOf } from './media-ids.ts';
import { SUBTITLE } from './references.ts';
import { readSubtitles } from './subtitles.ts';
import { readTranscript } from './transcripts.ts';
import { parseTsx, TsxError } from './tsx-format-reader.ts';
import type { Hit, HitSource } from './search-rank.ts';

/** A line said in a media file: its words and the seconds of the file it is said in. */
export type SaidLine = { text: string; start: number; end: number };
/** One file's lines, the path of the file they are said in, and where they come from: its transcript (what its sound
 * says), the subtitle file itself, or, for a composition (media is then its name), the captions it shows. */
export type Said = {
  media: string;
  path: string;
  lines: SaidLine[];
  from: 'transcript' | 'subtitle' | 'caption';
  /** of what its lines say and when, not of the file's time: the web version writes its files again on every visit */
  hash: string;
};

/** A hash of lines, what the search index keeps them by (search-index.ts Source). */
const hashOf = (lines: SaidLine[]) =>
  crypto
    .createHash('sha1')
    .update(lines.map((l) => `${l.start} ${l.end} ${l.text}`).join('\n'))
    .digest('hex');

/** As wide as a caption line at most (a CJK character 1, a Latin letter 0.5): one thing said, read at a glance. */
const WIDE = 18;
/** Raised when how a source's lines are worked out changes (WIDE, captionLines), so the search index takes them again. */
const LINES = '1';
const cache = new Map<string, { stamp: string; said: Said }>();

/** The lines said in one file: its transcript's, or a subtitle file's own; null when it has none. */
export function saidIn(dir: string, media: string): Said | null {
  const at = pathOf(dir, media);
  if (!at) return null;
  const subtitle = SUBTITLE.includes(path.extname(at).toLowerCase());
  const st = fs.statSync(path.join(dir, subtitle ? at : transcriptPath(media)), { throwIfNoEntry: false });
  if (!st) return null;
  const key = `${dir}\0${media}`;
  const stamp = `${st.mtimeMs}:${st.size}:${at}`;
  const had = cache.get(key);
  if (had?.stamp === stamp) return had.said;
  const lines = subtitle ? subtitleLines(dir, at) : transcriptLines(dir, media);
  if (!lines) return null;
  const said: Said = { media, path: at, lines, from: subtitle ? 'subtitle' : 'transcript', hash: hashOf(lines) };
  cache.set(key, { stamp, said });
  return said;
}

function transcriptLines(dir: string, media: string): SaidLine[] | null {
  const t = readTranscript(dir, media);
  if (!t) return null;
  return captionLines(heard(t.words, { at: 0, dur: t.duration }), WIDE, t.duration).map((l) => ({ text: l.text, start: round(l.start), end: round(l.end) }));
}

/** A subtitle file's cues, each a line as written (its line breaks read as spaces); one that cannot be read has none. */
function subtitleLines(dir: string, at: string): SaidLine[] | null {
  try {
    return readSubtitles(dir, at)
      .cues.map((c) => ({ text: c.text.replace(/\s*\n\s*/g, ' ').trim(), start: round(c.start), end: round(c.end) }))
      .filter((l) => l.text && l.end > l.start);
  } catch {
    // a file that is not a subtitle file after all: search passes it over, as it does a file with no transcript
    return null;
  }
}

/** The lines of every transcript the project holds, and of every subtitle file it has taken in (has an id for). */
export function allSaid(dir: string): Said[] {
  const at = path.join(dir, path.dirname(transcriptPath('x')));
  const ids = fs.existsSync(at) ? fs.readdirSync(at).map((f) => path.basename(f, '.json')) : [];
  const subtitles = Object.entries(mediaTable(dir)).flatMap(([id, e]) => (SUBTITLE.includes(path.extname(e.path).toLowerCase()) ? [id] : []));
  return [...new Set([...ids.filter((id) => MEDIA_ID.test(id)), ...subtitles])].flatMap((id) => saidIn(dir, id) ?? []);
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
  return m ? lineAt(saidIn(dir, m[1]!), Number(m[2]), Number(m[3])) : null;
}

/** A caption moment's id: the composition, the path of its track or group under it, and the seconds on its clock,
 * film/captions@12.4-15.0. Two people speaking at once, or two languages, are two tracks, so the same seconds on
 * another track are another moment. A composition's name is its file's, which holds no slash. */
export const CAPTION_MOMENT = /^([^/]+)\/([^@]+)@(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/u;

/** A moment of a composition's captions (composition:<name>/<track>@<from>-<to>), as moment: its track's caption then,
 * and the ones before and after it on that track. */
export function captionMoment(dir: string, id: string): ReturnType<typeof moment> {
  const m = CAPTION_MOMENT.exec(id);
  const said = m && captionsSaid(dir, m[1]!).find((s) => s.media === `${m[1]}/${m[2]}`);
  return m && said ? lineAt(said, Number(m[3]), Number(m[4])) : null;
}

/** The line a moment names: the one with its seconds, or else the first said at or after from. */
function lineAt(said: Said | null, from: number, to: number): ReturnType<typeof moment> {
  if (!said) return null;
  const same = said.lines.findIndex((l) => l.start === from && l.end === to);
  const k = same >= 0 ? same : said.lines.findIndex((l) => l.end > from);
  if (k < 0) return null;
  return { said, line: said.lines[k]!, before: said.lines[k - 1], after: said.lines[k + 1] };
}

const captionCache = new Map<string, { stamp: string; said: Said[] }>();
/** The captions a composition shows (core/tsx-captions.ts: each track or group of texts only), one Said a track or
 * group (media is <name>/<its path>), its lines in time order on the composition's clock; none when it has none or
 * does not parse. Read again only when its file changes. */
export function captionsSaid(dir: string, name: string): Said[] {
  const rel = `compositions/${name}.tsx`;
  const st = fs.statSync(path.join(dir, rel), { throwIfNoEntry: false });
  if (!st) return [];
  const key = `${dir}\0${name}`;
  const stamp = `${st.mtimeMs}:${st.size}`;
  const had = captionCache.get(key);
  if (had?.stamp === stamp) return had.said;
  let said: Said[] = [];
  try {
    const tree = parseTsx(fs.readFileSync(path.join(dir, rel), 'utf8'));
    said = captionHolders(tree).map((h) => {
      const lines = h.lines.map((l) => ({ text: l.text, start: round(l.start), end: round(l.end) }));
      return { media: `${name}/${h.path}`, path: rel, lines, from: 'caption' as const, hash: hashOf(lines) };
    });
  } catch (e) {
    if (!(e instanceof TsxError)) throw e;
    // a composition half written does not parse (an ordinary state of a file, docs/decisions/shared-serve.md): its
    // captions are not searched until it does, and search still answers for the rest
  }
  captionCache.set(key, { stamp, said });
  return said;
}

/** Each line said in a transcribed file or a subtitle file, a moment of its own (media:<id>@<from>-<to>), and each caption
 * of the compositions named (address <name>@<from>s-<to>s, opened as composition:<name>/<track>@<from>-<to>), only for words:
 * a file holds hundreds of them. One source a file (or a composition's track), stamped by a hash of its lines, so the
 * search index passes over one that did not change, on the desktop and on every visit of the web version alike (search-index.ts Source). Made once each time its source is read,
 * not again on every search. */
const saidHit = new WeakMap<Said, Hit[]>();
export function saidSources(dir: string, compositions: string[] = []): HitSource[] {
  const captions = compositions.flatMap((n) => captionsSaid(dir, n));
  return [...allSaid(dir), ...captions].map((s) => {
    let out = saidHit.get(s);
    if (!out) {
      const name = s.from === 'caption' ? s.media.replace('/', ' · ') : path.basename(s.path);
      out = s.lines.map((l) => {
        const id = momentId(s.media, l);
        // a caption sits in its composition (<name>@<from>s-<to>s, the range form search filters by); opened by its id
        const address = s.from === 'caption' ? `${s.media.split('/')[0]}@${l.start.toFixed(1)}s-${l.end.toFixed(1)}s` : `media:${id}`;
        // where it is, for whoever opens it there (the Studio's search): the file or the composition, and its seconds
        const moment = { from: s.from, file: s.from === 'caption' ? s.media.split('/')[0]! : s.path, start: l.start, end: l.end };
        return { kind: 'said', id, title: l.text, address, detail: `${name} · ${clock(l.start)}–${clock(l.end)}`, moment };
      });
      saidHit.set(s, out);
    }
    return { source: `said:${s.from}:${s.media}`, stamp: `${LINES}:${s.hash}`, hits: out };
  });
}

/** A moment heard in a composition: the composition, the clip whose sound plays it, and the seconds on its clock. */
export type MomentUse = { composition: string; element: string; start: number; end: number };
/** Where a moment is heard, and the compositions that could not be read to say (each with why). */
export type MomentUses = { heard: MomentUse[]; unchecked: { composition: string; why: string }[] };

/** Where a transcript's line is heard: in each composition named, each clip whose sound plays its file and still plays
 * that line (by the clip's own cut, speed and time map, as captions follow it, core/captions.ts heard). Only sound
 * counts: a muted clip shows the picture of the moment but is not where it is heard. A composition that does not parse
 * or compile (an edit half made is an ordinary state of a file, docs/decisions/shared-serve.md) cannot say, so it is
 * listed as unchecked rather than taken as not playing it, and the others still answer. soundsOf compiles a
 * composition and throws when it does not compile; only one that names the file is asked, so a lookup of a moment
 * costs little. A subtitle file is never a sound, so its lines are not asked (refs.ts lookup). */
export async function usesOf(
  dir: string,
  said: Said,
  line: SaidLine,
  compositions: string[],
  soundsOf: (composition: string) => Promise<PlacedSound[]>,
): Promise<MomentUses> {
  // a file is named by its path or its id (media:<id>); a composition that names it nowhere is not compiled
  const names = (src: string) => src === `media:${said.media}` || path.normalize(src.replace(/^\//, '')) === path.normalize(said.path);
  const out: MomentUses = { heard: [], unchecked: [] };
  for (const name of compositions) {
    try {
      if (!tsxMediaNamed(dir, name).some(names)) continue;
      for (const x of (await soundsOf(name)).filter((x) => names(x.src)))
        for (const h of heard([{ text: line.text, start: line.start, end: line.end }], x))
          out.heard.push({ composition: name, element: x.id, start: round(h.start), end: round(h.end) });
    } catch (e) {
      out.unchecked.push({ composition: name, why: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}
