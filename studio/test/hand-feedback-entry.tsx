// A test-only entry: the app, plus F6, which rewords every note waiting in the batch, as another window would, so its
// list is read again while hand-feedback.test.tsx holds a press on it. F7 keeps back the answer to a batch handed over, so
// the notes are read again, as handed, before it comes.
import { keymap } from 'nsh';
import { editKept } from '../features/hand-feedback';
import { shownNotes } from '../store';
import '../App';

async function reword() {
  for (const n of shownNotes().filter((x) => x.held)) await editKept(n.id, `${n.text}，改过`, []);
}

function answerLate() {
  const send = globalThis.fetch;
  globalThis.fetch = (async (input, init) => {
    const answer = await send(input, init);
    if (String(input).endsWith('/hand_feedback')) await new Promise((ok) => setTimeout(ok, 3000));
    return answer;
  }) as typeof fetch;
}

keymap.bind({ f6: () => void reword(), f7: answerLate }, { when: 'always' });
