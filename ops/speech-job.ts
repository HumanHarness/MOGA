// A transcription as the desktop runs it (#2011): the model's files fetched, then a place in the queue heavy work shares
// (proxy-jobs.ts), then a process of its own (speech/process.ts). It starts when no render runs and the person is not in
// the middle of a gesture, and holds its place until the process has ended. The tab transcribes in its worker instead
// (web/src/speech-job.ts).
import { fork } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { log } from '../core/log.ts';
import { holdPlace } from './proxy-jobs.ts';
import type { QueueReason } from './render-jobs.ts';
import { SPEECH_FILES, speechBytesMissing, speechFile } from './speech/files.ts';
import { priorityFlags } from './speech/priority.ts';
import type { SpeechAsk, SpeechSays } from './speech/process.ts';
import { runFile } from './speech/runs.ts';
import type { Transcribed, TranscribeProgress } from './speech/transcribe.ts';

/** What the process takes at its peak, in GiB: the model, its session and ffmpeg's sound (measured on BEAR-PC). */
const SPEECH_GIB = 1.1;

/** The process's program: its source in a checkout, dist/transcribe.js beside dist/moga.js in a package. */
export const speechProgram = () => {
  const source = path.resolve(import.meta.dirname, 'speech', 'process.ts');
  return fs.existsSync(source) ? source : path.resolve(import.meta.dirname, '../dist/transcribe.js');
};

export type SpeechJob = Omit<SpeechAsk, 'keep'> & {
  /** the file's fingerprint: a run of it that stopped is picked up where it stopped (#2084) */
  hash?: string;
  signal: AbortSignal;
  progress?: TranscribeProgress;
  /** Told each time it waits for something else in the queue. */
  queued?: (why: QueueReason) => void;
  /** Another program than speechProgram() (tests). */
  program?: string;
};

export async function transcribe({ file, lang, hash, signal, progress, queued, program }: SpeechJob): Promise<Transcribed> {
  // fetched here, before it takes a place: a download is the network's work, not the computer's
  if (!program && (await speechBytesMissing()) > 0)
    for (const [k, f] of Object.entries(SPEECH_FILES))
      await speechFile(f, { signal, onProgress: (d) => k === 'model' && progress?.('fetch', d.received, d.total ?? f.size) });
  const leave = await holdPlace({ gib: SPEECH_GIB, signal, ...(queued ? { queued } : {}) });
  const ask: SpeechAsk = { file, ...(lang ? { lang } : {}), ...(hash ? { keep: runFile(hash, lang) } : {}) };
  return inProcess(program ?? speechProgram(), ask, { signal, leave, ...(progress ? { progress } : {}) });
}

/** Asks the program and answers as soon as it has; `leave` gives the place back once its process has ended. Cancelled,
 * the process is killed, and the answer waits for its end. */
function inProcess(
  program: string,
  ask: SpeechAsk,
  { signal, leave, progress }: { signal: AbortSignal; leave: () => void; progress?: TranscribeProgress },
): Promise<Transcribed> {
  return new Promise((resolve, reject) => {
    const p = fork(program, [], { execArgv: priorityFlags(), stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
    let failed: string | undefined;
    let err = '';
    const stop = () => p.kill('SIGKILL');
    signal.addEventListener('abort', stop, { once: true });
    p.stderr!.setEncoding('utf8').on('data', (d: string) => (err = (err + d).slice(-4096)));
    p.on('message', (m: SpeechSays) => {
      if ('throttled' in m) log('warn', 'speech.throttled', { data: { why: m.throttled } });
      else if ('step' in m) {
        if (!signal.aborted) progress?.(m.step, m.done, m.total);
      } else if ('error' in m) failed = m.error;
      else if (!signal.aborted) resolve(m.result);
    });
    p.on('error', (e) => (failed ??= e.message));
    p.on('close', (code, killed) => {
      signal.removeEventListener('abort', stop);
      leave();
      // after an answer, neither changes anything
      if (signal.aborted) reject(signal.reason);
      else reject(new Error(failed ?? `the speech process ended (${killed ?? code}): ${err.trim().split('\n').at(-1) ?? ''}`));
    });
    p.send(ask, (e) => e && (failed ??= e.message));
  });
}
