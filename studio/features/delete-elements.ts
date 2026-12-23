// Deleting what is picked on the preview (its right-click menu, the element list's, and the Delete key): the elements
// leave the composition in one edit (delete_elements, one commit), so one undo brings them all back; the snack bar that
// says so carries that undo. A nested composition picked as a whole goes the same way. Shift+Delete in a track
// composition is a ripple delete: what comes after on the tracks that sync closes the gap (so is Delete on the main track
// while the magnetic main track is on). A locked element or track is
// refused, and so is a change against a version of the rows that another device or an agent changed since.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { stillInProject } from '../api';
import { here, type Win } from '../scope';
import { loadProject, refresh, selection, tell, tellError, timelineComposition, type Selection } from '../store';
import { picksOf } from './feedback';
import { clearHover } from './element-hover';
import { rows } from './timeline-rows';
import { errorWords } from './error-words';
import { stepHistory, writeOnRows } from './own-writes';
import { magneticOn, trackOfElement } from './timeline-gaps';

/** The element ids a delete would take out of the composition: the picked elements, or the nested composition picked. */
export function deletable(s: Selection | null | undefined): string[] {
  if (!s) return [];
  const picks = picksOf(s);
  if (picks.length) return [...new Set(picks.map((p) => p.layer))];
  return s.scope === 'scene' && s.scene ? [s.scene] : [];
}

/** Takes what is picked out of the composition in front, in one change, and lets the pick go. `ripple`: in a track
 * composition, what comes after closes the gap (a layer composition deletes as usual). */
export async function deletePicked(how: { ripple?: boolean; cut?: boolean } = {}) {
  // the composition in front, a TSX one's file included (its tab has no JSON composition)
  const name = untracked(timelineComposition);
  const picked = untracked(selection);
  const ids = deletable(picked);
  if (!name || !ids.length) return;
  const w = here();
  const r = untracked(rows);
  // with the magnetic main track on, a delete on track 1 ripples, as Shift+Delete does
  const ripple = r?.layout === 'tracks' && (!!how.ripple || ids.every((id) => magneticOn(trackOfElement(id))));
  const current = stillInProject(w);
  let result;
  try {
    result = await writeOnRows(
      'delete_elements',
      { composition: name, elements: ids, ...(how.cut ? { cut: true } : {}), ...(ripple ? { ripple } : {}), ...(r?.version ? { base: r.version } : {}) },
      w,
    );
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
    return;
  }
  if (!current()) return;
  w.run(() => {
    if (untracked(selection) === picked) {
      clearHover();
      selection.set(null);
    }
    tell(ids.length > 1 ? tr('menu.library.deleted_n', { n: ids.length }) : tr('menu.library.deleted', { name: ids[0]! }), {
      label: tr('shortcut.undo'),
      run: () => void undoDelete(w),
    });
  });
  await w.run(refresh);
  if (result.fromVersion && current()) return { from: name, elements: ids, fromVersion: result.fromVersion };
}

/** The snack bar's undo: the project's last change, which is the delete unless something changed it since. */
async function undoDelete(w: Win) {
  try {
    await stepHistory('undo', w);
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
  }
  await w.run(loadProject);
}
