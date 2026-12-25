// Notes belong to what they are about: an anchored note follows the composition it is in when that moves, says when its element
// changed after it was said (it may be out of date), and is lost, not misplaced, when its element is gone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { filmProject } from './helpers.ts';

const ctx = createContext(filmProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const placed = async (id: string) => (await run('timeline', { composition: 'teaser' })).notes.find((n: any) => n.id === id);

test('a note follows the composition it is in when that moves', async () => {
  const n = await run('add_note', { composition: 'teaser', t: 9.2, layer: 'logo', text: 'logo 太小' });
  assert.equal((await placed(n.id)).t, 9.2);
  await run('move_elements', { composition: 'teaser', elements: ['endcard'], by: 30 });
  const p = await placed(n.id);
  assert.equal(p.t, 10.2);
  assert.equal(p.changed, undefined, 'moving the composition is not a change to the logo');
});

test('a note says when what it is about changed after it was said', async () => {
  const [n] = (await run('timeline', { composition: 'teaser' })).notes.filter((x: any) => x.text === 'logo 太小');
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { size: 220 } });
  assert.ok((await placed(n.id)).changed >= 1);
});

test('a note whose element is gone is lost, not left at a wrong place', async () => {
  const n = await run('add_note', { composition: 'teaser', t: 0.5, layer: 'sub', text: '副标题不清楚' });
  await run('delete_elements', { composition: 'teaser', elements: ['sub'] });
  assert.equal((await placed(n.id)).lost, true);
});

test('a note can be about a sound under the composition, and follows it when it moves', async () => {
  fs.mkdirSync(path.join(ctx.project.dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'media/beat.mp3'), '');
  await run('add_sound', { composition: 'teaser', src: 'media/beat.mp3', at: 2, dur: 3, id: 'beat' });
  const n = await run('add_note', { composition: 'teaser', t: 3, element: 'beat', text: '鼓点太响' });
  assert.equal((await placed(n.id)).t, 3);
  await run('move_elements', { composition: 'teaser', elements: ['beat'], by: 60 });
  const p = await placed(n.id);
  assert.equal(p.t, 5);
  assert.equal(p.lost, undefined);
});

test('the fix made for a note does not make it out of date', async () => {
  const n = await run('add_note', { composition: 'teaser', t: 6.2, layer: 'cta', text: '按钮太晃' });
  await run('set_props', { composition: 'teaser', layer: 'cta', props: { y: 600 } });
  await run('resolve_note', { composition: 'teaser', id: n.id, resolution: '往上挪了' });
  assert.equal((await placed(n.id)).changed, undefined);
});

test('a mark is a note too, marked as one; list_examples lists only marks', async () => {
  const n = await run('add_note', { composition: 'teaser', t: 1, text: '开头太空' });
  const m = await run('mark_example', { verdict: 'good', scope: 'element', composition: 'teaser', element: 'team', note: '节奏好', still: false });
  assert.ok((await run('list_notes', { composition: 'teaser' })).some((x: any) => x.id === m.id && x.mark));
  const marks = (await run('list_examples', {})).map((e: any) => e.id);
  assert.ok(marks.includes(m.id) && !marks.includes(n.id));
  assert.ok((await run('timeline', { composition: 'teaser' })).examples.some((e: any) => e.id === m.id));
});

test('note leaves a note, answers it and marks it fixed, in one tool', async () => {
  const n = await run('note', { composition: 'teaser', t: 9.2, element: 'logo', text: 'logo 再大一点' });
  await run('note', { composition: 'teaser', id: n.id, text: '多大？' });
  await run('note', { composition: 'teaser', id: n.id, resolve: true, text: '字号改成 200' });
  const [said] = (await run('search', { kind: 'note', composition: 'teaser' })).filter((x: any) => x.id === n.id || x.ref === `feedback:${n.id}`);
  assert.ok(said, 'the note is listed');
  const trail = JSON.stringify(await run('trail', { composition: 'teaser', element: 'logo' }));
  assert.match(trail, /多大？[\s\S]*字号改成 200/);
  await assert.rejects(run('note', { composition: 'teaser', text: 'no time' }), /a new note takes t and text/);
});
