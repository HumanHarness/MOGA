// The search index: an inverted index (SQLite FTS5, trigram tokens) over what search looks through, each name stored
// with its pinyin forms (search-text.ts), so a word finds its matches without reading every name, in any language,
// from the third character on (shorter words are looked up by LIKE over the same table). A name is indexed again only
// when its words change. Where the index lives is a store's (IndexStore): on the desktop node:sqlite in memory, per
// process; in the web version SQLite's WebAssembly build in browser storage, kept between visits and shared by the
// tabs, which take turns (web/src/search-db.ts; #2437). Both run the same queries: there is no second way to search.
import { normalize, pinyinForms } from './search-text.ts';

/** One thing to find: its key, and the words it can be found by. */
export type Doc = { key: string; fields: string[] };
/** Many docs that change together (a transcript's lines, a subtitle file's), with a stamp that changes when they do:
 * a source whose stamp is the one indexed is passed over without reading its docs, so 120,000 lines that did not
 * change cost nothing to a search; one whose stamp changed is indexed again whole. */
export type Source = { source: string; stamp: string; docs: () => Doc[] };
/** A source's doc a search found, with the words it was indexed by, as the index kept them: whoever asked shows it
 * without reading the source. */
export type Line = Doc & { source: string };

type Bind = string | number;
/** What the index asks of SQLite, the same of node:sqlite and of the WebAssembly build. */
export type IndexDb = {
  exec(sql: string): void;
  all(sql: string, ...bind: Bind[]): Record<string, unknown>[];
  /** One statement, run once for each row of values. */
  each(sql: string, rows: Bind[][]): void;
};
/** Where each scope's index lives: `turn` runs `f` with its database, open, and no other tab writing to it. */
export type IndexStore = { turn<T>(scope: string, f: (db: IndexDb) => T): Promise<T> };

/** Raised when what is indexed of a name changes (bodyOf, the pinyin forms, the tokens): an index kept from before
 * is built again. */
const VERSION = '3';

const SCHEMA = `
CREATE VIRTUAL TABLE IF NOT EXISTS doc USING fts5(body, tokenize = 'trigram');
CREATE VIRTUAL TABLE IF NOT EXISTS pair USING fts5(body, content = '', contentless_delete = 1, detail = 'none', tokenize = 'unicode61 remove_diacritics 0');
CREATE TABLE IF NOT EXISTS seen (key TEXT PRIMARY KEY, fields TEXT NOT NULL, row INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS line (row INTEGER PRIMARY KEY, key TEXT NOT NULL, fields TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS source (source TEXT PRIMARY KEY, stamp TEXT NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);`;

let store: IndexStore | undefined;
/** The web version's store, set as its engine starts; without one, node:sqlite in memory. */
export function useIndexStore(s: IndexStore) {
  store = s;
  scopes.clear();
}

type Sync = {
  DatabaseSync: new (path: string) => {
    exec(sql: string): void;
    prepare(sql: string): { run(...a: Bind[]): unknown; all(...a: Bind[]): unknown[]; setReadBigInts(on: boolean): void };
  };
};
// named through a variable: the web build leaves it alone (it brings its own store)
const SQLITE = 'node:sqlite';
// node:sqlite says it is experimental on loading; that line is not for the person reading a command's answer
async function loadSqlite(): Promise<Sync> {
  const p = globalThis.process;
  const emit = p?.emitWarning;
  if (emit) p.emitWarning = ((w: string | Error, ...rest: unknown[]) => !/SQLite/.test(String(w)) && emit.call(p, w, ...(rest as []))) as typeof emit;
  try {
    return (await import(/* @vite-ignore */ SQLITE)) as Sync;
  } finally {
    if (emit) p.emitWarning = emit;
  }
}

/** node:sqlite, one database in memory per scope, each statement prepared once. */
function memoryStore(): IndexStore {
  let lib: Promise<Sync> | undefined;
  const dbs = new Map<string, IndexDb>();
  return {
    async turn(scope, f) {
      let db = dbs.get(scope);
      if (!db) {
        const raw = new (await (lib ??= loadSqlite())).DatabaseSync(':memory:');
        const prepared = new Map<string, ReturnType<typeof raw.prepare>>();
        const st = (sql: string) => prepared.get(sql) ?? prepared.set(sql, raw.prepare(sql)).get(sql)!;
        // a write answers the last row id as a bigint: a delete from the contentless pair table leaves one past 2^53
        const writing = (sql: string) => {
          const w = st(sql);
          w.setReadBigInts(true);
          return w;
        };
        db = {
          exec: (sql) => raw.exec(sql),
          all: (sql, ...bind) => st(sql).all(...bind) as Record<string, unknown>[],
          each: (sql, rows) => {
            const w = writing(sql);
            for (const r of rows) w.run(...r);
          },
        };
        dbs.set(scope, db);
      }
      return f(db);
    },
  };
}

/** A word of one or two letters or digits: the trigram index cannot find it, so `pair` holds each two side by side. */
const SHORT = /^[\p{L}\p{N}]{1,2}$/u;
/** The pairs of letters and digits side by side in a body, each a token of `pair`, and the last of each run alone: a
 * two-letter word is a token, a one-letter one the start of one ("镜" finds 镜头 and a 镜 at the end). Without
 * them a short word read every body in the index (45 ms at 120,000 lines in the WebAssembly build). */
const pairsOf = (body: string) =>
  (body.match(/[\p{L}\p{N}]+/gu) ?? [])
    .map((run) => {
      const cs = [...run];
      return [...cs.slice(1).map((c, k) => cs[k]! + c), cs.at(-1)!].join(' ');
    })
    .join(' ');

const bodyOf = (fields: string[]) => {
  const words = fields.filter(Boolean);
  return [...words, ...words.flatMap(pinyinForms)].map(normalize).join('\n');
};
// what a doc's words were when it was indexed, as one text in the database: control characters no name holds part
// them, and the rows read back in one text (SQLite's C strings would cut a NUL)
const FIELD = '\x1f';
const PART = '\x1e';
const RECORD = '\x1d';

/** What this engine knows of a scope's index: each key's words as indexed, its row and the pass that last saw it, and
 * the key of each such row (what a match is read back as); each source's stamp and its rows, from `first` to `last`;
 * the lines of sources found so far, by row, read from the index as a search finds them; and the stamp the index had
 * then. Another tab that changed the index since leaves another stamp, and what is known is read again. */
type Seen = { fields: string[]; row: number; pass: number };
type Rows = { stamp: string; first: number; last: number };
type Scope = {
  seen: Map<string, Seen>;
  sources: Map<string, Rows>;
  keyAt: Map<number, string>;
  lines: Map<number, Line>;
  next: number;
  stamp: string;
  pass: number;
};
const scopes = new Map<string, Scope>();

const stampOf = (db: IndexDb) => (db.all("SELECT v FROM meta WHERE k = 'stamp'")[0]?.v as string | undefined) ?? '';
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, k) => x === b[k]);
const text = (db: IndexDb, sql: string) => (db.all(sql)[0]?.t as string | null) ?? '';

/** Every key's words and row as the database has them, read as one text (a row at a time costs more than the rest of a
 * search in the WebAssembly build), and every source's stamp and rows. Not the lines of the sources: reading 120,000
 * of them back took 0.9 s of the first search after a reload, which then needed the few it found. */
function readSeen(db: IndexDb): Omit<Scope, 'stamp'> {
  const s = { seen: new Map<string, Seen>(), sources: new Map<string, Rows>(), keyAt: new Map<number, string>(), lines: new Map(), next: 1, pass: 0 };
  const seen = text(db, `SELECT group_concat(key || '${PART}' || fields || '${PART}' || row, '${RECORD}') AS t FROM seen`);
  for (const r of seen ? seen.split(RECORD) : []) {
    const [key, fields, at] = r.split(PART) as [string, string, string];
    const row = Number(at);
    s.seen.set(key, { fields: fields.split(FIELD), row, pass: 0 });
    s.keyAt.set(row, key);
    s.next = Math.max(s.next, row + 1);
  }
  for (const r of db.all('SELECT source, stamp, first, last FROM source') as (Rows & { source: string })[]) {
    s.sources.set(r.source, { stamp: r.stamp, first: r.first, last: r.last });
    s.next = Math.max(s.next, r.last + 1);
  }
  return s;
}

/** Docs of one key found as one, by the words of all of them. */
function byKey(docs: Doc[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const d of docs) {
    const had = out.get(d.key);
    out.set(d.key, had ? [...had, ...d.fields] : d.fields);
  }
  return out;
}

/** The databases whose tables are there: looked at once for each the store hands over (it may hand over another for a
 * scope, or one another tab has had since: web/src/search-db.ts), not on every search. */
const made = new WeakSet<IndexDb>();

/** What is known of the scope's index as it is now: made if there is none, and read again when it is another's. */
function known(scope: string, db: IndexDb): Scope {
  let s = scopes.get(scope);
  if (!made.has(db)) {
    db.exec(SCHEMA);
    const version = db.all("SELECT v FROM meta WHERE k = 'version'")[0]?.v;
    if (version !== VERSION)
      written(db, () =>
        db.exec(
          `DELETE FROM doc; DELETE FROM pair; DELETE FROM seen; DELETE FROM line; DELETE FROM source; DELETE FROM meta; INSERT INTO meta (k, v) VALUES ('version', '${VERSION}');`,
        ),
      );
    made.add(db);
  }
  const stamp = stampOf(db);
  if (!s || s.stamp !== stamp) scopes.set(scope, (s = { ...readSeen(db), stamp }));
  return s;
}

/** The scope's index brought up to `docs` and `sources`, inside one turn: only a doc whose words changed is worked out
 * again (120,000 transcript lines took 4.3 s to build whole), and one that did not costs a lookup and a comparison; a
 * source whose stamp did not change costs nothing. Without `sources` the sources indexed stay as they are. */
function update(scope: string, db: IndexDb, docs: Doc[], sources?: Source[]) {
  const s = known(scope, db);
  const pass = ++s.pass;
  let kept = 0;
  let twice: Set<string> | undefined;
  const changed = new Map<string, string[]>();
  for (const d of docs) {
    const e = s.seen.get(d.key);
    if (e?.pass === pass || (!e && changed.has(d.key))) (twice ??= new Set()).add(d.key);
    else if (e) {
      e.pass = pass;
      kept++;
      if (!same(e.fields, d.fields)) changed.set(d.key, d.fields);
    } else changed.set(d.key, d.fields);
  }
  // two docs of one key are found as one, by the words of both
  if (twice) {
    const both = byKey(docs.filter((d) => twice.has(d.key)));
    for (const [key, fields] of both) {
      const e = s.seen.get(key);
      if (e && same(e.fields, fields)) changed.delete(key);
      else changed.set(key, fields);
    }
  }
  const gone: Bind[][] = [];
  const goneKeys: Bind[][] = [];
  if (kept < s.seen.size)
    for (const [key, e] of s.seen)
      if (e.pass !== pass) {
        gone.push([e.row]);
        goneKeys.push([key]);
        s.seen.delete(key);
        s.keyAt.delete(e.row);
      }
  // a source gone, or whose stamp changed: its rows go, and the second is indexed again whole
  const goneSources: Bind[][] = [];
  const goneRows: Bind[][] = [];
  const fresh: { source: string; stamp: string; docs: Map<string, string[]> }[] = [];
  if (sources) {
    const now = new Map(sources.map((x) => [x.source, x]));
    for (const [source, had] of s.sources)
      if (now.get(source)?.stamp !== had.stamp) {
        for (let row = had.first; row <= had.last; row++) s.lines.delete(row);
        goneRows.push([had.first, had.last]);
        goneSources.push([source]);
        s.sources.delete(source);
      }
    for (const x of now.values()) if (!s.sources.has(x.source)) fresh.push({ source: x.source, stamp: x.stamp, docs: byKey(x.docs()) });
  }
  if (!gone.length && !changed.size && !goneSources.length && !fresh.length) return;
  const put: Bind[][] = [];
  const pairs: Bind[][] = [];
  const add = (fields: string[]) => {
    const row = s.next++;
    const body = bodyOf(fields);
    put.push([row, body]);
    pairs.push([row, pairsOf(body)]);
    return row;
  };
  const words: Bind[][] = [];
  for (const [key, fields] of changed) {
    const had = s.seen.get(key);
    if (had) {
      gone.push([had.row]);
      s.keyAt.delete(had.row);
    }
    const row = add(fields);
    s.keyAt.set(row, key);
    s.seen.set(key, { fields, row, pass });
    words.push([key, fields.join(FIELD), row]);
  }
  const lines: Bind[][] = [];
  const owned: Bind[][] = [];
  for (const x of fresh) {
    // its rows are one run; one with nothing in it (a silent recording's transcript) has an empty run
    const first = s.next;
    for (const [key, fields] of x.docs) lines.push([add(fields), key, fields.join(FIELD)]);
    const last = s.next - 1;
    owned.push([x.source, x.stamp, first, last]);
    s.sources.set(x.source, { stamp: x.stamp, first, last });
  }
  s.stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  written(db, () => {
    db.each('DELETE FROM doc WHERE rowid = ?', gone);
    db.each('DELETE FROM pair WHERE rowid = ?', gone);
    db.each('DELETE FROM seen WHERE key = ?', goneKeys);
    for (const [table, row] of [
      ['doc', 'rowid'],
      ['pair', 'rowid'],
      ['line', 'row'],
    ])
      db.each(`DELETE FROM ${table} WHERE ${row} BETWEEN ? AND ?`, goneRows);
    db.each('DELETE FROM source WHERE source = ?', goneSources);
    db.each('INSERT INTO doc (rowid, body) VALUES (?, ?)', put);
    db.each('INSERT INTO pair (rowid, body) VALUES (?, ?)', pairs);
    db.each('INSERT OR REPLACE INTO seen (key, fields, row) VALUES (?, ?, ?)', words);
    db.each('INSERT INTO line (row, key, fields) VALUES (?, ?, ?)', lines);
    db.each('INSERT INTO source (source, stamp, first, last) VALUES (?, ?, ?, ?)', owned);
    db.each('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)', [['stamp', s.stamp]]);
  });
}

/** `write` as one transaction. When it fails (storage full, a damaged file) the transaction is rolled back, so the
 * database takes the next one; what this engine knows of the scope, already ahead of the database, carries the new
 * stamp the rollback undid, so the next turn reads it again. The error goes on to the store, which answers from an
 * index of its own (web/src/search-db.ts). */
function written(db: IndexDb, write: () => void) {
  db.exec('BEGIN');
  try {
    write();
    db.exec('COMMIT');
  } catch (e) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // SQLite may have rolled back already (it does on SQLITE_FULL and some I/O errors): no transaction is left open
    }
    throw e;
  }
}

/** The rows whose words hold `w`: from three characters by the trigram index, one or two letters or digits by the
 * pairs, anything else by LIKE over every body. Read back as one text of rows: a word in a tenth of 120,000 lines is
 * 12,000 rows, and reading them a row at a time cost half a search in the WebAssembly build. */
function find(db: IndexDb, w: string): number[] {
  const rows = (from: string) => `SELECT group_concat(rowid) AS t FROM ${from}`;
  const quoted = `"${w.replaceAll('"', '""')}"`;
  const t = (
    [...w].length >= 3
      ? db.all(`${rows('doc')} WHERE doc MATCH ?`, quoted)
      : SHORT.test(w)
        ? db.all(`${rows('pair')} WHERE pair MATCH ?`, [...w].length === 2 ? quoted : quoted + '*')
        : db.all(`${rows('doc')} WHERE body LIKE ? ESCAPE '\\'`, `%${w.replace(/[\\%_]/g, (c) => '\\' + c)}%`)
  )[0]?.t as string | null;
  return t ? t.split(',').map(Number) : [];
}

/** The rows any of a word's alternatives finds. */
const anyOf = (db: IndexDb, alts: string[]) => new Set(alts.flatMap((w) => find(db, w)));

/** The keys of rows, in their order. A source's line is read from the index the first time a search finds it, and put
 * in `lines` when asked for. */
function keysOf(db: IndexDb, s: Scope, rows: number[], lines?: Map<string, Line>): string[] {
  const unread = rows.filter((r) => !s.keyAt.has(r) && !s.lines.has(r));
  if (unread.length) {
    const runs = [...s.sources].filter(([, x]) => x.last >= x.first).sort(([, a], [, b]) => a.first - b.first);
    const sql = `SELECT group_concat(row || '${PART}' || key || '${PART}' || fields, '${RECORD}') AS t FROM line WHERE row IN (SELECT value FROM json_each(?))`;
    let k = 0;
    const read = (db.all(sql, JSON.stringify(unread.sort((a, b) => a - b)))[0]?.t as string | null)?.split(RECORD) ?? [];
    for (const [row, key, fields] of read.map((r) => r.split(PART) as [string, string, string]).sort((a, b) => Number(a[0]) - Number(b[0]))) {
      while (runs[k]![1].last < Number(row)) k++;
      s.lines.set(Number(row), { source: runs[k]![0], key, fields: fields.split(FIELD) });
    }
  }
  return rows.map((r) => {
    const line = s.lines.get(r);
    if (line) lines?.set(line.key, line);
    return line?.key ?? s.keyAt.get(r)!;
  });
}

const turn = <T>(scope: string, f: (db: IndexDb) => T) => (store ??= memoryStore()).turn(scope, f);

/** The scope's index opened and what it holds known, ahead of a search: in the web version SQLite is loaded and the
 * scope's file opened (0.15 s after a reload). Nothing is indexed. */
export const ready = (scope: string) => turn(scope, (db) => void known(scope, db));

/** The keys of the docs that hold every word (as written or by pinyin), a word being any of its alternatives (the word
 * and the words that ask for the same thing); all of them for no words. The ones found in `sources` are put in `lines`,
 * by key. */
export async function matching(scope: string, docs: Doc[], words: string[][], sources?: Source[], lines?: Map<string, Line>): Promise<Set<string>> {
  const ws = words.map((alts) => alts.map(normalize).filter(Boolean)).filter((alts) => alts.length);
  if (!ws.length) {
    const said = (sources ?? []).flatMap((x) => [...byKey(x.docs())].map(([key, fields]) => ({ source: x.source, key, fields })));
    for (const l of said) lines?.set(l.key, l);
    return new Set([...docs, ...said].map((d) => d.key));
  }
  return turn(scope, (db) => {
    update(scope, db, docs, sources);
    let out: Set<number> | undefined;
    for (const alts of ws) {
      const rows = anyOf(db, alts);
      out = out ? new Set([...out].filter((r) => rows.has(r))) : rows;
      if (!out.size) break;
    }
    return new Set(keysOf(db, scopes.get(scope)!, [...(out ?? [])], lines));
  });
}

/** How much of the words each doc holds, when not all of them whole: each word is read as its pieces (a run of Chinese
 * as the words in it), each piece as any of its alternatives; a doc's share is the mean, over the words, of the share
 * of their pieces it holds. Only docs holding at least `least` of it; `lines` as in matching. */
export async function partly(
  scope: string,
  docs: Doc[],
  words: string[][][],
  least = 0.5,
  sources?: Source[],
  lines?: Map<string, Line>,
): Promise<Map<string, number>> {
  const ws = words.map((ps) => ps.map((alts) => alts.map(normalize).filter(Boolean))).filter((ps) => ps.length);
  if (!ws.length) return new Map();
  return turn(scope, (db) => {
    update(scope, db, docs, sources);
    const shares = new Map<number, number>();
    for (const ps of ws) for (const alts of ps) for (const row of anyOf(db, alts)) shares.set(row, (shares.get(row) ?? 0) + 1 / ps.length / ws.length);
    const held = [...shares].filter(([, share]) => share >= least - 1e-9);
    const keys = keysOf(
      db,
      scopes.get(scope)!,
      held.map(([row]) => row),
      lines,
    );
    return new Map(keys.map((key, k) => [key, held[k]![1]]));
  });
}
