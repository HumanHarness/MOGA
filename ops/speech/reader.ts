// One reader of a crew (crew.ts), in a worker of its own: the model loaded, then a segment at a time read and answered.
// The same on the desktop (a worker thread, process.ts) and in the tab (web/src/speech-worker.ts).
import type { CrewAsk, CrewSays } from './crew.ts';
import { SPEECH_FILES, speechFile } from './files.ts';
import { loadSenseVoice } from './sense-voice.ts';

export async function reader(say: (m: CrewSays) => void, listen: (read: (ask: CrewAsk) => void) => void): Promise<void> {
  const failed = (e: unknown) => say({ error: e instanceof Error ? e.message : String(e) });
  try {
    const [model, tokens] = await Promise.all([speechFile(SPEECH_FILES.model), speechFile(SPEECH_FILES.tokens)]);
    const sv = await loadSenseVoice(model, new TextDecoder().decode(tokens));
    listen(({ samples, lang }) => void sv.recognise(samples, { lang }).then((heard) => say({ heard }), failed));
    say({ ready: true });
  } catch (e) {
    failed(e);
  }
}
