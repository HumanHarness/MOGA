// A transcription as the desktop runs it (#2011): the model's files fetched, then a place in the queue heavy work shares
// (proxy-jobs.ts), then a process of its own (speech/process.ts). It takes its turn with exports, beside one when a place is free
// (#3028), when the person is not in the middle of a gesture, and holds its place until it has answered. While it has segments left and nothing else wants
// the place and the memory, a second reader joins it (holdPlace's `extra`), and goes when something does. The process is kept a
// short while after, its model loaded, for the next file of several; the memory goes back sooner when other work needs
// it. The tab reads in workers of its own instead (web/src/speech-job.ts).
import { fork, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { log } from '../core/log.ts';
import { freeCores, holdCores, shareOf } from './cores.ts';
import { holdMemory } from './memory-lease.ts';
import { holdPlace } from './proxy-jobs.ts';
import type { QueueReason } from './render-jobs.ts';
import { SPEECH_FILES, speechBytesMissing, speechFile } from './speech/files.ts';
import { priorityFlags } from './speech/priority.ts';
import type { SpeechAsk, SpeechCrew, SpeechSays } from './speech/process.ts';
import { runFile } from './speech/runs.ts';
import type { Transcribed, TranscribeProgress } from './speech/transcribe.ts';

/** What the process takes at its peak with one reader, in GiB: the model, its session and ffmpeg's sound (measured on
 * BEAR-PC). */
// sched: asked via memory (holdPlace); later while kept for the next file
const SPEECH_GIB = 1.1;
/** What each further reader adds. */
// sched: later via memory (holdPlace's `extra`)
const READER_GIB = 1.1;
/** Readers at once: the queue's two places. */
const READERS = 2;
/** Segments that must be left for another reader to be worth loading its model. */
const WORTH = 6;
/** How long the process is kept for another file. */
const KEPT_MS = 30_000;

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

/** The model on its way, and who waits for it: every file asked for meanwhile waits for the same download, which stops
 * once none of them does (one cancelled leaves it going for the others). */
let stopping: Promise<unknown> | undefined;
let fetching: { done: Promise<void>; stop: AbortController; waiting: Set<(done: number, total: number) => void> } | undefined;
export async function fetchModel(signal: AbortSignal, told: (done: number, total: number) => void, files = Object.values(SPEECH_FILES)): Promise<void> {
  signal.throwIfAborted();
  if (!fetching) {
    const stop = new AbortController();
    const waiting = new Set<(done: number, total: number) => void>();
    const total = files.reduce((n, f) => n + f.size, 0);
    const last = stopping;
    const get = async () => {
      // one just stopped lets go of its part first
      await last?.catch(() => {});
      let before = 0;
      for (const f of files) {
        await speechFile(f, { signal: stop.signal, onProgress: (d) => waiting.forEach((tell) => tell(before + d.received, total)) });
        before += f.size;
      }
    };
    const mine = { stop, waiting, done: get().finally(() => fetching === mine && (fetching = undefined)) };
    mine.done.catch(() => {}); // told to each that waits
    fetching = mine;
  }
  const { done, stop, waiting } = fetching;
  // its own, so that two waiting with one function are two
  const tell = (n: number, of: number) => told(n, of);
  waiting.add(tell);
  let left!: () => void;
  try {
    await Promise.race([done, new Promise<never>((_, no) => signal.addEventListener('abort', (left = () => no(signal.reason as Error)), { once: true }))]);
  } finally {
    signal.removeEventListener('abort', left);
    waiting.delete(tell);
    if (!waiting.size) {
      // the next to ask starts again
      if (fetching?.stop === stop) fetching = undefined;
      stopping = done;
      stop.abort();
    }
  }
}

export async function transcribe({ file, lang, hash, signal, progress, queued, program }: SpeechJob): Promise<Transcribed> {
  // fetched here, before it takes a place: a download is the network's work, not the computer's
  if (!program && (await speechBytesMissing()) > 0) await fetchModel(signal, (done, total) => progress?.('fetch', done, total));
  const ask: SpeechAsk = { file, ...(lang ? { lang } : {}), ...(hash ? { keep: runFile(hash, lang) } : {}) };
  const runs = program ?? speechProgram();
  let speech = kept?.take(runs);
  let leave: () => void;
  try {
    leave = await holdPlace({
      gib: SPEECH_GIB,
      signal,
      queued: (why) => {
        // what it waits for may want the memory
        speech?.stop();
        speech = undefined;
        queued?.(why);
      },
    });
  } catch (e) {
    speech?.stop();
    throw e;
  }
  leave = alongCores(leave);
  try {
    if (!speech?.alive) speech = new SpeechProcess(runs);
  } catch (e) {
    leave();
    throw e;
  }
  return speech.run(ask, { signal, leave, ...(progress ? { progress } : {}) });
}

/** Threads a speech process (and each reader beside it) reads on: four, within one heavy job's share of the cores. */
export const speechThreads = (): number => Math.min(4, shareOf());

/** A place's leave that also gives back the threads its speech process reads on (ops/cores.ts), taken as it starts, so
 * an export starting beside it sizes its encoder to what is left. */
function alongCores(leave: () => void): () => void {
  const cores = holdCores(speechThreads());
  return () => {
    cores.release();
    leave();
  };
}

/** The process kept for the next file, if there is one. */
let kept: SpeechProcess | undefined;
const keepOne = (p: SpeechProcess) => (kept = p);

type Run = {
  signal: AbortSignal;
  leave: () => void;
  progress?: TranscribeProgress;
  resolve: (t: Transcribed) => void;
  reject: (e: unknown) => void;
  /** Ends the wait for another reader. */
  over: AbortController;
  hiring: boolean;
};
type Reader = { leave: () => void; going: boolean };

class SpeechProcess {
  alive = true;
  private readonly p: ChildProcess;
  private readonly program: string;
  private job: Run | undefined;
  private readonly readers = new Set<Reader>();
  /** A reader went without being asked to (it could not load): no other is tried. */
  private alone = false;
  private failed: string | undefined;
  private err = '';
  private letGo: (() => void) | undefined;
  private timer: NodeJS.Timeout | undefined;

  constructor(program: string) {
    this.program = program;
    this.p = fork(program, [], {
      execArgv: priorityFlags(),
      // its readers' threads (ops/speech/runtime.ts), as many as each reader holds of the cores (alongCores)
      env: { ...process.env, MOGA_SPEECH_THREADS: String(speechThreads()) },
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    });
    this.p.stderr!.setEncoding('utf8').on('data', (d: string) => (this.err = (this.err + d).slice(-4096)));
    this.p.on('message', (m: SpeechSays) => this.heard(m));
    this.p.on('error', (e) => (this.failed ??= e.message));
    this.p.on('close', (code, killed) => this.closed(killed ?? code));
  }

  /** Answers as soon as the process has. Cancelled, the process is killed and the answer waits for its end. `leave`
   * gives the place back. */
  run(ask: SpeechAsk, o: Pick<Run, 'signal' | 'leave' | 'progress'>): Promise<Transcribed> {
    return new Promise((resolve, reject) => {
      this.job = { ...o, resolve, reject, over: new AbortController(), hiring: false };
      o.signal.addEventListener('abort', this.stop, { once: true });
      if (o.signal.aborted) this.stop();
      else this.p.send(ask, (e) => e && (this.failed ??= e.message));
    });
  }

  /** The kept process for this program, no longer anybody else's; one for another program is ended. */
  take(program: string): SpeechProcess | undefined {
    kept = undefined;
    clearTimeout(this.timer);
    if (!this.alive) return;
    if (this.program !== program) return void this.stop();
    this.letGo?.();
    this.letGo = undefined;
    this.hold(true);
    return this;
  }

  readonly stop = () => {
    this.alive = false;
    if (kept === this) kept = undefined;
    this.p.kill('SIGKILL');
  };

  private heard(m: SpeechSays) {
    const job = this.job;
    if ('throttled' in m) log('warn', 'speech.throttled', { data: { why: m.throttled } });
    else if ('left' in m) this.gone();
    else if (!job || job.signal.aborted) return;
    else if ('step' in m) {
      job.progress?.(m.step, m.done, m.total);
      if (m.step === 'transcribe') void this.hire(job, m.total - m.done);
    } else if ('error' in m) {
      this.failed = m.error;
      this.stop();
    } else {
      this.end(job);
      this.keep();
      job.resolve(m.result);
    }
  }

  /** Asks for another reader while there is enough left for one. */
  private async hire(job: Run, left: number) {
    if (job.hiring || this.alone || left < WORTH || this.readers.size >= READERS - 1) return;
    // a reader starts on all its threads (MOGA_SPEECH_THREADS), so only while the cores have them free
    if (freeCores() < speechThreads()) return;
    job.hiring = true;
    const reader: Reader = { leave: () => {}, going: false };
    try {
      reader.leave = await holdPlace({
        class: 'extra',
        gib: READER_GIB,
        signal: job.over.signal,
        giveBack: () => {
          reader.going = true;
          this.crew();
        },
      });
    } catch {
      return; // the transcription ended first
    }
    reader.leave = alongCores(reader.leave);
    job.hiring = false;
    if (this.job !== job || !this.alive) return reader.leave();
    this.readers.add(reader);
    this.crew();
  }

  private crew() {
    const crew = 1 + [...this.readers].filter((r) => !r.going).length;
    if (this.alive) this.p.send({ crew } satisfies SpeechCrew, () => {});
  }

  /** One of the process's readers beyond the first has ended. */
  private gone() {
    const readers = [...this.readers];
    const r = readers.find((x) => x.going) ?? readers[0];
    if (!r) return;
    if (!r.going && this.job) this.alone = true;
    this.readers.delete(r);
    r.leave();
  }

  private end(job: Run) {
    this.job = undefined;
    job.over.abort();
    for (const r of this.readers) r.going = true;
    if (this.readers.size) this.crew();
    job.signal.removeEventListener('abort', this.stop);
    job.leave();
  }

  /** Keeps the process a while for another file, as memory anything else may have back. */
  private keep() {
    if (!this.alive) return;
    this.letGo = kept ? undefined : holdMemory(SPEECH_GIB, { class: 'later', giveBack: this.stop, ask: false });
    if (!this.letGo) return this.stop();
    keepOne(this);
    this.hold(false);
    this.timer = setTimeout(this.stop, KEPT_MS);
    this.timer.unref();
  }

  /** Whether the process holds up the end of this one: kept for another file, it ends with it. */
  private hold(on: boolean) {
    const err = this.p.stderr as unknown as { ref(): void; unref(): void };
    for (const h of [this.p, this.p.channel, err]) h?.[on ? 'ref' : 'unref']();
  }

  private closed(how: string | number | null) {
    this.alive = false;
    if (kept === this) kept = undefined;
    clearTimeout(this.timer);
    this.letGo?.();
    for (const r of this.readers) r.leave();
    this.readers.clear();
    const job = this.job;
    if (!job) return;
    this.end(job);
    job.reject(
      job.signal.aborted ? job.signal.reason : new Error(this.failed ?? `the speech process ended (${how}): ${this.err.trim().split('\n').at(-1) ?? ''}`),
    );
  }
}
