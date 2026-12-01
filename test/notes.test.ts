// Notes belong to what they are about: an anchored note follows its scene when the cut moves, says when its element
// changed after it was said (it may be out of date), and is lost, not misplaced, when its element is gone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const placed = async (id: string) => (await run('timeline', { composition: 'teaser' })).notes.find((n: any) => n.id === id);

test('a note follows its scene when the cut moves', async () => {
  const n = await run('add_note', { composition: 'teaser', t: 9.2, scene: 'endcard', layer: 'logo', text: 'logo 太小' });
  assert.equal((await placed(n.id)).t, 9.2);
  await run('patch_composition', {
    name: 'teaser',
    patch: [
      { op: 'replace', path: '/scenes/2/end', value: 9 },
      { op: 'replace', path: '/scenes/3/start', value: 9 },
      { op: 'replace', path: '/scenes/3/end', value: 11.667 },
    ],
  });
  const p = await placed(n.id);
  assert.equal(p.t, 10.2);
  assert.equal(p.changed, undefined, 'moving the scene is not a change to the logo');
});

test('a note says when what it is about changed after it was said', async () => {
  const [n] = (await run('timeline', { composition: 'teaser' })).notes.filter((x: any) => x.text === 'logo 太小');
  await run('set_props', { composition: 'teaser', scene: 'endcard', layer: 'logo', props: { fontSize: 220 } });
  assert.ok((await placed(n.id)).changed >= 1);
});

test('a note whose element is gone is lost, not left at a wrong place', async () => {
  const n = await run('add_note', { composition: 'teaser', t: 0.5, scene: 'intro', layer: 'sub', text: '副标题不清楚' });
  const doc = await run('get_composition', { name: 'teaser' });
  const k = doc.scenes[0].layers.findIndex((l: any) => l.id === 'sub');
  await run('patch_composition', { name: 'teaser', patch: [{ op: 'remove', path: `/scenes/0/layers/${k}` }] });
  assert.equal((await placed(n.id)).lost, true);
});

test('the fix made for a note does not make it out of date', async () => {
  const n = await run('add_note', { composition: 'teaser', t: 6.2, scene: 'action', layer: 'cta', text: '按钮太晃' });
  await run('set_props', { composition: 'teaser', scene: 'action', layer: 'cta', props: { y: 600 } });
  await run('resolve_note', { composition: 'teaser', id: n.id, resolution: '往上挪了' });
  assert.equal((await placed(n.id)).changed, undefined);
});

test('comments, findings and marks are one kind of record: notes a composition still holds move into the library', async () => {
  const file = path.join(ctx.project.dir, 'compositions', 'teaser.json');
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  doc.notes = [{ id: 'nold1', t: 1, text: '旧文件里的批注', author: 'human', status: 'open', verdict: 'bad', scene: 'intro' }];
  fs.writeFileSync(file, JSON.stringify(doc));
  const notes = await run('list_notes', { composition: 'teaser' });
  assert.ok(notes.some((n: any) => n.id === 'nold1' && n.text === '旧文件里的批注' && n.status === 'open' && n.verdict === 'bad'));
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).notes, undefined);
  assert.ok(fs.existsSync(path.join(ctx.project.dir, 'library', 'examples', 'nold1.json')));
  // a mark is a note too, marked as one; list_examples still lists only marks
  const m = await run('mark_example', { verdict: 'good', scope: 'scene', composition: 'teaser', scene: 'team', note: '节奏好', still: false });
  assert.ok((await run('list_notes', { composition: 'teaser' })).some((n: any) => n.id === m.id && n.mark));
  assert.ok(!(await run('list_examples', {})).some((e: any) => e.id === 'nold1'));
});
