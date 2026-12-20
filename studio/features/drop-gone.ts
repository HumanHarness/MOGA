// Deleted items leave the preview: their tabs close and their pins go (tabs-gone.ts says which). Renamed ones stay,
// under their new name.
import { batch, untracked } from 'nsh';
import { moveDrawing } from './pen-tool';
import { tsxEvent, tsxState } from './tsx-open';
import { renamePick } from './tsx-picked';
import { base, rpc } from '../api';
import { here, perScope } from '../scope';
import { active, closeTabsWhere, info, switchTab, tabs, type Tab } from '../store';
import { moveTabView } from './tab-views';
import { pinKey, pins, renamePins, unpin } from './pins';
import { compositionOf } from './history-list';
import { type Commit, missing, navigationStart, destinations, sameVersion, showsAny, trackedItem } from './tabs-gone';

/** Closes the tabs that show what `gone` names, and takes off its pins. */
export function dropGone(gone: { kind: 'asset' | 'reference'; name: string }[]) {
  if (!gone.length) return;
  closeTabsWhere((t) => showsAny(t, gone));
  for (const p of pins()) if (showsAny(p, gone)) unpin(p);
}

/** Points every tab at what `to` now calls what it shows (it was renamed); one that would be a second tab of something
 * open already closes. The tab in front stays in front, with its playhead and selection. */
function reconcile(to: ReturnType<typeof destinations>) {
  const all = tabs();
  const front = all[active()];
  const moved = new Map(all.map((t) => [t, to(t)]));
  const keep = new Map<string, Tab>();
  for (const [old, next] of moved) if (next && (old === front || !keep.has(pinKey(next)))) keep.set(pinKey(next), old);
  const staying = new Set(keep.values());
  const files = [tsxState(), ...(tsxState().draining ?? [])];
  for (const file of files) {
    if (!file.path) continue;
    const next = to(file === files[0] && front?.kind === 'tsx' && front.name === file.path ? front : { kind: 'tsx', name: file.path, origin: file.origin });
    if (!next) tsxEvent({ type: 'abandon', path: file.path, origin: file.origin });
    else if (next.name !== file.path) tsxEvent({ type: 'rename', from: file.path, path: next.name, origin: file.origin });
  }
  closeTabsWhere((t) => !staying.has(t));
  const left = tabs();
  const next = left.map((t) => moved.get(t) ?? t);
  if (next.some((t, j) => t !== left[j])) {
    next.forEach((t, j) => {
      const old = left[j]!;
      if (old.name === t.name) return;
      moveTabView(old, t);
      if (t.kind === 'tsx') {
        renamePick(old.name, t.name);
        moveDrawing(old.name, t.name);
      }
    });
    tabs.set(next);
    if (next[active()]?.name !== left[active()]?.name) {
      if (next[active()]?.kind !== 'tsx') switchTab(active(), true);
      else if (tsxState().path !== next[active()]?.name) tsxEvent({ type: 'open', path: next[active()]!.name, origin: next[active()]!.origin });
    }
  }
  renamePins(to);
}

const checks = perScope(() => ({ n: 0 }));
const items = (): Pick<Tab, 'name' | 'kind' | 'origin' | 'unverifiedSince'>[] => [
  ...tabs(),
  ...pins(),
  ...(tsxState().draining ?? []).map((x) => ({ kind: 'tsx' as const, name: x.path ?? '', origin: x.origin })),
];

/** Asks the project what it still has and drops the tabs and pins of compositions and assets it no longer lists (one
 * an agent or another device deleted); one the last changes renamed (history) keeps its tabs and pins, under its new
 * name. */
export async function dropMissing() {
  const check = checks();
  const n = ++check.n;
  const open = items();
  if (!open.some(trackedItem)) return;
  const project = base();
  const s = here();
  const current = () => n === check.n && !s.closed && s.run(base) === project;
  for (let attempt = 0; attempt < 3; attempt++) {
    const i = await rpc('info', {}, s).catch(() => null);
    if (!i || !current()) return;
    const openNow = s.run(items);
    const gone = missing(
      openNow.filter((t) => !t.origin || !i.tsxOrigins),
      i,
    );
    const direct = destinations(i, []);
    const anchors = new Set(
      openNow.flatMap((t) => {
        const since = navigationStart(t, !!i.tsxOrigins)?.since;
        return typeof since === 'string' ? [since] : [];
      }),
    );
    const changed = anchors.size || openNow.some((t) => direct(t) !== t);
    if (!changed) {
      s.run(() => {
        if (JSON.stringify(i) !== JSON.stringify(untracked(info))) info.set(i);
      });
      return;
    }
    let head: string | null | undefined;

    // Reconnecting after many edits can put the rename beyond the first page.
    // Only removals can start or continue a chain. Retain those pages' moves alone.
    const commits: Commit[] = [];
    const unseen = new Set(gone.map((g) => `${g.kind}:${g.name}`));
    let before: string | undefined;
    while (unseen.size || anchors.size) {
      if (before) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        if (!current()) return;
      }
      const page = await rpc('history', { limit: 50, before }, s).catch(() => null);
      if (!page || !current()) return;
      if (!before) head = page[0]?.id ?? null;
      for (const c of page) {
        const removed = c.changes.filter((x) => x.after === null);
        if (!anchors.delete(c.id) && !removed.length) continue;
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
    // Neither a new head during pagination nor an old listing may authorize a deletion.
    const latest = await rpc('history', { limit: 1 }, s).catch(() => null);
    if (!latest || !current()) return;
    const version = latest[0]?.id ?? null;
    if (!sameVersion(i.historyHead, head, version)) continue;
    const fresh = await rpc('info', {}, s).catch(() => null);
    if (!fresh || !current()) return;
    if (JSON.stringify(i) !== JSON.stringify(fresh)) continue;
    const now = s.run(items);
    if (now.some((t) => !openNow.some((x) => x.kind === t.kind && x.name === t.name && x.origin === t.origin && x.unverifiedSince === t.unverifiedSince)))
      continue;
    s.run(() =>
      batch(() => {
        if (JSON.stringify(i) !== JSON.stringify(untracked(info))) info.set(i);
        reconcile(destinations(i, commits));
      }),
    );
    return;
  }
}
