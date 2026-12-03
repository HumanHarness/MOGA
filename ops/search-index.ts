// The search index: an inverted index (SQLite FTS5, trigram tokens) over what search looks through, each name stored
// with its pinyin forms (search-text.ts), so a word finds its matches without reading every name, in any language,
// from the third character on (shorter words are looked up by LIKE over the same table). It lives in memory per
// project and is built again only when what it holds changes. Where SQLite is not there (the web version in a tab),
// the same answer comes from going through every name.
import { createHash } from 'node:crypto';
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

const built = new Map<string, { sig: string; db: Db }>();

async function indexFor(scope: string, docs: Doc[]): Promise<Db | null> {
  const lib = await load();
  if (!lib) return null;
  const sig = createHash('sha1').update(JSON.stringify(docs)).digest('hex');
  const have = built.get(scope);
  if (have?.sig === sig) return have.db;
  have?.db.close();
  const db = new lib.DatabaseSync(':memory:');
  db.exec(`CREATE VIRTUAL TABLE doc USING fts5(key UNINDEXED, body, tokenize = 'trigram')`);
  const put = db.prepare('INSERT INTO doc (key, body) VALUES (?, ?)');
  db.exec('BEGIN');
  for (const d of docs) put.run(d.key, bodyOf(d));
  db.exec('COMMIT');
  built.set(scope, { sig, db });
  return db;
}

/** The keys of the docs that hold every word (as written or by pinyin), a word being any of its alternatives (the word
 * and the words that ask for the same thing); all of them for no words. */
export async function matching(scope: string, docs: Doc[], words: string[][]): Promise<Set<string>> {
  const ws = words.map((alts) => alts.map(normalize).filter(Boolean)).filter((alts) => alts.length);
  if (!ws.length) return new Set(docs.map((d) => d.key));
  const db = await indexFor(scope, docs);
  if (!db) {
    const bodies = docs.map((d) => [d.key, bodyOf(d)] as const);
    return new Set(bodies.filter(([, b]) => ws.every((alts) => alts.some((w) => b.includes(w)))).map(([k]) => k));
  }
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

const texts = new Map<string, { sig: string; all: (readonly [string, string])[] }>();
/** How much of the words each doc holds, when not all of them whole: each word is read as its pieces (a run of Chinese
 * as the words in it), each piece as any of its alternatives; a doc's share is the mean, over the words, of the share
 * of their pieces it holds. Only docs holding at least `least` of it. */
export function partly(scope: string, docs: Doc[], words: string[][][], least = 0.5): Map<string, number> {
  const ws = words.filter((ps) => ps.length);
  const out = new Map<string, number>();
  if (!ws.length) return out;
  const sig = createHash('sha1').update(JSON.stringify(docs)).digest('hex');
  let have = texts.get(scope);
  if (have?.sig !== sig) texts.set(scope, (have = { sig, all: docs.map((d) => [d.key, bodyOf(d)] as const) }));
  for (const [key, body] of have.all) {
    let share = 0;
    for (const ps of ws) share += ps.filter((alts) => alts.some((w) => body.includes(w))).length / ps.length;
    share /= ws.length;
    if (share >= least) out.set(key, share);
  }
  return out;
}
