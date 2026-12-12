// Deleting what is picked on the preview (its right-click menu, the element list's, and the Delete key): the elements
// leave the composition in one edit, as an agent removes them (patch_composition, one commit), so one undo brings them
// all back; the snack bar that says so carries that undo. A nested composition picked as a whole goes the same way.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { here, type Win } from '../scope';
import { composition, loadProject, refresh, selection, tell, tellError, type Selection } from '../store';
import { picksOf } from './feedback';
import { clearHover } from './element-hover';

/** The element ids a delete would take out of the composition: the picked elements, or the nested composition picked. */
export function deletable(s: Selection | null | undefined): string[] {
  if (!s) return [];
  const picks = picksOf(s);
  if (picks.length) return [...new Set(picks.map((p) => p.layer))];
  return s.scope === 'scene' && s.scene ? [s.scene] : [];
}

/** A JSON Pointer step for an id ("/" and "~" escaped, RFC 6901). */
const step = (id: string) => id.replace(/~/g, '~0').replace(/\//g, '~1');

/** Takes what is picked out of the composition in front, in one change, and lets the pick go. */
export async function deletePicked() {
  const name = untracked(composition);
  const ids = deletable(untracked(selection));
  if (!name || !ids.length) return;
  const w = here();
  try {
    await rpc('patch_composition', { name, patch: ids.map((id) => ({ op: 'remove' as const, path: `/elements/${step(id)}` })) }, w);
  } catch (e) {
    return w.run(() => tellError((e as Error).message, e));
  }
  w.run(() => {
    clearHover();
    selection.set(null);
    tell(ids.length > 1 ? tr('menu.library.deleted_n', { n: ids.length }) : tr('menu.library.deleted', { name: ids[0]! }), {
      label: tr('shortcut.undo'),
      run: () => void undoDelete(w),
    });
  });
  await w.run(refresh);
}

/** The snack bar's undo: the project's last change, which is the delete unless something changed it since. */
async function undoDelete(w: Win) {
  try {
    await rpc('undo', {}, w);
  } catch (e) {
    w.run(() => tellError((e as Error).message, e));
  }
  await w.run(loadProject);
}
