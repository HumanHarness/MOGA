// The search index in the web version (#2437): ops/search-index.ts's IndexStore over SQLite's WebAssembly build, the
// same FTS5 trigram queries as the desktop's node:sqlite. Loaded on the first search, never at start. Each scope's
// index is a database in the origin private file system through the opfs-sahpool VFS, which needs no cross-origin
// isolation, so after a reload the index is there and only what changed since is indexed again.
//
// That VFS holds its files open, so only one tab of the origin can use them at a time. A tab takes the lock LOCK
// (navigator.locks) before it opens them and keeps them for its searches and IDLE after the last; a tab that wants them
// says so on CHANNEL and asks for the lock, and the tab that has them closes its databases, lets the files go
// (pauseVfs) and gives the lock up as soon as its own search is done. A search that waits past WAIT (the other tab
// frozen in the background) reads an index of its own in memory. Where the VFS cannot start (the engine in the page,
// or no OPFS, as in some private windows), the indexes are kept in memory for the visit, with the same queries.
// formal/search-index checks the turns: no two tabs have the files at once, no tab writes from an index another tab
// has changed since, and a search ends unless its own tab is frozen.
import type { IndexDb, IndexStore } from '../../ops/search-index.ts';

type Sqlite3 = Awaited<ReturnType<(typeof import('@sqlite.org/sqlite-wasm'))['default']>>;
type Pool = Awaited<ReturnType<Sqlite3['installOpfsSAHPoolVfs']>>;
type Db = InstanceType<Sqlite3['oo1']['DB']>;
type Stmt = ReturnType<Db['prepare']>;
type Bind = string | number;

const LOCK = 'moga-search-index';
const CHANNEL = 'moga-search-index';
/** The VFS's folder in OPFS: its own, apart from the projects' mirror (store.ts). */
const DIRECTORY = '.moga-search';
/** A tab lets the files go this long after its last search, so a tab the browser has since frozen does not keep them. */
const IDLE = 3000;
/** How long a search waits for another tab to let the files go before it searches an index in memory instead. */
const WAIT = 4000;

/** A scope's file in the pool: a hash of its name (a project's folder and what is searched in it). */
function fileOf(scope: string) {
  let h = 0x811c9dc5;
  for (let k = 0; k < scope.length; k++) h = Math.imul(h ^ scope.charCodeAt(k), 0x01000193);
  return `/index-${(h >>> 0).toString(16)}-${scope.length}.sqlite3`;
}

/** One database open, with its statements prepared once and finalised as it closes. */
function opened(db: Db): IndexDb & { close(): void } {
  const prepared = new Map<string, Stmt>();
  const st = (sql: string) => prepared.get(sql) ?? prepared.set(sql, db.prepare(sql)).get(sql)!;
  return {
    exec: (sql) => void db.exec(sql),
    all: (sql, ...bind: Bind[]) => {
      const s = st(sql);
      if (bind.length) s.bind(bind);
      const rows: Record<string, unknown>[] = [];
      try {
        while (s.step()) rows.push(s.get({}));
      } finally {
        s.reset(true);
      }
      return rows;
    },
    each: (sql, rows) => {
      const s = st(sql);
      for (const r of rows) s.bind(r).stepReset();
      s.clearBindings();
    },
    close: () => {
      for (const s of prepared.values()) s.finalize();
      prepared.clear();
      db.close();
    },
  };
}

export function webIndexStore(): IndexStore {
  let lib: Promise<Sqlite3> | undefined;
  // the pool once installed (null: it could not start, and the indexes are in memory); undefined: not tried yet
  let pool: Pool | null | undefined;
  const dbs = new Map<string, ReturnType<typeof opened>>();
  // indexes in memory, for searches made while another tab kept the files
  const spare = new Map<string, ReturnType<typeof opened>>();
  let idle: ReturnType<typeof setTimeout> | undefined;
  // the lock, while this tab holds it: calling it gives it up
  let letGo: (() => void) | null = null;
  let wanted = false;
  // one turn at a time in this tab
  let queue: Promise<unknown> = Promise.resolve();
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null;
  if (channel)
    channel.onmessage = (e) => {
      if (e.data !== 'want' || !letGo) return;
      wanted = true;
      // between searches: given up now; during one, as it ends
      queue = queue.then(() => wanted && release());
    };

  function release() {
    wanted = false;
    for (const db of dbs.values()) db.close();
    dbs.clear();
    pool?.pauseVfs();
    giveUp();
  }

  function giveUp() {
    letGo?.();
    letGo = null;
  }

  /** Whether this tab has the files now: false when another tab kept them past WAIT. */
  async function take(sqlite3: Sqlite3): Promise<boolean> {
    if (letGo || pool === null || typeof navigator === 'undefined' || !navigator.locks) return true;
    channel?.postMessage('want');
    const got = await new Promise<boolean>((done) => {
      void navigator.locks
        .request(
          LOCK,
          { signal: AbortSignal.timeout(WAIT) },
          () =>
            new Promise<void>((held) => {
              letGo = held;
              done(true);
            }),
        )
        .catch(() => done(false));
    });
    if (!got) return false;
    if (pool === undefined) {
      try {
        pool = await sqlite3.installOpfsSAHPoolVfs({ directory: DIRECTORY, preserveOnInitFailure: true });
      } catch {
        // no pool: the indexes are in memory, and other tabs need not wait for this one
        pool = null;
        giveUp();
      }
    } else await pool!.unpauseVfs();
    return true;
  }

  async function dbFor(scope: string) {
    const sqlite3 = await (lib ??= import('@sqlite.org/sqlite-wasm').then((m) => m.default()));
    if (!(await take(sqlite3))) {
      // another tab kept the files (frozen in the background, say): this search reads an index of this tab's own
      let db = spare.get(scope);
      if (!db) spare.set(scope, (db = opened(new sqlite3.oo1.DB(':memory:'))));
      return db;
    }
    let db = dbs.get(scope);
    if (!db) {
      if (pool) {
        // each database and its journal take a file of the pool
        await pool.reserveMinimumCapacity(2 * (dbs.size + 1) + 2);
        db = opened(new pool.OpfsSAHPoolDb(fileOf(scope)));
      } else db = opened(new sqlite3.oo1.DB(':memory:'));
      dbs.set(scope, db);
    }
    return db;
  }

  return {
    turn<T>(scope: string, f: (db: IndexDb) => T): Promise<T> {
      const run = queue.then(async () => {
        const db = await dbFor(scope);
        try {
          return f(db);
        } finally {
          if (wanted) release();
          else if (letGo) {
            clearTimeout(idle);
            idle = setTimeout(() => (queue = queue.then(() => letGo && release())), IDLE);
          }
        }
      });
      queue = run.catch(() => undefined);
      return run;
    },
  };
}
