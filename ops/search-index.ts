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

/** The keys of the docs that hold every word (as written or by pinyin); all of them for no words. */
export async function matching(scope: string, docs: Doc[], words: string[]): Promise<Set<string>> {
  const ws = words.map(normalize).filter(Boolean);
  if (!ws.length) return new Set(docs.map((d) => d.key));
  const db = await indexFor(scope, docs);
  if (!db) {
    const bodies = docs.map((d) => [d.key, bodyOf(d)] as const);
    return new Set(bodies.filter(([, b]) => ws.every((w) => b.includes(w))).map(([k]) => k));
  }
  // three characters or more: the trigram index; fewer: LIKE over the same rows
  const long = ws.filter((w) => [...w].length >= 3);
  const short = ws.filter((w) => [...w].length < 3);
  const where = [...(long.length ? ['doc MATCH ?'] : []), ...short.map(() => "body LIKE ? ESCAPE '\\'")];
  const args = [
    ...(long.length ? [long.map((w) => `"${w.replaceAll('"', '""')}"`).join(' AND ')] : []),
    ...short.map((w) => `%${w.replace(/[\\%_]/g, (c) => '\\' + c)}%`),
  ];
  const rows = db.prepare(`SELECT key FROM doc WHERE ${where.join(' AND ')}`).all(...args) as { key: string }[];
  return new Set(rows.map((r) => r.key));
}
