// ops/speech-job.ts in the tab: the segments are read by workers of their own (speech-worker.ts), several at once, so a
// transcription uses the computer's cores and never holds up the engine worker, which answers everything else the Studio
// asks. A page that is not cross-origin isolated has no Wasm threads (docs/decisions/web.md, "No Wasm threads in 1.0"), so each
// reader is one thread with the model loaded, where the desktop's reader is up to four. One file is read at a time, in
// the order asked; the first reader stays a while for the next file, and the others go with the file that needed them.
import type { SpeechJob } from '../../ops/speech-job.ts';
import { shareOf } from '../../ops/cores.ts';
import { Crew, type CrewWorker } from '../../ops/speech/crew.ts';
import { SPEECH_FILES, speechBytesMissing, speechFile } from '../../ops/speech/files.ts';
import { transcribeFile, type Transcribed } from '../../ops/speech/transcribe.ts';

/** Readers at once at the most: the threads the desktop's reader has. */
const READERS = 4;
/** Segments left for each reader to be worth loading the model once more. */
const WORTH = 6;
/** How long the first reader is kept for another file. */
const KEPT_MS = 30_000;

/** What a reader holds, the model in it (measured in Chromium: 0.8 to 0.95 GiB), and the part of the computer's memory
 * the readers may take together. */
// sched: exempt the tab has no accounts; readersFor keeps the readers within it
const READER_GIB = 1;
const MEMORY_SHARE = 1 / 4;

/** How many read a file with `left` segments to go: a heavy job's share of the cores, as the desktop counts it, and of
 * the memory. */
export const readersFor = (left: number, cores: number, memoryGiB: number) =>
  Math.max(1, Math.min(READERS, shareOf(cores), Math.floor((memoryGiB * MEMORY_SHARE) / READER_GIB), Math.floor(left / WORTH)));
// sched: exempt the tab has no accounts; what readersFor sizes the readers by
/** The computer's memory as the browser says it, rounded; 8 where it does not (Safari, Firefox). */
const memoryGiB = () => (navigator as { deviceMemory?: number }).deviceMemory ?? 8;

let crew: Crew | undefined;
let idle: ReturnType<typeof setTimeout> | undefined;
let queue: Promise<unknown> = Promise.resolve();

export function transcribe(job: SpeechJob): Promise<Transcribed> {
  const mine = queue.then(() => read(job));
  queue = mine.catch(() => {});
  return mine;
}

async function read({ file, lang, signal, progress }: SpeechJob): Promise<Transcribed> {
  signal.throwIfAborted();
  // fetched here, where its progress is told: the readers find it in the browser's cache
  if ((await speechBytesMissing()) > 0)
    for (const f of Object.values(SPEECH_FILES))
      await speechFile(f, { signal, onProgress: (d) => f === SPEECH_FILES.model && progress?.('fetch', d.received, d.total ?? f.size) });
  clearTimeout(idle);
  const mine = (crew ??= new Crew(start));
  const stop = () => end(signal.reason as Error);
  signal.addEventListener('abort', stop, { once: true });
  try {
    signal.throwIfAborted();
    const result = await transcribeFile(file, {
      ...(lang ? { lang } : {}),
      signal,
      recogniser: mine,
      progress: (step, done, total) => {
        // sched: exempt the tab has no accounts; the readers take a heavy job's share, as the desktop's threads do
        if (step === 'transcribe') mine.resize(readersFor(total - done, navigator.hardwareConcurrency || 1, memoryGiB()));
        progress?.(step, done, total);
      },
    });
    idle = setTimeout(() => end(new Error('nothing to transcribe')), KEPT_MS);
    return result;
  } catch (e) {
    end(e instanceof Error ? e : new Error(String(e)));
    throw e;
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

function end(why: Error) {
  crew?.end(why);
  crew = undefined;
}

/** A browser's worker, spoken to as the crew speaks to Node's. */
function start(): CrewWorker {
  // sched: exempt the tab has no accounts (ops/memory-lease.ts is the desktop's); readersFor counts them, let go when idle
  const w = new Worker(new URL('./speech-worker.ts', import.meta.url), { type: 'module', name: 'moga-speech' });
  return {
    postMessage: (ask) => w.postMessage(ask),
    on(event: string, f: (x: never) => void) {
      if (event === 'message') w.addEventListener('message', (e) => f(e.data as never));
      if (event === 'error') w.addEventListener('error', (e) => f(new Error(e.message || 'a speech worker failed to start') as never));
    },
    terminate: async () => w.terminate(),
  };
}
