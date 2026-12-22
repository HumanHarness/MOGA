// ops/speech-job.ts in the tab: a tab has no processes or proxies to share the computer with, so the engine worker
// transcribes itself.
import type { SpeechJob } from '../../ops/speech-job.ts';
import { transcribeFile, type Transcribed } from '../../ops/speech/transcribe.ts';

export const transcribe = ({ file, lang, signal, progress }: SpeechJob): Promise<Transcribed> =>
  transcribeFile(file, { ...(lang ? { lang } : {}), signal, ...(progress ? { progress } : {}) });
