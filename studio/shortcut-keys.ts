// Editing custom shortcut overrides in Settings and running undo/redo + UI zoom actions (shortcuts.ts).
import { Storage } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { normal, slot, type Action, type Scope } from './key-presets';
import { custom, keysAt, presetKeysAt, same, shown } from './key-store';
import { rpc } from './api';
import { paramWrites } from './timeline-read';
import { here } from './scope';
import { loadProject, tell, tellError } from './store';
import { opName } from './features/history';
import { undoLook } from './features/visibility';
import { zoomLabel } from './ui/zoom';

type ActionsOf = (scope: Scope) => Action[];
type ById = (id: string) => Action | undefined;

const keysOfScope = (scope: Scope, actionsOf: ActionsOf) => actionsOf(scope).map((a): [string, string | null] => [a.id, keysAt(scope, a.id) || null]);

/** Undo or redo the last change to the project, a person's or an agent's, and say which (its keys, and the play
 * bar's buttons). */
export async function step(name: 'undo' | 'redo') {
  // showing everything again (visibility.tsx) is the newest step until the project changes
  if (name === 'undo' && undoLook()) return;
  const w = here();
  try {
    const r = await (name === 'undo' ? rpc('undo', {}, w) : rpc('redo', {}, w));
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
    w.run(() =>
      /nothing to/.test(String(e)) ? tell(name === 'undo' ? tr('shortcut.nothing_to_undo') : tr('shortcut.nothing_to_redo')) : tellError(String(e), e),
    );
  }
}

/** Zooms the interface and says to what, for a moment, as a browser shows its zoom. */
export function zoomAndSay(how: () => void) {
  how();
  tell(tr('shortcut.ui_zoom_now', { zoom: zoomLabel() }));
}

/** Sets action `id`'s keys in `scope` (empty: back to the preset's). Says why when they cannot be used: they are not a
 * keystroke, or another action has them in the same scope, or everywhere (or, for a key everywhere, in any scope). */
export function setActionKeys(scope: Scope, id: string, keys: string, actionsOf: ActionsOf, byId: ById): string | null {
  const k = normal(keys);
  const next = { ...custom() };
  const key = slot(scope, id);
  if (!k || same(k, presetKeysAt(scope, id))) delete next[key];
  else {
    if (!shown(k)) return tr('shortcut.not_keys', { keys });
    const near: Scope[] = scope === 'all' ? ['all', 'tracks', 'layers', 'graph'] : [scope, 'all'];
    for (const s of near) {
      const other = keysOfScope(s, actionsOf).find(([a, j]) => !(s === scope && a === id) && j && same(j, k));
      if (other) return tr('shortcut.taken', { keys: shown(k)!, action: byId(other[0])!.label });
    }
    next[key] = k;
  }
  custom.set(next);
  void Storage.setItem('moga.keys', JSON.stringify(next));
  return null;
}

/** Where a key action `id` has everywhere does something else instead (a preset took it there, Preset.over): the scope and
 * that action, for Settings to say so. */
export function takenFromAction(id: string, actionsOf: ActionsOf, byId: ById): { scope: Scope; action: Action } | null {
  const k = keysAt('all', id);
  if (!k) return null;
  for (const scope of ['tracks', 'layers', 'graph'] as const) {
    const hit = keysOfScope(scope, actionsOf).find(([, j]) => j && same(j, k));
    if (hit) return { scope, action: byId(hit[0])! };
  }
  return null;
}
