// Deleted items leave the preview: their tabs close and their pins go (tabs-gone.ts says which). Renamed ones stay,
// under their new name.
import { untracked } from 'nsh';
import { op, type Info } from '../api';
import { here } from '../scope';
import { active, closeTabsWhere, info, switchTab, tabs, type Tab } from '../store';
import { pinKey, pins, renamePins, unpin } from './pins';
import { missing, renamedTab, renamedTo, showsAny, type Commit, type Gone } from './tabs-gone';

/** Closes the tabs that show what `gone` names, and takes off its pins. */
export function dropGone(gone: Gone[]) {
  if (!gone.length) return;
  closeTabsWhere((t) => showsAny(t, gone));
  for (const p of pins()) if (showsAny(p, gone)) unpin(p);
}

/** Points every tab at what `to` now calls what it shows (it was renamed); one that would be a second tab of something
 * open already closes. The tab in front stays in front, with its playhead and selection. */
function renameTabs(to: (t: Tab) => Tab) {
  const had = new Set(tabs().map(pinKey));
  closeTabsWhere((t) => to(t) !== t && had.has(pinKey(to(t))));
  const all = tabs();
  const next = all.map(to);
  if (next.every((t, j) => t === all[j])) return;
  tabs.set(next);
  if (next[active()] !== all[active()]) switchTab(active(), true);
}

/** Asks the project what it still has and drops the tabs and pins of compositions and assets it no longer lists (one
 * an agent or another device deleted); one the last changes renamed (history) keeps its tabs and pins, under its new
 * name. */
export async function dropMissing() {
  const open = [...tabs(), ...pins()];
  if (!open.some((t) => t.kind === 'composition' || t.kind === 'asset' || (t.kind === 'doc' && t.name.startsWith('layer:')))) return;
  const s = here();
  const i = await op<Info>('info', {}, s).catch(() => null);
  if (!i) return;
  const gone = s.run(() => missing([...tabs(), ...pins()], i));
  const commits = gone.length ? await op<Commit[]>('history', { limit: 20 }, s).catch(() => []) : [];
  s.run(() => {
    // the same answer again changes nothing: what follows the project's info (missing media, the library) is not
    // asked for again
    if (JSON.stringify(i) !== JSON.stringify(untracked(info))) info.set(i);
    const dropped: Gone[] = [];
    for (const g of gone) {
      const to = renamedTo(g, commits, i);
      if (to === undefined) dropped.push(g);
      else {
        renameTabs((t) => renamedTab(t, g.kind, g.name, to));
        renamePins((p) => renamedTab(p, g.kind, g.name, to));
      }
    }
    dropGone(dropped);
  });
}
