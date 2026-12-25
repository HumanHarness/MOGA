// A test-only entry: the app, plus F6, which rewords every note waiting in the batch, as another window would, so its
// list is read again while hand-feedback.test.tsx holds a press on it.
import { keymap } from 'nsh';
import { editKept } from '../features/hand-feedback';
import { shownNotes } from '../store';
import '../App';

async function reword() {
  for (const n of shownNotes().filter((x) => x.held)) await editKept(n.id, `${n.text}，改过`, []);
}

keymap.bind({ f6: () => void reword() }, { when: 'always' });
