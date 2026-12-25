// Auto sync (FR1): once the person turns it on (cloud/sync.json in the MOGA home) and is signed in, each project this
// MOGA works on keeps step with its cloud save, so they can carry on from another computer. A sync never overwrites
// anything: with changes only here it saves; with a newer save from another computer and nothing changed here it
// takes that save in (cloud_pull); with both it stops and records a conflict for the person to settle (open the
// cloud's beside this one, or save this one anyway). The version history (history/) only grows, so changes to it
// alone never count as a conflict.
// When: `moga serve` and `moga mcp` look at their projects every LOOK ms (files only: sizes and times, nothing read
// again), save when something changed, and ask the Hub for another computer's save every ASK ms; a command-line
// operation that writes syncs its project before it ends.
import fs from 'node:fs';
import path from 'node:path';
import { home } from './projects.ts';
import { token } from './hub.ts';
import { liveSyncStatus } from './live-sync.ts';
import { bindingOf, changesHere, cloudPull, cloudSave, projectInfo, recordSync, scan, type OwnCard, type SyncReport } from './cloud.ts';

export const LOOK = 30_000;
export const ASK = 5 * 60_000;

/** Operations marked writes but not mutates that can change the current project's cloud save.
 * An export, device setting or operation opening another project must never trigger its first save. */
export const PROJECT_WRITES = new Set([
  'rename_project',
  'project_settings',
  'page_domains',
  'set_cover',
  'set_project_colour',
  'reset_project_colour',
  'set_delivery_view',
  'e2ee_project',
  'add_font',
  'put_tool_panel',
  'remove_tool_panel',
  'fork_branch',
  'set_branch_attr',
  'inbox',
  'wait_feedback',
  'hand_feedback',
  'edit_held_note',
  'mark_read',
  'fetch_media',
  'refetch_media',
  'describe',
  'transcribe',
  'withdraw_message',
  'create_assignment',
  'send_to_assignment',
  'resolve_assignment',
  'answer_agent',
  'ci',
  'snapshot',
]);

/** Some of these calls only read (an empty inbox, for example). Compare the files a cloud save
 * would take, without reading the media or hashing them. */
export function projectStamp(dir: string) {
  try {
    return JSON.stringify(scan(dir).entries.map(({ rel, size, mtimeMs }) => [rel, size, mtimeMs]));
  } catch {
    // A missing or unreadable folder must not prevent a local command from running.
    return undefined;
  }
}

const file = () => path.join(home(), 'cloud', 'sync.json');

/** Whether the person turned auto sync on for this computer. */
export function autoSync(): boolean {
  try {
    return (JSON.parse(fs.readFileSync(file(), 'utf8')) as { auto?: boolean }).auto === true;
  } catch {
    return false;
  }
}

/** Sets auto sync, live sync for every project (docs/decisions/sync.md#opt-in), or both, for this computer; what is
 * left out stays as it was. */
export function setAutoSync(set: { auto?: boolean }) {
  let was: { auto?: boolean } = {};
  try {
    was = JSON.parse(fs.readFileSync(file(), 'utf8')) as typeof was;
  } catch {}
  const now = { auto: set.auto ?? was.auto === true };
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(now));
  return now;
}

const nameOf = (dir: string) => {
  try {
    return (JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')) as { name?: string }).name || path.basename(dir);
  } catch {
    return path.basename(dir);
  }
};

const busy = new Set<string>();

/** One sync of the project in dir, now. ask: false skips asking the Hub when nothing changed here. */
export async function syncNow(dir: string, o: { ask?: boolean } = {}): Promise<SyncReport | { state: 'signed-out' | 'busy' }> {
  const d = path.resolve(dir);
  if (!token()) return { state: 'signed-out' };
  if (busy.has(d)) return { state: 'busy' };
  busy.add(d);
  const at = () => new Date().toISOString();
  const done = (r: SyncReport) => (recordSync(d, r), r);
  try {
    const name = nameOf(d);
    const bound = bindingOf(d);
    if (!bound) return done({ state: 'saved', at: at(), snapshot: (await cloudSave(d, name)).snapshot });
    const here = changesHere(d, name);
    if (!here.any && o.ask === false) return bound.sync?.state === 'conflict' ? bound.sync : done({ state: 'current', at: at(), snapshot: bound.base });
    const latest = ((await projectInfo(bound.project)) as OwnCard).latest;
    if (latest && latest !== bound.base) {
      // a pull stops at a change here unlike theirs, and leaves both as they are
      if ('conflict' in (await cloudPull(d, { open: false }))) return done({ state: 'conflict', at: at(), snapshot: bound.base, theirs: latest });
      // this folder's own history lines were kept beside the cloud's: send them up too
      if (changesHere(d, name).any) await cloudSave(d, name);
      return done({ state: 'pulled', at: at(), snapshot: bindingOf(d)?.base });
    }
    if (!here.any) return done({ state: 'current', at: at(), snapshot: bound.base });
    return done({ state: 'saved', at: at(), snapshot: (await cloudSave(d, name)).snapshot });
  } catch (e) {
    const m = (e as Error).message;
    // another computer saved between asking and saving
    if (/newer save/.test(m)) return done({ state: 'conflict', at: at(), snapshot: bindingOf(d)?.base });
    return done({ state: 'error', at: at(), error: m });
  } finally {
    busy.delete(d);
  }
}

/** Where a host keeps a project's files somewhere that may refuse or lose them, what of the project is kept there: the
 * web version's browser storage (web/src/local-copy.ts, set by web/src/moga.ts). The desktop writes each file to disk
 * as the operation runs (an operation that cannot write fails), and sets none. */
export const localCopy: { of?: (dir: string) => LocalCopy } = {};
/** core/cloud-rpc.ts LocalCopy, as this level may not import it. */
type LocalCopy = {
  state: 'stored' | 'pending' | 'unsaved' | 'memory';
  since?: number;
  why?: string;
  files?: string[];
  elsewhere?: number;
  lost?: { name: string; room?: string; maybeOpen?: boolean }[];
};

/** What the person sees: whether auto sync is on, whether they are signed in, and this project's cloud save and last
 * sync; in the web version also what of it is only in the tab (local). */
export function syncStatus(dir: string) {
  const b = bindingOf(dir);
  const local = localCopy.of?.(dir);
  return {
    ...(local ? { local } : {}),
    auto: autoSync(),
    liveSync: liveSyncStatus(dir),
    signedIn: !!token(),
    project: b?.project ?? null,
    snapshot: b?.base ?? null,
    last: b?.sync ?? null,
    syncing: busy.has(path.resolve(dir)),
  };
}

/** Keeps the projects dirs() names in step while auto sync is on; stops when the returned function is called. */
export function keepSynced(dirs: () => string[]): () => void {
  const asked = new Map<string, number>();
  const tick = async () => {
    if (!autoSync() || !token()) return;
    for (const d of dirs()) {
      const ask = Date.now() - (asked.get(d) ?? 0) >= ASK;
      if (ask) asked.set(d, Date.now());
      await syncNow(d, { ask });
    }
  };
  const timer = setInterval(() => void tick(), LOOK);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}
