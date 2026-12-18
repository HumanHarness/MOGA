import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { searchDetail, searchPage } from '../ops/search-page.ts';
import { compactResult } from '../agent/results.ts';
import { checkpoint } from '../ops/history.ts';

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
  const presets = await run({ kind: 'preset', cursor: 0 });
  assert.equal(presets.items.length, presets.total);
  assert.ok(presets.items.length > 20);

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

test('node references use the installed compiler and its examples compile', async (t) => {
  const dir = tmpProject();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);
  const hits = (await registry.run('search', { kind: 'node' }, ctx)) as { ref: string }[];
  assert.ok(hits.some((h) => h.ref === 'node:Trim'));
  const all = (await registry.run('search', { ref: ['node:Trim', 'node:Morph'] }, ctx)) as {
    params: Record<string, { keyable: boolean; range: number[] }>;
    example: string;
  }[];
  assert.deepEqual(all[0].params.start.range, [0, 1]);
  assert.ok(all[1].params.progress.keyable);
  const { compileTsx } = await import('../ops/tsx-compile.ts');
  for (const node of all) {
    const layer =
      '<Layer id="badge"><Rect id="a" w={60} h={60}/><Ellipse id="b" w={20} h={20}/>' +
      node.example +
      '<Draw id="draw" in={[ref("result")]}/><Output id="out" in={ref("draw")}/></Layer>';
    const file = 'compositions/probe.tsx';
    fs.writeFileSync(dir + '/' + file, 'export default (<Composition id="probe" width={1280} height={720} fps={30} duration={1}>' + layer + '</Composition>);');
    const result = await compileTsx(dir, file);
    assert.ok(result.composition, JSON.stringify(result.diagnostics));
  }
  fs.mkdirSync(dir + '/presets', { recursive: true });
  fs.writeFileSync(
    dir + '/presets/cut.layer.tsx',
    `export default (<Layer id="cut" takes={{shape:'Path'}}><Trim id="result" in={ref("shape")}/><Draw id="draw" in={[ref("result")]}/><Output id="out" in={ref("draw")}/></Layer>);`,
  );
  const [preset] = (await registry.run('search', { kind: 'preset', target: { path: 'compositions/probe.tsx', element: 'badge' } }, ctx)) as {
    fits: boolean;
    ref: string;
  }[];
  assert.equal(preset.fits, true);
  assert.ok(await registry.run('search', { ref: preset.ref }, ctx));
});

test('search kind branch honours limit and pages with cursor like the other kinds', async (t) => {
  const dir = tmpProject();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);
  t.after(() => ctx.renderer.close());
  await registry.run('convert_project', {}, ctx);
  const base = checkpoint(ctx.project);
  const cli = { ...ctx, surface: 'cli' as const };
  for (const branch of ['C', 'A', 'B']) await registry.run('fork_branch', { branch, base }, cli);
  const run = async (i: object, c = ctx) => JSON.parse(compactResult('search', JSON.stringify(await registry.run('search', i, c))));
  const row = (branch: string) => ({ kind: 'branch', branch, base, head: base, paths: [] });
  assert.deepEqual(await run({ kind: 'branch' }), ['A', 'B', 'C'].map(row));
  assert.deepEqual(await run({ kind: 'branch', limit: 2 }), ['A', 'B'].map(row));
  const first = await run({ kind: 'branch', cursor: 0, limit: 2 });
  assert.deepEqual(first, { items: ['A', 'B'].map(row), total: 3, nextCursor: 2 });
  assert.deepEqual(await run({ kind: 'branch', cursor: first.nextCursor, limit: 2 }), { items: [row('C')], total: 3 });
  // a chat's MCP server pages every search
  const chat = { ...ctx, surface: 'mcp' as const, by: { chat: 'c', message: 'm' } };
  assert.deepEqual(await run({ kind: 'branch', limit: 1 }, chat), { items: [row('A')], total: 3, nextCursor: 1 });
  await assert.rejects(run({ kind: 'branch', q: 'A' }), /kind branch alone/);
});
