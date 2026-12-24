// One reader of the tab's transcriptions (speech-job.ts): ops/speech/reader.ts in a worker of its own.
import { reader } from '../../ops/speech/reader.ts';
import type { CrewAsk, CrewSays } from '../../ops/speech/crew.ts';

const own = globalThis as unknown as { postMessage(m: CrewSays): void; onmessage: ((e: MessageEvent<CrewAsk>) => void) | null };
void reader(
  (m) => own.postMessage(m),
  (read) => (own.onmessage = (e) => read(e.data)),
);
