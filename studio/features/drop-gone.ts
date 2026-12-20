// Deleted items leave the preview: their tabs close and their pins go (tabs-gone.ts says which). Renamed ones stay,
// under their new name.
import { batch, untracked } from 'nsh';
import { moveDrawing } from './pen-tool';
import { tsxEvent, tsxState } from './tsx-open';
import { renamePick } from './tsx-picked';
import { base, rpc } from '../api';
import { here } from '../scope';
import { active, closeTabsWhere, info, moveTabView, switchTab, tabs, type Tab } from '../store';
import { pinKey, pins, renamePins, unpin } from './pins';
import { compositionOf } from './history-list';
import { type Commit, missing, renamedTab, renamedTo, showsAny, trackedItem, type Gone } from './tabs-gone';

/** Closes the tabs that show what `gone` names, and takes off its pins. */
export function dropGone(gone: Gone[]) {
  if (!gone.length) return;
  for (const file of [tsxState(), ...(tsxState().draining ?? [])])
    if (file.path && showsAny({ kind: 'tsx', name: file.path }, gone)) tsxEvent({ type: 'abandon', path: file.path });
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
  batch(() => {
    next.forEach((t, j) => {
      const old = all[j]!;
      if (old === t) return;
      moveTabView(old, t);
      if (t.kind === 'tsx') {
        renamePick(old.name, t.name);
        moveDrawing(old.name, t.name);
        if (j === active()) tsxEvent({ type: 'rename', path: t.name });
      }
    });
    tabs.set(next);
    if (next[active()] !== all[active()] && next[active()]?.kind !== 'tsx') switchTab(active(), true);
  });
}

/** Asks the project what it still has and drops the tabs and pins of compositions and assets it no longer lists (one
 * an agent or another device deleted); one the last changes renamed (history) keeps its tabs and pins, under its new
 * name. */
export async function dropMissing() {
  const open = [...tabs(), ...pins()];
  if (!open.some(trackedItem)) return;
  const project = base();
  const s = here();
  const i = await rpc('info', {}, s).catch(() => null);
  if (!i || s.closed || s.run(base) !== project) return;
  const gone = s.run(() => missing([...tabs(), ...pins()], i));
  // Reconnecting after many edits can put the rename beyond the first page.
  // Only removals can start or continue a chain. Retain those pages' moves alone.
  const commits: Commit[] = [];
  const unseen = new Set(gone.map((g) => `${g.kind}:${g.name}`));
  let before: string | undefined;
  while (unseen.size) {
    if (before) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      if (s.closed || s.run(base) !== project) return;
    }
    const page = await rpc('history', { limit: 50, before }, s).catch(() => null);
    if (!page || s.closed || s.run(base) !== project) return;
    for (const c of page) {
      const removed = c.changes.filter((x) => x.after === null);
      if (!removed.length) continue;
      commits.push(c);
      for (const x of removed) {
        const name = compositionOf(x.path);
        if (name !== undefined) unseen.delete(`composition:${name}`);
        else {
          const asset = /^assets\/(.+)\.json$/.exec(x.path)?.[1];
          if (asset) unseen.delete(`asset:${asset}`);
        }
      }
    }
    if (page.length < 50 || page.at(-1)?.id === before) break;
    before = page.at(-1)?.id;
  }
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
