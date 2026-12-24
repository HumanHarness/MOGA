// The search index: an inverted index (SQLite FTS5, trigram tokens) over what search looks through, each name stored
// with its pinyin forms (search-text.ts), so a word finds its matches without reading every name, in any language,
// from the third character on (shorter words are looked up by LIKE over the same table). It lives in memory per
// project, and a name is indexed again only when its words change. Where SQLite is not there (the web version in a tab),
// the same answer comes from going through every name.
import { normalize, pinyinForms } from './search-text.ts';

/** One thing to find: its key, and the words it can be found by. */
export type Doc = { key: string; fields: string[] };

type Db = {
  exec(sql: string): void;
  prepare(sql: string): { run(...a: unknown[]): unknown; all(...a: unknown[]): unknown[] };
  close(): void;
};
type Sqlite = { DatabaseSync: new (path: string) => Db };

let sqlite: Promise<Sqlite | null> | undefined;
// named through a variable: the web build leaves it alone, and the tab, which has no SQLite, goes through every name
const SQLITE = 'node:sqlite';
// node:sqlite says it is experimental on loading; that line is not for the person reading a command's answer
async function loadSqlite(): Promise<Sqlite | null> {
  const p = globalThis.process;
  const emit = p?.emitWarning;
  if (emit) p.emitWarning = ((w: string | Error, ...rest: unknown[]) => !/SQLite/.test(String(w)) && emit.call(p, w, ...(rest as []))) as typeof emit;
  try {
    return (await import(/* @vite-ignore */ SQLITE)) as Sqlite;
  } catch {
    return null;
  } finally {
    if (emit) p.emitWarning = emit;
  }
}
const load = () => (sqlite ??= loadSqlite());

const bodyOf = (d: Doc) => {
  const words = d.fields.filter(Boolean);
  return [...words, ...words.flatMap(pinyinForms)].map(normalize).join('\n');
};

/** One scope's index: each doc's words as last seen (to tell what changed), its body (the words, their pinyin forms,
 * normalised) and, with SQLite, its row. A search brings it up to the docs it is given and works out the body of a doc
 * whose words changed only: never all of them again because one changed (120,000 transcript lines took 4.3 s to build
 * again, and the web's scan worked out every line's pinyin on each search). */
type Scope = { rows: Map<string, { fields: string[]; body: string; row: number }>; next: number; db: Db | null };

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, k) => x === b[k]);
const scopes = new Map<string, Scope>();

async function indexFor(scope: string, docs: Doc[]): Promise<Scope> {
  const lib = await load();
  let s = scopes.get(scope);
  if (!s) {
    let db: Db | null = null;
    if (lib) {
      db = new lib.DatabaseSync(':memory:');
      db.exec(`CREATE VIRTUAL TABLE doc USING fts5(key UNINDEXED, body, tokenize = 'trigram')`);
    }
    scopes.set(scope, (s = { rows: new Map(), next: 1, db }));
  }
  // two docs of one key are found as one, by the words of both
  const now = new Map<string, string[]>();
  for (const d of docs) now.set(d.key, now.has(d.key) ? [...now.get(d.key)!, ...d.fields] : d.fields);
  const gone: number[] = [];
  const put: [number, string, string][] = [];
  for (const [key, fields] of now) {
    const had = s.rows.get(key);
    if (had && same(had.fields, fields)) continue;
    if (had) gone.push(had.row);
    const row = s.next++;
    const body = bodyOf({ key, fields });
    s.rows.set(key, { fields, body, row });
    put.push([row, key, body]);
  }
  for (const [key, r] of s.rows)
    if (!now.has(key)) {
      gone.push(r.row);
      s.rows.delete(key);
    }
  if (s.db && (gone.length || put.length)) {
    const del = s.db.prepare('DELETE FROM doc WHERE rowid = ?');
    const ins = s.db.prepare('INSERT INTO doc (rowid, key, body) VALUES (?, ?, ?)');
    s.db.exec('BEGIN');
    for (const row of gone) del.run(row);
    for (const [row, key, body] of put) ins.run(row, key, body);
    s.db.exec('COMMIT');
  }
  return s;
}

/** The keys of the docs that hold every word (as written or by pinyin), a word being any of its alternatives (the word
 * and the words that ask for the same thing); all of them for no words. */
export async function matching(scope: string, docs: Doc[], words: string[][]): Promise<Set<string>> {
  const ws = words.map((alts) => alts.map(normalize).filter(Boolean)).filter((alts) => alts.length);
  if (!ws.length) return new Set(docs.map((d) => d.key));
  const { db, rows } = await indexFor(scope, docs);
  if (!db) return new Set([...rows].filter(([, r]) => ws.every((alts) => alts.some((w) => r.body.includes(w)))).map(([k]) => k));
  // each word: the keys any of its alternatives finds; three characters or more by the trigram index, fewer by LIKE
  let out: Set<string> | undefined;
  for (const alts of ws) {
    const keys = new Set<string>();
    for (const w of alts) {
      const rows = (
        [...w].length >= 3
          ? db.prepare('SELECT key FROM doc WHERE doc MATCH ?').all(`"${w.replaceAll('"', '""')}"`)
          : db.prepare("SELECT key FROM doc WHERE body LIKE ? ESCAPE '\\'").all(`%${w.replace(/[\\%_]/g, (c) => '\\' + c)}%`)
      ) as { key: string }[];
      for (const r of rows) if (!out || out.has(r.key)) keys.add(r.key);
    }
    out = keys;
    if (!out.size) break;
  }
  return out ?? new Set();
}

/** How much of the words each doc holds, when not all of them whole: each word is read as its pieces (a run of Chinese
 * as the words in it), each piece as any of its alternatives; a doc's share is the mean, over the words, of the share
 * of their pieces it holds. Only docs holding at least `least` of it. */
export async function partly(scope: string, docs: Doc[], words: string[][][], least = 0.5): Promise<Map<string, number>> {
  const ws = words.filter((ps) => ps.length);
  const out = new Map<string, number>();
  if (!ws.length) return out;
  const { rows } = await indexFor(scope, docs);
  for (const [key, { body }] of rows) {
    let share = 0;
    for (const ps of ws) share += ps.filter((alts) => alts.some((w) => body.includes(w))).length / ps.length;
    share /= ws.length;
    if (share >= least) out.set(key, share);
  }
  return out;
}
