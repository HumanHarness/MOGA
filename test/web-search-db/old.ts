// An index an earlier version of MOGA left in browser storage for test/web-search-db.test.ts: `file` in the pool, with
// the tables of version 2 (a source's rows were kept by key, and nothing said where they begin and end).
import init from '@sqlite.org/sqlite-wasm';

onmessage = async (e: MessageEvent<string>) => {
  const pool = await (await init()).installOpfsSAHPoolVfs({ directory: '.moga-search' });
  const db = new pool.OpfsSAHPoolDb(e.data);
  db.exec(`
CREATE VIRTUAL TABLE doc USING fts5(body, tokenize = 'trigram');
CREATE VIRTUAL TABLE pair USING fts5(body, content = '', contentless_delete = 1, detail = 'none', tokenize = 'unicode61 remove_diacritics 0');
CREATE TABLE seen (key TEXT PRIMARY KEY, fields TEXT NOT NULL, row INTEGER NOT NULL);
CREATE TABLE source (source TEXT PRIMARY KEY, stamp TEXT NOT NULL);
CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
INSERT INTO meta (k, v) VALUES ('version', '2');`);
  db.close();
  pool.pauseVfs();
  postMessage('written');
};
