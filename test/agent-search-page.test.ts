import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { searchDetail, searchPage } from '../ops/search-page.ts';
import { compactResult } from '../agent/results.ts';

test('search pages stay valid, return every token once and hand off refs', async (t) => {
  const dir = tmpProject();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);
  await registry.run('convert_project', {}, ctx);
  const run = async (i: object) => JSON.parse(compactResult('search', JSON.stringify(await registry.run('search', i, ctx))));
  const tokens = (await registry.run('list_tokens', {}, ctx)) as { ref: string }[];
  const refs: string[] = [];
  let cursor: number | undefined = 0;
  do {
    const page = await run({ kind: 'token', cursor, limit: 40 });
    assert.equal(page.total, tokens.length);
    assert.ok(page.items.length);
    refs.push(...page.items.map((r: { ref: string }) => r.ref));
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  assert.deepEqual(
    refs,
    tokens.map((r) => r.ref),
  );
  const page = await run({ kind: 'preset', cursor: 0, limit: 1 });
  assert.ok(!page.items[0].steps);
  const [token, preset] = await run({ ref: [refs[0], page.items[0].ref] });
  assert.equal(token.ref, refs[0]);
  assert.ok(preset.steps.length);
  assert.deepEqual(await run({ kind: 'preset', cursor: 0, q: '___no_match___' }), { items: [], total: 0 });
  await assert.rejects(run({ kind: 'preset', cursor: 99999 }), /cursor/);
});
test('an oversized hit cannot block the following page', () => {
  const rows = [{ ref: 'skill:long', description: 'x'.repeat(13000) }, { ref: 'skill:short' }];
  const page = searchPage(rows, 0, 1);
  assert.equal(page.items[0]?.truncated, true);
  assert.equal(searchPage(rows, page.nextCursor).items[0]?.ref, 'skill:short');
});

test('all pages of a long detail reconstruct the original value', () => {
  const value = { text: '"\n🚀'.repeat(19000) };
  let cursor: number | undefined = 0;
  let json = '';
  do {
    const page = JSON.parse(compactResult('search', JSON.stringify(searchDetail(value, cursor))));
    assert.ok(page.jsonPart);
    json += page.jsonPart;
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  assert.deepEqual(JSON.parse(json), value);
});
