// The search index in the web version (#2437): ops/search-index.ts's IndexStore over SQLite's WebAssembly build, the
// same FTS5 trigram queries as the desktop's node:sqlite. Loaded as the Studio's search opens (ops/search-index.ts ready) or on the first search, never at start. Each scope's
// index is a database in the origin private file system through the opfs-sahpool VFS, which needs no cross-origin
// isolation, so after a reload the index is there and only what changed since is indexed again.
//
// That VFS holds its files open, so only one tab of the origin can use them at a time. A tab takes the lock LOCK
// (navigator.locks) before it opens them and keeps them for its searches and IDLE after the last; a tab that wants them
// says so on CHANNEL and asks for the lock, and the tab that has them closes its databases, lets the files go
// (pauseVfs) and gives the lock up as soon as its own search is done. A page the person leaves lets them go too
// (leave): Safari keeps it for the back button with its worker stopped, the lock still held and no message heard. A
// search that waits past WAIT (the other tab frozen in the middle of a search) reads an index of its own in memory, and
// so do the ones after it, without waiting, until the lock is free. Where the VFS cannot start (the engine in the page,
// or no OPFS, as in some private windows), the indexes are kept in memory for the visit, with the same queries.
//
// The index is only a cache: losing it costs time, never the answer. A scope's file that fails (storage full, a
// damaged file) is removed, that search and the scope's others this visit read an index in memory, and the next visit
// builds the file again. The pool keeps the indexes of the KEEP scopes used last, so those of projects deleted or not
// opened for long do not stay forever.
// formal/search-index checks the turns: no two tabs have the files at once, no tab writes from an index another tab
// has changed since, no page left keeps the files between searches, and a search ends unless its own tab is frozen.
import { INDEX_VERSION, type IndexDb, type IndexStore } from '../../ops/search-index.ts';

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
/** How many scopes' indexes the pool keeps (a project has two: its things and its inbox). */
const KEEP = 16;
/** The size of a page of a scope's file, in bytes, and of the pages kept in memory, in KB. Each page read is a call to
 * the browser's storage, and SQLite's own 4 KB pages and 2 MB of cache made thousands of them. */
const PAGE = 32768;
const CACHE = 65536;
/** When each scope's file was last opened, in a database of its own in the pool. */
const USED = '/used.sqlite3';

/** The start of every scope's file, and of those of this version: a file of another has other tables and pages. */
const INDEX = '/index-';
const CURRENT = `${INDEX}v${INDEX_VERSION}-`;

/** A scope's file in the pool: a hash of its name (a project's folder and what is searched in it). */
function fileOf(scope: string) {
  let h = 0x811c9dc5;
  for (let k = 0; k < scope.length; k++) h = Math.imul(h ^ scope.charCodeAt(k), 0x01000193);
  return `${CURRENT}${(h >>> 0).toString(16)}-${scope.length}.sqlite3`;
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

const failed = (what: string, e: unknown) => console.warn(`search index: ${what}; searching an index in memory`, e);

/** The store, and `leave`, called as the page is left. */
export function webIndexStore(): IndexStore & { leave(): void } {
  let lib: Promise<Sqlite3> | undefined;
  // the pool once installed (null: it could not start, and the indexes are in memory); undefined: not tried yet
  let pool: Pool | null | undefined;
  const dbs = new Map<string, ReturnType<typeof opened>>();
  // indexes in memory, for searches made while another tab kept the files, and for scopes whose file failed
  const spare = new Map<string, ReturnType<typeof opened>>();
  // the scopes whose file failed this visit
  const broken = new Set<string>();
  let used: ReturnType<typeof opened> | undefined;
  let idle: ReturnType<typeof setTimeout> | undefined;
  // the lock, while this tab holds it: calling it gives it up
  let letGo: (() => void) | null = null;
  let wanted = false;
  // while this tab asks for the lock: another tab may ask too, and says so before this one has it
  let asking = false;
  // a request for the lock that a search gave up on: it stays, and says when the lock is free
  let late = false;
  // ends the request for the lock, made or late
  let request: AbortController | undefined;
  // one turn at a time in this tab
  let queue: Promise<unknown> = Promise.resolve();
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null;
  if (channel)
    channel.onmessage = (e) => {
      if (e.data !== 'want' || !(letGo || asking)) return;
      wanted = true;
      // between searches: given up now; during one, as it ends
      queue = queue.then(() => wanted && release());
    };

  function release() {
    wanted = false;
    try {
      for (const db of [...dbs.values(), ...(used ? [used] : [])]) db.close();
      pool?.pauseVfs();
    } finally {
      dbs.clear();
      used = undefined;
      giveUp();
    }
  }

  function giveUp() {
    letGo?.();
    letGo = null;
  }

  /** Whether this tab has the files now: false when another tab kept them past WAIT. */
  async function take(sqlite3: Sqlite3): Promise<boolean> {
    if (letGo || pool === null || typeof navigator === 'undefined' || !navigator.locks) return true;
    if (late) return false;
    asking = true;
    channel?.postMessage('want');
    const { signal } = (request = new AbortController());
    const got = await new Promise<boolean>((done) => {
      const waited = setTimeout(() => {
        late = true;
        done(false);
      }, WAIT);
      navigator.locks
        .request(LOCK, { signal }, () => {
          clearTimeout(waited);
          // free at last, with no search waiting: the next one asks again and has it at once
          if (late) return void (late = false);
          return new Promise<void>((held) => {
            letGo = held;
            done(true);
          });
        })
        .catch(() => {
          clearTimeout(waited);
          late = false;
          done(false);
        });
    });
    asking = false;
    if (!got) return false;
    if (pool === undefined) {
      try {
        pool = await sqlite3.installOpfsSAHPoolVfs({ directory: DIRECTORY, preserveOnInitFailure: true });
      } catch {
        // no pool: the indexes are in memory, and other tabs need not wait for this one
        pool = null;
        giveUp();
      }
    } else
      try {
        await pool!.unpauseVfs();
      } catch (e) {
        failed('the files could not be opened again', e);
        giveUp();
        return false;
      }
    return true;
  }

  /** The scope's file, opened, with room in the pool for it and its journal. */
  async function open(p: Pool, scope: string) {
    const file = fileOf(scope);
    makeRoom(p, file);
    // this file and its journal, besides every file the pool holds now
    await p.reserveMinimumCapacity(Number(p.getFileCount()) + 2);
    const db = new p.OpfsSAHPoolDb(file);
    db.exec(`PRAGMA page_size = ${PAGE}; PRAGMA cache_size = -${CACHE};`);
    return opened(db);
  }

  /** Records that `file` is used now, and removes the files of other versions, and past KEEP those of the scopes used
   * longest ago (or never recorded). When the record itself fails it is removed and kept again from now on: a scope's
   * index never waits on it. */
  function makeRoom(p: Pool, file: string) {
    try {
      used ??= opened(new p.OpfsSAHPoolDb(USED));
      used.exec('CREATE TABLE IF NOT EXISTS used (file TEXT PRIMARY KEY, at INTEGER NOT NULL)');
      const at = new Map(used.all('SELECT file, at FROM used').map((r) => [r.file as string, r.at as number]));
      const open = new Set([...dbs.keys()].map(fileOf));
      const files = p.getFileNames().filter((f) => f.startsWith(INDEX) && f.endsWith('.sqlite3') && f !== file);
      const kept = files.filter((f) => f.startsWith(CURRENT));
      const old = kept.filter((f) => !open.has(f)).sort((a, b) => (at.get(a) ?? 0) - (at.get(b) ?? 0));
      const out = [...files.filter((f) => !f.startsWith(CURRENT)), ...old.slice(0, Math.max(0, kept.length + 1 - KEEP))];
      for (const f of out) {
        p.unlink(f);
        p.unlink(`${f}-journal`);
      }
      used.each(
        'DELETE FROM used WHERE file = ?',
        out.map((f) => [f]),
      );
      used.each('INSERT OR REPLACE INTO used (file, at) VALUES (?, ?)', [[file, Date.now()]]);
    } catch (e) {
      console.warn('search index: the record of when each index was used failed; it is kept again from now on', e);
      try {
        used?.close();
      } finally {
        used = undefined;
        p.unlink(USED);
        p.unlink(`${USED}-journal`);
      }
    }
  }

  /** The scope's file removed after it failed: its index is built again next visit. */
  function drop(scope: string) {
    broken.add(scope);
    const db = dbs.get(scope);
    dbs.delete(scope);
    try {
      db?.close();
    } finally {
      pool?.unlink(fileOf(scope));
      pool?.unlink(`${fileOf(scope)}-journal`);
    }
  }

  function inMemory(sqlite3: Sqlite3, scope: string) {
    let db = spare.get(scope);
    if (!db) spare.set(scope, (db = opened(new sqlite3.oo1.DB(':memory:'))));
    return db;
  }

  /** The scope's database for this search, and whether it is a file of the pool. */
  async function dbFor(scope: string): Promise<{ db: IndexDb; sqlite3: Sqlite3; file: boolean }> {
    // a failed load is not kept: the next search loads again
    const sqlite3 = await (lib ??= import('@sqlite.org/sqlite-wasm')
      .then((m) => m.default())
      .catch((e: unknown) => {
        lib = undefined;
        throw e;
      }));
    // another tab kept the files (frozen in the background, say): this search reads an index of this tab's own
    if (!(await take(sqlite3)) || broken.has(scope)) return { db: inMemory(sqlite3, scope), sqlite3, file: false };
    let db = dbs.get(scope);
    if (!db) {
      if (!pool) db = opened(new sqlite3.oo1.DB(':memory:'));
      else
        try {
          db = await open(pool, scope);
        } catch (e) {
          failed(`the file of ${scope} could not be opened`, e);
          drop(scope);
          return { db: inMemory(sqlite3, scope), sqlite3, file: false };
        }
      dbs.set(scope, db);
    }
    return { db, sqlite3, file: !!pool };
  }

  return {
    leave() {
      request?.abort();
      queue = queue.then(() => letGo && release());
    },
    turn<T>(scope: string, f: (db: IndexDb) => T): Promise<T> {
      const run = queue.then(async () => {
        const { db, sqlite3, file } = await dbFor(scope);
        try {
          return f(db);
        } catch (e) {
          // an index in memory that fails is a fault of the search itself, which an index in memory again would not mend
          if (!file) throw e;
          failed(`the file of ${scope} failed`, e);
          drop(scope);
          return f(inMemory(sqlite3, scope));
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
