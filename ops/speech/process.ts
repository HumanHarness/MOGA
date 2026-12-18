// The process one transcription runs in, started by ops/speech-job.ts: the model's memory goes back when it ends, its
// work never holds up the server's other answers, and its priority is its own (priority.ts). In a package it is
// dist/transcribe.js (scripts/npm-package.ts, scripts/engine-build.ts).
import { belowTheStudio } from './priority.ts';
import type { SpeechLanguage } from './sense-voice.ts';
import type { Transcribed, TranscribeStep } from './transcribe.ts';

/** `keep`: the file a run is kept in (runs.ts), picked up from where it stopped when one is there. */
export type SpeechAsk = { file: string; lang?: SpeechLanguage; keep?: string };
export type SpeechSays = { throttled: string } | { step: TranscribeStep; done: number; total: number } | { result: Transcribed } | { error: string };

const say = (m: SpeechSays) => new Promise<void>((resolve) => process.send!(m, () => resolve()));

// before anything else loads: on the efficiency cores the loading alone takes twice as long
const lowered = belowTheStudio();
const loaded = lowered.then(() => import('./transcribe.ts'));
loaded.catch(() => {}); // told when asked

process.once('disconnect', () => process.exit()); // MOGA is gone: nobody reads the answer
process.once('message', async ({ file, lang, keep }: SpeechAsk) => {
  const throttled = await lowered;
  if (throttled) await say({ throttled });
  try {
    const [{ transcribeFile }, runs] = await Promise.all([loaded, import('./runs.ts')]);
    const resume = keep ? runs.readRun(keep) : undefined;
    const result = await transcribeFile(file, {
      ...(lang ? { lang } : {}),
      ...(resume ? { resume } : {}),
      ...(keep ? { kept: runs.keeper(keep) } : {}),
      progress: (step, done, total) => void say({ step, done, total }),
    });
    if (keep) runs.forgetRun(keep);
    await say({ result });
  } catch (e) {
    await say({ error: e instanceof Error ? e.message : String(e) });
  }
  process.exit();
});
