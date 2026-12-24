// The process transcriptions run in, started by ops/speech-job.ts: the model's memory goes back when it ends, its work
// never holds up the server's other answers, and its priority is its own (priority.ts). It answers one file after
// another, the model staying loaded between them, for as long as it is kept. The segments are read in worker threads
// (crew.ts), which run this same program. In a package it is dist/transcribe.js (scripts/npm-package.ts,
// scripts/engine-build.ts).
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { withFfmpegBudget } from '../ffmpeg.ts';
import { Crew, type CrewAsk, type CrewSays } from './crew.ts';
import { belowTheStudio } from './priority.ts';
import type { SpeechLanguage } from './sense-voice.ts';
import type { Transcribed, TranscribeStep } from './transcribe.ts';

/** `keep`: the file a run is kept in (runs.ts), picked up from where it stopped when one is there. */
export type SpeechAsk = { file: string; lang?: SpeechLanguage; keep?: string };
/** How many segments may be read at once. */
export type SpeechCrew = { crew: number };
/** `left`: one reader beyond the first has gone, its memory with it. */
export type SpeechSays =
  | { throttled: string }
  | { step: TranscribeStep; done: number; total: number }
  | { left: true }
  | { result: Transcribed }
  | { error: string };

if (isMainThread) transcriptions();
else void recogniser();

function transcriptions() {
  const say = (m: SpeechSays) => new Promise<void>((resolve) => process.send!(m, () => resolve()));
  // before anything else loads: on the efficiency cores the loading alone takes twice as long
  const ready = belowTheStudio().then(async (throttled) => {
    // the model loads while the sound is decoded and its speech found
    const crew = new Crew(
      // sched: asked via jobs; the first in holdPlace, one more as its `extra` (ops/speech-job.ts)
      () => new Worker(new URL(import.meta.url)),
      () => void say({ left: true }),
    );
    if (throttled) await say({ throttled });
    const [{ transcribeFile }, runs] = await Promise.all([import('./transcribe.ts'), import('./runs.ts')]);
    return { crew, transcribeFile, runs };
  });
  ready.catch(() => {}); // told when asked

  const answer = async ({ file, lang, keep }: SpeechAsk) => {
    try {
      const { crew, transcribeFile, runs } = await ready;
      const resume = keep ? runs.readRun(keep) : undefined;
      const result = await transcribeFile(file, {
        recogniser: crew,
        ...(lang ? { lang } : {}),
        ...(resume ? { resume } : {}),
        ...(keep ? { kept: runs.keeper(keep) } : {}),
        progress: (step, done, total) => void say({ step, done, total }),
      });
      if (keep) runs.forgetRun(keep);
      await say({ result });
    } catch (e) {
      await say({ error: e instanceof Error ? e.message : String(e) });
      process.exit();
    }
  };
  process.once('disconnect', () => process.exit()); // MOGA is gone: nobody reads the answer
  process.on('message', (m: SpeechAsk | SpeechCrew) => {
    if ('crew' in m) void ready.then(({ crew }) => crew.resize(m.crew));
    else void withFfmpegBudget(() => answer(m));
  });
}

async function recogniser() {
  const say = (m: CrewSays) => parentPort!.postMessage(m);
  try {
    const [{ loadSenseVoice }, { SPEECH_FILES, speechFile }] = await Promise.all([import('./sense-voice.ts'), import('./files.ts')]);
    const [model, tokens] = await Promise.all([speechFile(SPEECH_FILES.model), speechFile(SPEECH_FILES.tokens)]);
    const sv = await loadSenseVoice(model, new TextDecoder().decode(tokens));
    parentPort!.on('message', ({ samples, lang }: CrewAsk) => {
      sv.recognise(samples, { lang }).then(
        (heard) => say({ heard }),
        (e) => say({ error: e instanceof Error ? e.message : String(e) }),
      );
    });
    say({ ready: true });
  } catch (e) {
    say({ error: e instanceof Error ? e.message : String(e) });
  }
}
