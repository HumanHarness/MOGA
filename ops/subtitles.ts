// Subtitle files in a project (.srt, .vtt, .ass, .ssa: references.ts SUBTITLE) read into their lines and lines written
// back out as one, through the TSX format's Wasm (engine/format/src/captions.rs, craft-captions), so no subtitle
// format is parsed in TypeScript. add_captions places the lines (docs/decisions/media.md#captions).
import fs from 'node:fs';
import path from 'node:path';
import { captions_read, captions_write } from '../engine/format/dist/moga_format.js';
import type { Heard, Line } from '../core/captions.ts';
import { formatReady } from './format-load.ts';
import { MEDIA_REF, pathOf } from './media-ids.ts';
import { SUBTITLE } from './references.ts';

export type SubtitleCue = { start: number; end: number; text: string; speaker?: string };
export type SubtitleRead = {
  format: 'srt' | 'vtt' | 'ass';
  cues: SubtitleCue[];
  warnings: string[];
  /** cues that had italic, bold or underline taken out */
  markup: number;
  /** an ASS or SSA file: its own look was not read */
  styles: boolean;
};

/** The file a subtitle is named by (media:<id>, or a path in the project), checked to be one. */
export function subtitleFile(dir: string, name: string): string {
  const ref = MEDIA_REF.exec(name);
  const rel = ref ? pathOf(dir, ref[1]!) : name.replace(/^\//, '');
  if (!rel) throw new Error(`no media file ${name} in this project`);
  const file = path.resolve(dir, rel);
  if (!SUBTITLE.includes(path.extname(file).toLowerCase())) throw new Error(`${name} is not a subtitle file (${SUBTITLE.join(', ')})`);
  if (!fs.existsSync(file)) throw new Error(`${rel} is missing`);
  return file;
}

/** The format's module, which reads and writes subtitle files. */
const ready = () => {
  if (!formatReady()) throw new Error('the subtitle reader is still loading');
};

/** A subtitle file's lines, in time order, and what reading it left out. */
export function readSubtitles(dir: string, name: string): SubtitleRead {
  const file = subtitleFile(dir, name);
  ready();
  try {
    return JSON.parse(captions_read(fs.readFileSync(file), path.extname(file).slice(1))) as SubtitleRead;
  } catch (e) {
    throw new Error(`${path.relative(dir, file)} could not be read: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Lines written as a subtitle file (srt or vtt). */
export function writeSubtitles(lines: SubtitleCue[], format: 'srt' | 'vtt'): string {
  ready();
  return captions_write(JSON.stringify(lines), format);
}

/** Cues of a file heard through a clip (core/captions.ts heard), back to lines: each cue whole, at its heard time. */
export function subtitleCues(cues: Heard[]): Line[] {
  return cues.map((q) => ({ text: q.text, start: q.start, end: q.end }));
}
