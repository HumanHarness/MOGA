// A piece of feedback remembers what was on screen, even on a device without the original history.
import { FORMAT } from '../core/format-version.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { AGENT_OPS } from '../agent/toolset.ts';
import { createContext } from '../ops/context.ts';
import { hash } from '../ops/branch-migrate.ts';
import { LiveSync } from '../ops/live-sync.ts';
import { sharePartOf } from '../ops/package-format.ts';
import { registry } from '../ops/registry.ts';
import { memoryRoom, project, settle } from './live-room.ts';

const entry = 'compositions/main.tsx';
const source = `export default (
  <Composition id="main" width={1280} height={720} fps={30} duration={4}>
    <Rect id="badge" w={200} h={100} x={16} y={200} fill="#6b4f8a" />
  </Composition>
);
`;
const at = { composition: 'main', element: 'badge', t: 1.5, text: 'Keep the quiet entry' };
const edit = (value: number) => ({ composition: 'main', element: 'badge', name: 'x', value });
function copy(t: TestContext, empty = false) {
  const dir = project({ 'moga.json': { name: 'Test', format: FORMAT }, ...(!empty ? { [entry]: source } : {}) });
  const ctx = createContext(dir);
  const run = (name: string, input: Record<string, unknown>, surface?: 'mcp' | 'cli'): Promise<any> =>
    registry.run(name, input, surface ? { ...ctx, surface } : ctx);
  t.after(async () => {
    await ctx.renderer.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { dir, ctx, run };
}

test('a fresh live copy recalls the original and each decision independently of current source, tags and closure', async (t) => {
  const a = copy(t);
  const b = copy(t, true);
  const n = await a.run('add_note', { ...at, tags: ['👍'] });
  const ref = { composition: 'main', id: n.id };
  const initial = await a.run('recall_feedback', { id: n.id }, 'mcp');
  assert.deepEqual(initial.judgements, []);
  assert.equal(initial.before.version, n.anchor.version);
  assert.equal(initial.before.files[entry], source);
  await a.run('set_param', edit(32));
  await a.run('judge_feedback', { ...ref, text: 'More space', tags: [' pause ', 'pause'] }, 'cli');
  await a.run('set_param', edit(20));
  await a.run('judge_feedback', { ...ref, text: 'Keep for later', selection: 'keep' });
  await a.run('set_note_status', { ...ref, status: 'resolved', reason: 'not_planned' });
  await a.run('set_note_status', { ...ref, status: 'open' });
  await a.run('set_param', edit(64));
  const room = memoryRoom();
  const live = (dir: string) => new LiveSync(dir, 'feedback', { connect: () => room.connect('good'), token: () => 'good', gather: 0 });
  const x = live(a.dir),
    y = live(b.dir);
  try {
    x.start();
    await settle();
    y.start();
    await settle();
    assert.equal(y.status().state, 'live');
    assert.equal(fs.existsSync(path.join(b.dir, 'history', 'commits.jsonl')), false);
    const r = await b.run('recall_feedback', { id: n.id }, 'mcp');
    assert.equal(r.before.files[entry], source);
    assert.deepEqual(r.before.time, { from: 0, offset: 1.5 });
    assert.deepEqual(r.before.targets, initial.before.targets);
    assert.equal(r.status, 'open');
    assert.deepEqual(r.tags, ['👍']);
    assert.equal(r.judgements.length, 2);
    assert.equal(r.judgements[0].by.kind, 'person');
    assert.deepEqual(r.judgements[0].tags, ['pause']);
    assert.equal(r.judgements[0].selection, undefined);
    assert.equal(r.judgements[1].selection, 'keep');
    assert.equal(r.judgements[1].tags, undefined);
    assert.match(r.judged.files[entry], /x=\{20\}/);
    assert.match(r.current.files[entry], /x=\{64\}/);
    const old = await b.run('recall_feedback', { id: n.id, reply: r.judgements[0].id }, 'mcp');
    assert.match(old.judged.files[entry], /x=\{32\}/);
    assert.equal(fs.existsSync(path.join(b.dir, 'TASTE.md')), false);
    assert.deepEqual((await b.run('list_branches', {})).branches, []);
  } finally {
    x.stop();
    y.stop();
  }
});

test('no judgement by agents and no recall of a held discussion or another version as a substitute', async (t) => {
  const { run, dir, ctx } = copy(t);
  const { id } = await run('add_note', { ...at, verdict: 'good', held: true });
  const choice = { composition: 'main', id, text: 'Use this', selection: 'use' };
  await assert.rejects(run('recall_feedback', { id }, 'mcp'), /not found/);
  await assert.rejects(registry.run('recall_feedback', { id }, { ...ctx, by: { chat: 'agent', message: 'm' } }), /not found/);
  assert.ok(!AGENT_OPS.has('judge_feedback'));
  await assert.rejects(run('judge_feedback', choice, 'mcp'), /only a person/);
  await assert.rejects(registry.run('judge_feedback', choice, { ...ctx, by: { chat: 'agent', message: 'm' } }), /only a person/);
  await assert.rejects(run('judge_feedback', { ...choice, version: 'missing' }), /not found/);
  await assert.rejects(run('recall_feedback', { id, reply: 'wrong' }), /no judgement/);
  const rel = '.branches/objects/' + hash(source) + '.txt';
  assert.equal(sharePartOf(rel), null);
  await run('set_param', edit(40));
  fs.unlinkSync(path.join(dir, entry));
  const prior = await run('recall_feedback', { id });
  assert.equal(prior.current.state, 'unavailable');
  assert.equal(prior.judged.files[entry], source);
  fs.writeFileSync(path.join(dir, rel), 'corrupt');
  assert.equal((await run('recall_feedback', { id })).before.state, 'unavailable');
  fs.unlinkSync(path.join(dir, rel));
  assert.equal((await run('recall_feedback', { id })).judged.state, 'unavailable');
});

test('a delayed judgement uses its full version even after another edit and deletion of the target', async (t) => {
  const { run, dir } = copy(t);
  const { id } = await run('add_note', at);
  await run('set_param', edit(44));
  const version = (await run('history', {}))[0].id;
  await run('set_param', edit(88));
  const choice = { composition: 'main', id, text: 'Spacing', tags: ['too wide'] };
  await assert.rejects(run('judge_feedback', { ...choice, version: version.slice(0, -2) }), /full version|not found/);
  await run('judge_feedback', { ...choice, version });
  fs.writeFileSync(path.join(dir, entry), source.replace(/<Rect [^>]+\/>/, ''));
  const seen = await run('recall_feedback', { id }, 'mcp');
  assert.equal(seen.judged.version, version);
  assert.match(seen.judged.files[entry], /x=\{44\}/);
  assert.doesNotMatch(seen.current.files[entry], /badge/);
});

test('an agent cannot forge a personal decision with extra fields on mark_example', async (t) => {
  const { run, ctx, dir } = copy(t);
  fs.writeFileSync(
    path.join(dir, 'compositions', 'old.json'),
    JSON.stringify({ version: 2, meta: { duration: 4, width: 1280, height: 720, fps: 30 }, elements: [] }),
  );
  const input = {
    composition: 'old',
    scope: 'composition',
    author: 'human',
    verdict: 'good',
    note: 'Agent',
    still: false,
    by: { kind: 'person' },
    thread: [{ id: 'fake', by: { kind: 'person' }, judgement: { version: 'fake' } }],
  };
  const agent = { ...ctx, by: { chat: 'internal', message: 'm' } };
  const created = (await registry.run('mark_example', input, agent)) as { id: string };
  assert.deepEqual((await run('recall_feedback', { id: created.id }, 'mcp')).judgements, []);
});
