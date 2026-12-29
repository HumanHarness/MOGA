// Where a desktop transcription keeps how far it got (#2084): one file per media file and language asked, under the MOGA
// home (<home>/speech/runs/), written now and then as the run goes on and removed once it ends well. The next run of
// the same file (the same fingerprint) picks it up instead of starting again. It is this device's state, not the
// project's: it is never synced, and a file not picked up within RUN_DAYS is swept away.
import fs from 'node:fs';
import path from 'node:path';
import type { SpeechSegment, TranscriptWord } from '../../core/transcript.ts';
import { speechDir } from './files.ts';
import type { SpeechLanguage } from './sense-voice.ts';
// types only: the server that names the file never loads the speech pipeline (it runs in its own process)
import type { TranscribeRun } from './transcribe.ts';

/** How often a run is written while it goes on: often enough that little is redone, seldom enough that writing six
 * hours of words (a few MB) costs nothing next to reading them. */
export const KEEP_MS = 15_000;
/** How long a run nobody picked up is kept. */
const RUN_DAYS = 14;

const runsDir = () => path.join(speechDir(), 'runs');

/** The file a run of the media file with this fingerprint, asked for this language, is kept in. */
export const runFile = (hash: string, lang: SpeechLanguage | undefined) => path.join(runsDir(), `${hash.replace(/[^\w-]/g, '_')}-${lang ?? 'auto'}.json`);

const isSpan = (s: unknown): s is SpeechSegment =>
  !!s && typeof s === 'object' && Number.isFinite((s as SpeechSegment).start) && Number.isFinite((s as SpeechSegment).end);
const isWord = (w: unknown): w is TranscriptWord => isSpan(w) && typeof (w as TranscriptWord).text === 'string';

/** The run kept in `file`, or nothing when there is none or it cannot be read as one. Whether it is of this model and
 * version is transcribeFile's to say. */
export function readRun(file: string): TranscribeRun | undefined {
  try {
    const r = JSON.parse(fs.readFileSync(file, 'utf8')) as TranscribeRun;
    const ok =
      Number.isInteger(r.version) &&
      typeof r.by === 'string' &&
      typeof r.asked === 'string' &&
      Number.isFinite(r.duration) &&
      Array.isArray(r.segments) &&
      r.segments.every(isSpan) &&
      Array.isArray(r.quiet) &&
      r.quiet.every(isSpan) &&
      Number.isInteger(r.read) &&
      r.read >= 0 &&
      r.read <= r.segments.length &&
      Array.isArray(r.words) &&
      r.words.every(isWord) &&
      Array.isArray(r.langs) &&
      r.langs.every((l) => Array.isArray(l) && typeof l[0] === 'string' && Number.isFinite(l[1]));
    return ok ? r : undefined;
  } catch {
    return undefined;
  }
}

/** Writes a run to `file` at most every `everyMs`, whole or not at all (a temporary file moved into place). */
export function keeper(file: string, everyMs = KEEP_MS): (run: TranscribeRun) => void {
  let last = Date.now();
  return (run) => {
    const now = Date.now();
    if (now - last < everyMs) return;
    last = now;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(run));
    fs.renameSync(tmp, file);
  };
}

/** Removes a run that has ended, and the runs nobody picked up within RUN_DAYS. */
export function forgetRun(file: string) {
  fs.rmSync(file, { force: true });
  let names: string[];
  try {
    names = fs.readdirSync(runsDir());
  } catch {
    return;
  }
  const before = Date.now() - RUN_DAYS * 86_400_000;
  for (const n of names) {
    const f = path.join(runsDir(), n);
    try {
      if (fs.statSync(f).mtimeMs < before) fs.rmSync(f, { force: true });
    } catch {
      // gone meanwhile
    }
  }
}
