import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createContext, type Surface } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { head } from '../ops/history.ts';
import { tmpProject } from './helpers.ts';

const composition = 'teaser';
const element = 'logo';
function project() {
  const dir = tmpProject();
  // Each call opens a new context, including the readers on the other surfaces.
  const run = (op: string, input: object, surface: Surface = 'http'): Promise<any> => registry.run(op, input, { ...createContext(dir), surface });
  const add = (options = {}, surface: Surface = 'http') => run('add_note', { composition, element, t: 9.2, text: 'Spacing', ...options }, surface);
  const change = async (y: number) => {
    await run('set_props', { composition, element, props: { y } }, 'mcp');
    return head(createContext(dir).project)!.id;
  };
  return { dir, run, add, change };
}

test('a judgement names exactly the version seen, even when another edit landed before the reply', async () => {
  const { run, add, change } = project();
  const { id } = await add();
  const version = await change(520);
  const latest = await change(560);
  const feedback = await run('judge_feedback', { composition, id, version, text: 'Room to breathe', verdict: 'good', selection: 'keep' });
  assert.equal(feedback.status, 'open');
  assert.equal(feedback.verdict, undefined);
  assert.equal(feedback.thread[0].commit, undefined, 'a judgement is never a fix');
  await run('set_note_status', { composition, id, status: 'resolved' });
  await run('judge_feedback', { composition, id, version: latest, text: 'Use this cut', selection: 'use' });
  const recall = await run('recall_feedback', { id }, 'mcp');
  assert.equal(recall.status, 'resolved');
  assert.equal(recall.judgements.length, 2);
  assert.equal(recall.judgements[0].by.kind, 'person');
  assert.equal(recall.judgements[0].text, 'Room to breathe');
  assert.equal(recall.judgements[0].selection, 'keep');
  assert.equal(recall.judgements[1].verdict, undefined);
  assert.equal(recall.judged.version, version, 'default is the latest explicit verdict');
  assert.deepEqual(
    [recall.before, recall.judged, recall.current].map((v) => v.elements[0].props.y),
    [480, 520, 560],
  );
  assert.deepEqual(
    recall.judgements[0].targets.map((t: { element: string }) => t.element),
    ['teaser/logo'],
  );
  assert.equal((await run('recall_feedback', { id, reply: recall.judgements[1].id }, 'cli')).judged.version, latest);
  await run('set_note_status', { composition, id, status: 'open' });
  assert.equal((await run('recall_feedback', { id })).judged.version, version);
  assert.equal((await run('cases', {})).length, 0);
  await assert.rejects(run('recall_feedback', { id, reply: 'unknown' }), /no judgement/);
});

test('deleting a target does not erase a person’s original verdict or substitute a live value for missing history', async () => {
  const { dir, run, add } = project();
  const { id } = await add({ verdict: 'good' });
  await run('delete_elements', { composition, elements: [element] });
  const r = await run('recall_feedback', { id }, 'cli');
  assert.equal(r.judged.elements[0].id, element);
  assert.deepEqual(r.current.elements, [null]);
  fs.renameSync(path.join(dir, 'history'), path.join(dir, 'offline'));
  const offline = await run('recall_feedback', { id }, 'mcp');
  assert.equal(offline.judged.state, 'unavailable');
  assert.equal(offline.judged.elements, undefined);
  assert.equal(offline.judgements[0].verdict, 'good');
});

test('held feedback stays private and an agent cannot supply a human judgement', async () => {
  const { run, add } = project();
  const { id, anchor } = await add({ held: true });
  await assert.rejects(run('recall_feedback', { id }, 'mcp'), /not found/);
  const input = { composition, id, version: anchor.version, text: 'Explicit' };
  await assert.rejects(run('judge_feedback', { ...input, verdict: 'good' }, 'mcp'), /person/);
  await assert.rejects(run('judge_feedback', input), /verdict or selection/);
  await assert.rejects(run('judge_feedback', { ...input, selection: 'pass', version: anchor.version.slice(0, 5) }), /full/);
  await assert.rejects(run('judge_feedback', { ...input, verdict: 'bad', version: 'missing' }), /not found/);
  const agent = await add({ author: 'human', verdict: 'good' }, 'mcp');
  await run('set_note_status', { composition, id: agent.id, status: 'resolved' });
  assert.deepEqual((await run('recall_feedback', { id: agent.id }, 'mcp')).judgements, []);
});

test('a Studio verdict keeps its original composition after rename and exposes the saved source through show', async () => {
  const { run, change } = project();
  const { id } = await run('mark_example', { composition, scope: 'element', element, verdict: 'good', note: 'Keep this', still: false });
  await change(520);
  await run('rename', { kind: 'composition', from: composition, to: 'next' });
  const r = await run('recall_feedback', { id }, 'mcp');
  assert.equal(r.composition, 'next');
  assert.equal(r.judged.path, 'compositions/teaser.json');
  assert.equal(r.judged.elements[0].props.y, 480);
  assert.equal(r.current.elements[0].props.y, 520);
  const doc = await run('show', { commit: r.judged.version, path: r.judged.path }, 'mcp');
  assert.equal(doc.elements.at(-1).elements[0].props.y, 480);
});

test('mark_example records the calling side and a pick never becomes an explicit judgement', async () => {
  const { run } = project();
  const { id } = await run(
    'mark_example',
    { composition, element, scope: 'element', author: 'human', verdict: 'good', note: 'Agent', still: false, by: { kind: 'person' } },
    'mcp',
  );
  assert.deepEqual((await run('recall_feedback', { id }, 'mcp')).judgements, []);
  await run('new_composition', { name: 'second' });
  const picks = await run('pick_variant', { variants: [composition, 'second'], pick: composition });
  for (const p of picks) assert.deepEqual((await run('recall_feedback', { id: p.id })).judgements, []);
});
