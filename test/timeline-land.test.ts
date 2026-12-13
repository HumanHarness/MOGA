// move_elements landing on other elements in a track composition (docs/decisions/timeline.md §5, §7.3): overwrite takes
// out what it covers and trims or cuts what it covers in part, every frame outside the span it lands on as it was (the
// oracle of §8); insert pushes what is at or after it later by its length on its track and the tracks that sync,
// cutting in two what it lands inside. One change, one undo; a locked element in the way is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { paramTarget } from '../ops/registry/editing.ts';
import { MG } from '../ops/project.ts';
import type { Doc, Layer } from '../core/types.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const meta = { width: 96, height: 64, fps: 10, duration: 20 };
const put = (name: string, composition: Doc) => run('put_composition', { name, composition });
const doc = (name: string): Doc => ctx.project.get('compositions', name) as Doc;
const el = (name: string, id: string): Layer => MG.findElement(doc(name), id)!.el;
const ids = (name: string) => (doc(name).elements ?? []).map((e) => e.id);
const clip = (id: string, track: string, start: number, end: number, more: Partial<Layer> = {}): Layer => ({
  id,
  type: 'shape',
  track,
  start,
  end,
  props: { x: 1 },
  ...more,
});
/** a keyframed x from 0 to 100 over the clip's first 4 s */
const moving = { anim: [{ prop: 'x', at: 0, from: 0, to: 100, ease: 'linear' as const, dur: 4 }] };
const reel = (more: Layer[] = []): Doc => ({
  version: 2,
  meta,
  timeline: 'tracks',
  tracks: [{ id: 'v1' }, { id: 'v2' }, { id: 'v3', sync: false }],
  elements: [clip('a', 'v1', 0, 6, moving), clip('b', 'v1', 6, 8), clip('m', 'v2', 0, 2), clip('s', 'v2', 7, 9), clip('n', 'v3', 7, 9), ...more],
});

/** What each element draws at each frame (x, from its compiled props), on the composition's clock: frame → element → x. */
function picture(name: string): Map<number, Map<string, number>> {
  const c = ctx.project.compiled({ composition: name });
  const d = doc(name);
  const fps = c.meta.fps;
  const out = new Map<number, Map<string, number>>();
  for (const e of d.elements ?? []) {
    const from = Math.round(Number(e.start) * fps);
    const to = Math.round(Number(e.end) * fps);
    const l = paramTarget(c, e.id, d);
    for (let f = from; f < to; f++) {
      const row = out.get(f) ?? out.set(f, new Map()).get(f)!;
      row.set(e.track!, Math.round(Number(MG.layerProps(l, (f - from) / fps, c).x) * 1000) / 1000);
    }
  }
  return out;
}

test('overwrite: covered in the middle, cut in two; every frame outside the span as it was; one undo', async () => {
  await put('ow', reel());
  const before = picture('ow');
  // m (v2, 0–2) moved onto v1 at 2–4: inside a, which goes on as a-2 from 4 s
  const r = await run('move_elements', { composition: 'ow', elements: ['m'], by: 20, track: 'v1', overwrite: true });
  assert.deepEqual(r.elements, [{ element: 'm', start: 2, end: 4 }]);
  assert.deepEqual(
    r.moved.map((x: { element: string }) => x.element),
    ['a-2', 'a'],
  );
  assert.equal(el('ow', 'a').end, 2);
  assert.deepEqual([el('ow', 'a-2').start, el('ow', 'a-2').end], [4, 6]);
  const after = picture('ow');
  for (const [f, row] of before) if (f < 20 || f >= 40) assert.equal(after.get(f)?.get('v1'), row.get('v1'), `frame ${f} on v1`);
  // a-2 shows what a did at 4 s: x 100
  assert.equal(after.get(40)!.get('v1'), 100);
  await run('undo', {});
  assert.deepEqual(ids('ow'), ['a', 'b', 'm', 's', 'n']);
  assert.equal(el('ow', 'a').end, 6);
});

test('overwrite: what it covers whole is taken out, what it covers in part trimmed, a head trim keeping the frames', async () => {
  await put('ow2', reel());
  const before = picture('ow2');
  // s (v2, 7–9) onto v1 at 5–7: covers a's last second and b's first
  const r = await run('move_elements', { composition: 'ow2', elements: ['s'], by: -20, track: 'v1', overwrite: true });
  assert.deepEqual(r.removed, undefined);
  assert.equal(el('ow2', 'a').end, 5);
  assert.equal(el('ow2', 'b').start, 7);
  const after = picture('ow2');
  for (const [f, row] of before) if (f < 50 || f >= 70) assert.equal(after.get(f)?.get('v1'), row.get('v1'), `frame ${f}`);
  // m (v2, 0–2) at 6–8 on v1 covers b whole
  const w = await run('move_elements', { composition: 'ow2', elements: ['m'], by: 70, track: 'v1', overwrite: true });
  assert.deepEqual(w.removed, ['b']);
});

test('insert: what is at or after it moves later on its track and the tracks that sync, what it lands inside cut in two', async () => {
  await put('in', reel());
  // m (v2, 0–2) onto v1 at 3: a cut at 3, its part after and b pushed by 2 s; s on v2 (syncs) pushed; n on v3 not
  const r = await run('move_elements', { composition: 'in', elements: ['m'], by: 30, track: 'v1', insert: true });
  assert.deepEqual(r.elements, [{ element: 'm', start: 3, end: 5 }]);
  assert.equal(el('in', 'a').end, 3);
  assert.deepEqual([el('in', 'a-2').start, el('in', 'a-2').end], [5, 8]);
  assert.deepEqual([el('in', 'b').start, el('in', 'b').end], [8, 10]);
  assert.deepEqual([el('in', 's').start, el('in', 's').end], [9, 11]);
  assert.deepEqual([el('in', 'n').start, el('in', 'n').end], [7, 9]);
  // the part after shows what a showed from 3 s on: x 75 at its start
  const pic = picture('in');
  assert.equal(pic.get(50)!.get('v1'), 75);
  await run('undo', {});
  assert.deepEqual(ids('in'), ['a', 'b', 'm', 's', 'n']);
});

test('landing refuses a locked element in the way, more than one element, a layer composition, and both at once', async () => {
  await put('lk', reel());
  await run('set_layers', { composition: 'lk', elements: ['b'], locked: true });
  await assert.rejects(run('move_elements', { composition: 'lk', elements: ['m'], by: 60, track: 'v1', overwrite: true }), /"b" is locked/);
  await assert.rejects(run('move_elements', { composition: 'lk', elements: ['m'], by: 10, track: 'v1', insert: true }), /"b" is locked/);
  await assert.rejects(run('move_elements', { composition: 'lk', elements: ['m', 's'], by: 0, overwrite: true }), /one element at a time/);
  await assert.rejects(run('move_elements', { composition: 'lk', elements: ['m'], by: 0, overwrite: true, insert: true }), /one of them/);
  await put('flat', { version: 2, meta, elements: [{ id: 'x', type: 'shape', start: 0, end: 1, props: {} }] });
  await assert.rejects(run('move_elements', { composition: 'flat', elements: ['x'], by: 1, insert: true }), /track compositions/);
});
