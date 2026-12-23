// Undo and redo as the person asks for them (their keys, shortcuts.ts, and the play bar's buttons), in line with this
// window's own edits (own-writes.ts).
import { t as tr } from 'nsh/i18n';
import { errorCode } from '../../core/error-code.ts';
import { stillInProject } from '../api';
import { here } from '../scope';
import { loadProject, tell, tellError } from '../store';
import { paramWrites } from '../timeline-read';
import { errorWords } from './error-words';
import { opName } from './history';
import { stepHistory } from './own-writes';
import { undoLook } from './visibility';

/** Undo or redo the last change to the project, a person's or an agent's, and say which (its keys, and the play
 * bar's buttons). */
export async function step(name: 'undo' | 'redo') {
  // showing everything again (visibility.tsx) is the newest step until the project changes
  if (name === 'undo' && undoLook()) return;
  const w = here();
  const current = stillInProject(w);
  try {
    const r = await stepHistory(name, w);
    if (!current()) return;
    await w.run(() => {
      // An element tab can read from the parameter cache when the timeline
      // only includes its children. Invalidate that cache before the reload.
      paramWrites.update((n) => n + 1);
      return loadProject();
    });
    // the server says "撤回：set_format teaser"; in words, in the app's language: Undid: change format teaser
    const m = /^(撤回|重做)：([a-z_]+)(.*)$/s.exec(r.message);
    w.run(() => tell(m ? tr(m[1] === '撤回' ? 'shortcut.undid' : 'shortcut.redid', { what: opName(m[2]!) + m[3] }) : r.message));
  } catch (e) {
    if (!current()) return;
    const code = errorCode(e)?.code;
    const empty = code === 'history/nothing_to_undo' || code === 'history/nothing_to_redo' || /nothing to/.test(String(e));
    w.run(() => (empty ? tell(tr(name === 'undo' ? 'shortcut.nothing_to_undo' : 'shortcut.nothing_to_redo')) : tellError(errorWords(e), e)));
  }
}
