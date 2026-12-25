// SEED=2437 STEPS=300 node scripts/tests.ts fast test/search-index-monkey.test.ts
// Tabs sharing the web version's search index (web/src/search-db.ts, formal/search-index) in any order: each tab is
// its own copy of ops/search-index.ts (what it knows of the index between its searches) over one shared database (the
// files in browser storage), and now and then one searches an index of its own in memory (another tab kept the files
// past WAIT), and now and then the storage fills up partway through a write. Whatever the order, every search finds
// what an index built from nothing finds for the same lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { seeded } from './large-project.ts';
import type { Doc, IndexDb, IndexStore, Line, Source } from '../ops/search-index.ts';

const seed = Number(process.env.SEED ?? 2437);
const steps = Number(process.env.STEPS ?? 300);

type Index = typeof import('../ops/search-index.ts');
// each import with its own query is its own module: one tab
const tab = (name: string) => import(`../ops/search-index.ts?tab=${name}`) as Promise<Index>;

/** One database per scope, as the opfs-sahpool VFS keeps a file per scope. `full.left`: how many more rows can be
 * written before the storage is full (a write past it throws, as SQLITE_FULL does). */
function sqliteStore(full = { left: Infinity }): IndexStore {
  const dbs = new Map<string, IndexDb>();
  return {
    async turn(scope, f) {
      let db = dbs.get(scope);
      if (!db) {
        const raw = new DatabaseSync(':memory:');
        db = {
          exec: (sql) => raw.exec(sql),
          all: (sql, ...bind) => raw.prepare(sql).all(...bind) as Record<string, unknown>[],
          each: (sql, rows) => {
            const st = raw.prepare(sql);
            // a delete from a contentless table leaves a last row id past 2^53
            st.setReadBigInts(true);
            for (const r of rows) {
              if (full.left-- <= 0) throw new Error('database or disk is full');
              st.run(...r);
            }
          },
        };
        dbs.set(scope, db);
      }
      return f(db);
    },
  };
}

// words that share trigrams and pieces, one- and two-letter ones (the pairs, not the trigram index), Chinese (and its pinyin), a
// quote and LIKE's own characters
const WORDS = ['水温', '九十二度', '闷蒸', '滤杯', 'boil', 'boiling', 'oil', 'heat', 'pour', 'po', 'ur', '"q"', '50%', 'a_b', 'shuiwen'];
const byDocKey = (a: Doc, b: Doc) => (a.key < b.key ? -1 : 1);
const ASKS = ['水温', '闷蒸', 'boil', 'oil', 'oil', 'po', 'shuiwen', 'menzheng', '"q"', '50%', 'a_b', '十二', 'heat', '度', 'o', '水'];

test(`tabs taking turns with one search index find what a new index finds, seed ${seed}`, async () => {
  const random = seeded(seed);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(random() * xs.length)]!;
  const tabs = await Promise.all(['a', 'b', 'c'].map(tab));
  const full = { left: Infinity };
  const files = sqliteStore(full);
  // as search-db.ts: one store per tab, whose turn is on the files or, past WAIT, on a database of the tab's own
  const away = tabs.map(() => false);
  tabs.forEach((t, i) => {
    const spare = sqliteStore();
    t.useIndexStore({ turn: (scope, f) => (away[i] ? spare : files).turn(scope, f) });
  });
  const fresh = await tab('fresh');
  let docs: Doc[] = [];
  // sources (a transcript's lines): each is passed over while its stamp stays, and taken again whole when it changes
  let sources: Source[] = [];
  let stamps = 0;
  const source = (name: string): Source => {
    // now and then one with nothing in it (a silent recording's transcript)
    const lines = Array.from({ length: Math.floor(random() * 5) }, (_, k) => ({ key: `${name}@${k}`, fields: [words()] }));
    return { source: name, stamp: `t${stamps++}`, docs: () => lines };
  };
  let checks = 0;
  const done = new Set<string>();
  const trace: string[] = [];
  const words = () => Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(WORDS)).join(pick([' ', '', '，']));
  for (let step = 0; step < steps; step++) {
    const r = random();
    if (r < 0.14 || !docs.length) {
      docs = [...docs, { key: `k${Math.floor(random() * 30)}`, fields: [words(), ...(random() < 0.3 ? [words()] : [])] }];
      done.add('add');
    } else if (r < 0.24) {
      const i = Math.floor(random() * docs.length);
      docs = docs.map((d, k) => (k === i ? { ...d, fields: [words()] } : d));
      done.add('edit');
    } else if (r < 0.31) {
      docs = docs.filter((_, k) => k !== Math.floor(random() * docs.length));
      done.add('remove');
    } else if (r < 0.4) {
      const name = `f${Math.floor(random() * 5)}`;
      const had = sources.some((x) => x.source === name);
      // a file taken in, or written again (another stamp), or gone
      if (had && random() < 0.4) {
        sources = sources.filter((x) => x.source !== name);
        done.add('source gone');
      } else {
        sources = [...sources.filter((x) => x.source !== name), source(name)];
        done.add(had ? 'source changed' : 'source added');
      }
    } else if (r < 0.46 && docs.length > 2) {
      // the storage fills up partway through a tab's write: that search fails, its write is rolled back, and every
      // later search, in any tab, still finds what a new index finds
      const i = Math.floor(random() * tabs.length);
      docs = [...docs, { key: `k${Math.floor(random() * 30)}`, fields: [words()] }, { key: `n${step}`, fields: [words()] }];
      full.left = Math.floor(random() * 3);
      if (random() < 0.5) sources = [...sources, source(`f${Math.floor(random() * 5)}x`)];
      const failed = await tabs[i]!.matching('p', docs, [[pick(ASKS)]], sources).then(
        () => false,
        () => true,
      );
      full.left = Infinity;
      trace.push(`${'abc'[i]} storage full after ${docs.length} docs${failed ? '' : ' (wrote nothing new)'}`);
      if (failed) done.add('full');
    } else if (r < 0.5) {
      // what is searched among is a copy of the docs, reordered
      docs = [...docs].sort(() => random() - 0.5);
      done.add('reorder');
    } else {
      const i = Math.floor(random() * tabs.length);
      const t = tabs[i]!;
      // past WAIT: this search reads an index of its own in memory, and the tab's next turn has the files again
      away[i] = random() < 0.15;
      const ask = [[pick(ASKS)], ...(random() < 0.3 ? [[pick(ASKS), pick(ASKS)]] : [])];
      const scope = `s${checks}`;
      // the index opened ahead of the words, as the Studio's search does
      if (random() < 0.2) await t.ready('p');
      const lines = new Map<string, Line>();
      const [got, want] = [await t.matching('p', docs, ask, sources, lines), await fresh.matching(scope, docs, ask, sources)];
      const [gotPart, wantPart] = [await t.partly('p', docs, [ask], 0.5, sources), await fresh.partly(`${scope}-part`, docs, [ask], 0.5, sources)];
      trace.push(
        `${'abc'[i]}${away[i] ? ' (memory)' : ''} ${JSON.stringify(ask)} among ${docs.length} and ${sources.map((x) => `${x.source}:${x.stamp}`).join(' ')}`,
      );
      const why = `seed ${seed}, step ${step}:\n${trace.slice(-12).join('\n')}`;
      assert.deepEqual([...got].sort(), [...want].sort(), why);
      assert.deepEqual([...gotPart].sort(), [...wantPart].sort(), why);
      // each line of a source found comes with its source and its words as they are now
      const now = [...new Map(sources.map((x) => [x.source, x])).values()].flatMap((x) =>
        x.docs().flatMap((d) => (got.has(d.key) ? [{ ...d, source: x.source }] : [])),
      );
      assert.deepEqual([...lines.values()].sort(byDocKey), now.sort(byDocKey), why);
      checks++;
      done.add(away[i] ? 'memory' : `tab ${'abc'[i]}`);
    }
  }
  assert.ok(checks > steps / 3, `${checks} searches`);
  for (const d of ['add', 'edit', 'remove', 'reorder', 'full', 'memory', 'tab a', 'tab b', 'tab c', 'source added', 'source changed', 'source gone'])
    assert.ok(done.has(d), `never ${d}`);
});

test('a source with nothing in it is written once, so tabs taking turns do not read the whole index again for it', async () => {
  let writes = 0;
  const files = sqliteStore();
  const counting: IndexStore = {
    turn: (scope, f) =>
      files.turn(scope, (db) =>
        f({
          ...db,
          each: (sql, rows) => {
            if (rows.length) writes++;
            db.each(sql, rows);
          },
        }),
      ),
  };
  const [a, b] = await Promise.all(['empty-a', 'empty-b'].map(tab));
  a!.useIndexStore(counting);
  b!.useIndexStore(counting);
  const sources: Source[] = [
    { source: 'talk', stamp: '1', docs: () => [{ key: 'talk@1', fields: ['水温到九十二度'] }] },
    { source: 'silent', stamp: '1', docs: () => [] },
  ];
  assert.deepEqual([...(await a!.matching('p', [], [['水温']], sources))], ['talk@1']);
  assert.deepEqual([...(await b!.matching('p', [], [['水温']], sources))], ['talk@1']);
  writes = 0;
  for (const t of [a!, b!, a!, b!]) assert.deepEqual([...(await t.matching('p', [], [['水温']], sources))], ['talk@1']);
  assert.equal(writes, 0);
});

test('a tab that finds the index as another left it finds a line in it without reading any source', async () => {
  const files = sqliteStore();
  const [a, b] = await Promise.all(['kept-a', 'kept-b'].map(tab));
  a!.useIndexStore(files);
  b!.useIndexStore(files);
  let reads = 0;
  const talk = (name: string, text: string): Source => ({ source: name, stamp: '1', docs: () => (reads++, [{ key: `${name}@1`, fields: [text] }]) });
  const sources = [talk('talk', '水温到九十二度'), talk('other', '倒进滤杯')];
  await a!.matching('p', [], [['水温']], sources);
  reads = 0;
  const lines = new Map<string, Line>();
  assert.deepEqual([...(await b!.matching('p', [], [['shuiwen']], sources, lines))], ['talk@1']);
  assert.deepEqual([...lines.values()], [{ source: 'talk', key: 'talk@1', fields: ['水温到九十二度'] }]);
  assert.equal(reads, 0);
});
