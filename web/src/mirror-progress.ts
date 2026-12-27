import type { Changes, Mirror } from './acknowledge.ts';
import type { Local } from './local-copy.ts';
import type { mirrorQueue } from './mirror-queue.ts';

/** How many mirrors in a row may fail to write one file before it is left as it is in OPFS. */
export const TRIES = 3;

export function trackMirror(
  ROOT: string,
  local: Local,
  written: Set<(p: string) => void>,
  touched: Set<string>,
  owner: (path: string) => string,
  queue: ReturnType<typeof mirrorQueue>,
  inspect: () => boolean,
  /** Whether a change of the folder `dir`, not stored yet, may be one of the file `abs` in it too. */
  reaches: (dir: string, abs: string) => boolean,
) {
  const revisions = new Map<string, { latest: number; through: number }>();
  let revision = 0;
  let capturing: Changes | undefined;
  let taking = false;
  const mirror: Mirror = {
    capture(changes) {
      const previous = capturing;
      capturing = changes;
      const note = (p: string) => {
        if (capturing !== changes || taking || local.memory || !p.startsWith(ROOT + '/')) return;
        const progress = revisions.get(p) ?? { latest: 0, through: 0 };
        progress.latest = ++revision;
        revisions.set(p, progress);
        changes.set(p, { revision, progress });
      };
      written.add(note);
      return () => {
        capturing = previous;
        written.delete(note);
      };
    },
    async confirm(changes, signal) {
      if (local.memory) return false;
      // Join the pass scheduled by changed(), then allow one follow-up for
      // a transient failure or an edit superseded during close.
      for (let attempt = 0; attempt < 2; attempt++) {
        const projects = new Set<string>();
        for (const [p, v] of changes) if (v.progress.through < v.revision) projects.add(owner(p));
        if (!projects.size || signal.aborted) break;
        await Promise.all([...projects].map((project) => queue.enqueue(project, signal)));
      }
      return [...changes.values()].every((v) => v.progress.through >= v.revision);
    },
  };

  /** Puts files storage has already into memory: no write of the edit going on here, which would wait for a mirror that
   * has nothing to store (#3080, formal/opfs/TabReceipt.tla). */
  function taken(run: () => void) {
    const was = taking;
    taking = true;
    try {
      run();
    } finally {
      taking = was;
    }
  }

  async function flush(wait = true): Promise<void> {
    if (local.memory) {
      touched.clear();
      revisions.clear();
      local.writing(false);
      return;
    }
    const projects = new Set([...touched].filter((p) => p.startsWith(ROOT + '/')).map(owner));
    if (wait) for (const project of queue.active.keys()) projects.add(project);
    if (!projects.size && inspect()) projects.add('');
    await Promise.all([...projects].map((project) => queue.enqueue(project, wait ? undefined : false)));
  }
  /** Each file whose last write failed, with the failures in a row. */
  const failures = new Map<string, number>();
  const parked = new Set<string>();

  function pendingChange(abs: string) {
    // Recursive removal, copy and rename only mark the directory.
    for (let p = abs; p.length > ROOT.length; p = p.slice(0, p.lastIndexOf('/'))) {
      if ((touched.has(p) || parked.has(p)) && (p === abs || reaches(p, abs))) return true;
    }
    return false;
  }

  function failed(p: string, err: unknown) {
    const n = (failures.get(p) ?? 0) + 1;
    // only in this tab now (the Studio's 未保存到本机): at once for a full storage; another error once it is parked, as a
    // handle another tab held for a moment is not worth saying
    if ((err as Error)?.name === 'QuotaExceededError' || n >= TRIES) local.refuse(p, err);
    if (n >= TRIES) {
      failures.delete(p);
      parked.add(p);
      console.warn(`[moga] could not save ${p.slice(ROOT.length + 1)} to browser storage; retrying on resume or change`, err);
      return;
    }
    failures.set(p, n);
    touched.add(p);
    if (n === 1) console.warn(`[moga] could not save ${p.slice(ROOT.length + 1)} to browser storage; trying again`, err);
  }

  function complete(completed: Set<string>, version: number) {
    for (const p of completed) {
      const progress = revisions.get(p);
      if (!progress || progress.latest > version || pendingChange(p) || local.refusedIn(p)) continue;
      if ([...touched].some((f) => f.startsWith(p + '/'))) continue;
      progress.through = progress.latest;
      revisions.delete(p);
    }
  }
  function removed(p: string, completed: Set<string>) {
    // A lock and its owner can disappear in the same pass. Advance their receipts together under complete’s version check.
    for (const f of revisions.keys()) if (f.startsWith(p + '/')) completed.add(f);
  }
  return { mirror, flush, taken, failed, failures, parked, pendingChange, complete, removed, version: () => revision };
}
