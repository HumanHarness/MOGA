// Undo and redo as the person asks for them (their keys, shortcuts.ts, and the play bar's buttons), in line with this
// window's own edits (own-writes.ts).
import { t as tr } from 'nsh/i18n';
import { stillInProject } from '../api';
import { here } from '../scope';
import { loadProject, tell, tellError } from '../store';
import { paramWrites } from '../timeline-read';
import { errorWords } from './error-words';
import { opName } from './history';
import { nothingToStep, stepHistory } from './own-writes';
import { undoLook } from './visibility';

/** Undo or redo the last change to the project, a person's or an agent's, and say which (its keys, and the play
 * bar's buttons). */
export async function step(name: 'undo' | 'redo') {
  // what was hidden, shown alone or shown again since the project last changed (visibility.tsx) is newer than its last change
  if (name === 'undo' && undoLook()) return;
  const w = here();
  const current = stillInProject(w);
  try {
    const r = await stepHistory(name, w);
    if (!current()) return;
    await w.run(() => {
      // The composition is asked for first: the picture waits for it, and the server answers one request at a time.
      // The values kept of an element (its motion path, its tab) are out of date from the same turn: the rows are read
      // only after the first answer, so they carry the new version.
      const loaded = loadProject();
      paramWrites.update((n) => n + 1);
      return loaded;
    });
    // the window may have gone to another project while the rows were read: it says nothing of this one's
    if (!current()) return;
    // the server says "撤回：set_format teaser"; in words, in the app's language: Undid: change format teaser
    const m = /^(撤回|重做)：([a-z_]+)(.*)$/s.exec(r.message);
    w.run(() => tell(m ? tr(m[1] === '撤回' ? 'shortcut.undid' : 'shortcut.redid', { what: opName(m[2]!) + m[3] }) : r.message));
  } catch (e) {
    if (!current()) return;
    w.run(() => (nothingToStep(e) ? tell(tr(name === 'undo' ? 'shortcut.nothing_to_undo' : 'shortcut.nothing_to_redo')) : tellError(errorWords(e), e)));
  }
}
