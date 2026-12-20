// split_element (docs/decisions/timeline.md §5): an element cut in two at a moment, the second part a copy that starts
// there, and no frame's picture changes (the oracle of §9: every frame's props the same before and after).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import * as history from '../ops/history.ts';
import { MG } from '../ops/project.ts';
import { paramTarget } from '../ops/registry/editing.ts';
import type { Doc, Layer } from '../core/types.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const meta = { width: 96, height: 64, fps: 10, duration: 10 };
const put = (name: string, composition: Doc) => run('put_composition', { name, composition });
const doc = (name: string): Doc => ctx.project.get('compositions', name) as Doc;
const el = (name: string, id: string): Layer => MG.findElement(doc(name), id)!.el;

/** What element `id` draws at each frame of the composition it plays in (frames on the composition's clock), from its
 * compiled props: the picture, as far as the split can change it. */
function frames(composition: string, id: string): Map<number, string> {
  const c = ctx.project.compiled({ composition });
  const d = doc(composition);
  const e = MG.findElement(d, id)!.el;
  const fps = c.meta.fps;
  const from = Math.round(Number(e.start ?? 0) * fps);
  const to = Math.round(Number(e.end) * fps);
  const l = paramTarget(c, id, d);
  const out = new Map<number, string>();
  for (let f = from; f < to; f++) {
    const p = MG.layerProps(l, (f - from) / fps, c);
    out.set(f, JSON.stringify([p.x, p.y, p.opacity, p.scale, p.fill, e.props?.in === undefined ? null : Number(e.props.in) + (f - from) / fps]));
  }
  return out;
}
/** The same picture: numbers within a thousandth (curves are written to six decimals), hex colors within 1/255 channel quantization. */
const hexRgb = (s: unknown) => (typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s) ? [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) : null);
const close = (a: string, b: string) => {
  const [x, y] = [JSON.parse(a), JSON.parse(b)] as unknown[][];
  return x.every((v, k) => {
    if (typeof v === 'number') return Math.abs(v - (y[k] as number)) < 1e-3;
    const ca = hexRgb(v),
      cb = hexRgb(y[k]);
    if (ca && cb) return ca.every((c, j) => Math.abs(c - cb[j]!) <= 1);
    return JSON.stringify(v) === JSON.stringify(y[k]);
  });
};

test('split_element: cut in two at a moment, the copy above it starting there, keyframes divided, every frame as it was', async () => {
  await put('cut', {
    version: 2,
    meta,
    elements: [
      {
        id: 'a',
        name: 'Dot',
        type: 'shape',
        start: 1,
        end: 7,
        props: { x: 10, y: 32, w: 10, h: 10, fill: '#ff0000' },
        anim: [
          { prop: 'x', at: 0, from: 10, to: 80, ease: { bezier: [0.4, 0, 0.2, 1] }, dur: 4 },
          { prop: 'opacity', at: 1, from: 0, to: 1, ease: 'linear', dur: 1 },
        ],
      },
      { id: 'top', type: 'shape', start: 0, end: 10, props: { x: 0, y: 0, w: 4, h: 4, fill: '#000' } },
    ],
  });
  const before = frames('cut', 'a');
  const r = await run('split_element', { composition: 'cut', element: 'a', at: 3 });
  assert.equal(r.added, 'a-2');
  assert.deepEqual(r.elements, [
    { element: 'a', start: 1, end: 3 },
    { element: 'a-2', start: 3, end: 7 },
  ]);
  // the row right above: drawn over the first, under what was over it
  assert.deepEqual(
    (doc('cut').elements ?? []).map((e) => e.id),
    ['a', 'a-2', 'top'],
  );
  assert.equal(el('cut', 'a-2').name, 'Dot 2');
  const after = new Map([...frames('cut', 'a'), ...frames('cut', 'a-2')]);
  assert.deepEqual([...after.keys()], [...before.keys()]);
  for (const [f, v] of before) assert.ok(close(after.get(f)!, v), `frame ${f}: ${after.get(f)} != ${v}`);
  // a keyframe at the cut on each side for the moving value: the copy's x starts there
  assert.ok(el('cut', 'a-2').anim!.some((s) => s.prop === 'x' && Number(s.at ?? 0) === 0));
  // again on the copy, past the opacity's move: one change each, undone one at a time
  await run('split_element', { composition: 'cut', element: 'a-2', at: '50f' });
  assert.equal(el('cut', 'a-3').start, 5);
  await run('undo', {});
  assert.equal(MG.findElement(doc('cut'), 'a-3'), null);
  assert.equal(el('cut', 'a-2').end, 7);
});

test('split_element: a nested composition shows on from where it stopped; the copy stays on the same track', async () => {
  await put('child', { version: 2, meta: { ...meta, duration: 8 }, elements: [{ id: 'dot', type: 'shape', start: 0, end: 8, props: { x: 1 } }] });
  await put('reel', {
    version: 2,
    meta,
    timeline: 'tracks',
    tracks: [{ id: 'v1' }, { id: 'v2', locked: true }],
    elements: [
      { id: 'n', type: 'composition', track: 'v1', start: 0, end: 4, props: { composition: 'child', in: 1 } },
      { id: 'm', type: 'shape', track: 'v1', start: 4, end: 6, props: { x: 1 } },
      { id: 'k', type: 'shape', track: 'v2', start: 0, end: 4, props: { x: 1 } },
    ],
  });
  const r = await run('split_element', { composition: 'reel', element: 'n', at: '15f' });
  assert.deepEqual(r.elements[1], { element: 'n-2', start: 1.5, end: 4 });
  assert.equal(el('reel', 'n-2').track, 'v1');
  assert.equal(el('reel', 'n-2').props?.in, 2.5);
  assert.equal(el('reel', 'n').end, 1.5);
  await assert.rejects(run('split_element', { composition: 'reel', element: 'm', at: 4 }), /strictly inside/);
  await assert.rejects(run('split_element', { composition: 'reel', element: 'm', at: 6 }), /strictly inside/);
  await assert.rejects(run('split_element', { composition: 'reel', element: 'k', at: 2 }), { code: 'element/on_locked_track', args: { id: 'k', n: 2 } });
});

test('split_element: refused on a locked element, and on a stale base when the element changed since', async () => {
  await put('lk', {
    version: 2,
    meta,
    elements: [
      { id: 'a', type: 'shape', start: 0, end: 4, locked: true, props: { x: 1 } },
      { id: 'b', type: 'shape', start: 0, end: 4, props: { x: 1 } },
    ],
  });
  await assert.rejects(run('split_element', { composition: 'lk', element: 'a', at: 2 }), { code: 'element/locked', args: { id: 'a' } });
  const base = history.head(ctx.project)!.id;
  await run('trim_elements', { composition: 'lk', elements: ['b'], edge: 'tail', by: -1 });
  await assert.rejects(run('split_element', { composition: 'lk', element: 'b', at: 1, base }), /changed since/);
  // a base from before a change to something else is fine
  await run('trim_elements', { composition: 'lk', elements: ['b'], edge: 'tail', by: 1 });
  const now = history.head(ctx.project)!.id;
  await run('set_layers', { composition: 'lk', elements: ['a'], label: 'red' });
  assert.equal((await run('split_element', { composition: 'lk', element: 'b', at: 1, base: now })).added, 'b-2');
});

test('split_element: JSON keyframes all-before, all-after, exact-at-cut, and color crossing preserve every frame', async () => {
  await put('kf', {
    version: 2,
    meta,
    elements: [
      {
        id: 'box',
        type: 'shape',
        start: 0,
        end: 6,
        props: { x: 10, y: 20, opacity: 1, fill: '#ff0000' },
        anim: [
          // all before split at 3
          { prop: 'y', at: 0, from: 20, to: 120, ease: 'linear', dur: 1 },
          // all after split at 3
          { prop: 'x', at: 4, from: 50, to: 150, ease: 'linear', dur: 1 },
          // color crossing split at 3
          { prop: 'fill', at: 1, from: '#ff0000', to: '#0000ff', ease: 'linear', dur: 4 },
        ],
      },
    ],
  });
  const before = frames('kf', 'box');
  const r = await run('split_element', { composition: 'kf', element: 'box', at: 3 });
  assert.equal(r.added, 'box-2');
  const after = new Map([...frames('kf', 'box'), ...frames('kf', 'box-2')]);
  assert.deepEqual([...after.keys()], [...before.keys()]);
  for (const [f, v] of before) assert.ok(close(after.get(f)!, v), `frame ${f}: ${after.get(f)} != ${v}`);
  // First half has no x keyframes after its end (at 0 holding 50); second half has rebased x at 1..2
  const leftX = el('kf', 'box').anim!.filter((s) => s.prop === 'x');
  assert.equal(leftX.length, 1);
  assert.equal(leftX[0]!.at, 0);
  assert.equal(leftX[0]!.to, 50);
  const rightX = el('kf', 'box-2').anim!.filter((s) => s.prop === 'x');
  assert.equal(rightX.length, 1);
  assert.equal(rightX[0]!.at, 1);
  assert.equal(rightX[0]!.from, 50);
  assert.equal(rightX[0]!.to, 150);
  // Second half holds final y=120 at local 0
  const rightY = el('kf', 'box-2').anim!.filter((s) => s.prop === 'y');
  assert.equal(rightY.length, 1);
  assert.equal(rightY[0]!.at, 0);
  assert.equal(rightY[0]!.to, 120);
});
